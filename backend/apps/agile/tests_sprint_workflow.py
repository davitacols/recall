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

    def test_closeout_is_stable_across_carry_forward_and_drives_history_and_reports(self):
        from datetime import timedelta
        from django.utils import timezone

        now = timezone.localdate()
        self.window.update(start_date=(now - timedelta(days=5)).isoformat(),
                           end_date=(now + timedelta(days=7)).isoformat())
        sprint = self.create_sprint()
        sprint_id = sprint['id']
        detail = f'/api/agile/sprints/{sprint_id}/detail/'
        planned = self.create_sprint('Late plan')
        Sprint.objects.filter(pk=planned['id']).update(end_date=now - timedelta(days=1))
        legacy = Sprint.objects.create(organization=self.org, name='Older sprint', status='completed',
                                       start_date=now - timedelta(days=8), end_date=now - timedelta(days=1))
        issue = self.issue(1, sprint_id=sprint_id, story_points=5)
        url = f'/api/agile/issues/{issue.id}/'
        self.assertEqual(self.client.patch(detail, {'status': 'active'}, format='json').status_code, 200)
        self.assertEqual(self.client.patch(url, {'status': 'done'}, format='json').status_code, 200)
        self.assertEqual(self.client.patch(detail, {'status': 'completed'}, format='json').status_code, 200)
        self.assertEqual(self.client.post(f'/api/agile/projects/{self.project.id}/backlog/',
                                          {'issue_id': issue.id}, format='json').status_code, 200)
        self.assertEqual(self.client.patch(url, {'status': 'in_progress', 'story_points': 8}, format='json').status_code, 200)
        self.assertEqual(self.client.get(detail).data['issues'][0]['story_points'], 5)
        history = self.client.get('/api/agile/sprint-history/').data
        self.assertEqual([row['id'] for row in history], [sprint_id, legacy.id])
        self.assertIsNone(history[1]['project_id'])
        self.assertEqual(history[0]['completed'], 1)
        velocity = self.client.get(f'/api/agile/projects/{self.project.id}/velocity/').data
        self.assertEqual((velocity['committed'], velocity['completed']), (5, 5))
        chart = self.client.get(f'/api/agile/sprints/{sprint_id}/burndown/').data
        self.assertEqual(chart['remaining'], 0)
        self.assertEqual(chart['actual_line'][-1]['remaining'], 0)
        self.assertIsNone(chart['data'][-1]['actual'])
        self.assertEqual(self.client.get(f'/api/agile/sprints/{sprint_id}/analytics/').data['issues']['total'], 1)
        self.assertEqual(self.client.patch(url, {'sprint_id': sprint_id}, format='json').status_code, 400)

    def test_issue_updates_and_board_moves_use_the_same_transition_and_timestamp(self):
        from datetime import timedelta
        from django.utils import timezone
        from apps.agile.models import Column

        review = Column.objects.create(board=self.board, name='In Review', order=0)
        testing = Column.objects.create(board=self.board, name='Testing', order=1)
        issue = self.issue(1, column=review)
        when = timezone.now() - timedelta(days=2)
        Issue.objects.filter(pk=issue.id).update(status='in_review', status_changed_at=when)
        url = f'/api/agile/issues/{issue.id}/'
        self.assertEqual(self.client.patch(url, {'title': 'Copy edit'}, format='json').status_code, 200)
        issue.refresh_from_db()
        self.assertEqual(issue.status_changed_at, when)
        WorkflowTransition.objects.create(organization=self.org, from_status='in_review',
                                          to_status='testing', requires_comment=True)
        move = {'column_id': testing.id, 'status': 'testing'}
        self.assertEqual(self.client.post(f'{url}move/', move, format='json').status_code, 400)
        self.assertEqual(self.client.post(f'{url}move/', {
            **move, 'transition_comment': 'Ready for testing',
        }, format='json').status_code, 200)
        issue.refresh_from_db()
        self.assertEqual(issue.column_id, testing.id)
        self.assertIsNone(issue.sprint_id)
        self.assertGreater(issue.status_changed_at, when)

    def test_bulk_transition_rolls_back_when_one_issue_fails(self):
        first, second = self.issue(1), self.issue(2)
        Issue.objects.filter(pk=second.id).update(status='backlog')
        response = self.client.post('/api/agile/issues/bulk-update/', {
            'issue_ids': [first.id, second.id], 'updates': {'status': 'in_progress'},
        }, format='json')
        self.assertEqual(response.status_code, 400)
        first.refresh_from_db()
        second.refresh_from_db()
        self.assertEqual((first.status, second.status), ('todo', 'backlog'))

    def test_current_sprint_is_project_scoped_and_retrospective_saves_converge(self):
        another = Project.objects.create(organization=self.org, name='Other', key='OTH')
        first = self.create_sprint()
        other = Sprint.objects.create(organization=self.org, project=another, status='active', **self.window)
        self.assertEqual(self.client.patch(f'/api/agile/sprints/{first["id"]}/detail/',
                                          {'status': 'active'}, format='json').status_code, 200)
        current = self.client.get('/api/agile/current-sprint/', {'project_id': another.id}).data
        self.assertEqual(current['id'], other.id)
        saved = self.client.post('/api/agile/retrospectives/', {
            'sprint_id': other.id, 'what_went_well': ['Delivered on time'],
        }, format='json')
        endpoint = f'/api/agile/sprints/{other.id}/retrospective/'
        updated = self.client.post(endpoint, {'action_items': ['Document handoff']}, format='json')
        self.assertEqual(updated.data['id'], saved.data['id'])
        self.assertEqual(self.client.get(endpoint).data['what_went_well'], ['Delivered on time'])

    def test_global_blocker_resolves_project_item_and_displays_notes(self):
        url = '/api/agile/blockers/'
        created = self.client.post(url, {
            'project_id': self.project.id, 'title': 'Awaiting artwork', 'type': 'dependency',
        }, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        self.assertIsNone(created.data['sprint_id'])
        self.assertEqual(self.client.post(f'{url}{created.data["id"]}/resolve/',
                                         {'resolution_notes': 'Artwork supplied'}, format='json').status_code, 200)
        self.assertEqual(self.client.get(url).data, [])
        self.assertEqual(self.client.get(url, {'status': 'resolved'}).data[0]['resolution_notes'], 'Artwork supplied')

    def test_active_issue_blockers_are_visible_on_the_board(self):
        from apps.agile.models import Blocker, Column

        column = Column.objects.create(board=self.board, name='To Do', order=0)
        issue = self.issue(1, column=column, issue_type='bug')
        result = self.client.post(f'/api/agile/projects/{self.project.id}/delivery/', {
            'title': 'Awaiting dimensions', 'type': 'dependency', 'issue_id': issue.id,
        }, format='json')
        self.assertEqual(result.status_code, 201, result.data)
        url = f'/api/agile/boards/{self.board.id}/'
        card = self.client.get(url).data['columns'][0]['issues'][0]
        self.assertTrue(card['is_blocked'])
        self.assertEqual(card['issue_type'], 'bug')
        self.assertTrue(card['allowed_transitions'])
        Blocker.objects.filter(pk=result.data['id']).update(status='resolved')
        card = self.client.get(url).data['columns'][0]['issues'][0]
        self.assertFalse(card['is_blocked'])
