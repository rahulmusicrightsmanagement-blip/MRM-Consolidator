"""Step 1 – the DSP export and the LNV in one pass, one case per song (flowchart page 4: "display possible duplicates
one below another"). A case is a block of records: the song's DSP versions first, then the LNV rows that may be the
same song, ranked, each with its evidence. The app's answer is already selected; the reviewer confirms or changes it.

Cases
    versions   recordings with a similar title and the same writers (songmerge suggestion) – one song?
    isrc       rows sharing an ISRC whose writer credits differ (songmerge conflict) – one song?
    check      a song whose LNV row the app is not sure of
    missing    a song the LNV does not have – add it?
    left_out   the client only sings or performs it, or a medley (not asked; the reviewer can still add it)
    twice      LNV rows that are one song entered twice (or share an ISRC)
    names      two spellings that alone keep a DSP song and an LNV row apart – one person? (answered once, for
               every client)

The rule for "the same song": the same writers (lyricists and composers, as people) and a shared publisher
(dataclean.work_check). An LNV row that fails it is shown as the closest row, never linked by the app.

Answers are the decisions the screens already use: "merge:<item>" (songmerge), "link:<song>" (same rows | none),
"missing:<song>" (add | not_ours | deleted) and "dup:" / "isrc:" for LNV rows. A case is done when the reviewer answered each of
its parts.
"""
import re
from collections import OrderedDict

from . import dataclean, songmerge, typed
from .normalize import clean_text, duration_mmss, isrc_list, norm_date, show_date
from .steps import _names, _user, lnv_record

KIND_HELP = {
    "missing": "One copy leaves a writer blank; every name that is filled in matches.",
    "extra": "One copy lists more writers than the other; nothing contradicts.",
    "overlap": "The copies share some writers, but each lists names the other does not.",
    "different": "The copies credit completely different people – a data error or a different work.",
}
ORDER = {"names": 0, "versions": 1, "isrc": 2, "check": 3, "missing": 4, "twice": 5, "left_out": 6}


def _recording(rows, recs, ids, rid, rtype, source, edits=None):
    """One DSP recording, with the reviewer's corrections (edits: {recording id: {field: value}}) – what the sheet has
    for a corrected field is kept beside it ("edited")."""
    idxs = recs[rid]
    p = rows[idxs[0]]
    dates = sorted(rows[i]["date"] for i in idxs if re.match(r"\d{4}", rows[i]["date"] or ""))
    full = sorted(d for i in idxs if (d := norm_date(rows[i]["date"])))
    sheet_rows = [rows[i]["row"] for i in idxs]
    out = {"src": source, "ref": f"Row {sheet_rows[0]}" + (f" +{len(idxs) - 1}" if len(idxs) > 1 else ""), "id": ids[rid],
            "sheet_rows": sheet_rows, "link": p["link"], "version": rtype, "fields": {
                "Title": p["title"], "Film / album": p["album"],
                "Lyricist": songmerge._names(rows, idxs, "lyricists"), "Composer": songmerge._names(rows, idxs, "composers"),
                "Singer": songmerge._names(rows, idxs, "singers")[:6],
                "Publisher": list(OrderedDict.fromkeys(x for i in idxs for x in rows[i].get("publishers", [])))[:4],
                "ISRC": list(OrderedDict.fromkeys(t for i in idxs for t in rows[i]["isrcs"])),
                "Year": dates[0][:4] if dates else "", "Release date": show_date(full[0]) if full else "",
                "Label": p.get("label") or "", "Link": p["link"],
                # v2.5.11: its length, minutes:seconds (the Duration row of step 2)
                "Duration": duration_mmss(p.get("duration"))}}
    fixed = (edits or {}).get(ids[rid]) or {}
    if fixed:
        out["edited"] = {}
        for f in sorted(fixed, key=lambda f: f == "Year"):
            v = fixed[f]
            if f == "Link":
                out["link"] = v
            out["edited"][f] = out["fields"].get(f, "")
            out["fields"][f] = v
            if f == "Release date" and v:
                out["edited"].setdefault("Year", out["fields"]["Year"])
                out["fields"]["Year"] = norm_date(v)[:4]
    return out


def oldest(record):
    """A recording's release, to find the oldest: the sheet's own date (a correction never changes the main version)."""
    raw = record.get("edited") or {}
    return norm_date(raw.get("Release date", record["fields"].get("Release date"))) or raw.get("Year", record["fields"].get("Year")) or "9999"


def raw_field(record, field):
    """What the sheet has in a field, a correction aside."""
    return (record.get("edited") or {}).get(field, record["fields"].get(field))


def _marks(r):
    """The user's two stages over one Muso recording and one LNV row, as short marks: what is the same (good) and
    what differs (bad). A blank in the LNV is no difference – Muso fills it."""
    why = []
    add = lambda text, good: why.append({"text": text, "good": good})
    isrc = r.get("isrc")
    if isrc == "same":
        add("Same ISRC", True)
    elif isrc == "blank":
        add("No ISRC to compare", True)
    elif isrc:
        add("Other ISRC", False)
    add("Same title" if r.get("title") else "Other title or version", bool(r.get("title")))
    add("Same album" if r.get("album") else "Other album", bool(r.get("album")))
    if r.get("year") in ("same", "differ"):
        add("Same year" if r["year"] == "same" else "Other year", r["year"] == "same")
    elif r.get("year") == "later":   # DSPs date a film's songs by when they went online: not another recording
        add("Later year – the online release date", True)
    w = r.get("writers")
    if w:
        add({"same": "Same writers", "close": "Writers: one name extra", "differ": "Different writers",
             "blank": "Writers missing – cannot check"}[w], w in ("same", "close"))
    pub = r.get("publisher")
    if pub:
        add({"same": "Same publisher", "differ": "Other publisher", "unchecked": "Publisher not checked"}[pub], pub != "differ")
    if r.get("singer") in ("same", "differ"):   # the exact match's second criterion: shown, never deciding
        add("Same singer" if r["singer"] == "same" else "Other singer", r["singer"] == "same")
    if r.get("taken"):   # one LNV row is one recording: another recording already has this row
        add(f"Row already linked to {r['taken']}", False)
    return why


def _candidate(rec, c):
    """An LNV record as a candidate: the user's two stages on it, against the DSP recording that fits it best (via)."""
    r = c.get("rec") or {}
    return {**rec(c["row"]), "score": c.get("score"), "why": _marks(r),
            "check": {"writers": c.get("writers"), "publisher": c.get("publisher"), "isrc": bool(c.get("isrc")),
                      "title": c.get("title") or 0, "odd": c.get("odd", [0, 0]), "shared": c.get("shared", 0),
                      "level": r.get("level"), "via": r.get("via"), "stage1": r.get("stage1"), "stage2": r.get("stage2"),
                      "singer": r.get("singer")}
            if c.get("writers") else None}


