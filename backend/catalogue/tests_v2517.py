"""v2.5.17 – a song typed by the reviewer goes where it is put: Original (merged into the song's one row – its title in the
Alternative work name, its ISRC in the ISRC cell; with no Original row it is the song's row) or Other version (a row of
its own, of the kind picked). It says who added it ("by"), can be linked to other songs like any version
("versionof:t<its key>"), and a CAE / IPI number is no longer required."""
from .tests_v2514 import LINK_LNV, LINK_MUSO, TYPED
from .tests_v17 import Base


class TypedPlaceTests(Base):
    lnv, muso = LINK_LNV, LINK_MUSO

    def typed(self, status=200, key=None, **more):
        to = self.case("Pyaar Ka Geet")["answer"]["song"]
        return self.send("songs/", {**({"key": key} if key else {}), "data": {**TYPED, "to": to, "to_title": "Pyaar Ka Geet", **more}}, status)

    def preview(self):
        res = self.client.get(f"/api/clients/{self.cid}/steps/lnv/?stage=1&rows=all&preview=1")
        self.assertEqual(res.status_code, 200, res.content[:300])
        return res.json()["rows"]

    def row(self, title):
        return next(r for r in self.preview() if r["Work*"] == title)

    @staticmethod
    def version_cell(r):
        return next(v for k, v in r.items() if k and k.replace("\xa0", " ").startswith("VERSION"))

    def test_a_cae_is_optional(self):
        self.typed(people={"composers": [{"name": "Mithoon"}], "authors": [{"name": "Abdel Achahbar"}]}, place="version")
        t = self.step()["typed"][0]
        self.assertEqual([p["name"] for p in t["data"]["people"]["composers"]], ["Mithoon"])
        self.assertEqual(t["data"]["people"]["composers"][0]["ipi"], "")
        # a number typed must still be one
        bad = self.typed(422, isrc="INXY12300778", people={"composers": [{"name": "X", "ipi": "12"}]})["fields"]
        self.assertIn("8 to 11 digits", bad["composers"])
        # someone is still needed
        self.assertEqual(self.typed(422, isrc="INXY12300779", people={})["fields"]["composers"], "At least one composer or lyricist is required")

    def test_other_version_gets_its_kind_and_who_added_it(self):
        key = self.typed(title="Pyaar Ka Geet - Club", place="version", kind="Club Mix")["key"]
        t = self.step()["typed"][0]
        self.assertEqual((t["data"]["place"], t["data"]["kind"], t["data"]["by"]), ("version", "Club Mix", "Asha"))
        r = self.row("Pyaar Ka Geet - Club")
        self.assertEqual((r["Orginal Title"], r["Track version"], self.version_cell(r)), ("Pyaar Ka Geet", "Club Mix", "MOD"))
        # corrected (by anyone): still added by the one who typed it; a song typed before v2.5.17 is an Other version
        self.typed(key=key, title="Pyaar Ka Geet - Club", place="version", kind="Remix", by="Someone else")
        t = self.step()["typed"][0]
        self.assertEqual((t["data"]["kind"], t["data"]["by"]), ("Remix", "Asha"))
        self.assertEqual(self.row("Pyaar Ka Geet - Club")["Track version"], "Remix")
        self.typed(key=key, title="Pyaar Ka Geet - Club")
        self.assertEqual(self.step()["typed"][0]["data"]["place"], "version")

    def test_original_is_merged_into_the_songs_row(self):
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}})
        self.typed(title="Pyaar Ka Geet (Film Cut)", place="original", links=["https://open.spotify.com/track/2HNG9q8rXbnijbPTwCMgsb", "https://youtu.be/abc"])
        rows, changes = self.sheet()
        self.assertNotIn("Pyaar Ka Geet (Film Cut)", [r["Work*"] for r in rows])   # no row of its own
        keep = next(r for r in rows if r["Row in the uploaded LNV"] == 2)
        self.assertIn("Pyaar Ka Geet (Film Cut)", str(keep["Alternate Work"]).split(" | "))
        self.assertIn("INXY12300777", str(keep["ISRC"]))
        self.assertIn("INAA19000001", str(keep["ISRC"]))
        self.assertTrue(any("Added song (typed)" in c and "merged into the song's row" in c for c in changes), changes)
        # moved to Other version: a row of its own again
        key = self.step()["typed"][0]["key"]
        self.typed(key=key, title="Pyaar Ka Geet (Film Cut)", place="version", kind="Other")
        self.assertIn("Pyaar Ka Geet (Film Cut)", [r["Work*"] for r in self.sheet()[0]])

    def test_original_with_no_original_row_is_the_songs_row(self):
        self.typed(title="Pyaar Ka Geet (Film Cut)", place="original")
        r = self.row("Pyaar Ka Geet (Film Cut)")
        self.assertEqual((r["Track version"], self.version_cell(r)), ("Original", "ORI"))

    def test_a_typed_song_linked_to_other_songs(self):
        key = self.typed(title="Pyaar Saawan Mashup", place="version", kind="Medley / Mashup")["key"]
        link = {"key": f"versionof:t{key[5:]}", "choice": "set", "data": {"songs": [self.case("Saawan Ki Raat")["family"]], "value": ["Saawan Ki Raat"]}}
        self.save({**link, "key": "versionof:tXYZ"}, status=400)   # (not a key the app makes)
        self.save(link)
        self.assertEqual(self.step()["version_of"][f"t{key[5:]}"]["titles"], ["Saawan Ki Raat"])
        r = self.row("Pyaar Saawan Mashup")
        self.assertEqual((r["Orginal Title"], r["Track version"]), ("Pyaar Ka Geet | Saawan Ki Raat", "Medley / Mashup"))
        self.save({"key": f"versionof:t{key[5:]}", "choice": None})
        self.assertEqual(self.row("Pyaar Saawan Mashup")["Orginal Title"], "Pyaar Ka Geet")
