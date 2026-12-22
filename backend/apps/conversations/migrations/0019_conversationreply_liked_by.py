from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('conversations', '0018_decision_draft_check'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name='conversationreply',
            name='liked_by',
            field=models.ManyToManyField(
                blank=True, related_name='liked_conversation_replies', to=settings.AUTH_USER_MODEL,
            ),
        ),
    ]
