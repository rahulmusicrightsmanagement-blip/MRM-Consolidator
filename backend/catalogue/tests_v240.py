"""v2.4.0 – a title chosen for one LNV row stays that row's (a recording beside several rows of its song never carries it
to the others), "the LNV's title" keeps each row's own; the Original keeps every link of the song; the stage 1 LNV's
preview has each cell's colour and says what the colours mean."""
import io

from .tests_v17 import LNV, Base
from .tests_v18 import TWICE


class RowTitleTests(Base):
    lnv = TWICE   # rows 2 and 10: 'Pyaar Ka Geet' and 'Pyaar Ka Geet - Male Version' – one recording beside both

    def titles(self):
        return {r["Row in the uploaded LNV"]: r["Work*"] for r in self.sheet()[0] if r["Row in the uploaded LNV"]}

    def test_a_title_typed_for_one_row_stays_on_it(self):
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}}, {"key": "class:10", "choice": "version", "data": {"at": 2, "type": "Male version"}},
                  {"key": "pick:10:Title", "choice": "custom", "data": {"value": "Pyaar Ka Geet (Male)"}})
        t = self.titles()
        self.assertEqual((t[2], t[10]), ("Pyaar Ka Geet", "Pyaar Ka Geet (Male)"))
        # the recording's title typed too: the other row takes it, the row's own typed one still wins on its row
        rid = next(r["id"] for c in self.step()["cases"] if c["title"] == "Pyaar Ka Geet" and c["kind"] not in ("twice", "names")
                   for r in c["muso"] if r.get("part") == "original")
        self.save({"key": f"title:{rid}", "choice": "custom", "data": {"value": "Pyaar Ka Geet (Film A)"}})
        t = self.titles()
        self.assertEqual((t[2], t[10]), ("Pyaar Ka Geet (Film A)", "Pyaar Ka Geet (Male)"))

    def test_the_lnv_title_is_each_rows_own(self):
        rid = next(r["id"] for c in self.step()["cases"] if c["title"] == "Pyaar Ka Geet" and c["kind"] not in ("twice", "names")
                   for r in c["muso"] if r.get("part") == "original")
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}}, {"key": "class:10", "choice": "version", "data": {"at": 2}},
                  {"key": f"title:{rid}", "choice": "lnv", "data": {"value": "Pyaar Ka Geet"}})
        t = self.titles()
        self.assertEqual((t[2], t[10]), ("Pyaar Ka Geet", "Pyaar Ka Geet - Male Version"))   # never the first row's title on both


class AllLinksTests(Base):
    """Row 9 'Has A Date': its LNV link is a Spotify track in Website1; Muso's recording has another one."""

    def links(self, row=9):
        r = next(r for r in self.sheet()[0] if r["Row in the uploaded LNV"] == row)
        return [r[h] for h in ("Website1", "Website2", "YouTube", "SPOTIFY ID") if r[h]]

    def test_the_original_keeps_every_link(self):
        before = self.links()
        self.save({"key": "class:9", "choice": "exact", "data": {"at": 1}})
        rows, changes = self.sheet()
        after = self.links()
        self.assertEqual(after[0], before[0])   # its own link stays where it is
        self.assertGreater(len(after), len(before))
        self.assertTrue(any("Links added" in c and "every link" in c for c in changes), changes)
        # a link chosen for the row: only that one
        self.save({"key": "pick:9:Link", "choice": "lnv", "data": {"value": before[0]}})
        self.assertEqual(self.links(), before)


class PreviewColourTests(Base):
    lnv = TWICE

    def test_each_cell_has_its_colour_and_the_colours_are_said(self):
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}}, {"key": "class:10", "choice": "version", "data": {"at": 2}},
                  {"key": "pick:2:Film / album", "choice": "custom", "data": {"value": "Film A (Typed)"}})
        p = self.client.get(f"/api/clients/{self.cid}/steps/lnv/?stage=1&preview=1").json()
        self.assertEqual([c["key"] for c in p["colours"]], ["app", "added", "twice", "dup", "own"])
        pyaar = next(r for r in p["rows"] if r["Work*"] == "Pyaar Ka Geet")
        self.assertEqual((pyaar["Movie Name *"], pyaar["marks"].get("Movie Name *")), ("Film A (Typed)", "app"))
        self.assertNotIn("Work*", pyaar["marks"])
        # the change list says what the colours mean, first
        self.assertTrue(self.sheet(self.client.get(f"/api/clients/{self.cid}/steps/lnv/?stage=1").content)[1][1].startswith("Colours"))
