"""v2.3.0 – a name typed in Customise is looked up in the IPI / CAE list as it is typed: "Did you mean" the members that
have that very name (real name PA or pseudonym PP), each with its PA name, IPI and every other name, then names like it."""
import tempfile

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import SimpleTestCase, TestCase

from .engine import ipi
from .tests import _ipi_file


class SuggestTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client.force_login(get_user_model().objects.create_user("team@example.com", "team@example.com", "x"))

    def ask(self, q):
        res = self.client.get("/api/ipi/suggest/", {"q": q})
        self.assertEqual(res.status_code, 200)
        return res.json()

    def test_no_list_no_suggestion(self):
        self.assertEqual(self.ask("Pritam"), {"list": False, "exact": [], "similar": []})

    def test_the_very_name_then_names_like_it(self):
        with tempfile.TemporaryDirectory() as tmp:
            _ipi_file(f"{tmp}/list.xlsx")
            with open(f"{tmp}/list.xlsx", "rb") as fh:
                self.assertEqual(self.client.post("/api/ipi/", {"file": fh}).status_code, 200)
        # a pseudonym (PP) two members share: both, each with its real name (PA) and its other names
        r = self.ask("Pritam")
        self.assertTrue(r["list"])
        self.assertEqual(sorted(x["name"] for x in r["exact"]), ["Pritam Chakraborty", "Pritam Das"])
        chak = next(x for x in r["exact"] if x["name"] == "Pritam Chakraborty")
        self.assertEqual((chak["ipi"], chak["role"], chak["via"]), ("00444444441", "Composer", "Pritam"))
        self.assertIn({"name": "Pritam", "type": "PP"}, chak["names"])
        self.assertNotIn("Jeet Pritam", [n["name"] for n in chak["names"]])   # a group's name is no person's
        # the PP 'RKV' is Ravi Kumar Verma
        self.assertEqual([x["name"] for x in self.ask("rkv")["exact"]], ["Ravi Kumar Verma"])
        # misspelt: no member has it – the closest names
        r = self.ask("Lata Mangeshkr")
        self.assertEqual(r["exact"], [])
        self.assertEqual(r["similar"][0]["name"], "Lata Dinanath Mangeshkar")
        self.assertGreater(r["similar"][0]["score"], 0.68)
        # too short, or nothing like it
        self.assertEqual(self.ask("L")["exact"] + self.ask("L")["similar"], [])
        self.assertEqual(self.ask("Zzyzx Qwerty")["similar"], [])


class SuggestIndexTests(SimpleTestCase):
    def test_order_free_and_spelling_free(self):
        entries = [{"member": "M1", "member_name": "Anand Bakshi", "name": "BAKSHI,ANAND", "type": "PA", "ipi": "001", "role": "A", "internal_no": "", "sr": ""},
                   {"member": "M2", "member_name": "Rajinder Singh Panesar", "name": "RAJINDER SINGH,PANESAR", "type": "PA", "ipi": "002", "role": "C", "internal_no": "", "sr": ""},
                   {"member": "M2", "member_name": "Rajinder Singh Panesar", "name": "RAJU SINGH", "type": "PP", "ipi": "003", "role": "C", "internal_no": "", "sr": ""}]
        idx = ipi.Index(entries, 1)
        self.assertEqual([x["name"] for x in idx.suggest("Bakshi Anand")["exact"]], ["Anand Bakshi"])
        hit = idx.suggest("Raju Singh")["exact"][0]
        self.assertEqual((hit["name"], hit["via"], hit["names"]), ("Rajinder Singh Panesar", "Raju Singh", [{"name": "Raju Singh", "type": "PP"}]))
        self.assertEqual(idx.suggest("Anand Bakhshi")["exact"][0]["name"], "Anand Bakshi")   # spelt another way: the same key
        self.assertEqual(idx.suggest("Rajinder Singh")["similar"][0]["name"], "Rajinder Singh Panesar")

    def test_as_it_is_typed(self):
        """v2.3.1: a word typed is found in a longer name – 'joshua' in 'Joshua Rajinder Singh Panesar' – and the start of
        a word as written comes before a name that only sounds like it."""
        row = lambda m, pa, name, typ: {"member": m, "member_name": pa, "name": name, "type": typ, "ipi": "", "role": "C", "internal_no": "", "sr": ""}
        idx = ipi.Index([row("J1", "Joshua Rajinder Singh Panesar", "JOSHUA RAJINDER SINGH,PANESAR", "PA"), row("J1", "Joshua Rajinder Singh Panesar", "JOSHUA SINGH", "PP"),
                         row("J2", "Joshua Fernandes", "JOSHUA,FERNANDES", "PA"), row("R1", "Rajendra Choudhary", "RAJENDRA,CHOUDHARY", "PA"),
                         row("S1", "Oswald J Smith", "JHOOSMITH", "PP"), row("S1", "Oswald J Smith", "OSWALD J,SMITH", "PA"),
                         row("H1", "Josh Vivian", "JOSH,VIVIAN", "PA")], 1)
        names = lambda q: [x["name"] for x in idx.suggest(q)["similar"]]
        self.assertEqual(sorted(names("joshua")[:2]), ["Joshua Fernandes", "Joshua Rajinder Singh Panesar"])   # (a 'Josh' after them)
        hit = next(x for x in idx.suggest("joshua")["similar"] if x["member"] == "J1")
        self.assertEqual(hit["via"], "Joshua Singh")   # its PP is closest to what is typed
        self.assertEqual(names("Joshua Rajendra")[0], "Joshua Rajinder Singh Panesar")
        self.assertEqual(names("Joshua Raj")[0], "Joshua Rajinder Singh Panesar")
        self.assertEqual(names("josh")[0], "Josh Vivian")   # written so, before one that only sounds like it
        self.assertEqual(names("jo"), [])   # two letters: too few to look for



