"""v2.2.1 – the kinds of version are one list for every user (the app's own and the ones added, each name once), a kind
added is accepted with Other version; the main version on no LNV row of its own is put in a section like a version –
in Original with no LNV row there it is the song's new row (ORI, no version of another row)."""
from .tests_v17 import MUSO, Base
from .tests_v18 import TWICE


class KindListTests(Base):
    lnv = TWICE

    def kinds(self, name=None, status=200):
        res = self.client.post("/api/version-kinds/", {"name": name}, content_type="application/json") if name is not None \
            else self.client.get("/api/version-kinds/")
        self.assertEqual(res.status_code, status, res.content[:300])
        return res.json()

    def test_a_kind_added_is_there_once_for_everyone(self):
        own = [k["name"] for k in self.kinds()["kinds"]]
        self.assertIn("Lofi", own)
        added = self.kinds("  Bhajan   version ")["kinds"]
        self.assertEqual([k for k in added if not k["own"]][0]["name"], "Bhajan version")
        self.assertEqual([k for k in added if not k["own"]][0]["by"], "Asha")
        # never twice – whatever the case or spaces; the app's own neither
        self.assertIn("in the list already", self.kinds("bhajan VERSION", status=400)["error"])
        self.assertIn("in the list already", self.kinds("lofi", status=400)["error"])
        self.kinds("", status=400)
        self.kinds("x" * 61, status=400)
        # the step brings the added ones
        self.assertEqual(self.step()["version_kinds"], ["Bhajan version"])

    def test_an_added_kind_goes_with_other_version(self):
        self.save({"key": "class:10", "choice": "version", "data": {"at": 2, "type": "Qawwali"}}, status=400)
        self.kinds("Qawwali")
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}},
                  {"key": "class:10", "choice": "version", "data": {"at": 2, "type": "Qawwali"}})
        self.assertEqual(self.step()["class_type"], {"class:10": "Qawwali"})
        rows, _ = self.sheet()
        at = {r["Row in the uploaded LNV"]: r["Checked as"] for r in rows if r["Row in the uploaded LNV"]}
        self.assertEqual(at[10], "Other version · Qawwali")


class MainVersionSectionTests(Base):
    # "Neend Na Aaye": an older recording (1985, ISRC …32) the LNV lacks – the main version; LNV row 4 is the 1992 one
    muso = MUSO + [dict(title="Neend Na Aaye", album="Film D Old", isrc="INAA19000032", lyricist="Sameer", date="1985-01-01")]

    def main_id(self):
        c = next(c for c in self.step()["cases"] if c["title"] == "Neend Na Aaye" and c["kind"] not in ("twice", "names"))
        return next(r["id"] for r in c["muso"] if "INAA19000032" in (r["fields"].get("ISRC") or []))

    def rows_with(self, isrc, rows=None):
        return [r for r in (rows or self.sheet()[0]) if isrc in str(r.get("ISRC") or "")]

    def test_in_original_it_is_the_song_new_row(self):
        mid = self.main_id()
        self.save({"key": f"class:m{mid}", "choice": "exact", "data": {"at": 1}}, {"key": "class:4", "choice": "version", "data": {"at": 2}})
        rows, changes = self.sheet()
        new = self.rows_with("INAA19000032", rows)
        self.assertEqual(len(new), 1, [(r["Work*"], r["Row in the uploaded LNV"], r["ISRC"], r["Checked as"], r.get("Original Work")) for r in rows if "Neend" in r["Work*"]])
        self.assertEqual(new[0]["Checked as"], "Original")
        self.assertEqual(new[0]["Work*"], "Neend Na Aaye")
        self.assertFalse(new[0].get("Original Work"))   # the song itself – no version of another row
        self.assertTrue(any("main version, put in Original" in c for c in changes))

    def test_merged_into_an_original_row_or_deleted_it_gets_no_row(self):
        mid = self.main_id()
        self.save({"key": "class:4", "choice": "exact", "data": {"at": 1}}, {"key": f"class:m{mid}", "choice": "exact", "data": {"at": 2}})
        rows, _ = self.sheet()
        self.assertEqual(self.rows_with("INAA19000032", rows), [r for r in rows if r["Row in the uploaded LNV"] == 4 and "INAA19000032" in str(r["ISRC"])])
        self.save({"key": f"class:m{mid}", "choice": "deleted"})
        self.assertEqual([r for r in self.rows_with("INAA19000032") if not r["Row in the uploaded LNV"]], [])


