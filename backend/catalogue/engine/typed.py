"""Songs the reviewer adds by typing them ("song:<id>" = typed): the form – every field of the client's own LNV – the
check of what was typed, and the LNV row it becomes. Required: title, album, ISRC, at least one song link, and at least
one composer or lyricist (v2.5.17: a CAE / IPI number is optional – when typed it must be 8 to 11 digits). v2.5.17: where
it goes – the song's Original (merged into its row) or an Other version of it (a row of its own, of a kind: Remix …)."""
import re

from .master import WORK_FIELDS, _key, read_layout
from .normalize import clean_text, is_link, isrc_list, isrc_rest, norm_ipi, pipe_isrcs, to_number

GROUPS = {"composers": ("Composer", "C"), "authors": ("Lyricist", "A"), "singers": ("Singer", "S"), "publishers": ("Publisher", "E")}
# columns the form's own parts fill: the rest of the LNV's work columns are offered as they are
OWN = {"SN", "WORK", "ISRC", "MOVIENAME", "WEBSITE1", "WEBSITE2", "YOUTUBE", "SPOTIFYID", "ORIGINALWORK", "ORIGINALMOVIEALBUM",
       # v2.5.14: the Alternative work name and Alternate Film / album have boxes of their own, beside the title and album
       "ALTERNATEWORK", "ALTERNATEMOVIENAME", "ALTERNATEFILMALBUM"}
MAX_LINKS = 20
# v3.6.0: a song made from one ISRC of a row that has several ("Create new metadata", data.split) can go to more places:
# a song of its own (original), an Other version, out of the LNV (not_ours, deleted), or left to check (check)
SPLIT_PLACES = ("original", "version", "not_ours", "deleted", "check")
# columns that say which recording / song a row is – and that recording's IDs on the platforms and files: never copied from
# the row an ISRC is taken from
NOT_COPIED = {"VERSION", "ORGINALTITLE", "ORIGINALTITLE", "TRACKVERSION", "YOUTUBEASSETID", "APPLEID", "AMAZONID", "SHARECHATMOJTRACKID", "FACEBOOKTRACKID",
              "HUNGAMATRACKID", "WYNKTRACKID", "JIOSAAVNTRACKID", "GAANATRACKID", "UPC", "ALBUMARTWORKFILENAME", "AUDIOFILENAME"}


class TypedError(ValueError):
    def __init__(self, fields):
        super().__init__(" · ".join(fields.values()))
        self.fields = fields


def form(header):
    """What the form asks for, from the LNV's header row: the other work columns, and how many of each contributor."""
    layout = read_layout(header)
    first = min([s["name"] for slots in layout["slots"].values() for s in slots] or [len(header)])
    more, seen = [], set()
    for h in header[:first]:
        k = _key(h or "")
        if k and k not in OWN and k not in seen:
            seen.add(k)
            more.append({"key": k, "label": clean_text(h).rstrip("* ").strip()})
    return {"more": more, "slots": {g: len(layout["slots"].get(g, [])) for g in GROUPS}}


def split_of(raw):
    """v3.6.0: where a song's ISRC was taken from, as it is kept: {"isrc", "kind": lnv | muso, "rows" | "id", "had": the
    ISRCs the cell had, "title"} – TypedError when it cannot be read or nothing would be left in the cell."""
    raw = raw if isinstance(raw, dict) else {}
    isrc, had = isrc_list(raw.get("isrc")), isrc_list([x for x in raw["had"] if isinstance(x, str)][:60] if isinstance(raw.get("had"), list) else None)
    num = lambda x: isinstance(x, int) and not isinstance(x, bool) and 0 <= x < 1 << 31
    out = {"isrc": isrc[0] if len(isrc) == 1 else "", "had": had, "title": clean_text(raw.get("title"))[:300]}
    if raw.get("kind") == "muso" and num(raw.get("id")):
        out.update(kind="muso", id=raw["id"])
    elif raw.get("kind") == "lnv" and isinstance(raw.get("rows"), list) and 0 < len(raw["rows"]) <= 200 and all(num(r) and r > 1 for r in raw["rows"]):
        out.update(kind="lnv", rows=raw["rows"])
    if "kind" not in out or out["isrc"] not in had or len(had) < 2:
        raise TypedError({"isrc": "This ISRC cannot be taken out: the cell needs at least two ISRCs, this one among them"})
    return out


def moved(decisions):
    """v3.6.0: the ISRCs made songs of their own in Muso vs LNV."""
    return {d["data"]["split"]["isrc"] for k, d in decisions.items() if k.startswith("song:") and d.get("choice") == "typed" and (d.get("data") or {}).get("split")}


