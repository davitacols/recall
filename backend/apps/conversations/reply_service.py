from django.db import transaction
from django.db.models import Count, F, Q
from django.shortcuts import get_object_or_404
from rest_framework import serializers

from apps.notifications.helpers import notify_conversation_reply

from .mention_parser import mentioned_members, sync_mentions
from .models import Conversation, ConversationReply


def with_like_counts(queryset, user):
    return queryset.annotate(
        like_count=Count('liked_by'),
        liked=Count('liked_by', filter=Q(liked_by=user)),
    )


class ReplyInput(serializers.Serializer):
    content = serializers.CharField(trim_whitespace=False)
    parent_reply_id = serializers.IntegerField(min_value=1, required=False, allow_null=True)

    def validate_content(self, content):
        if not content.strip():
            raise serializers.ValidationError('Write a reply before posting.')
        return content


def sync_reply_mentions(reply, conversation, members):
    sync_mentions(reply, members, reply.author, conversation.title,
                  f'/conversations/{conversation.pk}#reply-{reply.pk}')


@transaction.atomic
def create_reply(conversation, actor, data):
    serializer = ReplyInput(data=data)
    serializer.is_valid(raise_exception=True)
    fields = serializer.validated_data
    parent_id = fields.get('parent_reply_id')
    parent = None
    if parent_id:
        parent = conversation.replies.select_for_update(of=('self',)).select_related('author').filter(pk=parent_id).first()
    if parent_id and parent is None:
        raise serializers.ValidationError({'parent_reply_id': 'Choose a reply in this conversation.'})

    members = mentioned_members(fields['content'], conversation.organization_id)
    reply = ConversationReply(conversation=conversation, author=actor, **fields)
    reply.save(notify_author=False)
    sync_reply_mentions(reply, conversation, members)
    notify_conversation_reply(
        reply, conversation, parent_author=parent.author if parent else None,
        mentioned_ids={member.pk for member in members if member.mention_notifications},
    )
    Conversation.objects.filter(pk=conversation.pk).update(reply_count=F('reply_count') + 1)
    return reply


@transaction.atomic
def update_reply(reply_id, actor, data):
    reply = get_object_or_404(
        ConversationReply.objects.select_for_update(of=('self',)), pk=reply_id, author=actor,
        conversation__organization_id=actor.organization_id,
    )
    serializer = ReplyInput(data=data, partial=True)
    serializer.is_valid(raise_exception=True)
    if 'content' in serializer.validated_data:
        reply.content = serializer.validated_data['content']
        reply.save(update_fields=['content', 'updated_at'])
        members = mentioned_members(reply.content, reply.conversation.organization_id)
        sync_reply_mentions(reply, reply.conversation, members)
    return reply
