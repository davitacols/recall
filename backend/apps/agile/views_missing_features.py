"""
Additional views for missing Jira features
"""
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status
from django.shortcuts import get_object_or_404
from django.db import transaction
from django.db.models import Q
from .models import (
    Issue, IssueAttachment, SavedFilter, IssueTemplate,
    Release, Component, ProjectCategory, Column, IssueLabel, Project, Board, ServiceDeskAITriage,
    Sprint,
)
from apps.organizations.models import User
from .serializers import (
    IssueAttachmentSerializer, SavedFilterSerializer, IssueTemplateSerializer,
    ReleaseSerializer, ComponentSerializer, ProjectCategorySerializer
)
from apps.organizations.permissions import has_project_permission, Permission
from apps.notifications.models import Notification
import logging

logger = logging.getLogger(__name__)
from django.utils import timezone


def _resolve_issue_for_user_org(user, issue_id):
    org_filter = Q(organization=user.organization) | Q(project__organization=user.organization)
    return Issue.objects.filter(org_filter, id=issue_id).first()


def _resolve_project_for_user_org(user, project_id):
    return Project.objects.filter(organization=user.organization, id=project_id).first()


def _has_project_read_access(user, project_id):
    # Contributors can read agile data through issue-level permissions.
    return (
        has_project_permission(user, Permission.EDIT_ISSUE.value, project_id)
        or has_project_permission(user, Permission.EDIT_PROJECT.value, project_id)
    )


def _has_project_manage_access(user, project_id):
    return has_project_permission(user, Permission.EDIT_PROJECT.value, project_id)


def _parse_optional_int(value, field_name):
    if value in (None, ''):
        return None, None
    try:
        return int(value), None
    except (TypeError, ValueError):
        return None, Response({'error': f'Invalid {field_name}'}, status=400)


def _validate_bulk_issue_updates(user, issues, updates):
    cleaned_updates = {}
    valid_statuses = {choice for choice, _ in Issue.STATUS_CHOICES}
    valid_priorities = {choice for choice, _ in Issue.PRIORITY_CHOICES}

    if 'status' in updates:
        status_value = str(updates.get('status') or '').strip()
        if status_value not in valid_statuses:
            return None, Response({'error': 'Invalid status'}, status=400)
        cleaned_updates['status'] = status_value

    if 'priority' in updates:
        priority_value = str(updates.get('priority') or '').strip().lower()
        if priority_value not in valid_priorities:
            return None, Response({'error': 'Invalid priority'}, status=400)
        cleaned_updates['priority'] = priority_value

    if 'assignee_id' in updates:
        assignee_id, error_response = _parse_optional_int(updates.get('assignee_id'), 'assignee_id')
        if error_response:
            return None, error_response
        if assignee_id is None:
            cleaned_updates['assignee_id'] = None
        else:
            assignee = User.objects.filter(id=assignee_id, organization=user.organization).first()
            if not assignee:
                return None, Response({'error': 'Invalid assignee_id for this organization'}, status=400)
            cleaned_updates['assignee_id'] = assignee.id

    if 'sprint_id' in updates:
        sprint_id, error_response = _parse_optional_int(updates.get('sprint_id'), 'sprint_id')
        if error_response:
            return None, error_response
        if sprint_id is None:
            cleaned_updates['sprint_id'] = None
        else:
            sprint = Sprint.objects.filter(id=sprint_id, organization=user.organization).first()
            if not sprint:
                return None, Response({'error': 'Invalid sprint_id for this organization'}, status=400)
            if sprint.project_id and issues.exclude(project_id=sprint.project_id).exists():
                return None, Response(
                    {'error': 'Sprint must belong to the same project as every selected issue'},
                    status=400,
                )
            cleaned_updates['sprint_id'] = sprint.id

    return cleaned_updates, None


