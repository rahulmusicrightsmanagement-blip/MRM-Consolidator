"""v3.4.0: one ISRC – or one Spotify track link – looked up on the web. Nothing here comes from the LNV, Muso or IPRS.

GET /api/web-song/?q=<ISRC or Spotify track link>

An ISRC is asked by the code itself (Spotify, Deezer, MusicBrainz): only a recording that says it has that very ISRC is shown.
A Spotify link is asked from Spotify's API – without its keys (MRM_SPOTIFY_CLIENT_ID / _SECRET), or when it does not answer,
read from Spotify's page of the track, which does not say the ISRC. None of them gives the writers, and Deezer may name a compilation as the album: Apple Music's page has both, but not the ISRC – so it is used only for a
recording with the same title, an artist in common and the same length, and marked so ("exact": false): the screen says
it is a match, not the code's own answer.

{"query", "kind": "isrc" | "spotify", "found", "at", "notes": [text],
 "fields": [{"label", "values": [{"text", "sources": [name], "exact"}]}], "links": [{"name", "url", "exact"}]}
"""
import html
import json
import logging
import re
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as TooSlow

import requests
from django.conf import settings
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.http import require_GET

from .engine.normalize import clean_text, printable

logger = logging.getLogger(__name__)

HEADERS = {"User-Agent": "song-lookup/1.0", "Accept-Language": "en"}
TIMEOUT = (4, 7)   # seconds: to connect, to answer
SLOW = 4   # MusicBrainz is often busy: with an answer from Deezer already, it is waited for this long in all …
SLOW_ALONE = 14   # … and this long when nothing else knows the ISRC
SECONDS_APART = 2   # two recordings are one only when their lengths are this close
ISRC = re.compile(r"[A-Z]{2}[A-Z0-9]{3}\d{7}")
TRACK = re.compile(r"(?:^spotify:track:|^(?:https?://)?open\.spotify\.com/(?:[\w-]+/)*track/)([A-Za-z0-9]{22})(?![A-Za-z0-9])")
LABELS = ("Title", "Artists", "Film / album", "ISRC", "Composer", "Lyricist", "Songwriter", "Label", "Release date",
          "Duration", "Genre", "Album UPC")


class SourceDown(Exception):
    """A site did not answer, or not in a way that can be read – not the same as "it has no such song"."""


def parse_query(q):
    """('isrc', code) or ('spotify', track id) – None when it is neither."""
    q = clean_text(q)
    code = re.sub(r"[\s-]", "", q).upper()
    if ISRC.fullmatch(code):
        return "isrc", code
    m = TRACK.search(q)
    return ("spotify", m.group(1)) if m else None


def _get(url, token="", **params):
    headers = {**HEADERS, "Authorization": f"Bearer {token}"} if token else HEADERS
    try:
        res = requests.get(url, params=params or None, headers=headers, timeout=TIMEOUT)
    except requests.RequestException as e:
        raise SourceDown(str(e)) from e
    if res.status_code >= 400 and res.status_code != 404:
        raise SourceDown(f"HTTP {res.status_code}")
    return res


def _json(url, **params):
    try:
        data = _get(url, **params).json()
    except ValueError as e:
        raise SourceDown("not JSON") from e
    if not isinstance(data, dict):
        raise SourceDown("not an object")
    return data


# ---------------------------------------------------------------- the same recording?

def _plain(text):
    text = unicodedata.normalize("NFKD", str(text or "")).casefold()
    text = re.sub("[\u0300-\u036f]", "", text)   # é = e; the vowel signs of Indian scripts stay
    return "".join(c for c in text if unicodedata.category(c)[0] in "LMN")


def _title(text):
    """A title without its film: 'Banjaara (From "Ek Villain")' = 'Banjaara'. Remix, lofi … stay: another recording."""
    return _plain(re.sub(r"[(\[]\s*from\b[^)\]]*[)\]]|\s-\s+from\s.*$", "", str(text or ""), flags=re.I))


def _album(text):
    text = re.sub(r"[(\[][^)\]]*(?:soundtrack|\bfrom\b)[^)\]]*[)\]]|\s-\s+(?:single|ep)\s*$", "", str(text or ""), flags=re.I)
    return _plain(text)


def same_recording(a, b):
    """Two of the records below: the same title (with its remix, lofi …), an artist in common and the same length."""
    if not a.get("seconds") or not b.get("seconds") or abs(a["seconds"] - b["seconds"]) > SECONDS_APART:
        return False
    if not _title(a["title"]) or _title(a["title"]) != _title(b["title"]):
        return False
    names = {_plain(x) for x in _names(a["artists"])} & {_plain(x) for x in _names(b["artists"])}
    return bool(names - {""})


