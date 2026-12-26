from django.db import migrations, models
import django.utils.timezone
from django.db.models import Count


def backfill_closeouts(apps, schema_editor):
    Sprint = apps.get_model('agile', 'Sprint')
    for sprint in Sprint.objects.filter(status='completed').iterator():
        rows = []
        for issue in sprint.issues.select_related('assignee'):
            name = None
            if issue.assignee:
                name = (issue.assignee.full_name or ' '.join(filter(None, (issue.assignee.first_name, issue.assignee.last_name))).strip()
                        or issue.assignee.username)
            rows.append({
                'id': issue.id, 'key': issue.key, 'title': issue.title,
                'description': issue.description, 'status': issue.status,
                'priority': issue.priority, 'issue_type': issue.issue_type,
                'assignee': name, 'assignee_id': issue.assignee_id, 'story_points': issue.story_points,
                'due_date': issue.due_date.isoformat() if issue.due_date else None,
            })
        Sprint.objects.filter(pk=sprint.pk).update(closeout={
            'issues': rows, 'blocked': sprint.blockers.exclude(status='resolved').count(),
        })


def merge_retrospectives(apps, schema_editor):
    Retrospective = apps.get_model('agile', 'Retrospective')
    duplicates = (Retrospective.objects.order_by().values('sprint_id')
                  .annotate(total=Count('pk')).filter(total__gt=1))
    fields = ('what_went_well', 'what_needs_improvement', 'action_items', 'recurring_issues', 'positive_trends')
    for group in duplicates.iterator():
        rows = list(Retrospective.objects.filter(sprint_id=group['sprint_id']).order_by('pk'))
        primary = rows[0]
        for field in fields:
            merged = []
            for row in rows:
                value = getattr(row, field)
                for item in value if isinstance(value, list) else [value]:
                    if item and item not in merged:
                        merged.append(item)
            setattr(primary, field, merged)
        primary.save(update_fields=fields)
        Retrospective.objects.filter(pk__in=[row.pk for row in rows[1:]]).delete()


def add_standard_columns(apps, schema_editor):
    Board = apps.get_model('agile', 'Board')
    Column = apps.get_model('agile', 'Column')
    for board in Board.objects.prefetch_related('columns').iterator(chunk_size=100):
        existing = list(board.columns.all())
        names = {column.name.strip().casefold() for column in existing}
        if not ({'to do', 'in progress', 'in review', 'done'} <= names):
            continue
        position = max(column.order for column in existing)
        for name in ('Backlog', 'Testing'):
            if name.casefold() not in names:
                position += 1
                Column.objects.create(board=board, name=name, order=position)


class Migration(migrations.Migration):
    dependencies = [('agile', '0029_blocker_delivery')]
    operations = [
        migrations.AddField(model_name='sprint', name='started_at', field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(model_name='sprint', name='completed_at', field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(model_name='sprint', name='committed_points', field=models.IntegerField(blank=True, null=True)),
        migrations.AddField(model_name='sprint', name='closeout', field=models.JSONField(blank=True, null=True)),
        migrations.AlterField(model_name='issue', name='status_changed_at',
                              field=models.DateTimeField(default=django.utils.timezone.now)),
        migrations.RunPython(backfill_closeouts, migrations.RunPython.noop),
        migrations.RunPython(merge_retrospectives),
        migrations.RunPython(add_standard_columns, migrations.RunPython.noop),
        migrations.AddConstraint(model_name='retrospective', constraint=models.UniqueConstraint(
            fields=('sprint',), name='one_retrospective_per_sprint')),
    ]
