"""v2.7.0 – answers kept ready are never out of date, for whoever asks; fewer trips to the database; a client made ready
when it is assigned; a database that does not answer is said so at once."""
import json
import socket
import threading
import time
from datetime import date
from unittest import mock

from django.core.cache import cache
from django.db import connection
from django.db.backends.postgresql import base as postgres
from django.db.utils import OperationalError
from django.test import Client as Browser
from django.test import SimpleTestCase, TransactionTestCase
from django.test.utils import CaptureQueriesContext

from mrm.postgres import base as ours

from . import dbdown, ready, remarks, views
from .models import Client, ClientAssignment, LinkDecision, NameAlias, Registration, Remark, Run, SongListValue, Task, VersionKind, Work
from .tests_v17 import LNV, MUSO, Base, lnv_file, muso_file
from .tests_v260 import GEET, person, post


class KeptAnswerTests(Base):
    def setUp(self):
        super().setUp()
        self.run_row = Run.objects.create(name="R", client_id=self.cid, society="IPRS", report_date=date(2026, 1, 5))
        self.ravi, self.other = person("Ravi")
        ClientAssignment.objects.create(client_id=self.cid, user=self.ravi)
        self.steps = f"/api/clients/{self.cid}/steps/?step="

    def fresh(self, step):
        """The answer worked out now, nothing kept."""
        return json.loads(views._steps(Client.objects.get(pk=self.cid), ready.mark(self.cid), step).content)

    def same(self, what):
        for step in ("0", "1", "3"):
            for who in (self.client, self.other):
                self.assertEqual(who.get(self.steps + step).json(), self.fresh(step), f"step {step} after: {what}")
        for who in (self.client, self.other):
            self.assertEqual(who.get(f"/api/clients/{self.cid}/").json(), json.loads(views._client_page(Client.objects.get(pk=self.cid)).content), f"client page after: {what}")
        url = f"/api/runs/{self.run_row.id}/"
        self.assertEqual(self.client.get(url).json(), json.loads(json.dumps(views._payload(Run.objects.get(pk=self.run_row.pk)))), f"report after: {what}")

    def test_never_out_of_date_whatever_changes(self):
        """Each kind of change there is, one after another: what is sent is always what would be worked out now."""
        self.same("the start")
        seen = {self.client.get(self.steps + "1")["ETag"]}

        def after(what, change, shows=True):
            change()
            self.same(what)
            tag = self.client.get(self.steps + "1")["ETag"]
            if shows is not None:
                self.assertEqual(tag not in seen, shows, what)
            seen.add(tag)

        boss = person("Boss", staff=True)[1]
        log = {"songs": [GEET], "text": "checked"}
        after("a match answered", lambda: self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}, "log": log}))
        after("the same answer changed", lambda: self.save({"key": "class:2", "choice": "version", "data": {"at": 1, "type": "Lofi"}, "log": log}))
        after("the matches on screen kept", lambda: self.send("clean/decisions/", {"quiet": True, "hold": {GEET["key"]: {"rows": {"2": "exact"}, "vers": {}}},
                                                                                  "items": [{"key": "class:3", "choice": "exact", "data": {"at": 1}, "log": log}]}))
        change = self.client.get(f"/api/clients/{self.cid}/changes/").json()["changes"][0]["id"]
        after("undone", lambda: self.send("changes/", {"undo": [change]}))
        after("made again", lambda: self.send("changes/", {"redo": change}))
        after("a song completed", lambda: self.save({"key": f"complete:{GEET['key'][2:]}", "choice": "yes", "log": log}))
        after("the completed songs counted", lambda: self.send("progress/", {"completed": {"songs": 1, "versions": 2}}))
        after("one person, said in another client", lambda: NameAlias.objects.create(key="name:anand bakshi|bakshi anand", choice="same", data={"a": "Anand Bakshi", "b": "Bakshi Anand"}))
        after("that taken back", lambda: NameAlias.objects.all().delete(), shows=None)   # (as it was before: the same answer)
        after("a remark added", lambda: post(boss, "/api/remarks/", {"name": "Checked with the label"}))
        mine = Remark.objects.get(name="Checked with the label")
        after("a remark on a song", lambda: self.save({"key": "remark:INAA19000001", "choice": "set", "data": {"remark": mine.id, "value": mine.name}, "log": log}))
        after("the remark renamed", lambda: boss.patch(f"/api/remarks/{mine.id}/", {"name": "Asked the label"}, content_type="application/json"))
        if Remark.objects.filter(active=True).count() > 1:
            after("the remarks in another order", lambda: boss.patch(f"/api/remarks/{mine.id}/", {"move": -1}, content_type="application/json"))
        after("the remark removed", lambda: boss.delete(f"/api/remarks/{mine.id}/"))
        after("a kind of version added", lambda: VersionKind.objects.create(name="Sped up", position=1))
        after("a language added", lambda: SongListValue.objects.create(field="Language", name="Tulu", position=1))
        after("the client renamed", lambda: self.client.patch(f"/api/clients/{self.cid}/", {"name": "Ravi K Verma"}, content_type="application/json"))
        after("a due date", lambda: self.client.patch(f"/api/clients/{self.cid}/", {"due_date": "2027-01-01"}, content_type="application/json"), shows=False)
        after("assigned to somebody else too", lambda: post(boss, f"/api/clients/{self.cid}/assignees/", {"users": [self.user.id, self.ravi.id]}), shows=False)
        work = Work.objects.create(client_id=self.cid, mrm_id="W-9001", title="Pyaar Ka Geet", last_run=self.run_row, identifiers={"ISWC": ["T-1"]})
        after("a work", lambda: None, shows=False)
        reg = Registration.objects.create(work=work, society="IPRS", status="not_registered")
        after("a registration", lambda: None, shows=False)
        task = Task.objects.create(client_id=self.cid, work=work, society="IPRS", type="register", due_date=date(2026, 1, 1))
        after("a task", lambda: None, shows=False)
        after("the task done", lambda: self.client.patch(f"/api/tasks/{task.id}/", {"state": "done"}, content_type="application/json"), shows=False)
        after("registered", lambda: (setattr(reg, "status", "registered"), reg.save()), shows=False)
        after("a user's name", lambda: (setattr(self.ravi, "first_name", "Ravi K"), self.ravi.save()), shows=False)
        after("a society added", lambda: post(self.client, f"/api/clients/{self.cid}/societies/", {"societies": ["PRS"]}), shows=False)
        after("a link in the report", lambda: LinkDecision.objects.create(run=self.run_row, internal_no="21", master_row=2, master_title="Pyaar Ka Geet"))
        after("not our work", lambda: post(self.client, f"/api/runs/{self.run_row.id}/song-flags/", {"keys": ["M5"], "on": True}))
        after("a value taken from IPRS", lambda: post(self.client, f"/api/runs/{self.run_row.id}/master-edits/", {
            "edits": [{"master_row": 5, "field": "Title", "internal_no": "21", "choice": "iprs"}]}))
        after("the report's date", lambda: self.client.patch(f"/api/runs/{self.run_row.id}/", {"report_date": "2026-02-01"}, content_type="application/json"))
        after("a second report", lambda: Run.objects.create(name="R2", client_id=self.cid, society="IPRS", report_date=date(2026, 3, 1)))
        after("step 2 completed", lambda: self.send("stage1/", {"done": True}))
        after("step 2 open again", lambda: self.send("stage1/", {"done": False}))
        muso_file(f"{self.tmp}/muso.xlsx", MUSO[:-1])
        after("another Muso sheet", lambda: self.upload("clean/", "muso.xlsx"))
        lnv_file(f"{self.tmp}/lnv.xlsx", LNV[:-1])
        after("another LNV", lambda: self.upload("master/", "lnv.xlsx"))
        after("the Muso sheet removed", lambda: self.client.delete(f"/api/clients/{self.cid}/clean/"))

    def test_made_once_for_everybody(self):
        with mock.patch.object(views, "_steps", wraps=views._steps) as made:
            first = self.client.get(self.steps + "1")
            self.assertEqual(self.other.get(self.steps + "1").content, first.content)
            self.client.get(self.steps + "1")
            self.assertEqual(made.call_count, 1)
            self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}, "log": {"songs": [GEET], "text": "x"}})
            self.client.get(self.steps + "1")
            self.assertEqual(made.call_count, 2)

    def test_two_at_once_make_it_once(self):
        order = []
        begun = threading.Event()

        def build():
            order.append("made")
            begun.set()
            threading.Event().wait(.2)
            return views.JsonResponse({"n": len(order)})
        one = threading.Thread(target=lambda: ready.made("test-slot", "m1", build))
        one.start()
        begun.wait(5)
        packed, _ = ready.made("test-slot", "m1", build)
        one.join()
        self.assertEqual((order, ready.gzip.decompress(packed)), (["made"], b'{"n": 1}'))

    def test_a_browser_that_has_it_gets_only_not_changed(self):
        self.client.get(f"/api/runs/{self.run_row.id}/")   # (processed for the first time: that changes the report itself)
        for url in (self.steps + "1", f"/api/runs/{self.run_row.id}/", f"/api/clients/{self.cid}/tasks/"):
            res = self.client.get(url, headers={"accept-encoding": "gzip"})
            self.assertEqual((res.status_code, res["Cache-Control"]), (200, "private, no-cache"), url)
            again = self.client.get(url, headers={"accept-encoding": "gzip", "if-none-match": res["ETag"]})
            self.assertEqual((again.status_code, again.content), (304, b""), url)
            # packed or not: the same answer
            self.assertEqual(json.loads(ready.gzip.decompress(res.content)) if res.get("Content-Encoding") == "gzip" else res.json(), self.client.get(url).json())
        # not assigned any more: their browser's own copy does not count
        tag = self.other.get(self.steps + "1")["ETag"]
        ClientAssignment.objects.filter(user=self.ravi).delete()
        self.assertEqual(self.other.get(self.steps + "1", headers={"if-none-match": tag}).status_code, 404)
        self.assertEqual(Browser().get(self.steps + "1", headers={"if-none-match": tag}).status_code, 401)

    def test_an_error_is_not_kept(self):
        with mock.patch.object(views, "_dsp_sheet", side_effect=FileNotFoundError("gone")):
            self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}, "log": {"songs": [GEET], "text": "x"}})
            self.assertEqual(self.client.get(self.steps + "1").status_code, 502)
        self.assertEqual(self.client.get(self.steps + "1").status_code, 200)

    def test_trips_to_the_database(self):
        """The numbers the work on a song costs – a query more here is a trip more for everybody, all day."""
        def trips(most, call):
            with CaptureQueriesContext(connection) as q:
                call()
            self.assertLessEqual(len([x for x in q if "SAVEPOINT" not in x["sql"]]), most, [x["sql"][:120] for x in q])
        get = lambda url: lambda: self.assertEqual(self.client.get(url).status_code, 200)
        get(self.steps + "1")()
        trips(3, get(self.steps + "1"))                       # who, assigned, has anything changed
        get(f"/api/runs/{self.run_row.id}/")()   # (processed for the first time: that changes the report itself)
        get(f"/api/runs/{self.run_row.id}/")()
        trips(3, get(f"/api/runs/{self.run_row.id}/"))
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}, "log": {"songs": [GEET], "text": "x"}})
        page = get(f"/api/clients/{self.cid}/")
        page()
        with mock.patch.object(views, "REFRESH_IN_BACKGROUND", True), mock.patch.object(ready, "later"):   # as on the server
            trips(3, page)
        trips(12, get(self.steps + "1"))                      # worked out again after an answer (30 before)
        working = lambda *songs: lambda: post(self.client, f"/api/clients/{self.cid}/working/", {"page": "a", "hold": list(songs)})
        working(GEET)()
        trips(5, working(GEET))                               # "still here" (8 before, and two of them transactions)
        trips(4, lambda: post(self.other, f"/api/clients/{self.cid}/working/", {"page": "b", "hold": [GEET]}))   # waiting for it

    def test_earlier_answers_of_a_report(self):
        """The newest report up to this one wins; one without a date is the oldest."""
        old, new = (Run.objects.create(name=n, client_id=self.cid, society="IPRS", report_date=d) for n, d in (("none", None), ("later", date(2026, 6, 1))))
        for run, row in ((old, 2), (self.run_row, 3), (new, 4)):
            LinkDecision.objects.create(run=run, internal_no="1", master_row=row)
        LinkDecision.objects.create(run=old, internal_no="2", master_row=9)
        found = lambda run: {k: v["master_row"] for k, v in views._decisions(Run.objects.get(pk=run.pk)).items()}
        self.assertEqual((found(old), found(self.run_row), found(new)), ({"1": 2, "2": 9}, {"1": 3, "2": 9}, {"1": 4, "2": 9}))
        alone = Run.objects.create(name="no client")
        LinkDecision.objects.create(run=alone, internal_no="7", master_row=1)
        self.assertEqual(found(alone), {"7": 1})

    def test_assigned_is_made_ready(self):
        boss = person("Boss", staff=True)[1]
        jobs = []
        with mock.patch.object(views, "REFRESH_IN_BACKGROUND", True), mock.patch.object(ready, "later", lambda name, work: jobs.append((name, work))):
            meera, hers = person("Meera")
            post(boss, f"/api/clients/{self.cid}/assignees/", {"users": [meera.id]})
            self.assertEqual([n for n, _ in jobs], [f"prepare client {self.cid}"])
            jobs.pop()[1]()
            with mock.patch.object(views, "_steps", side_effect=AssertionError("worked out again")):
                self.assertEqual(hers.get(self.steps + "1").status_code, 200)
            with mock.patch.object(views, "_client_page", side_effect=AssertionError("worked out again")):
                self.assertEqual(hers.get(f"/api/clients/{self.cid}/").status_code, 200)
            jobs.clear()
            # the list of clients: hers are made ready, an admin's look at everybody's only refreshes
            cache.clear()
            hers.get("/api/clients/")
            self.assertEqual([n for n, _ in jobs], [f"refresh client {self.cid}", f"prepare client {self.cid}"])
            for _, work in jobs:
                work()
            jobs.clear()
            cache.delete(f"refresh-client-{self.cid}")
            boss.get("/api/clients/")
            self.assertEqual([n for n, _ in jobs], [f"refresh client {self.cid}"])
            # nothing changed since the last time: not processed again
            with mock.patch.object(views, "_refresh", side_effect=AssertionError("processed again")):
                jobs.pop()[1]()
        # a client without its files has nothing to make ready
        views.prepare(Client.objects.create(name="Empty").id)
        views.prepare(0)


