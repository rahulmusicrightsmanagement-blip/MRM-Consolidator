"""v3.6.0 – "Create new metadata": one ISRC of a cell that has several becomes a song of its own, in Muso vs LNV and in
LNV vs IPRS. It is copied from the row, goes where it is put (Original · Other version · Not our client · Delete · Check
details later) and leaves the cell it was in – the other ISRCs stay; undone or removed, it is back."""
import io
import shutil

import openpyxl
from django.test import SimpleTestCase

from .engine import iprs_final, iprs_review as ir
from .engine.normalize import isrc_list
from .engine.typed import TypedError, split_of
from .tests_v17 import Base
from .tests_v2514 import LINK_LNV, LINK_MUSO
from .tests_v300 import ApiTests as IprsBase, Files

A, B, C3 = "INAA19000001", "INAA19000021", "INAA19000022"


class SplitOfTests(SimpleTestCase):
    def test_what_is_refused(self):
        good = {"isrc": A, "kind": "lnv", "rows": [2], "had": [A, B], "title": "x"}
        self.assertEqual(split_of(good), good)
        for bad in (None, {}, {**good, "had": [A]}, {**good, "isrc": C3}, {**good, "rows": []}, {**good, "rows": ["2"]}, {**good, "rows": [True]},
                    {**good, "kind": "muso"}, {**good, "kind": "web"}, {**good, "had": A}):
            with self.assertRaises(TypedError, msg=str(bad)):
                split_of(bad)


