"""v3.1.8 – IPRS text in the LNV's way of writing ("Bolo Har Har Har"), an alternate title spelt another way never added
twice, Stage 2 open to every member."""
import os
from pathlib import Path

from django.conf import settings
from django.test import SimpleTestCase

from .engine.iprs_review import _title_question, same_title
from .engine.normalize import standard_case, title_case

SAMPLE = Path(settings.BASE_DIR).parent.parent / "Docs" / "IPRS" / "MITHUN NARESH SHARMA_WORKLISTING.xlsx"


class StandardCaseTests(SimpleTestCase):
    def test_titles(self):
        self.assertEqual(title_case("BOLO HAR HAR HAR REFIX REMIX BY TATVA K"), "Bolo Har Har Har Refix Remix By Tatva K")
        self.assertEqual(title_case("BOLO HAR HAR HAR (PSY REMIX)"), "Bolo Har Har Har (Psy Remix)")
        self.assertEqual(title_case("TERI GALLIYAN - DJ MTV LOFI PART II"), "Teri Galliyan - DJ MTV Lofi Part II")
        self.assertEqual(title_case("NA JAANE KYUN"), "Na Jaane Kyun")
        self.assertEqual(title_case("HINDI / BHOJPURI"), "Hindi / Bhojpuri")
        self.assertEqual(title_case("Already Written iPhone"), "Already Written iPhone")   # small letters: kept

    def test_names(self):
        self.assertEqual(standard_case("SHARMA, MITHUN NARESH"), "Sharma, Mithun Naresh")
        self.assertEqual(standard_case("AMAN TRIKHA,FEAT. MOHIT CHAUHAN"), "Aman Trikha,Feat. Mohit Chauhan")
        self.assertEqual(standard_case("SUPER CASSETTES INDUSTRIES LTD", True), "Super Cassettes Industries Ltd")
        self.assertEqual(standard_case("ZEE MUSIC COMPANY", True), "ZEE Music Company")

    def test_upload_is_written_the_lnv_way(self):
        if not SAMPLE.exists():
            self.skipTest("sample IPRS file missing")
        from .engine.iprs import parse_iprs
        works = {w["internal_no"]: w for w in parse_iprs(str(SAMPLE))["works"]}
        w = works["31623077"]
        self.assertEqual((w["title"], w["production"], w["language"]), ("Bolo Har Har Har Refix Remix By Tatva K", "Dance Arena Season 1", "Hindi"))
        self.assertEqual(w["performer"], "Anugrah,Badshah,Megha Sriram Dalton,Mohit Chauhan,Sukhwinder Singh")
        self.assertEqual([c["name"] for c in w["contributors"]], ["Srivastava, Sandeep", "Sharma, Mithun Naresh", "Super Cassettes Industries Ltd"])
        self.assertEqual(w["category"], "UNCLASSIFIED / POP")   # IPRS's own codes stay
        self.assertEqual(works["13231837"]["alt_title"], "Bhola Har Har Har")


class AlternateTitleTests(SimpleTestCase):
    def test_same_title_spelt_another_way(self):
        self.assertTrue(same_title("Bola Har Har Har", "BOLO HAR HAR HAR"))
        self.assertTrue(same_title("Pyaar Ki Baatein", "PYAR KI BAATEIN"))
        self.assertFalse(same_title("Bolo Har Har Har", "Bolo Har Har Har Refix"))
        self.assertFalse(same_title("Dil", "Dal"))

    def test_not_asked_again(self):
        work = {"internal_no": "11903285", "title": "Bolo Har Har Har", "production": "Shivaay"}
        row = {"title": "Bola Har Har Har - Bhojpuri Version", "alt_title": "Bola Har Har Har", "movie": "Shivaay", "alt_movie": ""}
        q = _title_question(work, {"to": "original", "row": 95}, row, {})
        self.assertTrue(q["title"]["already"])
        self.assertNotIn("album", q)
        # the LNV title itself spelt another way: nothing to ask
        self.assertEqual(_title_question({**work, "title": "BOLA HAR HAR HAR - BHOJPURI VERSION"}, {"to": "original", "row": 95}, row, {}), {})


class Stage2OpenTests(SimpleTestCase):
    def test_open_to_members_by_default(self):
        if "MRM_STAGE2_ADMIN_ONLY" in os.environ:
            self.skipTest("set in this environment")
        src = (Path(settings.BASE_DIR) / "mrm" / "settings.py").read_text()
        self.assertIn("os.environ.get('MRM_STAGE2_ADMIN_ONLY', '0') == '1'", src)
