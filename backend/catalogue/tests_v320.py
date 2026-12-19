"""v3.2.0: swatantra.goongoonalo@gmail.com is the super admin; the former super admin is an admin."""
import importlib

from django.apps import apps as django_apps
from django.conf import settings
from django.contrib.auth.models import User
from django.test import TestCase

from catalogue import accounts

mig = importlib.import_module("catalogue.migrations.0022_super_admin_swatantra")


class SuperAdminSwapTests(TestCase):
    def test_default_super_admin(self):
        self.assertEqual(settings.SUPER_ADMIN_EMAIL, "swatantra.goongoonalo@gmail.com")

    def test_migration_roles(self):
        old = User.objects.create(username=mig.OLD, email=mig.OLD, is_staff=True, is_superuser=True)
        new = User.objects.create(username=mig.NEW, email=mig.NEW)
        mig.forwards(django_apps, None)
        old.refresh_from_db(); new.refresh_from_db()
        self.assertEqual(accounts.role(old), "admin")
        self.assertFalse(old.is_superuser)
        self.assertEqual(accounts.role(new), "super_admin")
        self.assertTrue(new.is_staff and new.is_superuser)