def _lnv_part(kind, item, rec):
    """The LNV side of a song: ranked LNV records, and the answer – the reviewer's, else the app's.
    answer.choice: same (rows) · add · not_ours · deleted (the reviewer deleted the song: nothing of it goes into the
    LNV) · None (not answered, no app answer)."""
    song = item["song"]["key"] if kind != "missing" else item["song_key"]
    if kind == "matched":
        d = _user(item)
        rows = [l["row"] for l in item["links"]]
        recs = [_candidate(rec, l) for l in item["links"]]
        if d:
            # the other rows on screen when it was linked: still shown, still to check
            also = item.get("also") or []
            return recs + [_candidate(rec, c) for c in also], {
                "song": song, "choice": "same", "rows": d["data"].get("rows") or rows, "by": "you",
                **({"also": [c["row"] for c in also]} if also else {})}
        # a row it would have had, had the reviewer not given it to another recording: still shown, still to check
        return recs + [_candidate(rec, c) for c in item.get("also") or []], {
            "song": song, "choice": "same", "rows": rows, "by": "app", "why": item.get("auto") or "Same writers and publisher"}
    if kind == "check":
        d = _user(item)
        recs = [_candidate(rec, c) for c in item["candidates"]]
        if d and d["choice"] == "same":
            return recs, {"song": song, "choice": "same", "rows": d["data"].get("rows", []), "by": "you"}
        # One LNV row is the very recording – the same ISRC, song name and film / album – and only the credits differ:
        # the app proposes it (not saved until the reviewer confirms; ISRCs are unique to a recording, so a shared one
        # with the same name and album is the strongest evidence there is)
        sure = [c for c in item["candidates"] if (c.get("rec") or {}).get("isrc") == "same"
                and c["rec"].get("title") and c["rec"].get("album")]
        if len(sure) == 1:
            r = sure[0]["rec"]
            off = [w for w, bad in (("writers", r.get("writers") == "differ"), ("publisher", r.get("publisher") == "differ"),
                                     ("year", r.get("year") == "differ")) if bad]
            return recs, {"song": song, "choice": "same", "rows": [sure[0]["row"]], "by": "app",
                          "why": "The same recording – same ISRC, song name and film / album"
                          + (f"; different {' and '.join(off)} – the LNV keeps its own values unless you choose otherwise" if off else "")}
        return recs, {"song": song, "choice": None, "rows": [], "by": None}
    d = item.get("decision") or {}
    answer = {"song": song, "choice": d.get("choice"), "rows": [], "by": None if not d else "app" if d.get("auto") else "you"}
    if answer["by"] == "app":
        answer["why"] = d.get("why") or "The client is a credited writer, it is an original song, and no LNV row is close"
    elif not d and item["credit"] in ("performer", "medley"):
        answer.update(choice="not_ours", by="app", why="The client only sings or performs it" if item["credit"] == "performer"
                      else "A medley of several songs")
    if item.get("recheck") and d.get("choice") == "add" and not d.get("auto"):
        # answered "add as a new song" (often in bulk, or under an older rule), and an LNV row now passes the rule:
        # adding it would put the song in the LNV twice – asked again, the LNV row proposed when it is an exact match
        exact = [c["row"] for c in item.get("near") or [] if (c.get("rec") or {}).get("level") == "exact"]
        rows = ", ".join(str(r) for r in item["recheck"])
        answer = {"song": song, "choice": "same" if exact else None, "rows": exact, "by": "app" if exact else None, "recheck": True,
                  "why": f"Saved earlier as a new song, but LNV row {rows} {'is' if len(item['recheck']) == 1 else 'are'} "
                         f"{'the same song' if exact else 'possibly the same song'} – adding it would put it in the LNV twice"}
    # the closest LNV rows: shown, never linked unless the reviewer ticks one – they fail the same-song rule (or, asked
    # again, the rows that now pass it)
    return [_candidate(rec, c) for c in item.get("near") or []], answer


def _family(title):
    """The songs one song name holds – its original, remixes, lofis, parts, reprises – share this key: the name before
    any " - " or bracket, version words and spelling aside ('Maula Mere Maula - Stutter', 'Maula Mere Maula Lofi Sad
    Mix', 'Maula Mere Maula (From "Anwar") - Remix'). None for a medley: it holds several songs."""
    if dataclean.is_medley(title or ""):
        return None
    return dataclean.title_key(re.split(r"\s+[-–—|:]\s+|\s*[(\[]", str(title or ""), maxsplit=1)[0]) or dataclean.title_key(title)


PLAIN = {"Original", "Re-release"}


def plainness(title, version=None):
    """How plain a recording is, for a song's main version: 0 – no tag at all, not even in its title ('Maula Mere
    Maula', 'Maula Mere Maula (From "Anwar")'), 1 – no version tag ('Maula Mere Maula, Pt. 1', '- Stutter'), 2 – a
    version (remix, lofi …). The same rule as the screen (Families.tsx)."""
    if version and version not in PLAIN:
        return 2
    bare = re.sub(r"\s*[(\[](from|original)\b[^)\]]*[)\]]", "", str(title or ""), flags=re.I).strip()
    return 1 if re.search(r"\s[-–—|:]\s|[(\[,/]", bare) else 0


def _level(c):
    """exact · possible · new – how a song stands against the LNV (the screen's matchOf). A song the reviewer linked to
    an LNV row themselves (mapped from "Not in the LNV") is in the LNV: possible, unless the rule finds it exact."""
    levels = [(l.get("check") or {}).get("level") for l in c["lnv"]]
    if "exact" in levels:
        return "exact"
    if "possible" in levels or any(v["isrc"] and v["answer"] != "none" for v in c.get("in_lnv") or []):
        return "possible"
    a = c.get("answer") or {}
    if a.get("choice") == "same" and a.get("by") == "you" and a.get("rows"):
        return "possible"
    return "new"


def families(cases):
    """Step 2's song names, as the screen groups them: the songs one name holds, a name only versions carry joined to
    the shorter name it starts with, and each name's main version – its oldest recording with no tag. The songs that
    match the LNV choose it; a name only songs not in the LNV hold gets one from them. Returns {"joins": {key: the key
    it joined}, "mains": {key: {"title", "isrcs", "year", "rows"}}} – rows: the LNV rows the main version is linked to."""
    songs = [c for c in cases if c["kind"] not in ("names", "twice") and c["answer"].get("choice") not in ("not_ours", "deleted")]
    out_of = lambda c: c["answer"].get("choice") == "add" and c["answer"].get("by") == "you"
    matched = [c for c in songs if not out_of(c) and _level(c) != "new"]

    def group(cs):
        by = OrderedDict()
        for c in cs:
            if c.get("family"):
                by.setdefault(c["family"], []).append(c)
        return by
    by, joins = group(matched), {}
    # a song the reviewer added to another never makes or unmakes a name, nor becomes its main version
    own = lambda cs: [c for c in cs if not c.get("joined")] or cs
    tagged = lambda c: all(r.get("version") and r["version"] not in PLAIN for r in c["muso"] if r.get("in"))
    # the songs of a name sent out of their match count here as before: an answer on one song moves no other one
    sent = group([c for c in cases if c["kind"] not in ("names", "twice") and c not in matched and (c.get("off_lnv") or (
        c["answer"].get("by") == "you" and c["answer"].get("choice") in ("add", "deleted", "not_ours") and (c.get("was") or c.get("in_lnv")))
        or any(v["answer"] == "none" for v in c.get("in_lnv") or []))])
    keys = sorted(by, key=len)
    for k in reversed(keys):
        base = next((x for x in reversed(keys) if 8 <= len(x) < len(k) and k.startswith(x) and x in by), None)
        if base and all(tagged(c) for c in own(by[k] + sent.get(k, []))):
            by[base] += by.pop(k)
            joins[k] = base

    def main_of(cs):
        recs = [(r, c) for c in own(cs) for r in c["muso"] if r.get("in")]
        if not recs:
            return None
        r, c = sorted(recs, key=lambda x: (plainness(raw_field(x[0], "Title"), x[0].get("version")), oldest(x[0])))[0]
        a = c["answer"]
        linked = (a.get("rows") or []) if a.get("choice") == "same" and r.get("part") != "version" else []
        return {"title": r["fields"].get("Title") or "", "isrcs": list(r["fields"].get("ISRC") or []), "year": r["fields"].get("Year") or "",
                "rows": list(linked) + ([r["lnv_row"]] if r.get("lnv_row") else []), "id": r.get("id")}
    mains = {k: m for k, cs in by.items() if (m := main_of(cs))}
    for k, cs in group([c for c in songs if c not in matched]).items():
        while k in joins:
            k = joins[k]
        if k not in mains and (m := main_of(cs)):
            mains[k] = m
    # where a song added to another goes: its LNV rows, and the new rows its recordings get (by ISRC)
    rows, isrcs = {}, {}
    for c in songs:
        if c.get("joined") or str(c.get("family") or "").startswith("one:"):
            k = c["family"]
            while k in joins:
                k = joins[k]
            rows.update({r: k for r in (c["answer"].get("rows") or []) if c["answer"].get("choice") == "same"})
            rows.update({v["row"]: k for v in c.get("in_lnv") or [] if v["answer"] != "none"})
            isrcs.update({i: k for r in c["muso"] for i in r["fields"].get("ISRC") or []})
    return {"joins": joins, "mains": mains, "rows": rows, "isrcs": isrcs}


