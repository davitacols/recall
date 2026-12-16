from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('conversations', '0017_conversation_external_id_conversation_source_and_more')]

    operations = [
        migrations.AddField(
            model_name='conversation',
            name='decision_draft_checked_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='conversation',
            name='decision_draft_next_attempt_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
