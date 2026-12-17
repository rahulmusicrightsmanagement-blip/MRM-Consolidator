"""v2.7.0: what the browser gets while the container waits for the database server (entrypoint.sh): a page that says so
and opens the app by itself once it is up – instead of "refused to connect", which looks like the app is broken."""
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SAYS = "The database server does not answer yet. The app keeps trying and opens here by itself."
PAGE = f"""<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="refresh" content="5"><title>MRM-Consolidator is starting</title>
<style>:root{{color-scheme:light dark}}body{{font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:0 20px}}
main{{max-width:440px}}h1{{font-size:20px;margin:0 0 8px}}p{{margin:0 0 8px}}small{{opacity:.7}}</style>
<main><h1>MRM-Consolidator is starting</h1><p>{SAYS}</p>
<small>Nothing is lost. If this stays for more than a few minutes, the database server needs a look: it is busy or stopped.</small></main></html>"""


class Waiting(BaseHTTPRequestHandler):
    def do_GET(self):
        api = self.path.startswith("/api/")
        body = (json.dumps({"error": SAYS, "database": "down"}) if api else PAGE).encode()
        self.send_response(503)
        self.send_header("Content-Type", "application/json" if api else "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Retry-After", "5")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    do_HEAD = do_POST = do_PATCH = do_DELETE = do_GET

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", "8010"))), Waiting).serve_forever()
