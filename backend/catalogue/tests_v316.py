"""v3.1.6: an "entered twice" question – keep both rows, and any LNV value corrected right there."""
import io
import shutil
import tempfile

import openpyxl
from django.test import TestCase

from .tests import CLIENT, LNV_ROWS, MUSO_ROWS, _lnv_file, _muso_file


class TwiceKeepBothAndEditTests(TestCase):
    def setUp(self):
        from django.contrib.auth import get_user_model
        from django.core.cache import cache
        cache.clear()
        self.client.force_login(get_user_model().objects.create_user("team@example.com", "team@example.com", "x"))
        self.tmp = tempfile.mkdtemp()
        _lnv_file(f"{self.tmp}/lnv.xlsx", LNV_ROWS)
        _muso_file(f"{self.tmp}/muso.xlsx", MUSO_ROWS)
        self.cid = self.client.post("/api/clients/", {"name": CLIENT}, content_type="application/json").json()["id"]
        self._post(f"/api/clients/{self.cid}/master/", f"{self.tmp}/lnv.xlsx")
        self._post(f"/api/clients/{self.cid}/clean/", f"{self.tmp}/muso.xlsx")

    def tearDown(self):
        from django.conf import settings
        shutil.rmtree(settings.MEDIA_ROOT, ignore_errors=True)
        shutil.rmtree(self.tmp, ignore_errors=True)

    def _post(self, url, path):
        with open(path, "rb") as fh:
            return self.client.post(url, {"file": fh})

    def step(self):
        return self.client.get(f"/api/clients/{self.cid}/steps/?step=1").json()["step"]

    def twice(self):
        return next(c for c in self.step()["cases"] if c["kind"] == "twice" and c["title"] == "Pyaar Ka Geet")

    def save(self, *items):
        res = self.client.post(f"/api/clients/{self.cid}/clean/decisions/", {"items": list(items), "quiet": True}, content_type="application/json")
        self.assertEqual(res.status_code, 200, res.content[:300])

    def titles(self):
        wb = openpyxl.load_workbook(io.BytesIO(self.client.get(f"/api/clients/{self.cid}/steps/lnv/").content))
        rows = list(wb.worksheets[0].iter_rows(values_only=True))
        col = rows[0].index("Work*")
        return [r[col] for r in rows[1:]]

    def test_keep_both_rows(self):
        c = self.twice()
        self.assertEqual(sorted(r["row"] for r in c["lnv"]), [2, 3])
        self.save({"key": c["answer"]["key"], "choice": "different", "data": {"both": True}})
        c = self.twice()
        self.assertEqual((c["answer"]["choice"], c["answer"].get("both"), c["done"]), ("different", True, True))
        # "Different songs" has no both
        self.save({"key": c["answer"]["key"], "choice": "different"})
        self.assertNotIn("both", self.twice()["answer"])

    def test_a_value_corrected_on_a_twice_row(self):
        self.save({"key": "pick:3:Title", "choice": "custom", "data": {"value": "Pyaar Ka Geet (Reprise)"}})
        self.assertEqual(self.step()["picks"]["pick:3:Title"], "Pyaar Ka Geet (Reprise)")
        self.assertIn("Pyaar Ka Geet (Reprise)", self.titles())
        # put back: the LNV's own again
        self.save({"key": "pick:3:Title", "choice": None})
        self.assertNotIn("pick:3:Title", self.step()["picks"])
