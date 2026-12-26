import logging

from django.db import transaction
from django.db.models import Prefetch, Q
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.conversations.models import Conversation
from apps.decisions.models import Decision
from apps.integrations.github_app_models import DecisionPullRequest
from apps.organizations.models import User
from apps.notifications.utils import create_notification
from apps.organizations.permissions import Permission, has_project_permission

from .models import (
    Blocker, BlockerIssueLink, ConversationIssueLink, DecisionIssueLink, Issue, Project, PullRequest,
)
from .permissions import IsOrgMember


logger = logging.getLogger(__name__)

RECENT_LIMIT = 20
PENDING_DECISIONS = ('proposed', 'under_review')


class ReportBlockerSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=255)
    description = serializers.CharField(max_length=4000, required=False, allow_blank=True, default='')
    type = serializers.ChoiceField(choices=Blocker.BLOCKER_TYPES)
    conversation_id = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    issue_id = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    assigned_to_id = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    ticket_url = serializers.URLField(required=False, allow_blank=True, max_length=200)


class UpdateBlockerSerializer(serializers.Serializer):
    description = serializers.CharField(max_length=4000, required=False, allow_blank=True)
    assigned_to_id = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    resolution_notes = serializers.CharField(max_length=4000, required=False)
    resolution_decision_id = serializers.IntegerField(min_value=1, required=False, allow_null=True)

    def validate(self, attrs):
        if 'resolution_decision_id' in attrs and not attrs.get('resolution_notes'):
            raise serializers.ValidationError('Add a resolution note to close the blocker.')
        if not attrs:
            raise serializers.ValidationError('No changes supplied.')
        return attrs


def scoped_record(queryset, record_id, field):
    if record_id is None:
        return None
    record = queryset.filter(pk=record_id).first()
    if record is None:
        raise serializers.ValidationError({field: 'Select a record available in this project or workspace.'})
    return record


def project_blockers(project):
    return Blocker.objects.filter(organization_id=project.organization_id).filter(
        Q(project=project)
        | Q(sprint__project=project, sprint__organization_id=project.organization_id)
        | Q(blocked_issues__issue__project=project, blocked_issues__issue__organization_id=project.organization_id)
    )


def project_decisions(project):
    return Decision.objects.filter(organization_id=project.organization_id).filter(
        Q(project=project)
        | Q(sprint__project=project, sprint__organization_id=project.organization_id)
        | Q(linked_issues__issue__project=project, linked_issues__issue__organization_id=project.organization_id)
        | Q(github_pull_requests__repo__project=project,
            github_pull_requests__organization_id=project.organization_id,
            github_pull_requests__repo__organization_id=project.organization_id)
    ).distinct()


def owned_by(user, org_id):
    if user and user.organization_id == org_id:
        return {'id': user.id, 'name': user.get_full_name()}
    return None


def conversation_ref(conversation, org_id):
    if conversation and conversation.organization_id == org_id and not conversation.is_draft:
        return {'id': conversation.id, 'title': conversation.title}
    return None


def decision_ref(decision, org_id):
    if decision and decision.organization_id == org_id:
        return {'id': decision.id, 'title': decision.title}
    return None


def blocker_rows(project):
    org_id = project.organization_id
    return project_blockers(project).distinct().select_related(
        'assigned_to', 'conversation', 'resolution_decision', 'sprint',
    ).prefetch_related(Prefetch(
        'blocked_issues',
        queryset=BlockerIssueLink.objects.filter(issue__project=project, issue__organization_id=org_id)
        .select_related('issue').order_by('id'),
    ))


def blocker_data(blocker):
    org_id = blocker.organization_id
    issue = next((link.issue for link in blocker.blocked_issues.all()), None)
    discussion = conversation_ref(blocker.conversation, org_id)
    return {
        'id': blocker.id,
        'kind': 'blocker',
        'title': blocker.title,
        'description': blocker.description,
        'type': blocker.blocker_type,
        'status': blocker.status,
        'status_label': blocker.get_status_display(),
        'owner': owned_by(blocker.assigned_to, org_id),
        'discussion': discussion,
        'decision': decision_ref(blocker.resolution_decision, org_id),
        'issue': {'id': issue.id, 'title': issue.key} if issue else None,
        'source_url': blocker.ticket_url or (issue.pr_url if issue else '')
        or (blocker.conversation.source_url if discussion else ''),
        'date': (blocker.resolved_at if blocker.status == 'resolved' else None) or blocker.created_at,
        'outcome': (blocker.resolution_notes or '')[:4000],
    }


