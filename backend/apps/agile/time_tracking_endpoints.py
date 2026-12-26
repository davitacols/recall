from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from django.utils import timezone
from datetime import datetime, timedelta
from django.db.models import F, Sum, Q
from .time_tracking_models import WorkLog, TimeEstimate
from .models import Issue, Project, Sprint
from apps.organizations.permissions import has_project_permission, Permission
from apps.notifications.models import Notification

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def log_work(request, issue_id):
    """Log time spent on an issue"""
    try:
        issue = Issue.objects.get(id=issue_id, organization=request.user.organization)
    except Issue.DoesNotExist:
        return Response({'error': 'Issue not found'}, status=status.HTTP_404_NOT_FOUND)
    if not has_project_permission(request.user, Permission.EDIT_ISSUE.value, issue.project_id):
        return Response({'error': 'Permission denied for this project'}, status=status.HTTP_403_FORBIDDEN)
    
    time_spent = request.data.get('time_spent_minutes')
    description = request.data.get('description', '')
    started_at = request.data.get('started_at', timezone.now())
    
    if not time_spent or time_spent <= 0:
        return Response({'error': 'Invalid time_spent_minutes'}, status=status.HTTP_400_BAD_REQUEST)
    
    work_log = WorkLog.objects.create(
        organization=request.user.organization,
        issue=issue,
        user=request.user,
        time_spent_minutes=time_spent,
        description=description,
        started_at=started_at
    )
    
    # Update issue time_spent
    issue.time_spent = (issue.time_spent or 0) + time_spent
    issue.save()
    
    # Update remaining estimate if exists
    if hasattr(issue, 'time_estimate') and issue.time_estimate.remaining_estimate_minutes:
        issue.time_estimate.remaining_estimate_minutes = max(0, issue.time_estimate.remaining_estimate_minutes - time_spent)
        issue.time_estimate.save()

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
            title=f'Work logged on {issue.key}',
            message=f'{actor} logged {time_spent}m on "{issue.title}"',
            link=f'/issues/{issue.id}',
        )
    
    return Response({
        'id': work_log.id,
        'time_spent_minutes': work_log.time_spent_minutes,
        'description': work_log.description,
        'started_at': work_log.started_at,
        'user': work_log.user.email
    }, status=status.HTTP_201_CREATED)

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_work_logs(request, issue_id):
    """Get all work logs for an issue"""
    try:
        issue = Issue.objects.get(id=issue_id, organization=request.user.organization)
    except Issue.DoesNotExist:
        return Response({'error': 'Issue not found'}, status=status.HTTP_404_NOT_FOUND)
    if not has_project_permission(request.user, Permission.EDIT_ISSUE.value, issue.project_id):
        return Response({'error': 'Permission denied for this project'}, status=status.HTTP_403_FORBIDDEN)
    
    work_logs = WorkLog.objects.filter(issue=issue).select_related('user')
    
    return Response([{
        'id': log.id,
        'time_spent_minutes': log.time_spent_minutes,
        'description': log.description,
        'started_at': log.started_at,
        'user': log.user.email,
        'created_at': log.created_at
    } for log in work_logs])

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def set_time_estimate(request, issue_id):
    """Set time estimate for an issue"""
    try:
        issue = Issue.objects.get(id=issue_id, organization=request.user.organization)
    except Issue.DoesNotExist:
        return Response({'error': 'Issue not found'}, status=status.HTTP_404_NOT_FOUND)
    if not has_project_permission(request.user, Permission.EDIT_ISSUE.value, issue.project_id):
        return Response({'error': 'Permission denied for this project'}, status=status.HTTP_403_FORBIDDEN)
    
    original = request.data.get('original_estimate_minutes')
    remaining = request.data.get('remaining_estimate_minutes')
    
    estimate, created = TimeEstimate.objects.get_or_create(issue=issue)
    if original is not None:
        estimate.original_estimate_minutes = original
    if remaining is not None:
        estimate.remaining_estimate_minutes = remaining
    estimate.save()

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
            title=f'Time estimate updated for {issue.key}',
            message=f'{actor} updated estimates on "{issue.title}"',
            link=f'/issues/{issue.id}',
        )
    
    return Response({
        'original_estimate_minutes': estimate.original_estimate_minutes,
        'remaining_estimate_minutes': estimate.remaining_estimate_minutes
    })

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_burndown_chart(request, sprint_id):
    """Get burndown chart data for a sprint"""
    try:
        sprint = Sprint.objects.get(id=sprint_id, organization=request.user.organization)
    except Sprint.DoesNotExist:
        return Response({'error': 'Sprint not found'}, status=status.HTTP_404_NOT_FOUND)
    
    from .sprint_workflow import issue_rows, story_points

    rows = issue_rows(sprint)
    total, completed = story_points(rows)
    committed = sprint.committed_points if sprint.committed_points is not None else total
    start = sprint.start_date
    end = sprint.end_date
    if sprint.started_at:
        start = min(start, timezone.localtime(sprint.started_at).date())
    if sprint.completed_at:
        end = max(end, timezone.localtime(sprint.completed_at).date())
    elif sprint.status == 'active':
        end = max(end, timezone.localdate())
    cutoff = (timezone.localtime(sprint.completed_at).date() if sprint.completed_at else
              sprint.end_date if sprint.status == 'completed' else timezone.localdate())
    snapshots = {row.date: row.remaining_points for row in sprint.burndown_data.all()}
    first = min(snapshots, default=None)
    span = max(1, (end - start).days)
    # Keep long older sprints readable without issuing queries for each day.
    step = max(1, (span + 179) // 180)
    dates = ({start + timedelta(days=offset) for offset in range(0, span + 1, step)}
             | {start, end} | ({cutoff} if start <= cutoff <= end else set()))
    samples = iter(sorted(snapshots.items()))
    pending = next(samples, None)
    latest = None
    data = []
    for day in sorted(dates):
        while pending and pending[0] <= day:
            latest = pending[1]
            pending = next(samples, None)
        expected = round(committed * max(0, (sprint.end_date - day).days) /
                         max(1, (sprint.end_date - sprint.start_date).days), 1)
        actual = None
        if day <= cutoff and sprint.status == 'completed' and day == cutoff:
            actual = total - completed
        elif day <= cutoff and sprint.status == 'active' and day == cutoff:
            actual = total - completed
        elif day <= cutoff and first is not None and day >= first:
            actual = latest
        data.append({'date': day.isoformat(), 'ideal': min(committed, expected), 'actual': actual})
    return Response({
        'sprint_name': sprint.name, 'start_date': sprint.start_date, 'end_date': sprint.end_date,
        'total_points': total, 'data': data,
        'ideal_line': [{'date': point['date'], 'remaining': point['ideal']} for point in data],
        'actual_line': [{'date': point['date'], 'remaining': point['actual']}
                        for point in data if point['actual'] is not None],
        'remaining': total - completed if sprint.status in ('active', 'completed') else None,
    })


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def project_velocity(request, project_id):
    from .sprint_workflow import issue_rows, story_points

    project = Project.objects.filter(pk=project_id, organization=request.user.organization).first()
    if project is None:
        return Response({'error': 'Project not found'}, status=404)
    sprints = project.sprints.filter(status='completed').order_by(F('completed_at').desc(nulls_last=True), '-end_date', '-id')
    history = []
    for sprint in sprints[:10]:
        total, done = story_points(issue_rows(sprint))
        history.append({'id': sprint.id, 'name': sprint.name,
                        'committed': sprint.committed_points if sprint.committed_points is not None else total,
                        'completed': done})
    return Response({
        'committed': sum(row['committed'] for row in history) if history else None,
        'completed': sum(row['completed'] for row in history) if history else None,
        'history': list(reversed(history)),
    })


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_sprint_time_tracking(request, sprint_id):
    """Get time tracking summary for a sprint"""
    try:
        sprint = Sprint.objects.get(id=sprint_id, organization=request.user.organization)
    except Sprint.DoesNotExist:
        return Response({'error': 'Sprint not found'}, status=status.HTTP_404_NOT_FOUND)
    
    issues = sprint.issues.all()
    
    # Calculate totals
    total_estimated = 0
    total_logged = 0
    total_remaining = 0
    
    issue_data = []
    for issue in issues:
        logged = issue.work_logs.aggregate(total=Sum('time_spent_minutes'))['total'] or 0
        estimated = issue.time_estimate.original_estimate_minutes if hasattr(issue, 'time_estimate') else None
        remaining = issue.time_estimate.remaining_estimate_minutes if hasattr(issue, 'time_estimate') else None
        
        if estimated:
            total_estimated += estimated
        total_logged += logged
        if remaining:
            total_remaining += remaining
        
        issue_data.append({
            'id': issue.id,
            'key': issue.key,
            'title': issue.title,
            'status': issue.status,
            'estimated_minutes': estimated,
            'logged_minutes': logged,
            'remaining_minutes': remaining
        })
    
    return Response({
        'sprint_name': sprint.name,
        'total_estimated_minutes': total_estimated,
        'total_logged_minutes': total_logged,
        'total_remaining_minutes': total_remaining,
        'issues': issue_data
    })