def also_of(raw):
    """v3.6.0: the other songs it is a version of too: [{"key", "title"}]."""
    out = []
    for x in raw if isinstance(raw, list) else []:
        if isinstance(x, dict) and isinstance(x.get("key"), str) and x["key"] and not any(y["key"] == x["key"] for y in out):
            out.append({"key": x["key"][:200], "title": clean_text(x.get("title"))[:300]})
    return out[:50]


def from_row(header, raw, song):
    """v3.6.0: an LNV row's details as a typed song's: title, names with CAE / IPI and shares, every other column. Its
    links and ISRCs are its own recording's: not copied."""
    more = {}
    for m in form(header)["more"]:
        k = m["key"]
        if k in NOT_COPIED:
            continue
        at = next(i for i, h in enumerate(header) if _key(h or "") == k)
        v = song.get(WORK_FIELDS[k]) if k in WORK_FIELDS else clean_text(raw[at]) if at < len(raw) else ""
        if v:
            more[k] = str(v)[:500]
    share = lambda v: "" if v is None else f"{v:g}"
    return {"title": song["title"], "album": song.get("movie") or "", "alt_title": song.get("alt_title") or "", "alt_movie": song.get("alt_movie") or "",
            "more": more, "people": {g: [{"name": p["name"], "ipi": p["ipi"], "joshua": p.get("joshua") or "", "perf": share(p["perf"]), "mech": share(p["mech"])}
                                         for p in song.get(g, [])] for g in GROUPS}}


def clean(data, header, split=None):
    """The typed song, tidied – or TypedError naming every field that is missing or wrong. split (v3.6.0): it is one ISRC
    of a row, moved – only its title and ISRC are needed (its details can be checked later)."""
    wrong = {}
    f = form(header)
    # v3.11.1: left blank by hand (album · links · people); an instrumental needs no composer or lyricist
    blank = {x for x in data.get("blank") if x in ("album", "links", "people")} if isinstance(data.get("blank"), list) and all(isinstance(x, str) for x in data["blank"]) else set()
    work_type = clean_text((data.get("more") if isinstance(data.get("more"), dict) else {}).get("WORKTYPE"))
    text = lambda k, n=300: clean_text(data.get(k))[:n]
    out = {"title": text("title"), "album": text("album"),
           # v2.5.14: optional – its Alternative work name and Alternate Film / album ("A | B" for several)
           "alt_title": text("alt_title", 500), "alt_movie": text("alt_movie", 500)}
    for k, label in (("title", "Title"), ("album", "Album")):
        if not out[k] and (k == "title" or not split and k not in blank):
            wrong[k] = f"{label} is required"
    out["isrc"] = pipe_isrcs(isrc_list(data.get("isrc"))[:20])   # one, or several with | between them
    if not clean_text(data.get("isrc")):
        wrong["isrc"] = "ISRC is required"
    elif not out["isrc"] or isrc_rest(data.get("isrc")):
        wrong["isrc"] = "ISRC must be 12 characters, e.g. INH100510220"
    links = []
    for u in data.get("links") if isinstance(data.get("links"), list) else []:
        u = clean_text(u)[:500]
        if not u:
            continue
        if not is_link(u):
            wrong["links"] = f"Not a link: {u[:60]}"
        elif u not in links:
            links.append(u)
    out["links"] = links[:MAX_LINKS]
    if not links and not split and "links" not in blank:
        wrong.setdefault("links", "At least one song link is required")
    people = data.get("people") if isinstance(data.get("people"), dict) else {}
    out["people"] = {}
    for g, (label, _) in GROUPS.items():
        rows = []
        for p in people.get(g) if isinstance(people.get(g), list) else []:
            if not isinstance(p, dict):
                continue
            name, raw = clean_text(p.get("name"))[:200], clean_text(p.get("ipi"))
            if not name and not raw:
                continue
            ipi = norm_ipi(raw) if re.fullmatch(r"[\d\s.]{8,14}", raw or "") else ""
            if not name:
                wrong[g] = f"{label}: a CAE / IPI number has no name"
            if raw and len(ipi) != 11:
                wrong[g] = f"{label} {name}: the CAE / IPI number must be 8 to 11 digits"
            share = {}
            for s in ("perf", "mech"):
                v = to_number(p.get(s))
                if clean_text(p.get(s)) and (v is None or not 0 <= v <= 100):
                    wrong[g] = f"{label} {name}: a share must be a number from 0 to 100"
                elif v is not None:
                    share[s] = v
            rows.append({"name": name, "ipi": ipi, "joshua": clean_text(p.get("joshua"))[:60], **share})
        if len(rows) > f["slots"][g]:
            wrong[g] = f"The LNV has room for {f['slots'][g]} {label.lower()}s"
        out["people"][g] = rows
    if not split and "people" not in blank and not work_type.lower().startswith("instrumental") and not out["people"]["composers"] and not out["people"]["authors"]:
        wrong.setdefault("composers", "At least one composer or lyricist is required")
    more, known = data.get("more") if isinstance(data.get("more"), dict) else {}, {m["key"] for m in f["more"]}
    out["more"] = {k: clean_text(v)[:500] for k, v in more.items() if k in known and clean_text(v)}
    # v2.5.17: Original (merged into the song's row) or Other version (a row of its own) – and the kind of version
    left = [k for k in ("album", "links", "people") if k in blank and not (out["people"]["composers"] or out["people"]["authors"] if k == "people" else out[k])]
    if left:
        out["blank"] = left
    out["place"] = "original" if data.get("place") == "original" else "version"
    if split:
        out["place"] = data["place"] if data.get("place") in SPLIT_PLACES else "check"
        out["split"] = split
    out["kind"] = text("kind", 60) if out["place"] in ("version", "check") else ""
    out["to"], out["to_title"] = text("to", 120), text("to_title")
    if not out["to"]:
        wrong["to"] = "The song it is added to is missing"
    if wrong:
        raise TypedError(wrong)
    return out


