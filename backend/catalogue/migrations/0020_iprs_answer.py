import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("catalogue", "0019_team")]

    operations = [
        migrations.CreateModel(
            name="IprsAnswer",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("key", models.CharField(max_length=200)),
                ("data", models.JSONField(blank=True, default=dict)),
                ("by", models.CharField(blank=True, max_length=254)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("client", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="iprs_answers", to="catalogue.client")),
            ],
            options={"unique_together": {("client", "key")}},
        ),
    ]
