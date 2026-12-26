from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status
from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from .models import Sprint, Issue, Project
from .sprint_workflow import create_sprint, update_sprint, delete_sprint, issue_rows

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def sprints_list(request):
    if request.method == 'GET':
        sprints = Sprint.objects.filter(organization=request.user.organization).select_related('project').annotate(
            total_issues=Count('issues', distinct=True),
            done_issues=Count('issues', filter=Q(issues__status='done'), distinct=True),
            open_blockers=Count('blockers', filter=Q(blockers__status__in=('active', 'escalated')), distinct=True),
        ).order_by('-start_date', '-id')
        data = [{
            'id': s.id,
            'name': s.name,
            'goal': s.goal,
            'start_date': s.start_date,
            'end_date': s.end_date,
            'status': 'planning' if s.status == 'planned' else s.status,
            'project_id': s.project_id,
            'project_name': s.project.name if s.project_id else None,
            'issue_count': len(s.closeout['issues']) if s.closeout is not None else s.total_issues,
            'completed_count': sum(row['status'] == 'done' for row in s.closeout['issues']) if s.closeout is not None else s.done_issues,
            'blocked_count': s.closeout['blocked'] if s.closeout is not None else s.open_blockers,
            'decisions_made': s.decisions_made,
            'created_at': s.created_at
        } for s in sprints]
        return Response(data)
    
    elif request.method == 'POST':
        project_id = request.data.get('project_id')
        if not project_id:
            return Response({'error': 'Choose a project for the sprint.'}, status=400)
        try:
            project = get_object_or_404(Project, pk=project_id, organization=request.user.organization)
        except (ValueError, TypeError):
            return Response({'error': 'Choose a valid project.'}, status=400)
        sprint = create_sprint(request.user, project, request.data)
        return Response({'id': sprint.id}, status=status.HTTP_201_CREATED)

@api_view(['GET', 'PUT', 'PATCH', 'DELETE'])
@permission_classes([IsAuthenticated])
def sprint_detail(request, pk):
    sprint = get_object_or_404(Sprint, pk=pk, organization=request.user.organization)
    
    if request.method == 'GET':
        issues = issue_rows(sprint)
        return Response({
            'id': sprint.id,
            'name': sprint.name,
            'goal': sprint.goal,
            'start_date': sprint.start_date,
            'end_date': sprint.end_date,
            'status': sprint.status,
            'created_at': sprint.created_at,
            'issues': [{
                'id': i['id'],
                'title': i['title'],
                'status': i['status'],
                'priority': i['priority'],
                'assignee': {'id': i['assignee_id'], 'full_name': i['assignee']} if i['assignee_id'] else None
            } for i in issues]
        })
    
    elif request.method in ('PUT', 'PATCH'):
        update_sprint(request.user, sprint, request.data)
        return Response({'message': 'Sprint updated'})
    
    elif request.method == 'DELETE':
        delete_sprint(request.user, sprint)
        return Response(status=status.HTTP_204_NO_CONTENT)

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def current_sprint(request):
    sprints = Sprint.objects.filter(organization=request.user.organization, status='active')
    project_id = request.query_params.get('project_id')
    if project_id:
        if not project_id.isascii() or not project_id.isdecimal() or len(project_id) > 18:
            return Response({'error': 'Choose a valid project.'}, status=400)
        sprints = sprints.filter(project_id=project_id)
    sprint = sprints.order_by('-start_date', '-id').first()
    
    if not sprint:
        return Response({'message': 'No active sprint'}, status=status.HTTP_404_NOT_FOUND)
    
    issues = Issue.objects.filter(sprint=sprint)
    return Response({
        'id': sprint.id,
        'name': sprint.name,
        'goal': sprint.goal,
        'start_date': sprint.start_date,
        'end_date': sprint.end_date,
        'issues': [{
            'id': i.id,
            'title': i.title,
            'status': i.status,
            'priority': i.priority,
            'assignee': {'id': i.assignee.id, 'full_name': i.assignee.full_name} if i.assignee else None
        } for i in issues]
    })
