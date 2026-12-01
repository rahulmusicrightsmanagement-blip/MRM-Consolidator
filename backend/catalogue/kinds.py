"""v2.2.1: the kinds of version (Other version's dropdown) – the app's own (review.VERSION_KINDS) and the ones reviewers
added, one list for every user and client. A name is there once, case and spaces aside.

GET  /api/version-kinds/   {"kinds": [{"name", "own": true – the app's | false, "by", "at"}]}
POST /api/version-kinds/   {name} added (refused when the list has it already)
"""
import json

from django.http import JsonResponse
from django.views.decorators.http import require_http_methods

from .engine import review
from .engine.normalize import clean_text, printable
from .models import VersionKind


def _key(name):
    return " ".join(str(name or "").split()).casefold()


def added():
    """The kinds reviewers added, in the order they were added."""
    return [k.name for k in VersionKind.objects.all()]


def known(name):
    """A kind the list has: the app's own, else one added (one query, only for a kind not the app's)."""
    if name in review.VERSION_KINDS:
        return True
    return isinstance(name, str) and VersionKind.objects.filter(name=name).exists()


def _list():
    own = [{"name": k, "own": True, "by": "", "at": None} for k in review.VERSION_KINDS]
    return JsonResponse({"kinds": own + [{"name": k.name, "own": False, "by": k.created_by, "at": k.created_at.isoformat()}
                                         for k in VersionKind.objects.all()]})


@require_http_methods(["GET", "POST"])
def version_kinds(request):
    if request.method == "POST":
        try:
            data = json.loads(request.body or b"{}")
        except (ValueError, RecursionError):
            data = {}
        data = printable(data) if isinstance(data, dict) else {}
        name = " ".join(clean_text(data.get("name")).split())
        if not name:
            return JsonResponse({"error": "Type the kind of version"}, status=400)
        if len(name) > 60:
            return JsonResponse({"error": "A kind of version can have 60 characters at most"}, status=400)
        have = {_key(k): k for k in [*review.VERSION_KINDS, *added()]}
        if _key(name) in have:
            return JsonResponse({"error": f"“{have[_key(name)]}” is in the list already"}, status=400)
        last = VersionKind.objects.order_by("-position").values_list("position", flat=True).first() or 0
        VersionKind.objects.create(name=name, position=last + 1, created_by=(request.user.first_name or request.user.email or "")[:254])
    return _list()
