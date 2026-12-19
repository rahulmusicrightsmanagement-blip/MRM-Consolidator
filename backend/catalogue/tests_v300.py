"""v3.0.0 – LNV vs IPRS song by song (engine/iprs_review.py, engine/iprs_final.py, iprs_stage.py)."""
import io
import shutil
import tempfile

import openpyxl
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import SimpleTestCase, TestCase

from .engine import iprs_final, iprs_review as ir
from .engine.iprs import parse_iprs
from .engine.master import parse_master
from .models import Client, IpiName, IprsAnswer

CLIENT_IPI = "00513185379"
BLOCK = ["ISRC {n}", "ISWC {n}", "IPRS TUNECODE {n}", "Society No {n}", "Production ID", "last date of distribution", "Active Case indicator",
         "Client status", "General Status", "Purpose of amendment"]
# (title, isrc, film, orginal title, track version, composer (name, cae, share), author, tunecode, its ISRC)
ROWS = [
    ("Song A", "INAAA2400001", "Film A", "Song A", "Original", ("Client Person", "513185379", 25), ("Lyric Guy", None, 25), "1001", "INAAA2400001"),
    ("Song A - Lofi", "INAAA2400002", "Film A", "Song A", "Lofi", ("Client Person", "513185379", 25), ("Lyric Guy", None, 25), None, None),
    ("Song A - Remix", "INAAA2400003", "Film A", "Song A", "Remix", ("New Remixer", None, 25), ("Lyric Guy", None, 25), None, None),
    ("Song B", "INBBB2400001", "Film B", "Song B", "Original", ("Client Person", "513185379", 25), ("Other Writer", None, 25), None, None),
]
# IPRS works: (no, title, isrc, production, [(role, name, ipi, society, share)])
WORKS = [
    ("1001", "SONG A", "INAAA2400001", "FILM A IPRS", [("C", "PERSON, CLIENT", CLIENT_IPI, "IPRS", 25), ("A", "GUY, LYRIC", "00111222333", "IPRS", 25),
                                                       ("E", "PUB CO", "00999888777", "IPRS", 50)]),
    ("1002", "SONG A - LOFI", "INAAA2400009", "FILM A", [("C", "PERSON, CLIENT", CLIENT_IPI, "IPRS", 12.5), ("C", "DJ X", "", "NS", 12.5),
                                                        ("A", "GUY, LYRIC", "00111222333", "IPRS", 25), ("E", "PUB CO", "00999888777", "IPRS", 50)]),
    ("1003", "TOTALLY NEW SONG", "INZZZ2400001", "NEW FILM", [("C", "PERSON, CLIENT", CLIENT_IPI, "IPRS", 25), ("A", "SOMEONE", "00444555666", "IPRS", 25),
                                                             ("E", "PUB CO", "00999888777", "IPRS", 50)]),
]


def lnv_file(path):
    wb = openpyxl.Workbook()
    ws = wb.active
    head = ["SN", "Work*", "ISRC", "ISWC", "Alternate Work", "Movie Name *", "Alternate Movie Name", "Orginal Title", "Track version"]
    for k, (kind, n) in enumerate((("Composer Name", 1), ("Author Name", 1), ("Publisher Name", 1)), start=1):
        head += [f"{kind} {n}", f"Artist CAE {k}", f"Artist Joshua ID {k}", f"Role {k}", f"Performance share {k}", f"Mechanical share {k}"]
    for n in (1, 2):
        head += [h.format(n=n) for h in BLOCK]
    ws.append(head)
    for sn, (title, isrc, film, orig, track, comp, auth, code, cisrc) in enumerate(ROWS, start=1):
        r = [sn, title, isrc, None, None, film, None, orig, track,
             comp[0], comp[1], None, "C", comp[2], comp[2], auth[0], auth[1], None, "A", auth[2], auth[2], "Pub Co", "999888777", None, "E", 50, 50]
        r += [cisrc, None, code, None, None, None, None, "Uploaded" if code else None, "Uploaded" if code else None, None] + [None] * 10
        ws.append(r)
    wb.save(path)


def iprs_file(path):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["INTERNAL NO", None, "2535523", None, "IPI NAME NO", CLIENT_IPI])
    ws.append(["NAME", None, "CLIENT PERSON", None, "IPI BASE NO", "I-0001"])
    ws.append([])
    ws.append([" INTERNAL NO", "ISWC NO", "ISRC", "TITLE", "ALTERNATE TITLE", "DURATION", "LANGUAGE", "CATEGORY", "STATUS", "PERORMER",
               "PRODUCTION TITLE", "SET NO.", "NAME TYPE", "ROLE", "NAME", "IPI NO", "SOCIETY", "PER  SHARES", None, "MEC SHARES", None, "SYNC SHARES", None])
    ws.append([None] * 17 + ["OWN %", "COLLECT %", "OWN %", "COLLECT %", "OWN %", "COLLECT %"])
    for no, title, isrc, prod, people in WORKS:
        for i, (role, name, ipi, soc, share) in enumerate(people):
            head = [int(no), None, isrc, title, None, "00:03:00", "HINDI", "FILM", "COMPLETE", "SINGER ONE", prod] if i == 0 else [None] * 11
            ws.append(head + [1, "PA", role, name, ipi, soc, share, share, share, share, 0, 0])
    ws.append(["NO. OF WORKS", len(WORKS)])
    wb.save(path)


