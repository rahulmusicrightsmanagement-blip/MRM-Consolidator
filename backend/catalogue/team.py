"""v2.6.0: several people on one client, without one's work going over another's.

Who sees a client – the users assigned to it (at most MAX_ASSIGNEES) and the admins. An admin assigns; whoever adds a
client is assigned to it. ClientAccessMiddleware checks every address that names a client, report, task or work.

One song, one person – the song a user has open is theirs (SongLock) until they go on, close the page or leave it idle;
the others see who has it and check other songs meanwhile.

Nothing written over – every save is numbered (ReviewState.rev), each song keeps its last one (SongTouch). A save says
which number its page had loaded: an answer on a song somebody saved after that is not written (screen).

GET/POST /api/clients/<id>/assignees/  {"users": [ids]}                          who the client is assigned to (POST: admins)
POST     /api/clients/<id>/working/    {page, hold: [{key, title}], rev, stage}  the songs this page has open → who works
                                       on what, and the songs others saved since rev
"""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import connection, transaction
from django.db.models import Q
from django.db.models.functions import Now
from django.http import Http404, JsonResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.http import require_http_methods

from .accounts import _body, is_admin, role
from .engine.normalize import printable
from .models import Client, ClientAssignment, ReviewState, SongLock, SongTouch

MAX_ASSIGNEES = 3
# A lock not renewed for this long is over. Above a minute: browsers slow a hidden tab's timers down to one a minute.
LIVE_SECONDS = 90
MAX_HOLD = 200   # songs one page can hold: the one open, and those with answers not saved yet
OTHER = "other"  # the Undo section's "Names and other answers": not a song


def name_of(user):
    return (user.first_name or user.email)[:254]


# ---------------------------------------------------------------- who sees a client

def visible_clients(user):
    return Client.objects.all() if is_admin(user) else Client.objects.filter(assignments__user=user)


def can_open(user, client_id):
    return is_admin(user) or ClientAssignment.objects.filter(client_id=client_id, user=user).exists()


# what an address names -> how to get from an assignment to it
NAMED = {"client_id": "client_id", "run_id": "client__runs", "task_id": "client__tasks", "work_id": "client__works"}


class ClientAccessMiddleware:
    """Any address with a client, report, task or work in it: 404 for a member the client is not assigned to."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        return self.get_response(request)

    def process_view(self, request, view, args, kwargs):
        named = {path: kwargs[k] for k, path in NAMED.items() if k in kwargs}
        if named and not is_admin(request.user) and not ClientAssignment.objects.filter(user_id=request.user.pk, **named).exists():
            # the same answer for one that does not exist: nothing is told about other people's clients
            return JsonResponse({"error": "This client does not exist or is not assigned to you. Ask an admin to assign it."}, status=404)
        return None


# ---------------------------------------------------------------- assigned to

def _person(user):
    return {"id": user.id, "name": name_of(user), "email": user.email, "role": role(user), "is_active": user.is_active}


def assignees(client_ids):
    """{client id: the users assigned to it, in the order they were} – one query."""
    out = {i: [] for i in client_ids}
    for a in ClientAssignment.objects.filter(client_id__in=client_ids).select_related("user"):
        out[a.client_id].append(_person(a.user))
    return out


class BadTeam(ValueError):
    pass


def assign(client, user_ids, by):
    """Exactly these users, from now on. The client row is locked: two admins at once cannot go over the limit."""
    if not isinstance(user_ids, list) or not all(isinstance(i, int) and not isinstance(i, bool) for i in user_ids):
        raise BadTeam("users must be a list of user ids")
    ids = list(dict.fromkeys(user_ids))
    if len(ids) > MAX_ASSIGNEES:
        raise BadTeam(f"A client can be assigned to {MAX_ASSIGNEES} people at most")
    with transaction.atomic():
        client = Client.objects.select_for_update().get(pk=client.pk)
        had = set(client.assignments.values_list("user_id", flat=True))
        users = {u.id: u for u in get_user_model().objects.filter(id__in=ids)}
        # someone disabled stays where they are, but is not put on a client
        if any(i not in users or (not users[i].is_active and i not in had) for i in ids):
            raise BadTeam("One of these users does not exist or is disabled")
        gone = had - set(ids)
        if gone:
            client.assignments.filter(user_id__in=gone).delete()
            client.song_locks.filter(user_id__in=gone).delete()
        ClientAssignment.objects.bulk_create([ClientAssignment(client=client, user=users[i], assigned_by=by) for i in ids if i not in had])
        # the follow-up tasks take the client's owner, and searches and exports show it
        client.owner = ", ".join(name_of(users[i]) for i in ids)[:100]
        client.save(update_fields=["owner"])


@require_http_methods(["GET", "POST"])
def client_assignees(request, client_id):
    client = get_object_or_404(Client, pk=client_id)
    if request.method == "POST":
        if not is_admin(request.user):
            return JsonResponse({"error": "Only an admin can assign a client."}, status=403)
        try:
            assign(client, _body(request).get("users"), name_of(request.user))
        except BadTeam as e:
            return JsonResponse({"error": str(e)}, status=400)
        # v2.7.0: their step is worked out now, not when they open the client (views imports this module)
        from .views import prepare_soon
        prepare_soon(client.id)
    return JsonResponse({"assignees": assignees([client.id])[client.id], "max": MAX_ASSIGNEES})


# ---------------------------------------------------------------- the order of saves

def rev(client):
    """The client's last save. Read before the answers are: one made meanwhile then counts as newer, never as seen."""
    return ReviewState.objects.filter(client=client).values_list("rev", flat=True).first() or 0


