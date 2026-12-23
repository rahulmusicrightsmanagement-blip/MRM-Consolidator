"""v3.3.1 – a name the reviewer types is kept as typed. The IPI / CAE list turns the names of the uploaded files (LNV,
Muso, IPRS) into the member's real name (PA); for a name typed it only suggests (a suggestion taken is the PA name, with
its IPI). A name typed and not taken from the suggestions goes into the LNV as it was typed."""
import tempfile

from django.test import SimpleTestCase

from .engine import ipi
from .tests import _ipi_file
from .tests_v17 import Base

SINGER = "Singer Name 1 "   # (the LNV Final Format's name; its CAE the column after it)
LISTED = "Lata Dinanath Mangeshkar"   # the PA name of 'LATA MANGESHKAR' (PP) in the test list


class TypedNamesIndexTests(SimpleTestCase):
    def setUp(self):
        with tempfile.TemporaryDirectory() as tmp:
            _ipi_file(f"{tmp}/list.xlsx")
            self.index = ipi.Index(ipi.parse(f"{tmp}/list.xlsx"), 1)

    def test_a_typed_name_is_kept(self):
        names = ["Lata Mangeshkar", "RKV"]
        # from a file: the member's PA name
        self.assertEqual(self.index.names(names)[0], [LISTED, "Ravi Kumar Verma"])
        # typed: as typed – the PP gets no IPI (it is not the name the list's IPI is for)
        new, ids, _ = self.index.names(names, keep=[ipi.typed_key("lata  mangeshkar")])
        self.assertEqual((new, ids), (["Lata Mangeshkar", "Ravi Kumar Verma"], ["", "00111111111"]))

    def test_a_suggestion_taken_gets_its_ipi(self):
        new, ids, _ = self.index.names([LISTED], keep=[ipi.typed_key(LISTED)])
        self.assertEqual((new, ids), ([LISTED], ["00333333331"]))


class TypedNamesTests(Base):
    def setUp(self):
        super().setUp()
        _ipi_file(f"{self.tmp}/list.xlsx")
        with open(f"{self.tmp}/list.xlsx", "rb") as fh:
            self.assertEqual(self.client.post("/api/ipi/", {"file": fh}).status_code, 200)
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}})

    def pyaar(self):
        return next(r for r in self.case("Pyaar Ka Geet")["muso"] if "INAA19000001" in r["fields"]["ISRC"])

    def singer(self, title="Pyaar Ka Geet"):
        row = list(self.lnv_row(title).items())
        at = [k for k, _ in row].index(SINGER)
        return row[at][1], row[at + 1][1]

    def test_a_name_from_the_file_is_the_lists(self):
        self.assertEqual(self.pyaar()["ipi"]["Singer"]["names"], [LISTED])
        self.assertEqual(self.singer(), (LISTED, 333333331))

    def test_a_name_typed_in_musos_data_stays_as_typed(self):
        self.save({"key": f"muso:{self.pyaar()['id']}:Singer", "choice": "set", "data": {"value": ["Lata Mangeshkar"]}})
        rec = self.pyaar()
        self.assertEqual(rec["fields"]["Singer"], ["Lata Mangeshkar"])
        self.assertNotIn("Singer", rec.get("ipi") or {})   # the screen shows it as typed, not the list's name
        self.assertEqual(self.singer()[0], "Lata Mangeshkar")
        # its other names are still the list's
        self.assertEqual(self.lnv_row("Pyaar Ka Geet")["Author Name 1"], "Anand Bakshi")

    def test_a_name_typed_for_the_lnv_stays_as_typed(self):
        self.save({"key": "pick:2:Singer", "choice": "custom", "data": {"value": ["Lata Mangeshkar", "Reshma"]}})
        self.assertEqual(self.singer(), ("Lata Mangeshkar", None))   # (a PP typed: no IPI)

    def test_a_suggestion_taken_is_the_pa_name_with_its_ipi(self):
        self.save({"key": "pick:2:Singer", "choice": "custom", "data": {"value": [LISTED]}})
        self.assertEqual(self.singer(), (LISTED, 333333331))

    def test_a_version_row_keeps_the_name_typed(self):
        lofi = next(r for r in self.case("Pyaar Ka Geet")["muso"] if r["fields"]["Title"] == "Pyaar Ka Geet - Lofi Flip")
        self.save({"key": f"muso:{lofi['id']}:Singer", "choice": "set", "data": {"value": ["Lata Mangeshkar"]}},
                  {"key": f"class:m{lofi['id']}", "choice": "version", "data": {"at": 2, "type": "Lofi"}})
        self.assertEqual(self.singer("Pyaar Ka Geet - Lofi Flip")[0], "Lata Mangeshkar")
        self.assertEqual(self.singer()[0], LISTED)   # the row the file's name fills: the list's