def decision_data(decision):
    org_id = decision.organization_id
    conversation = conversation_ref(decision.conversation, org_id)
    pull_request = next(iter(decision.github_pull_requests.all()), None)
    return {
        'id': decision.id,
        'kind': 'decision',
        'title': decision.title,
        'description': decision.description[:800],
        'status': decision.status,
        'status_label': decision.get_status_display(),
        'owner': owned_by(decision.decision_maker, org_id),
        'discussion': conversation,
        'rationale': decision.rationale[:800],
        'outcome': (decision.outcome_notes or decision.lessons_learned or decision.impact_review_notes)[:800],
        'date': decision.implemented_at or decision.decided_at or decision.created_at,
        'source_url': pull_request.html_url if pull_request else (decision.conversation.source_url if conversation else ''),
    }


def issue_rows(project):
    org_id = project.organization_id
    return Issue.objects.filter(project=project, organization_id=org_id).select_related('assignee').prefetch_related(
        Prefetch('linked_conversations', queryset=ConversationIssueLink.objects.filter(
            conversation__organization_id=org_id, conversation__is_draft=False,
        ).select_related('conversation').order_by('-created_at')),
        Prefetch('linked_decisions', queryset=DecisionIssueLink.objects.filter(
            decision__organization_id=org_id,
        ).select_related('decision').order_by('-created_at')),
    )


def issue_data(issue):
    conversation = next((link.conversation for link in issue.linked_conversations.all()), None)
    decision = next((link.decision for link in issue.linked_decisions.all()), None)
    return {
        'id': issue.id,
        'kind': 'issue',
        'title': issue.title,
        'issue_key': issue.key,
        'description': issue.description[:800],
        'status_label': issue.get_status_display(),
        'owner': owned_by(issue.assignee, issue.organization_id),
        'discussion': conversation_ref(conversation, issue.organization_id),
        'decision': decision_ref(decision, issue.organization_id),
        'source_url': issue.pr_url or (conversation.source_url if conversation else ''),
        'date': issue.status_changed_at or issue.updated_at,
    }


def pull_request_rows(project, decisions):
    org_id = project.organization_id
    app_rows = DecisionPullRequest.objects.filter(
        organization_id=org_id, repo__organization_id=org_id, decision__organization_id=org_id,
    ).filter(Q(repo__project=project) | Q(decision__in=decisions)).exclude(state='closed').select_related(
        'decision__conversation', 'decision__decision_maker',
    ).annotate(activity_at=Coalesce('merged_at', 'pr_updated_at', 'linked_at')).order_by('-activity_at', '-id')
    issue_prs = PullRequest.objects.filter(
        organization_id=org_id, issue__organization_id=org_id, issue__project=project,
    ).exclude(status='closed').select_related('issue__assignee').annotate(
        activity_at=Coalesce('merged_at', 'created_at'),
    ).order_by('-activity_at', '-id')

    rows = {}
    for link in app_rows:
        key = link.html_url.lower().rstrip('/')
        rows.setdefault(key, {
            'id': f'decision-{link.id}', 'kind': 'pull_request', 'title': link.title,
            'status': link.state, 'status_label': 'Merged PR' if link.state == 'merged' else 'Open PR',
            'decision': decision_ref(link.decision, org_id),
            'discussion': conversation_ref(link.decision.conversation, org_id),
            'owner': owned_by(link.decision.decision_maker, org_id), 'source_url': link.html_url,
            'date': link.activity_at,
        })
    for pr in issue_prs:
        key = pr.url.lower().rstrip('/')
        row = rows.setdefault(key, {
            'id': f'issue-{pr.id}', 'kind': 'pull_request', 'title': pr.title,
            'status': pr.status, 'status_label': 'Merged PR' if pr.status == 'merged' else 'Open PR',
            'owner': owned_by(pr.issue.assignee, org_id), 'source_url': pr.url,
            'date': pr.activity_at,
        })
        row['issue'] = {'id': pr.issue_id, 'title': pr.issue.key}
        if pr.status == 'merged' and row['status'] != 'merged':
            row.update(status='merged', status_label='Merged PR', date=pr.activity_at)
    return list(rows.values())