CLASSES = ("exact", "version", "deleted", "not_ours")
# v2.0: the sections of step 2 – Original (stored as "exact": one row in the LNV), Other version (a row of its own),
# Deleted (out of the LNV). A v1.8 "possible" is an other version: a row of its own as well.
LEGACY_CLASSES = {"possible": "version"}
# v3.3.0: Not our client – out of the client's LNV like Deleted, each one a row of the download's "Not our client" sheet
CLASS_NAMES = {"exact": "Original", "version": "Other version", "deleted": "Deleted", "not_ours": "Not our client"}
OUT_CLASSES = ("deleted", "not_ours")
# v2.2: what kind of version a match in Other version is – picked from its title on the screen, changed by the reviewer
# there; kept in the class decision's data ("type") and written into "Checked as" ("Other version · Lofi")
VERSION_KINDS = ("Lofi", "Remix", "Remake", "Male version", "Female version", "Slowed / Reverb", "Reprise", "Unplugged / Acoustic",
                 "Live", "Instrumental", "Jhankar", "Sad version", "Medley / Mashup", "Other")


def classes_of(decisions):
    """The reviewer's sections: "class:<LNV row>" (an LNV row matched to a song) or "class:m<recording id>" (a recording
    beside no LNV row) -> exact (Original) · version (Other version) · deleted."""
    out = {}
    for k, d in decisions.items():
        if k.startswith("class:"):
            x = LEGACY_CLASSES.get(d.get("choice"), d.get("choice"))
            if x in CLASSES:
                out[k] = x
    return out


def tags_of(decisions):
    """v2.5.6: the language, Type of Work and Work type the reviewer picked for each recording beside no LNV row – its
    new row's ("tag:m<recording id>:<field>" -> the value; "" – left blank)."""
    return {k: str(v[0] if isinstance(v, list) and v else v if isinstance(v, str) else "")
            for k, d in decisions.items() if k.startswith("tag:m") and d.get("choice") == "set"
            for v in [(d.get("data") or {}).get("value")]}


def version_of(decisions):
    """v2.5.14: the songs a match is also an other version of – linked by the reviewer: "versionof:<LNV row>" or
    "versionof:m<recording id>" -> {"songs": [their song name keys], "titles": [their titles when linked]}. Its
    Orginal Title names each of them, a "|" between."""
    out = {}
    for k, d in decisions.items():
        data = d.get("data") or {}
        if k.startswith("versionof:") and d.get("choice") == "set" and data.get("songs"):
            titles = data.get("value") if isinstance(data.get("value"), list) else []
            out[k[10:]] = {"songs": [str(x) for x in data["songs"]], "titles": [str(x) for x in titles] + [""] * (len(data["songs"]) - len(titles))}
    return out


def class_type(decisions):
    """The kind of version of each match in Other version ("class:<LNV row>" / "class:m<recording id>" -> "Lofi" …)."""
    out = {}
    for k, d in decisions.items():
        t = (d.get("data") or {}).get("type") if k.startswith("class:") else None
        # the app's own kinds and the ones reviewers added (v2.2.1) – a kind is checked when it is saved
        if isinstance(t, str) and t.strip() and LEGACY_CLASSES.get(d.get("choice"), d.get("choice")) == "version":
            out[k] = t
    return out


# the words in a title that say the kind of version – the most telling first (the screen's matchModel.versionKindOf):
# a 'Lofi Mix' is a lofi, a 'Female Version' never male
KIND_WORDS = (
    ("Medley / Mashup", re.compile(r"medley|mash-?up|smashup|jukebox|non[\s-]?stop", re.I)),
    ("Lofi", re.compile(r"lo[\s-]?fi", re.I)),
    ("Slowed / Reverb", re.compile(r"slowed|reverb|sped[\s-]?up", re.I)),
    ("Female version", re.compile(r"\bfemale\b", re.I)),
    ("Male version", re.compile(r"\bmale\b", re.I)),
    ("Remake", re.compile(r"remake|recreat|revisit|reloaded|\b[23]\.0\b|\bcover\b|tribute", re.I)),
    ("Jhankar", re.compile(r"jh?ank+aa?r|\(jb\)", re.I)),
    ("Remix", re.compile(r"remix|\brmx\b|\bmix\b|\bclub\b|\btrap\b|\bhouse\b|phonk|\bedm\b|\bdj\b|rework|bootleg", re.I)),
    ("Reprise", re.compile(r"reprise", re.I)),
    ("Unplugged / Acoustic", re.compile(r"unplugged|acoustic", re.I)),
    ("Live", re.compile(r"\blive\b|concert", re.I)),
    ("Instrumental", re.compile(r"instrumental|karaoke", re.I)),
    ("Sad version", re.compile(r"\bsad\b", re.I)),
)
# the app's version tag of a recording (dataclean.VERSION_TYPES) as one of the kinds
TAG_KIND = {"Lofi": "Lofi", "Remix": "Remix", "Jhankar": "Jhankar", "Slowed / Reverb": "Slowed / Reverb", "Reprise": "Reprise",
            "Unplugged / Acoustic": "Unplugged / Acoustic", "Live": "Live", "Instrumental": "Instrumental", "Recreated / Cover": "Remake",
            "Medley / Mashup": "Medley / Mashup", "Sad / Happy Version": "Sad version"}


def version_kind(titles, tag=None):
    """The kind of version its titles say (the first that says one), else its version tag, else Other – as the screen
    picks it before the reviewer changes it."""
    for t in titles:
        hit = next((k for k, rx in KIND_WORDS if t and rx.search(str(t))), None)
        if hit:
            return hit
    return TAG_KIND.get(tag or "", "Other")


def track_version(checked, title, tag=None):
    """v2.2.1: the LNV's "Track version" of a row from the section it was checked in: Original (also a song sent to a new
    row, or merged into one row), else the kind of version ("Other version · Lofi" – Lofi; an older one with no kind:
    what its title says). None for a row nobody checked."""
    if not checked:
        return None
    if checked.startswith("Original") or checked in ("New row", "Exact match"):
        return "Original"
    if " · " in checked:
        return checked.split(" · ", 1)[1]
    return version_kind([title], tag)


def checked_as(x, t=None):
    """'Checked as' in the downloaded LNV: the section – with the kind of version for an other version."""
    return f"{CLASS_NAMES[x]} · {t}" if x == "version" and t else CLASS_NAMES[x]


def class_at(decisions):
    """When each match was put in its section (ms since 1970, as the screen sent it): the first one put in Original is
    the song's row in the LNV, the ones after it join its Alternative Work Name."""
    out = {}
    for k, d in decisions.items():
        at = (d.get("data") or {}).get("at") if k.startswith("class:") else None
        if isinstance(at, int) and not isinstance(at, bool):
            out[k] = at
    return out


def default_class(isrcs, main_isrcs, version):
    """What the screen suggests for a match nobody checked yet (v2.0: nothing is put in a section by itself): the main
    version's ISRC – Original; a version the LNV has – Other version; else no suggestion (None)."""
    return "exact" if set(isrcs or ()) & set(main_isrcs or ()) else "version" if version else None


def _film(rec):
    """A record's film / album name ('' – none)."""
    v = ((rec or {}).get("fields") or {}).get("Film / album")
    return clean_text(v[0] if isinstance(v, list) and v else v if isinstance(v, str) else "")