def spotify_id(links):
    for u in links:
        m = re.search(r"spotify\.com/(?:[\w-]+/)?track/([A-Za-z0-9]{22})", u)
        if m:
            return m.group(1)
    return ""


def record(data):
    """A typed song as a review record (the screens show it like a Muso recording)."""
    names = lambda g: [p["name"] for p in (data.get("people") or {}).get(g, [])]
    return {"src": "Typed", "ref": "Typed", "link": (data.get("links") or [""])[0], "fields": {
        "Title": data.get("title", ""), "Film / album": data.get("album", ""),
        "Alternate title": data.get("alt_title") or (data.get("more") or {}).get("ALTERNATEWORK", ""), "Alternate Film / album": data.get("alt_movie", ""),
        "Lyricist": names("authors"), "Composer": names("composers"),
        "Singer": names("singers"), "Publisher": names("publishers"), "ISRC": isrc_list(data.get("isrc")),
        "Year": (data.get("more") or {}).get("RELEASEYEARYYYY", ""), "Label": (data.get("more") or {}).get("LABEL", "")}}


def write(ws, layout, header, row, sn, song, original, put, fill, cae):
    """One typed song as an LNV row: its own fields, its links (Website1, Website2, YouTube, Spotify ID), each
    contributor with CAE, role and shares, every other column typed, and the song it was added to as its original."""
    at = {}
    for i, h in enumerate(header):
        at.setdefault(_key(h or ""), i)
    links = song["links"]
    tube = [u for u in links if re.search(r"youtu\.?be", u, re.I)]
    rest = [u for u in links if u not in tube]
    if "YOUTUBE" not in at:
        rest, tube = links, []
    if not rest:   # only YouTube links: the website column has the first too
        rest = tube[:1]
    values = {"SN": sn, "WORK": song["title"], "ISRC": song["isrc"], "MOVIENAME": song["album"], "SPOTIFYID": spotify_id(links),
              "YOUTUBE": ", ".join(tube), **({"WEBSITE1": rest[0] if rest else "", "WEBSITE2": ", ".join(rest[1:])} if "WEBSITE2" in at else {"WEBSITE1": ", ".join(rest)})}
    if original:
        values["VERSION"] = "MOD"
    elif song.get("place") == "original":   # v2.5.17: the song itself, no Original row to merge into
        values["VERSION"] = "ORI"
    values.update(song.get("more") or {})
    for k, v in values.items():
        col = at.get(k)
        if v not in (None, "") and col is not None:
            put(ws, row, col, int(v) if k == "RELEASEYEARYYYY" and str(v).isdigit() else v, fill)
    if original:   # the columns naming the original may be the app's own, after the LNV's last one
        for f, k in (("original_work", "title"), ("original_movie", "album")):
            if original[k]:
                put(ws, row, layout["fields"].get(f), original[k], fill)
    for g, (_, role) in GROUPS.items():
        for slot, p in zip(layout["slots"].get(g, []), song["people"].get(g, [])):
            put(ws, row, slot["name"], p["name"], fill)
            put(ws, row, slot["role"], role, fill)
            for k, v in (("cae", cae(p["ipi"]) if p.get("ipi") else None), ("joshua", p.get("joshua")), ("perf", p.get("perf")), ("mech", p.get("mech"))):
                if v not in (None, ""):
                    put(ws, row, slot[k], v, fill)