class MusoLnvTests(Base):
    lnv = [{**LINK_LNV[0], "isrc": f"{A} | {B} | {C3}"}, *LINK_LNV[1:]]
    muso = LINK_MUSO

    def start(self, isrc=B, row=2):
        return self.client.get(f"/api/clients/{self.cid}/songs/?split={isrc}&row={row}&mine={row}").json()

    def make(self, place, isrc=B, had=(A, B, C3), status=200, src=None, also=None, key=None, **more):
        to = self.case("Pyaar Ka Geet")["answer"]["song"]
        data = {**self.start(isrc)["data"], "isrc": isrc, "links": [], "to": to, "to_title": "Pyaar Ka Geet", "place": place, **more}
        body = {"data": data, "log": {"songs": [{"key": "f", "title": "Pyaar Ka Geet"}], "text": "t"}, **({"also": also} if also else {}), **({"key": key} if key else {})}
        return self.send("songs/", {**body, "split": {"isrc": isrc, "had": list(had), "title": "Pyaar Ka Geet", **(src or {"kind": "lnv", "rows": [2]})}}, status)

    def cell(self, rows=None):
        return isrc_list(next(r for r in rows or self.sheet()[0] if r["Row in the uploaded LNV"] == 2)["ISRC"])

    def picks(self):
        return self.step()["picks"].get("2", {}) if isinstance(self.step().get("picks"), dict) else {}

    def new(self, title):
        return [r for r in self.sheet()[0] if r["Work*"] == title]

    def test_the_form_opens_with_the_rows_details(self):
        d = self.start()["data"]
        self.assertEqual((d["title"], d["album"]), ("Pyaar Ka Geet", LINK_LNV[0]["film"]))
        self.assertTrue(d["people"]["composers"][0]["name"])
        self.assertTrue(d["people"]["authors"][0]["name"])
        self.assertNotIn("links", d)
        self.assertFalse(set(d["more"]) & {"VERSION", "TRACKVERSION", "ORGINALTITLE", "SN", "ISRC"})
        self.assertIsNone(self.start(row=9999)["data"])

    def test_other_version(self):
        self.make("version", title="Pyaar Ka Geet - Lofi", kind="Lofi")
        rows, _ = self.sheet()
        self.assertEqual(self.cell(rows), [A, C3])
        (r,) = [r for r in rows if r["Work*"] == "Pyaar Ka Geet - Lofi"]
        self.assertEqual((r["ISRC"], r["Orginal Title"], r["Track version"]), (B, "Pyaar Ka Geet", "Lofi"))
        self.assertEqual(sum(B in str(x["ISRC"]) for x in rows), 1)   # once in the whole LNV

    def test_original_is_a_song_of_its_own(self):
        self.make("original", title="Naya Geet")
        rows, _ = self.sheet()
        self.assertEqual(self.cell(rows), [A, C3])
        (r,) = [r for r in rows if r["Work*"] == "Naya Geet"]
        self.assertEqual((r["ISRC"], r["Track version"]), (B, "Original"))
        self.assertNotIn("Naya Geet", str(next(x for x in rows if x["Row in the uploaded LNV"] == 2)["Alternate Work"]))

    def test_not_ours_and_deleted_get_no_row(self):
        self.make("not_ours", title="Kisi Aur Ka")
        self.make("deleted", isrc=C3, had=(A, C3), title="Hata Do")
        content = self.book()
        rows, _ = self.sheet(content)
        self.assertEqual(self.cell(rows), [A])
        self.assertFalse([r for r in rows if r["Work*"] in ("Kisi Aur Ka", "Hata Do")])
        wb = openpyxl.load_workbook(io.BytesIO(content), read_only=True)
        sheet = next(ws for ws in wb.worksheets if "not our client" in ws.title.lower())
        text = str(list(sheet.iter_rows(values_only=True)))
        self.assertIn("Kisi Aur Ka", text)
        self.assertIn(B, text)
        self.assertNotIn("Hata Do", text)

    def test_check_later_then_answered(self):
        key = self.make("check", title="Baad Mein", kind="Remix")["key"]
        (r,) = self.new("Baad Mein")
        self.assertNotIn("Typed by you", [str(v) for v in r.values()])
        self.assertEqual(self.step()["typed"][0]["data"]["place"], "check")
        self.make("not_ours", key=key, title="Baad Mein")
        self.assertEqual(self.new("Baad Mein"), [])
        self.assertEqual(self.step()["typed"][0]["data"]["split"]["isrc"], B)   # kept
        self.assertEqual(self.cell(), [A, C3])

    def test_also_a_version_of(self):
        self.make("version", title="Mashup", kind="Medley / Mashup", also=[{"key": self.case("Saawan Ki Raat")["family"], "title": "Saawan Ki Raat"}])
        self.assertEqual(self.new("Mashup")[0]["Orginal Title"], "Pyaar Ka Geet | Saawan Ki Raat")
        # one kept to check later, linked when it is answered
        key = self.make("check", isrc=C3, had=(A, C3), title="Second")["key"]
        self.make("version", key=key, isrc=C3, title="Second", kind="Remix", also=[{"key": self.case("Saawan Ki Raat")["family"], "title": "Saawan Ki Raat"}])
        self.assertEqual(self.new("Second")[0]["Orginal Title"], "Pyaar Ka Geet | Saawan Ki Raat")

    def test_undo_is_one_step_and_remove_puts_the_isrc_back(self):
        before = self.cell()
        self.assertEqual(before[:3], [A, B, C3])
        extra = before[3:]   # (a Muso ISRC the app adds by itself: on the screen, so in "had" – it stays)
        self.make("version", title="Ek")
        ch = self.client.get(f"/api/clients/{self.cid}/changes/").json()["changes"]
        self.assertEqual(len(ch), 1)
        self.send("changes/", {"undo": [ch[0]["id"]]})
        self.assertEqual((self.cell(), self.step()["typed"]), (before, []))
        # two taken out, then removed in either order
        one = self.make("version", had=before, title="Ek")["key"]
        two = self.make("deleted", isrc=C3, had=(A, C3, *extra), title="Do")["key"]
        self.assertEqual(self.cell(), [A, *extra])
        self.save({"key": one, "choice": None})
        self.assertEqual(sorted(self.cell()), sorted([A, B, *extra]))
        self.save({"key": two, "choice": None})
        self.assertEqual(sorted(self.cell()), sorted(before))

    def test_from_a_muso_recording(self):
        rec = next(r for c in self.step()["cases"] for r in c["muso"] if A in (r["fields"].get("ISRC") or []))
        self.save({"key": f"muso:{rec['id']}:ISRC", "choice": "set", "data": {"value": [A, "INXX12300001"]}})
        self.make("version", isrc="INXX12300001", had=(A, "INXX12300001"), src={"kind": "muso", "id": rec["id"]}, title="Muso Se")
        rec = next(r for c in self.step()["cases"] for r in c["muso"] if r.get("id") == rec["id"])
        self.assertEqual(rec["fields"]["ISRC"], [A])
        self.assertEqual(self.new("Muso Se")[0]["ISRC"], "INXX12300001")

    def test_refused(self):
        self.assertIn("title", self.make("version", title="", status=422)["fields"])
        self.make("version", had=(B,), status=422)
        self.make("version", title="Ek")
        self.make("version", title="Do", status=422)                     # the same ISRC twice
        self.assertEqual(len(self.step()["typed"]), 1)
        self.assertEqual(self.cell(), [A, C3])


