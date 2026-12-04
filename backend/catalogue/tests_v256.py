"""v2.5.6 – step 2's song details: Language, Type of Work, Work type. An LNV row keeps its own unless one is picked
("pick:<row>:<field>"); a recording beside no LNV row names its Original's unless one is picked for it
("tag:m<id>:<field>"); the lists are the app's own and the values reviewers added, one list each for every user. Every
stage 1 download (every filter, every order, its preview) has them in the LNV Final Format's columns."""
import openpyxl
from django.contrib.auth import get_user_model
from django.test import Client as Browser
from django.test import SimpleTestCase

from . import songlists
from .engine import review
from .tests_v17 import HEAD, LNV, MUSO, Base, lnv_file

LANG, TOW, WT = "Language *", "Type of Work *", "Work Type\xa0 *"   # the LNV Final Format's headers, as written
# the LNV's own spellings (as the samples have them): row 2 Pyaar Ka Geet, row 4 Neend Na Aaye
TAGS = {2: ("HINDI", "FILM SONG", "Vocal"), 4: ("Tamil", "Album Songs", "")}


def tagged_lnv(path, rows, tags=TAGS):
    head = HEAD + ["Language *", "Type of Work *", "Work Type\xa0 *"]
    lnv_file(path, rows, head)
    wb = openpyxl.load_workbook(path)
    ws = wb.active
    for row, values in tags.items():
        for k, v in enumerate(values):
            ws.cell(row, len(HEAD) + 1 + k).value = v or None
    wb.save(path)


class TagBase(Base):
    muso = MUSO
    lnv_tags = TAGS

    def setUp(self):
        super().setUp()
        tagged_lnv(f"{self.tmp}/tagged.xlsx", LNV, self.lnv_tags)
        self.upload("master/", "tagged.xlsx")   # the LNV with its Language, Type of Work and Work Type columns

    def row(self, n, rows=None):
        return next(r for r in (rows or self.sheet()[0]) if r["Row in the uploaded LNV"] == n)

    def tags(self, r):
        return (r[LANG] or "", r[TOW] or "", r[WT] or "")

    def rec_id(self, title, song="Pyaar Ka Geet"):
        return next(r["id"] for r in self.case(song)["muso"] if r["fields"]["Title"] == title)


class LnvRowTagTests(TagBase):
    def test_the_lnv_rows_own_details_reach_step_2(self):
        rows = {r["row"]: r["fields"] for r in self.case("Pyaar Ka Geet")["lnv"]}
        self.assertEqual((rows[2]["Language"], rows[2]["Type of Work"], rows[2]["Work type"]), TAGS[2])
        self.assertEqual(self.step()["tags"], {})
        lists = self.step()["song_lists"]
        self.assertEqual(sorted(lists), ["Language", "Type of Work", "Work type"])

    def test_nothing_picked_the_file_keeps_its_own(self):
        rows, _ = self.sheet()
        self.assertEqual(self.tags(self.row(2, rows)), TAGS[2])
        self.assertEqual(self.tags(self.row(4, rows)), TAGS[4])

    def test_a_value_picked_on_an_lnv_row_is_in_every_download(self):
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}}, {"key": "class:4", "choice": "exact", "data": {"at": 2}},
                  {"key": "pick:2:Language", "choice": "custom", "data": {"value": ["Punjabi"]}},
                  {"key": "pick:2:Type of Work", "choice": "custom", "data": {"value": ["Film BGM"]}},
                  {"key": "pick:2:Work type", "choice": "custom", "data": {"value": ["Instrumental"]}})
        family = next(c["family"] for c in self.step()["cases"] if c["title"] == "Pyaar Ka Geet" and c.get("family"))
        self.save({"key": f"complete:{family}", "choice": "yes"})
        for q in ("?stage=1", "?stage=1&rows=all", "?stage=1&rows=all&order=album", "?stage=1&rows=completed", "?stage=1&rows=checked&order=album"):
            rows, changes = self.sheet(self.book(q))
            self.assertEqual(self.tags(self.row(2, rows)), ("Punjabi", "Film BGM", "Instrumental"), q)
            if q != "?stage=1&rows=completed":   # (Neend Na Aaye is checked, not completed)
                self.assertEqual(self.tags(self.row(4, rows)), TAGS[4], q)   # another row: its own, untouched
            self.assertTrue(any("Language changed" in c and "HINDI → Punjabi" in c for c in changes), q)
            # the preview is the file
            p = self.client.get(f"/api/clients/{self.cid}/steps/lnv/{q}&preview=1").json()
            self.assertEqual([c for c in p["columns"] if c in (LANG, TOW, "Work Type *")], [LANG, "Work Type *", TOW])
            x = next(x for x in p["rows"] if x["Work*"] == "Pyaar Ka Geet")
            self.assertEqual((x[LANG], x[TOW], x["Work Type *"]), ("Punjabi", "Film BGM", "Instrumental"), q)
            self.assertEqual(x["marks"].get(LANG), "app")   # pale yellow: picked in the app

    def test_left_blank_then_back_to_the_lnvs(self):
        self.save({"key": "class:2", "choice": "exact"}, {"key": "pick:2:Language", "choice": "blank", "data": {"value": []}})
        self.assertEqual(self.tags(self.row(2)), ("", "FILM SONG", "Vocal"))
        self.save({"key": "pick:2:Language", "choice": None})
        self.assertEqual(self.tags(self.row(2)), TAGS[2])


