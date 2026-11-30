"""v2.2.0 – a match put in Other version says what kind of version it is (Lofi, Remix, Male version …): the screen picks it
from the title, the reviewer changes it there. It is kept in the class decision's data and written into "Checked as"."""
from .tests_v17 import Base
from .tests_v18 import TWICE


class VersionKindTests(Base):
    lnv = TWICE

    def checked_as(self):
        rows, _ = self.sheet()
        return {r["Row in the uploaded LNV"]: r["Checked as"] for r in rows if r["Row in the uploaded LNV"]}

    def test_the_kind_goes_into_checked_as(self):
        # row 10 'Pyaar Ka Geet - Male Version': an other version of row 2
        self.save({"key": "class:2", "choice": "exact", "data": {"at": 1}},
                  {"key": "class:10", "choice": "version", "data": {"at": 2, "type": "Male version"}})
        self.assertEqual(self.step()["class_type"], {"class:10": "Male version"})
        self.assertEqual(self.checked_as()[10], "Other version · Male version")
        # changed by the reviewer
        self.save({"key": "class:10", "choice": "version", "data": {"at": 2, "type": "Female version"}})
        self.assertEqual(self.checked_as()[10], "Other version · Female version")

    def test_no_kind_and_other_sections(self):
        # an other version saved before v2.2 (no kind): the section only
        self.save({"key": "class:10", "choice": "version", "data": {"at": 2}})
        self.assertEqual(self.checked_as()[10], "Other version")
        self.assertEqual(self.step()["class_type"], {})
        # a kind sent with Original is not kept: it is an other version's only
        self.save({"key": "class:10", "choice": "exact", "data": {"at": 3, "type": "Lofi"}})
        self.assertEqual(self.step()["class_type"], {})

    def test_an_unknown_kind_is_refused(self):
        self.save({"key": "class:10", "choice": "version", "data": {"at": 2, "type": "Something else"}}, status=400)
        self.save({"key": "class:10", "choice": "version", "data": {"at": 2, "type": ["Lofi"]}}, status=400)
