from apps.conversations.models import Conversation
from apps.decisions.models import Decision
from apps.organizations.models import User

from .utils import create_notification


ACTIVITY_TITLES = {
    'conversation_created': 'New discussion',
    'decision_created': 'New decision',
    'decision_approved': 'Decision approved',
    'decision_implemented': 'Decision implemented',
}


def notify_workspace_activity(activity):
    record = activity.content_object
    recipients = User.objects.filter(
        organization_id=activity.organization_id, is_active=True, workspace_activity_notifications=True,
    ).exclude(pk=activity.actor_id)

    if activity.action_type == 'conversation_created' and isinstance(record, Conversation):
        if record.is_draft or record.is_archived or record.organization_id != activity.organization_id:
            return
        recipients = recipients.exclude(
            pk__in=record.mentioned_users.filter(mention_notifications=True).values('pk'),
        )
        link = f'/conversations/{record.pk}'
    elif activity.action_type != 'conversation_created' and isinstance(record, Decision):
        if record.organization_id != activity.organization_id:
            return
        if activity.action_type == 'decision_approved':
            # The approval endpoint sends the decision maker a direct notification.
            recipients = recipients.exclude(pk=record.decision_maker_id)
        link = f'/decisions/{record.pk}'
    else:
        return

    action = ACTIVITY_TITLES[activity.action_type]
    record_title = ' '.join(record.title.split())
    for member in recipients.iterator():
        create_notification(
            user=member,
            notification_type='workspace_activity',
            title=f'{action}: {record_title}'[:255],
            message=f'{activity.actor.get_full_name()} · {record_title}',
            link=link,
        )
