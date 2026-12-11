"""v2.5.15 – a song Not in the LNV linked to other songs ("versionof:m<its recording id>"): its new row's Orginal Title
names them (it is its own Original), its Track version is not Original; and a match linked to a song Not in the LNV
("s:<its song>"): its Orginal Title names that song."""
from .tests_v2514 import LINK_LNV, LINK_MUSO
from .tests_v17 import Base


class NotInLnvLinkTests(Base):
    lnv, muso = LINK_LNV, LINK_MUSO

    def preview(self):
        res = self.client.get(f"/api/clients/{self.cid}/steps/lnv/?stage=1&rows=all&preview=1")
        self.assertEqual(res.status_code, 200, res.content[:300])
        return res.json()["rows"]

    def row(self, title):
        return next(r for r in self.preview() if r["Work*"] == title)

    def test_a_song_not_in_the_lnv_linked_to_two_songs(self):
        new = self.case("Brand New Hit")
        before = self.row("Brand New Hit")
        self.assertEqual((before["Row in the uploaded LNV"], before["Orginal Title"]), ("", "Brand New Hit"))
        rid = new["muso"][0]["id"]
        self.save({"key": f"versionof:m{rid}", "choice": "set",
                   "data": {"songs": [self.case("Pyaar Ka Geet")["family"], self.case("Saawan Ki Raat")["family"]], "value": ["Pyaar Ka Geet", "Saawan Ki Raat"]}})
        self.assertEqual(self.step()["version_of"][f"m{rid}"]["titles"], ["Pyaar Ka Geet", "Saawan Ki Raat"])
        r = self.row("Brand New Hit")
        self.assertEqual(r["Orginal Title"], "Pyaar Ka Geet | Saawan Ki Raat")
        self.assertNotIn(r["Track version"], ("Original",))
        # the rows of the songs it is linked to stay as they were
        self.assertEqual(self.row("Saawan Ki Raat")["Orginal Title"], "Saawan Ki Raat")
        self.save({"key": f"versionof:m{rid}", "choice": None})
        self.assertEqual(self.row("Brand New Hit")["Orginal Title"], "Brand New Hit")

    def test_a_match_linked_to_a_song_not_in_the_lnv(self):
        song = self.case("Brand New Hit")["answer"]["song"]
        self.save({"key": "class:10", "choice": "version", "data": {"at": 1, "type": "Remix"}},
                  {"key": "versionof:10", "choice": "set", "data": {"songs": [f"s:{song}"], "value": ["Brand New Hit"]}})
        r = next(x for x in self.preview() if str(x.get("Row in the uploaded LNV")) == "10")
        self.assertEqual((r["Orginal Title"], r["Track version"]), ("Pyaar Ka Geet | Brand New Hit", "Remix"))
