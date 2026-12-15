from datetime import date

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.conversations.models import Conversation
from apps.decisions.models import Decision
from apps.organizations.models import Organization, User

from .models import Blocker, Board, DecisionIssueLink, Issue, Project, PullRequest, Sprint


class ProjectDeliveryTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.workspace = Organization.objects.create(name='Harbor', slug='harbor')
        cls.other_workspace = Organization.objects.create(name='Other workspace', slug='other')
        cls.user = User.objects.create_user(
            username='harbor-lead', email='lead@example.com', organization=cls.workspace, role='admin',
        )
        cls.outsider = User.objects.create_user(
            username='other-member', email='other@example.com', organization=cls.other_workspace, role='admin',
        )
        cls.project = Project.objects.create(organization=cls.workspace, name='Harbor rollout', key='HARBOR')
        cls.other_project = Project.objects.create(organization=cls.other_workspace, name='Other', key='OTHER')
        cls.board = Board.objects.create(organization=cls.workspace, project=cls.project, name='Harbor board')
        cls.issue = Issue.objects.create(
            organization=cls.workspace, project=cls.project, board=cls.board, key='HARBOR-1',
            title='Build payment retries', status='in_review', reporter=cls.user, assignee=cls.user,
        )
        cls.discussion = Conversation.objects.create(
            organization=cls.workspace, author=cls.user, title='Payment retries discussion',
            post_type='discussion', content='Agree on exhaustion behavior before shipping.',
        )
        cls.decision = Decision.objects.create(
            organization=cls.workspace, project=cls.project, decision_maker=cls.user,
            conversation=cls.discussion, title='Choose retry behavior', description='Review the timeout behavior.',
            rationale='Prevent duplicate charges.',
        )

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.endpoint = f'/api/agile/projects/{self.project.id}/delivery/'

    def test_project_delivery_includes_existing_sprint_blockers_and_linked_evidence(self):
        sprint = Sprint.objects.create(
            organization=self.workspace, project=self.project, name='Legacy sprint',
            start_date=date.today(), end_date=date.today(),
        )
        legacy = Blocker.objects.create(
            organization=self.workspace, sprint=sprint, conversation=self.discussion, blocked_by=self.user,
            title='Legacy blocker',
        )
        DecisionIssueLink.objects.create(decision=self.decision, issue=self.issue, impact_type='blocks')
        PullRequest.objects.create(
            organization=self.workspace, issue=self.issue, pr_number=123, title='Ship retry handling',
            url='https://github.com/example/harbor/pull/123', status='merged', merged_at=timezone.now(),
        )
        response = self.client.get(self.endpoint)
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row['id'] for row in response.data['blockers']], [legacy.id])
        self.assertEqual(response.data['pending_decisions'][0]['rationale'], self.decision.rationale)
        self.assertEqual(response.data['in_progress'][0]['decision']['id'], self.decision.id)
        self.assertEqual(response.data['shipped'][0]['source_url'], 'https://github.com/example/harbor/pull/123')

    def test_raise_assign_and_resolve_without_a_sprint(self):
        created = self.client.post(self.endpoint, {
            'title': 'Decide retry fallback',
            'description': 'Choose the behavior after the last retry.',
            'type': 'decision',
            'issue_id': self.issue.id,
        }, format='json')
        self.assertEqual(created.status_code, 201)
        blocker_id = created.data['id']
        blocker = Blocker.objects.get(id=blocker_id)
        self.assertEqual(blocker.project, self.project)
        self.assertIsNone(blocker.sprint_id)
        self.assertEqual(blocker.conversation.post_type, 'blocker')
        patch_endpoint = f'{self.endpoint}blockers/{blocker_id}/'
        assigned = self.client.patch(patch_endpoint, {'assigned_to_id': self.user.id}, format='json')
        self.assertEqual(assigned.status_code, 200)
        resolution = {
            'resolution_notes': 'Retry only idempotent requests.',
            'resolution_decision_id': self.decision.id,
        }
        self.assertEqual(self.client.patch(patch_endpoint, resolution, format='json').status_code, 200)
        blocker.refresh_from_db()
        resolved_at = blocker.resolved_at
        self.assertEqual(self.client.patch(patch_endpoint, resolution, format='json').status_code, 200)
        legacy_resolve = self.client.post(f'/api/agile/blockers/{blocker_id}/resolve/')
        self.assertEqual(legacy_resolve.status_code, 200)
        blocker.refresh_from_db()
        self.assertEqual(blocker.resolved_at, resolved_at)
        data = self.client.get(self.endpoint).data
        self.assertEqual(data['blockers'], [])
        self.assertEqual(data['resolved_blockers'][0]['decision']['id'], self.decision.id)
        self.assertEqual(data['resolved_blockers'][0]['owner']['id'], self.user.id)
        self.assertEqual(data['resolved_blockers'][0]['outcome'], resolution['resolution_notes'])

    def test_project_and_blocker_references_are_scoped_to_the_workspace(self):
        data = {
            'title': 'Check workspace boundaries',
            'description': 'Assign a workspace member to resolve the blocker.',
            'type': 'technical',
            'assigned_to_id': self.outsider.id,
        }
        self.assertEqual(self.client.post(self.endpoint, data, format='json').status_code, 400)
        self.assertFalse(Blocker.objects.exists())
        self.assertFalse(Conversation.objects.filter(title=data['title']).exists())
        self.assertEqual(self.client.get(f'/api/agile/projects/{self.other_project.id}/delivery/').status_code, 404)
        results = self.client.get(f'{self.endpoint}options/', {'kind': 'owner', 'q': 'other'}).data
        self.assertEqual(results, [])

    def test_decision_created_from_delivery_appears_in_the_project(self):
        response = self.client.post('/api/decisions/', {
            'title': 'Choose the next rollout',
            'description': 'Choose how to roll out retries to existing accounts.',
            'rationale': 'Limit exposure until error rates are known.',
            'project_id': self.project.id,
        }, format='json')
        self.assertEqual(response.status_code, 201)
        pending = self.client.get(self.endpoint).data['pending_decisions']
        self.assertIn('Choose the next rollout', [row['title'] for row in pending])
