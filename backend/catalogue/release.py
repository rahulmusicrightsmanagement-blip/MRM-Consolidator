"""v2.5.8: every response names the version the server runs (X-MRM-Version). A page left open since before an update
sees it differs from its own and offers a reload – an open tab otherwise keeps showing the old version."""
from pathlib import Path

from django.conf import settings


def _read_version():
    # the repository's VERSION (./start.sh), /app/VERSION in the Docker image
    for path in (Path(settings.BASE_DIR).parent / "VERSION", Path("/app/VERSION")):
        try:
            return path.read_text(encoding="utf-8").strip()
        except OSError:
            continue
    return ""


APP_VERSION = _read_version()


class VersionMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if APP_VERSION:
            response["X-MRM-Version"] = APP_VERSION
        return response