class Files:
    def make(self):
        self.tmp = tempfile.mkdtemp()
        lnv_file(f"{self.tmp}/lnv2.xlsx")
        iprs_file(f"{self.tmp}/iprs.xlsx")
        self.master = parse_master(f"{self.tmp}/lnv2.xlsx")
        self.iprs = parse_iprs(f"{self.tmp}/iprs.xlsx")
        self.prep = ir.prepare(self.master, self.iprs)

    def build(self, answers=None):
        return ir.build(self.master, self.iprs, self.prep, answers or {}, "Client Person", "513185379")


class EngineTests(Files, SimpleTestCase):
    def setUp(self):
        self.make()

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_songs_from_track_version_and_orginal_title(self):
        fams = {f["key"]: f["rows"] for f in self.prep["families"]}
        self.assertEqual(fams, {"r2": [2, 3, 4], "r5": [5]})

    def test_original_checks_and_questions(self):
        w = self.build()["works"]["1001"]
        self.assertEqual(w["suggest"]["to"], "original")
        self.assertTrue(w["checks"]["isrc"]["linked"])
        self.assertEqual(w["checks"]["client_status"], ir.UPDATED)
        self.assertEqual(w["checks"]["general_status"], ir.UPDATED)
        self.assertTrue(w["checks"]["standard"])
        self.assertNotIn("title", w["questions"])   # SONG A = Song A
        self.assertEqual(w["questions"]["album"]["iprs"], "FILM A IPRS")
        self.assertEqual([q["ipi"] for q in w["questions"]["caes"]], ["00111222333"])

    def test_version_less_share_non_member_isrc_remark(self):
        out = self.build({"w:1002": {"to": "version", "family": "r2", "row": 3}})
        w = out["works"]["1002"]
        self.assertEqual(w["place"]["row"], 3)
        self.assertEqual(w["checks"]["client_status"], ir.LESS)
        self.assertIn(ir.NON_MEMBER, w["checks"]["general_status"])
        self.assertEqual(w["checks"]["isrc"]["remark"], ir.ISRC_REMARK)
        self.assertEqual(w["questions"]["isrc"]["isrc"], "INAAA2400009")
        self.assertTrue(w["purpose"].startswith(ir.ISRC_REMARK))

    def test_rows_without_iprs_work(self):
        out = self.build({"w:1002": {"to": "version", "family": "r2", "row": 3}})
        rows = {r["row"]: r for f in out["families"] for r in f["rows"]}
        self.assertEqual(rows[4]["check"]["status"], ir.NEED_REG)   # a new writer
        self.assertIn("New Remixer", rows[4]["check"]["text"])
        self.assertEqual(rows[5]["check"]["status"], ir.NEED_REG)   # an Original IPRS does not have
        self.assertIsNone(rows[3]["check"])

    def test_new_work(self):
        out = self.build()
        self.assertEqual(out["new"], ["1003"])
        self.assertIsNone(out["works"]["1003"]["place"])

    def test_same_writers_version_gets_the_originals_tunecode(self):
        out = self.build({"w:1002": {"to": "not_ours"}})
        row3 = next(r for f in out["families"] for r in f["rows"] if r["row"] == 3)
        self.assertEqual(row3["check"]["status"], "link")
        self.assertEqual((row3["check"]["code"], row3["check"]["isrc"]), ("1001", "INAAA2400002"))

    def test_final_lnv(self):
        answers = {"w:1001": {"to": "original", "family": "r2"}, "t:1001": {"album": "iprs"},
                   "c:1001:00111222333": {"lnv": True, "list": False}, "w:1002": {"to": "version", "family": "r2", "row": 3},
                   "w:1003": {"to": "version", "family": "r2", "row": None, "kind": "Remix"}}
        out = self.build(answers)
        wb = openpyxl.load_workbook(io.BytesIO(iprs_final.write_final(f"{self.tmp}/lnv2.xlsx", self.master, self.iprs, out)))
        ws = wb.worksheets[0]
        head = [c.value for c in ws[1]]
        col = lambda name, n=0: [i for i, h in enumerate(head) if h and str(h).strip() == name][n] + 1
        titles = [ws.cell(r, col("Work*")).value for r in range(2, 7)]
        # the version IPRS has and the LNV lacks: under the song's last row, before Song B; the LNV's titles kept
        self.assertEqual(titles, ["Song A", "Song A - Lofi", "Song A - Remix", "TOTALLY NEW SONG", "Song B"])
        self.assertEqual(ws.cell(5, col("Track version")).value, "Remix")
        self.assertEqual(ws.cell(5, col("Orginal Title")).value, "Song A")
        self.assertEqual(ws.cell(2, col("Alternate Movie Name")).value, "FILM A IPRS")
        self.assertEqual(str(ws.cell(2, col("Author Name 1") + 1).value), "111222333")   # the CAE after the name
        self.assertEqual(ws.cell(3, col("IPRS TUNECODE 1")).value, "1002")
        self.assertEqual(ws.cell(3, col("Client status")).value, ir.LESS)
        self.assertTrue(str(ws.cell(3, col("Purpose of amendment")).value).startswith(ir.ISRC_REMARK))
        self.assertEqual(ws.cell(4, col("Client status")).value, ir.NEED_REG)   # Remix: a new writer
        self.assertIn("MRM changes IPRS", wb.sheetnames)