class IprsEngineTests(Files, SimpleTestCase):
    X = "INAAA2400088"

    def setUp(self):
        self.make()
        wb = openpyxl.load_workbook(f"{self.tmp}/lnv2.xlsx")
        ws = wb.active
        ws.cell(2, 3).value = f"INAAA2400001 | {self.X}"
        wb.save(f"{self.tmp}/lnv2.xlsx")
        from .engine.master import parse_master
        self.master = parse_master(f"{self.tmp}/lnv2.xlsx")
        self.prep = ir.prepare(self.master, self.iprs)

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def run_with(self, place, **more):
        ans = {"add:x1": {"title": "Split Song", "album": "Film A", "isrc": self.X, "links": [], "more": {}, "place": place, "kind": "Remix" if place in ("version", "check") else "",
                          "people": {"composers": [{"name": "Client Person", "ipi": "513185379", "perf": 25, "mech": 25}], "authors": [], "singers": [], "publishers": []},
                          "to": "r2", "to_title": "Song A", "by": "Asha", "split": {"isrc": self.X, "kind": "lnv", "rows": [2], "had": ["INAAA2400001", self.X], "title": "Song A"}, **more}}
        m, i, _ = ir.with_edits(self.master, self.iprs, ans)
        out = ir.build(m, i, self.prep, ans, "Client Person", "513185379")
        wb = openpyxl.load_workbook(io.BytesIO(iprs_final.write_final(f"{self.tmp}/lnv2.xlsx", m, i, out)))
        ws = wb.worksheets[0]
        head = [c.value for c in ws[1]]
        rows = [dict(zip(head, [c.value for c in r])) for r in ws.iter_rows(min_row=2)]
        return out, ir.preview(m, i, out, "r2"), rows, wb

    def test_each_place(self):
        for place, track, orig in (("version", "Remix", "Song A"), ("check", "Remix", "Song A"), ("original", "Original", "Split Song"), ("not_ours", None, None), ("deleted", None, None)):
            with self.subTest(place):
                out, prev, rows, wb = self.run_with(place)
                fam = next(f for f in out["families"] if f["key"] == "r2")
                self.assertEqual(fam["rows"][0]["isrcs"], ["INAAA2400001"])
                self.assertEqual(rows[0]["ISRC"], "INAAA2400001")
                self.assertEqual(fam["total"] - len(fam["works"]), int(place == "check"))
                self.assertEqual(prev["rows"][0]["cells"]["ISRC"]["v"], ["INAAA2400001"])
                new = [r for r in rows if r["Work*"] == "Split Song"]
                if track:
                    self.assertEqual([(r["ISRC"], r["Track version"], r["Orginal Title"]) for r in new], [(self.X, track, orig)])
                    self.assertEqual(prev["rows"][-1]["cells"]["Title"]["v"], ["Split Song"])
                else:
                    self.assertEqual(new, [])
                    self.assertTrue(any("Split Song" in x for x in prev["left"]), prev["left"])
                listed = any("Split Song" in str(list(s.iter_rows(values_only=True))) for s in wb.worksheets if "not our client" in s.title.lower())
                self.assertEqual(listed, place == "not_ours")

    def test_also_a_version_of(self):
        _, _, rows, _ = self.run_with("version", also=[{"key": "r5", "title": "Song B"}])
        self.assertEqual(next(r for r in rows if r["Work*"] == "Split Song")["Orginal Title"], "Song A | Song B")


