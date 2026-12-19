"""v2.6.0 – clients assigned to people (3 at most, only they and the admins see them); one song, one person at a time;
no save written over another one's."""
import importlib
from concurrent.futures import ThreadPoolExecutor

from django.apps import apps
from django.contrib.auth import get_user_model
from django.db import connection
from django.test import Client as Browser
from django.test import TestCase, TransactionTestCase

from . import team
from .models import Client, ClientAssignment, CleanDecision, LinkDecision, ReviewState, Run, SongLock, SongTouch, Task, Work
from .tests_v17 import Base

GEET = {"key": "f:pyaarkageet", "title": "Pyaar Ka Geet"}
DIL = {"key": "f:dilkibaat", "title": "Dil Ki Baat"}


def person(name, staff=False):
    u = get_user_model().objects.create_user(f"{name.lower()}@example.com", f"{name.lower()}@example.com", "x", first_name=name, is_staff=staff)
    b = Browser()
    b.force_login(u)
    return u, b


def post(browser, url, body, status=200):
    res = browser.post(url, body, content_type="application/json")
    assert res.status_code == status, (res.status_code, res.content[:300])
    return res.json()


class AssignTests(TestCase):
    def setUp(self):
        self.admin, self.boss = person("Boss", staff=True)
        self.people = [person(n) for n in ("Asha", "Ravi", "Meera", "Kabir")]
        self.client_row = Client.objects.create(name="Raju Singh", ipi="00123456789")
        self.url = f"/api/clients/{self.client_row.id}/"

    def assign(self, *who, browser=None, status=200):
        return post(browser or self.boss, self.url + "assignees/", {"users": [self.people[i][0].id for i in who]}, status)

    def seen(self, i):
        return [c["name"] for c in self.people[i][1].get("/api/clients/").json()["clients"]]

    def test_only_the_assigned_and_the_admins_see_a_client(self):
        self.assertEqual([c["name"] for c in self.boss.get("/api/clients/").json()["clients"]], ["Raju Singh"])
        self.assertEqual(self.seen(0), [])
        self.assertEqual([p["name"] for p in self.assign(0, 1)["assignees"]], ["Asha", "Ravi"])
        self.assertEqual((self.seen(0), self.seen(1), self.seen(2)), (["Raju Singh"], ["Raju Singh"], []))
        self.assertEqual([p["name"] for p in self.people[0][1].get(self.url).json()["client"]["assignees"]], ["Asha", "Ravi"])
        # taken off it again: gone at once
        self.assign(1)
        self.assertEqual(self.seen(0), [])
        self.assertEqual(self.people[0][1].get(self.url).status_code, 404)

    def test_every_address_of_the_client_is_shut(self):
        """Each route that names a client, report, task or work – the ones added later too."""
        from mrm.urls import urlpatterns
        run = Run.objects.create(name="R", client=self.client_row)
        work = Work.objects.create(client=self.client_row, mrm_id="MRM-1", title="Song")
        task = Task.objects.create(client=self.client_row, work=work, society="IPRS", type=Task.ADD_CREDIT)
        ids = {"client_id": self.client_row.id, "run_id": run.id, "work_id": work.id, "task_id": task.id}
        self.assign(0)
        out, checked = self.people[1][1], 0
        for p in urlpatterns:
            route = str(p.pattern)
            if not any(f"<int:{k}>" in route for k in ids):
                continue
            for k, v in ids.items():
                route = route.replace(f"<int:{k}>", str(v))
            route = "/" + route.replace("<str:society>", "IPRS").replace("<str:kind>", "iprs").replace("<str:name>", "all")
            for method in ("get", "post", "patch", "delete"):
                res = getattr(out, method)(route, {}, content_type="application/json")
                self.assertEqual(res.status_code, 404, (method, route))
                self.assertIn("not assigned to you", res.json()["error"])
            checked += 1
        self.assertEqual(checked, 35)   # a new one is checked by itself: count it here (v3.0.0: iprs-review, v3.1.0: people)
        self.assertEqual(self.people[0][1].get(f"/api/runs/{run.id}/").status_code, 200)
        self.assertEqual(self.people[0][1].get(f"/api/works/{work.id}/").status_code, 200)
        # nor by the list of reports, or a report started for it
        self.assertEqual(out.get("/api/runs/").json()["runs"], [])
        self.assertEqual(len(self.people[0][1].get("/api/runs/").json()["runs"]), 1)
        post(out, "/api/runs/", {"client_id": self.client_row.id}, 400)
        post(out, "/api/runs/", {}, 400)

    def test_three_at_most_and_only_by_an_admin(self):
        self.assertIn("3 people at most", self.assign(0, 1, 2, 3, status=400)["error"])
        self.assign(0, 1, 2)
        self.assign(3, browser=self.people[0][1], status=403)
        self.assertEqual(ClientAssignment.objects.count(), 3)
        for bad in (None, "1", ["1"], [True], [999999]):
            post(self.boss, self.url + "assignees/", {"users": bad}, 400)
        # somebody disabled is not put on a client – but stays on one they are on
        kabir, asha = self.people[3][0], self.people[0][0]
        get_user_model().objects.filter(id__in=[kabir.id, asha.id]).update(is_active=False)
        self.assertIn("disabled", self.assign(3, status=400)["error"])
        self.assertEqual([p["is_active"] for p in self.assign(0, 1)["assignees"]], [False, True])
        # the owner text follows (follow-up tasks take it)
        self.client_row.refresh_from_db()
        self.assertEqual(self.client_row.owner, "Asha, Ravi")

    def test_who_adds_a_client_has_it(self):
        asha, browser = self.people[0]
        made = post(browser, "/api/clients/", {"name": "Mithoon", "assignees": [self.people[1][0].id]}, 201)
        self.assertEqual([p["name"] for p in made["assignees"]], ["Asha"])   # a member cannot assign others
        self.assertEqual(self.seen(0), ["Mithoon"])
        made = post(self.boss, "/api/clients/", {"name": "Javed", "assignees": [self.people[1][0].id, self.people[2][0].id]}, 201)
        self.assertEqual([p["name"] for p in made["assignees"]], ["Ravi", "Meera"])
        post(self.boss, "/api/clients/", {"name": "Too many", "assignees": [p[0].id for p in self.people]}, 400)
        self.assertFalse(Client.objects.filter(name="Too many").exists())
        self.assertIn("ask an admin", post(browser, "/api/clients/", {"name": "X", "ipi": "00123456789"}, 409)["error"])

    def test_the_owner_typed_before_is_assigned(self):
        get_user_model().objects.create_user("other-ravi@example.com", "other-ravi@example.com", "x", first_name="Ravi")
        names = {"asha": ["Asha"], "Asha, Meera & kabir@example.com": ["Asha", "Meera", "Kabir"], "Ravi": [], "Somebody": [], "": []}
        rows = {owner: Client.objects.create(name=f"C {i}", owner=owner) for i, owner in enumerate(names)}
        importlib.import_module("catalogue.migrations.0019_team").owners_to_users(apps, None)
        for owner, want in names.items():
            self.assertEqual([p["name"] for p in team.assignees([rows[owner].id])[rows[owner].id]], want, owner)


