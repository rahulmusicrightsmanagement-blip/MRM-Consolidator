"""v2.5.8 – an update reaches open pages: every response names the server's version (X-MRM-Version), and index.html is
never cached, so the next visit after an update loads the new version's files."""
import tempfile
from pathlib import Path

from django.conf import settings
from django.test import TestCase, override_settings

from .release import APP_VERSION


class ServerVersionTests(TestCase):
    def test_every_response_names_the_version(self):
        self.assertEqual(APP_VERSION, (Path(settings.BASE_DIR).parent / "VERSION").read_text().strip())
        for url in ("/api/auth/me/", "/api/clients/"):   # signed out too: the login page learns it as well
            self.assertEqual(self.client.get(url)["X-MRM-Version"], APP_VERSION, url)

    def test_index_html_is_not_cached(self):
        dist = Path(tempfile.mkdtemp())
        (dist / "index.html").write_text("<!doctype html><title>MRM</title>")
        (dist / "app.js").write_text("console.log(1)")
        with override_settings(FRONTEND_DIST=str(dist)):
            for url in ("/", "/clients/3/consolidate"):
                r = self.client.get(url)
                self.assertEqual((r.status_code, r["Cache-Control"], r["X-MRM-Version"]), (200, "no-cache", APP_VERSION), url)
                self.assertIn(b"<title>MRM</title>", b"".join(r.streaming_content))
            # the app's own files are served as before
            r = self.client.get("/app.js")
            self.assertEqual(r.status_code, 200)
            self.assertNotIn("Cache-Control", r)
