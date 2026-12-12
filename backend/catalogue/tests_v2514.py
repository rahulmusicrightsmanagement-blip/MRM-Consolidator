"""v2.5.14 – a match linked to other songs it is a version of too (a medley, a mashup …): "versionof:<LNV row>" or
"versionof:m<recording id>", data.songs – the song name keys, data.value – their titles. In the LNV its Orginal Title
names its own song's Original (unless it is that Original) and each linked song, " | " between; its Track version is
never Original. Also: the ISRC typed for a new song names the sheet song that has it (an LNV row holding it only in its
society columns too), and a typed song keeps its Alternative work name and Alternate Film / album."""
from .tests_v17 import LNV, MUSO, Base

C = "Ravi Kumar Verma"
LINK_LNV = LNV + [dict(title="Pyaar Ka Geet - Remix", isrc="INAA19000005", film="Remix Hits", year=2005, composer=C, author="Anand Bakshi", publisher="Saregama"),  # 10
                  dict(title="Dil Ki Baat - Club Mix", isrc="INAA19000012", film="Club Hits", year=2008, composer="DJ Xyz", author="Sameer", publisher="Saregama"),     # 11
                  dict(title="Ek Pal", isrc="INAA19000070", isrc1="INAA19000071", film="Film P", year=1999, composer=C, author="Gulzar", publisher="Saregama")]          # 12
LINK_MUSO = MUSO + [dict(title="Pyaar Ka Geet - Remix", album="Remix Hits", isrc="INAA19000005", lyricist="Anand Bakshi", date="2005-01-01"),
                    dict(title="Dil Ki Baat - Club Mix", album="Club Hits", isrc="INAA19000012", lyricist="Sameer", composer="DJ Xyz", date="2008-01-01"),
                    dict(title="Ek Pal", album="Film P", isrc="INAA19000070", lyricist="Gulzar", date="1999-01-01")]
TYPED = {"title": "Typed Song", "album": "Film T", "isrc": "INXY12300777", "links": ["https://open.spotify.com/track/2HNG9q8rXbnijbPTwCMgsb"],
         "people": {"composers": [{"name": C, "ipi": "111111111"}]}}


class VersionOfTests(Base):
    lnv, muso = LINK_LNV, LINK_MUSO

    def preview(self, rows="all"):
        res = self.client.get(f"/api/clients/{self.cid}/steps/lnv/?stage=1&rows={rows}&preview=1")
        self.assertEqual(res.status_code, 200, res.content[:300])
        return res.json()["rows"]

    def row(self, n=None, title=None):
        rows = self.preview()
        return next(r for r in rows if (n is None or str(r.get("Row in the uploaded LNV")) == str(n)) and (title is None or r["Work*"] == title))

    def fam(self, title):
        return self.case(title)["family"]

    def link(self, key, *titles):
        return {"key": f"versionof:{key}", "choice": "set", "data": {"songs": [self.fam(t) for t in titles], "value": list(titles)}}

    def remix_version(self):
        return {"key": "class:10", "choice": "version", "data": {"at": 1, "type": "Remix"}}

    # ---- unit-ish: what is saved, and checked
    def test_a_link_is_checked_before_it_is_saved(self):
        good = self.link("10", "Saawan Ki Raat")
        self.save({**good, "key": "versionof:abc"}, status=400)
        self.save({**good, "key": "versionof:m"}, status=400)
        self.save({**good, "choice": "yes"}, status=400)
        self.save({**good, "data": {"songs": [], "value": []}}, status=400)
        self.save({**good, "data": {"songs": ["a", "b"], "value": ["A"]}}, status=400)
        self.save({**good, "data": {"songs": ["a"], "value": "A"}}, status=400)
        self.assertEqual(self.step().get("version_of"), {})
        self.save(good)
        self.assertEqual(self.step()["version_of"], {"10": {"songs": [self.fam("Saawan Ki Raat")], "titles": ["Saawan Ki Raat"]}})
        self.save({"key": "versionof:10", "choice": None})
        self.assertEqual(self.step()["version_of"], {})

    # ---- integration: the stage 1 LNV
    def test_an_other_version_linked_to_two_more_songs_names_all_three(self):
        self.save(self.remix_version())
        r = self.row(10)
        self.assertEqual((r["Orginal Title"], r["Track version"]), ("Pyaar Ka Geet", "Remix"))
        self.save(self.link("10", "Saawan Ki Raat", "Neend Na Aaye"))
        r = self.row(10)
        self.assertEqual((r["Work*"], r["Orginal Title"], r["Track version"]), ("Pyaar Ka Geet - Remix", "Pyaar Ka Geet | Saawan Ki Raat | Neend Na Aaye", "Remix"))
        # a song linked twice, or the row's own song, is named once
        self.save(self.link("10", "Saawan Ki Raat", "Pyaar Ka Geet", "Saawan Ki Raat"))
        self.assertEqual(self.row(10)["Orginal Title"], "Pyaar Ka Geet | Saawan Ki Raat")
        # unlinked: its own song's Original again
        self.save({"key": "versionof:10", "choice": None})
        self.assertEqual(self.row(10)["Orginal Title"], "Pyaar Ka Geet")

    def test_a_row_still_to_check_linked_is_an_other_version(self):
        self.save(self.link("10", "Ek Pal"))
        r = self.row(10)
        self.assertEqual(r["Orginal Title"], "Pyaar Ka Geet | Ek Pal")
        self.assertNotIn(r["Track version"], ("Original", None, ""))

    def test_an_original_linked_names_the_songs_it_is_linked_to(self):
        before = self.row(2)
        self.assertEqual((before["Work*"], before["Orginal Title"]), ("Pyaar Ka Geet", "Pyaar Ka Geet"))
        self.save(self.link("2", "Saawan Ki Raat", "Ek Pal"))
        r = self.row(2)
        self.assertEqual(r["Orginal Title"], "Saawan Ki Raat | Ek Pal")
        self.assertNotEqual(r["Track version"], "Original")

    def test_a_recording_beside_no_lnv_row_linked_by_its_id(self):
        lofi = next(r for r in self.case("Pyaar Ka Geet")["muso"] if r["fields"]["Title"] == "Pyaar Ka Geet - Lofi Flip")
        self.save({"key": f"class:m{lofi['id']}", "choice": "version", "data": {"at": 1, "type": "Lofi"}},
                  self.link(f"m{lofi['id']}", "Saawan Ki Raat"))
        r = self.row(title="Pyaar Ka Geet - Lofi Flip")
        self.assertEqual((r["Orginal Title"], r["Track version"], r["Row in the uploaded LNV"]), ("Pyaar Ka Geet | Saawan Ki Raat", "Lofi", ""))

    def test_the_rows_a_link_does_not_name_stay_as_they_were(self):
        rows = {(r["Work*"], str(r.get("Row in the uploaded LNV"))): r["Orginal Title"] for r in self.preview()}
        self.save(self.remix_version(), self.link("10", "Saawan Ki Raat"))
        after = {(r["Work*"], str(r.get("Row in the uploaded LNV"))): r["Orginal Title"] for r in self.preview()}
        changed = {k for k in rows if after.get(k) != rows[k]}
        self.assertEqual(changed, {("Pyaar Ka Geet - Remix", "10")})

    def test_the_downloaded_lnv_has_the_link(self):
        self.save(self.remix_version(), self.link("10", "Saawan Ki Raat", "Neend Na Aaye"))
        rows, _ = self.sheet()
        r = next(x for x in rows if x["Work*"] == "Pyaar Ka Geet - Remix")
        self.assertEqual((r["Orginal Title"], r["Track version"]), ("Pyaar Ka Geet | Saawan Ki Raat | Neend Na Aaye", "Remix"))