class OneSongOnePersonTests(Base):
    def setUp(self):
        super().setUp()
        self.ravi, self.other = person("Ravi")
        ClientAssignment.objects.create(client_id=self.cid, user=self.ravi)

    def working(self, browser, page, *songs, rev=None, **more):
        return post(browser, f"/api/clients/{self.cid}/working/", {"page": page, "hold": list(songs), "rev": rev, **more})

    def rev(self):
        return self.client.get(f"/api/clients/{self.cid}/steps/?step=1").json()["rev"]

    def answer(self, browser, page, row, song, rev=None, choice="exact", status=200):
        """One match put in a section, as the screen sends it."""
        songs = song if isinstance(song, list) else [song]
        return post(browser, f"/api/clients/{self.cid}/clean/decisions/", {"quiet": True, "stamp": {"page": page, "rev": rev}, "items": [
            {"key": f"class:{row}", "choice": choice, "data": {"at": 1}, "log": {"group": f"class:{row}", "songs": songs, "text": "checked"}}]}, status)

    def age(self, seconds):
        with connection.cursor() as c:
            c.execute("UPDATE catalogue_songlock SET seen_at = seen_at - %s * interval '1 second'", [seconds])

    def test_the_song_is_the_first_ones_until_they_go_on(self):
        self.assertTrue(self.working(self.client, "a", GEET)["now"][0]["me"])
        now = self.working(self.other, "b", GEET)["now"]
        self.assertEqual([(x["song"], x["name"], x["me"]) for x in now], [(GEET["key"], "Asha", False)])
        # another song is free meanwhile; both see both
        self.assertEqual([(x["name"], x["title"]) for x in self.working(self.other, "b", DIL)["now"]], [("Asha", "Pyaar Ka Geet"), ("Ravi", "Dil Ki Baat")])
        # Asha goes on: the song is free, and Ravi's next call has it
        self.working(self.client, "a")
        self.assertEqual([(x["name"], x["title"]) for x in self.working(self.other, "b", GEET)["now"]], [("Ravi", "Pyaar Ka Geet")])

    def test_a_page_closed_or_asleep_lets_go(self):
        self.working(self.client, "a", GEET)
        self.age(team.LIVE_SECONDS - 10)
        self.assertEqual(self.working(self.other, "b", GEET)["now"][0]["name"], "Asha")
        self.working(self.client, "a", GEET)   # said again: hers for another while
        self.age(team.LIVE_SECONDS - 10)
        self.assertEqual(self.working(self.other, "b", GEET)["now"][0]["name"], "Asha")
        self.age(20)
        self.assertEqual(self.working(self.other, "b", GEET)["now"][0]["name"], "Ravi")
        self.assertEqual(SongLock.objects.count(), 1)

    def test_two_windows_of_one_person(self):
        self.working(self.client, "a", GEET)
        self.assertTrue(all(x["me"] for x in self.working(self.client, "a2", DIL)["now"]))
        self.assertEqual(SongLock.objects.count(), 2)   # leaving in one window keeps the other's
        self.working(self.client, "a2")
        self.assertEqual([x.song for x in SongLock.objects.all()], [GEET["key"]])

    def test_an_answer_on_somebody_elses_song_is_not_written(self):
        self.working(self.client, "a", GEET)
        out = self.answer(self.other, "b", 2, GEET)
        self.assertEqual((out["saved"], out["blocked"]), (0, [{"song": GEET["key"], "title": "Pyaar Ka Geet", "by": "Asha", "why": "working"}]))
        self.assertFalse(CleanDecision.objects.filter(key="class:2").exists())
        self.assertEqual(self.answer(self.client, "a", 2, GEET)["saved"], 1)
        # answers on other songs in the same save are written; one that also concerns the busy song goes with it
        out = post(self.other, f"/api/clients/{self.cid}/clean/decisions/", {"quiet": True, "stamp": {"page": "b", "rev": None}, "items": [
            {"key": "class:3", "choice": "exact", "data": {"at": 1}, "log": {"songs": [DIL], "text": "x"}},
            {"key": "class:4", "choice": "exact", "data": {"at": 1}, "log": {"songs": [{"key": "f:neend", "title": "Neend"}, GEET], "text": "x"}},
            {"key": "class:5", "choice": "exact", "data": {"at": 1}, "log": {"songs": [{"key": "f:neend", "title": "Neend"}], "text": "x"}}]})
        self.assertEqual((out["saved"], [b["title"] for b in out["blocked"]]), (1, ["Pyaar Ka Geet"]))
        self.assertEqual(set(CleanDecision.objects.filter(key__startswith="class:").values_list("key", flat=True)), {"class:2", "class:3"})

    def test_an_old_page_does_not_write_over_a_newer_answer(self):
        old = self.rev()
        self.working(self.client, "a", GEET)
        self.answer(self.client, "a", 2, GEET, old)
        self.answer(self.client, "a", 2, GEET, old, choice="deleted")   # her own page: never in her way
        self.working(self.client, "a")
        # Ravi's page has the song as it was: told so, and his answer on it is not written
        self.assertEqual([(c["song"], c["by"]) for c in self.working(self.other, "b", GEET, rev=old)["changed"]], [(GEET["key"], "Asha")])
        out = self.answer(self.other, "b", 2, GEET, old)
        self.assertEqual((out["saved"], out["blocked"][0]["why"], out["blocked"][0]["by"]), (0, "changed", "Asha"))
        self.assertEqual(CleanDecision.objects.get(key="class:2").choice, "deleted")
        # the other songs are as he has them; loaded again, this one is too
        self.assertEqual(self.answer(self.other, "b", 3, DIL, old)["saved"], 1)
        new = self.rev()
        self.assertEqual(self.working(self.other, "b", GEET, rev=new)["changed"], [])
        self.assertEqual(self.answer(self.other, "b", 2, GEET, new)["saved"], 1)
        self.assertEqual(CleanDecision.objects.get(key="class:2").choice, "exact")

    def test_names_are_questions_of_their_own(self):
        rev = self.rev()
        name = lambda browser, page, choice: post(browser, f"/api/clients/{self.cid}/clean/decisions/", {"quiet": True, "stamp": {"page": page, "rev": rev}, "items": [
            {"key": "name:a|b", "choice": choice, "data": {"a": "A", "b": "B"}, "log": {"songs": [{"key": "other", "title": "Names"}], "text": "x"}}]})
        self.assertEqual(name(self.client, "a", "same")["saved"], 1)
        self.assertEqual(name(self.other, "b", "different")["blocked"][0]["by"], "Asha")
        self.assertEqual(self.answer(self.other, "b", 3, DIL, rev)["saved"], 1)

    def test_typed_songs_and_undo_too(self):
        self.answer(self.client, "a", 2, GEET)
        change = self.client.get(f"/api/clients/{self.cid}/changes/").json()["changes"][0]["id"]
        self.working(self.client, "a", GEET)
        url = f"/api/clients/{self.cid}/"
        self.assertIn("Asha is working on “Pyaar Ka Geet”", post(self.other, url + "changes/", {"undo": [change]}, 409)["error"])
        from .tests_v2514 import TYPED
        to = self.case("Pyaar Ka Geet")["answer"]["song"]
        song = {"data": {**TYPED, "to": to, "to_title": "Pyaar Ka Geet"}, "log": {"songs": [GEET], "text": "typed"}}
        self.assertIn("Asha is working on", post(self.other, url + "songs/", song, 409)["error"])
        self.assertFalse(CleanDecision.objects.filter(key__startswith="song:").exists())
        self.working(self.client, "a")
        old = self.rev()
        self.assertEqual(post(self.other, url + "changes/", {"undo": [change], "stamp": {"page": "b"}})["undone"], [change])
        self.assertEqual(self.answer(self.client, "a", 2, GEET, old)["blocked"][0]["by"], "Ravi")   # undone since
        post(self.other, url + "songs/", song)

    def test_files_are_not_replaced_under_somebody(self):
        old = self.rev()
        self.working(self.client, "a", GEET)
        url = f"/api/clients/{self.cid}/"
        for res in (self.other.post(url + "master/"), self.other.delete(url + "master/"), self.other.post(url + "clean/"), self.other.delete(url + "clean/"), self.other.delete(url)):
            self.assertEqual(res.status_code, 409)
            self.assertIn("Asha is working on “Pyaar Ka Geet” now", res.json()["error"])
        self.working(self.client, "a")
        with open(f"{self.tmp}/lnv.xlsx", "rb") as fh:
            self.assertEqual(self.other.post(url + "master/", {"file": fh}).status_code, 200)
        # the rows of her page are the old LNV's: nothing of it is written
        self.assertTrue(self.working(self.client, "a", GEET, rev=old)["files"])
        self.assertEqual(self.answer(self.client, "a", 2, GEET, old)["blocked"][0]["why"], "files")
        self.assertEqual(self.answer(self.client, "a", 2, GEET, self.rev())["saved"], 1)

    def test_taken_off_the_client_the_song_is_free(self):
        _, boss = person("Boss", staff=True)
        self.working(self.client, "a", GEET)
        post(boss, f"/api/clients/{self.cid}/assignees/", {"users": [self.ravi.id]})
        self.assertEqual(self.working(self.other, "b", GEET)["now"][0]["name"], "Ravi")
        self.assertEqual(self.client.post(f"/api/clients/{self.cid}/working/", {}, content_type="application/json").status_code, 404)

    def test_odd_requests(self):
        url = f"/api/clients/{self.cid}/working/"
        for body in ({}, {"hold": "x"}, {"hold": [1, None, {"key": None}]}, {"hold": [{"key": "k" * 900, "title": "t" * 900}], "page": 5, "rev": "7"}, {"rev": -1, "hold": {}}, []):
            self.assertEqual(self.client.post(url, body, content_type="application/json").status_code, 200, body)
        self.assertEqual(SongLock.objects.count(), 1)
        self.assertEqual(self.client.get(url).status_code, 405)


