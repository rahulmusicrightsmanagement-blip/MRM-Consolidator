import re

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def owners_to_users(apps, schema_editor):
    """The Owner typed on a client so far ("Asha", "Asha, Ravi", an email): assigned, where it is the name or email of
    exactly one user. The others stay unassigned – only the admins see them until one assigns them."""
    Client = apps.get_model("catalogue", "Client")
    ClientAssignment = apps.get_model("catalogue", "ClientAssignment")
    User = apps.get_model(*settings.AUTH_USER_MODEL.split("."))
    by_name = {}
    for u in User.objects.filter(is_active=True):
        email = u.email.strip().lower()
        for n in {u.first_name.strip().lower(), email, email.split("@")[0]} - {""}:
            by_name.setdefault(n, set()).add(u.id)
    rows = []
    for client in Client.objects.exclude(owner=""):
        found = []
        for n in re.split(r"\s*(?:[,;/&+|]|\band\b)\s*", client.owner.strip().lower()):
            ids = by_name.get(n.strip(), set())
            if len(ids) == 1 and (uid := next(iter(ids))) not in found:
                found.append(uid)
        rows += [ClientAssignment(client_id=client.id, user_id=uid, assigned_by="Owner before v2.6.0") for uid in found[:3]]
    ClientAssignment.objects.bulk_create(rows)


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ('catalogue', '0018_song_list_value'),
    ]

    operations = [
        migrations.CreateModel(
            name='ClientAssignment',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('assigned_by', models.CharField(blank=True, max_length=254)),
                ('assigned_at', models.DateTimeField(auto_now_add=True)),
                ('client', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='assignments', to='catalogue.client')),
                ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='client_assignments', to=settings.AUTH_USER_MODEL)),
            ],
            options={'ordering': ['id'], 'unique_together': {('client', 'user')}},
        ),
        migrations.CreateModel(
            name='SongLock',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('song', models.CharField(max_length=200)),
                ('title', models.CharField(blank=True, max_length=200)),
                ('page', models.CharField(blank=True, max_length=40)),
                ('since', models.DateTimeField()),
                ('seen_at', models.DateTimeField()),
                ('client', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='song_locks', to='catalogue.client')),
                ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='+', to=settings.AUTH_USER_MODEL)),
            ],
            options={'ordering': ['since', 'id'], 'unique_together': {('client', 'song')}},
        ),
        migrations.CreateModel(
            name='SongTouch',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('song', models.CharField(max_length=200)),
                ('rev', models.BigIntegerField()),
                ('page', models.CharField(blank=True, max_length=40)),
                ('by', models.CharField(blank=True, max_length=254)),
                ('client', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='song_touches', to='catalogue.client')),
            ],
            options={'unique_together': {('client', 'song')}},
        ),
        migrations.CreateModel(
            name='ReviewState',
            fields=[
                ('client', models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, primary_key=True, related_name='review_state', serialize=False, to='catalogue.client')),
                ('rev', models.BigIntegerField(default=0)),
                ('files_rev', models.BigIntegerField(default=0)),
                ('stage2_rev', models.BigIntegerField(default=0)),
            ],
        ),
        migrations.RunPython(owners_to_users, migrations.RunPython.noop),
    ]
