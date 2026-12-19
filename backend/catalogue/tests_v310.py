"""v3.1.0 – Add a song (typed) in LNV vs IPRS, names copied with their CAE, Joshua IDs from the LNV, today's work."""
import io
import shutil

import openpyxl
from django.test import SimpleTestCase

from .engine import iprs_final, iprs_review as ir
from .models import IprsAnswer
from .tests_v300 import ApiTests as Base, Files
from .views import lnv_people

SONG = {"title": "Song A (Unplugged)", "album": "Film A", "isrc": "INAAA2400077", "links": ["https://open.spotify.com/track/abc"],
        "people": {"composers": [{"name": "Client Person", "ipi": "513185379", "joshua": "JS-1", "perf": 25, "mech": 25}],
                   "authors": [{"name": "Lyric Guy", "ipi": "", "perf": 25, "mech": 20}], "singers": [], "publishers": []},
        "more": {}, "place": "version", "kind": "Unplugged", "to": "r2", "to_title": "Song A"}


class EngineTests(Files, SimpleTestCase):
    def setUp(self):
        self.make()

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def built(self, answers):
        m, i, _ = ir.with_edits(self.master, self.iprs, answers)
        return m, i, ir.build(m, i, self.prep, answers, "Client Person", "513185379")

    def sheet(self, m, i, out):
        wb = openpyxl.load_workbook(io.BytesIO(iprs_final.write_final(f"{self.tmp}/lnv2.xlsx", m, i, out)))
        ws = wb.worksheets[0]
        head = [c.value for c in ws[1]]
        return wb, ws, (lambda name: head.index(name) + 1)

    def test_typed_version_gets_its_row_under_the_song(self):
        m, i, out = self.built({"add:x1": {**SONG, "by": "Asha", "at": "2026-12-19T10:00:00+05:30"}})
        fam = next(f for f in out["families"] if f["key"] == "r2")
        self.assertEqual([t["key"] for t in fam["typed"]], ["add:x1"])
        self.assertEqual(out["counts"]["added"], 1)
        p = ir.preview(m, i, out, "r2")
        new = p["rows"][-1]
        self.assertEqual((new["label"], new["kind"], new["cells"]["Title"]["v"]), ("New row", "Unplugged", ["Song A (Unplugged)"]))
        self.assertEqual(new["cells"]["Composer"]["v"], ["Client Person"])
        wb, ws, col = self.sheet(m, i, out)
        # under the song's last row (row 4), before Song B
        self.assertEqual([ws.cell(r, col("Work*")).value for r in range(2, 7)], ["Song A", "Song A - Lofi", "Song A - Remix", "Song A (Unplugged)", "Song B"])
        self.assertEqual(ws.cell(5, col("Track version")).value, "Unplugged")
        self.assertEqual(ws.cell(5, col("Orginal Title")).value, "Song A")
        self.assertEqual(ws.cell(5, col("ISRC")).value, "INAAA2400077")
        self.assertEqual(ws.cell(5, col("Composer Name 1") + 1).value, 513185379)          # its CAE
        self.assertEqual(ws.cell(5, col("Composer Name 1") + 2).value, "JS-1")            # its Joshua ID
        self.assertEqual(ws.cell(5, col("Author Name 1") + 5).value, 20)                  # the Mechanical share typed
        self.assertTrue(any(r[2] == "Added version" and "Typed by Asha" in (r[3] or "") for r in wb["MRM changes IPRS"].iter_rows(values_only=True)))

    def test_typed_original_merges_into_the_song_row(self):
        m, i, out = self.built({"add:x2": {**SONG, "title": "Song A Other Name", "place": "original", "kind": "", "by": "Asha"}})
        p = ir.preview(m, i, out, "r2")
        self.assertEqual(len(p["rows"]), 3)   # no row of its own
        self.assertEqual(p["rows"][0]["cells"]["Alternate title"]["filled"], ["Song A Other Name"])
        self.assertEqual(p["rows"][0]["cells"]["ISRC"]["v"], ["INAAA2400001", "INAAA2400077"])
        _, ws, col = self.sheet(m, i, out)
        self.assertEqual(ws.cell(2, col("Alternate Work")).value, "Song A Other Name")
        self.assertEqual(ws.cell(2, col("ISRC")).value, "INAAA2400001 | INAAA2400077")

    def test_names_copied_bring_their_cae(self):
        answers = {"e:r4:composers": {"v": ["Client Person"], "ipi": ["513185379"]}}
        m, i, out = self.built(answers)
        row4 = next(r for f in out["families"] for r in f["rows"] if r["row"] == 4)
        self.assertEqual([(p["name"], p["ipi"]) for p in row4["composers"]], [("Client Person", "00513185379")])
        _, ws, col = self.sheet(m, i, out)
        self.assertEqual(ws.cell(4, col("Composer Name 1")).value, "Client Person")
        self.assertEqual(ws.cell(4, col("Composer Name 1") + 1).value, 513185379)
        # without "ipi" (a pencil correction) the slot keeps its CAE, as before
        m, i, out = self.built({"e:r2:composers": {"v": ["Client Persson"]}})
        row2 = next(r for f in out["families"] for r in f["rows"] if r["row"] == 2)
        self.assertEqual(row2["composers"][0]["ipi"], "00513185379")

    def test_lnv_people_with_their_joshua_id(self):
        m = {"songs": [{"composers": [{"name": "A  Person", "ipi": "001", "joshua": "IPRS"}]}, {"authors": [{"name": "a person", "ipi": "", "joshua": "J-9001"}],
                                                                                         "singers": [{"name": "Nobody", "ipi": "", "joshua": "NS"}]}]}
        self.assertEqual(lnv_people(m), [{"name": "A  Person", "ipi": "001", "joshua": "J-9001", "role": ""}])
        # the LNV's Joshua ID column read (the test LNV has one) – none read from a sheet without that column
        self.assertTrue(all("joshua" in p for s in self.master["songs"] for p in s["composers"]))


