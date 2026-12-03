"""v2.5.3 – every download writes a person's or company's name "Raju Singh": never "RAJU SINGH", "RAJU Singh" or
"raju singh". Initials and a company's letters (KK, AR, NK, TV, UTV) stay; song titles and films are kept as written."""
import io

import openpyxl
from django.test import SimpleTestCase

from .engine import export
from .engine.normalize import name_case, name_header
from .tests_v17 import LNV, MUSO, Base


class NameCaseTests(SimpleTestCase):
    def test_people(self):
        for raw, want in [("RAJU SINGH", "Raju Singh"), ("RAJU Singh", "Raju Singh"), ("raju singh", "Raju Singh"),
                          ("JOSHUA RAJINDER SINGH PANESAR", "Joshua Rajinder Singh Panesar"),
                          ("RAJU SINGH & RAVINDRA SHINDE", "Raju Singh & Ravindra Shinde"), ("KK, Raju Singh", "KK, Raju Singh"),
                          ("AR RAHMAN", "AR Rahman"), ("A R RAHMAN", "A R Rahman"), ("NK Hansdah", "NK Hansdah"), ("RDB", "RDB"),
                          ("MARIANNE D'CRUZ", "Marianne D'Cruz"), ("Marianne D'Cruz", "Marianne D'Cruz"), ("samim sk", "Samim SK"),
                          ("M. G. SREEKUMAR", "M. G. Sreekumar"), ("RAM KUMAR", "Ram Kumar"), ("OM PRAKASH", "Om Prakash"),
                          ("GODSWILL MERGULHÃO", "Godswill Mergulhão"), ("N/A", "N/A"), ("", ""), (None, None), (12, 12)]:
            self.assertEqual(name_case(raw), want, raw)

    def test_companies(self):
        for raw, want in [("SUPER CASSETTES INDUSTRIES LTD", "Super Cassettes Industries Ltd"),
                          ("SONY MUSIC ENTERTAINMENT INDIA PRIVATE LIMITED", "Sony Music Entertainment India Private Limited"),
                          ("TIPS CASSETTETS MFG CO", "Tips Cassettets MFG Co"), ("UNIVERSAL MUSIC-CAREERS", "Universal Music-Careers"),
                          ("ULTRA MEDIA AND ENTERTAINMENT PVT LTD", "Ultra Media And Entertainment Pvt Ltd"), ("T-SERIES", "T-Series"),
                          ("Zee TV", "Zee TV"), ("&tv", "&TV"), ("UTV", "UTV"), ("AVK Records", "AVK Records"), ("YRF Music", "YRF Music"),
                          ("Vlrgin Records (INDIa ) Pvt Ltd", "Vlrgin Records (India ) Pvt Ltd"),
                          ("Sony Music Entertainment India Pvt. Ltd.", "Sony Music Entertainment India Pvt. Ltd.")]:
            self.assertEqual(name_case(raw, company=True), want, raw)

    def test_written_once_it_stays(self):
        for raw in ("RAJU SINGH", "MARIANNE D'CRUZ", "ZEE MUSIC COMPANY", "samim sk", "Sony AATh", "AR RAHMAN"):
            for company in (False, True):
                once = name_case(raw, company)
                self.assertEqual(name_case(once, company), once, raw)

    def test_which_columns_hold_names(self):
        for header, kind in [("Singer Name 3", "person"), ("Author Name 1", "person"), ("Lyricist – LNV keeps", "person"),
                             ("Composer (Duplicates)", "person"), ("Writers", "person"), ("Main Artist (All)", "person"),
                             ("Publisher Name 12", "company"), ("Label *", "company"), ("Label – Muso", "company"),
                             ("Music Label", "company"), ("Work*", None), ("Movie Name *", None), ("Alternate Work", None),
                             ("Production Title", None), ("Spelling", None), ("ISRC", None)]:
            self.assertEqual(name_header(header), kind, header)


# the LNV as some clients keep it: names in capitals (and one title in capitals, which stays so)
LOUD = [dict(LNV[0], author="ANAND BAKSHI", publisher="SUPER CASSETTES INDUSTRIES LTD", singer="raju SINGH, KK"), *LNV[1:],
        dict(title="SHOR MACHAA", isrc="INAA19000077", film="FILM Z", year=1999, composer="RAVI KUMAR VERMA", author="GULZAR", publisher="UTV")]