class VersionTagTests(TagBase):
    def test_a_version_beside_no_lnv_row_names_the_originals_unless_its_own_is_picked(self):
        lofi = self.rec_id("Pyaar Ka Geet - Lofi Flip")
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}}, {"key": f"class:m{lofi}", "choice": "version", "data": {"at": 2, "type": "Lofi"}})
        new = self.lnv_row("Pyaar Ka Geet - Lofi Flip")
        self.assertEqual(self.tags(new), TAGS[2])   # the Original's own (LNV row 2)
        # the Original's picked: the version follows it
        self.save({"key": "pick:2:Language", "choice": "custom", "data": {"value": ["Punjabi"]}},
                  {"key": "pick:2:Work type", "choice": "custom", "data": {"value": ["Vocals"]}})
        self.assertEqual(self.tags(self.lnv_row("Pyaar Ka Geet - Lofi Flip")), ("Punjabi", "FILM SONG", "Vocals"))
        # its own picked: they win on its row – a blank one stays blank
        self.save({"key": f"tag:m{lofi}:Language", "choice": "set", "data": {"value": "English"}},
                  {"key": f"tag:m{lofi}:Type of Work", "choice": "set", "data": {"value": "Album Song"}},
                  {"key": f"tag:m{lofi}:Work type", "choice": "set", "data": {"value": ""}})
        self.assertEqual(self.step()["tags"], {f"tag:m{lofi}:Language": "English", f"tag:m{lofi}:Type of Work": "Album Song", f"tag:m{lofi}:Work type": ""})
        for q in ("?stage=1", "?stage=1&rows=all&order=album"):
            rows, _ = self.sheet(self.book(q))
            self.assertEqual(self.tags(self.lnv_row("Pyaar Ka Geet - Lofi Flip", rows=rows)), ("English", "Album Song", ""), q)
            self.assertEqual(self.tags(self.row(2, rows)), ("Punjabi", "FILM SONG", "Vocals"), q)   # the Original keeps its own
        # taken back: the Original's again
        self.save({"key": f"tag:m{lofi}:Language", "choice": None})
        self.assertEqual(self.lnv_row("Pyaar Ka Geet - Lofi Flip")[LANG], "Punjabi")


class MainVersionTagTests(TagBase):
    # "Neend Na Aaye": an older recording the LNV lacks – the main version; put in Original it is the song's new row
    muso = MUSO + [dict(title="Neend Na Aaye", album="Film D Old", isrc="INAA19000032", lyricist="Sameer", date="1985-01-01")]

    def test_the_main_version_as_the_new_original_row_gets_what_is_picked_for_it(self):
        c = self.case("Neend Na Aaye")
        mid = next(r["id"] for r in c["muso"] if "INAA19000032" in (r["fields"].get("ISRC") or []))
        self.save({"key": f"class:m{mid}", "choice": "exact", "data": {"at": 1}}, {"key": "class:4", "choice": "version", "data": {"at": 2}},
                  {"key": f"tag:m{mid}:Language", "choice": "set", "data": {"value": "Hindi"}},
                  {"key": f"tag:m{mid}:Type of Work", "choice": "set", "data": {"value": "Film Song"}})
        rows, _ = self.sheet()
        new = next(r for r in rows if "INAA19000032" in str(r["ISRC"] or "") and not r["Row in the uploaded LNV"])
        self.assertEqual(self.tags(new), ("Hindi", "Film Song", ""))
        self.assertEqual(self.tags(self.row(4, rows)), TAGS[4])   # the LNV row in Other version keeps its own