def _build_issue_template_payload(user, data):
    project = None
    project_id, error_response = _parse_optional_int(data.get('project_id'), 'project_id')
    if error_response:
        return None, error_response
    if project_id is not None:
        project = Project.objects.filter(id=project_id, organization=user.organization).first()
        if not project:
            return None, Response({'error': 'Project not found in your organization'}, status=400)
        if not _has_project_manage_access(user, project.id):
            return None, Response({'error': 'Permission denied for this project'}, status=403)

    name = (data.get('name') or '').strip()
    if not name:
        return None, Response({'error': 'name is required'}, status=400)

    issue_type = str(data.get('issue_type') or '').strip().lower()
    valid_issue_types = {choice for choice, _ in Issue.ISSUE_TYPE_CHOICES}
    if issue_type not in valid_issue_types:
        return None, Response({'error': 'Invalid issue_type'}, status=400)

    title_template = (data.get('title_template') or '').strip()
    if not title_template:
        return None, Response({'error': 'title_template is required'}, status=400)

    default_priority = str(data.get('default_priority') or 'medium').strip().lower()
    valid_priorities = {choice for choice, _ in Issue.PRIORITY_CHOICES}
    if default_priority not in valid_priorities:
        return None, Response({'error': 'Invalid default_priority'}, status=400)

    default_labels = data.get('default_labels', [])
    if not isinstance(default_labels, list):
        return None, Response({'error': 'default_labels must be a list'}, status=400)

    return {
        'organization': user.organization,
        'project': project,
        'name': name,
        'issue_type': issue_type,
        'title_template': title_template,
        'description_template': data.get('description_template') or '',
        'default_priority': default_priority,
        'default_labels': [str(label).strip() for label in default_labels if str(label).strip()],
    }, None


# Attachments
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def upload_attachment(request, issue_id):
    try:
        issue = _resolve_issue_for_user_org(request.user, issue_id)
        if not issue:
            return Response({'error': 'Issue not found'}, status=404)
        if not has_project_permission(request.user, Permission.EDIT_ISSUE.value, issue.project_id):
            return Response({'error': 'Permission denied for this project'}, status=403)
        file = request.FILES.get('file')
        
        if not file:
            return Response({'error': 'No file provided'}, status=400)
        
        # Ensure media directory exists
        import os
        from django.conf import settings
        media_root = settings.MEDIA_ROOT
        if not os.path.exists(media_root):
            os.makedirs(media_root, exist_ok=True)
        
        attachment = IssueAttachment.objects.create(
            issue=issue,
            file=file,
            filename=file.name,
            uploaded_by=request.user,
            file_size=file.size,
            content_type=file.content_type
        )

        try:
            recipients = set(issue.watchers.exclude(id=request.user.id).values_list('id', flat=True))
            if issue.assignee_id and issue.assignee_id != request.user.id:
                recipients.add(issue.assignee_id)
            if issue.reporter_id and issue.reporter_id != request.user.id:
                recipients.add(issue.reporter_id)
            actor = request.user.get_full_name() or request.user.username
            for user_id in recipients:
                Notification.objects.create(
                    user_id=user_id,
                    notification_type='task',
                    title=f'Attachment added to {issue.key}',
                    message=f'{actor} uploaded "{attachment.filename}" on "{issue.title}"',
                    link=f'/issues/{issue.id}',
                )
        except Exception:
            # Attachment upload should succeed even if notifications cannot be sent.
            logger.exception(
                "Failed to send attachment notifications",
                extra={"issue_id": issue.id, "actor_id": request.user.id},
            )
        
        return Response(IssueAttachmentSerializer(attachment).data, status=201)
    except Exception as e:
        return Response({'error': str(e)}, status=500)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def list_attachments(request, issue_id):
    issue = _resolve_issue_for_user_org(request.user, issue_id)
    if not issue:
        return Response({'error': 'Issue not found'}, status=404)
    if not has_project_permission(request.user, Permission.EDIT_ISSUE.value, issue.project_id):
        return Response({'error': 'Permission denied for this project'}, status=403)
    attachments = issue.attachments.all()
    return Response(IssueAttachmentSerializer(attachments, many=True).data)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_attachment(request, attachment_id):
    attachment = get_object_or_404(
        IssueAttachment.objects.filter(
            Q(issue__organization=request.user.organization) | Q(issue__project__organization=request.user.organization)
        ),
        id=attachment_id,
    )
    if not has_project_permission(request.user, Permission.EDIT_ISSUE.value, attachment.issue.project_id):
        return Response({'error': 'Permission denied for this project'}, status=403)
    attachment.file.delete()
    attachment.delete()
    return Response(status=204)


# Watchers
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def watch_issue(request, issue_id):
    issue = _resolve_issue_for_user_org(request.user, issue_id)
    if not issue:
        return Response({'error': 'Issue not found'}, status=404)
    if not has_project_permission(request.user, Permission.EDIT_ISSUE.value, issue.project_id):
        return Response({'error': 'Permission denied for this project'}, status=403)
    issue.watchers.add(request.user)
    return Response({'watching': True})


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def unwatch_issue(request, issue_id):
    issue = _resolve_issue_for_user_org(request.user, issue_id)
    if not issue:
        return Response({'error': 'Issue not found'}, status=404)
    if not has_project_permission(request.user, Permission.EDIT_ISSUE.value, issue.project_id):
        return Response({'error': 'Permission denied for this project'}, status=403)
    issue.watchers.remove(request.user)
    return Response({'watching': False})


