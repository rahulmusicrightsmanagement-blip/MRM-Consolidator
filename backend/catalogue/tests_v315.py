"""v3.1.5: "Same ISRC on two LNV rows" (wrong_isrc) is no longer asked in Stage 1's Other questions."""
from .tests_v17 import LNV, Base, C, S


class NoIsrcQuestionTests(Base):
    # row 10 and row 11: a song and its Lounge Mix with one ISRC – before v3.1.5 a "twice" case with isrc=True
    lnv = LNV + [
        dict(title="Beete Lamhein", isrc="INAA19000090", film="The Train", year=2007, composer=C, author="Sayeed Quadri", publisher=S),
        dict(title="Beete Lamhein (Lounge Mix)", isrc="INAA19000090", film="The Train", year=2007, composer=C, author="Sayeed Quadri", publisher=S),
    ]

    def test_no_isrc_question(self):
        cases = self.step()["cases"]
        self.assertFalse([c for c in cases if c["kind"] == "twice" and c.get("isrc")])
        self.assertFalse([c for c in cases if str(c["id"]).startswith("isrc:")])
