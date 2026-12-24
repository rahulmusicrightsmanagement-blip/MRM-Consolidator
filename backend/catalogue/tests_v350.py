"""v3.5.0 – the web search asks Spotify's API when its keys are set. No test asks a real site."""
from unittest.mock import patch

import requests
from django.test import SimpleTestCase, override_settings

from . import websong
from .tests_v340 import FULL, ISRC, SPOTIFY, TRACK, res, values, web


def track(album="Ek Villain", date="2014-05-28", isrc=ISRC, **x):
    return {"id": TRACK, "name": "Banjaara", "artists": [{"name": "Mohammed Irfan"}], "duration_ms": 336567,
            "album": {"name": album, "release_date": date}, "external_ids": {"isrc": isrc}, **x}


def search(*items):
    return {"api_spotify_com/v1/search": {"tracks": {"items": list(items)}}}


@override_settings(SPOTIFY_CLIENT_ID="id", SPOTIFY_CLIENT_SECRET="s3cret")
@patch.object(websong.time, "sleep", lambda s: None)
class SpotifyApiTests(SimpleTestCase):
    def setUp(self):
        websong._token.update(text="", until=0.0)
        self.addCleanup(websong._token.update, text="", until=0.0)
        p = patch.object(websong.requests, "post", return_value=res({"access_token": "t", "expires_in": 3600}))
        self.post = p.start()
        self.addCleanup(p.stop)

    def test_a_link_gives_its_isrc(self):
        with web(**{"api_spotify_com/v1/tracks": track(), "itunes": {"results": []}}) as get:
            got = websong.look_up("spotify", TRACK)
            websong.look_up("spotify", TRACK)
        self.assertEqual((values(got)["ISRC"], got["notes"]), ([(ISRC, ["Spotify"], True)], []))
        self.assertEqual(self.post.call_count, 1)   # one pass for both
        # the pass goes to Spotify's API only
        for c in get.call_args_list:
            self.assertEqual("Authorization" in c.kwargs["headers"], c.args[0].startswith("https://api.spotify.com/"), c.args[0])

    def test_an_isrc_gives_its_first_album(self):
        with web(**{**search(track("World Music Day", "2025-06-20"), track(), track("Wrong", "2001", isrc="INH101400002")), **FULL}):
            v = values(websong.look_up("isrc", ISRC))
        self.assertEqual(v["Film / album"][0], ("Ek Villain", ["Spotify", "MusicBrainz", "Apple Music"], True))
        self.assertNotIn("Wrong", str(v))

    def test_spotify_has_not_the_isrc(self):
        with web(**{**search(), **FULL}):
            got = websong.look_up("isrc", ISRC)
        self.assertEqual((got["notes"], values(got)["ISRC"]), ([], [(ISRC, ["Deezer", "MusicBrainz"], True)]))

    def test_wrong_keys_or_api_down(self):
        self.post.return_value = res({"error": "invalid_client"}, 400)
        with web(**{"open_spotify": SPOTIFY, "itunes": {"results": []}}):   # its page instead
            got = websong.look_up("spotify", TRACK)
        self.assertEqual((got["found"], got["notes"]), (True, ["Spotify’s page does not show the ISRC"]))
        self.post.side_effect = requests.ConnectionError("down")
        with web(**FULL):
            got = websong.look_up("isrc", ISRC)
        self.assertEqual((got["found"], got["notes"]), (True, ["Spotify did not answer"]))
