from django.db import migrations, models


def keep_legacy_proposal_inserts_working(apps, schema_editor):
    if schema_editor.connection.vendor == 'postgresql':
        table = schema_editor.quote_name(apps.get_model('decisions', 'Proposal')._meta.db_table)
        schema_editor.execute(f'ALTER TABLE {table} ALTER COLUMN drafted_automatically SET DEFAULT FALSE')


class Migration(migrations.Migration):
    dependencies = [
        ('decisions', '0017_decision_project'),
        ('conversations', '0018_decision_draft_check'),
    ]

    operations = [
        migrations.AddField(
            model_name='proposal',
            name='source_conversation',
            field=models.OneToOneField(
                blank=True, null=True, on_delete=models.SET_NULL,
                related_name='decision_draft', to='conversations.conversation',
            ),
        ),
        migrations.AddField(
            model_name='proposal',
            name='drafted_automatically',
            field=models.BooleanField(default=False),
        ),
        migrations.RunPython(keep_legacy_proposal_inserts_working, migrations.RunPython.noop),
    ]
