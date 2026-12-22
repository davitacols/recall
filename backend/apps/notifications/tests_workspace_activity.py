from unittest.mock import patch

from django.core import mail
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.conversations.models import Conversation
from apps.organizations.activity import log_activity
from apps.organizations.models import Organization, User

from .models import Notification
from .tasks import send_notification_email
from .utils import dispatch_email_notification


@override_settings(ROOT_URLCONF='config.urls', NOTIFICATIONS_USE_CELERY=False)
class WorkspaceActivityEmailTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(name='Workspace', slug='workspace')
        self.actor = self.member('publisher', role='admin', workspace_activity_notifications=True)
        self.member_with_instant = self.member('instant-reader', workspace_activity_notifications=True)
        self.member_with_digest = self.member('daily-reader', workspace_activity_notifications=True, digest_frequency='daily')
        self.member_without_subscription = self.member('unsubscribed-reader', workspace_activity_notifications=False)
        other_org = Organization.objects.create(name='Separate workspace', slug='separate-workspace')
        self.outsider = self.member('outsider', organization=other_org, workspace_activity_notifications=True)
        self.client = APIClient()
        self.client.force_authenticate(self.actor)

    def member(self, username, **fields):
        return User.objects.create(
            username=username, email=f'{username}@example.com',
            organization=fields.pop('organization', self.org), **fields,
        )

    @patch('apps.notifications.tasks.send_notification_email_via_resend')
    @patch('apps.conversations.views.process_conversation_ai.delay')
    def test_published_discussion_emails_instant_subscribers_and_respects_digest(self, process, send):
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post('/api/conversations/', {
                'title': 'Launch discussion', 'content': 'Review the rollout timing.', 'post_type': 'update',
            }, format='json')
            self.assertEqual(response.status_code, 201, response.data)
            send.assert_not_called()

        notes = Notification.objects.filter(notification_type='workspace_activity')
        self.assertEqual(set(notes.values_list('user_id', flat=True)), {
            self.member_with_instant.pk, self.member_with_digest.pk,
        })
        note = notes.get(user=self.member_with_instant)
        self.assertEqual(note.link, f"/conversations/{response.data['id']}")
        send.assert_called_once_with(self.member_with_instant, note)

    @patch('apps.notifications.tasks.send_notification_email_via_resend')
    def test_direct_mentions_do_not_duplicate_workspace_activity(self, send):
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post('/api/recall/conversations/', {
                'title': 'Launch discussion',
                'content': f'Could @{self.member_with_instant.username} review the rollout?',
                'post_type': 'update',
            }, format='json')
            self.assertEqual(response.status_code, 201, response.data)

        note = Notification.objects.get(user=self.member_with_instant)
        self.assertEqual(note.notification_type, 'mention')
        send.assert_called_once_with(self.member_with_instant, note)

    @patch('apps.notifications.tasks.send_notification_email_via_resend')
    @patch('apps.integrations.utils.notify_decision_created')
    def test_decision_creation_approval_and_implementation_email_once_each(self, slack, send):
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post('/api/decisions/', {
                'title': 'Choose launch timing', 'description': 'Roll out to the pilot this week.',
            }, format='json')
            self.assertEqual(response.status_code, 201, response.data)
            decision_id = response.data['id']
            for action in ('approve', 'approve', 'implement', 'implement'):
                response = self.client.post(f'/api/decisions/{decision_id}/{action}/', {}, format='json')
                self.assertEqual(response.status_code, 200, response.data)

        notes = Notification.objects.filter(user=self.member_with_instant, notification_type='workspace_activity')
        self.assertCountEqual(notes.values_list('title', flat=True), [
            'New decision: Choose launch timing', 'Decision approved: Choose launch timing',
            'Decision implemented: Choose launch timing',
        ])
        self.assertEqual(set(notes.values_list('link', flat=True)), {f'/decisions/{decision_id}'})
        self.assertEqual(send.call_count, 3)

    @patch('apps.notifications.tasks.send_notification_email_via_resend')
    def test_existing_task_activity_obeys_instant_email_and_email_opt_out(self, send):
        user = self.member_with_instant
        with self.captureOnCommitCallbacks(execute=True):
            note = Notification.objects.create(
                user=user, notification_type='task', title='Task assigned', message='Review the rollout',
                link='/issues/1',
            )
        send.assert_called_once_with(user, note)
        send.reset_mock()
        user.email_notifications = False
        user.save(update_fields=['email_notifications'])
        send_notification_email(note.pk)
        send.assert_not_called()

    @patch('apps.notifications.tasks.send_notification_email_via_resend')
    def test_draft_and_outdated_subscription_do_not_send_workspace_email(self, send):
        draft = Conversation.objects.create(
            organization=self.org, author=self.actor, title='Draft discussion',
            content='An unpublished discussion.', is_draft=True, ai_processed=True,
        )
        with self.captureOnCommitCallbacks(execute=True):
            log_activity(self.org, self.actor, 'conversation_created', draft)
        self.assertFalse(Notification.objects.exists())

        note = Notification.objects.create(
            user=self.member_without_subscription, notification_type='workspace_activity',
            title='Workspace update', message='An older notification',
        )
        send_notification_email(note.pk)
        send.assert_not_called()

    @override_settings(NOTIFICATIONS_USE_CELERY=True)
    @patch('apps.notifications.tasks.send_notification_email.delay')
    def test_delivery_queues_without_waiting_for_digest_schedule(self, enqueue):
        note = Notification.objects.create(
            user=self.member_with_instant, notification_type='workspace_activity',
            title='New decision', message='Choose a rollout',
        )
        dispatch_email_notification(note)
        enqueue.assert_called_once_with(note.pk)

    @override_settings(
        EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
        FRONTEND_URL='https://www.knoledgr.com',
        RESEND_API_KEY='',
    )
    def test_instant_email_contains_the_event_and_record_link(self):
        with self.captureOnCommitCallbacks(execute=True):
            Notification.objects.create(
                user=self.member_with_instant, notification_type='workspace_activity',
                title='New discussion: Launch timing', message='Reply to the rollout discussion',
                link='/conversations/42',
            )
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn('Launch timing', mail.outbox[0].subject)
        self.assertIn('https://www.knoledgr.com/conversations/42', mail.outbox[0].body)

    def test_notification_settings_allow_personal_opt_in_without_changing_frequency(self):
        self.client.force_authenticate(self.member_without_subscription)
        url = '/api/organizations/settings/notifications/'
        response = self.client.put(url, {'workspace_activity_notifications': True}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        response = self.client.get(url)
        self.assertTrue(response.data['workspace_activity_notifications'])
        self.assertEqual(response.data['digest_frequency'], 'realtime')
        invalid = self.client.put(url, {'digest_frequency': 'immediately'}, format='json')
        self.assertEqual(invalid.status_code, 400, invalid.data)