class OneAfterAnotherTests(SimpleTestCase):
    def test_later(self):
        done, go, end = [], threading.Event(), threading.Event()
        with mock.patch.object(ready, "connection"):
            ready.later("a", lambda: (go.wait(5), done.append("a")))
            ready.later("b", lambda: 1 / 0)
            for _ in range(3):
                ready.later("c", lambda: done.append("c"))   # asked for three times while it waits: done once
            ready.later("d", lambda: (done.append(threading.active_count()), end.set()))
            before = threading.active_count()
            with self.assertLogs("catalogue.ready", "ERROR"):
                go.set()
                self.assertTrue(end.wait(5))
        self.assertEqual(done, ["a", "c", before])   # one thread for all of them, and an error does not end it


class NoDatabaseTests(TransactionTestCase):
    def setUp(self):
        _, self.browser = person("Asha")
        self.browser.raise_request_exception = False
        self.addCleanup(setattr, ours, "quiet_until", 0.0)

    def test_said_at_once(self):
        real = postgres.DatabaseWrapper.get_new_connection
        with mock.patch.object(postgres.DatabaseWrapper, "get_new_connection", side_effect=postgres.Database.OperationalError("connection timeout expired")) as tried:
            connection.close()
            for url in ("/api/clients/", "/api/auth/me/", "/api/clients/1/steps/?step=1"):
                res = self.browser.get(url)
                self.assertEqual((res.status_code, res.json()), (503, {"error": dbdown.MESSAGE, "database": "down"}), url)
            self.assertEqual(tried.call_count, 1)   # not asked again by the next ones
            self.assertIn(self.browser.get("/").status_code, (200, 503))   # the page itself needs no database
            ours.quiet_until = 0.0
            self.browser.get("/api/clients/")
            self.assertEqual(tried.call_count, 2)
            tried.side_effect = None
        ours.quiet_until = 0.0
        self.assertIs(postgres.DatabaseWrapper.get_new_connection, real)
        self.assertEqual(self.browser.get("/api/clients/").status_code, 200)   # back by itself, still signed in

    def test_a_connection_still_open_to_a_stuck_server(self):
        connection.ensure_connection()
        self.assertTrue(connection.is_usable())
        self.assertEqual(connection.cursor().execute("SELECT 2").fetchone(), (2,))   # the question leaves nothing behind
        # closed by the server: seen, and not taken for a server that is away
        connection.ensure_connection()
        with connection.cursor() as c:
            c.execute("SELECT pg_backend_pid()")
            pid = c.fetchone()[0]
        with postgres.Database.connect(**{k: v for k, v in connection.get_connection_params().items() if k in ("dbname", "user", "password", "host", "port")}) as other:
            other.execute("SELECT pg_terminate_backend(%s, 5000)", [pid])
        self.assertFalse(connection.is_usable())
        connection.close()
        self.assertLess(ours.quiet_until, time.monotonic())
        connection.ensure_connection()
        self.assertTrue(connection.is_usable())

    def test_the_time_limit_of_the_question(self):
        """A server that takes the question and never answers."""
        a, b = socket.socketpair()
        self.addCleanup(a.close)
        self.addCleanup(b.close)
        stuck = mock.Mock(socket=a.fileno(), is_busy=lambda: True)
        begun = time.monotonic()
        self.assertFalse(ours.answers(stuck, .3))
        self.assertTrue(.25 < time.monotonic() - begun < 2)

    def test_another_database_error_is_not_this(self):
        with mock.patch.object(views, "metrics", side_effect=OperationalError("deadlock detected")):
            self.assertEqual(self.browser.get("/api/clients/").status_code, 500)
