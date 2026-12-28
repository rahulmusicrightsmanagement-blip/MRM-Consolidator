"""v3.8.0 – the same ISRC in Original and Other version: listed before the stage 1 LNV is downloaded (and in its preview),
until the reviewer keeps it ("sameisrc:<LNV row | m<recording id> | t<typed song>>")."""
from .tests_v17 import MUSO, Base

ONE, LOFI = "INAA19000001", "INAA19000003"


class SameIsrcDownloadTests(Base):
    def setUp(self):
        super().setUp()
        recs = self.case("Pyaar Ka Geet")["muso"]
        self.lofi = next(r["id"] for r in recs if r["fields"]["Title"] == "Pyaar Ka Geet - Lofi Flip")
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}},
                  {"key": f"class:m{self.lofi}", "choice": "version", "data": {"at": 2, "type": "Lofi"}})

    def shared(self, query="check=1", rows="checked"):
        res = self.client.get(f"/api/clients/{self.cid}/steps/lnv/?stage=1&rows={rows}&{query}")
        self.assertEqual(res.status_code, 200, res.content[:300])
        return res.json()["shared"]

    def isrc(self, *values):
        self.save({"key": f"muso:{self.lofi}:ISRC", "choice": "set", "data": {"value": list(values)}})

    def test_no_shared_isrc(self):
        self.assertEqual(self.shared(), [])

    def test_a_new_row_with_the_originals_isrc(self):
        self.isrc(ONE)
        [song] = self.shared()
        [v] = song["versions"]
        self.assertEqual((song["title"], song["isrcs"], v["kind"], v["lnv"], v["shared"]), ("Pyaar Ka Geet", [ONE], "Lofi", None, [ONE]))
        self.assertIn(f"m{self.lofi}", v["keys"])
        # the preview has the same, by its rows
        data = self.client.get(f"/api/clients/{self.cid}/steps/lnv/?stage=1&preview=1").json()
        self.assertEqual(data["shared"], [song])
        at = {r["row"]: r for r in data["rows"]}
        self.assertEqual((at[song["row"]]["Track version"], at[v["row"]]["Track version"], at[v["row"]]["ISRC"]), ("Original", "Lofi", ONE))
        # only the songs of the file: none is completed; every row lists it too
        self.assertEqual(self.shared(rows="completed"), [])
        self.assertEqual([x["title"] for x in self.shared(rows="all")], ["Pyaar Ka Geet"])

    def test_kept_it_is_not_listed_again_for_that_isrc(self):
        self.isrc(ONE)
        self.save({"key": f"sameisrc:m{self.lofi}", "choice": "keep", "data": {"value": [ONE]}})
        self.assertEqual(self.shared(), [])
        self.assertEqual(self.step()["same_isrc"], {f"m{self.lofi}": [ONE]})
        self.assertEqual(self.lnv_row("Pyaar Ka Geet - Lofi Flip")["ISRC"], ONE)
        # taken back: listed again
        self.save({"key": f"sameisrc:m{self.lofi}", "choice": None})
        self.assertEqual(len(self.shared()), 1)

    def test_one_of_two_isrcs_shared(self):
        # not kept, the new row leaves the shared one to the Original – the song is listed all the same; kept, it has both
        self.isrc(ONE, LOFI)
        self.assertEqual(self.shared()[0]["versions"][0]["shared"], [ONE])
        self.save({"key": f"sameisrc:m{self.lofi}", "choice": "keep", "data": {"value": [ONE]}})
        self.assertEqual(self.lnv_row("Pyaar Ka Geet - Lofi Flip")["ISRC"], f"{ONE} | {LOFI}")
        self.assertEqual(self.shared(), [])
        self.save({"key": "pick:2:ISRC", "choice": "custom", "data": {"value": [ONE, LOFI]}})   # the other one shared too: asked
        self.assertEqual(self.shared()[0]["versions"][0]["shared"], [LOFI])

    def test_what_is_refused(self):
        for item in ({"key": "sameisrc:x", "choice": "keep", "data": {"value": [ONE]}}, {"key": "sameisrc:2", "choice": "keep", "data": {"value": ["abc"]}},
                     {"key": "sameisrc:2", "choice": "keep"}, {"key": "sameisrc:2", "choice": "yes", "data": {"value": [ONE]}}):
            self.save(item, status=400)


