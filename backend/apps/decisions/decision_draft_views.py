from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.conversations.models import Conversation
from apps.organizations.activity import log_activity
from apps.organizations.models import Organization

from .models import Decision, Proposal


class DraftSettingsSerializer(serializers.Serializer):
    enabled = serializers.BooleanField()


class ApproveDraftSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=255, required=False)
    description = serializers.CharField(max_length=4000, required=False)
    rationale = serializers.CharField(max_length=4000, required=False, allow_blank=True)
    impact_level = serializers.ChoiceField(choices=Decision.IMPACT_LEVELS, required=False, default='medium')


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
def decision_draft_settings(request):
    can_manage = request.user.role == 'admin'
    if request.method == 'GET':
        org = request.user.organization
        return Response({
            'enabled': bool(org.decision_drafts_enabled_at),
            'active': bool(org.decision_drafts_enabled_at and org.ai_processing_enabled),
            'can_manage': can_manage,
        })

    if not can_manage:
        return Response({'error': 'Only workspace admins can change automatic drafting.'}, status=403)
    serializer = DraftSettingsSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    enabled = serializer.validated_data['enabled']
    with transaction.atomic():
        org = Organization.objects.select_for_update().get(pk=request.user.organization_id)
        if enabled and not org.ai_processing_enabled:
            return Response({'error': 'Workspace AI processing must be enabled for automatic drafting.'}, status=409)
        if enabled != bool(org.decision_drafts_enabled_at):
            org.decision_drafts_enabled_at = timezone.now() if enabled else None
            org.save(update_fields=['decision_drafts_enabled_at'])
    return Response({'enabled': enabled, 'active': enabled, 'can_manage': can_manage})


def can_review_draft(user, draft):
    return user.role == 'admin' or draft.proposed_by_id == user.id


def accept_automatic_draft(request, draft):
    serializer = ApproveDraftSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    approved_fields = serializer.validated_data

    with transaction.atomic():
        source = Conversation.objects.select_for_update().filter(
            pk=draft.source_conversation_id, organization_id=request.user.organization_id,
        ).first()
        draft = get_object_or_404(
            Proposal.objects.select_for_update(), pk=draft.pk, organization_id=request.user.organization_id,
        )
        if not can_review_draft(request.user, draft):
            return Response({'error': 'The assigned reviewer or a workspace admin can approve this draft.'}, status=403)
        if draft.status == 'accepted' and draft.decision_id:
            decision = draft.decision
            return Response({'id': decision.id, 'title': decision.title, 'status': decision.status})
        if draft.status != 'open':
            return Response({'error': 'This draft is no longer open.'}, status=409)
        if not source:
            return Response({'error': 'The source conversation is no longer available.'}, status=409)
        existing = Decision.objects.filter(conversation=source, organization_id=draft.organization_id).first()
        if existing:
            return Response({'error': 'This conversation already has a decision.', 'decision_id': existing.id}, status=409)

        decision = Decision.objects.create(
            organization_id=draft.organization_id,
            conversation=source,
            title=approved_fields.get('title', draft.title),
            description=approved_fields.get('description', draft.description),
            rationale=approved_fields.get('rationale', draft.rationale),
            impact_level=approved_fields['impact_level'],
            decision_maker=request.user,
            status='approved',
            decided_at=timezone.now(),
        )
        draft.decision = decision
        draft.status = 'accepted'
        draft.accepted_by = request.user
        draft.accepted_at = decision.decided_at
        draft.save(update_fields=['decision', 'status', 'accepted_by', 'accepted_at', 'updated_at'])

    log_activity(
        organization=request.user.organization, actor=request.user,
        action_type='decision_created', content_object=decision, title=decision.title,
    )
    return Response({'id': decision.id, 'title': decision.title, 'status': decision.status})


def reject_automatic_draft(request, draft):
    with transaction.atomic():
        draft = get_object_or_404(
            Proposal.objects.select_for_update(), pk=draft.pk, organization_id=request.user.organization_id,
        )
        if not can_review_draft(request.user, draft):
            return Response({'error': 'The assigned reviewer or a workspace admin can dismiss this draft.'}, status=403)
        if draft.status != 'open':
            return Response({'error': 'This draft is no longer open.'}, status=409)
        draft.status = 'rejected'
        draft.accepted_by = request.user
        draft.accepted_at = timezone.now()
        draft.save(update_fields=['status', 'accepted_by', 'accepted_at', 'updated_at'])
    return Response({'message': 'Proposal rejected'})