def _names(artists):
    """Each artist by itself: iTunes writes "A, B & C" as one."""
    return [x.strip() for a in artists for x in re.split(r",|&|\bfeat\.?\s", a) if x.strip()]


# ---------------------------------------------------------------- the sites
# each gives a record {source, url, title, artists, album, seconds, isrc, date, label, genre, upc, composers, lyricists,
# writers} (what it does not say is left out) or None when it has no such song

def _deezer_record(track):
    if not track.get("id") or not track.get("isrc"):
        return None
    album = track.get("album") or {}
    rec = {"source": "Deezer", "url": f"https://www.deezer.com/track/{int(track['id'])}", "title": track.get("title") or "",
           "artists": [c["name"] for c in track.get("contributors") or [] if c.get("name")] or [(track.get("artist") or {}).get("name") or ""],
           "album": album.get("title") or "", "seconds": track.get("duration") or 0, "isrc": str(track["isrc"]).upper(),
           "date": track.get("release_date") or ""}
    try:   # the label, UPC and genre stand on its album
        more = _json(f"https://api.deezer.com/album/{int(album['id'])}") if album.get("id") else {}
    except SourceDown:
        more = {}
    rec.update(label=more.get("label") or "", upc=more.get("upc") or "",
               genre=", ".join(g["name"] for g in (more.get("genres") or {}).get("data") or [] if g.get("name")))
    return rec


def _deezer(path, **params):
    data = _json(f"https://api.deezer.com/{path}", **params)
    error = data.get("error")
    if error and error.get("code") != 800:   # 800: no data – no such song
        raise SourceDown(error.get("message") or "error")
    return None if error else data


def deezer_isrc(isrc):
    rec = _deezer_record(_deezer(f"track/isrc:{isrc}") or {})
    return rec if rec and rec["isrc"] == isrc else None


def musicbrainz_isrc(isrc):
    for again in (True, False):   # "busy, try again" is its usual answer
        try:
            data = _json(f"https://musicbrainz.org/ws/2/isrc/{isrc}", fmt="json", inc="artist-credits+releases")
            break
        except SourceDown:
            if not again:
                raise
            time.sleep(1.1)
    recordings = data.get("recordings") or []
    if not recordings:
        return None
    r = recordings[0]
    releases = sorted((x for x in r.get("releases") or [] if x.get("title")), key=lambda x: x.get("date") or "9999")
    return {"source": "MusicBrainz", "url": f"https://musicbrainz.org/recording/{r.get('id')}", "title": r.get("title") or "",
            "artists": [a["name"] for a in r.get("artist-credit") or [] if a.get("name")], "album": releases[0]["title"] if releases else "",
            "seconds": round((r.get("length") or 0) / 1000), "isrc": isrc, "date": r.get("first-release-date") or ""}


def _meta(page, name):
    m = re.search(r'<meta (?:property|name)="%s" content="([^"]*)"' % re.escape(name), page)
    return html.unescape(m.group(1)).strip() if m else ""


_token = {"text": "", "until": 0.0}   # Spotify's pass, good for an hour – each server process keeps its own


def spotify_keys():
    return bool(settings.SPOTIFY_CLIENT_ID and settings.SPOTIFY_CLIENT_SECRET)


def _spotify(path, **params):
    if time.monotonic() >= _token["until"]:
        try:
            res = requests.post("https://accounts.spotify.com/api/token", data={"grant_type": "client_credentials"}, headers=HEADERS,
                                auth=(settings.SPOTIFY_CLIENT_ID, settings.SPOTIFY_CLIENT_SECRET), timeout=TIMEOUT)
            got = res.json()
            _token.update(text=got["access_token"], until=time.monotonic() + int(got.get("expires_in") or 3600) - 60)
        except (requests.RequestException, ValueError, KeyError, TypeError) as e:
            raise SourceDown(f"no pass from Spotify ({type(e).__name__}) – are its keys right?") from e
    try:
        return _json(f"https://api.spotify.com/v1/{path}", token=_token["text"], **params)
    except SourceDown:
        _token["until"] = 0.0   # (the pass may be the reason: a fresh one next time)
        raise


