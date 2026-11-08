from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("engagement", "0006_organization_team_teammembership_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="certificate",
            name="public_name_visible",
            field=models.BooleanField(default=True),
        ),
    ]