def next_rev(client, mark=None):
    """The number of the save being made. The row stays locked until it is committed: saves on a client go one after
    another. mark: "files_rev" / "stage2_rev" – a file was replaced with it. (The row as it is now stays on the client
    for screen(): not asked for again.)"""
    assert mark in (None, "files_rev", "stage2_rev") and connection.in_atomic_block
    also = f", {mark} = catalogue_reviewstate.rev + 1" if mark else ""
    with connection.cursor() as c:
        c.execute("INSERT INTO catalogue_reviewstate (client_id, rev, files_rev, stage2_rev) VALUES (%s, 1, %s, %s) "
                  f"ON CONFLICT (client_id) DO UPDATE SET rev = catalogue_reviewstate.rev + 1{also} RETURNING rev, files_rev, stage2_rev",
                  [client.id, int(mark == "files_rev"), int(mark == "stage2_rev")])
        client.saves = dict(zip(("rev", "files_rev", "stage2_rev"), c.fetchone()))
    return client.saves["rev"]


def stamp_of(body):
    """The page a save comes from, and the save it had loaded (None: a page from before v2.6.0)."""
    s = body.get("stamp") if isinstance(body.get("stamp"), dict) else {}
    r = s.get("rev")
    return {"page": str(s.get("page") or "")[:40], "rev": r if isinstance(r, int) and not isinstance(r, bool) and r >= 0 else None}


def songs_in(raw):
    """The songs a save names ([{key, title}]) as {key: title}."""
    out = {}
    for s in raw if isinstance(raw, list) else []:
        if isinstance(s, dict) and s.get("key") and str(s["key"]) != OTHER:
            out.setdefault(str(s["key"])[:200], str(s.get("title") or "")[:200])
    return out


def _live(client):
    return client.song_locks.filter(seen_at__gt=Now() - timedelta(seconds=LIVE_SECONDS))


def _linked(items):
    """The answers that go together – those that share a song, through any number of others: {song: its group}."""
    up = {}

    def top(k):
        while up[k] != k:
            up[k] = up[up[k]]
            k = up[k]
        return k
    for songs in items.values():
        first = None
        for k in songs:
            up.setdefault(k, k)
            first = top(k) if first is None else first
            up[top(k)] = first
    return {k: top(k) for k in up}


def screen(request, client, items, stamp, mark="files_rev"):
    """Which answers must not be written: {item id: {song key: title}} -> (set of item ids, [why]). Inside next_rev's
    transaction. A song somebody else has open, or saved after this page loaded it; with it go the answers that share a
    song with it, so that no change is half made."""
    busy = {x.song: x for x in _live(client).exclude(user=request.user).select_related("user")}
    newer = {}
    if stamp["rev"] is not None:
        if client.saves[mark] > stamp["rev"]:
            return set(items), [{"song": "", "title": "", "by": "", "why": "files"}]
        newer = dict(client.song_touches.filter(rev__gt=stamp["rev"]).exclude(page=stamp["page"]).values_list("song", "by"))
    if not busy and not newer:
        return set(), []
    group = _linked(items)
    hit = {k for k in group if k in busy or k in newer}
    stopped = {group[k] for k in hit}
    titles = {k: t for songs in items.values() for k, t in songs.items() if k in hit and t}
    why = [{"song": k, "title": titles.get(k) or (busy[k].title if k in busy else ""), "by": name_of(busy[k].user) if k in busy else newer[k],
            "why": "working" if k in busy else "changed"} for k in sorted(hit)]
    return {i for i, songs in items.items() if any(group[k] in stopped for k in songs)}, why