def _films_of(hit):
    """v2.5.9: the film / album names an LNV row in a section holds: its own, its Alternate Film / album, its
    recordings'."""
    f = hit["lnv"]["fields"]
    return [_film(hit["lnv"]), *re.split(r"\s*[;|]\s*", clean_text(f.get("Alternate Film / album") or "")), *hit.get("films", [])]


def export_plan(cases, decisions, fam):
    """Where step 2's sections put each song name's LNV rows in the downloaded LNV (v2.0.0). Only what the reviewer
    put in a section counts – nothing goes into Original by itself:
      exact     (Original) ONE row: the first match put there ("keep" – by the time it was put there, then its LNV row)
                stays, the others go ("drop"); their titles (and those of the recordings beside no LNV row put there)
                join its Alternative Work Name, their ISRCs its ISRC cell. With no LNV row in Original, the first
                recording put there is the row ("solo_rows" with "alt": the titles of the others)
      version   (Other version) one row each, right under it, the main version's title in "Main version title"; a
                recording beside no LNV row gets a new row
      deleted   out of the LNV: the LNV row leaves the file ("delete"), a recording gets no row
      not_ours  (v3.3.0, Not our client) out of the LNV like deleted – and listed in "not_ours" (the download's sheet)
    Rows nobody checked stay as they are (after the checked ones).
    Returns {"keep": {row: {"drop", "names", "isrcs", "family"}}, "rank": {row: 0 | 1 | 2}, "rows": {row: song name key},
    "solo": {recording id: class}, "isrc_rank": {isrc: rank}, "checked": {row: section}, "isrc_checked": {isrc: section},
    "solo_rows": [{"id", "class", "home": the LNV row its original is, "main": the main version's title, "alt", "isrcs"}],
    "delete": [LNV rows], "gone": {recording ids with no row of their own}}."""
    classes, at, kinds = classes_of(decisions), class_at(decisions), class_type(decisions)
    joins, mains = fam.get("joins") or {}, fam.get("mains") or {}
    first = lambda k, n: (at.get(k, 1 << 62), n)   # the order they were put in Original

    def root(k):
        seen = set()
        while k in joins and k not in seen:
            seen.add(k)
            k = joins[k]
        return k
    by_fam, sent = OrderedDict(), []
    for c in cases:
        if c["kind"] in ("names", "twice") or c["answer"].get("choice") in ("not_ours", "deleted"):
            continue
        if c["answer"].get("choice") == "add" and c["answer"].get("by") == "you":
            if c.get("family") and (c.get("was") or c.get("in_lnv")):
                sent.append(c)
            continue
        k = root(c.get("family")) if c.get("family") else None
        if k in mains:
            by_fam.setdefault(k, []).append(c)
    out = {"keep": {}, "rank": {}, "rows": {}, "solo": {}, "solo_as": {}, "isrc_rank": {}, "checked": {}, "isrc_checked": {}, "isrc_family": {}, "solo_rows": [],
           "delete": [], "gone": set(), "films": {}, "not_ours": []}
    # v2.5.13: the new rows of the matches a song name turned down – a song sent to a new row, a version given a row of
    # its own – are that name's (the Completed songs download): its name as the screen has it (a song of versions only
    # whose own name has no other song: the shorter name it would have joined)
    names = sorted(by_fam, key=len, reverse=True)
    tagged = lambda c: all(r.get("version") and r["version"] not in PLAIN for r in c["muso"] if r.get("in"))
    for c in sent:
        k = root(c["family"])
        if k not in by_fam and tagged(c):
            k = next((x for x in names if 8 <= len(x) < len(k) and k.startswith(x)), k)
        out["isrc_family"].update({i: k for r in c["muso"] if r.get("in") for i in r["fields"].get("ISRC") or []})
    for k, cs in by_fam.items():
        out["isrc_family"].update({i: k for c in cs for v in c.get("in_lnv") or [] if v["answer"] == "none" for i in v["muso"]["fields"].get("ISRC") or []})
    for k, cs in by_fam.items():
        main = mains[k]
        hits = OrderedDict()   # row -> {"lnv", "titles", "version"}
        landed = set()   # the recordings on a linked row: no row of their own
        for c in cs:
            a = c["answer"]
            orig = next((r for r in c["muso"] if r.get("part") == "original"), c["muso"][0] if c["muso"] else None)
            recs = {r["row"]: r for r in c.get("lnv") or [] if r.get("row") is not None}
            if orig and a.get("choice") == "same" and a.get("rows"):
                landed.add(orig.get("id"))
            for row in (a.get("rows") or []) if a.get("choice") == "same" else []:
                if row in recs and row not in hits:
                    # the recordings on the row – the song's original, the one the app matched it by – and their links
                    via = (recs[row].get("check") or {}).get("via")
                    rec = next((r for r in c["muso"] if via is not None and via in (r.get("sheet_rows") or [])), None)
                    hits[row] = {"lnv": recs[row], "titles": [orig["fields"].get("Title")] if orig else [], "version": False,
                                 "links": [x for x in ((orig or {}).get("link"), (rec or {}).get("link")) if x],
                                 # v2.5.9: the films / albums of the recordings on the row (the Alternate Film / album)
                                 "films": [_film(x) for x in (orig, rec) if x]}
            for v in c.get("in_lnv") or []:
                if v["answer"] != "none" and not v.get("taken") and v["row"] not in hits:
                    hits[v["row"]] = {"lnv": v["lnv"], "titles": [v["muso"]["fields"].get("Title")], "version": True,
                                      "links": [v["muso"]["link"]] if v["muso"].get("link") else [], "films": [_film(v["muso"])]}
        cls = {row: classes.get(f"class:{row}") for row in hits}
        exact = sorted((r for r, x in cls.items() if x == "exact"), key=lambda r: first(f"class:{r}", r))
        for row, x in cls.items():
            if x in OUT_CLASSES:
                out["delete"].append(row)
                if x == "not_ours":
                    out["not_ours"].append({"row": row, "song": main.get("title") or k, "what": "LNV row", "fields": hits[row]["lnv"].get("fields") or {}})
                continue
            if x == "version":   # v2.5.9: its Alternate Film / album – the film / album names it does not keep
                out["films"][row] = _films_of(hits[row])
            out["rows"][row] = k
            out["rank"][row] = {"exact": 0, "version": 1}.get(x, 2)
            if x:   # checked: put in its section by the reviewer
                out["checked"][row] = checked_as(x, kinds.get(f"class:{row}"))
        # the LNV row the song's other recordings name as their original: the Original row, else the main version's own
        home = exact[0] if exact else next((r for r in main.get("rows") or [] if r in hits and cls.get(r) not in OUT_CLASSES), None)
        # the recordings beside no LNV row: a row of their own as a version, none (deleted), or – put in Original – the
        # Original row takes their title and ISRC
        solos = [r for c in cs for r in c["muso"] if r.get("in") and r.get("id") is not None and r.get("part") == "version"
                 and not r.get("lnv_row") and r["id"] != main.get("id") and r["id"] not in landed]
        # v2.2.1: the main version beside no LNV row, put in a section by the reviewer ("class:m<its id>") – Original:
        # the song's row (a new one when no LNV row is there, else merged into it), Other version: a row of its own,
        # Deleted: no row
        mid = main.get("id")
        if mid is not None and classes.get(f"class:m{mid}") and all(r["id"] != mid for r in solos):
            solos += [r for c in cs for r in c["muso"] if r.get("id") == mid and r.get("in") and not r.get("lnv_row")][:1]
        solos.sort(key=lambda r: first(f"class:m{r['id']}", r["id"]))
        merged, lead = [], None
        for r in solos:
            x = classes.get(f"class:m{r['id']}")
            out["solo"][r["id"]] = x
            if x in OUT_CLASSES:
                out["gone"].add(r["id"])
                if x == "not_ours":
                    out["not_ours"].append({"row": None, "song": main.get("title") or k, "what": "recording beside no LNV row", "fields": r.get("fields") or {}})
                continue
            if x == "exact" and (exact or lead):
                merged.append(r)
                out["gone"].add(r["id"])
                continue
            for i in r["fields"].get("ISRC") or []:
                out["isrc_rank"][i] = 0 if x == "exact" else 1 if x == "version" else 2
            if x:   # checked: in the LNV, its song answered or not
                row = {"id": r["id"], "class": x, "home": home, "main": main.get("title") or "", "alt": [], "isrcs": [], "family": k,
                       # the main version as the Original's new row: the song itself, no version of another row
                       **({"lead": True} if x == "exact" and r["id"] == mid and not exact else {}), **({"main": True} if r["id"] == mid else {})}
                out["solo_rows"].append(row)
                if x == "exact":
                    lead = row
                # v3.8.0: by the recording itself – two new rows can have one ISRC (kept so by the reviewer)
                out["solo_as"][r["id"]] = {"rank": 0 if x == "exact" else 1, "as": checked_as(x, kinds.get(f"class:m{r['id']}")), "family": k}
                for i in r["fields"].get("ISRC") or []:
                    out["isrc_checked"][i] = checked_as(x, kinds.get(f"class:m{r['id']}"))
                    out["isrc_family"][i] = k   # v2.3.0: whose new row it is (the Completed songs download)
        if lead and not exact:   # Original holds recordings only: the first is the row, the others its work names
            # v2.5.9: and the films / albums of theirs it does not have its Alternate Film / album
            lead["alt_movies"] = dataclean.other_films(_film(next((r for r in solos if r["id"] == lead["id"]), None)), *(_film(r) for r in merged))
            for r in merged:
                t = clean_text(r["fields"].get("Title") or "")
                if t and t not in lead["alt"]:
                    lead["alt"].append(t)
                lead["isrcs"] += [i for i in r["fields"].get("ISRC") or [] if i not in lead["isrcs"]]
            if merged:
                out["isrc_checked"].update({i: "Original – one row" for i in lead["isrcs"]})
            continue
        if not exact:
            continue
        # the first match put in Original stays; the others put there leave the file, merged into it
        keep, gone = exact[0], exact[1:]
        names, isrcs = [], []
        for row in [keep, *gone]:
            h = hits[row]
            alt = str(h["lnv"]["fields"].get("Alternate title") or "")
            names += [h["lnv"]["fields"].get("Title") or "", *re.split(r"\s*[;|]\s*", alt), *(h["titles"] or [])]
            isrcs += [i for i in h["lnv"]["fields"].get("ISRC") or [] if i not in isrcs]
        for r in merged:
            names.append(r["fields"].get("Title") or "")
            isrcs += [i for i in r["fields"].get("ISRC") or [] if i not in isrcs]
        # v2.4.0: the Original keeps every link – its own rows' (read from the file) and its recordings'
        links = list(OrderedDict.fromkeys([u for row in [keep, *gone] for u in hits[row].get("links") or []] + [r["link"] for r in merged if r.get("link")]))
        out["keep"][keep] = {"drop": gone, "names": [x for x in names if clean_text(x)], "isrcs": isrcs, "family": k, "links": links}
        # v2.5.9: the Original's Alternate Film / album – of its rows, the rows merged into it and their recordings
        out["films"][keep] = [n for row in [keep, *gone] for n in _films_of(hits[row])] + [_film(r) for r in merged]
        if gone or merged:
            out["checked"][keep] = "Original – one row"
    return out


