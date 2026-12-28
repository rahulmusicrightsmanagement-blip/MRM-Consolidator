"""v3.7.0 – what the reviewer saves is what the LNV gets: only the names of the uploaded files take the IPI / CAE list's
name (PA) by themselves. And: an Other version kept with the Original's ISRC keeps it."""

from django.test import SimpleTestCase

from .engine import dataclean
from .tests import _ipi_file
from .tests_v17 import Base

PP, PA = "Lata Mangeshkar", "Lata Dinanath Mangeshkar"


class SavedNamesTests(Base):
    def setUp(self):
        super().setUp()
        _ipi_file(f"{self.tmp}/list.xlsx")
        with open(f"{self.tmp}/list.xlsx", "rb") as fh:
            self.assertEqual(self.client.post("/api/ipi/", {"file": fh}).status_code, 200)
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}})

    def rec(self, title):
        return next(r for r in self.case("Pyaar Ka Geet")["muso"] if r["fields"]["Title"] == title)

    def names(self, row, what):
        return [v for k, v in self.lnv_row(row).items() if str(k).strip().startswith(f"{what} Name ") and v]

    def test_a_name_saved_for_the_row_is_never_the_lists(self):
        # typed as Muso writes it: saved as "muso" by the versions before – still what the reviewer saved
        for choice in ("custom", "muso"):
            self.save({"key": "pick:2:Singer", "choice": choice, "data": {"value": [PP]}})
            self.assertEqual(self.names("Pyaar Ka Geet", "Singer"), [PP])

    def test_the_pa_name_taken_still_gets_its_ipi(self):
        self.save({"key": "pick:2:Singer", "choice": "muso", "data": {"value": [PA]}})
        row = list(self.lnv_row("Pyaar Ka Geet").items())
        at = next(i for i, (k, _) in enumerate(row) if str(k).strip() == "Singer Name 1")
        self.assertEqual((row[at][1], row[at + 1][1]), (PA, 333333331))

    def test_a_songs_typed_writer_on_a_versions_new_row(self):
        main = next(r for r in self.case("Pyaar Ka Geet")["muso"] if "INAA19000001" in r["fields"]["ISRC"])
        lofi = self.rec("Pyaar Ka Geet - Lofi Flip")
        self.save({"key": f"muso:{main['id']}:Lyricist", "choice": "set", "data": {"value": ["RKV"]}},
                  {"key": f"class:m{lofi['id']}", "choice": "version", "data": {"at": 2, "type": "Lofi"}})
        got = self.names("Pyaar Ka Geet - Lofi Flip", "Author")
        self.assertIn("RKV", got)
        self.assertNotIn("Ravi Kumar Verma", got)


class SameIsrcTests(SimpleTestCase):
    def test_a_version_kept_with_the_originals_isrc(self):
        rows = {"rows": [{"isrcs": ["A", "B"], "sheet": [7]}, {"isrcs": ["A", "C"], "sheet": [8]}]}
        got = dataclean.isrcs_once(rows, [], {2: ["A"]}, {}, {7: ["A"]})[0]["rows"]
        self.assertEqual([r["isrcs"] for r in got], [["A", "B"], ["C"]])
