from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        ('agile', '0028_releases_timestamptz'),
        ('decisions', '0017_decision_project'),
    ]

    operations = [
        migrations.AddField(
            model_name='blocker',
            name='project',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL,
                                    related_name='blockers', to='agile.project'),
        ),
        migrations.AddField(
            model_name='blocker',
            name='resolution_decision',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL,
                                    related_name='resolved_blockers', to='decisions.decision'),
        ),
        migrations.AddField(
            model_name='blocker',
            name='resolution_notes',
            field=models.TextField(blank=True, null=True),
        ),
    ]