def completed_of(decisions):
    """The song names the reviewer marked completed after the preview ("complete:<song name key>")."""
    return sorted(k[9:] for k, d in decisions.items() if k.startswith("complete:") and d.get("choice") == "yes")


def same_isrc_of(decisions):
    """v3.8.0: the Other versions the reviewer kept with an ISRC the Original has too: {"<LNV row>" | "m<recording id>" |
    "t<typed song>": [the ISRCs]} ("sameisrc:<which>" = keep, data.value). Another ISRC shared later is asked again."""
    return {k[9:]: list((d.get("data") or {}).get("value") or []) for k, d in decisions.items() if k.startswith("sameisrc:") and d.get("choice") == "keep"}


def join_songs(cases, decisions):
    """Songs the reviewer added to another song ("family:<song>" = join, data.to: that song's key): they sit under its
    name – with their own LNV rows, which stay theirs. Sets family and joined on the cases."""
    by = {c["answer"]["song"]: c for c in cases if (c.get("answer") or {}).get("song")}
    to = {k[7:]: str((d.get("data") or {}).get("to") or "") for k, d in decisions.items() if k.startswith("family:") and d.get("choice") == "join"}

    def root(k):
        seen = set()
        while k in to and k not in seen:
            seen.add(k)
            k = to[k]
        return k
    for k in to:
        src, dst = by.get(k), by.get(root(k))
        if not src or not dst or src is dst:
            continue
        # a name of one song only (a medley has none): its own, so that the two share one
        dst["family"] = dst.get("family") or f"one:{dst['answer']['song']}"
        src["joined"] = {"to": dst["answer"]["song"], "title": dst["title"], "from": src["title"], "was": src.get("family")}
        src["family"] = dst["family"]


def typed_songs(cases, decisions):
    """The songs the reviewer typed, each with the song name it was added to and that song's place in the LNV."""
    by = {c["answer"]["song"]: c for c in cases if (c.get("answer") or {}).get("song")}
    out = []
    for key, d in sorted(decisions.items()):
        if not key.startswith("song:") or d.get("choice") != "typed":
            continue
        data = d.get("data") or {}
        c = by.get(data.get("to"))
        a = (c or {}).get("answer") or {}
        out.append({"key": key, "data": data, "record": typed.record(data), "family": (c or {}).get("family") or (f"one:{data.get('to')}" if c else None),
                    "to": data.get("to"), "to_title": c["title"] if c else data.get("to_title", ""),
                    "rows": list(a.get("rows") or []) if a.get("choice") == "same" else [], "add": a.get("song") if a.get("choice") == "add" else None})
    return out


def _taken_why(item, source):
    """A song that fits an LNV row another recording already has (one row, one recording)."""
    c = next((c for c in item.get("candidates", []) if (c.get("rec") or {}).get("taken")), None)
    if not c:
        return ""
    return (f"LNV row {c['row']} is already linked to the recording {c['rec']['taken']}. This {source} recording has the same "
            f"song name and film / album under another ISRC – tick the row if it is the same recording, or add it as a new row")


def _wins(clean, decisions):
    """Single answers that settle many songs at once, most songs first: one person under two spellings, a name the
    DSP lists that is no writer, one company under two publisher names. Answered ones are not offered again."""
    out = [{"key": x["key"], "kind": "name", "a": x["a"]["spelling"], "b": x["b"]["spelling"], "songs": x.get("links", 0),
            "examples": x["a"]["songs"][:4]}
           for x in clean["names"] if x["kind"] == "spelling" and not x["info"] and x.get("links", 0) >= 2]
    out += clean.get("wins", [])
    return sorted((w for w in out if w["key"] not in decisions), key=lambda w: -w["songs"])[:12]


def _name_case(key, a, b, songs, links, d, source):
    return {"id": key, "kind": "names", "title": f"{a}  ·  {b}",
            "why": (f"These two spellings alone keep {links} {source} song{'s' if links != 1 else ''} apart from their LNV row. "
                    if links else "") + "Your answer counts for every client.",
            "merge": None, "muso": [], "lnv": [], "new_row": None, "updates": [],
            "names": {"a": a, "b": b, "songs": songs[:3]}, "popularity": links,   # most songs unlocked first
            "answer": {"key": key, "choice": (d or {}).get("choice"), "by": "you" if d else None}, "done": bool(d)}