# Bulk Operations
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def bulk_update_issues(request):
    from .agile_fresh import update_issue

    issue_ids = request.data.get('issue_ids', [])
    updates = request.data.get('updates', {})
    if not isinstance(issue_ids, list) or not issue_ids or not isinstance(updates, dict):
        return Response({'error': 'Select issues and specify updates.'}, status=400)
    if not all(type(item) is int and 0 < item < 2**63 for item in issue_ids):
        return Response({'error': 'Select valid issue IDs.'}, status=400)
    allowed_fields = {'status', 'assignee_id', 'priority', 'sprint_id'}
    updates = {key: value for key, value in updates.items() if key in allowed_fields}
    if not updates:
        return Response({'error': 'Specify at least one supported update.'}, status=400)

    issues = Issue.objects.filter(id__in=issue_ids, organization=request.user.organization).order_by('project_id', 'pk')
    selected = list(issues)
    if len(selected) != len(set(issue_ids)):
        return Response({'error': 'One or more issues were not found.'}, status=404)
    cleaned, error = _validate_bulk_issue_updates(request.user, issues, updates)
    if error:
        return error
    cleaned['transition_comment'] = request.data.get('transition_comment', '')
    with transaction.atomic():
        for issue in selected:
            result = update_issue(request, issue, cleaned)
            if result.status_code >= 400:
                transaction.set_rollback(True)
                return result
    return Response({'updated': len(selected), 'issues': [issue.id for issue in selected]})


# Saved Filters
@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def saved_filters(request):
    if request.method == 'GET':
        filters = SavedFilter.objects.filter(
            Q(user=request.user) | Q(is_public=True),
            organization=request.user.organization
        )
        return Response(SavedFilterSerializer(filters, many=True).data)
    
    elif request.method == 'POST':
        filter_obj = SavedFilter.objects.create(
            user=request.user,
            organization=request.user.organization,
            name=request.data['name'],
            filter_params=request.data['filter_params'],
            is_public=request.data.get('is_public', False)
        )
        return Response(SavedFilterSerializer(filter_obj).data, status=201)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_saved_filter(request, filter_id):
    filter_obj = get_object_or_404(SavedFilter, id=filter_id, user=request.user)
    filter_obj.delete()
    return Response(status=204)


# Issue Templates
@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def issue_templates(request):
    if request.method == 'GET':
        project_id = request.query_params.get('project_id')
        templates = IssueTemplate.objects.filter(organization=request.user.organization)
        if project_id:
            templates = templates.filter(Q(project_id=project_id) | Q(project__isnull=True))
        return Response(IssueTemplateSerializer(templates, many=True).data)
    
    elif request.method == 'POST':
        payload, error_response = _build_issue_template_payload(request.user, request.data)
        if error_response:
            return error_response
        template = IssueTemplate.objects.create(**payload)
        return Response(IssueTemplateSerializer(template).data, status=201)


# Releases
@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def releases(request, project_id):
    project = _resolve_project_for_user_org(request.user, project_id)
    if not project:
        return Response({'error': 'Project not found'}, status=404)

    if request.method == 'GET':
        if not _has_project_read_access(request.user, project.id):
            return Response({'error': 'Permission denied for this project'}, status=403)
        releases = Release.objects.filter(project=project)
        return Response(ReleaseSerializer(releases, many=True).data)
    
    elif request.method == 'POST':
        if not _has_project_manage_access(request.user, project.id):
            return Response({'error': 'Permission denied for this project'}, status=403)
        release = Release.objects.create(
            project=project,
            name=request.data['name'],
            version=request.data['version'],
            release_date=request.data.get('release_date'),
            status=request.data.get('status', 'unreleased'),
            description=request.data.get('description', '')
        )
        return Response(ReleaseSerializer(release).data, status=201)


@api_view(['PATCH'])
@permission_classes([IsAuthenticated])
def update_release(request, release_id):
    release = get_object_or_404(
        Release.objects.select_related('project').filter(project__organization=request.user.organization),
        id=release_id,
    )
    if not _has_project_manage_access(request.user, release.project_id):
        return Response({'error': 'Permission denied for this project'}, status=403)

    allowed_fields = {'name', 'version', 'release_date', 'status', 'description'}
    for key, value in request.data.items():
        if key in allowed_fields:
            setattr(release, key, value)
    release.save()
    return Response(ReleaseSerializer(release).data)