# ---------------------------------------------------------------- the stage 1 LNV: every detail, the completed songs, its preview

import io   # noqa: E402

import openpyxl   # noqa: E402

from .tests_v17 import LNV, Base   # noqa: E402
from .tests_v18 import TWICE   # noqa: E402


class BlockIsrcTests(Base):
    """An LNV that keeps a song's ISRC only in its society columns ('ISRC 1'): the ISRC column of the download has it."""
    lnv = [dict(LNV[0], isrc=None, isrc1="INAA19000001"), *LNV[1:]]

    def test_the_isrc_column_is_filled(self):
        rows, changes = self.sheet()
        pyaar = self.lnv_row("Pyaar Ka Geet", "Film A", rows)
        self.assertIn("INAA19000001", str(pyaar["ISRC"]))
        self.assertTrue(any("ISRC filled" in c and "society columns" in c for c in changes), changes)


class CompletedDownloadTests(Base):
    lnv = TWICE

    def rows(self, q):
        res = self.client.get(f"/api/clients/{self.cid}/steps/lnv/{q}")
        self.assertEqual(res.status_code, 200, res.content[:300])
        return res

    def test_completed_songs_only(self):
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}}, {"key": "class:10", "choice": "version", "data": {"at": 2, "type": "Male version"}},
                  {"key": "class:4", "choice": "exact", "data": {"at": 3}})
        titles = lambda content: sorted(r["Work*"] for r in self.sheet(content)[0] if r["Work*"])
        self.assertEqual(titles(self.rows("?stage=1").content), ["Neend Na Aaye", "Pyaar Ka Geet", "Pyaar Ka Geet - Male Version"])
        self.assertEqual(titles(self.rows("?stage=1&rows=completed").content), [])   # none completed yet
        family = next(c["family"] for c in self.step()["cases"] if c["title"] == "Pyaar Ka Geet" and c.get("family"))   # (the screen's song name key)
        self.save({"key": f"complete:{family}", "choice": "yes"})
        res = self.rows("?stage=1&rows=completed")
        self.assertIn("_LNV_stage1_completed_", res["Content-Disposition"])
        rows, changes = self.sheet(res.content)
        self.assertEqual(sorted(r["Work*"] for r in rows if r["Work*"]), ["Pyaar Ka Geet", "Pyaar Ka Geet - Male Version"])
        self.assertEqual([r["SN"] for r in rows if r["Work*"]], [1, 2])
        self.assertTrue(any("Completed songs only" in c for c in changes))

    def test_the_preview_is_the_file(self):
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}}, {"key": "class:10", "choice": "version", "data": {"at": 2, "type": "Male version"}})
        for q in ("?stage=1", "?stage=1&rows=all", "?stage=1&rows=all&order=album"):
            p = self.rows(q + "&preview=1").json()
            self.assertIn("Orginal Title", p["columns"])
            self.assertIn("Checked as", p["columns"])
            rows = [r for r in self.sheet(self.rows(q).content)[0] if r["Work*"]]
            self.assertEqual([x["Work*"] for x in p["rows"]], [r["Work*"] for r in rows], q)   # the same rows, in the same order
            for x, r in zip(p["rows"], rows):
                self.assertEqual((x["Orginal Title"], x["Track version"]), (r["Orginal Title"] or "", r["Track version"] or ""))
        male = next(x for x in self.rows("?stage=1&preview=1").json()["rows"] if x["Work*"] == "Pyaar Ka Geet - Male Version")
        self.assertEqual((male["Track version"], male["Orginal Title"], male["Checked as"]), ("Male version", "Pyaar Ka Geet", "Other version · Male version"))
        self.assertIsInstance(male["changes"], list)


class LeaveBlankTests(Base):
    """v2.3.2: a field left blank on purpose – no LNV value, no Muso value, nothing typed: the cell is empty in the
    download, a person's whole slot with it, and nothing fills it."""

    def test_the_cell_is_emptied(self):
        blank = lambda f: {"key": f"pick:2:{f}", "choice": "blank", "data": {"value": []}}
        self.save(blank("Lyricist"), blank("ISRC"), blank("Film / album"))
        self.assertEqual({k: v for k, v in self.step()["picks"].items() if k.startswith("pick:2:")},
                         {"pick:2:Lyricist": [], "pick:2:ISRC": [], "pick:2:Film / album": []})
        rows, changes = self.sheet()
        pyaar = next(r for r in rows if r["Row in the uploaded LNV"] == 2)
        lyr = list(pyaar).index("Author Name 1")
        self.assertEqual((pyaar["Author Name 1"], list(pyaar.values())[lyr + 1], pyaar["ISRC"], pyaar["Movie Name *"]), (None, None, None, None))
        self.assertEqual(pyaar["Work*"], "Pyaar Ka Geet")   # the rest as it was
        self.assertTrue(any("Lyricist left blank" in c and "Anand Bakshi" in c for c in changes), changes)
        # taken back: the LNV's values again
        self.save({"key": "pick:2:Lyricist", "choice": None}, {"key": "pick:2:ISRC", "choice": None}, {"key": "pick:2:Film / album", "choice": None})
        pyaar = next(r for r in self.sheet()[0] if r["Row in the uploaded LNV"] == 2)
        self.assertEqual((pyaar["Author Name 1"], pyaar["Movie Name *"]), ("Anand Bakshi", "Film A"))
