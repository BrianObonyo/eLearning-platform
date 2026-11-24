from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("messaging", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="presence",
            name="typing_conversation",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="typing_participants",
                to="messaging.conversation",
            ),
        ),
        migrations.AddField(
            model_name="presence",
            name="typing_updated_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
