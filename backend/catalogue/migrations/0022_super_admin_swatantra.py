"""v3.2.0: swatantra.goongoonalo@gmail.com is the super admin (settings.SUPER_ADMIN_EMAIL);
the former super admin rahuljadhav0417@gmail.com stays on as an admin."""
from django.db import migrations

NEW = "swatantra.goongoonalo@gmail.com"
OLD = "rahuljadhav0417@gmail.com"


def forwards(apps, schema_editor):
    User = apps.get_model("auth", "User")
    User.objects.filter(email__iexact=OLD).update(is_staff=True, is_superuser=False, is_active=True)
    User.objects.filter(email__iexact=NEW).update(is_staff=True, is_superuser=True, is_active=True)


def backwards(apps, schema_editor):
    User = apps.get_model("auth", "User")
    User.objects.filter(email__iexact=OLD).update(is_staff=True, is_superuser=True)


class Migration(migrations.Migration):
    dependencies = [
        ("catalogue", "0021_iprs_change"),
        ("auth", "0012_alter_user_first_name_max_length"),
    ]
    operations = [migrations.RunPython(forwards, backwards)]