def blocker_edit_scope(blocker, project):
    if blocker.sprint_id and blocker.sprint.project_id:
        return Permission.EDIT_SPRINT.value, blocker.sprint.project_id
    return Permission.EDIT_ISSUE.value, blocker.project_id or project.id


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated, IsOrgMember])
def delivery(request, project_id):
    org_id = request.user.organization_id
    project = get_object_or_404(Project, pk=project_id, organization_id=org_id)
    can_report = has_project_permission(request.user, Permission.CREATE_ISSUE.value, project.id)
    if request.method == 'POST':
        if not can_report:
            return Response({'detail': 'You cannot report blockers in this project.'}, status=403)
        return report_blocker(request, project)

    blockers = blocker_rows(project)
    open_blockers = []
    permissions = {}
    for blocker in blockers.exclude(status='resolved').order_by('created_at', 'id'):
        scope = blocker_edit_scope(blocker, project)
        if scope not in permissions:
            permissions[scope] = has_project_permission(request.user, *scope)
        open_blockers.append({**blocker_data(blocker), 'can_edit': permissions[scope]})
    decisions = project_decisions(project).select_related('decision_maker', 'conversation').prefetch_related(Prefetch(
        'github_pull_requests', queryset=DecisionPullRequest.objects.filter(
            organization_id=org_id, repo__organization_id=org_id,
        ).order_by('-linked_at', '-id'),
    ))
    pending = [
        decision_data(row)
        for row in decisions.filter(status__in=PENDING_DECISIONS).order_by('created_at', 'id')
    ]
    issues = issue_rows(project)
    active = [issue_data(row) for row in issues.filter(status__in=('in_progress', 'in_review', 'testing'))]
    shipped = [
        issue_data(row) for row in issues.filter(status='done').order_by('-status_changed_at', '-id')[:RECENT_LIMIT]
    ] + [
        decision_data(row) for row in decisions.filter(status='implemented').annotate(
            activity_at=Coalesce('implemented_at', 'decided_at', 'created_at'),
        ).order_by(
            '-activity_at', '-id',
        )[:RECENT_LIMIT]
    ]
    for pr in pull_request_rows(project, decisions):
        (shipped if pr['status'] == 'merged' else active).append(pr)
    active.sort(key=lambda row: row['date'], reverse=True)
    shipped.sort(key=lambda row: row['date'], reverse=True)
    return Response({
        'project': {'id': project.id, 'name': project.name, 'key': project.key},
        'can_report': can_report,
        'blockers': open_blockers,
        'pending_decisions': pending,
        'in_progress': active,
        'shipped': shipped[:RECENT_LIMIT],
        'resolved_blockers': [blocker_data(row) for row in blockers.filter(status='resolved').annotate(
            activity_at=Coalesce('resolved_at', 'created_at'),
        ).order_by(
            '-activity_at', '-id',
        )[:RECENT_LIMIT]],
    })


def report_blocker(request, project, sprint=None):
    payload = request.data.copy()
    blocker_type = payload.get('type', 'technical')
    payload['type'] = {'blocker': 'technical', 'risk': 'external'}.get(blocker_type, blocker_type) if isinstance(blocker_type, str) else blocker_type
    if payload.get('assigned_to_id') in ('', 'null'):
        payload['assigned_to_id'] = None
    serializer = ReportBlockerSerializer(data=payload)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    org_id = request.user.organization_id
    owner = scoped_record(User.objects.filter(organization_id=org_id, is_active=True),
                          data.get('assigned_to_id'), 'assigned_to_id')
    issue = scoped_record(Issue.objects.filter(organization_id=org_id, project=project),
                          data.get('issue_id'), 'issue_id')
    discussion = scoped_record(Conversation.objects.filter(organization_id=org_id, is_draft=False),
                               data.get('conversation_id'), 'conversation_id')
    with transaction.atomic():
        if discussion is None:
            discussion = Conversation.objects.create(
                organization_id=org_id, author=request.user, title=data['title'],
                content=data['description'], post_type='blocker',
            )
        blocker = Blocker.objects.create(
            organization_id=org_id, project=project, sprint=sprint, conversation=discussion, blocked_by=request.user,
            assigned_to=owner, title=data['title'], description=data['description'],
            blocker_type=data['type'], ticket_url=data.get('ticket_url', ''),
        )
        if issue:
            BlockerIssueLink.objects.create(blocker=blocker, issue=issue)
    recipients = {person for person in (owner, project.lead if project else None) if person and person != request.user}
    for person in recipients:
        try:
            create_notification(user=person, notification_type='task', title=f'New blocker: {blocker.title}',
                                message=blocker.description or 'Review the blocker in Knoledgr.', link='/blockers')
        except Exception:
            logger.exception('Blocker notification failed', extra={'blocker_id': blocker.pk})
    return Response({
        'id': blocker.id, 'title': blocker.title, 'description': blocker.description,
        'sprint_id': blocker.sprint_id, 'project_id': blocker.project_id, 'status': blocker.status,
        'type': blocker.blocker_type, 'assigned_to_id': blocker.assigned_to_id,
        'created_at': blocker.created_at.isoformat(),
    }, status=201)


