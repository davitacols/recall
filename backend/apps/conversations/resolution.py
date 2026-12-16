from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers

from apps.organizations.models import User

from .models import Conversation


class ConversationResolutionSerializer(serializers.Serializer):
    summary = serializers.CharField(max_length=5000, default='', allow_blank=True)
    next_steps = serializers.CharField(max_length=5000, default='', allow_blank=True)
    owner_id = serializers.IntegerField(min_value=1, required=False, allow_null=True)

    def validate_owner_id(self, owner_id):
        if owner_id is None:
            return None
        if not User.objects.filter(
            pk=owner_id, organization_id=self.context['user'].organization_id, is_active=True,
        ).exists():
            raise serializers.ValidationError('Choose an active member of this workspace.')
        return owner_id


@transaction.atomic
def resolve_conversation(user, conversation_id, data):
    conversation = get_object_or_404(
        Conversation.objects.select_for_update(), pk=conversation_id, organization_id=user.organization_id,
    )
    serializer = ConversationResolutionSerializer(data=data, context={'user': user})
    serializer.is_valid(raise_exception=True)
    resolution = serializer.validated_data
    owner_id = resolution.get('owner_id', conversation.owner_id)
    if (
        conversation.is_closed and conversation.closure_summary == resolution['summary']
        and conversation.next_steps == resolution['next_steps'] and conversation.owner_id == owner_id
    ):
        return conversation
    conversation.is_closed = True
    conversation.closed_at = timezone.now()
    conversation.closure_summary = resolution['summary']
    conversation.next_steps = resolution['next_steps']
    conversation.owner_id = owner_id
    conversation.decision_draft_checked_at = None
    conversation.decision_draft_next_attempt_at = None
    conversation.save(update_fields=[
        'is_closed', 'closed_at', 'closure_summary', 'next_steps', 'owner', 'updated_at',
        'decision_draft_checked_at', 'decision_draft_next_attempt_at',
    ])
    return conversation
