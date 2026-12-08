"""v2.5.10 – step 2 answered 500 ("list index out of range") for a client with both a song sent out of its match with
the LNV rows it stood beside ("link:<song>" none + rows) and a recording mapped onto another song ("map:<id>"): the
first reassigned the name the DSP sheet's rows go by, so the mapped recording was read from LNV row numbers (Mithoon,
2026-12-08, every server – one database)."""
from .tests_v17 import MUSO, Base


class MappedAndSentOutTests(Base):
    def test_both_answers_together(self):
        saawan, home, neend = self.case("Saawan Ki Raat"), self.case("Pyaar Ka Geet"), self.case("Neend Na Aaye")
        rid = saawan["muso"][0]["id"]
        song = neend["answer"]["song"]
        self.save({"key": f"map:{rid}", "choice": "join", "data": {"to": home["muso"][0]["id"], "row": 2, "title": "Pyaar Ka Geet", "from": "Saawan Ki Raat",
                                                                   "was": [5, 6], "family": saawan["family"]}},
                  {"key": f"link:{song}", "choice": "none", "data": {"rows": [4]}}, {"key": f"missing:{song}", "choice": "add"})
        res = self.client.get(f"/api/clients/{self.cid}/steps/?step=1")
        self.assertEqual(res.status_code, 200, res.content[:300])
        step = res.json()["step"]
        self.assertEqual([(x["id"], x["muso"]["fields"]["Title"], [r["row"] for r in x["lnv"]]) for x in step["moved"]], [(rid, "Saawan Ki Raat", [5, 6])])
        self.assertEqual([r["row"] for r in self.case("Neend Na Aaye", step)["was"]], [4])
        self.assertEqual(step["counts"]["rows"], len(MUSO))   # the sheet's rows, not the LNV rows it was sent from
        self.book()   # the download too