class AddedRecordingTagTests(TagBase):
    # "Dil Ki Baat" (Unplugged): a recording of LNV row 3's work the LNV lacks, not linked to it – the app adds it as a new
    # recording naming row 3 ("Added recording")
    lnv_tags = {**TAGS, 3: ("Hindi", "Film Song", "Vocals")}
    muso = MUSO + [dict(title="Dil Ki Baat", album="Unplugged Hits", isrc="INAA19000089", lyricist="Gulzar, Anjaan", date="2016-01-01")]

    def new(self, q="?stage=1&rows=all"):
        rows, changes = self.sheet(self.book(q))
        self.assertTrue(any("Added recording" in c and "INAA19000089" in c for c in changes), changes)
        return next(r for r in rows if "INAA19000089" in str(r["ISRC"] or "") and not r["Row in the uploaded LNV"])

    def test_a_new_recording_of_an_lnv_work_names_its_originals_unless_its_own_is_picked(self):
        self.assertEqual(self.case("Dil Ki Baat")["origin"]["row"], 3)
        self.assertEqual(self.tags(self.new()), ("Hindi", "Film Song", "Vocals"))   # LNV row 3's own, all three
        # picked on the Original's row: it follows
        self.save({"key": "pick:3:Type of Work", "choice": "custom", "data": {"value": ["TV Songs"]}})
        for q in ("?stage=1&rows=all", "?stage=1&rows=all&order=album"):
            self.assertEqual(self.tags(self.new(q)), ("Hindi", "TV Songs", "Vocals"), q)
        # its own picked: they win – a blank one stays blank
        rid = self.rec_id("Dil Ki Baat", song="Dil Ki Baat")
        self.save({"key": f"tag:m{rid}:Language", "choice": "set", "data": {"value": "Urdu"}},
                  {"key": f"tag:m{rid}:Work type", "choice": "set", "data": {"value": ""}})
        self.assertEqual(self.tags(self.new()), ("Urdu", "TV Songs", ""))
        # the preview is the file
        p = self.client.get(f"/api/clients/{self.cid}/steps/lnv/?stage=1&rows=all&preview=1").json()
        x = next(x for x in p["rows"] if "INAA19000089" in str(x.get("ISRC") or ""))
        self.assertEqual((x[LANG], x[TOW], x["Work Type *"]), ("Urdu", "TV Songs", ""))


class NoColumnTests(Base):
    """An LNV without the columns: a value picked gets the LNV Final Format's column – mapped into its place."""

    def test_the_column_is_added_and_mapped(self):
        rows, _ = self.sheet()
        self.assertTrue(all(not r[TOW] for r in rows))
        self.save({"key": "class:2", "choice": "exact"}, {"key": "pick:2:Type of Work", "choice": "custom", "data": {"value": ["TV BGM"]}},
                  {"key": "pick:2:Language", "choice": "custom", "data": {"value": ["Hindi"]}})
        rows, _ = self.sheet()
        r = self.lnv_row("Pyaar Ka Geet", rows=rows)
        self.assertEqual((r[TOW], r[LANG], r[WT]), ("TV BGM", "Hindi", None))
        # its version the LNV lacks (a new row) names the Original's; no other row gets anything
        self.assertEqual((self.lnv_row("Pyaar Ka Geet - Lofi Flip", rows=rows)[TOW], self.lnv_row("Pyaar Ka Geet - Lofi Flip", rows=rows)[LANG]), ("TV BGM", "Hindi"))
        self.assertEqual([x["Work*"] for x in rows if x[TOW] and not x["Work*"].startswith("Pyaar Ka Geet")], [])


