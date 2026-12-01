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