# ---------------------------------------------------------------- the LNV Final Format (Docs/LNV Final Format.xlsx)

import io   # noqa: E402

import openpyxl   # noqa: E402
from openpyxl.styles import PatternFill   # noqa: E402
from openpyxl.utils import get_column_letter   # noqa: E402

from .engine.export import LNV_FORMAT   # noqa: E402
from .tests_v17 import HEAD, LNV   # noqa: E402


class FinalFormatTests(Base):
    """Every downloaded LNV has the format's columns in its order – 'Orginal Title' and 'Track version' after Movie Name –
    and the app's own columns on the MRM details sheet, line by line beside its rows."""
    lnv = TWICE

    def wb(self, query="?stage=1&rows=all"):
        return openpyxl.load_workbook(io.BytesIO(self.book(query)))

    def test_the_columns_are_the_format(self):
        for q in ("?stage=1", "?stage=1&rows=all", "?stage=1&rows=all&order=album"):
            wb = self.wb(q)
            head = [c.value for c in wb.worksheets[0][1]]
            self.assertEqual(head, LNV_FORMAT, q)
            self.assertEqual(wb.sheetnames[-2:], ["MRM details", "MRM changes"])
        # v2.5.9: the Alternate Movie Name right after Movie Name, then Orginal Title and Track version
        m = head.index("Movie Name *")
        self.assertEqual((head.index("Alternate Movie Name"), head.index("Orginal Title"), head.index("Track version")), (m + 1, m + 2, m + 3))
        # the people's slots keep their columns: the composer's CAE right after the composer
        self.assertEqual(head[head.index("Composer Name 1") + 1], "Artist CAE 26")

    def test_original_and_other_version(self):
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}},
                  {"key": "class:10", "choice": "version", "data": {"at": 2, "type": "Male version"}})
        rows, _ = self.sheet(self.book("?stage=1"))
        got = {r["Row in the uploaded LNV"]: (r["Work*"], r["Orginal Title"], r["Track version"], r["Checked as"]) for r in rows if r["Work*"]}
        self.assertEqual(got, {2: ("Pyaar Ka Geet", "Pyaar Ka Geet", "Original", "Original"),
                               10: ("Pyaar Ka Geet - Male Version", "Pyaar Ka Geet", "Male version", "Other version · Male version")})
        # an other version saved with no kind (before v2.2): the kind its title says
        self.save({"key": "class:10", "choice": "version", "data": {"at": 2}})
        rows, _ = self.sheet(self.book("?stage=1"))
        self.assertEqual(next(r["Track version"] for r in rows if r["Row in the uploaded LNV"] == 10), "Male version")
        # every row: a row nobody checked has no Track version, its song's Original title all the same
        rows, _ = self.sheet()
        kuch = next(r for r in rows if r["Work*"] == "Kuch Aur Hi")
        self.assertEqual((kuch["Track version"], bool(kuch["Orginal Title"])), (None, True))

    def test_the_details_line_up_with_the_rows(self):
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}})
        wb = self.wb()
        main = [list(r) for r in wb.worksheets[0].iter_rows(values_only=True)]
        for line in list(wb["MRM details"].iter_rows(values_only=True))[1:]:
            self.assertEqual((main[line[0] - 1][0], main[line[0] - 1][1]), (line[1], line[2]))

    def test_links_formulas_and_looks_follow_their_columns(self):
        wb = openpyxl.load_workbook(f"{self.tmp}/lnv.xlsx")
        ws = wb.active
        lab, web, tube = (HEAD.index(h) + 1 for h in ("Label *", "Website1", "YouTube"))
        ws.cell(2, lab).value = "Saregama"
        ws.cell(2, tube).value = f"=UPPER({get_column_letter(lab)}2)"
        ws.cell(3, web).value = "https://example.com/dil"
        ws.cell(3, web).hyperlink = "https://example.com/dil"
        ws.cell(4, HEAD.index("ISWC") + 1).fill = PatternFill("solid", fgColor="FFC000")   # (a cell the app never writes)
        ws.column_dimensions[get_column_letter(lab)].width = 33
        ws.cell(1, len(HEAD) + 1).value = "Our Notes"
        ws.cell(6, len(HEAD) + 1).value = "keep me"
        ws.cell(1, len(HEAD) + 2).value = "Empty Column"
        wb.save(f"{self.tmp}/lnv2.xlsx")
        self.upload("master/", "lnv2.xlsx")
        content = self.book()
        out = openpyxl.load_workbook(io.BytesIO(content))
        ws = out.worksheets[0]
        head = [c.value for c in ws[1]]
        col = lambda h: head.index(h) + 1
        at = lambda title, film: next(r for r in range(2, ws.max_row + 1) if ws.cell(r, col("Work*")).value == title and ws.cell(r, col("Movie Name *")).value == film)
        L = get_column_letter(col("Label *"))
        pyaar, dil, neend = at(LNV[0]["title"], "Film A"), at("Dil Ki Baat", "Film B"), at("Neend Na Aaye", "Film D")
        self.assertEqual(ws.cell(pyaar, col("YouTube")).value, f"=UPPER({L}{pyaar})")   # the formula names the Label column still
        self.assertEqual(ws.cell(dil, col("Website1")).hyperlink.target, "https://example.com/dil")
        self.assertEqual(ws.cell(neend, col("ISWC")).fill.fgColor.rgb[-6:], "FFC000")
        self.assertEqual(ws.column_dimensions[L].width, 33)
        # a column of the LNV not in the format: kept at the end while it holds a value, said in the change list
        self.assertEqual(head[len(LNV_FORMAT):], ["Our Notes"])
        self.assertIn("keep me", [ws.cell(r, len(LNV_FORMAT) + 1).value for r in range(2, ws.max_row + 1)])
        self.assertTrue(any("Our Notes" in " ".join(str(x) for x in r if x) and "Column kept" in r for r in out["MRM changes"].iter_rows(values_only=True)))
        # every part is well formed, the filter and pane name columns that are there
        import xml.etree.ElementTree as ET
        import zipfile
        with zipfile.ZipFile(io.BytesIO(content)) as z:
            for n in z.namelist():
                if n.endswith((".xml", ".rels")):
                    ET.fromstring(z.read(n))


class FinalFormatVersionTests(Base):
    """A Muso version checked beside no LNV row: a new row – Track version its kind, Orginal Title the song's."""
    muso = MUSO + [dict(title="Saawan Ki Raat - Lofi", album="Lofi Nights", isrc="INAA19000044", lyricist="Javed Akhtar", date="2022-02-02")]

    def test_a_new_version_row(self):
        saawan = next(c for c in self.step()["cases"] if c["title"] == "Saawan Ki Raat" and c["kind"] not in ("twice", "names"))
        lofi = next(r for r in saawan["muso"] if r["fields"]["Title"] == "Saawan Ki Raat - Lofi")
        self.save({"key": f"class:m{lofi['id']}", "choice": "version", "data": {"at": 1, "type": "Lofi"}})
        rows, _ = self.sheet(self.book("?stage=1"))
        r = self.lnv_row("Saawan Ki Raat - Lofi", rows=rows)
        self.assertEqual((r["Orginal Title"], r["Track version"], r["VERSION\xa0 *"], r["Row in the uploaded LNV"]), ("Saawan Ki Raat", "Lofi", "MOD", None))
