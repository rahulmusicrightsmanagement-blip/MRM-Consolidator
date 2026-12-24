"""v3.5.3 – a society's report (IPRS, PRS) from the upload to the Verify step, with small made-up files: the sample files
the older tests of these screens ask for are not in git, so nothing noticed when a part of them broke."""
import csv
import io
import shutil
import tempfile

import openpyxl
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import SimpleTestCase, TestCase

from .engine import export
from .engine.prs import SocietyFormatError, parse_prs
from .engine.verify import _Sheet, verify
from .models import LinkDecision, MasterEdit, Run, SongFlag
from .tests_v300 import iprs_file, lnv_file
from .views import _inputs, compute, fill_plan

EXPORTS = ("step1", "step2", "step3", "step5", "all", "final", "amend_lnv", "registration_lnv")
PRS = [["TITLE", "TUNECODE", "ISWC", "WRITER 1", "WRITER 2", "PUBLISHER 1", "WORK STATUS"],
       ["SONG A", "11111AA", "T3325657005", "PERSON CLIENT", "GUY LYRIC", "PUB CO", "OK"],
       ["PRS ONLY SONG", "22222BB", "", "PERSON CLIENT", "", "", ""],
       ["NO CODE", "", "", "", "", "", ""]]


def prs_file(path, rows=PRS):
    with open(path, "w", newline="", encoding="utf-8-sig") as fh:
        csv.writer(fh).writerows(rows)


class PrsFileTests(SimpleTestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp, ignore_errors=True)

    def test_a_csv_is_read(self):
        prs_file(f"{self.tmp}/p.csv")
        got = parse_prs(f"{self.tmp}/p.csv")
        self.assertEqual([(w["row"], w["title"], w["code"], w["writers"], w["publishers"]) for w in got["works"]],
                         [(2, "SONG A", "11111AA", ["PERSON CLIENT", "GUY LYRIC"], ["PUB CO"]), (3, "PRS ONLY SONG", "22222BB", ["PERSON CLIENT"], [])])
        self.assertTrue(all(c["passed"] for c in got["checks"]))

    def test_an_excel_file_reads_the_same(self):
        prs_file(f"{self.tmp}/p.csv")
        wb = openpyxl.Workbook()
        for r in PRS:
            wb.active.append(r)
        wb.save(f"{self.tmp}/p.xlsx")
        self.assertEqual(parse_prs(f"{self.tmp}/p.xlsx")["works"], parse_prs(f"{self.tmp}/p.csv")["works"])

    def test_another_file_is_refused(self):
        for rows in ([], [["NAME", "AGE"], ["a", "1"]]):
            prs_file(f"{self.tmp}/p.csv", rows)
            with self.assertRaises(SocietyFormatError):
                parse_prs(f"{self.tmp}/p.csv")


class Report(TestCase):
    def setUp(self):
        cache.clear()
        self.client.force_login(get_user_model().objects.create_user("team@example.com", "team@example.com", "x"))
        self.tmp = tempfile.mkdtemp()
        lnv_file(f"{self.tmp}/lnv.xlsx")
        iprs_file(f"{self.tmp}/iprs.xlsx")
        prs_file(f"{self.tmp}/prs.csv")
        self.cid = self.post("/api/clients/", {"name": "Client Person", "ipi": "513185379"}, None)["id"]
        self.send(f"/api/clients/{self.cid}/master/", "lnv.xlsx")
        self.post(f"/api/clients/{self.cid}/societies/", {"societies": ["IPRS", "PRS"]})
        self.run_id, self.payload = self.report("IPRS", "iprs.xlsx")
        self.url = f"/api/runs/{self.run_id}/"

    def tearDown(self):
        from django.conf import settings
        shutil.rmtree(settings.MEDIA_ROOT, ignore_errors=True)
        shutil.rmtree(self.tmp, ignore_errors=True)

    def post(self, url, body, status=200):
        res = self.client.post(url, body, content_type="application/json")
        if status:
            self.assertEqual(res.status_code, status, res.content[:300])
        return res.json()

    def send(self, url, name):
        with open(f"{self.tmp}/{name}", "rb") as fh:
            res = self.client.post(url, {"file": fh})
        self.assertEqual(res.status_code, 200, res.content[:300])
        return res.json()

    def report(self, society, name):
        run = self.post(f"/api/clients/{self.cid}/societies/{society}/", {}, None)["id"]
        return run, self.send(f"/api/runs/{run}/files/auto/", name)

    def get(self, path, status=200):
        res = self.client.get(f"{self.url}{path}")
        self.assertEqual(res.status_code, status, res.content[:300])
        return res

    def checks(self):
        return {c["id"]: c for c in self.get("verify/").json()["checks"]}

    def failed(self):
        return {k: (c["detail"], c["items"][:3]) for k, c in self.checks().items() if c["status"] == "fail"}


