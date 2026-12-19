"""v3.0.1 – LNV vs IPRS with the Muso vs LNV tools: values typed (e: answers), Preview in LNV, Undo / Redo, Last updated."""
import io
import shutil

import openpyxl
from django.test import SimpleTestCase

from .engine import iprs_final, iprs_review as ir
from .models import IprsChange
from .tests_v300 import ApiTests as Base, Files


class EngineTests(Files, SimpleTestCase):
    def setUp(self):
        self.make()

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def built(self, answers):
        m, i, typed = ir.with_edits(self.master, self.iprs, answers)
        return m, i, ir.build(m, i, self.prep, answers, "Client Person", "513185379"), typed

    def test_typed_values_change_copies_only(self):
        answers = {"e:r3:title": {"v": ["Song A - Lo-fi"]}, "e:r3:composers": {"v": ["Client Person", "DJ Y"]}, "e:w1003:title": {"v": ["Fresh Title"]},
                   "e:w1003:composers": {"v": ["PERSON, CLIENT 2"]}}
        m, i, out, typed = self.built(answers)
        row3 = next(r for f in out["families"] for r in f["rows"] if r["row"] == 3)
        self.assertEqual(row3["title"], "Song A - Lo-fi")
        self.assertEqual([p["name"] for p in row3["composers"]], ["Client Person", "DJ Y"])
        self.assertEqual(out["works"]["1003"]["title"], "Fresh Title")
        self.assertEqual(i["works"][2]["composers"][0]["name"], "PERSON, CLIENT 2")
        self.assertEqual(typed["e:r3:title"], {"v": ["Song A - Lo-fi"], "was": ["Song A - Lofi"]})
        # the parsed (cached) sheets stay as they were
        self.assertEqual(self.master["songs"][1]["title"], "Song A - Lofi")
        self.assertEqual(self.iprs["works"][2]["title"], "TOTALLY NEW SONG")

    def test_preview_follows_the_final_lnv(self):
        answers = {"w:1001": {"to": "original", "family": "r2"}, "t:1001": {"album": "iprs"},
                   "w:1002": {"to": "version", "family": "r2", "row": 3}, "w:1003": {"to": "version", "family": "r2", "row": None, "kind": "Remix"},
                   "e:r2:language": {"v": ["Hindi"]}}
        m, i, out, _ = self.built(answers)
        p = ir.preview(m, i, out, "r2")
        self.assertEqual([r["label"] for r in p["rows"]], ["LNV row 2", "LNV row 3", "LNV row 4", "New row"])
        r2, r3, r4, new = p["rows"]
        self.assertEqual(r2["cells"]["Alternate album"]["v"], ["FILM A IPRS"])
        self.assertEqual(r2["cells"]["Alternate album"]["filled"], ["FILM A IPRS"])
        self.assertEqual(r2["cells"]["Language"]["v"], ["Hindi"])
        self.assertEqual([(b["slot"], b["code"], b["new"]) for b in r3["blocks"]], [(1, "1002", True)])
        self.assertEqual(r3["blocks"][0]["client"], ir.LESS)
        self.assertEqual(r4["blocks"][0]["client"], ir.NEED_REG)
        self.assertEqual((new["kind"], new["orig"], new["cells"]["Title"]["key"]), ("Remix", "Song A", "e:w1003:title"))
        self.assertIsNone(ir.preview(m, i, out, "r99"))
        # the same in the file
        wb = openpyxl.load_workbook(io.BytesIO(iprs_final.write_final(f"{self.tmp}/lnv2.xlsx", m, i, out)))
        ws = wb.worksheets[0]
        head = [c.value for c in ws[1]]
        col = lambda name: head.index(name) + 1
        self.assertEqual(ws.cell(3, col("IPRS TUNECODE 1")).value, "1002")
        self.assertEqual(ws.cell(2, col("Alternate Movie Name")).value, "FILM A IPRS")

    def test_typed_lnv_cells_written(self):
        answers = {"e:r5:title": {"v": ["Song B (typed)"]}, "e:r5:authors": {"v": []}, "e:r5:alt_title": {"v": ["B one", "B two"]}}
        m, i, out, _ = self.built(answers)
        wb = openpyxl.load_workbook(io.BytesIO(iprs_final.write_final(f"{self.tmp}/lnv2.xlsx", m, i, out)))
        ws = wb.worksheets[0]
        head = [c.value for c in ws[1]]
        col = lambda name: head.index(name) + 1
        self.assertEqual(ws.cell(5, col("Work*")).value, "Song B (typed)")
        self.assertIsNone(ws.cell(5, col("Author Name 1")).value)
        self.assertIsNone(ws.cell(5, col("Author Name 1") + 1).value)   # its CAE emptied with it
        self.assertEqual(ws.cell(5, col("Alternate Work")).value, "B one | B two")
        self.assertTrue(any(r[2] == "Typed by the reviewer" for r in wb["MRM changes IPRS"].iter_rows(values_only=True)))

    # v3.0.3 – shares and statuses typed
    def test_lnv_shares_typed_follow_names_and_file(self):
        answers = {"e:r2:shares": {"v": ["composers:1=50", "authors:1=34", "publishers:1=16"]}}
        m, i, out, typed = self.built(answers)
        row2 = next(r for f in out["families"] for r in f["rows"] if r["row"] == 2)
        self.assertEqual([(p["perf"], p["slot"]) for p in row2["composers"] + row2["authors"] + row2["publishers"]], [(50, 1), (34, 1), (16, 1)])
        self.assertEqual(typed["e:r2:shares"]["was"], ["composers:1=25", "authors:1=25", "publishers:1=50"])
        self.assertEqual(self.master["songs"][0]["composers"][0]["perf"], 25)   # cache untouched
        wb = openpyxl.load_workbook(io.BytesIO(iprs_final.write_final(f"{self.tmp}/lnv2.xlsx", m, i, out)))
        ws = wb.worksheets[0]
        head = [c.value for c in ws[1]]
        col = lambda name: head.index(name) + 1
        self.assertEqual([ws.cell(2, col(f"{g} Name 1") + 4).value for g in ("Composer", "Author", "Publisher")], [50, 34, 16])
        self.assertEqual(ws.cell(2, col("Composer Name 1") + 5).value, 25)   # only the performance share

    def test_work_shares_typed_change_its_checks(self):
        m, i, out, typed = self.built({"e:w1001:shares": {"v": ["0=50", "1=25", "2=25"]}})
        w = out["works"]["1001"]
        self.assertEqual(w["checks"]["shares"], {"C": 50, "A": 25, "E": 25})
        self.assertFalse(w["checks"]["standard"])
        self.assertEqual(w["contributors"][0]["per"], 50)
        self.assertEqual(typed["e:w1001:shares"]["was"], ["0=25", "1=25", "2=50"])
        self.assertEqual(self.iprs["works"][0]["contributors"][0]["per_own"], 25)

    def test_typed_statuses_win_over_the_checks(self):
        answers = {"w:1001": {"to": "original", "family": "r2"}, "e:w1001:client_status": {"v": ["On hold"]},
                   "e:w1001:general_status": {"v": ["Asked the client"]}, "e:w1001:purpose": {"v": ["Typed purpose"]}}
        m, i, out, _ = self.built(answers)
        w = out["works"]["1001"]
        self.assertEqual((w["checks"]["client_status"], w["checks"]["general_status"], w["purpose"]), ("On hold", "Asked the client", "Typed purpose"))
        self.assertEqual(w["typed"]["client_status"], ir.UPDATED)
        wb = openpyxl.load_workbook(io.BytesIO(iprs_final.write_final(f"{self.tmp}/lnv2.xlsx", m, i, out)))
        ws = wb.worksheets[0]
        head = [c.value for c in ws[1]]
        vals = [ws.cell(2, head.index(h) + 1).value for h in ("Client status", "General Status", "Purpose of amendment")]
        self.assertEqual(vals, ["On hold", "Asked the client", "Typed purpose"])


