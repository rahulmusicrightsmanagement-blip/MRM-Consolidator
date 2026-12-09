"""v2.5.11 – step 2's Duration row (minutes:seconds on screen, HH:MM:SS in the LNV), the Publisher of the new rows from
Muso (it was left blank), and the completed songs / versions the step page tells the client list."""
from django.test import SimpleTestCase

from .engine import dataclean
from .engine.normalize import duration_hms, duration_mmss
from .tests_v17 import MUSO, Base

DUR = "Duration(HH:MM:SS)"


class DurationTextTests(SimpleTestCase):
    def test_minutes_seconds_and_the_lnvs_form(self):
        for raw, mmss, hms in (("4:21", "04:21", "00:04:21"), ("04:21", "04:21", "00:04:21"), ("00:04:21", "04:21", "00:04:21"),
                               ("1:02:03", "62:03", "01:02:03"), ("75:00", "75:00", "01:15:00"),
                               # an LNV that wrote minutes:seconds as hours: a 4 h song is 4:06
                               ("04:06:00", "04:06", "00:04:06"),
                               ("", "", ""), ("N/A", "", ""), ("4:61", "", ""), ("abc", "", "")):
            self.assertEqual((duration_mmss(raw), duration_hms(raw)), (mmss, hms), raw)

    def test_a_muso_correction_is_mm_ss(self):
        self.assertEqual(dataclean.edit_value("Duration", "3:05"), "03:05")
        self.assertEqual(dataclean.edit_value("Duration", ""), "")
        with self.assertRaises(ValueError):
            dataclean.edit_value("Duration", "three minutes")


class DurationTests(Base):
    def lofi(self):
        return next(r for r in self.case("Pyaar Ka Geet")["muso"] if r["fields"]["Title"] == "Pyaar Ka Geet - Lofi Flip")

    def test_step_2_shows_both_sides_in_minutes_seconds(self):
        c = self.case("Pyaar Ka Geet")
        self.assertEqual(c["muso"][0]["fields"]["Duration"], "04:21")
        self.assertEqual(c["lnv"][0]["fields"]["Duration"], "")   # the LNV has none

    def test_a_blank_lnv_duration_gets_musos(self):
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}})
        self.assertEqual(self.lnv_row("Pyaar Ka Geet")[DUR], "00:04:21")

    def test_typed_on_the_lnv_row_or_left_blank(self):
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}},
                  {"key": "pick:2:Duration", "choice": "custom", "data": {"value": ["05:07"]}})
        rows, changes = self.sheet()
        self.assertEqual(next(r for r in rows if r["Work*"] == "Pyaar Ka Geet")[DUR], "00:05:07")
        self.assertTrue(any("Duration changed" in c for c in changes))
        # left blank on purpose: Muso's does not fill it again
        self.save({"key": "pick:2:Duration", "choice": "blank", "data": {"value": []}})
        self.assertFalse(self.lnv_row("Pyaar Ka Geet")[DUR])

    def test_musos_duration_corrected_goes_on_its_new_row(self):
        lofi = self.lofi()
        self.save({"key": f"muso:{lofi['id']}:Duration", "choice": "set", "data": {"value": "2:58"}})
        self.assertEqual(self.lofi()["fields"]["Duration"], "02:58")
        self.save({"key": "muso:1:Duration", "choice": "set", "data": {"value": "long"}}, status=400)
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}},
                  {"key": f"class:m{lofi['id']}", "choice": "version", "data": {"at": 2, "type": "Lofi"}})
        self.assertEqual(self.lnv_row("Pyaar Ka Geet - Lofi Flip")[DUR], "00:02:58")


class NewRowPublisherTests(Base):
    """The new rows step 2 adds from Muso had no publisher in the download, though Muso (or the Original) has one."""
    muso = [m if m["title"] != "Pyaar Ka Geet - Lofi Flip" else {**m, "publisher": "Tips Industries Ltd, IPRS"} for m in MUSO]

    def put_lofi_in_other_version(self):
        lofi = next(r["id"] for r in self.case("Pyaar Ka Geet")["muso"] if r["fields"]["Title"] == "Pyaar Ka Geet - Lofi Flip")
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}}, {"key": f"class:m{lofi}", "choice": "version", "data": {"at": 2, "type": "Lofi"}})

    def test_a_version_gets_musos_publisher_a_society_left_out(self):
        self.put_lofi_in_other_version()
        new = self.lnv_row("Pyaar Ka Geet - Lofi Flip")
        self.assertEqual((new["Publisher Name 1"], new.get("Publisher Name 2")), ("Tips Industries Ltd", None))
        self.assertEqual(new["Duration(HH:MM:SS)"], "00:04:21")

    def test_a_song_added_as_new_gets_musos_publisher(self):   # (the app adds it by itself)
        self.assertEqual(self.lnv_row("Brand New Hit")["Publisher Name 1"], "Saregama India Ltd")


class OriginalPublisherTests(NewRowPublisherTests):
    muso = [m if m["title"] != "Pyaar Ka Geet - Lofi Flip" else {**m, "publisher": "IPRS"} for m in MUSO]

    def test_a_version_muso_credits_no_publisher_takes_its_originals(self):
        self.put_lofi_in_other_version()
        rows, changes = self.sheet()
        new = next(r for r in rows if r["Work*"] == "Pyaar Ka Geet - Lofi Flip")
        self.assertEqual(new["Publisher Name 1"], "Saregama")
        self.assertTrue(any("Publisher filled" in c and "Original" in c for c in changes))

    def test_a_version_gets_musos_publisher_a_society_left_out(self):   # (Muso has none here)
        pass


class CompletedCountTests(Base):
    def test_the_step_page_tells_the_client_list(self):
        self.assertIsNone(self.step().get("completed_count"))
        self.assertIsNone(self.client.get(f"/api/clients/{self.cid}/").json()["journey"]["completed"])
        self.assertEqual(self.send("progress/", {"completed": {"songs": 5, "versions": 20}}), {"completed": {"songs": 5, "versions": 20}})
        self.assertEqual(self.client.get(f"/api/clients/{self.cid}/").json()["journey"]["completed"], {"songs": 5, "versions": 20})
        row = next(c for c in self.client.get("/api/clients/").json()["clients"] if c["id"] == self.cid)
        self.assertEqual(row["journey"]["completed"], {"songs": 5, "versions": 20})
        # building the step keeps it (and tells the page what the server has)
        self.assertEqual(self.step()["completed_count"], {"songs": 5, "versions": 20})
        self.assertEqual(self.client.get(f"/api/clients/{self.cid}/").json()["journey"]["completed"], {"songs": 5, "versions": 20})

    def test_only_two_numbers(self):
        for body in ({}, {"completed": {"songs": 1}}, {"completed": {"songs": "1", "versions": 2}}, {"completed": {"songs": -1, "versions": 2}},
                     {"completed": {"songs": True, "versions": 2}}, {"completed": [1, 2]}):
            self.send("progress/", body, status=400)
        self.assertEqual(self.client.get(f"/api/clients/{self.cid}/progress/").status_code, 405)
