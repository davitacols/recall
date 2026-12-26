from django.db import transaction
from rest_framework import serializers
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from apps.organizations.models import Organization
from apps.organizations.permissions import Permission, has_project_permission

from .models import Project, Sprint


class SprintFields(serializers.Serializer):
    name = serializers.CharField(max_length=100)
    start_date = serializers.DateField()
    end_date = serializers.DateField()
    goal = serializers.CharField(allow_blank=True, required=False)
    status = serializers.ChoiceField(choices=Sprint.STATUS_CHOICES, required=False)

    def validate(self, attrs):
        start_date = attrs.get('start_date', getattr(self.instance, 'start_date', None))
        end_date = attrs.get('end_date', getattr(self.instance, 'end_date', None))
        if end_date < start_date:
            raise ValidationError({'error': 'End date must be on or after the start date.'})
        return attrs


def create_sprint(user, project, data):
    if not has_project_permission(user, Permission.CREATE_SPRINT.value, getattr(project, 'id', None)):
        raise PermissionDenied({'error': 'You do not have permission to create sprints for this project.'})
    fields = SprintFields(data=data)
    fields.is_valid(raise_exception=True)
    values = fields.validated_data.copy()
    if values.pop('status', 'planning') != 'planning':
        raise ValidationError({'error': 'Start a sprint after creating it.'})
    return Sprint.objects.create(organization=user.organization, project=project, **values)


@transaction.atomic
def update_sprint(user, sprint, data):
    if not has_project_permission(user, Permission.EDIT_SPRINT.value, sprint.project_id):
        raise PermissionDenied({'error': 'You do not have permission to edit this sprint.'})
    scope = Project.objects if sprint.project_id else Organization.objects
    scope_id = sprint.project_id or sprint.organization_id
    scope.select_for_update().only('pk').get(pk=scope_id)
    locked = Sprint.objects.select_for_update().filter(pk=sprint.pk, organization=user.organization).first()
    if not locked:
        raise NotFound({'error': 'Sprint not found.'})

    fields = SprintFields(instance=locked, data=data, partial=True)
    fields.is_valid(raise_exception=True)
    values = fields.validated_data
    current = 'planning' if locked.status == 'planned' else locked.status
    next_status = values.get('status', current)
    if next_status != current:
        allowed = {'planning': 'active', 'active': 'completed'}
        if allowed.get(current) != next_status:
            raise ValidationError({'error': 'A sprint must move from planning to active before it can be completed.'})
        if next_status == 'active' and Sprint.objects.filter(
            organization_id=locked.organization_id, project_id=locked.project_id, status='active',
        ).exclude(pk=locked.pk).exists():
            raise ValidationError({'error': 'Complete the active sprint for this project before starting another.'})
    for key, value in values.items():
        setattr(locked, key, value)
    locked.status = next_status
    locked.save()
    return locked


def delete_sprint(user, sprint):
    if not has_project_permission(user, Permission.DELETE_SPRINT.value, sprint.project_id):
        raise PermissionDenied({'error': 'You do not have permission to delete this sprint.'})
    with transaction.atomic():
        sprint.issues.update(in_backlog=True)
        sprint.delete()