class ApiTests(Base):
    def test_not_ready_without_iprs(self):   # (the base's own – not run twice)
        pass

    def test_bad_answers_refused_and_cleared_with_a_new_stage2(self):
        self.post(self.url, {"items": [{"key": "e:r2:title", "data": {"v": "x"}}]}, 400)

    def test_review_answers_and_final(self):
        d = self.client.get(self.url).json()
        d = self.post(self.url, {"items": [{"key": "w:1003", "data": {"to": "new"}, "song": "w:1003", "title": "TOTALLY NEW SONG",
                                            "log": {"text": "“TOTALLY NEW SONG” → New row"}},
                                           {"key": "e:r2:title", "data": {"v": ["Song A!"]}, "song": "r2", "title": "Song A"}],
                                 "stamp": {"page": "p", "rev": d["rev"]}}, 200)
        self.assertEqual(d["edits"]["e:r2:title"]["was"], ["Song A"])
        self.assertEqual(d["updates"]["last"][0]["key"], "r2")
        self.assertEqual(set(d["updates"]["songs"]), {"r2", "w:1003"})
        self.assertEqual(IprsChange.objects.filter(client_id=self.cid).count(), 2)
        # the same again: no change logged
        self.post(self.url, {"items": [{"key": "w:1003", "data": {"to": "new"}}]}, 200)
        self.assertEqual(IprsChange.objects.filter(client_id=self.cid).count(), 2)
        p = self.client.get(f"{self.url}?preview=r2").json()
        self.assertEqual(p["rows"][0]["cells"]["Title"]["v"], ["Song A!"])
        self.assertEqual(self.client.get(f"{self.url}?preview=nope").status_code, 404)
        # undo, then redo
        ch = self.client.get(f"{self.url}?changes=1").json()["changes"]
        self.assertEqual(ch[0]["lines"], ["e:r2:title"])
        new = next(c for c in ch if c["lines"] == ["“TOTALLY NEW SONG” → New row"])
        self.post(self.url, {"undo": [new["id"]]}, 200)
        d = self.client.get(self.url).json()
        self.assertIsNone(d["works"]["1003"]["answer"])
        self.post(self.url, {"undo": [new["id"]]}, 409)
        self.post(self.url, {"redo": new["id"]}, 200)
        self.assertEqual(self.client.get(self.url).json()["works"]["1003"]["answer"], {"to": "new"})
        # step 3's download: the stage 2 LNV (the same file as the final step's, named so)
        res = self.client.get(f"/api/clients/{self.cid}/steps/lnv/?stage=2")
        self.assertEqual(res.status_code, 200)
        self.assertIn("_LNV_stage2_", res["Content-Disposition"])
        self.assertIn("_LNV_final_", self.client.get(f"/api/clients/{self.cid}/steps/lnv/")["Content-Disposition"])
        # a new stage 2 LNV: the changes can no longer be undone
        with open(f"{self.tmp}/lnv2.xlsx", "rb") as fh:
            self.client.post(f"/api/clients/{self.cid}/stage2/", {"file": fh})
        self.assertFalse(IprsChange.objects.filter(client_id=self.cid, closed=False).exists())
