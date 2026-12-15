from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from django.utils import timezone
from django.db.models import Count, Q
from django.db import IntegrityError
from datetime import timedelta
from django.contrib.contenttypes.models import ContentType
import re
import logging
from apps.agile.models import Project, Sprint, Issue, Board, Column, IssueComment, IssueLabel, Blocker, Retrospective, SprintUpdate, DecisionImpact, WorkflowTransition
from apps.decisions.models import Decision
from apps.organizations.models import User
from apps.organizations.permissions import has_project_permission, Permission
from apps.organizations.subscription_entitlements import get_or_create_subscription, subscription_supports_feature
from apps.organizations.auditlog_models import AuditLog
from apps.conversations.models import Conversation
from apps.knowledge.unified_models import UnifiedActivity
from apps.notifications.utils import create_notification

logger = logging.getLogger(__name__)


def _issue_urgency_score(issue, today):
    priority_weight = {
        'highest': 90,
        'high': 72,
        'medium': 45,
        'low': 22,
        'lowest': 10,
    }
    status_weight = {
        'in_progress': 18,
        'in_review': 16,
        'testing': 14,
        'todo': 10,
        'backlog': 4,
    }
    score = priority_weight.get(str(issue.priority or '').lower(), 30)
    score += status_weight.get(str(issue.status or '').lower(), 8)
    if not issue.assignee_id:
        score += 18
    if issue.due_date:
        days = (issue.due_date - today).days
        if days < 0:
            score += 34 + min(20, abs(days))
        elif days == 0:
            score += 30
        elif days <= 3:
            score += 18
        elif days <= 7:
            score += 10
    if issue.status in {'in_progress', 'in_review', 'testing'} and issue.status_changed_at:
        age_days = max(0, (timezone.now() - issue.status_changed_at).days)
        if age_days >= 7:
            score += 16
        elif age_days >= 3:
            score += 8
    return score


def _project_command_center(project):
    today = timezone.localdate()
    issues = list(project.issues.select_related('assignee', 'sprint').all()[:300])
    open_issues = [issue for issue in issues if issue.status != 'done']
    completed_count = len([issue for issue in issues if issue.status == 'done'])
    blocked_count = Blocker.objects.filter(
        organization=project.organization,
        sprint__project=project,
        status='active',
    ).count()
    unassigned_count = len([issue for issue in open_issues if not issue.assignee_id])
    overdue_count = len([issue for issue in open_issues if issue.due_date and issue.due_date < today])
    in_progress_count = len([issue for issue in open_issues if issue.status in {'in_progress', 'in_review', 'testing'}])
    active_sprints = project.sprints.filter(status='active').count()

    risk_score = 100
    risk_score -= min(30, blocked_count * 8)
    risk_score -= min(24, overdue_count * 6)
    risk_score -= min(20, unassigned_count * 4)
    if project.issues.count() and completed_count == 0:
        risk_score -= 10
    if not active_sprints:
        risk_score -= 8
    risk_score = max(5, min(100, risk_score))
    if risk_score >= 76:
        posture = 'healthy'
    elif risk_score >= 52:
        posture = 'watch'
    else:
        posture = 'at_risk'

    ranked = sorted(
        open_issues,
        key=lambda item: (-_issue_urgency_score(item, today), item.due_date or today + timedelta(days=365), item.id),
    )[:5]
    priority_issues = []
    for index, issue in enumerate(ranked, start=1):
        due_label = 'No due date'
        if issue.due_date:
            days = (issue.due_date - today).days
            if days < 0:
                due_label = f'{abs(days)} day(s) overdue'
            elif days == 0:
                due_label = 'Due today'
            elif days == 1:
                due_label = 'Due tomorrow'
            else:
                due_label = f'Due in {days} day(s)'
        reason_bits = [issue.priority or 'medium', issue.status or 'todo', due_label]
        if not issue.assignee_id:
            reason_bits.append('unassigned')
        priority_issues.append({
            'rank': index,
            'id': issue.id,
            'key': issue.key,
            'title': issue.title,
            'priority': issue.priority,
            'status': issue.status,
            'assignee_name': issue.assignee.get_full_name() if issue.assignee else None,
            'sprint_name': issue.sprint.name if issue.sprint else None,
            'due_date': issue.due_date,
            'score': _issue_urgency_score(issue, today),
            'reason': ', '.join(reason_bits),
            'url': f'/issues/{issue.id}',
        })

    recommendations = []
    if blocked_count:
        recommendations.append({'label': 'Clear active blockers', 'detail': f'{blocked_count} active blocker(s) are attached to this project.', 'href': '/blockers'})
    if overdue_count:
        recommendations.append({'label': 'Recover overdue issues', 'detail': f'{overdue_count} open issue(s) are past due.', 'href': f'/projects/{project.id}/backlog'})
    if unassigned_count:
        recommendations.append({'label': 'Assign owners', 'detail': f'{unassigned_count} open issue(s) need an assignee.', 'href': f'/projects/{project.id}'})
    if not active_sprints:
        recommendations.append({'label': 'Start sprint rhythm', 'detail': 'No active sprint is currently carrying the project.', 'href': f'/projects/{project.id}/manage'})
    if not recommendations:
        recommendations.append({'label': 'Keep flow visible', 'detail': 'Project delivery signals look stable. Review priority issues and keep scope current.', 'href': f'/projects/{project.id}'})

    return {
        'risk_score': risk_score,
        'posture': posture,
        'blocked_count': blocked_count,
        'overdue_count': overdue_count,
        'unassigned_count': unassigned_count,
        'in_progress_count': in_progress_count,
        'completed_count': completed_count,
        'open_count': len(open_issues),
        'active_sprints': active_sprints,
        'priority_issues': priority_issues,
        'recommendations': recommendations[:4],
    }


def _track_view_activity(request, obj, title, description=""):
    try:
        content_type = ContentType.objects.get_for_model(obj)
        cutoff = timezone.now() - timedelta(minutes=30)
        exists = UnifiedActivity.objects.filter(
            organization=request.user.organization,
            user=request.user,
            activity_type='viewed',
            content_type=content_type,
            object_id=obj.id,
            created_at__gte=cutoff,
        ).exists()
        if not exists:
            UnifiedActivity.objects.create(
                organization=request.user.organization,
                user=request.user,
                activity_type='viewed',
                content_type=content_type,
                object_id=obj.id,
                title=title,
                description=description[:200] if description else '',
            )
    except Exception:
        logger.exception("Failed to track view activity", extra={"user_id": getattr(request.user, "id", None)})


def _resolve_issue_by_ref(organization, issue_ref):
    """
    Resolve by DB id, exact issue key, then by unique key suffix (e.g. KEY-113 for ref=113).
    """
    ref = str(issue_ref).strip()
    if not ref:
        return None

    org_filter = Q(organization=organization) | Q(project__organization=organization)
    base_qs = Issue.objects.filter(org_filter)

    if ref.isdigit():
        issue = base_qs.filter(id=int(ref)).first()
        if issue:
            return issue

    issue = base_qs.filter(key__iexact=ref).order_by('-updated_at').first()
    if issue:
        return issue

    if ref.isdigit():
        matches = base_qs.filter(key__iendswith=f'-{ref}').order_by('-updated_at')
        if matches.count() == 1:
            return matches.first()

    return None


def _notify_issue_assignment(actor, issue, assignee_id):
    if not assignee_id:
        return
    if assignee_id == getattr(actor, 'id', None):
        return
    assignee = User.objects.filter(id=assignee_id, organization=actor.organization).first()
    if not assignee:
        return
    create_notification(
        user=assignee,
        notification_type='issue_assigned',
        title=f'Issue {issue.key} assigned to you',
        message=f'{actor.get_full_name() or actor.username} assigned {issue.title} to you',
        link=f'/issues/{issue.id}',
    )


def _notify_issue_status_change(actor, issue, from_status, to_status):
    if from_status == to_status:
        return
    recipients = {}
    if issue.assignee_id and issue.assignee_id != getattr(actor, 'id', None):
        recipients[issue.assignee_id] = issue.assignee
    if issue.reporter_id and issue.reporter_id != getattr(actor, 'id', None):
        recipients[issue.reporter_id] = issue.reporter

    actor_name = actor.get_full_name() or actor.username
    for recipient in recipients.values():
        if not recipient:
            continue
        create_notification(
            user=recipient,
            notification_type='task',
            title=f'Issue {issue.key} moved to {to_status.replace("_", " ").title()}',
            message=f'{actor_name} moved {issue.title} from {from_status} to {to_status}',
            link=f'/issues/{issue.id}',
        )


def _feature_gate_response(user, feature_key, required_plan='professional'):
    subscription = get_or_create_subscription(user.organization)
    if subscription_supports_feature(subscription, feature_key):
        return None
    return Response({
        'error': f"'{feature_key}' is not available on the {subscription.plan.name} plan.",
        'feature': feature_key,
        'current_plan': subscription.plan.name,
        'required_plan': required_plan,
        'upgrade_hint': f'Upgrade to {required_plan} to use this feature.',
    }, status=402)

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def projects(request):
    """List or create projects"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    if request.method == 'GET':
        projects = Project.objects.select_related('lead').filter(organization=request.user.organization)
        return Response([{
            'id': p.id,
            'name': p.name,
            'key': p.key,
            'description': p.description,
            'lead': p.lead.get_full_name() if p.lead else None,
            'lead_id': p.lead_id,
            'lead_name': p.lead.get_full_name() if p.lead else None,
            'issue_count': p.issues.count(),
            'sprint_count': p.sprints.count(),
            'created_at': p.created_at.isoformat()
        } for p in projects])
    
    name = (request.data.get('name') or '').strip()
    if not name:
        return Response({'error': 'Project name is required'}, status=400)

    def normalize_key(value):
        token = re.sub(r'[^A-Z0-9]', '', (value or '').upper())
        return token[:10]

    raw_key = request.data.get('key')
    if raw_key:
        base_key = normalize_key(raw_key)
    else:
        # Derive a reasonable default key from project name.
        name_token = normalize_key(name)
        base_key = name_token[:6] if name_token else 'PRJ'

    if not base_key:
        base_key = 'PRJ'

    key = base_key
    suffix = 2
    while Project.objects.filter(key=key).exists():
        suffix_text = str(suffix)
        key = f"{base_key[:max(1, 10 - len(suffix_text))]}{suffix_text}"
        suffix += 1
        if suffix > 999:
            return Response({'error': 'Unable to generate unique project key'}, status=400)

    # Resolve an optional lead — frontend may send `lead_id` as a string or
    # number. We validate against the org so cross-tenant ids never land.
    lead = request.user
    lead_ref = request.data.get('lead_id', request.data.get('lead'))
    if lead_ref not in (None, '', 0, '0'):
        try:
            lead_id = int(lead_ref)
        except (TypeError, ValueError):
            return Response({'error': 'lead_id must be an integer'}, status=400)
        candidate = User.objects.filter(id=lead_id, organization=request.user.organization).first()
        if not candidate:
            return Response({'error': 'Lead user not found in this workspace'}, status=400)
        lead = candidate

    # Create the project + default board + columns as a single atomic unit so
    # we never leave a half-built project behind on partial failure.
    from django.db import transaction

    try:
        with transaction.atomic():
            project = Project.objects.create(
                organization=request.user.organization,
                name=name,
                key=key,
                description=(request.data.get('description') or '').strip(),
                lead=lead,
            )
            board = Board.objects.create(
                organization=request.user.organization,
                project=project,
                name='Backlog',
                board_type='kanban',
            )
            for i, col_name in enumerate(['To Do', 'In Progress', 'In Review', 'Done']):
                Column.objects.create(board=board, name=col_name, order=i)
    except IntegrityError:
        return Response({'error': 'Project key already exists. Please try again.'}, status=400)
    except Exception as exc:  # pragma: no cover - defensive
        logger.exception("Failed to create project: %s", exc)
        return Response({'error': f'Could not create project: {exc}'}, status=400)

    return Response({
        'id': project.id,
        'name': project.name,
        'key': project.key,
        'description': project.description,
        'lead_id': project.lead_id,
        'lead_name': project.lead.get_full_name() if project.lead else None,
        'board_id': board.id,
        'created_at': project.created_at.isoformat(),
    }, status=201)

@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_project(request, project_id):
    """Delete a project"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    try:
        project = Project.objects.get(id=project_id, organization=request.user.organization)
        project.delete()
        return Response({'message': 'Project deleted successfully'})
    except Project.DoesNotExist:
        return Response({'error': 'Project not found'}, status=404)

