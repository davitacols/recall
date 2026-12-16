from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('organizations', '0034_rename_agent_budget_org_ym_idx_org_agent_b_organiz_f8b17f_idx_and_more'),
    ]

    operations = [
        migrations.AddField(
            model_name='organization',
            name='decision_drafts_enabled_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