def _spotify_record(t):
    album = t.get("album") or {}
    return {"source": "Spotify", "url": f"https://open.spotify.com/track/{t['id']}", "title": t.get("name") or "",
            "artists": [a["name"] for a in t.get("artists") or [] if a.get("name")], "album": album.get("name") or "",
            "seconds": round((t.get("duration_ms") or 0) / 1000), "date": album.get("release_date") or "",
            "isrc": str((t.get("external_ids") or {}).get("isrc") or "").upper()}


def spotify_isrc(isrc):
    """The ISRC on Spotify: of the albums that hold this very recording, the one that came out first."""
    items = (_spotify("search", q=f"isrc:{isrc}", type="track", limit=10).get("tracks") or {}).get("items") or []
    same = [r for r in (_spotify_record(t) for t in items if t and t.get("id")) if r["isrc"] == isrc]
    return min(same, key=lambda r: r["date"] or "9999") if same else None


def spotify_track(track):
    if spotify_keys():
        try:
            got = _spotify(f"tracks/{track}")
            if got.get("id") and got.get("name"):
                return _spotify_record(got)
        except SourceDown as e:   # its page still says most of it
            logger.info("Web search: Spotify's API – %s", e)
    return _spotify_page(track)


def _spotify_page(track):
    res = _get(f"https://open.spotify.com/track/{track}")
    if res.status_code == 404:
        return None
    res.encoding = "utf-8"
    page = res.text
    title, about = _meta(page, "og:title"), _meta(page, "og:description")
    if _meta(page, "og:type") != "music.song" or not title:
        raise SourceDown("Spotify's page has no song on it")
    # "Mohammed Irfan, Mithoon · Ek Villain · Song · 2014" – the album may hold a "·" of its own
    parts = about.split(" · ")
    artists = _meta(page, "music:musician_description") or parts[0]
    album = " · ".join(parts[1:-2]) if len(parts) >= 4 and parts[-2] == "Song" else ""
    seconds = _meta(page, "music:duration")
    return {"source": "Spotify", "url": f"https://open.spotify.com/track/{track}", "title": title,
            "artists": [x.strip() for x in artists.split(",") if x.strip()], "album": album,
            "seconds": int(seconds) if seconds.isdigit() else 0, "date": _meta(page, "music:release_date")}


def apple_like(rec):
    """This recording on Apple Music: the album it came out on and who wrote it."""
    artist = (_names(rec["artists"]) or [""])[0]
    title = re.sub(r"\s*[(\[]\s*from\b.*$", "", rec["title"], flags=re.I)
    hits = _json("https://itunes.apple.com/search", term=f"{title} {artist}", entity="song", country="IN", limit=50).get("results") or []
    same = []
    for h in hits:
        it = {"title": h.get("trackName") or "", "artists": [h.get("artistName") or ""], "album": h.get("collectionName") or "",
              "seconds": round((h.get("trackTimeMillis") or 0) / 1000), "date": (h.get("releaseDate") or "")[:10], "id": h.get("trackId")}
        if it["id"] and same_recording(it, rec):
            same.append(it)
    if not same:
        return None
    # iTunes gives a compilation the recording's own first date: of the ones that tie, the film its title names, then a soundtrack
    film = re.search(r"\bfrom\s+[\"“']?([^\"”)\]]+)", rec["title"], re.I)
    film = _plain(film.group(1)) if film else ""
    best = min(same, key=lambda x: (film not in _plain(x["album"]), x["date"] or "9999", "soundtrack" not in x["album"].lower(), _album(x["album"]) != _album(rec["album"])))
    out = {"source": "Apple Music", "url": f"https://music.apple.com/in/song/{int(best['id'])}", "album": best["album"], "date": best["date"]}
    try:
        out.update(_apple_credits(out["url"]))
    except SourceDown:   # its album is known all the same
        pass
    return out


def _apple_credits(url):
    m = re.search(r'id="serialized-server-data"[^>]*>(.*?)</script>', _get(url).content.decode("utf-8", "replace"), re.S)
    out = {"composers": [], "lyricists": [], "writers": []}
    try:
        data = json.loads(m.group(1)) if m else {}
        sections = (data["data"] if isinstance(data, dict) else data)[0]["data"]["sections"]
        for item in next((s["items"] for s in sections if s.get("id") == "composer-and-lyrics"), []):
            roles = [r.lower() for r in item.get("roleNames") or []]
            for word, key in (("composer", "composers"), ("lyric", "lyricists"), ("songwriter", "writers")):
                if item.get("name") and any(word in r for r in roles):
                    out[key].append(item["name"])
    except (KeyError, IndexError, TypeError, ValueError):
        logger.warning("Apple Music's song page is written another way now – no writers read")
        return {}
    return out