class TypedSongTests(Base):
    lnv, muso = LINK_LNV, LINK_MUSO

    def typed(self, status=200, **more):
        to = self.case("Pyaar Ka Geet")["answer"]["song"]
        return self.send("songs/", {"data": {**TYPED, "to": to, "to_title": "Pyaar Ka Geet", **more}}, status)

    def test_an_isrc_a_sheet_has_names_the_song_to_choose(self):
        self.assertEqual(self.typed(422, isrc="INAA19000005")["fields"]["isrc"], "LNV row 10 (“Pyaar Ka Geet - Remix”) has this ISRC already – choose it from the sheet")
        self.assertIn("(“Brand New Hit”) – choose it from the sheet", self.typed(422, isrc="INAA19000099")["fields"]["isrc"])
        # held only in a society column of another row: that row named as such
        self.assertEqual(self.typed(422, isrc="INAA19000071")["fields"]["isrc"],
                         "LNV row 12 (“Ek Pal”) has this ISRC in its society columns – choose that song from the sheet")
        self.typed()
        self.assertIn("You typed this ISRC already (“Typed Song”)", self.typed(422, title="Again")["fields"]["isrc"])

    def test_a_typed_song_keeps_its_alternative_names(self):
        self.typed(alt_title="Typed Alt Name", alt_movie="Typed Alt Film")
        t = self.step()["typed"][0]
        self.assertEqual((t["data"]["alt_title"], t["data"]["alt_movie"]), ("Typed Alt Name", "Typed Alt Film"))
        self.assertEqual(t["record"]["fields"]["Alternate title"], "Typed Alt Name")
        self.assertEqual(t["record"]["fields"]["Alternate Film / album"], "Typed Alt Film")
        rows, _ = self.sheet()
        r = next(x for x in rows if x["Work*"] == "Typed Song")
        self.assertEqual((r["Alternate Work"], r["Alternate Movie Name"]), ("Typed Alt Name", "Typed Alt Film"))

    def test_a_typed_song_without_alternative_names_leaves_them_blank(self):
        self.typed()
        rows, _ = self.sheet()
        r = next(x for x in rows if x["Work*"] == "Typed Song")
        self.assertFalse(r["Alternate Work"])
        self.assertFalse(r["Alternate Movie Name"])
        # (a long one is cut at 500 letters, like the title at 300)
        key = self.typed(isrc="INXY12300778", title="Long", alt_title="x" * 600)["key"]
        self.assertEqual(len(next(t for t in self.step()["typed"] if t["key"] == key)["data"]["alt_title"]), 500)
