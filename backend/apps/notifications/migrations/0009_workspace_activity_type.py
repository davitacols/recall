from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('notifications', '0008_alter_notification_notification_type'),
    ]

    operations = [
        migrations.AlterField(
            model_name='notification',
            name='notification_type',
            field=models.CharField(choices=[('mention', 'Mentioned'), ('reply', 'Reply'), ('reaction', 'Reaction'), ('decision', 'Decision'), ('task', 'Task'), ('goal', 'Goal'), ('meeting', 'Meeting'), ('issue_assigned', 'Issue Assigned'), ('reminder', 'Reminder'), ('badge', 'Badge Earned'), ('automation', 'Automation'), ('capture', 'Captured'), ('message', 'Message'), ('system', 'System'), ('workspace_activity', 'Workspace activity')], max_length=20),
        ),
    ]