class ListTests(Base):
    def lists(self, browser=None):
        res = (browser or self.client).get("/api/song-lists/")
        self.assertEqual(res.status_code, 200)
        return res.json()["lists"]

    def add(self, field, name, status=200):
        res = self.client.post("/api/song-lists/", {"field": field, "name": name}, content_type="application/json")
        self.assertEqual(res.status_code, status, res.content[:300])
        return res.json()

    def test_the_apps_own_lists(self):
        x = self.lists()
        self.assertEqual([v["name"] for v in x["Type of Work"]], ["Film Song", "Album Song", "Film BGM", "TV BGM", "TV Title", "TV Songs",
                                                                  "WEB Series BGM", "WEB Series Songs", "AD Jingle", "Channel ID"])
        self.assertEqual([v["name"] for v in x["Work type"]], ["Vocals", "Instrumental"])
        self.assertIn("Bhojpuri", [v["name"] for v in x["Language"]])
        self.assertTrue(all(v["own"] for vs in x.values() for v in vs))

    def test_a_value_added_is_there_for_every_user_once(self):
        x = self.add("Type of Work", "  Web  Film Song ")["lists"]
        self.assertEqual(x["Type of Work"][-1], {**x["Type of Work"][-1], "name": "Web Film Song", "own": False, "by": "Asha"})
        self.add("Language", "Hinglish")
        # another user sees them – in the list and in step 2
        other = Browser()
        other.force_login(get_user_model().objects.create_user("b@example.com", "b@example.com", "x"))
        self.assertIn("Hinglish", [v["name"] for v in self.lists(other)["Language"]])
        self.assertEqual(self.step()["song_lists"], {"Language": ["Hinglish"], "Type of Work": ["Web Film Song"], "Work type": []})
        # never twice: case, spaces, or another spelling of the app's own
        self.assertIn("already", self.add("Type of Work", "web film SONG", 400)["error"])
        self.assertIn("“Film Song”", self.add("Type of Work", "Flim Song", 400)["error"])
        self.assertIn("“Odia”", self.add("Language", "ORIYA", 400)["error"])
        self.assertIn("“Vocals”", self.add("Work type", "vocal", 400)["error"])
        # the same name in another list is another value
        self.add("Work type", "Hinglish")
        # refused: no list, nothing typed, too long
        self.add("Mood", "Happy", 400)
        self.add("Language", "  ", 400)
        self.add("Language", "x" * 61, 400)

    def test_anonymous_cannot_add(self):
        res = Browser().post("/api/song-lists/", {"field": "Language", "name": "Klingon"}, content_type="application/json")
        self.assertIn(res.status_code, (401, 403))


class DecisionCheckTests(Base):
    def test_what_a_detail_decision_can_be(self):
        rid = next(r["id"] for r in self.case("Pyaar Ka Geet")["muso"] if r["fields"]["Title"] == "Pyaar Ka Geet - Lofi Flip")
        self.save({"key": f"tag:m{rid}:Bogus", "choice": "set", "data": {"value": "x"}}, status=400)
        self.save({"key": f"tag:{rid}:Language", "choice": "set", "data": {"value": "Hindi"}}, status=400)
        self.save({"key": f"tag:m{rid}:Language", "choice": "custom", "data": {"value": "Hindi"}}, status=400)
        self.save({"key": f"tag:m{rid}:Language", "choice": "set", "data": {"value": "x" * 61}}, status=400)
        self.save({"key": "pick:2:Type of Work", "choice": "custom", "data": {"value": ["x" * 61]}}, status=400)
        self.save({"key": f"tag:m{rid}:Work type", "choice": "set", "data": {"value": "Vocals"}})
        self.assertEqual(self.step()["tags"], {f"tag:m{rid}:Work type": "Vocals"})


class UnitTests(SimpleTestCase):
    def test_tags_of(self):
        self.assertEqual(review.tags_of({"tag:m5:Language": {"choice": "set", "data": {"value": "Hindi"}},
                                         "tag:m5:Work type": {"choice": "set", "data": {"value": ["Vocals"]}},
                                         "tag:m6:Language": {"choice": None}, "pick:2:Language": {"choice": "custom", "data": {"value": "Tamil"}}}),
                         {"tag:m5:Language": "Hindi", "tag:m5:Work type": "Vocals"})

    def test_the_lists_names_match_the_screens(self):
        import json
        import re
        from pathlib import Path
        ts = (Path(__file__).resolve().parents[2] / "frontend/src/lib/songTags.ts").read_text()
        for field, names in songlists.OWN.items():
            for name in names:
                self.assertRegex(ts, re.escape(json.dumps(name).replace('"', "'")), f"{field}: {name}")