class StepThreeTests(TestCase):
    """LNV vs IPRS: the same, by IPRS work."""

    def setUp(self):
        self.asha, self.a = person("Asha")
        self.ravi, self.b = person("Ravi")
        self.row = Client.objects.create(name="Raju Singh")
        ClientAssignment.objects.bulk_create([ClientAssignment(client=self.row, user=u) for u in (self.asha, self.ravi)])
        self.run_row = Run.objects.create(name="R", client=self.row, society="IPRS")

    def decide(self, browser, page, rev, *works):
        return post(browser, f"/api/runs/{self.run_row.id}/decisions/", {"stamp": {"page": page, "rev": rev},
                    "items": [{"internal_no": w, "action": "new", "rejected_rows": [2]} for w in works]})

    def test_one_work_one_person(self):
        from unittest.mock import patch
        with patch("catalogue.views.compute", return_value={"master": {"songs": []}}):
            hold = {"page": "a", "hold": [{"key": f"r{self.run_row.id}:21", "title": "Geet"}], "stage": 2}
            post(self.a, f"/api/clients/{self.row.id}/working/", hold)
            out = self.decide(self.b, "b", 0, "21", "22")
            self.assertEqual([(x["title"], x["by"], x["why"]) for x in out["blocked"]], [("Geet", "Asha", "working")])
            self.assertEqual(list(LinkDecision.objects.values_list("internal_no", flat=True)), ["22"])
            # decided by Asha since Ravi's page loaded: his answer does not go over hers
            self.decide(self.a, "a", 0, "21")
            post(self.a, f"/api/clients/{self.row.id}/working/", {"page": "a", "hold": []})
            out = self.decide(self.b, "b", 0, "21")
            self.assertEqual((out["blocked"][0]["why"], out["blocked"][0]["by"]), ("changed", "Asha"))
            self.assertEqual(self.decide(self.b, "b", out["rev"], "21")["blocked"], [])
            # one at a time: refused with the reason
            post(self.a, f"/api/clients/{self.row.id}/working/", hold)
            res = post(self.b, f"/api/runs/{self.run_row.id}/decisions/", {"internal_no": "21", "action": "clear"}, 409)
            self.assertIn("Asha is working on", res["error"])
            flags = post(self.b, f"/api/runs/{self.run_row.id}/song-flags/", {"keys": ["I21", "M5"], "on": True})
            self.assertEqual(len(flags["blocked"]), 1)
            self.assertEqual(list(self.row.song_flags.values_list("key", flat=True)), ["M5"])
            edits = post(self.b, f"/api/runs/{self.run_row.id}/master-edits/", {"edits": [
                {"master_row": 5, "field": "Title", "internal_no": "21", "choice": "iprs"}]})
            self.assertEqual((len(edits["blocked"]), self.row.master_edits.count()), (1, 0))