class NamesDownloadTests(Base):
    lnv = LOUD
    muso = [dict(MUSO[0], publisher="SAREGAMA INDIA LTD"), *MUSO[1:]]

    def test_stage1_lnv(self):
        res = self.client.get(f"/api/clients/{self.cid}/steps/lnv/?stage=1&rows=all")
        self.assertEqual(res.status_code, 200, res.content[:300])
        rows, changes = self.sheet(res.content)
        pyaar = next(r for r in rows if r["Work*"] == "Pyaar Ka Geet")
        self.assertEqual((pyaar["Author Name 1"], pyaar["Publisher Name 1"], pyaar["Singer Name 1 "]),   # (the format's header has a space)
                         ("Anand Bakshi", "Super Cassettes Industries Ltd", "Raju Singh, KK"))
        shor = next(r for r in rows if r["Work*"] == "SHOR MACHAA")   # the title and film as the LNV has them
        self.assertEqual((shor["Movie Name *"], shor["Composer Name 1"], shor["Author Name 1"], shor["Publisher Name 1"]),
                         ("FILM Z", "Ravi Kumar Verma", "Gulzar", "UTV"))
        self.assertTrue(any(c.startswith("Names") and "Raju Singh, not RAJU SINGH" in c for c in changes), changes)
        # the preview is the file
        p = self.client.get(f"/api/clients/{self.cid}/steps/lnv/?stage=1&rows=all&preview=1").json()
        x = next(r for r in p["rows"] if r["Work*"] == "Pyaar Ka Geet")
        self.assertEqual((x["Lyricist"], x["Singer"]), ("Anand Bakshi", "Raju Singh, KK"))

    def test_a_kept_file_changes_only_its_names(self):
        path = f"{self.tmp}/lnv.xlsx"
        before = openpyxl.load_workbook(path)
        after = openpyxl.load_workbook(io.BytesIO(export.names_cased(path)))
        self.assertEqual(after.sheetnames, before.sheetnames)   # no change list added
        old = [list(r) for r in before.worksheets[0].iter_rows(values_only=True)]
        new = [list(r) for r in after.worksheets[0].iter_rows(values_only=True)]
        head = old[0]
        names = {head.index(h) for h in ("Author Name 1", "Publisher Name 1", "Singer Name 1", "Composer Name 1")}
        for a, b in zip(old[1:], new[1:]):
            for c, (x, y) in enumerate(zip(a, b)):
                if c in names and isinstance(x, str):
                    self.assertEqual(y, name_case(x, head[c].startswith("Publisher")))
                else:
                    self.assertEqual(x, y, (head[c], x, y))
        self.assertEqual(new[1][head.index("Author Name 1")], "Anand Bakshi")

    def test_excel_lists(self):
        body = {"name": "Matches", "sheets": [{"name": "Original", "header": ["Song name", "Lyricist – LNV", "Publisher – Muso", "Film / album – LNV"],
                                                "rows": [["PYAAR KA GEET", "ANAND BAKSHI", "SAREGAMA INDIA LTD", "FILM A"]]}]}
        res = self.client.post(f"/api/clients/{self.cid}/lists/", body, content_type="application/json")
        self.assertEqual(res.status_code, 200, res.content[:300])
        line = list(openpyxl.load_workbook(io.BytesIO(res.content)).worksheets[0].iter_rows(min_row=2, values_only=True))[0]
        self.assertEqual(line, ("PYAAR KA GEET", "Anand Bakshi", "Saregama India Ltd", "FILM A"))

    def test_step1_merged_excel(self):
        res = self.client.get(f"/api/clients/{self.cid}/steps/merged/")
        self.assertEqual(res.status_code, 200, res.content[:300])
        ws = openpyxl.load_workbook(io.BytesIO(res.content))["All Songs"]
        rows = list(ws.iter_rows(values_only=True))
        pub = rows[0].index("Publisher")
        self.assertEqual({r[pub] for r in rows[1:]}, {"Saregama India Ltd"})
