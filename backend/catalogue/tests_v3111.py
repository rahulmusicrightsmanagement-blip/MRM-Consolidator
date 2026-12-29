"""v3.11.1 – a typed song's fields left blank by hand; an instrumental needs no composer or lyricist; title and ISRC always."""
from django.test import SimpleTestCase

from .engine import typed

HEAD = ["SN", "Work*", "ISRC", "Movie Name *", "Work Type *", "Website1", "Composer Name 1", "Artist CAE 1", "Role 1", "Author Name 1", "Artist CAE 2", "Role 2"]
SONG = {"title": "T", "album": "Al", "isrc": "INH100510220", "links": ["https://x.y/z"], "to": "A", "place": "version", "people": {"composers": [{"name": "C"}]}}


class TypedTests(SimpleTestCase):
    def wrong(self, **more):
        try:
            return typed.clean({**SONG, **more}, HEAD)
        except typed.TypedError as e:
            return sorted(e.fields)

    def test_instrumental(self):
        self.assertEqual(self.wrong(people={}), ["composers"])
        self.assertEqual(self.wrong(people={}, more={"WORKTYPE": "Vocals"}), ["composers"])
        self.assertEqual(self.wrong(people={}, more={"WORKTYPE": "Instrumental"})["people"]["composers"], [])

    def test_left_blank_by_hand(self):
        out = self.wrong(album="", links=[], people={}, blank=["album", "links", "people", "x"])
        self.assertEqual((out["album"], out["links"], out["blank"]), ("", [], ["album", "links", "people"]))
        self.assertNotIn("blank", self.wrong(blank=["album", "links", "people"]))   # filled again
        self.assertEqual(self.wrong(album=""), ["album"])
        self.assertEqual(self.wrong(title="", isrc="", blank=["title", "isrc"]), ["isrc", "title"])
        for bad in ("album", [["album"]], {"album": 1}, None, 7):
            self.assertEqual(self.wrong(album="", blank=bad), ["album"])
