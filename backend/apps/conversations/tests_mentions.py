from unittest.mock import patch

from django.db import transaction
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.business.document_models import Document, DocumentComment
from apps.notifications.models import Notification
from apps.notifications.utils import create_notification
from apps.organizations.models import Organization, User

from .models import Conversation, ConversationReply, Reaction


@override_settings(ROOT_URLCONF='config.urls')
class MentionTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(name='Local workspace', slug='local-workspace')
        self.actor = self.member('reply-author', full_name='Reply Author')
        self.owner = self.member('thread-owner')
        self.mentioned = self.member('jane.doe+dev@example.com', full_name='Jane Doe')
        self.inactive = self.member('inactive-user', is_active=False)
        other_org = Organization.objects.create(name='Other workspace', slug='other-workspace')
        self.outsider = self.member('outside-user', organization=other_org)
        self.thread = Conversation.objects.create(
            organization=self.org, author=self.owner, title='Release discussion',
            content='Discuss the next release.', post_type='update', ai_processed=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.actor)
        self.replies_url = f'/api/recall/conversations/{self.thread.pk}/replies/'

    def member(self, username, **fields):
        org = fields.pop('organization', self.org)
        return User.objects.create(username=username, email=f'{username.split("@")[0]}@example.net', organization=org, **fields)

    def test_lookup_searches_whole_workspace_and_excludes_inactive_and_outside_users(self):
        User.objects.bulk_create([
            User(username=f'person-{number}', email=f'person-{number}@example.net',
                 full_name=f'Colleague {number}', organization=self.org)
            for number in range(24)
        ])
        results = self.client.get('/api/conversations/users/', {'q': 'Jane Doe'}).data
        self.assertEqual([user['id'] for user in results], [self.mentioned.pk])
        self.assertEqual(self.client.get('/api/conversations/users/', {'q': 'outside'}).data, [])
        self.assertEqual(self.client.get('/api/conversations/users/', {'q': 'inactive'}).data, [])
        self.client.force_authenticate(None)
        self.assertIn(self.client.get('/api/conversations/users/').status_code, (401, 403))

    def test_list_counts_positive_reactions_as_likes(self):
        Reaction.objects.create(conversation=self.thread, user=self.owner, reaction_type='agree')
        Reaction.objects.create(conversation=self.thread, user=self.mentioned, reaction_type='concern')
        reactions_url = f'/api/recall/conversations/{self.thread.pk}/reactions/add/'
        response = self.client.post(reactions_url, {'reaction_type': 'agree'}, format='json')
        self.assertEqual(response.status_code, 201, response.data)

        response = self.client.get('/api/conversations/')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['results'][0]['like_count'], 2)
        response = self.client.delete(f'/api/conversations/{self.thread.pk}/reactions/remove/')
        self.assertIn(response.status_code, (200, 204))
        self.assertEqual(self.client.get('/api/conversations/').data['results'][0]['like_count'], 1)

    def test_reply_likes_are_idempotent_and_private_to_the_workspace(self):
        reply = ConversationReply.objects.create(conversation=self.thread, author=self.owner, content='A reply.')
        url = f'/api/conversations/replies/{reply.pk}/like/'
        for _ in range(2):
            self.assertEqual(self.client.put(url).data, {'liked': True, 'like_count': 1})
        listed = self.client.get(self.replies_url).data[0]
        self.assertTrue(listed['liked'])
        self.assertEqual(listed['like_count'], 1)
        self.client.force_authenticate(self.outsider)
        self.assertEqual(self.client.delete(url).status_code, 404)
        self.client.force_authenticate(self.actor)
        self.assertEqual(self.client.delete(url).data, {'liked': False, 'like_count': 0})

    def test_page_comment_can_be_liked_and_replied_to(self):
        doc = Document.objects.create(organization=self.org, title='Release notes', content='Draft')
        parent = DocumentComment.objects.create(document=doc, user=self.owner, content='A comment.')
        url = f'/api/business/documents/{doc.pk}/comments/'
        like_url = f'{url}{parent.pk}/like/'
        self.assertEqual(self.client.put(like_url).data, {'liked': True, 'like_count': 1})
        response = self.client.post(url, {'content': 'A reply.', 'parent_reply_id': parent.pk}, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['parent_comment'], parent.pk)
        other_doc = Document.objects.create(organization=self.org, title='Separate notes', content='Draft')
        response = self.client.post(
            f'/api/business/documents/{other_doc.pk}/comments/',
            {'content': 'A reply.', 'parent_reply_id': parent.pk}, format='json',
        )
        self.assertEqual(response.status_code, 404)
        rows = {row['id']: row for row in self.client.get(url).data}
        self.assertTrue(rows[parent.pk]['liked'])
        self.assertEqual(rows[parent.pk]['like_count'], 1)
        self.assertEqual(self.client.delete(like_url).data, {'liked': False, 'like_count': 0})

    def test_unified_reply_records_exact_mentions_and_sends_one_alert_per_recipient(self):
        handle = self.mentioned.username
        content = f'Please check **@{handle}**, @{handle}. Also @thread-owner @reply-author @outside-user @inactive-user.'
        response = self.client.post(self.replies_url, {'content': content}, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        reply = ConversationReply.objects.get(pk=response.data['id'])
        self.assertEqual(set(reply.mentioned_users.all()), {self.actor, self.mentioned, self.owner})
        notes = Notification.objects.filter(link=f'/conversations/{self.thread.pk}#reply-{reply.pk}')
        self.assertEqual(set(notes.values_list('user_id', 'notification_type')), {
            (self.mentioned.pk, 'mention'), (self.owner.pk, 'mention'),
        })
        self.assertEqual(notes.count(), 2)
        self.client.force_authenticate(self.mentioned)
        inbox = self.client.get('/api/notifications/').data
        self.assertEqual(inbox['unread_count'], 1)
        self.assertEqual(inbox['notifications'][0]['title'], 'Reply Author mentioned you')

    def test_edit_reconciles_mentions_without_repeating_unchanged_alerts(self):
        response = self.client.post(self.replies_url, {'content': 'Initial reply.'}, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        url = f"/api/conversations/replies/{response.data['id']}/"
        for text in (f'Look here @{self.mentioned.username}', f'Updated text @{self.mentioned.username}'):
            self.assertEqual(self.client.put(url, {'content': text}, format='json').status_code, 200)
        self.assertEqual(Notification.objects.filter(notification_type='reply', user=self.owner).count(), 1)
        self.assertEqual(Notification.objects.filter(notification_type='mention', user=self.mentioned).count(), 1)
        self.client.put(url, {'content': 'Removed the mention.'}, format='json')
        self.assertFalse(ConversationReply.objects.get(pk=response.data['id']).mentioned_users.exists())

    def test_unified_reply_respects_disabled_mention_and_reply_preferences(self):
        self.mentioned.mention_notifications = False
        self.mentioned.save(update_fields=['mention_notifications'])
        self.owner.reply_notifications = False
        self.owner.save(update_fields=['reply_notifications'])
        response = self.client.post(self.replies_url, {'content': f'Hello @{self.mentioned.username}'}, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(ConversationReply.objects.get(pk=response.data['id']).mentioned_users.get(), self.mentioned)
        self.assertFalse(Notification.objects.exists())

    def test_mentions_in_conversation_draft_wait_until_published(self):
        payload = {
            'title': 'A drafted discussion', 'content': f'<p>Look at this @{self.mentioned.username}.</p>',
            'post_type': 'update', 'is_draft': True,
        }
        response = self.client.post('/api/conversations/', payload, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        self.assertFalse(Notification.objects.exists())
        conversation_id = response.data['id']
        response = self.client.put(f'/api/conversations/{conversation_id}/', {'is_draft': False}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(Notification.objects.get(user=self.mentioned).link, f'/conversations/{conversation_id}')

    def test_editing_conversation_sends_only_new_mentions(self):
        self.client.force_authenticate(self.owner)
        self.thread.mentioned_users.add(self.mentioned)
        url = f'/api/recall/conversations/{self.thread.pk}/'
        content = f'Can @{self.mentioned.username} and @{self.actor.username} review this?'
        for _ in range(2):
            response = self.client.put(url, {'content': content}, format='json')
            self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(set(self.thread.mentioned_users.all()), {self.mentioned, self.actor})
        self.assertEqual(Notification.objects.get().user_id, self.actor.pk)

    def test_document_comment_links_to_exact_comment(self):
        document = Document.objects.create(organization=self.org, title='Release guide', content='Guide', created_by=self.owner)
        response = self.client.post(
            f'/api/business/documents/{document.pk}/comments/',
            {'content': f'Mail jane.doe+dev@example.com or ask @{self.mentioned.username}.'},
            format='json',
        )
        self.assertEqual(response.status_code, 201, response.data)
        comment = DocumentComment.objects.get(pk=response.data['id'])
        self.assertEqual(comment.mentioned_users.get(), self.mentioned)
        note = Notification.objects.get(user=self.mentioned)
        self.assertEqual(note.link, f'/business/documents/{document.pk}#document-comment-{comment.pk}')

    def test_failed_transaction_does_not_dispatch_an_alert(self):
        with patch('apps.notifications.signals.dispatch_notification') as dispatch:
            with self.captureOnCommitCallbacks(execute=True):
                with transaction.atomic():
                    create_notification(self.mentioned, 'mention', 'Rolled back', 'Example')
                    transaction.set_rollback(True)
                note = create_notification(self.mentioned, 'mention', 'Committed', 'Example')
                dispatch.assert_not_called()
            dispatch.assert_called_once_with(note)
