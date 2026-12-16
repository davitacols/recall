import json
from types import SimpleNamespace
from unittest.mock import patch

from redis.exceptions import LockError
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.conversations.models import Conversation
from apps.conversations.serializers import ConversationDetailSerializer
from apps.conversations.tasks import process_conversation_ai
from apps.knowledge.context_engine import ContextEngine
from apps.organizations.models import Organization, User


INSIGHTS = '/api/organizations/ai/insights/'
PROVIDER = 'apps.knowledge.ai_provider.anthropic.Anthropic'
RAW_ERROR = "Error code: 400 - {'message': 'Your credit balance is too low', 'request_id': 'req_example'}"


@override_settings(ANTHROPIC_API_KEY='test-key')
class AIInsightTests(TestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.org = Organization.objects.create(name='Insights', slug='insights')
        self.user = User.objects.create_user(username='reader', organization=self.org)
        self.conversation = Conversation.objects.create(
            organization=self.org, author=self.user, title='Pilot kickoff',
            content='<p>Reconcile the demo orders before the pilot.</p>', post_type='update', ai_processed=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    @patch(PROVIDER)
    def test_billing_failure_returns_one_safe_error_and_a_source_excerpt(self, provider):
        provider.return_value.messages.create.side_effect = RuntimeError(RAW_ERROR)
        response = self.client.post(INSIGHTS, {'content': self.conversation.content}, format='json')

        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.data['code'], 'billing')
        self.assertEqual(response.data['excerpt'], 'Reconcile the demo orders before the pilot.')
        self.assertNotIn('summary', response.data)
        self.assertNotIn('req_example', str(response.data))
        provider.return_value.messages.create.assert_called_once()

    @patch(PROVIDER)
    def test_returns_real_insights_from_one_provider_request(self, provider):
        payload = {'summary': 'Reconcile the demo orders.', 'suggestions': ['Pilot reporting'],
                   'action_items': ['Check the ledger.'], 'tags': ['pilot']}
        provider.return_value.messages.create.return_value = SimpleNamespace(
            content=[SimpleNamespace(type='text', text=json.dumps(payload))],
        )

        response = self.client.post(INSIGHTS, {'content': self.conversation.content}, format='json')

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data, payload)
        provider.return_value.messages.create.assert_called_once()

    @patch(PROVIDER)
    def test_disabled_workspace_uses_no_provider_calls(self, provider):
        self.org.ai_processing_enabled = False
        self.org.save(update_fields=['ai_processing_enabled'])

        response = self.client.post(INSIGHTS, {'content': self.conversation.content}, format='json')
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.data['code'], 'disabled')
        provider.assert_not_called()

    @override_settings(CONVERSATION_INSIGHTS_LOCAL_URL='http://insights-model:8080')
    @patch(PROVIDER)
    @patch('apps.organizations.local_insights.redis.Redis.from_url')
    @patch('apps.organizations.local_insights.requests.post')
    def test_conversation_insights_use_local_model_without_calling_anthropic(self, post, redis_client, provider):
        payload = {'summary': 'Reconcile demo orders.', 'suggestions': [],
                   'action_items': [], 'tags': []}
        post.return_value.json.return_value = {'choices': [{
            'finish_reason': 'stop', 'message': {'content': payload['summary']},
        }]}

        response = self.client.post(INSIGHTS, {'content': self.conversation.content}, format='json')

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data, payload)
        self.assertEqual(post.call_args.args[0], 'http://insights-model:8080/v1/chat/completions')
        self.assertEqual(post.call_args.kwargs['json']['messages'][1]['content'],
                         'Reconcile the demo orders before the pilot.')
        redis_client.return_value.__enter__.return_value.lock.assert_called_once_with(
            'knoledgr:conversation-insights:inference', timeout=65, blocking=False)
        provider.assert_not_called()

    @override_settings(CONVERSATION_INSIGHTS_LOCAL_URL='http://insights-model:8080')
    @patch(PROVIDER)
    @patch('apps.organizations.local_insights.redis.Redis.from_url')
    @patch('apps.organizations.local_insights.requests.post')
    def test_busy_local_model_returns_without_queueing_or_calling_anthropic(self, post, redis_client, provider):
        lock = redis_client.return_value.__enter__.return_value.lock.return_value
        lock.__enter__.side_effect = LockError()

        response = self.client.post(INSIGHTS, {'content': self.conversation.content}, format='json')

        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.data['code'], 'busy')
        post.assert_not_called()
        provider.assert_not_called()

    @patch(PROVIDER)
    def test_individual_summary_endpoint_never_returns_error_text_as_summary(self, provider):
        provider.return_value.messages.create.side_effect = RuntimeError(RAW_ERROR)
        response = self.client.post('/api/organizations/ai/summary/', {'content': self.conversation.content}, format='json')
        self.assertEqual(response.status_code, 503)
        self.assertNotIn('summary', response.data)
        self.assertNotIn('req_example', str(response.data))

    @patch(PROVIDER)
    def test_background_failure_clears_legacy_error_summary_and_stops_after_one_call(self, provider):
        Conversation.objects.filter(pk=self.conversation.pk).update(ai_summary=f'AI processing error: {RAW_ERROR}')
        provider.return_value.messages.create.side_effect = RuntimeError(RAW_ERROR)

        process_conversation_ai(self.conversation.pk)

        self.conversation.refresh_from_db()
        self.assertEqual(self.conversation.ai_summary, '')
        self.assertFalse(self.conversation.ai_processed)
        self.assertNotIn('req_example', self.conversation.ai_processing_error)
        provider.return_value.messages.create.assert_called_once()

    @patch(PROVIDER)
    def test_background_outage_retains_a_previously_generated_summary(self, provider):
        self.conversation.ai_summary = 'An earlier valid summary.'
        self.conversation.save(update_fields=['ai_summary'])
        provider.return_value.messages.create.side_effect = RuntimeError(RAW_ERROR)

        process_conversation_ai(self.conversation.pk)

        self.conversation.refresh_from_db()
        self.assertEqual(self.conversation.ai_summary, 'An earlier valid summary.')
        self.assertTrue(self.conversation.ai_processed)

    def test_old_provider_errors_do_not_supply_search_terms_or_link_previews(self):
        self.conversation.ai_summary = f'AI processing error: {RAW_ERROR}'
        self.conversation.plain_language_summary = f'Summary unavailable: {RAW_ERROR}'

        self.assertEqual(ContextEngine._build_preview_text(self.conversation), 'Reconcile the demo orders before the pilot.')
        self.assertNotIn('credit', ContextEngine._extract_search_terms(self.conversation))
        response = ConversationDetailSerializer(self.conversation).data
        self.assertEqual(response['ai_summary'], '')
        self.assertEqual(response['plain_language_summary'], '')