@api_view(['GET', 'PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def project_detail(request, project_id):
    """Get project details with sprints and stats"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    try:
        project = Project.objects.select_related('lead').get(id=project_id, organization=request.user.organization)
        _track_view_activity(
            request,
            project,
            project.name,
            project.description,
        )
    except Project.DoesNotExist:
        return Response({'error': 'Project not found'}, status=404)

    if request.method in ['PUT', 'PATCH']:
        is_admin = getattr(request.user, 'role', '') == 'admin'
        is_project_lead = project.lead_id == request.user.id
        if not is_admin and not is_project_lead:
            return Response({'error': 'Permission denied for this project'}, status=403)

        if 'name' in request.data:
            project.name = (request.data.get('name') or '').strip()

        if 'description' in request.data:
            project.description = request.data.get('description') or ''

        if 'lead_id' in request.data or 'lead' in request.data:
            lead_ref = request.data.get('lead_id', request.data.get('lead'))
            if lead_ref in (None, ''):
                project.lead = None
            else:
                lead = User.objects.filter(
                    id=lead_ref,
                    organization=request.user.organization,
                ).first()
                if not lead:
                    return Response({'error': 'Lead user not found in organization'}, status=400)
                project.lead = lead

        if not project.name:
            return Response({'error': 'Project name is required'}, status=400)

        project.save()

    sprints = project.sprints.all().order_by('-start_date')
    command_center = _project_command_center(project)

    return Response({
        'id': project.id,
        'name': project.name,
        'key': project.key,
        'description': project.description,
        'lead': project.lead.get_full_name() if project.lead else None,
        'lead_id': project.lead_id,
        'lead_name': project.lead.get_full_name() if project.lead else None,
        'issue_count': project.issues.count(),
        'completed_issues': command_center.get('completed_count', 0),
        'active_issues': command_center.get('open_count', 0),
        'command_center': command_center,
        'boards': [{
            'id': b.id,
            'name': b.name,
        } for b in project.boards.all()],
        'sprints': [{
            'id': s.id,
            'name': s.name,
            'start_date': s.start_date.isoformat(),
            'end_date': s.end_date.isoformat(),
            'status': s.status,
            'goal': s.goal,
            'issue_count': s.issues.count(),
            'completed_count': s.issues.filter(status='done').count(),
            'blocked_count': s.blocked_count,
        } for s in sprints]
    })

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def sprints(request, project_id):
    """List or create sprints"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    try:
        project = Project.objects.get(id=project_id, organization=request.user.organization)
    except Project.DoesNotExist:
        return Response({'error': 'Project not found'}, status=404)
    
    if request.method == 'GET':
        sprints = project.sprints.all().order_by('-start_date')
        return Response([{
            'id': s.id,
            'name': s.name,
            'start_date': s.start_date.isoformat(),
            'end_date': s.end_date.isoformat(),
            'status': s.status,
            'goal': s.goal,
            'issue_count': s.issues.count(),
            'completed_count': s.issues.filter(status='done').count(),
            'blocked_count': s.blocked_count,
        } for s in sprints])
    
    from datetime import date as _date

    name = (request.data.get('name') or '').strip()
    start_raw = request.data.get('start_date')
    end_raw = request.data.get('end_date')
    if not name:
        return Response({'error': 'name is required'}, status=400)
    if not start_raw or not end_raw:
        return Response({'error': 'start_date and end_date are required'}, status=400)

    def _parse_date(value, field):
        if isinstance(value, _date):
            return value
        try:
            return _date.fromisoformat(str(value)[:10])
        except (TypeError, ValueError):
            raise ValueError(f'{field} must be a valid ISO date (YYYY-MM-DD)')

    try:
        start_date = _parse_date(start_raw, 'start_date')
        end_date = _parse_date(end_raw, 'end_date')
    except ValueError as exc:
        return Response({'error': str(exc)}, status=400)

    if end_date < start_date:
        return Response({'error': 'end_date must be on or after start_date'}, status=400)

    try:
        sprint = Sprint.objects.create(
            organization=request.user.organization,
            project=project,
            name=name,
            start_date=start_date,
            end_date=end_date,
            goal=(request.data.get('goal') or '').strip(),
        )
    except Exception as exc:  # pragma: no cover - defensive
        logger.exception("Failed to create sprint: %s", exc)
        return Response({'error': f'Could not create sprint: {exc}'}, status=400)

    return Response({
        'id': sprint.id,
        'name': sprint.name,
        'start_date': sprint.start_date.isoformat(),
        'end_date': sprint.end_date.isoformat(),
        'goal': sprint.goal,
        'status': sprint.status,
        'project_id': sprint.project_id,
    }, status=201)

@api_view(['GET', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated])
def sprint_detail(request, sprint_id):
    """Get, update, or delete sprint with all issues"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    try:
        sprint = Sprint.objects.get(id=sprint_id, organization=request.user.organization)
    except Sprint.DoesNotExist:
        return Response({'error': 'Sprint not found'}, status=404)
    
    if request.method == 'GET':
        _track_view_activity(
            request,
            sprint,
            sprint.name,
            sprint.goal or '',
        )
        issues = sprint.issues.all()
        return Response({
            'id': sprint.id,
            'name': sprint.name,
            'project_id': sprint.project.id,
            'project_name': sprint.project.name,
            'start_date': sprint.start_date.isoformat(),
            'end_date': sprint.end_date.isoformat(),
            'goal': sprint.goal,
            'status': sprint.status,
            'issue_count': issues.count(),
            'completed': issues.filter(status='done').count(),
            'in_progress': issues.filter(status='in_progress').count(),
            'todo': issues.filter(status='todo').count(),
            'blocked': sprint.blocked_count,
            'decisions': sprint.decisions_made,
            'issues': [{
                'id': i.id,
                'key': i.key,
                'title': i.title,
                'description': i.description,
                'status': i.status,
                'priority': i.priority,
                'issue_type': i.issue_type,
                'assignee': i.assignee.get_full_name() if i.assignee else None,
                'assignee_id': i.assignee_id,
                'story_points': i.story_points,
                'due_date': i.due_date.isoformat() if i.due_date else None,
            } for i in issues]
        })
    
    if request.method == 'PUT':
        if sprint.project_id and not has_project_permission(request.user, Permission.EDIT_SPRINT.value, sprint.project_id):
            return Response({'error': 'Permission denied for this project'}, status=403)
        if 'name' in request.data:
            sprint.name = request.data['name']
        if 'goal' in request.data:
            sprint.goal = request.data['goal']
        if 'status' in request.data:
            sprint.status = request.data['status']
        if 'start_date' in request.data:
            sprint.start_date = request.data['start_date']
        if 'end_date' in request.data:
            sprint.end_date = request.data['end_date']
        
        sprint.save()
        issues = sprint.issues.all()
        return Response({
            'id': sprint.id,
            'name': sprint.name,
            'status': sprint.status,
            'issue_count': issues.count(),
            'issues': [{
                'id': i.id,
                'key': i.key,
                'title': i.title,
                'status': i.status,
            } for i in issues]
        })
    
    if request.method == 'DELETE':
        if sprint.project_id and not has_project_permission(request.user, Permission.DELETE_SPRINT.value, sprint.project_id):
            return Response({'error': 'Permission denied for this project'}, status=403)
        sprint.delete()
        return Response({'message': 'Sprint deleted'})

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def issues(request, project_id):
    """List or create issues"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    try:
        project = Project.objects.get(id=project_id, organization=request.user.organization)
    except Project.DoesNotExist:
        return Response({'error': 'Project not found'}, status=404)
    
    if request.method == 'GET':
        issues = project.issues.all()
        
        sprint_id = request.GET.get('sprint_id')
        if sprint_id:
            issues = issues.filter(sprint_id=sprint_id)
        
        status_filter = request.GET.get('status')
        if status_filter:
            issues = issues.filter(status=status_filter)
        
        return Response([{
            'id': i.id,
            'key': i.key,
            'title': i.title,
            'description': i.description,
            'status': i.status,
            'priority': i.priority,
            'issue_type': i.issue_type,
            'assignee': i.assignee.get_full_name() if i.assignee else None,
            'assignee_id': i.assignee_id,
            'reporter': i.reporter.get_full_name(),
            'story_points': i.story_points,
            'sprint_id': i.sprint_id,
            'sprint_name': i.sprint.name if i.sprint else None,
            'due_date': i.due_date.isoformat() if i.due_date else None,
            'created_at': i.created_at.isoformat(),
            'labels': [l.name for l in i.labels.all()]
        } for i in issues])
    
    title = (request.data.get('title') or '').strip()
    if not title:
        return Response({'error': 'Title is required'}, status=400)
    if not has_project_permission(request.user, Permission.CREATE_ISSUE.value, project.id):
        return Response({'error': 'Permission denied for this project'}, status=403)

    board = project.boards.first()
    if not board:
        return Response({'error': 'No board found for project'}, status=400)

    column = board.columns.order_by('order').first()
    if not column:
        column = Column.objects.create(board=board, name='To Do', order=0)

    # Use max numeric suffix instead of count()+1 to avoid duplicate keys after deletions.
    prefix = f"{project.key}-"
    max_suffix = 0
    for existing_key in project.issues.filter(key__startswith=prefix).values_list('key', flat=True):
        suffix = existing_key[len(prefix):]
        if suffix.isdigit():
            max_suffix = max(max_suffix, int(suffix))
    issue_key = f"{project.key}-{max_suffix + 1}"

    def _optional_int(value, field_name):
        if value in (None, '', 'null'):
            return None
        try:
            return int(value)
        except (TypeError, ValueError):
            raise ValueError(f'{field_name} must be an integer')

    try:
        assignee_id = _optional_int(request.data.get('assignee_id'), 'assignee_id')
        sprint_id = _optional_int(request.data.get('sprint_id'), 'sprint_id')
        story_points = _optional_int(request.data.get('story_points'), 'story_points')
        parent_issue_id = _optional_int(request.data.get('parent_issue_id'), 'parent_issue_id')
    except ValueError as exc:
        return Response({'error': str(exc)}, status=400)

    if assignee_id and not User.objects.filter(id=assignee_id, organization=request.user.organization).exists():
        return Response({'error': 'Invalid assignee_id for this organization'}, status=400)

    if sprint_id and not Sprint.objects.filter(id=sprint_id, organization=request.user.organization, project=project).exists():
        return Response({'error': 'Invalid sprint_id for this project'}, status=400)

    if parent_issue_id and not Issue.objects.filter(id=parent_issue_id, project=project).exists():
        return Response({'error': 'Invalid parent_issue_id for this project'}, status=400)

    # Normalize empty due_date so Django doesn't try to parse "" as a date.
    due_date_raw = request.data.get('due_date')
    if due_date_raw in ('', None):
        due_date = None
    else:
        from datetime import date as _date
        try:
            due_date = _date.fromisoformat(str(due_date_raw)[:10])
        except (TypeError, ValueError):
            return Response({'error': 'due_date must be a valid ISO date (YYYY-MM-DD)'}, status=400)

    try:
        issue = Issue.objects.create(
            organization=request.user.organization,
            project=project,
            board=board,
            column=column,
            key=issue_key,
            title=title,
            description=request.data.get('description', ''),
            priority=request.data.get('priority', 'medium'),
            status='todo',
            reporter=request.user,
            assignee_id=assignee_id,
            story_points=story_points,
            issue_type=request.data.get('issue_type', 'task'),
            sprint_id=sprint_id,
            due_date=due_date,
            parent_issue_id=parent_issue_id
        )
    except Exception as exc:
        logger.exception("Failed to create issue: %s", exc)
        return Response({'error': str(exc)}, status=400)

    # Notification side-effects must never fail the create.
    try:
        _notify_issue_assignment(request.user, issue, issue.assignee_id)
    except Exception as exc:  # pragma: no cover - defensive
        logger.warning("issue %s created but assignment notify failed: %s", issue.id, exc)

    try:
        from apps.organizations.webhook_models import dispatch, EVENT_ISSUE_CREATED
        dispatch(
            organization=request.user.organization,
            event=EVENT_ISSUE_CREATED,
            payload={
                "issue": {
                    "id": issue.id,
                    "key": issue.key,
                    "title": issue.title,
                    "priority": issue.priority,
                    "issue_type": issue.issue_type,
                    "project_id": issue.project_id,
                    "sprint_id": issue.sprint_id,
                    "assignee_id": issue.assignee_id,
                },
                "actor_id": request.user.id,
            },
        )
    except Exception:
        pass

    return Response({
        'id': issue.id,
        'key': issue.key,
        'title': issue.title,
        'status': issue.status,
        'priority': issue.priority,
        'issue_type': issue.issue_type,
        'project_id': issue.project_id,
        'sprint_id': issue.sprint_id,
        'assignee_id': issue.assignee_id,
        'created_at': issue.created_at.isoformat(),
    }, status=201)

@api_view(['GET', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated])
def issue_detail(request, issue_id):
    """Get, update, or delete issue"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    issue = _resolve_issue_by_ref(request.user.organization, issue_id)
    if not issue:
        return Response({'error': 'Issue not found'}, status=404)
    if request.method == 'GET':
        try:
            _track_view_activity(
                request,
                issue,
                issue.title,
                issue.description,
            )
            comments = issue.comments.all()
            time_estimate = None
            if hasattr(issue, 'time_estimate') and issue.time_estimate:
                time_estimate = {
                    'original_estimate_minutes': issue.time_estimate.original_estimate_minutes,
                    'remaining_estimate_minutes': issue.time_estimate.remaining_estimate_minutes,
                }
            try:
                is_watching = issue.watchers.filter(id=request.user.id).exists()
                watchers_count = issue.watchers.count()
            except Exception:
                is_watching = False
                watchers_count = 0

            return Response({
                'id': issue.id,
                'key': issue.key,
                'title': issue.title,
                'description': issue.description,
                'status': issue.status,
                'priority': issue.priority,
                'issue_type': issue.issue_type,
                'assignee': issue.assignee.get_full_name() if issue.assignee else None,
                'assignee_id': issue.assignee_id,
                'assignee_name': issue.assignee.get_full_name() if issue.assignee else None,
                'reporter': issue.reporter.get_full_name() if issue.reporter else None,
                'reporter_name': issue.reporter.get_full_name() if issue.reporter else None,
                'story_points': issue.story_points,
                'sprint_id': issue.sprint_id,
                'sprint_name': issue.sprint.name if issue.sprint else None,
                'project_id': issue.project.id if issue.project_id else None,
                'due_date': issue.due_date.isoformat() if issue.due_date else None,
                'created_at': issue.created_at.isoformat() if issue.created_at else None,
                'updated_at': issue.updated_at.isoformat() if issue.updated_at else None,
                'labels': [l.name for l in issue.labels.all()],
                'code_review_status': issue.code_review_status,
                'pr_url': issue.pr_url,
                'branch_name': issue.branch_name,
                'commit_hash': issue.commit_hash,
                'ci_status': issue.ci_status,
                'ci_url': issue.ci_url,
                'test_coverage': issue.test_coverage,
                'is_watching': is_watching,
                'watchers_count': watchers_count,
                'time_estimate': time_estimate,
                'comments': [{
                    'id': c.id,
                    'author': c.author.get_full_name() if getattr(c, 'author', None) else 'Unknown',
                    'content': c.content,
                    'created_at': c.created_at.isoformat() if c.created_at else None
                } for c in comments]
            })
        except Exception as exc:
            return Response({'error': f'Issue load failed: {str(exc)}'}, status=500)
    
    if request.method == 'PUT':
        if not has_project_permission(request.user, Permission.EDIT_ISSUE.value, issue.project_id):
            return Response({'error': 'Permission denied for this project'}, status=403)
        old_status = issue.status
        old_assignee_id = issue.assignee_id
        transition = None
        transition_comment = (request.data.get('transition_comment') or request.data.get('comment') or '').strip()

        if 'status' in request.data and request.data['status'] != issue.status:
            target_status = request.data['status']
            transitions = WorkflowTransition.objects.filter(
                organization=request.user.organization,
                from_status=issue.status,
                to_status=target_status
            ).filter(Q(issue_type=issue.issue_type) | Q(issue_type=''))

            if not transitions.exists():
                # Fallback behavior: if no workflow is configured for this "from" status,
                # allow standard agile transitions so boards work without manual setup.
                has_rules_for_from_status = WorkflowTransition.objects.filter(
                    organization=request.user.organization,
                    from_status=issue.status
                ).filter(Q(issue_type=issue.issue_type) | Q(issue_type='')).exists()

                default_transitions = {
                    'backlog': {'todo'},
                    'todo': {'in_progress', 'done', 'backlog'},
                    'in_progress': {'in_review', 'testing', 'done', 'todo'},
                    'in_review': {'testing', 'done', 'in_progress'},
                    'testing': {'done', 'in_progress'},
                    'done': {'in_progress'},
                }

                allowed_by_default = target_status in default_transitions.get(issue.status, set())
                if has_rules_for_from_status or not allowed_by_default:
                    return Response({
                        'error': f'Cannot transition from {issue.status} to {target_status}',
                        'valid': False,
                    }, status=400)
                transition = None
            else:
                transition = transitions.first()

            errors = []

            next_assignee_id = request.data.get('assignee_id', issue.assignee_id)
            next_story_points = request.data.get('story_points', issue.story_points)

            if transition:
                if transition.requires_assignee and not next_assignee_id:
                    errors.append('Issue must be assigned')
                if transition.requires_story_points and not next_story_points:
                    errors.append('Issue must have story points')
                if transition.requires_comment and not transition_comment:
                    errors.append('Transition comment is required')

            if errors:
                return Response({'valid': False, 'errors': errors}, status=400)

        if 'assignee_id' in request.data:
            assignee_id = request.data.get('assignee_id')
            if assignee_id in ('', None, 'null'):
                request.data['assignee_id'] = None
            else:
                try:
                    assignee_id = int(assignee_id)
                except (TypeError, ValueError):
                    return Response({'error': 'assignee_id must be an integer'}, status=400)
                if not User.objects.filter(id=assignee_id, organization=request.user.organization).exists():
                    return Response({'error': 'Invalid assignee_id for this organization'}, status=400)
                request.data['assignee_id'] = assignee_id

        if 'title' in request.data:
            issue.title = request.data['title']
        if 'description' in request.data:
            issue.description = request.data['description']
        if 'status' in request.data:
            issue.status = request.data['status']
            # Update column based on status
            status_to_column = {
                'todo': 'To Do',
                'in_progress': 'In Progress',
                'in_review': 'In Review',
                'done': 'Done',
            }
            column_name = status_to_column.get(request.data['status'])
            if column_name and issue.board:
                try:
                    column = issue.board.columns.get(name=column_name)
                    issue.column = column
                except Column.DoesNotExist:
                    logger.info("Mapped board column does not exist", extra={"board_id": issue.board_id, "column_name": column_name})
        if 'priority' in request.data:
            issue.priority = request.data['priority']
        if 'assignee_id' in request.data:
            issue.assignee_id = request.data['assignee_id']
        if 'story_points' in request.data:
            issue.story_points = request.data['story_points']
        if 'due_date' in request.data:
            issue.due_date = request.data['due_date']
        if 'sprint_id' in request.data:
            sprint_id = request.data['sprint_id']
            if sprint_id:
                try:
                    sprint = Sprint.objects.get(id=sprint_id, project=issue.project, organization=request.user.organization)
                    issue.sprint = sprint
                except Sprint.DoesNotExist:
                    return Response({'error': 'Sprint not found in this project'}, status=400)
            else:
                issue.sprint = None
        
        issue.save()
        if issue.assignee_id and issue.assignee_id != old_assignee_id:
            _notify_issue_assignment(request.user, issue, issue.assignee_id)
        if issue.status != old_status:
            _notify_issue_status_change(request.user, issue, old_status, issue.status)
        if transition and issue.status != old_status:
            if transition_comment:
                IssueComment.objects.create(
                    issue=issue,
                    author=request.user,
                    content=f"[Transition {old_status} -> {issue.status}] {transition_comment}",
                )
            AuditLog.log(
                organization=request.user.organization,
                user=request.user,
                action='update',
                resource_type='issue_status_transition',
                resource_id=issue.id,
                details={
                    'issue_key': issue.key,
                    'from_status': old_status,
                    'to_status': issue.status,
                    'transition_id': transition.id,
                    'requires_comment': transition.requires_comment,
                    'comment_provided': bool(transition_comment),
                },
                request=request,
            )
        return Response({
            'message': 'Issue updated',
            'id': issue.id,
            'sprint_id': issue.sprint_id,
            'status': issue.status
        })
    
    if request.method == 'DELETE':
        if not has_project_permission(request.user, Permission.DELETE_ISSUE.value, issue.project_id):
            return Response({'error': 'Permission denied for this project'}, status=403)
        issue.delete()
        return Response({'message': 'Issue deleted'})

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def add_comment(request, issue_id):
    """Add comment to issue"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    try:
        issue = Issue.objects.get(id=issue_id, organization=request.user.organization)
    except Issue.DoesNotExist:
        return Response({'error': 'Issue not found'}, status=404)
    if not has_project_permission(request.user, Permission.EDIT_ISSUE.value, issue.project_id):
        return Response({'error': 'Permission denied for this project'}, status=403)
    
    # The IssueDetail UI posts {"body": "..."}; older flows use "content".
    raw_content = request.data.get('content', request.data.get('body', ''))
    content = (raw_content or '').strip()
    if not content:
        return Response({'error': 'content is required'}, status=400)

    try:
        comment = IssueComment.objects.create(
            issue=issue,
            author=request.user,
            content=content,
        )
    except Exception as exc:  # pragma: no cover - defensive
        logger.exception("Failed to create comment on issue %s: %s", issue_id, exc)
        return Response({'error': f'Could not create comment: {exc}'}, status=400)

    # Notifications must never fail the create — log and continue.
    try:
        actor_name = request.user.get_full_name() or request.user.username
        notified_ids = {request.user.id}
        if issue.assignee_id and issue.assignee_id not in notified_ids:
            create_notification(
                user=issue.assignee,
                notification_type='task',
                title=f'New comment on {issue.key}',
                message=f'{actor_name} commented on {issue.title}',
                link=f'/issues/{issue.id}',
            )
            notified_ids.add(issue.assignee_id)
        if issue.reporter_id and issue.reporter_id not in notified_ids:
            create_notification(
                user=issue.reporter,
                notification_type='task',
                title=f'New comment on {issue.key}',
                message=f'{actor_name} commented on {issue.title}',
                link=f'/issues/{issue.id}',
            )
    except Exception as exc:  # pragma: no cover - defensive
        logger.warning("comment %s created but notify failed: %s", comment.id, exc)

    return Response({
        'id': comment.id,
        'author': comment.author.get_full_name(),
        'content': comment.content,
        'body': comment.content,  # convenience for newer clients
        'created_at': comment.created_at.isoformat(),
    }, status=201)

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def labels(request, project_id):
    """List or create labels"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    try:
        project = Project.objects.get(id=project_id, organization=request.user.organization)
    except Project.DoesNotExist:
        return Response({'error': 'Project not found'}, status=404)
    
    if request.method == 'GET':
        labels = IssueLabel.objects.filter(organization=request.user.organization)
        return Response([{
            'id': l.id,
            'name': l.name,
            'color': l.color
        } for l in labels])
    
    name = (request.data.get('name') or '').strip()
    if not name:
        return Response({'error': 'name is required'}, status=400)
    try:
        label = IssueLabel.objects.create(
            organization=request.user.organization,
            name=name,
            color=request.data.get('color', '#4F46E5'),
        )
    except Exception as exc:  # pragma: no cover - defensive
        logger.exception("Failed to create label: %s", exc)
        return Response({'error': f'Could not create label: {exc}'}, status=400)
    return Response({'id': label.id, 'name': label.name, 'color': label.color}, status=201)

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def sprint_history(request):
    """Get past sprints"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    project_id = request.GET.get('project_id')
    
    if project_id:
        sprints = Sprint.objects.filter(
            organization=request.user.organization,
            project_id=project_id,
            end_date__lt=timezone.now().date()
        ).order_by('-end_date')[:20]
    else:
        sprints = Sprint.objects.filter(
            organization=request.user.organization,
            end_date__lt=timezone.now().date()
        ).order_by('-end_date')[:20]
    
    return Response([{
        'id': s.id,
        'name': s.name,
        'project_id': s.project.id,
        'project_name': s.project.name,
        'start_date': s.start_date.isoformat(),
        'end_date': s.end_date.isoformat(),
        'completed': s.issues.filter(status='done').count(),
        'total': s.issues.count(),
        'blocked': s.blocked_count,
    } for s in sprints])

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def project_roadmap(request, project_id):
    """Get project roadmap"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    try:
        project = Project.objects.get(id=project_id, organization=request.user.organization)
    except Project.DoesNotExist:
        return Response({'error': 'Project not found'}, status=404)
    
    sprints = project.sprints.all().order_by('start_date')
    return Response([{
        'id': s.id,
        'name': s.name,
        'start_date': s.start_date.isoformat(),
        'end_date': s.end_date.isoformat(),
        'status': s.status,
        'goal': s.goal,
        'issue_count': s.issues.count(),
        'completed': s.issues.filter(status='done').count(),
    } for s in sprints])

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def backlog(request, project_id):
    """Get or add issues to backlog"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    try:
        project = Project.objects.get(id=project_id, organization=request.user.organization)
    except Project.DoesNotExist:
        return Response({'error': 'Project not found'}, status=404)
    
    if request.method == 'GET':
        issues = project.issues.filter(in_backlog=True, sprint__isnull=True).select_related('assignee').order_by('-created_at')
        return Response({
            'project_id': project.id,
            'issue_count': issues.count(),
            'issues': [{
                'id': i.id,
                'key': i.key,
                'title': i.title,
                'description': i.description,
                'status': i.status,
                'priority': i.priority,
                'issue_type': i.issue_type,
                'assignee': i.assignee.get_full_name() if i.assignee else None,
                'assignee_id': i.assignee_id,
                'assignee_name': i.assignee.get_full_name() if i.assignee else None,
                'story_points': i.story_points,
                'created_at': i.created_at.isoformat(),
            } for i in issues]
        })
    
    issue_id = request.data.get('issue_id')
    if not issue_id:
        return Response({'error': 'issue_id required'}, status=400)
    
    try:
        issue = Issue.objects.get(id=issue_id, project=project)
        if not has_project_permission(request.user, Permission.EDIT_ISSUE.value, project.id):
            return Response({'error': 'Permission denied for this project'}, status=403)
        issue.in_backlog = True
        issue.sprint = None
        issue.save()
        return Response({'message': 'Issue added to backlog'})
    except Issue.DoesNotExist:
        return Response({'error': 'Issue not found'}, status=404)

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def board_detail(request, board_id):
    """Get board with columns and issues"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    try:
        board = Board.objects.get(id=board_id, organization=request.user.organization)
        columns = board.columns.all().order_by('order')
        
        columns_data = []
        for col in columns:
            issues = col.issues.all()
            columns_data.append({
                'id': col.id,
                'name': col.name,
                'order': col.order,
                'issue_count': issues.count(),
                'issues': [{
                    'id': i.id,
                    'key': i.key,
                    'title': i.title,
                    'status': i.status,
                    'priority': i.priority,
                    'assignee': i.assignee.get_full_name() if i.assignee else None,
                    'story_points': i.story_points,
                } for i in issues]
            })
        
        return Response({
            'id': board.id,
            'name': board.name,
            'project_id': board.project.id,
            'project_name': board.project.name,
            'columns': columns_data
        })
    except Board.DoesNotExist:
        return Response({'error': 'Board not found'}, status=404)

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def blockers(request):
    """List or create blockers"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    if request.method == 'GET':
        sprint_id = request.GET.get('sprint_id')
        blockers = Blocker.objects.filter(
            organization=request.user.organization,
            status='active'
        ).order_by('-created_at')
        
        if sprint_id:
            blockers = blockers.filter(sprint_id=sprint_id)
        
        return Response([{
            'id': b.id,
            'title': b.title,
            'description': b.description,
            'type': b.blocker_type,
            'status': b.status,
            'sprint_id': b.sprint.id if b.sprint else None,
            'sprint_name': b.sprint.name if b.sprint else None,
            'blocked_by': b.blocked_by.get_full_name(),
            'assigned_to': b.assigned_to.get_full_name() if b.assigned_to else None,
            'days_open': (timezone.now().date() - b.created_at.date()).days,
            'created_at': b.created_at.isoformat()
        } for b in blockers])
    
    sprint_id = request.data.get('sprint_id')
    if not sprint_id:
        return Response({'error': 'sprint_id required'}, status=400)
    
    try:
        sprint = Sprint.objects.get(id=sprint_id, organization=request.user.organization)
    except Sprint.DoesNotExist:
        return Response({'error': 'Sprint not found'}, status=404)
    if sprint.project_id and not has_project_permission(request.user, Permission.EDIT_SPRINT.value, sprint.project_id):
        return Response({'error': 'Permission denied for this project'}, status=403)

    assigned_to_id = request.data.get('assigned_to_id')
    if assigned_to_id in ('', None, 'null'):
        assigned_to_id = None
    if assigned_to_id is not None:
        try:
            assigned_to_id = int(assigned_to_id)
        except (TypeError, ValueError):
            return Response({'error': 'assigned_to_id must be an integer'}, status=400)
        if not User.objects.filter(id=assigned_to_id, organization=request.user.organization).exists():
            return Response({'error': 'Invalid assigned_to_id for this organization'}, status=400)
    
    title = (request.data.get('title') or '').strip()
    if not title:
        return Response({'error': 'title is required'}, status=400)
    description = (request.data.get('description') or '').strip()
    blocker_type = request.data.get('type', 'technical')

    # Conversation + Blocker must land together — atomic so we never leave a
    # phantom Conversation if the Blocker insert fails.
    from django.db import transaction

    try:
        with transaction.atomic():
            conversation = Conversation.objects.create(
                organization=request.user.organization,
                author=request.user,
                title=title,
                content=description,
                post_type='blocker',
            )
            blocker = Blocker.objects.create(
                organization=request.user.organization,
                conversation=conversation,
                sprint=sprint,
                title=title,
                description=description,
                blocker_type=blocker_type,
                blocked_by=request.user,
                assigned_to_id=assigned_to_id,
            )
    except Exception as exc:  # pragma: no cover - defensive
        logger.exception("Failed to create blocker: %s", exc)
        return Response({'error': f'Could not create blocker: {exc}'}, status=400)

    # Notifications must never fail the create — log and continue.
    try:
        actor_name = request.user.get_full_name() or request.user.username
        if blocker.assigned_to_id and blocker.assigned_to_id != request.user.id:
            create_notification(
                user=blocker.assigned_to,
                notification_type='task',
                title=f'Blocker assigned in {sprint.name}',
                message=f'{actor_name} assigned blocker "{blocker.title}" to you',
                link='/blockers',
            )
        if sprint.project and sprint.project.lead_id and sprint.project.lead_id != request.user.id:
            create_notification(
                user=sprint.project.lead,
                notification_type='system',
                title=f'New blocker in {sprint.name}',
                message=f'{actor_name} reported blocker "{blocker.title}"',
                link='/blockers',
            )
    except Exception as exc:  # pragma: no cover - defensive
        logger.warning("blocker %s created but notify failed: %s", blocker.id, exc)

    return Response({
        'id': blocker.id,
        'title': blocker.title,
        'description': blocker.description,
        'sprint_id': sprint.id,
        'status': blocker.status,
        'type': blocker.blocker_type,
        'assigned_to_id': blocker.assigned_to_id,
        'created_at': blocker.created_at.isoformat(),
    }, status=201)

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def resolve_blocker(request, blocker_id):
    """Mark blocker as resolved"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    try:
        blocker = Blocker.objects.get(id=blocker_id, organization=request.user.organization)
        if blocker.sprint and blocker.sprint.project_id:
            allowed = has_project_permission(request.user, Permission.EDIT_SPRINT.value, blocker.sprint.project_id)
        else:
            allowed = not blocker.project_id or has_project_permission(
                request.user, Permission.EDIT_ISSUE.value, blocker.project_id,
            )
        if not allowed:
            return Response({'error': 'Permission denied for this project'}, status=403)
        updated = Blocker.objects.filter(pk=blocker.id).exclude(status='resolved').update(
            status='resolved', resolved_at=timezone.now(),
        )
        if not updated:
            return Response({'message': 'Blocker resolved'})

        recipients = {}
        if blocker.blocked_by_id and blocker.blocked_by_id != request.user.id:
            recipients[blocker.blocked_by_id] = blocker.blocked_by
        if blocker.assigned_to_id and blocker.assigned_to_id != request.user.id:
            recipients[blocker.assigned_to_id] = blocker.assigned_to
        for recipient in recipients.values():
            if not recipient:
                continue
            create_notification(
                user=recipient,
                notification_type='system',
                title='Blocker resolved',
                message=f'{request.user.get_full_name() or request.user.username} resolved blocker "{blocker.title}"',
                link='/blockers',
            )
        return Response({'message': 'Blocker resolved'})
    except Blocker.DoesNotExist:
        return Response({'error': 'Blocker not found'}, status=404)

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def retrospectives(request, sprint_id):
    """Get or create retrospective for sprint"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    try:
        sprint = Sprint.objects.get(id=sprint_id, organization=request.user.organization)
    except Sprint.DoesNotExist:
        return Response({'error': 'Sprint not found'}, status=404)
    
    if request.method == 'GET':
        retro = Retrospective.objects.filter(sprint=sprint).first()
        if not retro:
            return Response({'error': 'No retrospective found'}, status=404)
        
        return Response({
            'id': retro.id,
            'sprint_id': sprint.id,
            'sprint_name': sprint.name,
            'what_went_well': retro.what_went_well,
            'what_needs_improvement': retro.what_needs_improvement,
            'action_items': retro.action_items,
            'recurring_issues': retro.recurring_issues,
            'positive_trends': retro.positive_trends,
            'created_at': retro.created_at.isoformat(),
            'created_by': retro.created_by.get_full_name()
        })
    
    def _ensure_list(value, fallback):
        if value is None:
            return fallback
        if isinstance(value, list):
            return value
        return fallback

    try:
        retro, created = Retrospective.objects.get_or_create(
            sprint=sprint,
            defaults={
                'organization': request.user.organization,
                'created_by': request.user,
                'what_went_well': _ensure_list(request.data.get('what_went_well'), []),
                'what_needs_improvement': _ensure_list(request.data.get('what_needs_improvement'), []),
                'action_items': _ensure_list(request.data.get('action_items'), []),
            },
        )
        if not created:
            retro.what_went_well = _ensure_list(request.data.get('what_went_well'), retro.what_went_well)
            retro.what_needs_improvement = _ensure_list(request.data.get('what_needs_improvement'), retro.what_needs_improvement)
            retro.action_items = _ensure_list(request.data.get('action_items'), retro.action_items)
            retro.save()
    except Exception as exc:  # pragma: no cover - defensive
        logger.exception("Failed to save retrospective for sprint %s: %s", sprint_id, exc)
        return Response({'error': f'Could not save retrospective: {exc}'}, status=400)

    return Response({
        'id': retro.id,
        'sprint_id': sprint.id,
        'message': 'Retrospective created' if created else 'Retrospective updated',
    }, status=201 if created else 200)

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def assign_issues_to_sprint(request, sprint_id):
    """Assign unlinked issues to sprint"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    try:
        sprint = Sprint.objects.get(id=sprint_id, organization=request.user.organization)
    except Sprint.DoesNotExist:
        return Response({'error': 'Sprint not found'}, status=404)
    if sprint.project_id and not has_project_permission(request.user, Permission.EDIT_SPRINT.value, sprint.project_id):
        return Response({'error': 'Permission denied for this project'}, status=403)
    
    # Get all issues in the project that are not assigned to any sprint
    unlinked_issues = Issue.objects.filter(
        project=sprint.project,
        sprint__isnull=True
    )
    
    count = unlinked_issues.update(sprint=sprint)
    
    return Response({
        'message': f'Assigned {count} issues to sprint',
        'assigned_count': count
    })

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def current_sprint(request):
    """Get current active sprint"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    today = timezone.now().date()
    # Prefer explicit active status (source of truth in project/sprint management UI),
    # then fall back to date-window active sprint for older data.
    sprint = Sprint.objects.filter(
        organization=request.user.organization,
        status='active'
    ).order_by('-start_date').first()

    if not sprint:
        sprint = Sprint.objects.filter(
            organization=request.user.organization,
            start_date__lte=today,
            end_date__gte=today
        ).order_by('-start_date').first()
    
    if not sprint:
        return Response(None)
    
    issues = sprint.issues.all()
    return Response({
        'id': sprint.id,
        'name': sprint.name,
        'project_id': sprint.project.id if sprint.project else None,
        'project_name': sprint.project.name if sprint.project else None,
        'start_date': sprint.start_date.isoformat(),
        'end_date': sprint.end_date.isoformat(),
        'goal': sprint.goal,
        'status': sprint.status,
        'issue_count': issues.count(),
        'completed': issues.filter(status='done').count(),
        'in_progress': issues.filter(status='in_progress').count(),
        'todo': issues.filter(status='todo').count(),
        'blocked': sprint.blocked_count,
        'decisions': sprint.decisions_made
    })


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def sprint_decision_analysis(request, sprint_id):
    """Get decision impact analysis for sprint"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    try:
        sprint = Sprint.objects.get(id=sprint_id, organization=request.user.organization)
    except Sprint.DoesNotExist:
        return Response({'error': 'Sprint not found'}, status=404)
    
    impacts = DecisionImpact.objects.filter(sprint=sprint).select_related('decision', 'issue')
    
    total_effort_added = sum(i.estimated_effort_change for i in impacts if i.estimated_effort_change > 0)
    total_effort_removed = sum(abs(i.estimated_effort_change) for i in impacts if i.estimated_effort_change < 0)
    blocked_issues = impacts.filter(impact_type='blocks').count()
    enabled_issues = impacts.filter(impact_type='enables').count()
    
    return Response({
        'sprint_id': sprint.id,
        'sprint_name': sprint.name,
        'total_effort_added': total_effort_added,
        'total_effort_removed': total_effort_removed,
        'blocked_issues': blocked_issues,
        'enabled_issues': enabled_issues,
        'decisions_impacting_sprint': impacts.values('decision').distinct().count()
    })


def _decision_debt_score(decision, today):
    impact_weight = {'low': 1.0, 'medium': 2.0, 'high': 3.5, 'critical': 5.0}.get(decision.impact_level or 'medium', 2.0)
    status_weight = {'proposed': 1.0, 'under_review': 1.2, 'approved': 1.5, 'implemented': 0.8}.get(decision.status or 'proposed', 1.0)
    anchor = decision.decided_at or decision.created_at
    age_days = max(0, (today - anchor.date()).days) if anchor else 0
    age_multiplier = 1.0 + min(45, age_days) / 30.0

    friction_bonus = 0.0
    if decision.implementation_deadline and decision.implementation_deadline.date() < today and decision.status in ['proposed', 'under_review', 'approved']:
        friction_bonus += 0.7
    if decision.sprint and decision.sprint.end_date and decision.sprint.end_date < today:
        friction_bonus += 0.8

    score = impact_weight * status_weight * age_multiplier * (1.0 + friction_bonus)
    interest_per_week = score * 0.12
    return round(score, 2), age_days, round(interest_per_week, 2)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def decision_debt_ledger(request):
    """Decision Debt Ledger: unresolved decision debt score + aging/paydown view."""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    gate = _feature_gate_response(request.user, 'decision_debt_ledger', required_plan='professional')
    if gate:
        return gate

    org = request.user.organization
    today = timezone.now().date()
    days = request.GET.get('days')
    try:
        days = int(days) if str(days).isdigit() else 14
    except Exception:
        days = 14
    days = max(7, min(90, days))

    base_qs = Decision.objects.filter(organization=org).select_related('sprint')
    scope = {'type': 'organization', 'id': None, 'label': 'Organization'}

    sprint_id = request.GET.get('sprint_id')
    project_id = request.GET.get('project_id')
    if sprint_id and str(sprint_id).isdigit():
        try:
            sprint = Sprint.objects.get(id=int(sprint_id), organization=org)
        except Sprint.DoesNotExist:
            return Response({'error': 'Sprint not found'}, status=404)
        if sprint.project_id and not has_project_permission(request.user, Permission.EDIT_SPRINT.value, sprint.project_id):
            return Response({'error': 'Permission denied for this project'}, status=403)
        base_qs = base_qs.filter(sprint=sprint)
        scope = {'type': 'sprint', 'id': sprint.id, 'label': sprint.name}
    elif project_id and str(project_id).isdigit():
        try:
            project = Project.objects.get(id=int(project_id), organization=org)
        except Project.DoesNotExist:
            return Response({'error': 'Project not found'}, status=404)
        if not has_project_permission(request.user, Permission.EDIT_SPRINT.value, project.id):
            return Response({'error': 'Permission denied for this project'}, status=403)
        base_qs = base_qs.filter(sprint__project=project)
        scope = {'type': 'project', 'id': project.id, 'label': project.name}

    unresolved_qs = base_qs.filter(
        Q(status__in=['proposed', 'under_review', 'approved']) |
        Q(status='implemented', review_completed_at__isnull=True)
    )
    unresolved = list(unresolved_qs)

    rows = []
    total_score = 0.0
    total_interest = 0.0
    overdue_count = 0
    for decision in unresolved:
        score, age_days, interest = _decision_debt_score(decision, today)
        total_score += score
        total_interest += interest
        if decision.implementation_deadline and decision.implementation_deadline.date() < today:
            overdue_count += 1
        rows.append({
            'decision_id': decision.id,
            'title': decision.title,
            'status': decision.status,
            'impact_level': decision.impact_level,
            'age_days': age_days,
            'debt_score': score,
            'interest_per_week': interest,
            'sprint_id': decision.sprint_id,
            'sprint_name': decision.sprint.name if decision.sprint else None,
            'link': f'/decisions/{decision.id}',
        })
    rows.sort(key=lambda item: item['debt_score'], reverse=True)

    unresolved_count = len(rows)
    avg_age_days = round(sum(item['age_days'] for item in rows) / unresolved_count, 1) if unresolved_count else 0.0

    aging_buckets = [
        {'label': '0-3d', 'count': 0, 'score': 0.0},
        {'label': '4-7d', 'count': 0, 'score': 0.0},
        {'label': '8-14d', 'count': 0, 'score': 0.0},
        {'label': '15+d', 'count': 0, 'score': 0.0},
    ]
    for row in rows:
        age = row['age_days']
        idx = 0 if age <= 3 else 1 if age <= 7 else 2 if age <= 14 else 3
        aging_buckets[idx]['count'] += 1
        aging_buckets[idx]['score'] += row['debt_score']
    for bucket in aging_buckets:
        bucket['score'] = round(bucket['score'], 2)

    window_start = timezone.now() - timedelta(days=days)
    new_unresolved = base_qs.filter(
        created_at__gte=window_start
    ).filter(
        Q(status__in=['proposed', 'under_review', 'approved']) |
        Q(status='implemented', review_completed_at__isnull=True)
    )
    resolved_recent = base_qs.filter(review_completed_at__gte=window_start)
    new_score = sum(_decision_debt_score(decision, today)[0] for decision in new_unresolved)
    resolved_score = sum(_decision_debt_score(decision, today)[0] for decision in resolved_recent)
    trend_delta = round(new_score - resolved_score, 2)

    paydown_actions = []
    for row in rows[:3]:
        paydown_actions.append({
            'decision_id': row['decision_id'],
            'action': f"Resolve or review '{row['title']}'",
            'expected_score_reduction': row['debt_score'],
        })
    if overdue_count > 0:
        paydown_actions.append({
            'decision_id': None,
            'action': f'Prioritize {overdue_count} overdue implementation decisions this week',
            'expected_score_reduction': round(min(total_score, overdue_count * 2.4), 2),
        })

    return Response({
        'scope': scope,
        'generated_at': timezone.now().isoformat(),
        'summary': {
            'decision_debt_score': round(total_score, 2),
            'interest_per_week': round(total_interest, 2),
            'unresolved_count': unresolved_count,
            'overdue_count': overdue_count,
            'avg_age_days': avg_age_days,
            'trend_delta': trend_delta,
            'trend_window_days': days,
        },
        'aging_buckets': aging_buckets,
        'top_items': rows[:5],
        'paydown_actions': paydown_actions[:5],
    })


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def sprint_autopilot(request, sprint_id):
    """Decision-coupled sprint autopilot: score + scope swap suggestions."""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)

    try:
        sprint = Sprint.objects.get(id=sprint_id, organization=request.user.organization)
    except Sprint.DoesNotExist:
        return Response({'error': 'Sprint not found'}, status=404)
    if sprint.project_id and not has_project_permission(request.user, Permission.EDIT_SPRINT.value, sprint.project_id):
        return Response({'error': 'Permission denied for this project'}, status=403)

    today = timezone.now().date()
    total_days = max(1, (sprint.end_date - sprint.start_date).days + 1)
    elapsed_days = max(0, min(total_days, (today - sprint.start_date).days + 1))
    progress_time = elapsed_days / total_days

    issues = list(sprint.issues.all().select_related('assignee', 'reporter'))
    total_issues = len(issues)
    done_issues = [i for i in issues if i.status == 'done']
    in_progress_issues = [i for i in issues if i.status in ['in_progress', 'in_review', 'testing']]
    todo_issues = [i for i in issues if i.status in ['todo', 'backlog']]
    completion_ratio = (len(done_issues) / total_issues) if total_issues else 0.0

    blockers_count = Blocker.objects.filter(
        organization=request.user.organization,
        sprint=sprint,
        status='active'
    ).count()

    sprint_decisions = Decision.objects.filter(
        organization=request.user.organization,
        sprint=sprint
    )
    unresolved_decisions = sprint_decisions.filter(
        Q(status__in=['proposed', 'under_review', 'approved']) |
        Q(status='implemented', review_completed_at__isnull=True)
    )
    unresolved_count = unresolved_decisions.count()

    decision_impacts = list(
        DecisionImpact.objects.filter(organization=request.user.organization, sprint=sprint)
        .select_related('issue', 'decision')
    )
    issue_exposure = {}
    for impact in decision_impacts:
        issue_id = impact.issue_id
        if issue_id not in issue_exposure:
            issue_exposure[issue_id] = 0.0
        weight = 1.8 if impact.impact_type in ['blocks', 'delays'] else 1.1 if impact.impact_type == 'changes' else 0.7
        issue_exposure[issue_id] += weight
        if impact.decision and impact.decision.review_completed_at is None:
            issue_exposure[issue_id] += 0.7

    # Goal probability model (0-100): progress vs time + operational risk penalties.
    base_probability = 55.0
    base_probability += (completion_ratio - progress_time) * 60.0
    base_probability -= min(20.0, len(in_progress_issues) * 2.5)
    base_probability -= min(22.0, unresolved_count * 4.0)
    base_probability -= min(15.0, blockers_count * 5.0)
    goal_probability = max(3.0, min(98.0, base_probability))

    risks = []
    if completion_ratio + 0.15 < progress_time:
        risks.append('Delivery pace is behind elapsed sprint time')
    if unresolved_count > 0:
        risks.append(f'{unresolved_count} unresolved decisions may affect execution')
    if blockers_count > 0:
        risks.append(f'{blockers_count} active blockers are reducing sprint predictability')
    if len(in_progress_issues) > max(3, total_issues // 2):
        risks.append('High in-progress load indicates potential WIP bottleneck')

    heatmap = []
    for issue in issues:
        exposure = issue_exposure.get(issue.id, 0.0)
        score = min(100, int(exposure * 22))
        if issue.status in ['in_progress', 'in_review', 'testing']:
            score = min(100, score + 10)
        heatmap.append({
            'issue_id': issue.id,
            'key': issue.key,
            'title': issue.title,
            'status': issue.status,
            'decision_exposure_score': score,
        })
    heatmap.sort(key=lambda row: row['decision_exposure_score'], reverse=True)

    drop_candidates = []
    for issue in todo_issues + in_progress_issues:
        exposure = issue_exposure.get(issue.id, 0.0)
        priority_weight = {'highest': 0, 'high': 1, 'medium': 2, 'low': 3, 'lowest': 4}.get(issue.priority or 'medium', 2)
        candidate_score = (exposure * 1.9) + (priority_weight * 0.8)
        if issue.status in ['in_progress', 'in_review', 'testing']:
            candidate_score += 0.8
        drop_candidates.append((issue, candidate_score))
    drop_candidates.sort(key=lambda row: row[1], reverse=True)

    backlog_candidates = list(
        Issue.objects.filter(
            organization=request.user.organization,
            project=sprint.project,
            sprint__isnull=True
        ).order_by('-priority', '-created_at')[:80]
    )
    add_candidates = []
    for issue in backlog_candidates:
        exposure = issue_exposure.get(issue.id, 0.0)
        priority_bonus = {'highest': 3.0, 'high': 2.2, 'medium': 1.2, 'low': 0.7, 'lowest': 0.3}.get(issue.priority or 'medium', 1.2)
        candidate_score = priority_bonus - (exposure * 1.5)
        add_candidates.append((issue, candidate_score))
    add_candidates.sort(key=lambda row: row[1], reverse=True)

    suggested_drops = []
    for issue, score in drop_candidates[:3]:
        suggested_drops.append({
            'issue_id': issue.id,
            'key': issue.key,
            'title': issue.title,
            'status': issue.status,
            'priority': issue.priority,
            'score': round(score, 2),
            'reason': 'High decision risk exposure with lower delivery value this sprint',
        })

    suggested_adds = []
    for issue, score in add_candidates[:3]:
        suggested_adds.append({
            'issue_id': issue.id,
            'key': issue.key,
            'title': issue.title,
            'status': issue.status,
            'priority': issue.priority,
            'score': round(score, 2),
            'reason': 'Lower decision dependency with higher projected sprint-fit value',
        })

    return Response({
        'sprint_id': sprint.id,
        'goal_probability': round(goal_probability, 1),
        'confidence_band': 'high' if goal_probability >= 75 else 'medium' if goal_probability >= 50 else 'low',
        'signals': {
            'completion_ratio': round(completion_ratio * 100, 1),
            'time_elapsed_ratio': round(progress_time * 100, 1),
            'unresolved_decisions': unresolved_count,
            'active_blockers': blockers_count,
            'in_progress_issues': len(in_progress_issues),
            'total_issues': total_issues,
        },
        'risks': risks[:6],
        'scope_swap': {
            'suggested_drops': suggested_drops,
            'suggested_adds': suggested_adds,
        },
        'decision_dependency_heatmap': heatmap[:10],
    })


def _evaluate_goal_probability(completion_ratio, time_elapsed_ratio, in_progress_count, unresolved_count, blockers_count):
    score = 55.0
    score += (completion_ratio - time_elapsed_ratio) * 60.0
    score -= min(20.0, in_progress_count * 2.5)
    score -= min(22.0, unresolved_count * 4.0)
    score -= min(15.0, blockers_count * 5.0)
    return max(3.0, min(98.0, score))


def _confidence_from_probability(probability):
    if probability >= 75:
        return 'high'
    if probability >= 50:
        return 'medium'
    return 'low'


def _parse_decision_twin_policy(source):
    confidence_order = {'low': 1, 'medium': 2, 'high': 3}
    policy = {
        'min_confidence_band': str(source.get('min_confidence_band') or 'medium').lower(),
        'min_probability_delta': float(source.get('min_probability_delta') or 1.0),
        'max_scope_changes': int(source.get('max_scope_changes') or 4),
        'allow_backlog_adds': str(source.get('allow_backlog_adds') if source.get('allow_backlog_adds') is not None else 'true').lower() in ['1', 'true', 'yes'],
        'enforce_policy': str(source.get('enforce_policy') if source.get('enforce_policy') is not None else 'true').lower() in ['1', 'true', 'yes'],
    }
    if policy['min_confidence_band'] not in confidence_order:
        policy['min_confidence_band'] = 'medium'
    policy['min_probability_delta'] = max(-10.0, min(25.0, policy['min_probability_delta']))
    policy['max_scope_changes'] = max(0, min(20, policy['max_scope_changes']))
    return policy


def _evaluate_scenario_guardrails(scenario, policy):
    confidence_order = {'low': 1, 'medium': 2, 'high': 3}
    required_confidence = confidence_order.get(policy.get('min_confidence_band') or 'medium', 2)
    current_confidence = confidence_order.get(scenario.get('confidence_band') or 'low', 1)
    drops = len((scenario.get('plan') or {}).get('drop_issue_ids') or [])
    adds = len((scenario.get('plan') or {}).get('add_issue_ids') or [])
    scope_changes = drops + adds
    delta = float(scenario.get('delta_vs_baseline') or 0.0)
    violations = []
    if current_confidence < required_confidence:
        violations.append(f"Confidence {scenario.get('confidence_band')} below policy minimum {policy.get('min_confidence_band')}")
    if delta < float(policy.get('min_probability_delta') or 0.0):
        violations.append(f"Projected uplift {delta} below minimum {policy.get('min_probability_delta')}")
    if scope_changes > int(policy.get('max_scope_changes') or 0):
        violations.append(f"Scope changes {scope_changes} exceed max {policy.get('max_scope_changes')}")
    if not bool(policy.get('allow_backlog_adds', True)) and adds > 0:
        violations.append('Backlog adds are disallowed by policy')
    return {
        'auto_apply_eligible': len(violations) == 0,
        'violations': violations,
        'scope_changes': scope_changes,
        'drops': drops,
        'adds': adds,
    }


def _build_decision_twin_payload(user, sprint, policy):
    today = timezone.now().date()
    total_days = max(1, (sprint.end_date - sprint.start_date).days + 1)
    elapsed_days = max(0, min(total_days, (today - sprint.start_date).days + 1))
    time_elapsed_ratio = elapsed_days / total_days

    issues = list(sprint.issues.all().select_related('assignee', 'reporter'))
    total_issues = len(issues)
    done_issues = [i for i in issues if i.status == 'done']
    in_progress_issues = [i for i in issues if i.status in ['in_progress', 'in_review', 'testing']]
    active_issues = [i for i in issues if i.status in ['todo', 'backlog', 'in_progress', 'in_review', 'testing']]
    completion_ratio = (len(done_issues) / total_issues) if total_issues else 0.0

    blockers_count = Blocker.objects.filter(
        organization=user.organization,
        sprint=sprint,
        status='active'
    ).count()

    unresolved_count = Decision.objects.filter(
        organization=user.organization,
        sprint=sprint
    ).filter(
        Q(status__in=['proposed', 'under_review', 'approved']) |
        Q(status='implemented', review_completed_at__isnull=True)
    ).count()

    decision_impacts = list(
        DecisionImpact.objects.filter(organization=user.organization, sprint=sprint)
        .select_related('issue', 'decision')
    )
    issue_exposure = {}
    for impact in decision_impacts:
        issue_id = impact.issue_id
        if issue_id not in issue_exposure:
            issue_exposure[issue_id] = 0.0
        weight = 1.8 if impact.impact_type in ['blocks', 'delays'] else 1.1 if impact.impact_type == 'changes' else 0.7
        issue_exposure[issue_id] += weight
        if impact.decision and impact.decision.review_completed_at is None:
            issue_exposure[issue_id] += 0.7

    drop_candidates = []
    for issue in active_issues:
        exposure = issue_exposure.get(issue.id, 0.0)
        priority_weight = {'highest': 0, 'high': 1, 'medium': 2, 'low': 3, 'lowest': 4}.get(issue.priority or 'medium', 2)
        score = (exposure * 1.9) + (priority_weight * 0.8)
        if issue.status in ['in_progress', 'in_review', 'testing']:
            score += 0.8
        drop_candidates.append((issue, score))
    drop_candidates.sort(key=lambda row: row[1], reverse=True)

    backlog_candidates = list(
        Issue.objects.filter(
            organization=user.organization,
            project=sprint.project,
            sprint__isnull=True
        ).order_by('-priority', '-created_at')[:80]
    )
    add_candidates = []
    for issue in backlog_candidates:
        exposure = issue_exposure.get(issue.id, 0.0)
        priority_bonus = {'highest': 3.0, 'high': 2.2, 'medium': 1.2, 'low': 0.7, 'lowest': 0.3}.get(issue.priority or 'medium', 1.2)
        score = priority_bonus - (exposure * 1.5)
        add_candidates.append((issue, score))
    add_candidates.sort(key=lambda row: row[1], reverse=True)

    baseline_probability = _evaluate_goal_probability(
        completion_ratio=completion_ratio,
        time_elapsed_ratio=time_elapsed_ratio,
        in_progress_count=len(in_progress_issues),
        unresolved_count=unresolved_count,
        blockers_count=blockers_count,
    )

    def to_preview_rows(pairs):
        rows = []
        for issue, score in pairs:
            rows.append({
                'issue_id': issue.id,
                'key': issue.key,
                'title': issue.title,
                'status': issue.status,
                'priority': issue.priority,
                'score': round(score, 2),
            })
        return rows

    baseline = {
        'id': 'baseline',
        'name': 'Baseline Plan',
        'summary': 'Keep current sprint scope and execution order.',
        'projected_goal_probability': round(baseline_probability, 1),
        'delta_vs_baseline': 0.0,
        'confidence_band': _confidence_from_probability(baseline_probability),
        'tradeoffs': ['No scope churn', 'Decision risk remains unchanged'],
        'evidence': [
            f'Completion {round(completion_ratio * 100, 1)}% vs time elapsed {round(time_elapsed_ratio * 100, 1)}%',
            f'{unresolved_count} unresolved decisions and {blockers_count} active blockers currently open',
        ],
        'plan': {'drop_issue_ids': [], 'add_issue_ids': [], 'create_decision_followups': False},
        'preview': {'drops': [], 'adds': []},
    }

    swap_drop_pairs = drop_candidates[:2]
    swap_add_pairs = add_candidates[:2]
    swap_drop_ids = [issue.id for issue, _ in swap_drop_pairs]
    swap_add_ids = [issue.id for issue, _ in swap_add_pairs]
    swap_exposure_reduction = sum(issue_exposure.get(issue.id, 0.0) for issue, _ in swap_drop_pairs)
    swap_probability = _evaluate_goal_probability(
        completion_ratio=completion_ratio,
        time_elapsed_ratio=time_elapsed_ratio,
        in_progress_count=max(0, len(in_progress_issues) - len([i for i, _ in swap_drop_pairs if i.status in ['in_progress', 'in_review', 'testing']])),
        unresolved_count=max(0, int(round(unresolved_count - min(unresolved_count, swap_exposure_reduction / 2.6)))),
        blockers_count=max(0, blockers_count - (1 if swap_exposure_reduction >= 2.0 else 0)),
    )
    scope_swap = {
        'id': 'scope_swap',
        'name': 'Scope Swap',
        'summary': 'Drop decision-heavy items and add low-dependency backlog work.',
        'projected_goal_probability': round(swap_probability, 1),
        'delta_vs_baseline': round(swap_probability - baseline_probability, 1),
        'confidence_band': _confidence_from_probability(swap_probability),
        'tradeoffs': ['Reduces decision risk quickly', 'May defer strategically important work'],
        'evidence': [
            f'Removes {len(swap_drop_ids)} high-exposure issues and introduces {len(swap_add_ids)} lower-risk issues',
            f'Estimated decision exposure reduction: {round(swap_exposure_reduction, 1)} points',
        ],
        'plan': {
            'drop_issue_ids': swap_drop_ids,
            'add_issue_ids': swap_add_ids,
            'create_decision_followups': True,
        },
        'preview': {
            'drops': to_preview_rows(swap_drop_pairs),
            'adds': to_preview_rows(swap_add_pairs),
        },
    }

    focus_drop_pairs = drop_candidates[:3]
    focus_drop_ids = [issue.id for issue, _ in focus_drop_pairs]
    focus_exposure_reduction = sum(issue_exposure.get(issue.id, 0.0) for issue, _ in focus_drop_pairs)
    focus_probability = _evaluate_goal_probability(
        completion_ratio=completion_ratio,
        time_elapsed_ratio=time_elapsed_ratio,
        in_progress_count=max(0, len(in_progress_issues) - len([i for i, _ in focus_drop_pairs if i.status in ['in_progress', 'in_review', 'testing']])),
        unresolved_count=max(0, int(round(unresolved_count - min(unresolved_count, focus_exposure_reduction / 2.0)))),
        blockers_count=max(0, blockers_count - (1 if focus_exposure_reduction >= 2.5 else 0)),
    )
    focus_mode = {
        'id': 'focus_mode',
        'name': 'Focus Mode',
        'summary': 'De-scope non-critical work to maximize delivery certainty.',
        'projected_goal_probability': round(focus_probability, 1),
        'delta_vs_baseline': round(focus_probability - baseline_probability, 1),
        'confidence_band': _confidence_from_probability(focus_probability),
        'tradeoffs': ['Fastest path to sprint completion', 'Lower breadth of delivered scope'],
        'evidence': [
            f'Reduces active WIP by up to {len(focus_drop_ids)} issues',
            f'Projected blocker/decision pressure reduction from de-scoping high-exposure items',
        ],
        'plan': {
            'drop_issue_ids': focus_drop_ids,
            'add_issue_ids': [],
            'create_decision_followups': True,
        },
        'preview': {
            'drops': to_preview_rows(focus_drop_pairs),
            'adds': [],
        },
    }

    scenarios = [baseline, scope_swap, focus_mode]
    eligible_scenarios = []
    for scenario in scenarios:
        policy_result = _evaluate_scenario_guardrails(scenario, policy)
        scenario['policy_result'] = policy_result
        if policy_result['auto_apply_eligible']:
            eligible_scenarios.append(scenario)
    scenarios.sort(key=lambda item: item['projected_goal_probability'], reverse=True)
    recommended = scenarios[0] if scenarios else baseline
    recommended_auto_apply = sorted(eligible_scenarios, key=lambda item: item['projected_goal_probability'], reverse=True)[0] if eligible_scenarios else None

    return {
        'sprint_id': sprint.id,
        'objective': 'Maximize sprint goal probability while controlling decision risk.',
        'generated_at': timezone.now().isoformat(),
        'signals': {
            'completion_ratio': round(completion_ratio * 100, 1),
            'time_elapsed_ratio': round(time_elapsed_ratio * 100, 1),
            'unresolved_decisions': unresolved_count,
            'active_blockers': blockers_count,
            'in_progress_issues': len(in_progress_issues),
            'total_issues': total_issues,
        },
        'recommended_scenario_id': recommended['id'],
        'recommended_auto_apply_scenario_id': recommended_auto_apply['id'] if recommended_auto_apply else None,
        'policy': policy,
        'scenarios': scenarios,
        'explainability': {
            'model_version': 'decision_twin_v1',
            'assumptions': [
                'Higher unresolved decision load lowers execution predictability.',
                'High WIP lowers throughput and increases context switching risk.',
                'Lower-dependency backlog items are safer substitutes under schedule pressure.',
            ],
        },
    }


def _apply_scope_swap_plan(user, sprint, drop_issue_ids, add_issue_ids, create_decision_followups, source_label):
    dropped = []
    for issue in Issue.objects.filter(organization=user.organization, sprint=sprint, id__in=drop_issue_ids):
        issue.sprint = None
        issue.in_backlog = True
        if issue.status != 'done':
            issue.status = 'backlog'
        issue.save()
        dropped.append({'issue_id': issue.id, 'key': issue.key, 'title': issue.title})

    added = []
    for issue in Issue.objects.filter(
        organization=user.organization,
        project=sprint.project,
        sprint__isnull=True,
        id__in=add_issue_ids
    ):
        issue.sprint = sprint
        issue.in_backlog = False
        if issue.status == 'backlog':
            issue.status = 'todo'
        issue.save()
        added.append({'issue_id': issue.id, 'key': issue.key, 'title': issue.title})

    created_followups = []
    if create_decision_followups:
        from apps.business.models import Task

        unresolved = Decision.objects.filter(
            organization=user.organization,
            sprint=sprint
        ).filter(
            Q(status__in=['proposed', 'under_review', 'approved']) |
            Q(status='implemented', review_completed_at__isnull=True)
        )[:5]

        for decision in unresolved:
            title = f"{source_label}: resolve decision #{decision.id}"
            if Task.objects.filter(organization=user.organization, decision=decision, title=title).exists():
                continue
            task = Task.objects.create(
                organization=user.organization,
                title=title,
                description=(
                    f"Auto-created while applying {source_label.lower()} plan for sprint '{sprint.name}'.\n\n"
                    f"Decision: {decision.title}\n"
                    f"Status: {decision.status}\n"
                    f"Action: provide resolution or updated outcome review."
                ),
                status='todo',
                priority='high' if decision.impact_level in ['high', 'critical'] else 'medium',
                assigned_to=decision.decision_maker,
                decision=decision,
                due_date=min(sprint.end_date, timezone.now().date() + timedelta(days=5)),
            )
            created_followups.append({'task_id': task.id, 'title': task.title, 'decision_id': decision.id})
            if decision.decision_maker and decision.decision_maker != user:
                create_notification(
                    user=decision.decision_maker,
                    notification_type='task',
                    title=f'{source_label} follow-up assigned',
                    message=f'Resolve decision "{decision.title}" for sprint "{sprint.name}"',
                    link='/business/tasks'
                )

    return {
        'dropped': dropped,
        'added': added,
        'decision_followups': created_followups,
    }


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def apply_sprint_autopilot_plan(request, sprint_id):
    """Apply suggested scope swap and create decision follow-up tasks."""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)

    try:
        sprint = Sprint.objects.get(id=sprint_id, organization=request.user.organization)
    except Sprint.DoesNotExist:
        return Response({'error': 'Sprint not found'}, status=404)

    drop_issue_ids = request.data.get('drop_issue_ids') or []
    add_issue_ids = request.data.get('add_issue_ids') or []
    create_decision_followups = bool(request.data.get('create_decision_followups', True))

    if not isinstance(drop_issue_ids, list) or not isinstance(add_issue_ids, list):
        return Response({'error': 'drop_issue_ids and add_issue_ids must be arrays'}, status=400)

    drop_issue_ids = [int(i) for i in drop_issue_ids[:10] if str(i).isdigit()]
    add_issue_ids = [int(i) for i in add_issue_ids[:10] if str(i).isdigit()]

    results = _apply_scope_swap_plan(
        user=request.user,
        sprint=sprint,
        drop_issue_ids=drop_issue_ids,
        add_issue_ids=add_issue_ids,
        create_decision_followups=create_decision_followups,
        source_label='Sprint Autopilot',
    )

    return Response({
        'message': 'Autopilot plan applied',
        'dropped_count': len(results['dropped']),
        'added_count': len(results['added']),
        'followups_created': len(results['decision_followups']),
        'dropped': results['dropped'],
        'added': results['added'],
        'decision_followups': results['decision_followups'],
    })


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def sprint_decision_twin(request, sprint_id):
    """Counterfactual scenario engine for sprint execution tradeoffs."""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    gate = _feature_gate_response(request.user, 'decision_twin', required_plan='professional')
    if gate:
        return gate

    try:
        sprint = Sprint.objects.get(id=sprint_id, organization=request.user.organization)
    except Sprint.DoesNotExist:
        return Response({'error': 'Sprint not found'}, status=404)
    if sprint.project_id and not has_project_permission(request.user, Permission.EDIT_SPRINT.value, sprint.project_id):
        return Response({'error': 'Permission denied for this project'}, status=403)

    policy = _parse_decision_twin_policy(request.GET)
    return Response(_build_decision_twin_payload(request.user, sprint, policy))


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def apply_sprint_decision_twin(request, sprint_id):
    """Apply selected counterfactual scenario generated by sprint_decision_twin."""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    gate = _feature_gate_response(request.user, 'decision_twin', required_plan='professional')
    if gate:
        return gate

    try:
        sprint = Sprint.objects.get(id=sprint_id, organization=request.user.organization)
    except Sprint.DoesNotExist:
        return Response({'error': 'Sprint not found'}, status=404)
    if sprint.project_id and not has_project_permission(request.user, Permission.EDIT_SPRINT.value, sprint.project_id):
        return Response({'error': 'Permission denied for this project'}, status=403)

    policy = _parse_decision_twin_policy(request.data)
    auto_apply = bool(request.data.get('auto_apply', False))
    scenario_id = request.data.get('scenario_id')
    create_decision_followups = bool(request.data.get('create_decision_followups', True))
    drop_issue_ids = request.data.get('drop_issue_ids')
    add_issue_ids = request.data.get('add_issue_ids')

    if auto_apply:
        twin_payload = _build_decision_twin_payload(request.user, sprint, policy)
        scenario_id = twin_payload.get('recommended_auto_apply_scenario_id')
        if not scenario_id:
            return Response({'error': 'No auto-apply eligible scenario under current policy'}, status=400)

    selected = None
    if not isinstance(drop_issue_ids, list) or not isinstance(add_issue_ids, list):
        twin_payload = _build_decision_twin_payload(request.user, sprint, policy)
        scenario_map = {row['id']: row for row in twin_payload.get('scenarios', [])}
        selected = scenario_map.get(scenario_id) if scenario_id else None
        if not selected:
            selected = scenario_map.get(twin_payload.get('recommended_scenario_id'))
        if not selected:
            return Response({'error': 'No applicable decision twin scenario available'}, status=400)
        plan = selected.get('plan') or {}
        drop_issue_ids = plan.get('drop_issue_ids') or []
        add_issue_ids = plan.get('add_issue_ids') or []
        create_decision_followups = bool(plan.get('create_decision_followups', create_decision_followups))
        scenario_id = selected.get('id')

    if selected is None:
        twin_payload = _build_decision_twin_payload(request.user, sprint, policy)
        scenario_map = {row['id']: row for row in twin_payload.get('scenarios', [])}
        selected = scenario_map.get(scenario_id) if scenario_id else None
    if selected and bool(policy.get('enforce_policy', True)):
        policy_result = selected.get('policy_result') or _evaluate_scenario_guardrails(selected, policy)
        if not policy_result.get('auto_apply_eligible'):
            return Response({
                'error': 'Scenario violates decision twin policy',
                'policy_violations': policy_result.get('violations') or [],
            }, status=400)

    drop_issue_ids = [int(i) for i in (drop_issue_ids or [])[:10] if str(i).isdigit()]
    add_issue_ids = [int(i) for i in (add_issue_ids or [])[:10] if str(i).isdigit()]

    results = _apply_scope_swap_plan(
        user=request.user,
        sprint=sprint,
        drop_issue_ids=drop_issue_ids,
        add_issue_ids=add_issue_ids,
        create_decision_followups=create_decision_followups,
        source_label='Decision Twin',
    )

    return Response({
        'message': 'Decision twin scenario applied',
        'scenario_id': scenario_id,
        'policy': policy,
        'dropped_count': len(results['dropped']),
        'added_count': len(results['added']),
        'followups_created': len(results['decision_followups']),
        'dropped': results['dropped'],
        'added': results['added'],
        'decision_followups': results['decision_followups'],
    })

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def retrospective_insights(request):
    """Get aggregated retrospective insights"""
    if not hasattr(request.user, 'organization') or not request.user.organization:
        return Response({'error': 'User does not have an organization'}, status=400)
    
    retrospectives = Retrospective.objects.filter(
        organization=request.user.organization
    ).order_by('-created_at')[:10]
    
    recurring_issues = {}
    recent_action_items = []
    
    for retro in retrospectives:
        for issue in retro.recurring_issues:
            if isinstance(issue, dict):
                keyword = issue.get('keyword', issue)
                recurring_issues[keyword] = recurring_issues.get(keyword, 0) + 1
            else:
                recurring_issues[issue] = recurring_issues.get(issue, 0) + 1
        
        recent_action_items.extend(retro.action_items[:3])
    
    recurring_list = [
        {'keyword': k, 'count': v}
        for k, v in sorted(recurring_issues.items(), key=lambda x: x[1], reverse=True)
    ][:5]
    
    return Response({
        'recurring_issues': recurring_list,
        'recent_action_items': recent_action_items[:5]
    })
