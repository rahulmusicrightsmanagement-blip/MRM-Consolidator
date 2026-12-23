"""v3.3.0 – "Not our client": a section of step 2 of its own (class:<row> / class:m<id> = not_ours). The match leaves the
client's LNV like Deleted, and the downloaded LNV lists it – one row each – on a "Not our client" sheet, with the whole
songs answered Not the client's."""
import io

import openpyxl

from .engine import export, review
from .tests_v17 import Base
from .tests_v18 import TWICE
from .tests_v20 import VersionsOnlyOriginalTests


def not_ours_rows(content):
    wb = openpyxl.load_workbook(io.BytesIO(content))
    if export.NOT_OURS_NAME not in wb.sheetnames:
        return None
    rows = [list(r) for r in wb[export.NOT_OURS_NAME].iter_rows(values_only=True)]
    return [dict(zip(rows[0], r)) for r in rows[1:]]


class NotOurClientTests(Base):
    lnv = TWICE

    def pyaar(self):
        return next(c for c in self.step()["cases"] if c["title"] == "Pyaar Ka Geet" and c["kind"] not in ("twice", "names") and c["answer"].get("rows"))

    def test_the_class_is_accepted_and_read_back(self):
        self.assertIn("not_ours", review.CLASSES)
        self.save({"key": "class:11", "choice": "not_ours"})
        self.assertEqual(self.step()["classes"].get("class:11"), "not_ours")
        self.save({"key": "class:11", "choice": "elsewhere"}, status=400)

    def test_a_row_not_ours_leaves_the_lnv_and_is_on_its_sheet(self):
        self.assertIsNone(not_ours_rows(self.book()))   # nothing marked: no sheet
        c = self.pyaar()
        self.save({"key": f"link:{c['answer']['song']}", "choice": "same", "data": {"rows": [2, 10, 11]}},
                  {"key": "class:2", "choice": "exact"}, {"key": "class:11", "choice": "not_ours"})
        content = self.book()
        rows, changes = self.sheet(content)
        self.assertNotIn("Kuch Aur Hi", [r["Work*"] for r in rows])          # out of the client's LNV …
        sheet = not_ours_rows(content)
        self.assertEqual([(r["Row in the uploaded LNV"], r["Title"]) for r in sheet], [(11, "Kuch Aur Hi")])   # … and on its sheet
        self.assertEqual(sheet[0]["Song"], "Pyaar Ka Geet")
        self.assertEqual(sheet[0]["Marked as"], "LNV row")
        self.assertTrue(any("Not our client" in x for x in changes))
        self.assertIn("Pyaar Ka Geet - Male Version", [r["Work*"] for r in rows])   # not checked: stays
        # put back (to check): in the file again, the sheet gone
        self.save({"key": "class:11", "choice": None})
        content = self.book()
        self.assertIn("Kuch Aur Hi", [r["Work*"] for r in self.sheet(content)[0]])
        self.assertIsNone(not_ours_rows(content))

    def test_the_checked_download_has_the_sheet_too(self):
        c = self.pyaar()
        self.save({"key": f"link:{c['answer']['song']}", "choice": "same", "data": {"rows": [2, 10, 11]}}, {"key": "class:11", "choice": "not_ours"})
        self.assertEqual([r["Title"] for r in not_ours_rows(self.book("?stage=1"))], ["Kuch Aur Hi"])

    def test_a_whole_song_answered_not_ours_is_listed(self):
        c = self.case("Saawan Ki Raat")
        song = c["answer"]["song"]   # (as the screen sends it: its LNV rows turned down, then the answer)
        self.save({"key": f"link:{song}", "choice": "none", "data": {"rows": c["answer"].get("rows") or []}}, {"key": f"missing:{song}", "choice": "not_ours"})
        sheet = not_ours_rows(self.book())
        hit = [r for r in sheet if r["Song"] == "Saawan Ki Raat"]
        self.assertEqual(len(hit), 1)
        self.assertIsNone(hit[0]["Row in the uploaded LNV"])
        self.assertIn("whole song", hit[0]["Marked as"])