@api_view(['GET'])
@permission_classes([IsAuthenticated, IsOrgMember])
def delivery_options(request, project_id):
    org_id = request.user.organization_id
    project = get_object_or_404(Project, pk=project_id, organization_id=org_id)
    kind = request.query_params.get('kind')
    query = request.query_params.get('q', '').strip()[:120]
    if kind == 'owner':
        rows = User.objects.filter(organization_id=org_id, is_active=True).filter(
            Q(full_name__icontains=query) | Q(first_name__icontains=query)
            | Q(last_name__icontains=query) | Q(username__icontains=query)
        ).order_by('full_name', 'username', 'id')[:20]
        return Response([{'id': row.id, 'title': row.get_full_name()} for row in rows])
    if kind == 'discussion':
        rows = Conversation.objects.filter(
            organization_id=org_id, is_draft=False, is_archived=False, title__icontains=query,
        ).order_by('-created_at', '-id')
    elif kind == 'issue':
        rows = Issue.objects.filter(organization_id=org_id, project=project).filter(
            Q(title__icontains=query) | Q(key__icontains=query),
        ).order_by('-updated_at', '-id')
    elif kind == 'decision':
        rows = project_decisions(project).filter(title__icontains=query).order_by('-created_at', '-id')
    else:
        raise serializers.ValidationError({'kind': 'Unknown record type.'})
    return Response(list(rows.values('id', 'title')[:20]))


def resolve_blocker_record(blocker, notes, decision_id=None):
    return Blocker.objects.filter(pk=blocker.pk).exclude(status='resolved').update(
        status='resolved', resolved_at=timezone.now(), resolution_notes=notes,
        resolution_decision_id=decision_id,
    )


@api_view(['PATCH'])
@permission_classes([IsAuthenticated, IsOrgMember])
def update_blocker(request, project_id, blocker_id):
    org_id = request.user.organization_id
    project = get_object_or_404(Project, pk=project_id, organization_id=org_id)
    serializer = UpdateBlockerSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data

    with transaction.atomic():
        # Lock the base row after scoping separately. The joins can fan out for
        # blockers linked to more than one issue and cannot be locked in Postgres.
        blocker_ids = project_blockers(project).values('id')
        blocker = get_object_or_404(Blocker.objects.select_for_update(), pk=blocker_id, pk__in=blocker_ids)
        if not has_project_permission(request.user, *blocker_edit_scope(blocker, project)):
            return Response({'detail': 'You cannot edit this blocker.'}, status=403)
        resolving = 'resolution_notes' in data
        if blocker.status == 'resolved':
            if resolving:
                return Response({'id': blocker.id, 'status': blocker.status})
            return Response({'detail': 'This blocker was already resolved.'}, status=409)

        fields = []
        if 'assigned_to_id' in data:
            blocker.assigned_to = scoped_record(User.objects.filter(organization_id=org_id, is_active=True),
                                                data['assigned_to_id'], 'assigned_to_id')
            fields.append('assigned_to')
        if 'description' in data:
            blocker.description = data['description']
            fields.append('description')
        if fields:
            blocker.save(update_fields=fields)
        if resolving:
            decision = scoped_record(project_decisions(project), data.get('resolution_decision_id'),
                                     'resolution_decision_id')
            resolve_blocker_record(blocker, data['resolution_notes'], decision.id if decision else None)
            blocker.status = 'resolved'
    return Response({'id': blocker.id, 'status': blocker.status})
