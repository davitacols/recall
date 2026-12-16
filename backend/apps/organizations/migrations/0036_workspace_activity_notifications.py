from django.db import migrations, models


def keep_legacy_user_inserts_working(apps, schema_editor):
    if schema_editor.connection.vendor == 'postgresql':
        table = schema_editor.quote_name(apps.get_model('organizations', 'User')._meta.db_table)
        schema_editor.execute(f'ALTER TABLE {table} ALTER COLUMN workspace_activity_notifications SET DEFAULT FALSE')


class Migration(migrations.Migration):
    dependencies = [('organizations', '0035_decision_drafts_enabled_at')]

    operations = [
        migrations.AddField(
            model_name='user',
            name='workspace_activity_notifications',
            field=models.BooleanField(default=False),
        ),
        migrations.RunPython(keep_legacy_user_inserts_working, migrations.RunPython.noop),
    ]
