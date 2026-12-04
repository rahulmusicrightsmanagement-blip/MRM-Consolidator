"""v2.5.6: step 2's lists of a song's details – Language, Type of Work, Work type: the app's own values and the ones
reviewers added, one list each for every user and client. A name is in a list once, case and spaces aside. The screen
keeps the app's own with their other spellings (frontend/src/lib/songTags.ts); this module keeps their names, to refuse
one added twice.

GET  /api/song-lists/   {"lists": {"Language": [{"name", "own": true – the app's | false, "by", "at"}], …}}
POST /api/song-lists/   {field, name} added to that list (refused when the list has it already)
"""
import json
import re

from django.http import JsonResponse
from django.views.decorators.http import require_http_methods

from .engine.normalize import clean_text, printable
from .models import SongListValue

OWN = {
    "Language": [
        # India's 22 scheduled languages
        "Hindi", "Bengali", "Telugu", "Marathi", "Tamil", "Urdu", "Gujarati", "Kannada", "Odia", "Malayalam", "Punjabi",
        "Assamese", "Maithili", "Santali", "Kashmiri", "Nepali", "Sindhi", "Dogri", "Konkani", "Manipuri", "Bodo", "Sanskrit",
        # regional languages songs are sung in
        "Bhojpuri", "Haryanvi", "Rajasthani", "Marwari", "Awadhi", "Braj", "Bundeli", "Chhattisgarhi", "Garhwali", "Kumaoni",
        "Pahari", "Magahi", "Angika", "Bajjika", "Nagpuri", "Sambalpuri", "Kutchi", "Tulu", "Kodava", "Beary", "Saurashtra",
        "Banjara", "Gondi", "Kurukh", "Mundari", "Ho", "Bhili", "Khasi", "Garo", "Mizo", "Kokborok", "Nagamese", "Lepcha", "Sikkimese",
        "English", "Instrumental", "Arabic", "Persian", "Sinhala", "Malay", "Spanish", "French",
    ],
    "Type of Work": ["Film Song", "Album Song", "Film BGM", "TV BGM", "TV Title", "TV Songs", "WEB Series BGM", "WEB Series Songs",
                     "AD Jingle", "Channel ID"],
    "Work type": ["Vocals", "Instrumental"],
}
# the other spellings LNVs write for the app's own ('ORIYA', 'Flim Song', 'Vocal'): never added as a second value
ALSO = {
    "Language": {"Bangla": "Bengali", "Bengali(Bangla)": "Bengali", "Oriya": "Odia", "Panjabi": "Punjabi", "Asamiya": "Assamese",
                 "Santhali": "Santali", "Meitei": "Manipuri", "Meiteilon": "Manipuri", "Braj Bhasha": "Braj", "Himachali": "Pahari",
                 "Sadri": "Nagpuri", "Lambadi": "Banjara"},
    "Type of Work": {"Flim Song": "Film Song", "Film Songs": "Film Song", "Album Songs": "Album Song", "Flim BGM": "Film BGM",
                     "TV Song": "TV Songs", "Web Series Song": "WEB Series Songs", "Jingle": "AD Jingle", "Ad Jingles": "AD Jingle"},
    "Work type": {"Vocal": "Vocals"},
}
FIELDS = tuple(OWN)


def _key(name):
    return re.sub(r"[^a-z0-9]", "", str(name or "").casefold())


def added():
    """The values reviewers added, list by list, in the order they were added."""
    out = {f: [] for f in FIELDS}
    for v in SongListValue.objects.all():
        if v.field in out:
            out[v.field].append(v.name)
    return out


def known(field, name):
    """The list's own spelling of a value – the app's, one of its other spellings, or one added – else None."""
    k = _key(name)
    own = {_key(x): x for x in OWN.get(field, [])}
    own.update({_key(a): b for a, b in ALSO.get(field, {}).items()})
    return own.get(k) or next((x for x in added().get(field, []) if _key(x) == k), None)


def _list():
    adds = SongListValue.objects.all()
    return JsonResponse({"lists": {f: [{"name": x, "own": True, "by": "", "at": None} for x in OWN[f]]
                                   + [{"name": v.name, "own": False, "by": v.created_by, "at": v.created_at.isoformat()} for v in adds if v.field == f]
                                   for f in FIELDS}})


@require_http_methods(["GET", "POST"])
def song_lists(request):
    if request.method == "POST":
        try:
            data = json.loads(request.body or b"{}")
        except (ValueError, RecursionError):
            data = {}
        data = printable(data) if isinstance(data, dict) else {}
        field, name = data.get("field"), " ".join(clean_text(data.get("name")).split())
        if field not in FIELDS:
            return JsonResponse({"error": "Unknown list"}, status=400)
        if not name or not _key(name):
            return JsonResponse({"error": f"Type the {field.lower()}"}, status=400)
        if len(name) > 60:
            return JsonResponse({"error": f"A {field.lower()} can have 60 characters at most"}, status=400)
        have = known(field, name)
        if have:
            return JsonResponse({"error": f"“{have}” is in the list already"}, status=400)
        last = SongListValue.objects.filter(field=field).order_by("-position").values_list("position", flat=True).first() or 0
        SongListValue.objects.create(field=field, name=name, position=last + 1,
                                     created_by=(request.user.first_name or request.user.email or "")[:254])
    return _list()