class VerifyTests(Report):
    def test_the_apps_own_file_passes(self):
        """The file has the LNV Final Format's columns, the uploaded LNV its own: each is read by what it is."""
        data = self.get("verify/").json()
        self.assertEqual([c for c in data["checks"] if c["status"] == "fail"], [])
        self.assertEqual((data["summary"]["cells_unexplained"], data["summary"]["rows"], data["summary"]["added"]), (0, 5, 1))
        checks = {c["id"]: c for c in data["checks"]}
        self.assertIn("3 of 3", checks["present"]["detail"])
        self.assertEqual(checks["unregistered"]["status"], "pass")
        # the preview names the columns of the file that is downloaded
        book = openpyxl.load_workbook(io.BytesIO(self.get("export/final/").content)).worksheets[0]
        cols = {c["header"]: c["letter"] for c in data["preview"]["columns"]}
        self.assertEqual(book[f"{cols['Composer Name 1']}2"].value, "Client Person")
        self.assertEqual(book[f"{cols['IPRS TUNECODE 1']}2"].value, "1001")

    def test_values_taken_from_iprs_are_explained(self):
        self.post(f"{self.url}master-edits/", {"edits": [{"master_row": 2, "field": "Film / album", "internal_no": "1001", "choice": "iprs"}]})
        self.assertEqual(openpyxl.load_workbook(io.BytesIO(self.get("export/final/").content)).worksheets[0]["F2"].value, "Film A IPRS")
        self.assertEqual(self.failed(), {})

    def test_a_very_wide_lnv_is_read_without_its_blank_cells(self):
        """A real LNV says it is 16,384 columns wide: verifying one took 6 GB."""
        path = f"{self.tmp}/wide.xlsx"
        book = openpyxl.load_workbook(f"{self.tmp}/lnv.xlsx")
        book.active.cell(1, 16384).number_format = "0.00"   # a look, no value
        book.active.cell(9000, 16384).number_format = "0.00"
        book.save(path)
        sheet = _Sheet(path)
        self.assertEqual((sheet.max_row, sheet.width), (5, 47))
        self.assertEqual((sheet.cell(2, 2).value, sheet.cell(2, 9000).value, sheet.cell(9000, 1).value), ("Song A", None, None))

    def test_a_tampered_file_is_caught(self):
        run = Run.objects.get(pk=self.run_id)
        result, master = compute(run), _inputs(run)["master"].file.path
        fill = fill_plan(run, result)
        book = openpyxl.load_workbook(io.BytesIO(export.final_report(master, result["iprs"], result["final"], [], fill)))
        sheet = book.worksheets[0]
        col = {c.value: c.column for c in reversed(sheet[1])}
        sheet.cell(5, 2).value = "Song Bee"
        sheet.cell(3, col["IPRS TUNECODE 1"]).value = "1001"
        sheet.cell(4, col["Composer Name 1"]).value = "Somebody Else"
        sheet.cell(4, col["Duration(HH:MM:SS)"]).value = "00:09:09"   # a column the uploaded LNV does not have
        out = io.BytesIO()
        book.save(out)
        got = verify(master, out.getvalue(), result["iprs"], result["mapping"], result["final"], fill, result["tunecodes"], [], result["iprs"]["client"])
        checks = {c["id"]: c for c in got["checks"] if c["status"] == "fail"}
        self.assertLessEqual({"once", "present", "lineage", "rows_kept"}, set(checks))
        said = " ".join(i["detail"] for i in checks["lineage"]["items"])
        for x in ("Somebody Else", "00:09:09", "Song Bee"):
            self.assertIn(x, said)


class ReportTests(Report):
    def test_every_download_opens(self):
        for name in EXPORTS:
            self.assertTrue(openpyxl.load_workbook(io.BytesIO(self.get(f"export/{name}/").content)).worksheets, name)
        self.get("export/other/", 404)

    def test_one_work_beside_its_row(self):
        both = self.get("pair/?work=1001&row=2").json()
        rows = {r["label"]: r for r in both["sections"][0]["rows"]}
        self.assertEqual((rows["Title"]["status"], rows["Title"]["master_col"]), ("same", "B · Work*"))
        self.assertEqual({r["label"]: r["status"] for r in both["sections"][1]["rows"]}["IPRS block 1 · Tune code"], "same")
        self.assertIsNone(self.get("pair/?work=1003").json()["master_row"])
        self.assertIsNone(self.get("pair/?row=5").json()["internal_no"])
        self.get("pair/?work=none", 404)

    def test_prs_beside_iprs(self):
        run, got = self.report("PRS", "prs.csv")
        self.assertIn("PRS", got["result"]["tunecodes"]["summary"])
        self.assertEqual(self.client.get(f"/api/runs/{run}/export/step5/").status_code, 200)
        self.assertEqual(self.client.get(f"/api/runs/{run}/export/final/").status_code, 409)   # the IPRS report's own
        self.assertEqual(self.client.get(f"/api/runs/{run}/verify/").status_code, 409)

    def test_a_link_by_hand_and_taken_back(self):
        d = {"internal_no": "1003", "action": "link", "master_row": 5}
        self.post(f"{self.url}decisions/", d)
        self.assertEqual(LinkDecision.objects.get().master_row, 5)
        self.assertEqual(self.failed(), {})
        self.assertEqual(self.get("verify/").json()["summary"]["added"], 0)
        self.post(f"{self.url}decisions/", {**d, "action": "clear"})
        self.assertEqual(self.get("verify/").json()["summary"]["added"], 1)

    def test_what_is_not_a_number_is_refused(self):
        """400 with a reason – it was a server error."""
        for row in ("abc", [1], {}, 10 ** 12):
            self.post(f"{self.url}decisions/", {"internal_no": "1003", "action": "link", "master_row": row}, 400)
            self.post(f"{self.url}decisions/", {"items": [{"internal_no": "1003", "master_row": row}]}, 400)
        self.post(f"{self.url}master-edits/", {"edits": [{"master_row": 10 ** 12, "field": "ISRC", "choice": "iprs"}]}, 400)
        self.post(f"{self.url}song-flags/", {"keys": ["M" * 200], "on": True}, 400)
        for step in ("x", None, [2], 10 ** 12):
            self.assertEqual(self.client.patch(self.url, {"confirmed_step": step}, content_type="application/json").status_code, 400, step)
        self.assertEqual(self.client.patch(self.url, {"confirmed_step": 2}, content_type="application/json").status_code, 200)
        self.assertEqual((LinkDecision.objects.count(), MasterEdit.objects.count(), SongFlag.objects.count()), (0, 0, 0))
