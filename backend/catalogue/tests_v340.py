"""v3.4.0 – an ISRC or a Spotify link looked up on the web (websong.py). No test asks a real site."""
import json
from unittest.mock import patch

import requests
from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase, override_settings

from . import websong

ISRC = "INH101400001"
TRACK = "3n3Ppam7vgaVa1iaRUc9Lp"
DEEZER = {"id": 7, "title": 'Banjaara (From "Ek Villain")', "isrc": ISRC, "duration": 336, "release_date": "2015-01-02",
          "contributors": [{"name": "Mohammed Irfan"}], "album": {"id": 8, "title": "Love Hits"}}
ALBUM = {"label": "Super Cassettes", "upc": "890", "genres": {"data": [{"name": "Bollywood"}]}}
MB = {"recordings": [{"id": "mb-1", "title": "Banjaara", "length": 336400, "first-release-date": "2014-05-18",
                      "artist-credit": [{"name": "Mohammed Irfan"}], "releases": [{"title": "Later", "date": "2016"}, {"title": "Ek Villain", "date": "2014-05-18"}]}]}


def hit(**x):
    return {"trackId": 5, "trackName": "Banjaara", "artistName": "Mohammed Irfan & Mithoon", "trackTimeMillis": 336567,
            "collectionName": "Ek Villain (Original Motion Picture Soundtrack)", "releaseDate": "2014-05-18T07:00:00Z", **x}


APPLE = '<script type="application/json" id="serialized-server-data">%s</script>' % json.dumps({"data": [{"data": {"sections": [
    {"id": "performer", "items": [{"name": "Mohammed Irfan", "roleNames": ["Vocals"]}]},
    {"id": "composer-and-lyrics", "items": [{"name": "Mithoon", "roleNames": ["Composer", "Lyrics"]}, {"name": "X", "roleNames": ["Songwriter"]}]}]}}]})
SPOTIFY = """<meta property="og:title" content="Banjaara &amp; Co"/><meta property="og:type" content="music.song"/>
<meta property="og:description" content="Mohammed Irfan, Mithoon · Ek · Villain · Song · 2014"/><meta name="music:duration" content="336"/>
<meta name="music:release_date" content="2014-05-18"/><meta name="music:musician_description" content="Mohammed Irfan, Mithoon"/>"""


def res(body, status=200):
    r = requests.Response()
    r.status_code, r._content = status, (body if isinstance(body, str) else json.dumps(body)).encode()
    return r


def web(**sites):
    """requests.get answering for each site by a word of its address; a site not given is down."""
    def get(url, **_):
        got = next((v for k, v in sites.items() if k.replace("_", ".") in url), None)
        if got is None:
            raise requests.ConnectionError("down")
        return got if isinstance(got, requests.Response) else res(got)
    return patch.object(websong.requests, "get", side_effect=get)


FULL = {"deezer_com/track": DEEZER, "deezer_com/album": ALBUM, "musicbrainz": MB, "itunes": {"results": [hit()]}, "music_apple": APPLE}


def values(got):
    return {f["label"]: [(v["text"], v["sources"], v["exact"]) for v in f["values"]] for f in got["fields"]}


NO_KEYS = override_settings(SPOTIFY_CLIENT_ID="", SPOTIFY_CLIENT_SECRET="")


