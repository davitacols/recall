from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        ('business', '0012_timestamptz_alignment'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name='documentcomment',
            name='parent_comment',
            field=models.ForeignKey(
                blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL,
                to='business.documentcomment',
            ),
        ),
        migrations.AddField(
            model_name='documentcomment',
            name='liked_by',
            field=models.ManyToManyField(
                blank=True, related_name='liked_document_comments', to=settings.AUTH_USER_MODEL,
            ),
        ),
    ]
