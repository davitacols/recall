from django.db.models import Q
from rest_framework.exceptions import ValidationError

from .models import Issue, WorkflowTransition


DEFAULT_TRANSITIONS = {
    'backlog': ('todo',),
    'todo': ('in_progress', 'done', 'backlog'),
    'in_progress': ('in_review', 'testing', 'done', 'todo'),
    'in_review': ('testing', 'done', 'in_progress'),
    'testing': ('done', 'in_progress'),
    'done': ('in_progress',),
}


def status_rules(issue):
    custom = WorkflowTransition.objects.filter(
        organization_id=issue.organization_id, from_status=issue.status,
    ).filter(Q(issue_type=issue.issue_type) | Q(issue_type='')).order_by('id')
    rules = {}
    valid_statuses = dict(Issue.STATUS_CHOICES)
    for rule in custom:
        if rule.to_status in valid_statuses:
            rules.setdefault(rule.to_status, rule)
    if rules or custom:
        return rules
    return dict.fromkeys(DEFAULT_TRANSITIONS.get(issue.status, ()))


def check_transition(issue, target, data):
    if target == issue.status:
        return None, []
    rules = status_rules(issue)
    if not isinstance(target, str) or target not in rules:
        return None, [f'Cannot transition from {issue.status} to {target}']
    rule = rules[target]
    if rule is None:
        return None, []
    errors = []
    assignee = data.get('assignee_id', issue.assignee_id)
    points = data.get('story_points', issue.story_points)
    comment = data.get('transition_comment') or data.get('comment') or ''
    if rule.requires_assignee and assignee in (None, '', 'null'):
        errors.append('Issue must be assigned')
    if rule.requires_story_points and not points:
        errors.append('Issue must have story points')
    if rule.requires_comment and (not isinstance(comment, str) or not comment.strip()):
        errors.append('Transition comment is required')
    return rule, errors


def read_parent_id(data):
    parent_ids = set()
    for field in ('parent_issue_id', 'parent_issue', 'parent_id'):
        if field not in data:
            continue
        value = data[field]
        if value in (None, '', 'null'):
            parent_ids.add(None)
        elif type(value) is int and 0 < value < 2**63:
            parent_ids.add(value)
        elif isinstance(value, str) and len(value) <= 19 and value.isascii() and value.isdecimal() and 0 < int(value) < 2**63:
            parent_ids.add(int(value))
        else:
            raise ValidationError({'error': 'Parent issue must be a positive issue ID.'})
    if len(parent_ids) > 1:
        raise ValidationError({'error': 'The parent issue fields disagree.'})
    return (bool(parent_ids), next(iter(parent_ids), None))


def validate_parent(issue, parent_id):
    issues = Issue.objects.filter(project_id=issue.project_id, organization_id=issue.organization_id)
    visited = {issue.pk}
    while parent_id is not None:
        if parent_id in visited:
            raise ValidationError({'error': 'An issue cannot be its own ancestor.'})
        visited.add(parent_id)
        parent = issues.filter(pk=parent_id).values('parent_issue_id').first()
        if parent is None:
            raise ValidationError({'error': 'Select a parent issue from the same project.'})
        parent_id = parent['parent_issue_id']


COLUMN_NAMES = {
    'backlog': ('Backlog',),
    'todo': ('To Do', 'Todo'),
    'in_progress': ('In Progress',),
    'in_review': ('In Review', 'Review'),
    'testing': ('Testing',),
    'done': ('Done',),
}


def column_status(column):
    name = column.name.strip().casefold()
    return next((status for status, names in COLUMN_NAMES.items()
                 if any(name == label.casefold() for label in names)), None)


def status_column(board, status):
    columns = list(board.columns.order_by('order', 'pk'))
    existing = next((column for column in columns if column_status(column) == status), None)
    if existing:
        return existing
    if status in COLUMN_NAMES:
        return board.columns.create(name=COLUMN_NAMES[status][0],
                                    order=max((column.order for column in columns), default=-1) + 1)
    return None