class IprsApiTests(IprsBase):
    """(only what is its own – the base's tests run in tests_v300)"""
    X = "INAAA2400088"

    def test_review_answers_and_final(self):
        pass

    def test_bad_answers_refused_and_cleared_with_a_new_stage2(self):
        pass

    def test_not_ready_without_iprs(self):
        pass

    def test_split_over_the_api(self):
        d = self.post(self.url, {"items": [{"key": "e:r2:isrc", "data": {"v": ["INAAA2400001", self.X]}, "song": "r2"}]}, 200)
        start = self.client.get(f"{self.url}?split={self.X}&row=2&mine=2").json()
        self.assertEqual(start["data"]["title"], "Song A")
        split = {"isrc": self.X, "kind": "lnv", "rows": [2], "had": ["INAAA2400001", self.X], "title": "Song A"}
        item = {"key": "add:s1", "song": "r2", "data": {**start["data"], "title": "Split Song", "isrc": self.X, "links": [], "place": "check", "to": "r2", "to_title": "Song A", "split": split}}
        self.post(self.url, {"items": [{**item, "data": {**item["data"], "split": {**split, "rows": [999]}}}]}, 422)
        head = lambda d: next(f for f in d["families"] if f["key"] == "r2")
        n = d["counts"]["open"]
        d = self.post(self.url, {"items": [item]}, 200)
        self.assertEqual((head(d)["rows"][0]["isrcs"], d["counts"]["open"]), (["INAAA2400001"], n + 1))
        d = self.post(self.url, {"items": [{**item, "data": {**head(d)["typed"][0]["data"], "place": "original"}}]}, 200)
        self.assertEqual(d["counts"]["open"], n)
        self.assertEqual(self.client.get(f"/api/clients/{self.cid}/steps/lnv/").status_code, 200)
        d = self.post(self.url, {"items": [{"key": "add:s1", "data": None, "song": "r2"}]}, 200)
        self.assertEqual(head(d)["rows"][0]["isrcs"], ["INAAA2400001", self.X])


class SameIsrcTwiceTests(Base):
    """Another LNV row has the ISRC too: the popup says so, and that row keeps it."""
    lnv = [MusoLnvTests.lnv[0], {**LINK_LNV[1], "isrc": f"INAA19000031 | {B}"}, *LINK_LNV[2:]]
    muso = LINK_MUSO

    def test_the_other_row_keeps_it(self):
        d = self.client.get(f"/api/clients/{self.cid}/songs/?split={B}&row=2&mine=2").json()
        self.assertTrue(any("LNV row 3" in n for n in d["notes"]), d["notes"])
        MusoLnvTests.make(self, "version", title="Ek")
        rows = {r["Row in the uploaded LNV"]: isrc_list(r["ISRC"]) for r in self.sheet()[0]}
        self.assertEqual((rows[2], B in rows[3]), ([A, C3], True))
        self.assertTrue(all(B not in (r.get("isrc_add") or []) for c in self.step()["cases"] for r in c.get("lnv") or []))

    def start(self, isrc):
        return MusoLnvTests.start(self, isrc)
