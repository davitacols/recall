from django.test import TestCase
from rest_framework.test import APIClient

from apps.agile.models import Board, Issue, Project, Sprint, WorkflowTransition
from apps.organizations.models import Organization, User


class AgileWorkflowTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.org = Organization.objects.create(name='Planning', slug='planning')
        self.admin = User.objects.create_user(username='planner', email='planner@example.test', organization=self.org, role='admin')
        self.member = User.objects.create_user(username='contributor', email='contributor@example.test', organization=self.org, role='contributor')
        self.project = Project.objects.create(organization=self.org, name='Oakveri Dev', key='OAK')
        self.board = Board.objects.create(organization=self.org, project=self.project, name='Board', board_type='kanban')
        self.client.force_authenticate(self.admin)
        self.sprints = f'/api/agile/projects/{self.project.pk}/sprints/'
        self.issues = f'/api/agile/projects/{self.project.pk}/issues/'
        self.window = {'name': 'Pilot', 'start_date': '2026-12-01', 'end_date': '2026-12-31'}

    def create_sprint(self, name='Pilot'):
        result = self.client.post(self.sprints, {**self.window, 'name': name}, format='json')
        self.assertEqual(result.status_code, 201, result.data)
        return result.data

    def issue(self, suffix, **changes):
        return Issue.objects.create(
            organization=self.org, project=self.project, board=self.board, reporter=self.admin,
            key=f'OAK-{suffix}', title=f'Task {suffix}', status='todo', **changes,
        )

    def test_sprints_can_be_created_started_and_completed_from_project(self):
        no_dates = self.client.post(self.sprints, {'name': 'Missing dates'}, format='json')
        self.assertEqual(no_dates.status_code, 400)
        self.assertIn('start_date', no_dates.data)
        first = self.create_sprint()
        other = self.create_sprint('Next sprint')
        current_url = '/api/agile/current-sprint/'
        self.assertIsNone(self.client.get(current_url).data)
        first_url = f'/api/agile/sprints/{first["id"]}/detail/'
        other_url = f'/api/agile/sprints/{other["id"]}/detail/'
        self.assertEqual(self.client.patch(first_url, {'status': 'completed'}, format='json').status_code, 400)
        item = self.issue(1)
        self.assertEqual(self.client.patch(f'/api/agile/issues/{item.id}/', {'sprint_id': first['id']}, format='json').status_code, 200)
        self.assertEqual(self.client.patch(first_url, {'status': 'active'}, format='json').status_code, 200)
        self.assertEqual(self.client.patch(other_url, {'status': 'active'}, format='json').status_code, 400)
        self.assertEqual(self.client.get(current_url).data['issues'][0]['id'], item.id)
        self.assertEqual(self.client.patch(first_url, {'status': 'completed'}, format='json').status_code, 200)
        self.assertIsNone(self.client.get(current_url).data)
        self.assertEqual(self.client.get(first_url).data['issues'][0]['id'], item.id)
        self.assertEqual(self.client.patch(other_url, {'status': 'active'}, format='json').status_code, 200)

    def test_legacy_sprint_endpoint_shares_date_and_permission_validation(self):
        sprint = self.create_sprint()
        endpoint = f'/api/agile/sprints/{sprint["id"]}/'
        self.assertEqual(self.client.put(endpoint, {'end_date': '2026-11-01'}, format='json').status_code, 400)
        self.assertEqual(self.client.put(endpoint, {'status': 'unknown'}, format='json').status_code, 400)
        self.assertEqual(self.client.get(endpoint).data['end_date'], Sprint.objects.get(pk=sprint['id']).end_date)
        self.client.force_authenticate(self.member)
        self.assertEqual(self.client.put(endpoint, {'name': 'Changed'}, format='json').status_code, 403)
        self.assertEqual(self.client.post(self.sprints, self.window, format='json').status_code, 403)
        self.assertEqual(self.client.delete(endpoint).status_code, 403)

    def test_parent_updates_are_visible_and_reject_cycles_or_other_projects(self):
        parent, child = self.issue(1), self.issue(2)
        parent_url = f'/api/agile/issues/{parent.key}/'
        child_url = f'/api/agile/issues/{child.key}/'
        self.assertEqual(self.client.put(child_url, {'parent_id': parent.pk}, format='json').status_code, 200)
        self.assertEqual(self.client.get(child_url).data['parent_issue_id'], parent.pk)
        self.assertEqual(self.client.get(parent_url).data['subtasks'][0]['id'], child.pk)
        self.assertEqual(self.client.put(parent_url, {'parent_issue': child.pk}, format='json').status_code, 400)
        self.assertEqual(self.client.put(child_url, {'parent_issue_id': child.pk}, format='json').status_code, 400)
        outside = Project.objects.create(organization=self.org, name='Other', key='OTH')
        foreign_board = Board.objects.create(organization=self.org, project=outside, name='Board', board_type='kanban')
        foreign_issue = Issue.objects.create(organization=self.org, project=outside, board=foreign_board, reporter=self.admin, key='OTH-1', title='Foreign task')
        self.assertEqual(self.client.put(child_url, {'parent_issue_id': foreign_issue.id}, format='json').status_code, 400)
        self.assertEqual(self.client.put(child_url, {'parent_issue_id': None}, format='json').status_code, 200)
        self.assertEqual(self.client.get(parent_url).data['subtasks'], [])

    def test_workflow_preview_and_write_apply_the_same_rules(self):
        issue = self.issue(1)
        WorkflowTransition.objects.create(
            organization=self.org, from_status='todo', to_status='in_review', requires_comment=True,
        )
        detail = f'/api/agile/issues/{issue.id}/'
        self.assertEqual(self.client.get(detail).data['allowed_transitions'], [{'status': 'in_review', 'requires_comment': True}])
        request = {'status': 'in_review'}
        self.assertFalse(self.client.post(f'{detail}validate-transition/', request, format='json').data['valid'])
        self.assertEqual(self.client.patch(detail, request, format='json').status_code, 400)
        request['transition_comment'] = 'Ready for review.'
        self.assertTrue(self.client.post(f'{detail}validate-transition/', request, format='json').data['valid'])
        self.assertEqual(self.client.patch(detail, request, format='json').status_code, 200)

    def test_issue_blocker_can_be_reported_and_resolved_without_a_sprint(self):
        issue = self.issue(1)
        delivery = f'/api/agile/projects/{self.project.pk}/delivery/'
        created = self.client.post(delivery, {
            'title': 'Waiting on source location', 'description': 'Need the repository location.',
            'type': 'dependency', 'issue_id': issue.pk,
        }, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        issue_url = f'/api/agile/issues/{issue.pk}/'
        self.assertEqual(self.client.get(issue_url).data['blockers'][0]['status'], 'active')
        resolved = self.client.patch(f'{delivery}blockers/{created.data["id"]}/', {
            'resolution_notes': 'Repository supplied.',
        }, format='json')
        self.assertEqual(resolved.status_code, 200, resolved.data)
        blocker = self.client.get(issue_url).data['blockers'][0]
        self.assertEqual(blocker['status'], 'resolved')
        self.assertEqual(blocker['resolution_notes'], 'Repository supplied.')