class ApiTests(Base):
    def test_not_ready_without_iprs(self):   # (the base's own – not run twice)
        pass

    def test_bad_answers_refused_and_cleared_with_a_new_stage2(self):
        pass

    def test_review_answers_and_final(self):
        form = self.client.get(f"{self.url}?form=1").json()
        self.assertEqual(form["slots"]["composers"], 1)
        d = self.client.get(self.url).json()
        stamp = {"page": "p", "rev": d["rev"]}
        # checked like Muso vs LNV's form, and an ISRC the stage 2 LNV has is refused
        bad = self.post(self.url, {"items": [{"key": "add:a", "data": {**SONG, "title": ""}, "song": "r2"}], "stamp": stamp}, 422)
        self.assertIn("title", bad["fields"])
        taken = self.post(self.url, {"items": [{"key": "add:a", "data": {**SONG, "isrc": "INAAA2400002"}, "song": "r2"}], "stamp": stamp}, 422)
        self.assertIn("LNV row 3", taken["fields"]["isrc"])
        d = self.post(self.url, {"items": [{"key": "add:a", "data": SONG, "song": "r2", "title": "Song A", "log": {"text": "typed"}}], "stamp": stamp}, 200)
        fam = next(f for f in d["families"] if f["key"] == "r2")
        t = fam["typed"][0]["data"]
        self.assertEqual((t["by"], t["title"], t["people"]["authors"][0]["mech"]), ("Asha", "Song A (Unplugged)", 20))
        at = t["at"]
        # corrected: who and when it was added are kept
        d = self.post(self.url, {"items": [{"key": "add:a", "data": {**SONG, "album": "Film A2"}, "song": "r2"}], "stamp": {"page": "p", "rev": d["rev"]}}, 200)
        t = next(f for f in d["families"] if f["key"] == "r2")["typed"][0]["data"]
        self.assertEqual((t["album"], t["at"]), ("Film A2", at))
        # the same ISRC typed again for another song is refused
        again = self.post(self.url, {"items": [{"key": "add:b", "data": SONG, "song": "r2"}], "stamp": {"page": "p", "rev": d["rev"]}}, 422)
        self.assertIn("typed this ISRC already", again["fields"]["isrc"])
        # removed (Undo brings it back)
        self.post(self.url, {"items": [{"key": "add:a", "data": None, "song": "r2"}], "stamp": {"page": "p", "rev": d["rev"]}}, 200)
        self.assertFalse(IprsAnswer.objects.filter(client_id=self.cid, key="add:a").exists())

    def test_people_and_today(self):
        people = self.client.get(f"/api/clients/{self.cid}/people/?stage=2").json()["people"]
        self.assertIn("Client Person", [p["name"] for p in people])

    def test_progress_today(self):
        url = f"/api/clients/{self.cid}/progress/"
        res = self.client.post(url, {"today": {"date": "2026-12-19", "songs": 2, "versions": 5, "added": 1, "stage": 2}}, content_type="application/json")
        # no Muso export in this client: nothing to keep it with
        self.assertEqual(res.status_code, 409)


from .tests_v2514 import LINK_LNV, LINK_MUSO, TYPED  # noqa: E402
from .tests_v17 import Base as StepBase  # noqa: E402


class MusoStageTests(StepBase):
    lnv, muso = LINK_LNV, LINK_MUSO

    def test_typed_song_says_when_it_was_added_and_keeps_it(self):
        to = self.case("Pyaar Ka Geet")["answer"]["song"]
        key = self.send("songs/", {"data": {**TYPED, "to": to, "to_title": "Pyaar Ka Geet", "place": "version"}})["key"]
        at = self.step()["typed"][0]["data"]["at"]
        self.assertRegex(at, r"^\d{4}-\d{2}-\d{2}T")
        self.send("songs/", {"key": key, "data": {**TYPED, "album": "Other", "to": to, "to_title": "Pyaar Ka Geet", "place": "version"}})
        self.assertEqual(self.step()["typed"][0]["data"]["at"], at)

    def test_today_per_stage_on_the_client_list(self):
        day = {"date": "2026-12-19", "songs": 2, "versions": 5, "added": 1}
        got = self.send("progress/", {"completed": {"songs": 5, "versions": 20}, "today": {**day, "stage": 1}})
        self.assertEqual(got["today"], {"1": day})
        # LNV vs IPRS tells its own, without "completed" – the completed songs stay
        got = self.send("progress/", {"today": {**day, "added": 3, "stage": 2}})
        self.assertEqual(got, {"completed": {"songs": 5, "versions": 20}, "today": {"1": day, "2": {**day, "added": 3}}})
        row = next(c for c in self.client.get("/api/clients/").json()["clients"] if c["id"] == self.cid)
        self.assertEqual(row["journey"]["today"]["2"]["added"], 3)
        for bad in ({"today": {**day, "songs": -1}}, {"today": {**day, "date": "19-12-2026"}}, {}):
            self.send("progress/", bad, status=400)

    def test_lnv_people_endpoint(self):
        people = self.client.get(f"/api/clients/{self.cid}/people/").json()["people"]
        self.assertTrue(all({"name", "ipi", "joshua", "role"} <= set(p) for p in people))
