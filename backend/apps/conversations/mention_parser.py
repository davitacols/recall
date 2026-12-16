import re

from django.db.models import F

from apps.conversations.models import Tag
from apps.knowledge.text_utils import to_plain_text
from apps.notifications.utils import create_notification
from apps.organizations.models import User


MENTION_PATTERN = re.compile(r'(?<![\w@.+/\-])@([\w.@+\-]+)')
TAG_PATTERN = re.compile(r'#(\w{1,50})(?!\w)')


def mentioned_members(text, organization_id):
    """Resolve exact usernames of active members visible in this workspace."""
    handles = {handle for handle in MENTION_PATTERN.findall(to_plain_text(text)) if len(handle) <= 150}
    candidates = handles | {handle.rstrip('.') for handle in handles}
    members = {
        member.username: member for member in User.objects.filter(
            organization_id=organization_id, is_active=True, username__in=candidates,
        )
    }
    resolved = {members.get(handle) or members.get(handle.rstrip('.')) for handle in handles}
    return [member for member in resolved if member is not None]


def sync_mentions(record, members, actor, title, link):
    previous = {member.pk for member in record.mentioned_users.all()}
    record.mentioned_users.set(members)
    for member in members:
        if member.pk in previous or member.pk == actor.pk or not member.mention_notifications:
            continue
        create_notification(
            user=member,
            notification_type='mention',
            title=f'{actor.get_full_name() or actor.username} mentioned you'[:255],
            message=title,
            link=link,
        )


def sync_conversation_mentions(conversation, actor, *, assign_tags=False):
    if conversation.is_draft:
        return
    members = mentioned_members(conversation.content, conversation.organization_id)
    sync_mentions(conversation, members, actor, conversation.title, f'/conversations/{conversation.pk}')

    if not assign_tags:
        return
    tag_names = {name.lower() for name in TAG_PATTERN.findall(to_plain_text(conversation.content))}
    existing = {tag.name: tag for tag in conversation.tags.all()}
    tags = []
    for name in sorted(tag_names):
        if name in existing:
            tags.append(existing[name])
        else:
            tag, created = Tag.objects.get_or_create(name=name, organization_id=conversation.organization_id)
            if not created:
                Tag.objects.filter(pk=tag.pk).update(usage_count=F('usage_count') + 1)
            tags.append(tag)
    conversation.tags.set(tags)


def highlight_mentions_and_tags(text):
    text = MENTION_PATTERN.sub(r'<span class="mention">@\1</span>', text)
    return TAG_PATTERN.sub(r'<span class="tag">#\1</span>', text)