class SameIsrcLnvRowTests(Base):
    def test_an_lnv_row_in_other_version(self):
        c = self.case("Saawan Ki Raat")
        self.save({"key": f"link:{c['answer']['song']}", "choice": "same", "data": {"rows": [5, 6]}},
                  {"key": "class:5", "choice": "exact", "data": {"at": 1}}, {"key": "class:6", "choice": "version", "data": {"at": 2, "type": "Remix"}},
                  {"key": "pick:6:ISRC", "choice": "custom", "data": {"value": ["INAA19000041"]}})
        got = self.client.get(f"/api/clients/{self.cid}/steps/lnv/?stage=1&check=1").json()["shared"]
        self.assertEqual([(s["title"], [(v["keys"], v["lnv"], v["kind"], v["shared"]) for v in s["versions"]]) for s in got],
                         [("Saawan Ki Raat", [(["6"], 6, "Remix", ["INAA19000041"])])])
        self.save({"key": "sameisrc:6", "choice": "keep", "data": {"value": ["INAA19000041"]}})
        self.assertEqual(self.client.get(f"/api/clients/{self.cid}/steps/lnv/?stage=1&check=1").json()["shared"], [])


class TwoNewRowsTests(Base):
    muso = [*MUSO, dict(title="Pyaar Ka Geet - Remix", album="Remix Hits", isrc="INAA19000004", lyricist="Anand Bakshi", date="2022-01-01")]

    def test_new_rows_with_one_isrc_keep_their_own_kind(self):
        ids = {r["fields"]["Title"]: r["id"] for r in self.case("Pyaar Ka Geet")["muso"]}
        lofi, remix = ids["Pyaar Ka Geet - Lofi Flip"], ids["Pyaar Ka Geet - Remix"]
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}})
        for i, kind in ((lofi, "Lofi"), (remix, "Remix")):
            self.save({"key": f"class:m{i}", "choice": "version", "data": {"at": 2, "type": kind}},
                      {"key": f"muso:{i}:ISRC", "choice": "set", "data": {"value": [ONE]}}, {"key": f"sameisrc:m{i}", "choice": "keep", "data": {"value": [ONE]}})
        rows = [self.lnv_row(t) for t in ("Pyaar Ka Geet", "Pyaar Ka Geet - Lofi Flip", "Pyaar Ka Geet - Remix")]
        self.assertEqual([(r["ISRC"], r["Track version"]) for r in rows], [(f"{ONE} | INAA19000002", "Original"), (ONE, "Lofi"), (ONE, "Remix")])


class IsrcOfSocietyColumnTests(Base):
    """The LNV has the ISRC only in "ISRC 1": chosen on the row, it is in the download's ISRC cell too (it was blank)."""
    lnv = [dict(title="Pyaar Ka Geet", isrc1=ONE, film="Film A", year=1990, composer="Mithoon", author="Anand Bakshi")]

    def test_the_lnvs_own_isrc_chosen(self):
        self.assertEqual(self.lnv_row("Pyaar Ka Geet")["ISRC"].split(" | ")[0], ONE)
        self.save({"key": "pick:2:ISRC", "choice": "lnv", "data": {"value": ONE}})
        self.assertEqual(self.lnv_row("Pyaar Ka Geet")["ISRC"], ONE)
        self.save({"key": "pick:2:ISRC", "choice": "blank", "data": {"value": []}})
        self.assertFalse(self.lnv_row("Pyaar Ka Geet")["ISRC"])
