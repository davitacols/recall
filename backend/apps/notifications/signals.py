from django.db import transaction
from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.organizations.activity import Activity

from .models import Notification
from .utils import dispatch_notification
from .workspace_activity import ACTIVITY_TITLES, notify_workspace_activity


@receiver(post_save, sender=Notification)
def notification_created(sender, instance, created, raw, **kwargs):
    """
    Ensure every Notification created anywhere in the codebase triggers:
    1) in-app websocket delivery
    2) email delivery (respecting user preferences in task layer)
    """
    if raw or not created:
        return
    transaction.on_commit(lambda: dispatch_notification(instance), using=kwargs.get('using'))


@receiver(post_save, sender=Activity)
def workspace_activity_created(sender, instance, created, raw, using, **kwargs):
    if created and not raw and instance.action_type in ACTIVITY_TITLES:
        transaction.on_commit(lambda: notify_workspace_activity(instance), using=using, robust=True)