# Components
@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def components(request, project_id):
    project = _resolve_project_for_user_org(request.user, project_id)
    if not project:
        return Response({'error': 'Project not found'}, status=404)

    if request.method == 'GET':
        if not _has_project_read_access(request.user, project.id):
            return Response({'error': 'Permission denied for this project'}, status=403)
        components = Component.objects.filter(project=project)
        return Response(ComponentSerializer(components, many=True).data)
    
    elif request.method == 'POST':
        if not _has_project_manage_access(request.user, project.id):
            return Response({'error': 'Permission denied for this project'}, status=403)

        lead_id = request.data.get('lead_id')
        lead = None
        if lead_id:
            lead = User.objects.filter(id=lead_id, organization=request.user.organization).first()
            if not lead:
                return Response({'error': 'Lead user not found in your organization'}, status=400)

        component = Component.objects.create(
            project=project,
            name=request.data['name'],
            description=request.data.get('description', ''),
            lead=lead
        )
        return Response(ComponentSerializer(component).data, status=201)


# Project Categories
@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def project_categories(request):
    if request.method == 'GET':
        categories = ProjectCategory.objects.filter(organization=request.user.organization)
        return Response(ProjectCategorySerializer(categories, many=True).data)
    
    elif request.method == 'POST':
        category = ProjectCategory.objects.create(
            organization=request.user.organization,
            name=request.data['name'],
            description=request.data.get('description', ''),
            color=request.data.get('color', '#4F46E5')
        )
        return Response(ProjectCategorySerializer(category).data, status=201)


# WIP Limit Validation
@api_view(['GET'])
@permission_classes([IsAuthenticated])
def check_wip_limit(request, column_id):
    column = get_object_or_404(
        Column.objects.select_related('board__project').filter(board__organization=request.user.organization),
        id=column_id,
    )
    if not _has_project_read_access(request.user, column.board.project_id):
        return Response({'error': 'Permission denied for this project'}, status=403)
    return Response({
        'wip_limit': column.wip_limit,
        'current_count': column.issues.filter(status__in=['in_progress', 'in_review']).count(),
        'at_limit': column.is_at_wip_limit()
    })


