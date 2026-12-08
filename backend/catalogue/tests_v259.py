"""v2.5.9 – step 2's Alternate Film / album and the new rows' alternates. An LNV row in Original or Other version gets the
film / album names it does not keep (its own, its recordings', the rows merged into the Original) in the LNV Final
Format's new "Alternate Movie Name" column, right after "Movie Name *", unless one is chosen for it
("pick:<row>:Alternate Film / album"). A recording beside no LNV row that gets a row of its own (Other version, or the
song's new row in Original) has its Alternate title and Alternate Film / album chosen for it ("tag:m<id>:<field>")."""
import io

import openpyxl
from django.test import SimpleTestCase

from .engine import export
from .engine.dataclean import film_core, other_films, same_film
from .tests_v17 import HEAD, LNV, MUSO, Base, lnv_file
from .tests_v18 import TWICE

ALT = "Alternate Movie Name"


class FilmNameTests(SimpleTestCase):
    def test_a_film_is_compared_without_its_brackets_and_dash_part(self):
        self.assertEqual(film_core("Ghulami (Original Motion Picture Soundtrack)"), "Ghulami")
        self.assertEqual(film_core("Aashiqui 2 - Deluxe Edition"), "Aashiqui 2")
        self.assertEqual(film_core("(Bonus)"), "(Bonus)")   # nothing left: the name itself
        self.assertTrue(same_film("Film H", "FILM H (Original Motion Picture Soundtrack)"))
        self.assertTrue(same_film("Dil Se", "Dil-Se [Remastered]"))
        self.assertFalse(same_film("Film H", "Golden Hits"))

    def test_other_films(self):
        self.assertEqual(other_films("Film A", "Film A", "", "Golden Hits", "golden hits (Vol 1)", "Film Q | Film A"), ["Golden Hits", "Film Q"])
        self.assertEqual(other_films("", "Film A"), ["Film A"])   # the film left blank: the LNV's is the other one

    def test_the_format_has_the_column_after_movie_name(self):
        i = export.LNV_FORMAT.index("Movie Name *")
        self.assertEqual(export.LNV_FORMAT[i + 1], ALT)
        self.assertEqual(export.LNV_FORMAT.count(ALT), 1)
        self.assertEqual(len(export.LNV_FORMAT), 1401)


class AltFilmBase(Base):
    def head(self, content=None):
        wb = openpyxl.load_workbook(io.BytesIO(content or self.book()))
        return [c.value for c in wb.worksheets[0][1]]

    def row(self, n, rows=None):
        return next(r for r in (rows or self.sheet()[0]) if r["Row in the uploaded LNV"] == n)

    def rec_id(self, title, song):
        return next(r["id"] for r in self.case(song)["muso"] if r["fields"]["Title"] == title)