def _in_lnv(song, rec, recording, rid_of, isrcs_of, rids):
    """The song's versions the LNV already has, each beside its LNV row, for the reviewer to check. answer: same
    (the reviewer said right) · none (they said it is not this version – it is then added as a new row) · None (the
    app's match, from a shared ISRC or the same title and version tag)."""
    album = lambda r: dataclean.album_key(raw_field(r, "Film / album") or "")
    year = lambda r: str(raw_field(r, "Year") or "")[:4]
    out = []
    for p in song.get("parts", []):
        row = p["lnv_row"] or p.get("taken_row") or (p["refused"][-1] if p.get("refused") else None)
        if not row:
            continue
        lnv = rec(row)
        # the recording that is the LNV row: the one with its ISRC, else the version's first
        at = next((i for i in p["rows"] if set(isrcs_of(i)) & set(lnv["fields"]["ISRC"])), p["rows"][0])
        if rid_of[at] not in rids:
            continue   # a version of the song this case does not show
        muso = recording(rid_of[at])
        out.append({"key": p["key"], "type": p["type"], "row": row, "muso": muso, "lnv": lnv,
                    "isrc": bool(set(raw_field(muso, "ISRC") or []) & set(lnv["fields"]["ISRC"])),
                    "album": bool(album(muso)) and album(muso) == album(lnv), "year": bool(year(muso)) and year(muso) == year(lnv),
                    # the reviewer gave the row to another recording: still shown, to be answered too
                    **({"taken": p["taken"]} if p.get("taken_row") and not p["lnv_row"] else {}),
                    "answer": None if p.get("taken_row") and not p["lnv_row"] else "none" if not p["lnv_row"] else "same" if p.get("confirmed") else None})
    return out


def _origin(song, rec):
    """The LNV work a new recording belongs to (dataclean._origin): its row, shown beside the song, and named in the
    new row's Original Work and Original Movie / Album columns."""
    g = song.get("origin")
    if not g:
        return None
    return {**rec(g["row"]), "sure": g["sure"]}


FILL_FIELDS = {"Movie / album": "Film / album", "Release year": "Year", "Lyricists": "Lyricist", "Composers": "Composer",
               "Singers": "Singer", "Duration": "Length"}


def _new_row(song):
    """The LNV row an added song becomes: its original (each version gets a row of its own), or with no original on
    the DSP, its main version."""
    o = song.get("original") or (song.get("parts") or [song])[0]
    return {"Title": o["title"], "Film / album": o.get("album", ""), "Lyricist": (o.get("lyricists") or song.get("lyricists", []))[:6],
            "Composer": (o.get("composers") or song.get("composers", []))[:6], "Singer": o.get("singers", [])[:6], "ISRC": o.get("isrcs", []),
            "Year": o.get("year", ""), "Release date": dataclean.release_date(o.get("dates") or [], o.get("year", "")),
            "Length": o.get("duration", ""), "Label": o.get("label", ""),
            # v3.3.1: the names typed in a correction – kept as typed
            **dataclean.typed_in(song, o)}


def _updates(fills_by_row, rows):
    """Blank fields of the chosen LNV rows the DSP song fills; the app accepts them unless the reviewer said no."""
    out = []
    for row in rows:
        for f in fills_by_row.get(row, []):
            d = f.get("decision") or {}
            out.append({"key": f["key"], "row": row, "field": FILL_FIELDS.get(f["field"], f["field"]), "value": f["value"],
                        "more": f.get("more", 0), "accept": d.get("choice", "accept") != "reject", "by": "app" if d.get("auto") or not d else "you"})
    return out


def _isrcs(cases, clean, songs_by_row, item_of, moved=()):
    """What an LNV row gets from the recordings that land on it: the release date and link it lacks ("date_add",
    "link_add") and, in its ISRC cell besides its own ("isrc_add"): the ISRCs of the recordings that land on it, the
    ones another LNV row has aside – as dataclean._isrc_plan writes them for a linked row, and for a row not linked yet
    as it would. moved (v3.6.0): the ISRCs made songs of their own – added to no row."""
    plan, held, given = clean.get("isrcs") or {}, clean.get("isrc_rows") or {}, clean.get("isrc_given") or {}

    def mark(record, part):
        row = record.get("row")
        if row is None:
            return
        # the cell's own first, then the society blocks': the order the LNV gets them in
        own = list(OrderedDict.fromkeys(isrc_list(songs_by_row[row].get("isrc")) + list(record["fields"].get("ISRC") or [])))
        add = [t for t in plan.get(row, []) if t not in own] if row in plan else \
            [t for t in (part or {}).get("isrcs") or [] if t not in own and not set(held.get(t, [])) - {row} and given.get(t, row) == row]
        record["fields"]["ISRC"] = own
        record["isrc_add"] = [t for t in add if t not in moved]
        # what fills a blank release date or link (none: nothing does)
        dates = (part or {}).get("dates") or []
        record["date_add"] = "" if record["fields"].get("Release date") else dataclean.release_date(dates, songs_by_row[row].get("release_year"))
        record["link_add"] = "" if record["fields"].get("Link") else (part or {}).get("link", "")
        # a cell with other text in it ('TITLE TRACK (FR TV SER)') is never written over by the app
        text = clean_text(songs_by_row[row].get("isrc"))
        if text and not isrc_list(text):
            record["isrc_text"] = text
    for c in cases:
        song = item_of.get((c.get("answer") or {}).get("song"))
        if not song:
            continue
        parts = {p["key"]: p for p in song.get("parts", []) if p.get("key")}
        for r in (c.get("lnv") or []) + (c.get("off_lnv") or []) + (c.get("was") or []):
            mark(r, song.get("original"))
        for v in c.get("in_lnv") or []:
            mark(v["lnv"], parts.get(v["key"]))


def _keep_held(cases, holds, item_of, rec, songs_by_row):
    """The matches that were on screen when the reviewer began a song stay there until each is answered: a row the match
    no longer offers (an answer beside it changed what fits) is put back, still to check, as exact or possible as it was."""
    for c in cases:
        a = c.get("answer") or {}
        held = holds.get(a.get("song"))
        if held and held["vers"]:
            c["begun"] = True   # its versions were on screen: they stay, also when the song itself has no match left
        if not held or c["kind"] in ("names", "twice") or (a.get("by") == "you" and a.get("choice") in ("add", "deleted", "not_ours")):
            continue
        mine = [*(a.get("rows") or []), *(a.get("also") or [])] if a.get("choice") == "same" and a.get("by") == "you" else None
        shown = {r["row"] for r in c["lnv"] if (r["row"] in mine if mine is not None else (r.get("check") or {}).get("level") or r["row"] in (a.get("rows") or []))}
        shown |= {int(r) for r in c.get("off") or []} | {v["row"] for v in c.get("in_lnv") or []}
        known = {x["row"]: x for k in ("held", "near", "off", "was") for x in (item_of.get(a.get("song")) or {}).get(k) or []}
        for row, level in sorted(held["rows"].items()):
            if row in shown or row not in songs_by_row:
                continue
            r = next((x for x in c["lnv"] if x["row"] == row), None)
            if r is None:
                r = _candidate(rec, known[row]) if row in known else rec(row)
                c["lnv"].append(r)
            r["check"] = {"writers": None, "publisher": None, **(r.get("check") or {}), "level": level}
            r["kept"] = True
            if mine is not None:
                a["also"] = [*(a.get("also") or []), row]


def moved_out(cases, decisions, recording_of, rec, songs_by_row):
    """The recordings the reviewer mapped onto another song, as their old song name shows them until it is all checked:
    [{"id", "family", "title", "to_title", "row", "muso", "lnv": [the LNV rows they stood beside]}]."""
    out = []
    for key, d in sorted(decisions.items()):
        data = d.get("data") or {}
        if not key.startswith("map:") or d.get("choice") != "join" or not key[4:].isdigit() or not data.get("family"):
            continue
        muso = recording_of(int(key[4:]))
        rows = [r for r in dict.fromkeys(int(x) for x in data.get("was") or [] if str(x).isdigit()) if r in songs_by_row]
        if muso and rows:
            out.append({"id": int(key[4:]), "family": str(data["family"]), "title": str(data.get("from") or ""), "to_title": str(data.get("title") or ""),
                        "row": data.get("row"), "level": "exact" if data.get("level") == "exact" else "possible", "muso": muso, "lnv": [rec(r) for r in rows[:12]]})
    return out


