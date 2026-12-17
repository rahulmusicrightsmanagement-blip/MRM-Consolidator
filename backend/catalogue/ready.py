"""v2.7.0: pages that open faster, with less work for the database server (one query is one trip to it).

Answers kept ready – the client's page, step 2's songs, the steps' counts and an open report are the same for everybody who works on the
client. mark() asks the database, in one query, for the numbers that change with everything these answers are made of;
while they are the same, the answer made last is sent as it is – or only "not changed", when the browser still has it.

One thing at a time – work nobody waits for (an assigned client made ready, reports processed again) goes through one
queue per server process, not one thread and database connection per client all at once.
"""
import fcntl
import gzip
import hashlib
import logging
import pickle
import queue
import re
import threading
from collections import namedtuple
from contextlib import contextmanager
from datetime import date
from pathlib import Path

from django.conf import settings
from django.core.cache import cache
from django.db import connection
from django.http import HttpResponse
from django.utils.cache import get_conditional_response, patch_vary_headers
from django.utils.text import compress_string

from .release import APP_VERSION

logger = logging.getLogger(__name__)
KEEP = 24 * 60 * 60   # an answer nobody asks for is dropped after a day

# steps / run: changes with everything the steps / a report are made of · page: with the client's page (only when asked
# for) · shared: with what every client shares · rev: the client's last save · changes: (how many, the newest, the last
# undone) of the Undo section · ipi: the IPI list
State = namedtuple("State", "client_id steps run page shared rev changes ipi")

# the client's page also counts its works, registrations and tasks, and names who it is assigned to
_OF_PAGE = """row((SELECT string_agg(md5(summary::text), '' ORDER BY id) FROM catalogue_dspfile WHERE client_id = c.id),
    (SELECT row(count(*), max(id)) FROM catalogue_clientsociety WHERE client_id = c.id),
    (SELECT string_agg(row(a.id, u.id, u.first_name, u.email, u.is_staff, u.is_superuser, u.is_active)::text, ',' ORDER BY a.id)
       FROM catalogue_clientassignment a JOIN auth_user u ON u.id = a.user_id WHERE a.client_id = c.id),
    (SELECT row(count(*), max(g.id), max(g.updated_at)) FROM catalogue_registration g JOIN catalogue_work w ON w.id = g.work_id WHERE w.client_id = c.id),
    (SELECT row(count(*), max(id), max(updated_at)) FROM catalogue_task WHERE client_id = c.id))::text"""

_OF_CLIENT = """
SELECT c.id, coalesce(s.rev, 0),
  -- what the steps and a report are made of
  row(c.name, c.ipi, c.stage1_done_at, c.stage1_done_by, s.rev, s.files_rev, s.stage2_rev,
    (SELECT row(count(*), max(id), max(uploaded_at)) FROM catalogue_masterfile WHERE client_id = c.id),
    (SELECT row(count(*), max(id), string_agg(sheet || coalesce(summary #>> '{flow,completed}', ''), '|' ORDER BY id)) FROM catalogue_dspfile WHERE client_id = c.id),
    (SELECT row(count(*), max(updated_at), md5(string_agg(summary::text, '' ORDER BY id))) FROM catalogue_run WHERE client_id = c.id),
    (SELECT row(count(*), max(f.id)) FROM catalogue_sourcefile f JOIN catalogue_run r ON r.id = f.run_id WHERE r.client_id = c.id),
    (SELECT row(count(*), max(d.updated_at)) FROM catalogue_linkdecision d JOIN catalogue_run r ON r.id = d.run_id WHERE r.client_id = c.id),
    (SELECT row(count(*), max(updated_at)) FROM catalogue_cleandecision WHERE client_id = c.id),
    (SELECT row(count(*), max(updated_at)) FROM catalogue_masteredit WHERE client_id = c.id),
    (SELECT row(count(*), max(updated_at)) FROM catalogue_songflag WHERE client_id = c.id))::text,
  -- a report shows these too
  row(c.owner, c.due_date, c.home_society,
    (SELECT row(count(*), max(id), max(updated_at)) FROM catalogue_work WHERE client_id = c.id))::text,
  %(page)s,
  x.n, x.last, x.undone,
  -- the same for every client
  row((SELECT row(count(*), max(id), max(updated_at)) FROM catalogue_namealias),
    (SELECT row(max(updated_at), string_agg(id || ':' || "position" || ':' || active, ',' ORDER BY id)) FROM catalogue_remark),
    (SELECT row(count(*), max(id)) FROM catalogue_versionkind),
    (SELECT row(count(*), max(id)) FROM catalogue_songlistvalue))::text,
  (SELECT coalesce(max(id), 0) FROM catalogue_ipiupload)
FROM catalogue_client c
LEFT JOIN catalogue_reviewstate s ON s.client_id = c.id
CROSS JOIN LATERAL (SELECT count(*) n, max(id) last, max(undone_at) undone FROM catalogue_cleanchange WHERE client_id = c.id) x
WHERE c.id = """