# Service Desk (Jira Service Management-style)
SERVICE_DESK_LABEL = 'service-desk'


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def service_desk_overview(request):
    status_filter = request.query_params.get('status', 'open')
    include_mine = request.query_params.get('mine') == '1'

    issues = Issue.objects.filter(
        organization=request.user.organization,
        labels__name=SERVICE_DESK_LABEL,
    ).select_related('project', 'assignee', 'reporter').distinct()

    if status_filter == 'open':
        issues = issues.exclude(status='done')
    elif status_filter == 'closed':
        issues = issues.filter(status='done')

    if include_mine:
        issues = issues.filter(assignee=request.user)

    now = timezone.now().date()
    all_service_issues = Issue.objects.filter(
        organization=request.user.organization,
        labels__name=SERVICE_DESK_LABEL,
    ).distinct()
    open_issues = all_service_issues.exclude(status='done')
    queue = issues.order_by('-updated_at')[:60]

    queue_data = []
    for issue in queue:
        ai_triage = getattr(issue, 'service_desk_ai', None)
        queue_data.append({
            'id': issue.id,
            'key': issue.key,
            'title': issue.title,
            'status': issue.status,
            'priority': issue.priority,
            'project': issue.project.name,
            'assignee': issue.assignee.get_full_name() if issue.assignee else None,
            'reporter': issue.reporter.get_full_name() or issue.reporter.username,
            'due_date': issue.due_date,
            'updated_at': issue.updated_at,
            'ai_triage': {
                'risk_status': ai_triage.risk_status,
                'confidence': ai_triage.confidence,
                'suggested_request_type': ai_triage.suggested_request_type,
                'suggested_priority': ai_triage.suggested_priority,
                'updated_at': ai_triage.updated_at,
            } if ai_triage else None,
        })

    return Response({
        'summary': {
            'total_requests': all_service_issues.count(),
            'open_requests': open_issues.count(),
            'unassigned': open_issues.filter(assignee__isnull=True).count(),
            'overdue': open_issues.filter(due_date__lt=now).count(),
        },
        'request_types': [
            {'key': 'access', 'name': 'Access Request'},
            {'key': 'bug', 'name': 'Bug Report'},
            {'key': 'incident', 'name': 'Incident'},
            {'key': 'service', 'name': 'Service Request'},
            {'key': 'change', 'name': 'Change Request'},
            {'key': 'general', 'name': 'General Support'},
        ],
        'queue': queue_data,
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_service_request(request):
    title = (request.data.get('title') or '').strip()
    if not title:
        return Response({'error': 'Title is required'}, status=status.HTTP_400_BAD_REQUEST)

    project_id = request.data.get('project_id')
    request_type = (request.data.get('request_type') or 'general').strip().lower()
    priority = (request.data.get('priority') or 'medium').strip().lower()
    description = request.data.get('description') or ''
    due_date = request.data.get('due_date') or None
    ai_triage = request.data.get('ai_triage') or {}

    allowed_priorities = {'lowest', 'low', 'medium', 'high', 'highest'}
    if priority not in allowed_priorities:
        priority = 'medium'

    if project_id:
        project = get_object_or_404(
            Project,
            id=project_id,
            organization=request.user.organization,
        )
    else:
        project = Project.objects.filter(organization=request.user.organization).order_by('id').first()
        if not project:
            return Response(
                {'error': 'Create a project first before submitting service requests.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

    board = Board.objects.filter(organization=request.user.organization, project=project).order_by('id').first()
    if not board:
        board = Board.objects.create(
            organization=request.user.organization,
            project=project,
            name=f'{project.name} Service Desk',
            board_type='kanban',
        )

    column = Column.objects.filter(board=board).order_by('order', 'id').first()
    if not column:
        column = Column.objects.create(board=board, name='To Do', order=0)

    issue_count = Issue.objects.filter(project=project).count() + 1
    key = f'{project.key}-{issue_count}'
    while Issue.objects.filter(project=project, key=key).exists():
        issue_count += 1
        key = f'{project.key}-{issue_count}'

    issue = Issue.objects.create(
        organization=request.user.organization,
        project=project,
        board=board,
        column=column,
        key=key,
        title=title,
        description=description,
        issue_type='task',
        priority=priority,
        status='todo',
        assignee=project.lead,
        reporter=request.user,
        in_backlog=False,
        due_date=due_date,
    )

    if isinstance(ai_triage, dict) and ai_triage:
        actions = ai_triage.get('next_actions') or ai_triage.get('suggested_actions') or []
        if not isinstance(actions, list):
            actions = []
        confidence_value = ai_triage.get('confidence', 0)
        try:
            confidence_value = int(confidence_value)
        except (TypeError, ValueError):
            confidence_value = 0
        ServiceDeskAITriage.objects.create(
            issue=issue,
            organization=request.user.organization,
            generated_by=request.user,
            risk_status=(ai_triage.get('risk_status') or ai_triage.get('riskStatus') or 'watch')[:20],
            confidence=max(0, min(100, confidence_value)),
            suggested_request_type=(ai_triage.get('suggested_request_type') or ai_triage.get('suggestedType') or request_type)[:30],
            suggested_priority=(ai_triage.get('suggested_priority') or ai_triage.get('suggestedPriority') or priority)[:20],
            ai_answer=ai_triage.get('answer') or '',
            suggested_actions=actions[:8],
            raw_payload=ai_triage,
        )

    label, _ = IssueLabel.objects.get_or_create(
        organization=request.user.organization,
        name=SERVICE_DESK_LABEL,
        defaults={'color': '#0EA5E9'},
    )
    issue.labels.add(label)
    type_label, _ = IssueLabel.objects.get_or_create(
        organization=request.user.organization,
        name=f'request-{request_type[:30]}',
        defaults={'color': '#22C55E'},
    )
    issue.labels.add(type_label)

    if project.lead_id and project.lead_id != request.user.id:
        Notification.objects.create(
            user_id=project.lead_id,
            notification_type='task',
            title='New Service Request',
            message=f'{request.user.get_full_name() or request.user.username} created {issue.key}: {issue.title}',
            link=f'/issues/{issue.id}',
        )

    return Response({
        'id': issue.id,
        'key': issue.key,
        'title': issue.title,
        'status': issue.status,
        'priority': issue.priority,
        'project': issue.project.name,
        'assignee': issue.assignee.get_full_name() if issue.assignee else None,
        'ai_triage_saved': bool(isinstance(ai_triage, dict) and ai_triage),
    }, status=status.HTTP_201_CREATED)