def build(dsp, analysis, decisions, clean, master):
    source = dsp["source"]
    rows, recs, ids = dsp["rows"], analysis["recs"], analysis["ids"]
    songs_by_row = {s["row"]: s for s in master["songs"]}
    rec = lambda row: lnv_record(songs_by_row[row])
    fills_by_row = {}
    for f in clean["fills"]:
        fills_by_row.setdefault(f["row"], []).append(f)
    song_of = lambda kind, item: item if kind == "missing" else item["song"]

    # Where each DSP row ended up in the match: the song item it belongs to
    entry_of, entries = {}, []
    for kind in ("matched", "check", "missing"):
        for item in clean[kind]:
            members = (item["song"] if kind != "missing" else item).get("members") or []
            entries.append((kind, item, members))
            for i in members:
                entry_of[i] = len(entries) - 1
    final_songs = songmerge.songs(analysis, decisions)
    rid_of = {i: rid for rid, idxs in enumerate(recs) for i in idxs}
    types = {}
    for song in songmerge._final(analysis, decisions):
        types.update(songmerge._types(rows, recs, song))
    # Where each DSP row goes in the LNV: the song's own row (the original), or a version's row – one the LNV has
    # (lnv_row), else a new one naming the original
    goes = {}
    for kind, item, _ in entries:
        s = song_of(kind, item)
        goes.update({i: {"part": "original"} for i in (s.get("original") or {}).get("rows", [])})
        goes.update({i: {"part": "version", "lnv_row": p["lnv_row"]} for p in s.get("parts", []) for i in p["rows"]})
    isrcs_of = lambda i: rows[i]["isrcs"]
    edits = songmerge.edits_of(decisions)   # the reviewer's corrections of the DSP data
    moved = songmerge.moves(decisions)   # recordings the reviewer mapped onto an exactly matched song
    mapped = lambda rid: {"moved": {k: moved[ids[rid]].get(k) for k in ("from", "row", "title")}} if ids[rid] in moved else {}
    recording = lambda rid, rtype=None: {**_recording(rows, recs, ids, rid, rtype or types[rid], source, edits), **goes.get(recs[rid][0], {}),
                                         **mapped(rid)}

    # One case per song: step 1's merge items (version groups, ISRC conflicts) that make up one song are shown together,
    # every recording of the song beside the LNV rows once; the ticks still answer each item ("merge:<item>")
    by_song, covered = OrderedDict(), set()
    for item_id, it in analysis["items"].items():
        if sum(1 for r in it["rids"] if ids[r] not in moved) < 2:
            continue   # its recordings were mapped onto other songs: nothing left to join
        status, excluded = songmerge.decision(decisions, item_id, moved)
        joined = songmerge.merged(it, status)
        main = next((r for r in it["rids"] if ids[r] not in excluded), it["rids"][0])
        e = entry_of.get(recs[main][0])
        if e is None:
            continue
        covered.add(e)
        if joined:   # the other recordings are in this song too
            covered.update(entry_of[recs[r][0]] for r in it["rids"] if ids[r] not in excluded and recs[r][0] in entry_of)
        by_song.setdefault(e, []).append((item_id, it, status, excluded, joined))

    cases = []
    for e, items in by_song.items():
        kind, item, members = entries[e]
        song = song_of(kind, item)
        in_song = list(OrderedDict.fromkeys(rid_of[i] for i in members))   # the song's recordings, main first
        apart = [r for _, it, *_ in items for r in it["rids"] if r not in in_song and ids[r] not in moved]   # left out of it: shown unticked
        shown = in_song + list(OrderedDict.fromkeys(apart))
        own = songmerge._types(rows, recs, in_song)
        lnv, answer = _lnv_part(kind, item, rec)
        muso = [{**recording(r, own.get(r)), "in": r in in_song} for r in shown]
        muso[0]["in"] = True
        groups = [it for _, it, *_ in items]
        statuses = [st for _, _, st, *_ in items]
        merges = [{"key": f"merge:{item_id}", "ids": [ids[r] for r in it["rids"] if ids[r] not in moved], "status": st}
                  for item_id, it, st, *_ in items]
        conflict = next((it for it in groups if it["kind"] != "suggestion"), None)
        cases.append({
            "id": items[0][0], "kind": "versions" if any(it["kind"] == "suggestion" for it in groups) else "isrc",
            "title": song["title"], "family": _family(song.get("raw_title") or song["title"]),
            "why": answer["why"] if answer.get("recheck") else "Similar title, the same lyricist and composer" if not conflict
            else f"Same ISRC {', '.join(conflict['isrcs'][:2])} – " + KIND_HELP[conflict["kind"]],
            "tone": "warn" if any(it["kind"] in ("overlap", "different") for it in groups) else None,
            "merge": {"key": merges[0]["key"], "items": merges,
                      "status": "pending" if "pending" in statuses else statuses[0],
                      "by": "app" if "pending" in statuses else "you"},
            "muso": muso, "lnv": lnv, "answer": answer, "new_row": _new_row(song),
            "updates": _updates(fills_by_row, answer["rows"]),
            "in_lnv": _in_lnv(song, rec, recording, rid_of, isrcs_of, set(shown)),
            # a song the reviewer deleted needs nothing more, its versions' question included
            "done": ("pending" not in statuses or answer.get("choice") == "deleted") and answer["by"] == "you",
        })

    for e, (kind, item, members) in enumerate(entries):
        if e in covered:
            continue
        # songs the app linked surely (same writers, same publisher) are not asked: only the match tabs list them
        auto = kind == "matched" and not _user(item) and not item.get("unchecked")
        lnv, answer = _lnv_part(kind, item, rec)
        if item.get("unchecked"):
            answer.pop("why", None)   # the case's own line says it
        rids = list(OrderedDict.fromkeys(rid_of[i] for i in members))
        muso = [{**recording(r), "in": True} for r in rids]
        left_out = kind == "missing" and item["credit"] in ("performer", "medley")
        case_kind = "check" if kind in ("check", "matched") else "left_out" if left_out else "missing"
        cases.append({
            "id": item["key"], "kind": case_kind, "title": song_of(kind, item)["title"], "family": _family(song_of(kind, item).get("raw_title") or song_of(kind, item)["title"]),
            # the app's own reason when it proposes an answer (the same recording; or saved earlier as new, asked again)
            "why": answer["why"] if answer.get("recheck") or (kind == "check" and answer.get("by") == "app")
            else _taken_why(item, source) if kind == "check" and _taken_why(item, source)
            else (song_of(kind, item).get("origin") or {}).get("why") if kind == "missing" and (song_of(kind, item).get("origin") or {}).get("why")
            else {"check": "Exact match – the same ISRC: the app linked it; choose what the LNV keeps" if auto
                    else "Possible match – another ISRC, but the same recording (title, album, year) or the same work (title, album, writers, publisher): check and decide",
                    "missing": (f"A new recording of LNV row {song_of(kind, item)['origin']['row']} – it gets a row of its own naming that original"
                                if (song_of(kind, item).get("origin") or {}).get("sure") else
                                f"Not in the LNV – maybe a new recording of LNV row {song_of(kind, item)['origin']['row']}: check the writers"
                                if song_of(kind, item).get("origin") else
                                f"No LNV row has this {source} song's ISRC or credits" + (" – the closest are other songs" if lnv else "")),
                    "left_out": answer.get("why", "")}[case_kind],
            "merge": None, "muso": muso, "lnv": lnv, "answer": answer, "new_row": _new_row(song_of(kind, item)),
            "origin": _origin(song_of(kind, item), rec) if kind == "missing" else None,
            "updates": _updates(fills_by_row, answer["rows"]), "popularity": song_of(kind, item).get("popularity") or 0,
            "in_lnv": _in_lnv(song_of(kind, item), rec, recording, rid_of, isrcs_of, set(rids)),
            "done": answer["by"] == "you" or left_out or auto, "auto": auto,
        })

    for case in clean["duplicates"]:
        # v3.1.5: "Same ISRC on two LNV rows" is not asked in Other questions – the reviewer settles the ISRC while
        # checking the song itself (an answer saved earlier still applies)
        if case["kind"] == "wrong_isrc":
            continue
        rws = [r["row"] for r in case["rows"] if r["row"] in songs_by_row]
        if len(rws) < 2:
            continue
        d = case.get("decision") or {}
        user = bool(d) and not d.get("auto")
        keep = (d.get("data") or {}).get("keep") or (d.get("data") or {}).get("row") or case.get("keeper")
        cases.append({
            "id": case["key"], "kind": "twice", "title": case["title"],
            "why": "; ".join(case["reasons"][:2]) or "The LNV has this song more than once",
            "isrc": case["kind"] == "wrong_isrc", "merge": None, "muso": [], "lnv": [rec(r) for r in rws], "new_row": None, "updates": [],
            "answer": {"key": case["key"], "choice": d.get("choice"), "keep": keep, "by": "you" if user else "app" if d else None,
                       "why": d.get("why", ""), **({"both": True} if (d.get("data") or {}).get("both") else {})},
            "done": user,
        })

    # "Same person?" – asked once for every client; answered pairs stay listed (their data keeps the spellings)
    asked = set()
    for x in clean["names"]:
        if x["kind"] != "spelling" or x["info"]:
            continue
        asked.add(x["key"])
        d = decisions.get(x["key"])
        cases.append(_name_case(x["key"], x["a"]["spelling"], x["b"]["spelling"], x["a"]["songs"], x.get("links", 0), d, source))
    for key, d in decisions.items():
        if key.startswith("name:") and key not in asked and (d.get("data") or {}).get("a"):
            cases.append(_name_case(key, d["data"]["a"], d["data"].get("b", ""), d["data"].get("songs", []), 0, d, source))

    # a song the reviewer sent out of its match (a new row, deleted): the LNV rows it was matched to, to map it back
    item_of = {(item["song"]["key"] if kind != "missing" else item["song_key"]): song_of(kind, item) for kind, item, _ in entries}
    for c in cases:
        song = (c.get("answer") or {}).get("song")
        known = {x["row"]: x for k in ("was", "off") for x in (item_of.get(song) or {}).get(k) or []}
        back = lambda r: _candidate(rec, known[r]) if r in known else rec(r)
        d = decisions.get(f"link:{song}") if song else None
        if d and d.get("choice") == "none" and c["answer"].get("choice") in ("add", "deleted", "not_ours"):
            # (its own name: "rows" is the DSP sheet's rows – the recordings read them after this, v2.5.10)
            was_rows = [r for r in dict.fromkeys(int(x) for x in (d.get("data") or {}).get("rows") or []) if r in songs_by_row]
            if was_rows:
                c["was"] = [back(r) for r in was_rows[:12]]
        # the LNV rows the reviewer said a song is not: one more is added to them – and they stay on screen, answered,
        # while the song's other matches are checked
        d = decisions.get(f"off:{song}") if song else None
        if d:
            c["off"] = (d.get("data") or {}).get("rows") or []
            c["off_lnv"] = [back(r) for r in dict.fromkeys(int(x) for x in c["off"]) if r in songs_by_row]
            c["off_then"] = (d.get("data") or {}).get("then")
    _keep_held(cases, dataclean.holds_of(decisions), item_of, rec, songs_by_row)
    _isrcs(cases, clean, songs_by_row, item_of, typed.moved(decisions))
    join_songs(cases, decisions)
    rid_by_id = {x: rid for rid, x in enumerate(ids)}
    moved_list = moved_out(cases, decisions, lambda x: recording(rid_by_id[x]) if x in rid_by_id and x in moved else None, rec, songs_by_row)
    added = typed_songs(cases, decisions)
    cases.sort(key=lambda c: (c["done"], ORDER[c["kind"]], -len(c["muso"]), -c.get("popularity", 0), c["title"].lower()))
    asked_cases = [c for c in cases if not c.get("auto")]
    linked = {r for c in clean["matched"] for r in [l["row"] for l in c["links"]]} \
        | {r for c in clean["check"] for r in ((_user(c) or {}).get("data") or {}).get("rows", [])} \
        | {p["lnv_row"] for c in clean["matched"] for p in c["song"].get("parts", []) if p["lnv_row"]}
    lnv_only = [{"row": s["row"], "title": s["title"], "film": s.get("movie", ""), "year": s.get("release_year", ""),
                 "writers": _names(s.get("authors", []) + s.get("composers", []))[:4]}
                for s in master["songs"] if s["row"] not in linked]
    choice = lambda m: (m.get("decision") or {}).get("choice") or ("not_ours" if m["credit"] in ("performer", "medley") else None)
    versions = dataclean.lnv_versions(clean, master["songs"])
    return {
        "source": source,
        "counts": {"rows": len(rows), "recordings": len(recs), "songs": len(final_songs),
                   "in_lnv": len(clean["matched"]) + sum(1 for c in clean["check"] if (_user(c) or {}).get("choice") == "same"),
                   "adding": sum(1 for m in clean["missing"] if choice(m) == "add"),
                   "not_ours": sum(1 for m in clean["missing"] if choice(m) == "not_ours"),
                   "undecided": sum(1 for m in clean["missing"] if not choice(m)),
                   "fills": sum(1 for f in clean["fills"] if (f.get("decision") or {}).get("choice") == "accept"),
                   "filled_rows": len({f["row"] for f in clean["fills"] if (f.get("decision") or {}).get("choice") == "accept"}),
                   "picks": sum(1 for k, d in decisions.items() if k.startswith("pick:") and d.get("choice") != "lnv"),
                   # songs the reviewer deleted: nothing of them goes into the LNV (listed under Deleted songs)
                   "deleted": sum(1 for m in clean["missing"] if choice(m) == "deleted"),
                   "typed": len(added),   # songs the reviewer typed: each a new row
                   "versions_new": len(versions["rows"]), "versions_named": len(versions["named"]),
                   "lnv": len(master["songs"]), "lnv_only": len(lnv_only),
                   "cases": len(asked_cases), "open": sum(1 for c in asked_cases if not c["done"]),
                   # open cases the app has no answer for: the real doubts
                   "needs": sum(1 for c in asked_cases if not c["done"] and c["answer"].get("choice") is None),
                   "kinds": {k: sum(1 for c in asked_cases if c["kind"] == k) for k in ORDER}},
        "cases": cases, "lnv_only": lnv_only, "typed": added, "moved": moved_list,
        # values the reviewer took from the DSP over the LNV's own ("pick:<row>:<field>")
        "picks": {k: (d.get("data") or {}).get("value") for k, d in decisions.items() if k.startswith("pick:")},
        # the section the reviewer put a match in (Original · Other version · Deleted): checked – and when
        "classes": classes_of(decisions), "class_at": class_at(decisions), "class_type": class_type(decisions),
        # v2.5.6: the language, Type of Work, Work type picked for a recording beside no LNV row
        # ("tag:m<id>:Language" -> "Hindi"; "" – left blank)
        "tags": tags_of(decisions),
        # v2.5.14: the songs a match is also an other version of ("<LNV row>" / "m<recording id>" -> songs, titles)
        "version_of": version_of(decisions),
        # the song names marked completed after their preview in the LNV
        "completed": completed_of(decisions),
        # v3.8.0: the Other versions kept with the Original's ISRC
        "same_isrc": same_isrc_of(decisions),
        # the title the reviewer chose for a recording (its id): mode main · muso · lnv · custom, and the title itself
        "titles": {str(k): v for k, v in dataclean.titles_of(decisions, songmerge.titles_now(dsp, analysis, decisions)).items()},
        "wins": _wins(clean, decisions),
    }