class LnvRowTests(AltFilmBase):
    # row 9 "Has A Date" (Film H): Muso has it on a compilation
    muso = [m if m["title"] != "Has A Date" else {**m, "album": "Golden Hits Vol 1"} for m in MUSO]

    def test_every_download_has_the_column_in_its_place(self):
        for q in ("?stage=1", "?stage=1&rows=all", "?stage=1&rows=all&order=album"):
            head = self.head(self.book(q))
            self.assertEqual(head[:len(export.LNV_FORMAT)], export.LNV_FORMAT, q)
        p = self.client.get(f"/api/clients/{self.cid}/steps/lnv/?stage=1&rows=all&preview=1").json()
        self.assertEqual(p["columns"][p["columns"].index("Movie Name *") + 1], ALT)

    def test_step_2_has_the_lnv_rows_field(self):
        self.assertEqual(self.case("Has A Date")["lnv"][0]["fields"]["Alternate Film / album"], "")

    def test_the_film_not_kept_fills_it_once_the_row_is_in_a_section(self):
        self.assertFalse(self.row(9)[ALT])   # to check: nothing by itself
        self.save({"key": "class:9", "choice": "exact"})
        rows, changes = self.sheet()
        r = self.row(9, rows)
        self.assertEqual((r["Movie Name *"], r[ALT]), ("Film H", "Golden Hits Vol 1"))
        self.assertTrue(any("Alternate Film / album" in c and "Golden Hits Vol 1" in c for c in changes))
        self.assertFalse(self.row(2, rows)[ALT])   # Muso's album is the LNV's film: nothing
        # Muso's album kept: the LNV's film is the other one
        self.save({"key": "pick:9:Film / album", "choice": "muso", "data": {"value": ["Golden Hits Vol 1"]}})
        r = self.row(9)
        self.assertEqual((r["Movie Name *"], r[ALT]), ("Golden Hits Vol 1", "Film H"))
        # in Other version too
        self.save({"key": "class:9", "choice": "version", "data": {"type": "Remix"}}, {"key": "pick:9:Film / album", "choice": None})
        self.assertEqual(self.row(9)[ALT], "Golden Hits Vol 1")

    def test_typed_or_left_blank(self):
        self.save({"key": "class:9", "choice": "exact"},
                  {"key": "pick:9:Alternate Film / album", "choice": "custom", "data": {"value": ["Film H Reloaded"]}})
        rows, changes = self.sheet()
        self.assertEqual(self.row(9, rows)[ALT], "Film H Reloaded")
        self.assertTrue(any("Alternate Film / album changed" in c and "Film H Reloaded" in c for c in changes))
        self.save({"key": "pick:9:Alternate Film / album", "choice": "blank", "data": {"value": []}})
        self.assertFalse(self.row(9)[ALT])
        self.save({"key": "pick:9:Alternate Film / album", "choice": None})
        self.assertEqual(self.row(9)[ALT], "Golden Hits Vol 1")

    def test_a_bracket_or_dash_part_is_the_same_film(self):
        self.save({"key": "class:2", "choice": "exact"})
        self.assertFalse(self.row(2)[ALT])


class SameFilmTests(AltFilmBase):
    muso = [m if m["title"] != "Has A Date" else {**m, "album": "Film H (Original Motion Picture Soundtrack)"} for m in MUSO]

    def test_the_soundtrack_is_the_film(self):
        self.save({"key": "class:9", "choice": "exact"})
        self.assertFalse(self.row(9)[ALT])


class OriginalMergeTests(AltFilmBase):
    lnv = TWICE   # rows 2, 10, 11: one ISRC – row 11 "Kuch Aur Hi" on Film Q

    def test_the_rows_merged_into_the_original_bring_their_films(self):
        c = next(c for c in self.step()["cases"] if c["title"] == "Pyaar Ka Geet" and c["kind"] not in ("twice", "names") and c["answer"].get("rows"))
        self.save({"key": f"link:{c['answer']['song']}", "choice": "same", "data": {"rows": [2, 10, 11]}},
                  {"key": "class:2", "choice": "exact", "data": {"at": 1}}, {"key": "class:11", "choice": "exact", "data": {"at": 2}})
        rows, _ = self.sheet()
        self.assertNotIn(11, [r["Row in the uploaded LNV"] for r in rows])
        self.assertEqual(self.row(2, rows)[ALT], "Film Q")


class ReuploadTests(AltFilmBase):
    """A downloaded LNV uploaded again: its Alternate Movie Name is the row's own."""

    def setUp(self):
        super().setUp()
        lnv_file(f"{self.tmp}/again.xlsx", [r if r["title"] != "Has A Date" else r for r in LNV], HEAD + [ALT])
        wb = openpyxl.load_workbook(f"{self.tmp}/again.xlsx")
        wb.active.cell(9, len(HEAD) + 1).value = "Film H Old"
        wb.save(f"{self.tmp}/again.xlsx")
        self.upload("master/", "again.xlsx")

    def test_the_lnvs_own_value_is_read_and_kept(self):
        self.assertEqual(self.case("Has A Date")["lnv"][0]["fields"]["Alternate Film / album"], "Film H Old")
        self.save({"key": "class:9", "choice": "exact"})
        self.assertEqual(self.row(9)[ALT], "Film H Old")   # Muso's album is the LNV's film: nothing joins it


