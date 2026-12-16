import json
from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.conversations.models import Conversation
from apps.organizations.models import Organization, User

from .decision_drafts import sweep_decision_drafts
from .models import Decision, Proposal


SETTINGS_URL = '/api/decisions/decision-drafts/settings/'
PROPOSALS_URL = '/api/decisions/proposals/'
RESOLUTION = 'We agreed to use the standard checkout rules.'
REASON = 'This keeps the pilot compatible with the existing checkout.'


class DecisionDraftTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(name='Pilot', slug='pilot')
        self.other_org = Organization.objects.create(name='Other', slug='other')
        self.admin = self.member(self.org, 'admin', 'admin')
        self.author = self.member(self.org, 'author')
        self.owner = self.member(self.org, 'owner')
        self.outsider = self.member(self.other_org, 'outsider', 'admin')
        self.client = APIClient()

        ai_patch = patch('apps.decisions.decision_drafts.AIService')
        self.ai = ai_patch.start().return_value
        self.addCleanup(ai_patch.stop)
        self.ai.is_enabled.return_value = True
        self.ai._call_claude.return_value = json.dumps({
            'title': 'Use standard checkout',
            'decision_quote': RESOLUTION,
            'rationale_quote': REASON,
        })

    def member(self, org, username, role='contributor'):
        return User.objects.create_user(
            organization=org, username=username, email=f'{username}@example.com', role=role,
        )

    def conversation(self, org=None, author=None, **fields):
        return Conversation.objects.create(
            organization=org or self.org, author=author or self.author,
            title='Checkout pilot', content=REASON, post_type='proposal', ai_processed=True, **fields,
        )

    def enable(self):
        self.client.force_authenticate(self.admin)
        response = self.client.patch(SETTINGS_URL, {'enabled': True}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(response.data['active'])

    def resolve(self, conversation, **extra):
        return self.client.post(
            f'/api/recall/conversations/{conversation.id}/close/',
            {'summary': RESOLUTION, **extra}, format='json',
        )

    def test_admin_opt_in_and_repeat_resolution(self):
        thread = self.conversation(owner=self.owner)
        self.client.force_authenticate(self.author)
        self.assertEqual(self.client.patch(SETTINGS_URL, {'enabled': True}, format='json').status_code, 403)
        self.assertEqual(self.resolve(thread, owner_id=self.outsider.id).status_code, 400)
        self.enable()
        first = self.resolve(thread)
        second = self.resolve(thread)
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(second.status_code, 200, second.data)
        self.assertEqual(first.data['closed_at'], second.data['closed_at'])
        thread.refresh_from_db()
        self.assertEqual(thread.owner_id, self.owner.id)

    def test_sweep_only_drafts_eligible_conversations_once(self):
        historical_time = timezone.now() - timedelta(days=1)
        self.conversation(is_closed=True, closure_summary=RESOLUTION, closed_at=historical_time)
        self.enable()
        eligible = self.conversation(owner=self.owner)
        self.assertEqual(self.resolve(eligible).status_code, 200)
        self.conversation(
            self.other_org, self.outsider, is_closed=True, closure_summary=RESOLUTION, closed_at=timezone.now(),
        )
        self.conversation(is_closed=True, is_archived=True, closure_summary=RESOLUTION, closed_at=timezone.now())
        already_linked = self.conversation(is_closed=True, closure_summary=RESOLUTION, closed_at=timezone.now())
        Decision.objects.create(
            organization=self.org, conversation=already_linked, title='Existing decision', decision_maker=self.admin,
        )
        count_before = Decision.objects.count()

        self.assertEqual(sweep_decision_drafts()['created'], 1)
        self.assertEqual(sweep_decision_drafts()['created'], 0)
        self.ai._call_claude.assert_called_once()
        draft = Proposal.objects.get()
        self.assertEqual(draft.source_conversation_id, eligible.id)
        self.assertEqual(draft.proposed_by_id, self.owner.id)
        self.assertEqual(draft.status, 'open')
        self.assertEqual(draft.description, RESOLUTION)
        self.assertEqual(draft.rationale, REASON)
        self.assertEqual(Decision.objects.count(), count_before)

    def test_unavailable_model_can_retry_and_unsupported_quotes_are_skipped(self):
        self.enable()
        thread = self.conversation()
        self.assertEqual(self.resolve(thread).status_code, 200)
        self.ai._call_claude.return_value = None
        self.assertFalse(sweep_decision_drafts()['service_available'])
        thread.refresh_from_db()
        self.assertIsNone(thread.decision_draft_checked_at)
        self.assertGreater(thread.decision_draft_next_attempt_at, timezone.now())
        self.assertEqual(sweep_decision_drafts()['created'], 0)
        self.ai._call_claude.assert_called_once()

        Conversation.objects.filter(id=thread.id).update(decision_draft_next_attempt_at=timezone.now())
        self.ai._call_claude.return_value = json.dumps({
            'title': 'Unsupported', 'decision_quote': 'The team chose a different system.', 'rationale_quote': '',
        })
        self.assertEqual(sweep_decision_drafts()['created'], 0)
        thread.refresh_from_db()
        self.assertIsNotNone(thread.decision_draft_checked_at)
        self.assertFalse(Proposal.objects.exists())

    def create_draft(self):
        self.enable()
        thread = self.conversation(owner=self.owner)
        self.assertEqual(self.resolve(thread).status_code, 200)
        self.assertEqual(sweep_decision_drafts()['created'], 1)
        return Proposal.objects.get(source_conversation=thread)

    def test_only_assigned_reviewer_or_admin_can_approve_and_approval_is_idempotent(self):
        draft = self.create_draft()
        url = f'{PROPOSALS_URL}{draft.id}/accept/'
        self.client.force_authenticate(self.outsider)
        self.assertEqual(self.client.get(PROPOSALS_URL).data, [])
        self.assertEqual(self.client.post(url, {}, format='json').status_code, 404)
        self.client.force_authenticate(self.author)
        self.assertFalse(self.client.get(PROPOSALS_URL).data[0]['can_review'])
        self.assertEqual(self.client.post(url, {}, format='json').status_code, 403)
        self.client.force_authenticate(self.owner)
        self.assertTrue(self.client.get(PROPOSALS_URL).data[0]['can_review'])
        response = self.client.post(url, {'title': 'Approved checkout policy'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        decision = Decision.objects.get()
        self.assertEqual(decision.title, 'Approved checkout policy')
        self.assertEqual(decision.status, 'approved')
        self.assertEqual(decision.conversation_id, draft.source_conversation_id)
        self.assertEqual(decision.decision_maker_id, self.owner.id)
        self.assertEqual(self.client.post(url, {}, format='json').data['id'], decision.id)
        self.assertEqual(Decision.objects.count(), 1)
        draft.refresh_from_db()
        self.assertEqual(draft.status, 'accepted')
        self.assertEqual(draft.title, 'Use standard checkout')

    def test_admin_can_dismiss_and_draft_stays_dismissed(self):
        draft = self.create_draft()
        response = self.client.post(f'{PROPOSALS_URL}{draft.id}/reject/', {}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(sweep_decision_drafts()['created'], 0)
        draft.refresh_from_db()
        self.assertEqual(draft.status, 'rejected')
        self.assertFalse(Decision.objects.exists())
