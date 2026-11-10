from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("engagement", "0007_certificate_public_name_visible"),
    ]

    operations = [
        migrations.AddField(
            model_name="certificate",
            name="signed_payload",
            field=models.JSONField(blank=True, default=dict, editable=False),
        ),
        migrations.AddField(
            model_name="certificate",
            name="signature",
            field=models.CharField(blank=True, editable=False, max_length=128),
        ),
        migrations.AddField(
            model_name="certificate",
            name="signing_key_id",
            field=models.CharField(blank=True, editable=False, max_length=64),
        ),
    ]