class NewRowTests(AltFilmBase):
    muso = MUSO + [dict(title="Pyaar Ka Geet - Reprise", album="Reprise Sessions", isrc="INAA19000004", lyricist="Anand Bakshi", date="2022-01-01")]

    def test_a_version_beside_no_lnv_row_gets_what_is_typed_for_it(self):
        lofi = self.rec_id("Pyaar Ka Geet - Lofi Flip", "Pyaar Ka Geet")
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}}, {"key": f"class:m{lofi}", "choice": "version", "data": {"at": 2, "type": "Lofi"}})
        new = self.lnv_row("Pyaar Ka Geet - Lofi Flip")
        self.assertEqual((new["Alternate Work"], new["Movie Name *"], new[ALT]), (None, "Lofi Hits", None))
        self.save({"key": f"tag:m{lofi}:Alternate title", "choice": "set", "data": {"value": "Pyaar Lofi"}},
                  {"key": f"tag:m{lofi}:Alternate Film / album", "choice": "set", "data": {"value": "Chill Beats | Lofi Vol 2"}})
        self.assertEqual(self.step()["tags"][f"tag:m{lofi}:Alternate Film / album"], "Chill Beats | Lofi Vol 2")
        for q in ("?stage=1", "?stage=1&rows=all&order=album"):
            new = self.lnv_row("Pyaar Ka Geet - Lofi Flip", rows=self.sheet(self.book(q))[0])
            self.assertEqual((new["Alternate Work"], new[ALT]), ("Pyaar Lofi", "Chill Beats | Lofi Vol 2"), q)
        p = self.client.get(f"/api/clients/{self.cid}/steps/lnv/?stage=1&rows=all&preview=1").json()
        x = next(x for x in p["rows"] if x["Work*"] == "Pyaar Ka Geet - Lofi Flip")
        self.assertEqual((x["Alternate Work"], x[ALT]), ("Pyaar Lofi", "Chill Beats | Lofi Vol 2"))
        # taken back: none again
        self.save({"key": f"tag:m{lofi}:Alternate title", "choice": None}, {"key": f"tag:m{lofi}:Alternate Film / album", "choice": None})
        new = self.lnv_row("Pyaar Ka Geet - Lofi Flip")
        self.assertEqual((new["Alternate Work"], new[ALT]), (None, None))

    def test_the_songs_new_row_in_original_gets_the_merged_ones_unless_typed(self):
        lofi = self.rec_id("Pyaar Ka Geet - Lofi Flip", "Pyaar Ka Geet")
        rep = self.rec_id("Pyaar Ka Geet - Reprise", "Pyaar Ka Geet")
        # no LNV row in Original: the first recording put there is the row, the other one merged into it
        self.save({"key": f"class:m{rep}", "choice": "exact", "data": {"at": 1}}, {"key": f"class:m{lofi}", "choice": "exact", "data": {"at": 2}})
        lead = self.lnv_row("Pyaar Ka Geet - Reprise")
        self.assertEqual((lead["Movie Name *"], lead["Alternate Work"], lead[ALT]), ("Reprise Sessions", "Pyaar Ka Geet - Lofi Flip", "Lofi Hits"))
        # typed – or left blank – for it
        self.save({"key": f"tag:m{rep}:Alternate Film / album", "choice": "set", "data": {"value": "Typed Film"}},
                  {"key": f"tag:m{rep}:Alternate title", "choice": "set", "data": {"value": ""}})
        lead = self.lnv_row("Pyaar Ka Geet - Reprise")
        self.assertEqual((lead["Alternate Work"], lead[ALT]), (None, "Typed Film"))

    def test_what_a_new_rows_alternate_can_be(self):
        lofi = self.rec_id("Pyaar Ka Geet - Lofi Flip", "Pyaar Ka Geet")
        self.save({"key": f"tag:m{lofi}:Alternate title", "choice": "set", "data": {"value": "A long name " * 8}})   # not a 60-letter detail
        self.save({"key": f"tag:m{lofi}:Bogus", "choice": "set", "data": {"value": "x"}}, status=400)
        self.save({"key": "tag:m12x:Alternate title", "choice": "set", "data": {"value": "x"}}, status=400)
        self.save({"key": f"tag:m{lofi}:Language", "choice": "set", "data": {"value": "x" * 61}}, status=400)   # a detail still is