class NotOursRecordingTests(VersionsOnlyOriginalTests):
    def test_a_recording_beside_no_row(self):
        saawan = next(c for c in self.step()["cases"] if c["title"] == "Saawan Ki Raat" and c["kind"] not in ("twice", "names"))
        rid = {r["fields"]["Title"]: r["id"] for r in saawan["muso"]}
        self.save({"key": f"class:m{rid['Saawan Ki Raat - Reprise']}", "choice": "exact", "data": {"at": 1}},
                  {"key": f"class:m{rid['Saawan Ki Raat - Slowed']}", "choice": "not_ours"})
        content = self.book()
        self.assertNotIn("Saawan Ki Raat - Slowed", [r["Work*"] for r in self.sheet(content)[0]])
        sheet = not_ours_rows(content)
        self.assertEqual([(r["Title"], r["ISRC"]) for r in sheet], [("Saawan Ki Raat - Slowed", "INAA19000046")])
        self.assertIn("recording beside no LNV row", sheet[0]["Marked as"])


def sample_sheet():
    s = export.not_ours_sheet([
        {"row": 7, "song": "b song", "what": "LNV row", "fields": {"Title": "B", "Composer": ["RAJU SINGH", "raju singh"], "ISRC": ["INAA1", "INAA2"]}},
        {"row": None, "song": "A song", "what": "whole song", "fields": {"Title": "A", "Label": "zee music company"}},
        {"row": 7, "song": "b song", "what": "LNV row", "fields": {"Title": "B", "ISRC": ["INAA1", "INAA2"]}},   # the same again: once
    ], "Muso")
    return s


class NotOursSheetUnit(Base):
    def setUp(self):   # no client needed
        pass

    def tearDown(self):
        pass

    def test_rows_names_and_order(self):
        s = sample_sheet()
        self.assertEqual(s["name"], "Not our client")
        self.assertEqual(s["header"][:3], ["Row in the uploaded LNV", "Song", "Marked as"])
        self.assertEqual([r[1] for r in s["rows"]], ["A song", "b song"])   # A–Z, the repeat once
        b = dict(zip(s["header"], s["rows"][1]))
        self.assertEqual(b["Composer"], "Raju Singh")   # "Raju Singh", once
        self.assertEqual(b["ISRC"], "INAA1 | INAA2")
        self.assertEqual(dict(zip(s["header"], s["rows"][0]))["Marked as"], "Muso – whole song")
        self.assertIsNone(export.not_ours_sheet([]))


from django.test import SimpleTestCase  # noqa: E402
import shutil  # noqa: E402
from .engine import iprs_final  # noqa: E402
from .tests_v300 import Files  # noqa: E402


class IprsNotOursTests(Files, SimpleTestCase):
    """Stage 2 (LNV vs IPRS): a work marked Not our client is left out – and listed on the "Not our client IPRS" sheet."""
    def setUp(self):
        self.make()

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_sheet(self):
        out = self.build({"w:1003": {"to": "not_ours"}})
        wb = openpyxl.load_workbook(io.BytesIO(iprs_final.write_final(f"{self.tmp}/lnv2.xlsx", self.master, self.iprs, out)))
        self.assertIn("Not our client IPRS", wb.sheetnames)
        rows = [list(r) for r in wb["Not our client IPRS"].iter_rows(values_only=True)]
        self.assertEqual(len(rows), 2)
        line = dict(zip(rows[0], rows[1]))
        self.assertEqual(line["Marked as"], "IPRS – IPRS work 1003")
        self.assertTrue(any(r[2] == "Not our client" for r in wb["MRM changes IPRS"].iter_rows(values_only=True)))
        # none marked: no sheet
        wb = openpyxl.load_workbook(io.BytesIO(iprs_final.write_final(f"{self.tmp}/lnv2.xlsx", self.master, self.iprs, self.build())))
        self.assertNotIn("Not our client IPRS", wb.sheetnames)