def touch(client, number, songs, page, by):
    SongTouch.objects.bulk_create([SongTouch(client=client, song=k, rev=number, page=page, by=by) for k in sorted(set(songs))],
                                  update_conflicts=True, unique_fields=["client", "song"], update_fields=["rev", "page", "by"])


def sentence(why):
    """Why an answer was not written, for a save that is one answer."""
    w = why[0]
    song = f"“{w['title']}”" if w["title"] else "this song"
    if w["why"] == "files":
        return "a file of this client was replaced since you opened the page – reload it"
    if w["why"] == "working":
        return f"{w['by']} is working on {song} – check it after they finish"
    return f"{w['by']} changed {song} after you opened it – look at it again first"


def in_the_way(request, client, what):
    """The answer to a step that would pull the work from under somebody (a file replaced, the client deleted) – None
    when nobody else has a song open."""
    x = _live(client).exclude(user=request.user).select_related("user").first()
    return JsonResponse({"error": f"{name_of(x.user)} is working on “{x.title}” now. {what} after they finish."}, status=409) if x else None


# ---------------------------------------------------------------- who works on what

@require_http_methods(["POST"])
def client_working(request, client_id):
    """What this page has open – the whole list each time, so leaving a song is sending the list without it. A song
    somebody else has stays theirs; asking again takes it once it is free.
    v2.7.0: every open page asks this again and again, so it only writes what changed: while a song stays open, three
    short queries (the client's saves, who has which song, "still here")."""
    body = printable(_body(request))
    stamp = stamp_of({"stamp": body})
    hold = dict(list(songs_in(body.get("hold")).items())[:MAX_HOLD])
    state = Client.objects.filter(pk=client_id).values("review_state__rev", "review_state__files_rev", "review_state__stage2_rev").first()
    if state is None:
        raise Http404("No such client")
    locks = SongLock.objects.filter(client_id=client_id)
    read = lambda: list(locks.select_related("user").annotate(over=Q(seen_at__lte=Now() - timedelta(seconds=LIVE_SECONDS))))
    have = read()
    mine = [x for x in have if x.user_id == request.user.id]
    kept = [x.song for x in mine if x.song in hold]
    left = [x.pk for x in mine if x.page == stamp["page"] and x.song not in hold]
    over = [x.pk for x in have if x.over and x.song not in kept]
    if left or over:
        # (one somebody came back to meanwhile is not over any more)
        locks.filter(Q(pk__in=left) | Q(pk__in=over, seen_at__lte=Now() - timedelta(seconds=LIVE_SECONDS))).delete()
    have = [x for x in have if x.pk not in left and x.pk not in over]
    renewed = locks.filter(user=request.user, song__in=kept).update(seen_at=Now(), page=stamp["page"]) if kept else 0
    free = [k for k in hold if k not in {x.song for x in have}]
    if free or renewed < len(kept):
        # the database decides between two who ask at once: a song has one lock
        SongLock.objects.bulk_create([SongLock(client_id=client_id, song=k, title=hold[k], user=request.user, page=stamp["page"], since=Now(), seen_at=Now())
                                      for k in sorted(free if renewed == len(kept) else hold)], ignore_conflicts=True)
        have = read()
    now = [{"song": x.song, "title": x.title, "user": x.user_id, "name": name_of(x.user), "since": x.since.isoformat(), "me": x.user_id == request.user.id}
           for x in have]
    last = state["review_state__rev"] or 0
    changed, files = [], False
    if stamp["rev"] is not None and last > stamp["rev"]:
        files = state["review_state__stage2_rev" if body.get("stage") == 2 else "review_state__files_rev"] > stamp["rev"]
        changed = list(SongTouch.objects.filter(client_id=client_id, rev__gt=stamp["rev"]).exclude(page=stamp["page"]).values("song", "rev", "by"))
    return JsonResponse({"now": now, "changed": changed, "files": files, "rev": last})
