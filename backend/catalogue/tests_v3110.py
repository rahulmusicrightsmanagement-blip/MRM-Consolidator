"""v3.11.0 – LNV vs IPRS album wise: Type of Work and Work type typed there – shown, previewed, in the final LNV."""
import io
import shutil

import openpyxl
from django.test import SimpleTestCase

from .engine import iprs_final, iprs_review as ir
from .tests_v300 import ApiTests as Base, Files

TYPED = {"e:r2:type_of_work": {"v": ["Film Song"]}, "e:r3:work_type": {"v": ["Vocals"]}, "e:r3:language": {"v": ["Tamil"]},
         "e:r3:composers": {"v": ["Copied Name"], "ipi": ["00111111111"]}}


class EngineTests(Files, SimpleTestCase):
    def setUp(self):
        self.make()

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_typed_shown_previewed_and_in_the_file(self):
        m, i, typed = ir.with_edits(self.master, self.iprs, TYPED)
        out = ir.build(m, i, self.prep, TYPED, "Client Person", "513185379")
        rows = {r["row"]: r for f in out["families"] for r in f["rows"]}
        self.assertEqual((rows[2]["type_of_work"], rows[3]["work_type"], rows[3]["language"]), ("Film Song", "Vocals", "Tamil"))
        self.assertEqual(typed["e:r2:type_of_work"]["v"], ["Film Song"])
        p = {r["key"]: r["cells"] for r in ir.preview(m, i, out, "r2")["rows"]}
        self.assertEqual((p["r2"]["Type of Work"]["v"], p["r3"]["Work type"]["v"]), (["Film Song"], ["Vocals"]))
        self.assertEqual(p["r3"]["Work type"]["key"], "e:r3:work_type")
        ws = openpyxl.load_workbook(io.BytesIO(iprs_final.write_final(f"{self.tmp}/lnv2.xlsx", m, i, out))).worksheets[0]
        head = ["".join(ch for ch in str(c.value or "").lower() if ch.isalpha()) for c in ws[1]]
        at = lambda r, name: ws.cell(r, head.index(name) + 1).value
        self.assertEqual((at(2, "typeofwork"), at(3, "worktype"), at(3, "language")), ("Film Song", "Vocals", "Tamil"))
        self.assertEqual(head.count("typeofwork"), 1)


class ApiTests(Base):
    def test_a_whole_album_saved_at_once_and_undone_song_by_song(self):
        url = f"/api/clients/{self.cid}/iprs-review/"
        fams = [f for f in self.client.get(url).json()["families"]][:2]
        items = [{"key": f"e:r{f['head']}:work_type", "data": {"v": ["Vocals"]}, "song": f["key"], "title": f["title"],
                  "log": {"group": f"album:{f['key']}", "text": f"{f['title']}: Work type copied"}} for f in fams]
        got = self.client.post(url, {"items": items}, content_type="application/json").json()
        now = lambda x: [r["work_type"] for f in fams for y in x["families"] if y["key"] == f["key"] for r in y["rows"][:1]]
        self.assertEqual(now(got), ["Vocals"] * len(fams))
        ch = self.client.get(url + "?changes=1").json()["changes"]
        self.assertEqual(len(ch), len(fams))   # one change a song
        self.client.post(url, {"undo": [ch[0]["id"]]}, content_type="application/json")
        self.assertEqual(now(self.client.get(url).json()).count("Vocals"), len(fams) - 1)