class AtTheSameMomentTests(TransactionTestCase):
    """Real transactions side by side."""

    def at_once(self, *jobs):
        def run(job):
            try:
                return job()
            finally:
                connection.close()
        with ThreadPoolExecutor(len(jobs)) as pool:
            return list(pool.map(run, jobs))

    def setUp(self):
        self.row = Client.objects.create(name="Raju Singh")
        self.people = [person(n) for n in ("Asha", "Ravi", "Meera")]
        ClientAssignment.objects.bulk_create([ClientAssignment(client=self.row, user=u) for u, _ in self.people])

    def test_one_of_them_gets_the_song(self):
        url = f"/api/clients/{self.row.id}/working/"
        for n in range(8):
            song = {"key": f"f:{n}", "title": f"Song {n}"}
            outs = self.at_once(*[lambda b=b, i=i: post(b, url, {"page": f"p{i}", "hold": [song]}) for i, (_, b) in enumerate(self.people)])
            holder = SongLock.objects.get(song=song["key"]).user_id
            for (u, _), out in zip(self.people, outs):
                mine = [x for x in out["now"] if x["song"] == song["key"]]
                self.assertTrue(all(x["user"] == holder for x in mine))   # nobody is told it is theirs when it is not
                self.assertEqual(any(x["me"] for x in mine), u.id == holder)

    def test_saves_are_numbered_one_after_another(self):
        url = f"/api/clients/{self.row.id}/clean/decisions/"
        item = lambda n: {"key": f"class:{n}", "choice": "exact", "data": {"at": 1}, "log": {"songs": [{"key": "f:same", "title": "Same"}], "text": "x"}}
        # three people answer the same song from the same load, at once: the first is written, the others are told
        outs = self.at_once(*[lambda b=b, i=i: post(b, url, {"quiet": True, "stamp": {"page": f"p{i}", "rev": 0}, "items": [item(5)]}) for i, (_, b) in enumerate(self.people)])
        self.assertEqual(sorted(o["saved"] for o in outs), [0, 0, 1])
        self.assertEqual(CleanDecision.objects.count(), 1)
        self.assertEqual(ReviewState.objects.get().rev, 3)
        self.assertEqual(SongTouch.objects.count(), 1)

    def test_two_admins_do_not_go_over_three(self):
        _, b1 = person("Boss", staff=True)
        _, b2 = person("Chief", staff=True)
        more = [person(f"U{i}")[0].id for i in range(6)]
        url = f"/api/clients/{self.row.id}/assignees/"
        self.at_once(lambda: post(b1, url, {"users": more[:3]}), lambda: post(b2, url, {"users": more[3:]}))
        self.assertEqual(ClientAssignment.objects.filter(client=self.row).count(), 3)
