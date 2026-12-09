"""v2.5.13 – a match sent to a new row, given a row of its own or mapped onto another song is an answer: its new row is
in the stage 1 LNV of the checked songs ("Checked as") with its kind of version, and – its song completed – in the
completed songs' too. (Before, such rows were left out of both, and a song whose last match left it was gone.)"""
from .tests_v17 import LNV, MUSO, Base

C = "Ravi Kumar Verma"
REMIX_LNV = LNV + [dict(title="Pyaar Ka Geet - Remix", isrc="INAA19000005", film="Remix Hits", year=2005, composer=C, author="Anand Bakshi", publisher="Saregama"),     # 10
                   dict(title="Dil Ki Baat - Club Mix", isrc="INAA19000012", film="Club Hits", year=2008, composer="DJ Xyz", author="Sameer", publisher="Saregama")]  # 11
REMIX_MUSO = MUSO + [dict(title="Pyaar Ka Geet - Remix", album="Remix Hits", isrc="INAA19000005", lyricist="Anand Bakshi", date="2005-01-01"),
                     dict(title="Dil Ki Baat - Club Mix", album="Club Hits", isrc="INAA19000012", lyricist="Sameer", composer="DJ Xyz", date="2008-01-01")]


class AnsweredMatchesTests(Base):
    lnv, muso = REMIX_LNV, REMIX_MUSO

    def preview(self, rows="checked"):
        res = self.client.get(f"/api/clients/{self.cid}/steps/lnv/?stage=1&rows={rows}&preview=1")
        self.assertEqual(res.status_code, 200, res.content[:300])
        return {r["Work*"]: r for r in res.json()["rows"] if r["Work*"]}

    def family(self, title):
        return self.case(title)["family"]

    def new_row(self, title, rows):
        song = self.case(title)["answer"]["song"]
        self.save({"key": f"link:{song}", "choice": "none", "data": {"rows": rows}}, {"key": f"missing:{song}", "choice": "add"})

    def test_a_song_sent_to_a_new_row_is_checked_and_completed_with_its_name(self):
        fam = self.family("Saawan Ki Raat")
        self.assertNotIn("Saawan Ki Raat", self.preview())
        self.new_row("Saawan Ki Raat", [5, 6, 7])
        r = self.preview()["Saawan Ki Raat"]
        self.assertEqual((r["Checked as"], r["Row in the uploaded LNV"], r["Track version"]), ("New row", "", "Original"))
        self.assertEqual(self.preview("completed"), {})
        self.save({"key": f"complete:{fam}", "choice": "yes"})   # (the song name stays in Songs on screen: all its matches answered)
        self.assertEqual(list(self.preview("completed")), ["Saawan Ki Raat"])

    def test_a_song_sent_to_a_new_row_from_a_name_with_others(self):
        fam = self.family("Dil Ki Baat - Club Mix")
        self.assertEqual(fam, self.family('Dil Ki Baat (From "Film B")'))   # one song name, two songs
        self.new_row("Dil Ki Baat - Club Mix", [11])
        r = self.preview()["Dil Ki Baat - Club Mix"]
        self.assertEqual((r["Checked as"], r["Row in the uploaded LNV"]), ("New row", ""))
        self.save({"key": f"complete:{fam}", "choice": "yes"})
        self.assertIn("Dil Ki Baat - Club Mix", self.preview("completed"))

    def test_a_version_given_a_row_of_its_own_is_an_other_version(self):
        c = self.case("Pyaar Ka Geet")
        v = next(x for x in c["in_lnv"] if x["row"] == 10)
        self.save({"key": v["key"], "choice": "none", "data": {"rows": [10]}},
                  {"key": f"class:m{v['muso']['id']}", "choice": "version", "data": {"at": 1, "type": "Remix"}})
        new = [r for t, r in self.preview().items() if t == "Pyaar Ka Geet - Remix" and not r["Row in the uploaded LNV"]]
        self.assertEqual([(r["Checked as"], r["Track version"]) for r in new], [("Other version · Remix", "Remix")])
        self.save({"key": f"complete:{c['family']}", "choice": "yes"})
        self.assertIn("Pyaar Ka Geet - Remix", self.preview("completed"))

    def test_a_mapped_recording_is_checked_in_the_song_it_joins(self):
        lofi = next(r for r in self.case("Pyaar Ka Geet")["muso"] if r["fields"]["Title"] == "Pyaar Ka Geet - Lofi Flip")
        saawan = self.case("Saawan Ki Raat")
        to = saawan["muso"][0]["id"]
        self.save({"key": f"map:{lofi['id']}", "choice": "join", "data": {"to": to, "row": 5, "title": "Saawan Ki Raat", "from": "Pyaar Ka Geet"}},
                  {"key": f"class:m{lofi['id']}", "choice": "version", "data": {"at": 1, "type": "Lofi"}})
        r = self.preview()["Pyaar Ka Geet - Lofi Flip"]
        self.assertEqual((r["Checked as"], r["Track version"], r["Orginal Title"]), ("Other version · Lofi", "Lofi", "Saawan Ki Raat"))
        self.save({"key": f"complete:{saawan['family']}", "choice": "yes"})
        self.assertIn("Pyaar Ka Geet - Lofi Flip", self.preview("completed"))
        # put back: no longer that song's, nor checked
        self.save({"key": f"map:{lofi['id']}", "choice": None}, {"key": f"class:m{lofi['id']}", "choice": None})
        self.assertNotIn("Pyaar Ka Geet - Lofi Flip", self.preview())
