from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status
from django.shortcuts import get_object_or_404
from django.db import transaction
from .models import Blocker
from apps.organizations.models import User
from rest_framework import serializers
from .delivery_views import resolve_blocker_record


def _resolve_blocker_assignee(request, data, current_assignee_id=None):
    assigned_to_id = data.get('assigned_to_id', current_assignee_id)
    if assigned_to_id in ('', None, 'null'):
        return None, None
    try:
        assigned_to_id = int(assigned_to_id)
    except (TypeError, ValueError):
        return None, Response({'error': 'assigned_to_id must be an integer'}, status=status.HTTP_400_BAD_REQUEST)

    user = User.objects.filter(id=assigned_to_id, organization=request.user.organization).first()
    if user is None:
        return None, Response({'error': 'Assignee must belong to your organization'}, status=status.HTTP_400_BAD_REQUEST)
    return user.id, None

class BlockerFields(serializers.Serializer):
    title = serializers.CharField(max_length=255, required=False)
    description = serializers.CharField(max_length=4000, allow_blank=True, required=False)
    status = serializers.ChoiceField(choices=Blocker.STATUS_CHOICES, required=False)
    type = serializers.ChoiceField(choices=Blocker.BLOCKER_TYPES, source='blocker_type', required=False)
    blocker_type = serializers.ChoiceField(choices=Blocker.BLOCKER_TYPES, required=False)
    resolution_notes = serializers.CharField(max_length=4000, required=False, allow_blank=True)


@api_view(['GET', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated])
@transaction.atomic
def blocker_detail(request, pk):
    blockers = Blocker.objects.filter(organization=request.user.organization)
    if request.method != 'GET':
        blockers = blockers.select_for_update()
    blocker = get_object_or_404(blockers, pk=pk)
    from .agile_fresh import can_resolve_blocker

    if request.method != 'GET' and not can_resolve_blocker(request.user, blocker):
        return Response({'error': 'Permission denied for this project'}, status=403)

    if request.method == 'GET':
        link = blocker.blocked_issues.select_related('issue').order_by('pk').first()
        return Response({
            'id': blocker.id, 'title': blocker.title, 'description': blocker.description,
            'status': blocker.status, 'blocker_type': blocker.blocker_type,
            'project_id': blocker.project_id, 'sprint_id': blocker.sprint_id,
            'issue': {'id': link.issue_id, 'title': link.issue.title} if link else None,
            'reported_by': {'id': blocker.blocked_by_id, 'full_name': blocker.blocked_by.get_full_name()},
            'assigned_to': {'id': blocker.assigned_to_id, 'full_name': blocker.assigned_to.get_full_name()} if blocker.assigned_to else None,
            'created_at': blocker.created_at, 'resolved_at': blocker.resolved_at,
            'resolution_notes': blocker.resolution_notes,
        })

    if request.method == 'DELETE':
        blocker.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    fields = BlockerFields(data=request.data)
    fields.is_valid(raise_exception=True)
    changes = fields.validated_data
    if blocker.status == 'resolved':
        if changes.get('status') == 'resolved':
            return Response({'message': 'Blocker resolved'})
        return Response({'error': 'This blocker was already resolved.'}, status=409)
    owner, error = _resolve_blocker_assignee(request, request.data, blocker.assigned_to_id)
    if error:
        return error

    target = changes.pop('status', blocker.status)
    notes = changes.pop('resolution_notes', '')
    for key, value in changes.items():
        setattr(blocker, key, value)
    blocker.assigned_to_id = owner
    if target != 'resolved':
        blocker.status = target
    blocker.save(update_fields=[*changes, 'status', 'assigned_to'])
    if target == 'resolved':
        resolve_blocker_record(blocker, notes)
    return Response({'message': 'Blocker updated'})