def mark(client_id=None, run_id=None, page=False):
    """The client's State (by its id, or by a report of it) – None when there is no such client. Read before the answers
    themselves: a save made meanwhile changes it, so an answer is at worst made once too often, never shown too old."""
    from .views import ENGINE_VERSION
    sql = _OF_CLIENT.replace("%(page)s", _OF_PAGE if page else "NULL")
    with connection.cursor() as c:
        if run_id is None:
            c.execute(sql + "%s", [client_id])
        else:
            c.execute(sql + "(SELECT client_id FROM catalogue_run WHERE id = %s)", [run_id])
        row = c.fetchone()
    if row is None:
        return None
    pk, rev, steps, run, of_page, n, last, undone, shared, ipi = row
    sha = lambda *parts: hashlib.sha1(repr((APP_VERSION, ENGINE_VERSION, *parts)).encode(), usedforsecurity=False).hexdigest()
    also = (shared, ipi, n, last, undone)
    # (the page's date is also the server's own: what is overdue changes at midnight)
    return State(pk, sha(steps, *also), sha(steps, run, *also), sha(steps, run, of_page, date.today(), *also) if page else None,
                 sha(shared), rev, (n, last, undone), ipi)


# ---------------------------------------------------------------- answers

@contextmanager
def _one_at_a_time(slot):
    """Two people open the same client: the second waits for the first one's answer instead of making it again. A lock
    on a file holds between the server's processes too, and is gone with the process."""
    folder = Path(settings.CACHES["default"]["LOCATION"]) / "locks"
    folder.mkdir(parents=True, exist_ok=True)
    with open(folder / re.sub(r"\W", "_", slot), "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        yield


def made(slot, current, build):
    """The JSON answer of this slot, packed (gzip): the kept one while its mark is the current one, else made by build().
    An answer that is not 200 is handed back as it is, and not kept. Returns (packed | None, response | None)."""
    def kept():
        was = cache.get(f"ready-{slot}")
        return was[1] if was and was[0] == current else None
    if (packed := kept()) is not None:
        return packed, None
    with _one_at_a_time(slot):
        if (packed := kept()) is not None:
            return packed, None
        response = build()
        if response.status_code != 200:
            return None, response
        packed = compress_string(response.content)
        cache.set(f"ready-{slot}", (current, packed), KEEP)   # one per slot: the older one is replaced
        return packed, None


def answer(request, slot, current, build):
    """made() for a request: nothing at all is made or sent again when the browser has this very answer."""
    etag = f'"{current}"'
    unchanged = get_conditional_response(request, etag=etag)
    if unchanged is not None:
        response = unchanged
    else:
        packed, other = made(slot, current, build)
        if other is not None:
            return other
        if re.search(r"\bgzip\b", request.headers.get("Accept-Encoding", "")):
            response = HttpResponse(packed, content_type="application/json", headers={"Content-Encoding": "gzip"})
        else:
            response = HttpResponse(gzip.decompress(packed), content_type="application/json")
    response["ETag"] = etag
    patch_vary_headers(response, ("Accept-Encoding",))
    return response


_shared = {}


def shared(name, state, build):
    """A small list every client shares (the remarks, the kinds of version …), kept in memory until one of them changes.
    A copy each time: whoever gets it may change it."""
    was = _shared.get(name)
    if was is None or was[0] != state.shared:
        was = _shared[name] = (state.shared, pickle.dumps(build()))
    return pickle.loads(was[1])


class AskAgainMiddleware:
    """A browser may keep the API's answers but asks each time whether they still hold (no-cache) – so a client taken
    from somebody is not shown to them from their browser's own copy."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if request.path.startswith("/api/") and not response.has_header("Cache-Control"):
            response["Cache-Control"] = "private, no-cache"
        return response


# ---------------------------------------------------------------- work nobody waits for

_jobs = queue.Queue()
_waiting = set()
_lock = threading.Lock()
_worker = None


def later(name, work):
    """work() after the ones asked for before it; asked for again while it waits, it is done once."""
    global _worker
    with _lock:
        if name in _waiting:
            return
        _waiting.add(name)
        _jobs.put((name, work))
        if _worker is None:
            _worker = threading.Thread(target=_run, name="catalogue later", daemon=True)
            _worker.start()


def _run():
    global _worker
    while True:
        try:
            name, work = _jobs.get(timeout=2)
        except queue.Empty:
            connection.close()   # this thread's own database connection
            with _lock:
                if _jobs.empty():
                    _worker = None
                    return
            continue
        with _lock:
            _waiting.discard(name)
        try:
            work()
        except Exception:
            logger.exception("%s failed", name)
            connection.close()