@NO_KEYS
@patch.object(websong.time, "sleep", lambda s: None)
class WebSongTests(SimpleTestCase):
    def test_what_can_be_searched(self):
        for q in (ISRC, "in-h10-14-00001", f" {ISRC} "):
            self.assertEqual(websong.parse_query(q), ("isrc", ISRC))
        for q in (f"https://open.spotify.com/track/{TRACK}?si=1", f"https://open.spotify.com/intl-de/track/{TRACK}", f"spotify:track:{TRACK}"):
            self.assertEqual(websong.parse_query(q), ("spotify", TRACK))
        for q in ("", "Banjaara", "INH10140000", f"https://evil.example/?u=open.spotify.com/track/{TRACK}", f"https://open.spotify.com/album/{TRACK}",
                  f"https://open.spotify.com.evil.example/track/{TRACK}"):
            self.assertIsNone(websong.parse_query(q), q)

    def test_an_isrc(self):
        with web(**FULL):
            got = websong.look_up("isrc", ISRC)
        v = values(got)
        self.assertTrue(got["found"])
        self.assertEqual(v["ISRC"], [(ISRC, ["Deezer", "MusicBrainz"], True)])
        # the compilation Deezer names, the album MusicBrainz and Apple Music know: each once
        self.assertEqual(v["Film / album"], [("Love Hits", ["Deezer"], True), ("Ek Villain", ["MusicBrainz", "Apple Music"], True)])
        self.assertEqual(v["Release date"], [("02-01-2015", ["Deezer"], True), ("18-05-2014", ["MusicBrainz", "Apple Music"], True)])
        # the writers are matched, not the ISRC's own answer – and the performer is none of them
        self.assertEqual((v["Composer"], v["Lyricist"], v["Songwriter"]), ([("Mithoon", ["Apple Music"], False)],) * 2 + ([("X", ["Apple Music"], False)],))
        self.assertEqual((v["Duration"], v["Label"]), ([("05:36", ["Deezer", "MusicBrainz"], True)], [("Super Cassettes", ["Deezer"], True)]))

    def test_another_isrc_is_never_shown(self):
        with web(**{**FULL, "deezer_com/track": {**DEEZER, "isrc": "INH101400002"}, "musicbrainz": res({"error": "Not Found"}, 404)}):
            got = websong.look_up("isrc", ISRC)
        self.assertEqual((got["found"], got["fields"], got["links"]), (False, [], []))

    def test_apple_music_only_for_the_same_recording(self):
        for x in ({"trackName": "Banjaara (Lofi)"}, {"artistName": "Sukhwinder Singh"}, {"trackTimeMillis": 273711}):
            with web(**{**FULL, "itunes": {"results": [hit(**x)]}}):
                self.assertNotIn("Composer", values(websong.look_up("isrc", ISRC)), x)

    def test_apple_music_names_the_film_not_a_compilation(self):
        best_of = hit(trackId=4, collectionName="Best of 2014")
        for title in ('Banjaara (From "Ek Villain")', "Banjaara"):
            with web(itunes={"results": [best_of, hit()]}, music_apple=APPLE):
                self.assertIn("Ek Villain", websong.apple_like({"title": title, "artists": ["Mithoon"], "album": "Love Hits", "seconds": 336})["album"])

    def test_a_site_down(self):
        with web(**{**FULL, "musicbrainz": res({}, 503)}):
            got = websong.look_up("isrc", ISRC)
        self.assertEqual((got["found"], got["notes"]), (True, ["MusicBrainz did not answer"]))
        with web(**{**FULL, "deezer_com/track": {"error": {"code": 4, "message": "Quota limit exceeded"}}}):
            got = websong.look_up("isrc", ISRC)
        self.assertEqual((got["notes"], values(got)["Composer"]), (["Deezer did not answer"], [("Mithoon", ["Apple Music"], False)]))
        with web(**{**FULL, "music_apple": "<html>another page</html>", "deezer_com/album": res("no json")}):
            self.assertTrue(websong.look_up("isrc", ISRC)["found"])
        with web(), self.assertRaises(websong.SourceDown):
            websong.look_up("isrc", ISRC)

    def test_a_spotify_link(self):
        with web(spotify=SPOTIFY, itunes={"results": []}):
            got = websong.look_up("spotify", TRACK)
        v = values(got)
        self.assertEqual((v["Title"][0][0], v["Film / album"][0][0], v["Artists"][0][0]), ("Banjaara & Co", "Ek · Villain", "Mohammed Irfan, Mithoon"))
        self.assertNotIn("ISRC", v)
        with web(spotify=res("", 404)):
            self.assertFalse(websong.look_up("spotify", TRACK)["found"])


@NO_KEYS
class WebSongViewTests(TestCase):
    def test_the_address(self):
        self.assertEqual(self.client.get("/api/web-song/", {"q": ISRC}).status_code, 401)
        self.client.force_login(get_user_model().objects.create_user("a@x.in", "a@x.in", "pw-12345-x"))
        with web(**FULL) as get:
            self.assertEqual(self.client.get("/api/web-song/", {"q": "http://127.0.0.1/"}).status_code, 400)
            get.assert_not_called()
            self.assertTrue(self.client.get("/api/web-song/", {"q": ISRC}).json()["found"])
        with web(), patch.object(websong.time, "sleep"):
            self.assertEqual(self.client.get("/api/web-song/", {"q": ISRC}).status_code, 502)
