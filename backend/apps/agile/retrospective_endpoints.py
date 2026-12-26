from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from django.utils import timezone
from collections import Counter
from datetime import timedelta

from django.db import transaction
from django.db.models import Count, Q, Avg, F, DurationField
from django.db.models.functions import Coalesce, Now
from apps.agile.models import Sprint, Issue, Blocker, Retrospective
from apps.conversations.models import Conversation
from apps.organizations.permissions import Permission, has_project_permission
from .sprint_workflow import issue_rows, sprint_counts, story_points

@api_view(['POST'])
@permission_classes([IsAuthenticated])
@transaction.atomic
def auto_generate_retrospective(request, sprint_id):
    """Auto-generate retrospective from sprint data"""
    try:
        sprint = Sprint.objects.get(id=sprint_id, organization=request.user.organization)
    except Sprint.DoesNotExist:
        return Response({'error': 'Sprint not found'}, status=404)
    
    if not has_project_permission(request.user, Permission.EDIT_ISSUE.value, sprint.project_id):
        return Response({'error': 'You cannot edit the retrospective for this project.'}, status=403)
    sprint = Sprint.objects.select_for_update().get(pk=sprint.pk)
    # Check if retrospective already exists
    retro = Retrospective.objects.filter(sprint=sprint).first()
    if retro:
        return Response({'error': 'Retrospective already exists'}, status=400)
    
    # Analyze sprint data
    issues = issue_rows(sprint)
    total_issues = len(issues)
    completed_issues = sum(row['status'] == 'done' for row in issues)
    in_progress = sum(row['status'] in ('in_progress', 'in_review', 'testing') for row in issues)
    total_points, completed_points = story_points(issues)

    # Get blockers
    blockers = sprint.blockers.all()
    active_blockers = blockers.filter(status='active').count()
    resolved_blockers = blockers.filter(status='resolved').count()
    
    # Get sprint updates/conversations
    updates = sprint.updates.all()
    
    # Analyze what went well
    what_went_well = []
    if completed_issues > total_issues * 0.8:
        what_went_well.append('High completion rate - team delivered most planned work')
    if active_blockers == 0:
        what_went_well.append('No active blockers - smooth execution')
    if resolved_blockers > 0:
        what_went_well.append(f'Resolved {resolved_blockers} blockers - good problem solving')
    
    # Analyze what needs improvement
    what_needs_improvement = []
    if in_progress > 0:
        what_needs_improvement.append(f'{in_progress} issues still in progress - consider better estimation')
    if active_blockers > 0:
        what_needs_improvement.append(f'{active_blockers} active blockers - need faster resolution')
    if completed_issues < total_issues * 0.6:
        what_needs_improvement.append('Low completion rate - review capacity planning')
    
    # Extract action items from updates
    action_items = []
    for update in updates:
        if 'action' in update.content.lower() or 'todo' in update.content.lower():
            action_items.append(update.content[:100])
    
    # Detect recurring issues
    recurring_issues = []
    blocker_types = blockers.values('blocker_type').annotate(count=Count('id')).order_by('-count')
    for bt in blocker_types:
        if bt['count'] > 1:
            recurring_issues.append({
                'keyword': bt['blocker_type'],
                'count': bt['count']
            })
    
    # Create retrospective
    retro = Retrospective.objects.create(
        organization=request.user.organization,
        sprint=sprint,
        created_by=request.user,
        what_went_well=what_went_well,
        what_needs_improvement=what_needs_improvement,
        action_items=action_items,
        recurring_issues=recurring_issues
    )
    
    return Response({
        'id': retro.id,
        'sprint_id': sprint.id,
        'summary': {
            'total_issues': total_issues,
            'completed': completed_issues,
            'completion_rate': round(completed_issues / total_issues * 100, 1) if total_issues > 0 else 0,
            'story_points_completed': completed_points,
            'story_points_total': total_points,
            'blockers_resolved': resolved_blockers,
            'blockers_active': active_blockers
        },
        'what_went_well': what_went_well,
        'what_needs_improvement': what_needs_improvement,
        'action_items': action_items,
        'recurring_issues': recurring_issues
    })

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def sprint_analytics(request, sprint_id):
    """Get detailed sprint analytics"""
    try:
        sprint = Sprint.objects.get(id=sprint_id, organization=request.user.organization)
    except Sprint.DoesNotExist:
        return Response({'error': 'Sprint not found'}, status=404)
    
    rows = issue_rows(sprint)
    by_status = Counter(row['status'] for row in rows)
    by_priority = Counter(row['priority'] for row in rows)
    total_points, completed_points = story_points(rows)
    committed = sprint.committed_points if sprint.committed_points is not None else total_points
    blockers = sprint.blockers.all()
    blocker_types = blockers.values('blocker_type').annotate(count=Count('id'))
    assignees = {}
    for row in rows:
        name = (row['assignee'] or '').partition(' ')
        person = assignees.setdefault(row['assignee_id'], {
            'assignee__id': row['assignee_id'], 'assignee__first_name': name[0],
            'assignee__last_name': name[2], 'assigned_count': 0, 'completed_count': 0,
        })
        person['assigned_count'] += 1
        person['completed_count'] += row['status'] == 'done'

    return Response({
        'sprint_id': sprint.id,
        'sprint_name': sprint.name,
        'start_date': sprint.start_date.isoformat(),
        'end_date': sprint.end_date.isoformat(),
        'status': sprint.status,
        'issues': {
            'total': len(rows),
            'by_status': [{'status': key, 'count': count} for key, count in by_status.items()],
            'by_priority': [{'priority': key, 'count': count} for key, count in by_priority.items()]
        },
        'story_points': {
            'total': total_points,
            'completed': completed_points,
            'completion_percentage': round(completed_points / total_points * 100, 1) if total_points > 0 else 0
        },
        'blockers': {
            'total': blockers.count(),
            'active': blockers.filter(status='active').count(),
            'resolved': blockers.filter(status='resolved').count(),
            'by_type': list(blocker_types)
        },
        'team_performance': list(assignees.values()),
        'velocity': {
            'planned_points': committed,
            'completed_points': completed_points,
            'velocity': completed_points
        }
    })

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def sprint_trends(request):
    """Get sprint trends over time"""
    try:
        limit = max(1, min(100, int(request.query_params.get('limit', 10))))
    except ValueError:
        return Response({'error': 'Enter a valid limit.'}, status=400)
    
    sprints = Sprint.objects.filter(
        organization=request.user.organization,
        status='completed'
    ).order_by(F('completed_at').desc(nulls_last=True), '-end_date', '-id')[:limit]
    
    trends = []
    for sprint in sprints:
        rows = issue_rows(sprint)
        counts = sprint_counts(sprint, rows)
        completed, total = counts['completed'], counts['issue_count']
        _, completed_points = story_points(rows)

        trends.append({
            'sprint_id': sprint.id,
            'sprint_name': sprint.name,
            'end_date': sprint.end_date.isoformat(),
            'completion_rate': round(completed / total * 100, 1) if total > 0 else 0,
            'issues_completed': completed,
            'issues_total': total,
            'velocity': completed_points,
            'blockers': counts['blocked']
        })
    
    return Response({
        'sprints': trends,
        'avg_completion_rate': round(sum([t['completion_rate'] for t in trends]) / len(trends), 1) if trends else 0,
        'avg_velocity': round(sum([t['velocity'] for t in trends]) / len(trends), 1) if trends else 0
    })


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def rca_recurring_analysis(request):
    """Analyze recurring blockers/retrospective causes over a time window."""
    days = int(request.GET.get('days', 90) or 90)
    cutoff = timezone.now() - timezone.timedelta(days=max(7, min(365, days)))

    retrospectives = Retrospective.objects.filter(
        organization=request.user.organization,
        created_at__gte=cutoff,
    ).order_by('-created_at')[:100]
    blockers = Blocker.objects.filter(
        organization=request.user.organization,
        created_at__gte=cutoff,
    )

    cause_map = {}
    for retro in retrospectives:
        sprint_name = getattr(retro.sprint, 'name', '') if retro.sprint_id else ''
        for raw in (retro.recurring_issues or []):
            if isinstance(raw, dict):
                keyword = str(raw.get('keyword') or raw.get('title') or '').strip()
                count = int(raw.get('count') or 1)
                severity = int(raw.get('severity') or 1)
            else:
                keyword = str(raw).strip()
                count = 1
                severity = 1
            if not keyword:
                continue
            key = keyword.lower()
            bucket = cause_map.setdefault(key, {
                'keyword': keyword,
                'mentions': 0,
                'severity_weight': 0,
                'sprints': set(),
                'latest_seen': retro.created_at,
            })
            bucket['mentions'] += max(1, count)
            bucket['severity_weight'] += max(1, severity)
            if sprint_name:
                bucket['sprints'].add(sprint_name)
            if retro.created_at > bucket['latest_seen']:
                bucket['latest_seen'] = retro.created_at

    # `days_open` is not a column — elsewhere it is computed in Python as
    # (today - created_at).days. Annotating on it raised FieldError and took
    # this endpoint to a 500. Derive the same value in SQL instead: time from
    # creation to resolution, or to now while a blocker is still open.
    blocker_type_rows = list(
        blockers.values('blocker_type')
        .annotate(
            total=Count('id'),
            avg_days=Avg(
                (Coalesce('resolved_at', Now()) - F('created_at')),
                output_field=DurationField(),
            ),
        )
        .order_by('-total')[:10]
    )

    causes = []
    for _, row in cause_map.items():
        recurrence_rate = round(row['mentions'] / max(1, retrospectives.count()), 2)
        risk_score = round((row['mentions'] * 2) + row['severity_weight'] + (len(row['sprints']) * 1.5), 1)
        causes.append({
            'keyword': row['keyword'],
            'mentions': row['mentions'],
            'affected_sprints': len(row['sprints']),
            'recurrence_rate': recurrence_rate,
            'risk_score': risk_score,
            'latest_seen': row['latest_seen'].isoformat(),
        })
    causes.sort(key=lambda item: (item['risk_score'], item['mentions']), reverse=True)

    def _as_days(value):
        # Avg() over a DurationField yields a timedelta, so convert rather than
        # float() it. Some backends hand back a raw numeric instead.
        if not value:
            return 0.0
        if isinstance(value, timedelta):
            return round(value.total_seconds() / 86400, 1)
        return round(float(value), 1)

    blocker_patterns = [
        {
            'blocker_type': item['blocker_type'],
            'count': item['total'],
            'avg_days_open': _as_days(item['avg_days']),
        }
        for item in blocker_type_rows
    ]

    recommendations = []
    for cause in causes[:3]:
        recommendations.append(f"Run a focused remediation on '{cause['keyword']}' across upcoming sprint planning.")
    if blocker_patterns:
        recommendations.append(
            f"Add playbook coverage for '{blocker_patterns[0]['blocker_type']}' blockers (top recurring blocker class)."
        )

    return Response({
        'window_days': max(7, min(365, days)),
        'retrospectives_analyzed': retrospectives.count(),
        'blockers_analyzed': blockers.count(),
        'top_causes': causes[:10],
        'blocker_patterns': blocker_patterns,
        'recommendations': recommendations[:5],
    })