class ApiTests(TestCase):
    def setUp(self):
        cache.clear()
        user = get_user_model().objects.create_user("team@example.com", "team@example.com", "x", first_name="Asha")
        self.client.force_login(user)
        self.tmp = tempfile.mkdtemp()
        lnv_file(f"{self.tmp}/lnv2.xlsx")
        iprs_file(f"{self.tmp}/iprs.xlsx")
        self.cid = self.client.post("/api/clients/", {"name": "Client Person", "ipi": "513185379"}, content_type="application/json").json()["id"]
        with open(f"{self.tmp}/lnv2.xlsx", "rb") as fh:
            self.assertEqual(self.client.post(f"/api/clients/{self.cid}/stage2/", {"file": fh}).status_code, 200)
        self.post(f"/api/clients/{self.cid}/societies/", {"societies": ["IPRS"]})
        run = self.post(f"/api/clients/{self.cid}/societies/IPRS/", {"report_date": "2026-12-18"})["id"]
        with open(f"{self.tmp}/iprs.xlsx", "rb") as fh:
            self.assertEqual(self.client.post(f"/api/runs/{run}/files/iprs/", {"file": fh}).status_code, 200)
        self.url = f"/api/clients/{self.cid}/iprs-review/"

    def tearDown(self):
        from django.conf import settings
        shutil.rmtree(settings.MEDIA_ROOT, ignore_errors=True)
        shutil.rmtree(self.tmp, ignore_errors=True)

    def post(self, url, body, status=None):
        res = self.client.post(url, body, content_type="application/json")
        if status is not None:
            self.assertEqual(res.status_code, status, res.content[:300])
        return res.json()

    def test_review_answers_and_final(self):
        d = self.client.get(self.url).json()
        self.assertTrue(d["ready"], d)
        self.assertEqual(d["counts"]["works"], 3)
        d = self.post(self.url, {"items": [{"key": "w:1003", "data": {"to": "new"}, "song": "w:1003"},
                                           {"key": "c:1001:00111222333", "data": {"lnv": True, "list": True, "ipi": "00111222333", "name": "Lyric Guy", "role": "A"}, "song": "r2"}],
                                 "stamp": {"page": "p", "rev": d["rev"]}}, 200)
        self.assertEqual(d["works"]["1003"]["place"]["to"], "new")
        self.assertTrue(IpiName.objects.filter(ipi="00111222333").exists())
        self.assertEqual(self.client.get(f"{self.url}?counts=1").json()["counts"]["new_rows"], 1)
        res = self.client.get(f"/api/clients/{self.cid}/steps/lnv/")
        self.assertEqual(res.status_code, 200)
        wb = openpyxl.load_workbook(io.BytesIO(res.content), read_only=True)
        self.assertIn("MRM changes IPRS", wb.sheetnames)
        self.assertTrue(any(r[2] == "Added song" for r in wb["MRM changes IPRS"].iter_rows(values_only=True)))
        # taken back
        d = self.post(self.url, {"items": [{"key": "w:1003", "data": None}]}, 200)
        self.assertIsNone(d["works"]["1003"]["answer"])

    def test_bad_answers_refused_and_cleared_with_a_new_stage2(self):
        self.post(self.url, {"items": [{"key": "w:1003", "data": {"to": "somewhere"}}]}, 400)
        self.post(self.url, {"items": [{"key": "x:1", "data": {}}]}, 400)
        self.post(self.url, {"items": [{"key": "w:1003", "data": {"to": "not_ours"}}]}, 200)
        self.assertEqual(IprsAnswer.objects.filter(client_id=self.cid).count(), 1)
        with open(f"{self.tmp}/lnv2.xlsx", "rb") as fh:
            self.client.post(f"/api/clients/{self.cid}/stage2/", {"file": fh})
        self.assertEqual(IprsAnswer.objects.filter(client_id=self.cid).count(), 0)

    def test_not_ready_without_iprs(self):
        Client.objects.get(pk=self.cid).runs.all().delete()
        d = self.client.get(self.url).json()
        self.assertFalse(d["ready"])
