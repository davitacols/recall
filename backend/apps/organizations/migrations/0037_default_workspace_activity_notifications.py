from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('organizations', '0036_workspace_activity_notifications')]

    operations = [
        migrations.AlterField(
            model_name='user',
            name='workspace_activity_notifications',
            field=models.BooleanField(default=True),
        ),
    ]