# ---------------------------------------------------------------- the answer

def _date(text):
    """2014-05-18 → 18-05-2014, as the LNV writes it (a year, or a month, alone stays as it is)."""
    m = re.fullmatch(r"(\d{4})-(\d\d)-(\d\d)", text or "")
    return "" if not text or text.startswith("0000") else f"{m[3]}-{m[2]}-{m[1]}" if m else text


def _values(rec):
    seconds = rec.get("seconds") or 0
    return {"Title": rec.get("title"), "Artists": ", ".join(rec.get("artists") or []), "Film / album": rec.get("album"), "ISRC": rec.get("isrc"),
            "Composer": ", ".join(rec.get("composers") or []), "Lyricist": ", ".join(rec.get("lyricists") or []),
            "Songwriter": ", ".join(rec.get("writers") or []), "Label": rec.get("label"), "Release date": _date(rec.get("date")),
            "Duration": f"{seconds // 60:02d}:{seconds % 60:02d}" if seconds else "", "Genre": rec.get("genre"), "Album UPC": rec.get("upc")}


def fields_of(records):
    """Every field, each different value once with the sites that say it. records: [(record, exact, labels or None)]"""
    out = []
    for label in LABELS:
        values = []
        for rec, exact, only in records:
            text = clean_text(_values(rec).get(label)) if only is None or label in only else ""
            if not text:
                continue
            same = _album if label == "Film / album" else _plain   # ("3G – EP" is "3G (Original Motion Picture Soundtrack)")
            have = next((v for v in values if same(v["text"]) == same(text)), None)
            if have:
                have["sources"].append(rec["source"])
                have["exact"] = have["exact"] or exact
            else:
                values.append({"text": text, "sources": [rec["source"]], "exact": exact})
        if values:
            out.append({"label": label, "values": values})
    return out


APPLE = ("Film / album", "Composer", "Lyricist", "Songwriter", "Release date")


def look_up(kind, value):
    """The answer for one ISRC or one Spotify track. SourceDown when no site could say anything."""
    notes, exact, heard = [], [], []

    def ask(name, wait):
        """What a site said (None: it has no such song, or did not answer – then a note says so)."""
        try:
            rec = wait()
            heard.append(name)
            return rec
        except (SourceDown, TooSlow) as e:
            logger.info("Web search: %s – %r", name, e)
        except Exception:   # a site that answers in another shape than it used to: the others still count
            logger.exception("Web search: %s could not be read", name)
        notes.append(f"{name} did not answer")
        return None

    began = time.monotonic()
    pool = ThreadPoolExecutor(2)
    try:
        slow = pool.submit(musicbrainz_isrc, value) if kind == "isrc" else None
        if slow:
            also = pool.submit(spotify_isrc, value) if spotify_keys() else None
            deezer = ask("Deezer", lambda: deezer_isrc(value))
            known = [r for r in (ask("Spotify", also.result) if also else None, deezer) if r]   # Spotify's first album before Deezer's
        else:
            known = [r for r in [ask("Spotify", lambda: spotify_track(value))] if r]
        first = known[0] if known else None
        like = ask("Apple Music", lambda: apple_like(first)) if first else None
        if slow:
            left = (SLOW if first else SLOW_ALONE) - (time.monotonic() - began)
            second = ask("MusicBrainz", lambda: slow.result(timeout=max(left, 0)))
            exact = known + ([second] if second else [])
            if second and not first:
                like = ask("Apple Music", lambda: apple_like(second))
        else:
            exact = known
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    if not heard:
        raise SourceDown("; ".join(notes))
    if kind == "spotify" and exact and not exact[0].get("isrc"):
        notes.append("Spotify’s page does not show the ISRC")
    records = [(rec, True, None) for rec in exact] + ([(like, False, APPLE)] if like else [])
    return {"query": value if kind == "isrc" else f"https://open.spotify.com/track/{value}", "kind": kind, "found": bool(exact),
            "at": timezone.now().isoformat(), "notes": notes, "fields": fields_of(records),
            "links": [{"name": rec["source"], "url": rec["url"], "exact": sure} for rec, sure, _ in records]}


@require_GET
def web_song(request):
    query = parse_query(request.GET.get("q", ""))
    if not query:
        return JsonResponse({"error": "Only an ISRC (like INH100510220) or a Spotify track link can be searched"}, status=400)
    try:
        return JsonResponse(printable(look_up(*query)))
    except SourceDown:
        return JsonResponse({"error": "The music sites do not answer right now – try again in a minute"}, status=502)
