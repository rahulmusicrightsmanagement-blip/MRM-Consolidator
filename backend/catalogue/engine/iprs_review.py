"""v3.0.0 – LNV vs IPRS (stage 2) in the Muso vs LNV way.

The stage 2 LNV (step 2's result, or a corrected copy uploaded in its place) is the base: its rows are grouped into
songs – the row whose "Track version" is Original (its "Orginal Title" its own title) and the rows naming it as their
Orginal Title (its other versions). Each IPRS work is put beside the song it is: as the Original (its title, when it
differs, goes into the Original row's Alternate Work – the LNV's own title is never written over), as an Other version
(the version's LNV row, or a new row under the song's last one), as a new row of its own, or not the client's.

For every IPRS work put in a song the checks of the IPRS stage are made:
  1 tunecode – the work's Internal Song Code is on the right LNV row (IPRS TUNECODE n), the IPRS ISRC beside it in that
    block; an LNV ISRC IPRS does not have: "ISRC Needs to Be Updated in IPRS."
  2 shares – Composer 25 · Author 25 · Publisher 50; the client's CAE / IPI and share (Client status); the other
    parties (General status: Recredited with Less Share · Non-Member · Updated)
  3 versions – a version's ISRC on the Original's tunecode is copied to the version's; an LNV version with no IPRS work
    and the Original's writers gets the Original's tunecode with its ISRC + the remark; new writers / singers: "Need to
    Be Registered"
  4 a CAE / IPI IPRS has and the LNV slot lacks – asked: into the LNV, into the IPI / CAE list
  5 a title / album IPRS spells otherwise – asked: the IPRS one, the LNV's (nothing added) or one typed
  6 an ISRC only IPRS has – asked: added to the LNV row or not; works the LNV lacks – a new row, mapped to a song, or not
    the client's

Answers (catalogue.IprsAnswer, key -> data):
  w:<no>        {"to": original|version|new|not_ours, "family": "r<row>", "row": <LNV row>|None, "kind": "Lofi"}
  t:<no>        {"title": iprs|lnv|custom, "title_text", "album": iprs|lnv|custom, "album_text"}
  i:<no>        {"add": bool}                       the IPRS ISRC into the LNV
  c:<no>:<ipi>  {"lnv": bool, "list": bool}        a CAE IPRS has: into the LNV slot, into the IPI / CAE list
  done:<family> {}                                  the song saved (completed) after its preview
  e:r<row>:<field> {"v": [values]}                 v3.0.1: an LNV row's cell typed by the reviewer (written as typed)
  e:w<no>:<field>  {"v": [values]}                 v3.0.1: an IPRS work's value typed (used for its checks and new row)
  e:r<row>:shares  {"v": ["composers:1=14.65", …]}  v3.0.3: the row's Performance shares, slot by slot (100% in all)
  e:w<no>:shares   {"v": ["<contributor index>=12.5", …]}  v3.0.3: the work's shares – its checks follow
  e:w<no>:client_status / general_status / purpose  v3.0.3: what goes into its IPRS block, typed over the checks'
  add:<id>      {typed song – engine/typed.py, "to": family key, "by", "at"}  v3.1.0: a song typed by the reviewer
                (Add a song): Original – merged into the song's row (its title the Alternate Work, its ISRC added) – or
                Other version – a row of its own under the song's last row
"""
import re
from collections import defaultdict

from . import dataclean, review
from .iprs import AUTHOR_ROLES, COMPOSER_ROLES, PUBLISHER_ROLES, split_roles
from .mapping import map_to_master, master_people
from .master import codes_for
from .normalize import clean_text, isrc_list, norm_ipi, norm_isrc, norm_iswc, norm_title, same_party, title_similarity

STANDARD = {"C": 25.0, "A": 25.0, "E": 50.0}
GROUP_NAME = {"C": "Composer", "A": "Author", "E": "Publisher"}
UPDATED, LESS, NON_MEMBER, NEED_REG = "Updated", "Recredited with Less Share", "Non-Member", "Need to Be Registered"
NOT_CREDITED, CAE_WRONG = "Client Not Credited", "Client CAE Mismatch"
ISRC_REMARK = "ISRC Needs to Be Updated in IPRS."
TOL = 0.05
PLACES = ("original", "version", "new", "not_ours")


# ---------------------------------------------------------------- v3.0.1: values typed by the reviewer

PEOPLE = ("composers", "authors", "publishers", "singers")
LNV_EDIT = ("title", "alt_title", "movie", "alt_movie", "isrc", "iswc", "language", "duration", *PEOPLE, "shares",
            "type_of_work", "work_type")   # v3.11.0: as in Muso vs LNV
WORK_EDIT = ("title", "alt_title", "production", "isrc", "iswc", "language", "duration", "performer", "composers", "authors", "publishers",
             "shares", "client_status", "general_status", "purpose")
STATUS_EDIT = ("client_status", "general_status", "purpose")   # typed over what the checks say (build)
GROUP_ROLES = {"composers": COMPOSER_ROLES, "authors": AUTHOR_ROLES, "publishers": PUBLISHER_ROLES}
ALT_SEP = ("alt_title", "alt_movie")   # typed with | between two


def _vals(a):
    v = (a or {}).get("v")
    v = v if isinstance(v, list) else [v] if v not in (None, "") else []
    return [t for t in (clean_text(x) for x in v) if t]


def edits_of(answers):
    """{"r": {row: {field: [values]}}, "w": {work no: {field: [values]}}} – the e: answers."""
    out = {"r": defaultdict(dict), "w": defaultdict(dict)}
    for k, a in answers.items():
        if not k.startswith("e:") or k.count(":") != 2:
            continue
        _, target, field = k.split(":")
        if target[:1] == "r" and target[1:].isdigit() and field in LNV_EDIT:
            out["r"][int(target[1:])][field] = _vals(a)
            # v3.1.0: names copied from another row bring their CAE / IPI along ("ipi": one per name, "" – none)
            if field in PEOPLE and isinstance((a or {}).get("ipi"), list):
                out["r"][int(target[1:])][f"{field}#ipi"] = [norm_ipi(x) if clean_text(x) else "" for x in a["ipi"]]
        elif target[:1] == "w" and target[1:] and field in WORK_EDIT:
            out["w"][target[1:]][field] = _vals(a)
    return out


def _num(x):
    """25.0 -> "25", None -> ""."""
    return "" if x is None else f"{x:g}" if isinstance(x, (int, float)) else str(x)


def _shares(v):
    """["composers:1=14.65", "3=12.5" …] -> {"composers:1": 14.65, "3": 12.5} (a value that is no number is left out)."""
    out = {}
    for x in v:
        k, _, n = str(x).partition("=")
        try:
            out[k.strip()] = round(float(n), 4)
        except ValueError:
            continue
    return out


def _text_of(field, v):
    return " | ".join(v) if field in ALT_SEP else ", ".join(v)


def edit_song(s, e):
    """An LNV row with its typed values (a copy – the parsed sheet is cached)."""
    s = {**s}
    for f, v in e.items():
        if f == "shares" or "#" in f:
            continue
        if f in PEOPLE:
            old = s.get(f, [])
            ipis = e.get(f"{f}#ipi")
            s[f] = [{**(old[i] if i < len(old) else {"ipi": "", "role": "", "perf": None, "mech": None}), "slot": i + 1, "name": n,
                     **({"ipi": ipis[i] if i < len(ipis) else ""} if ipis is not None else {})}
                    for i, n in enumerate(v)]
        elif f == "isrc":
            blocks = [i for i in s.get("isrcs", []) if i not in isrc_list(s.get("isrc"))]
            s["isrc"] = " | ".join(v)
            s["isrcs"] = sorted(set(blocks) | set(isrc_list(s["isrc"])))
        else:
            s[f] = _text_of(f, v)
    if "shares" in e:   # after the names: a slot's share goes with the name now in it
        sh = _shares(e["shares"])
        for g in PEOPLE:
            s[g] = [{**p, "perf": sh[f"{g}:{p['slot']}"]} if f"{g}:{p['slot']}" in sh else p for p in s.get(g, [])]
    return s


def edit_work(w, e):
    w = {**w}
    for f, v in e.items():
        if f in GROUP_ROLES or f in STATUS_EDIT or f == "shares":
            continue
        if f == "isrc":
            w["isrc"] = v[0] if v else ""
            w["isrc_valid"] = norm_isrc(w["isrc"]) or ""
        elif f == "iswc":
            w["iswc"] = v[0] if v else ""
            w["iswc_valid"] = norm_iswc(w["iswc"]) or ""
        else:
            w[f] = _text_of(f, v)
    named = {g: e[g] for g in GROUP_ROLES if g in e}
    if named or "shares" in e:
        cs = [dict(c) for c in w["contributors"]]
        for g, names in named.items():
            mine = [c for c in cs if c["role"] in GROUP_ROLES[g]]
            for c, n in zip(mine, names):
                c["name"] = n
        for k, per in _shares(e.get("shares", [])).items():
            if k.isdigit() and int(k) < len(cs):
                cs[int(k)]["per_own"] = per
        w["contributors"] = cs
        w["authors"], w["composers"], w["publishers"], w["others"] = split_roles(cs)
    return w


def splits_of(answers):
    """v3.6.0: the ISRCs made a song of their own ("Create new metadata"), by the LNV row each was taken from."""
    out = defaultdict(set)
    for k, a in answers.items():
        sp = a.get("split") if k.startswith("add:") and isinstance(a, dict) else None
        if sp:
            for r in sp["rows"]:
                out[r].add(sp["isrc"])
    return dict(out)


def with_edits(master, iprs, answers):
    """(master, iprs, edits) – copies with the reviewer's typed values in; edits: {answer key: {"v", "was"}} for the
    screen (the value before it was typed)."""
    ed, moved = edits_of(answers), splits_of(answers)
    if not ed["r"] and not ed["w"] and not moved:
        return master, iprs, {}
    shown = {}
    songs = []
    for s in master["songs"]:
        e = ed["r"].get(s["row"])
        if e:
            for f, v in e.items():
                if "#" in f:
                    continue
                was = [f"{g}:{p['slot']}={_num(p['perf'])}" for g in PEOPLE for p in s.get(g, [])] if f == "shares" \
                    else [p["name"] for p in s.get(f, [])] if f in PEOPLE else [x for x in re.split(r"\s*\|\s*", s.get(f) or "") if x] if f in ALT_SEP or f == "isrc" else [s.get(f) or ""] if s.get(f) else []
                shown[f"e:r{s['row']}:{f}"] = {"v": v, "was": was}
            s = edit_song(s, e)
        if s["row"] in moved:   # v3.6.0: an ISRC made a song of its own is not this row's any more
            gone = moved[s["row"]]
            s = {**s, "isrcs": [i for i in s["isrcs"] if i not in gone]}
            if gone & set(isrc_list(s.get("isrc"))):
                s["isrc"] = " | ".join(i for i in isrc_list(s["isrc"]) if i not in gone)
        songs.append(s)
    works = []
    for w in iprs["works"]:
        e = ed["w"].get(w["internal_no"])
        if e:
            for f, v in e.items():
                was = [c["name"] for c in w["contributors"] if c["role"] in GROUP_ROLES[f]] if f in GROUP_ROLES \
                    else [f"{i}={_num(c['per_own'])}" for i, c in enumerate(w["contributors"])] if f == "shares" \
                    else [] if f in STATUS_EDIT else [w.get(f) or ""] if w.get(f) else []
                shown[f"e:w{w['internal_no']}:{f}"] = {"v": v, "was": was}
            w = edit_work(w, e)
        works.append(w)
    return {**master, "songs": songs}, {**iprs, "works": works}, shown


# ---------------------------------------------------------------- the LNV's songs

def _kind(title):
    """The kind of version a title says (Lofi, Remix …), else None."""
    return next((k for k, rx in review.KIND_WORDS if title and rx.search(str(title))), None)


def _is_head(s):
    tv = clean_text(s.get("track_version")).lower()
    if tv == "original":
        return True
    if tv:
        return False
    ot = s.get("original_title") or ""
    return not ot or norm_title(ot) == norm_title(s["title"])


def lnv_families(master):
    """The stage 2 LNV's songs: [{key, head, rows, title, album}] – each Original row with the rows naming it as their
    Orginal Title. An LNV without those columns (an older corrected copy): the songs one name holds, the plainest
    (then first) row its Original."""
    songs = master["songs"]
    by_row = {s["row"]: s for s in songs}
    groups = defaultdict(list)
    if any(s.get("track_version") or s.get("original_title") for s in songs):
        heads = [s for s in songs if _is_head(s)]
        by_title = defaultdict(list)
        for h in heads:
            by_title[norm_title(h["title"])].append(h["row"])
        for h in heads:
            groups[h["row"]].append(h["row"])
        for s in songs:
            if _is_head(s):
                continue
            cands = by_title.get(norm_title(s.get("original_title") or ""), [])
            if not cands:
                groups[s["row"]].append(s["row"])   # its Original is not in the LNV: a song of its own
                continue
            before = [r for r in cands if r < s["row"]]
            groups[max(before) if before else cands[0]].append(s["row"])
    else:
        named = defaultdict(list)
        for s in songs:
            named[review._family(s["title"]) or norm_title(s["title"]) or f"row{s['row']}"].append(s)
        for rows in named.values():
            head = min(rows, key=lambda s: (review.plainness(s["title"]), s["row"]))
            groups[head["row"]] = [head["row"]] + [s["row"] for s in rows if s is not head]
    out = []
    for head, rows in groups.items():
        h = by_row[head]
        out.append({"key": f"r{head}", "head": head, "rows": [head] + sorted(r for r in rows if r != head),
                    "title": h["title"], "album": h.get("movie") or ""})
    out.sort(key=lambda f: (norm_title(f["title"]), f["head"]))
    return out


def prepare(master, iprs):
    """The heavy part (cached with the files): the songs, and each IPRS work's LNV row by tunecode, ISWC, ISRC, title
    and writers (mapping.map_to_master)."""
    fams = lnv_families(master)
    links = {}
    for l in map_to_master(iprs, master, {})["links"]:
        row = l["master_row"]
        if row is None and l["state"] == "review" and l["candidates"]:
            row = l["candidates"][0]["row"]
        links[l["internal_no"]] = {"row": row, "sure": l["state"] == "linked", "method": l.get("method") or "",
                                   "reason": l.get("reason") or "", "cands": [c["row"] for c in l["candidates"]],
                                   "score": (l.get("match") or {}).get("score")}
    return {"families": fams, "links": links}


# ---------------------------------------------------------------- where a work goes

def suggest(work, link, fam, songs):
    """The app's answer for one IPRS work: {to, family, row, kind, sure} – to None: a work the LNV lacks."""
    row = link["row"] if link else None
    if row is None or fam is None:
        return {"to": None, "family": None, "row": None, "kind": None, "sure": False}
    head = songs[fam["head"]]
    no, isrc = work["internal_no"], work["isrc_valid"]
    best = next((r for r in fam["rows"] if no in codes_for(songs[r], "IPRS")), None) \
        or next((r for r in fam["rows"] if isrc and isrc in songs[r]["isrcs"]), None)
    if best is None:
        scored = max(fam["rows"], key=lambda r: (title_similarity(work["title"], songs[r]["title"]), r == row))
        best = scored if title_similarity(work["title"], songs[scored]["title"]) >= 92 else row
    sure = bool(link["sure"])
    if best == fam["head"]:
        own_id = no in codes_for(head, "IPRS") or (isrc and isrc in head["isrcs"])
        k = _kind(work["title"])
        if not own_id and k and not _kind(head["title"]) and title_similarity(work["title"], head["title"]) < 100:
            return {"to": "version", "family": fam["key"], "row": None, "kind": k, "sure": sure}
        return {"to": "original", "family": fam["key"], "row": head["row"], "kind": None, "sure": sure}
    s = songs[best]
    return {"to": "version", "family": fam["key"], "row": best, "kind": s.get("track_version") or _kind(s["title"]) or _kind(work["title"]) or "Other",
            "sure": sure}


def placement(no, sug, answers, fams):
    """Where a work goes now: the reviewer's answer, else the app's sure answer, else None (to check)."""
    a = answers.get(f"w:{no}")
    if a and a.get("to") in PLACES:
        fam = fams.get(a.get("family"))
        to = a["to"]
        row = a.get("row")
        if to == "original":
            row = fam["head"] if fam else None
            if fam is None:
                return None
        elif to == "version":
            if fam is None:
                return None
            row = row if row in fam["rows"] else None
        else:
            row = None
        return {"to": to, "family": a.get("family") if to in ("original", "version") else None, "row": row,
                "kind": a.get("kind") or sug.get("kind") or "Other", "by": "you"}
    if sug.get("to") and sug.get("sure"):
        return {**sug, "by": "app"}
    return None


# ---------------------------------------------------------------- the checks

def _groups_of(role):
    out = set()
    if role in COMPOSER_ROLES:
        out.add("C")
    if role in AUTHOR_ROLES:
        out.add("A")
    if role in PUBLISHER_ROLES:
        out.add("E")
    return out


def _first_set(work):
    sets = [c["set_no"] for c in work["contributors"]]
    first = sets[0] if sets else ""
    return [c for c in work["contributors"] if c["set_no"] == first]


def iprs_shares(work):
    """{C, A, E} per cent of the work's first share set (a CA counts half to each)."""
    tot = {"C": 0.0, "A": 0.0, "E": 0.0}
    for c in _first_set(work):
        gs = _groups_of(c["role"])
        for g in gs:
            tot[g] += (c["per_own"] or 0) / len(gs)
    return {g: round(v, 2) for g, v in tot.items()}


def lnv_groups(song):
    if not song:
        return {"C": [], "A": [], "E": []}
    return {"C": master_people(song, "composers"), "A": master_people(song, "authors"), "E": list(song.get("publishers", []))}


def expected_share(song, matches):
    """What the LNV row says a party is entitled to: its Performance share, else its group's standard share split among
    the row's names of that group. None when the row does not name it."""
    total, found, seen = 0.0, False, set()
    for g, people in lnv_groups(song).items():
        mine = [p for p in people if matches(p)]
        if not mine:
            continue
        found = True
        for p in mine:
            if p["perf"] is not None:
                if id(p) not in seen:
                    total += p["perf"]
                    seen.add(id(p))
            else:
                total += STANDARD[g] / len(people)
    return round(total, 2) if found else None


class Client:
    """The client as IPRS and the LNV know it: names and CAE / IPI numbers."""

    def __init__(self, name, ipi, iprs_client):
        self.name = (iprs_client or {}).get("name") or name
        self.other = name
        self.ipis = {i for i in (norm_ipi(ipi), norm_ipi((iprs_client or {}).get("ipi_name_no"))) if i}

    def is_(self, name, ipi=""):
        ipi = norm_ipi(ipi)
        return bool(ipi and ipi in self.ipis) or same_party(name, self.name) or (self.other and same_party(name, self.other))


def _person(name):
    """'SHARMA, MITHUN NARESH' -> 'Mithun Naresh Sharma' (for reading)."""
    text = clean_text(name)
    if "," in text:
        last, _, first = text.partition(",")
        text = f"{first.strip()} {last.strip()}"
    return " ".join(w.capitalize() if w.isupper() and len(w) > 2 else w for w in text.split())


def share_checks(work, ref, client):
    """Criterion 2: the groups' shares, the client's CAE and share (Client status), the others (General status)."""
    sh = iprs_shares(work)
    out = {"shares": sh, "standard": all(abs(sh[g] - STANDARD[g]) <= TOL for g in STANDARD)}
    people = _first_set(work)
    mine = [c for c in people if client.is_(c["name"], c["ipi"])]
    lnv_client = [p for ps in lnv_groups(ref).values() for p in ps if client.is_(p["name"], p["ipi"])]
    ok_ipis = client.ipis | {p["ipi"] for p in lnv_client if p["ipi"]}
    notes_c = []
    if not mine:
        status = NOT_CREDITED
        notes_c.append(f"{_person(client.name)} is not on the IPRS registration")
    else:
        got = round(sum(c["per_own"] or 0 for c in mine), 2)
        want = expected_share(ref, lambda p: client.is_(p["name"], p["ipi"])) if ref else None
        ipis = {c["ipi"] for c in mine if c["ipi"]}
        status = UPDATED
        if ok_ipis and not ipis & ok_ipis:
            status = CAE_WRONG
            notes_c.append(f"Client CAE {', '.join(sorted(ipis)) or 'blank'} at IPRS, expected {', '.join(sorted(ok_ipis))}")
        if want is not None and got + TOL < want:
            status = LESS if status == UPDATED else f"{status}; {LESS}"
            notes_c.append(f"Client share {got:g}% at IPRS, {want:g}% entitled")
        out["client_share"], out["client_want"] = got, want
    others, notes_g = set(), []
    for c in people:
        if c in mine:
            continue
        who = _person(c["name"])
        if c["society"] == "NS" or (not c["ipi"] and not c["society"]):
            others.add(NON_MEMBER)
            notes_g.append(f"{who} ({c['role']}) is not a society member")
        want = expected_share(ref, lambda p, c=c: same_party(c["name"], p["name"], c["ipi"], p["ipi"])) if ref else None
        if want is not None and (c["per_own"] or 0) + TOL < want:
            others.add(LESS)
            notes_g.append(f"{who} ({c['role']}) has {c['per_own'] or 0:g}%, {want:g}% entitled")
    if not out["standard"]:
        notes_g.append("Shares " + " · ".join(f"{GROUP_NAME[g]} {sh[g]:g}%" for g in STANDARD) + " (standard 25 / 25 / 50)")
    general = "; ".join(x for x in (LESS, NON_MEMBER) if x in others) or UPDATED
    out.update(client_status=status, general_status=general, client_notes=notes_c, general_notes=notes_g)
    return out


def _block_of(song, no):
    return next((r for r in (song or {}).get("registrations", []) if r["society"] == "IPRS" and r.get("code") == no), None)


def isrc_checks(work, row_song):
    """Criterion 1 and 6: the tunecode on the row, the ISRCs on both sides."""
    no, isrc = work["internal_no"], work["isrc_valid"]
    out = {"linked": False, "slot": None, "block_isrc": "", "new_isrc": "", "lnv_only": [], "remark": ""}
    if row_song is None:
        out["new_isrc"] = isrc
        return out
    b = _block_of(row_song, no)
    if b:
        out.update(linked=True, slot=b["slot"], block_isrc=norm_isrc(b.get("isrc")) or "")
    if isrc and isrc not in row_song["isrcs"]:
        out["new_isrc"] = isrc
    lnv = isrc_list(row_song.get("isrc"))
    if b and norm_isrc(b.get("isrc")):
        lnv = [norm_isrc(b["isrc"])] + [i for i in lnv if i != norm_isrc(b["isrc"])]
    out["lnv_only"] = [i for i in dict.fromkeys(lnv) if i and i != isrc]
    if out["lnv_only"] and not (isrc and isrc in lnv):
        out["remark"] = ISRC_REMARK
    return out


def cae_questions(work, ref):
    """Criterion 4: names IPRS gives a CAE / IPI the LNV row has blank (or the row lacks)."""
    out = []
    for c in _first_set(work):
        if not c["ipi"]:
            continue
        hit = next(((g, p) for g, ps in (("composers", (ref or {}).get("composers", [])), ("authors", (ref or {}).get("authors", [])),
                                         ("publishers", (ref or {}).get("publishers", []))) for p in ps
                    if same_party(c["name"], p["name"])), None) if ref else None
        if hit and not hit[1]["ipi"]:
            out.append({"key": f"c:{work['internal_no']}:{c['ipi']}", "name": _person(c["name"]), "iprs_name": c["name"], "ipi": c["ipi"],
                        "role": c["role"], "group": hit[0], "slot": hit[1]["slot"], "lnv_name": hit[1]["name"]})
    return out


_NO_NAME = {"", "na", "n a", "none", "unknown", "nil", "various", "various artists"}


def _real(name):
    return re.sub(r"[^a-z0-9]+", " ", clean_text(name).lower()).strip() not in _NO_NAME


def _writers(song):
    return [p["name"] for g in ("composers", "authors") for p in (song or {}).get(g, []) if _real(p["name"])]


def _covered(names, pool):
    return all(any(same_party(n, m) for m in pool) for n in names)


# ---------------------------------------------------------------- the payload

def _lnv_json(s, fam, role):
    regs = [{"slot": r["slot"], "code": r["code"], "isrc": r.get("isrc") or "", "client_status": r.get("client_status") or "",
             "general_status": r.get("general_status") or "", "purpose": r.get("amendment_purpose") or ""}
            for r in s["registrations"] if r["society"] == "IPRS"]
    people = lambda g: [{"name": p["name"], "ipi": p["ipi"], "role": p["role"], "perf": p["perf"], "slot": p.get("slot")} for p in s.get(g, [])]
    return {"row": s["row"], "role": role, "title": s["title"], "alt_title": s.get("alt_title") or "", "movie": s.get("movie") or "",
            "alt_movie": s.get("alt_movie") or "", "isrcs": s["isrcs"], "isrc_cell": s.get("isrc") or "", "iswc": s.get("iswc") or "",
            "track": s.get("track_version") or ("Original" if role == "original" else ""), "original_title": s.get("original_title") or "",
            "language": s.get("language") or "", "type_of_work": s.get("type_of_work") or "", "work_type": s.get("work_type") or "",
            "duration": s.get("duration") or "", "year": s.get("release_year") or "",
            "composers": people("composers"), "authors": people("authors"), "publishers": people("publishers"), "singers": people("singers"),
            "codes": regs, "family": fam["key"] if fam else None}


def _work_json(w):
    return {"no": w["internal_no"], "title": w["title"], "alt_title": w["alt_title"], "production": w["production"],
            "isrc": w["isrc_valid"] or w["isrc"], "iswc": w["iswc_valid"] or w["iswc"], "language": w["language"], "duration": w["duration"],
            "category": w["category"], "status": w["status"], "performer": w["performer"],
            "contributors": [{"role": c["role"], "name": c["name"], "show": _person(c["name"]), "ipi": c["ipi"], "society": c["society"],
                              "per": c["per_own"], "mec": c["mec_own"], "set": c["set_no"]} for c in w["contributors"]]}


def _spell_key(title):
    """v3.1.8: a title's words with spelling aside – case, punctuation, doubled letters, h's and each word's last vowel
    ('BOLO HAR HAR HAR' / 'Bola Har Har Har', 'Pyaar' / 'Pyar')."""
    return tuple(re.sub(r"(?<=..)[aeiou]+$", "", dataclean.phonetic(w)) for w in re.findall(r"[a-z0-9]+", clean_text(title).lower()))


def same_title(a, b):
    """The same title, spelt another way: an alternate the LNV already has is never added again."""
    if norm_title(a) == norm_title(b):
        return True
    ka = _spell_key(a)
    return bool(ka) and ka == _spell_key(b)


def _title_question(work, place, row_song, answers):
    """Criterion 5: the IPRS title / album against the LNV row it goes into – asked when they differ."""
    out = {}
    if not row_song or not place or place["to"] not in ("original", "version"):
        return out
    a = answers.get(f"t:{work['internal_no']}") or {}
    alts_t = _split(row_song.get("alt_title"))
    if work["title"] and not same_title(work["title"], row_song["title"]):
        out["title"] = {"iprs": work["title"], "lnv": row_song["title"], "choice": a.get("title") or "iprs", "text": a.get("title_text") or "",
                        "already": any(same_title(work["title"], x) for x in alts_t), "asked": "title" in a}
    alts_m = _split(row_song.get("alt_movie"))
    if work["production"] and not same_title(work["production"], row_song.get("movie") or ""):
        out["album"] = {"iprs": work["production"], "lnv": row_song.get("movie") or "", "choice": a.get("album") or "iprs",
                        "text": a.get("album_text") or "", "already": any(same_title(work["production"], x) for x in alts_m), "asked": "album" in a}
    return out


def chosen_alt(q):
    """The text an asked title / album question puts into the Alternate column ('' – nothing)."""
    if not q:
        return ""
    if q["choice"] == "lnv":
        return ""
    text = q["text"] if q["choice"] == "custom" else q["iprs"]
    return "" if q.get("already") and q["choice"] == "iprs" else clean_text(text)


def build(master, iprs, prep, answers, client_name="", client_ipi=""):
    """The screen's data and the plan the final LNV is written from."""
    songs = {s["row"]: s for s in master["songs"]}
    fams = {f["key"]: f for f in prep["families"]}
    fam_of = {r: f["key"] for f in prep["families"] for r in f["rows"]}
    client = Client(client_name, client_ipi, iprs.get("client"))
    works = {w["internal_no"]: w for w in iprs["works"]}

    typed_status = edits_of(answers)["w"]
    moved = splits_of(answers)
    moved_isrcs = {i for v in moved.values() for i in v}
    cols, per_family, new_works = {}, defaultdict(list), []
    for no, w in works.items():
        link = prep["links"].get(no)
        sug = suggest(w, link, fams.get(fam_of.get(link["row"])) if link and link["row"] else None, songs)
        place = placement(no, sug, answers, fams)
        col = _work_json(w)
        col.update(suggest=sug, place=place, answer=answers.get(f"w:{no}"), method=(link or {}).get("method", ""),
                   reason=(link or {}).get("reason", ""), score=(link or {}).get("score"))
        home = (place or {}).get("family") if place and place["to"] in ("original", "version") else sug.get("family")
        if home:
            per_family[home].append(no)
        else:
            new_works.append(no)
        col["home"] = home
        cols[no] = col

    # what the Original is registered with (for the versions)
    orig_reg = defaultdict(list)
    for no, col in cols.items():
        p = col["place"]
        if p and p["to"] == "original":
            orig_reg[p["family"]].append(no)

    for no, col in cols.items():
        # the checks and questions go by where it is now – else (to check) where the app suggests it
        w, p = works[no], col["place"] or (col["suggest"] if col["suggest"].get("to") else None)
        fam = fams.get(col["home"]) if col["home"] else None
        row_song = songs.get(p["row"]) if p and p.get("row") else None
        ref = row_song or (songs[fam["head"]] if fam else None)
        checks = {"isrc": isrc_checks(w, row_song if p and p["to"] in ("original", "version") else None)}
        checks.update(share_checks(w, ref, client))
        col["checks"] = checks
        col["questions"] = {**_title_question(w, p, row_song, answers)}
        if checks["isrc"]["new_isrc"] and p and p["to"] in ("original", "version"):
            a = answers.get(f"i:{no}")
            col["questions"]["isrc"] = {"isrc": checks["isrc"]["new_isrc"], "add": a.get("add", True) if a else checks["isrc"]["new_isrc"] not in moved_isrcs, "asked": bool(a)}
        caes = cae_questions(w, row_song) if p and p["to"] in ("original", "version") and row_song else []
        for q in caes:
            a = answers.get(q["key"]) or {}
            q.update(lnv=a.get("lnv", True), list=a.get("list", False), asked=bool(a))
        col["questions"]["caes"] = caes
        # criterion 3 – a version's ISRC already on the Original's tunecode
        vnote = ""
        if p and p["to"] == "version" and fam:
            head = songs[fam["head"]]
            v_isrcs = set((row_song or {}).get("isrcs", [])) | ({w["isrc_valid"]} if w["isrc_valid"] else set())
            on_orig = [(r.get("code"), norm_isrc(r.get("isrc"))) for r in head["registrations"] if r["society"] == "IPRS" and norm_isrc(r.get("isrc")) in v_isrcs]
            on_orig += [(o, works[o]["isrc_valid"]) for o in orig_reg.get(fam["key"], []) if works[o]["isrc_valid"] in v_isrcs]
            if on_orig:
                code, isrc = on_orig[0]
                vnote = f"ISRC {isrc} is linked to the Original’s tunecode {code} – copied to this version’s tunecode {no}"
                checks["version_isrc"] = isrc
        checks["version_note"] = vnote
        purpose = [*checks["client_notes"], *checks["general_notes"]]
        if checks["isrc"]["remark"]:
            purpose.insert(0, ISRC_REMARK)
        if vnote:
            purpose.append(vnote)
        col["purpose"] = "; ".join(dict.fromkeys(purpose))
        # v3.0.3: a status or remark typed by the reviewer stands over the checks' (the screen shows both)
        typed = typed_status.get(no, {})
        col["typed"] = {}
        for f in STATUS_EDIT:
            if f in typed:
                was = col["purpose"] if f == "purpose" else checks[f]
                text = "; ".join(typed[f])
                col["typed"][f] = was
                if f == "purpose":
                    col["purpose"] = text
                else:
                    checks[f] = text

    # the LNV rows: their IPRS works and, for those with none, the version / registration rule
    typed_by_fam = typed_songs(answers)
    fam_out = []
    for f in prep["families"]:
        nos = per_family.get(f["key"], [])
        head = songs[f["head"]]
        rows = []
        for r in f["rows"]:
            s = songs[r]
            j = _lnv_json(s, f, "original" if r == f["head"] else "version")
            mine = [no for no in nos if cols[no]["place"] and cols[no]["place"].get("row") == r]
            j["works"] = mine
            j["check"] = None
            if not mine and not codes_for(s, "IPRS"):
                if r == f["head"]:
                    j["check"] = {"status": NEED_REG, "text": "No IPRS work for the Original – to register"}
                else:
                    reg = orig_reg.get(f["key"], [])
                    pool_w = [c["name"] for o in reg for c in works[o]["contributors"] if c["role"] not in PUBLISHER_ROLES] or _writers(head)
                    pool_s = [x.strip() for o in reg for x in works[o]["performer"].split(",") if x.strip()] + [p["name"] for p in head.get("singers", [])]
                    new_w = [n for n in _writers(s) if not any(same_party(n, m) for m in pool_w)]
                    new_s = [p["name"] for p in s.get("singers", []) if _real(p["name"]) and not any(same_party(p["name"], m) for m in pool_s)]
                    code = (reg[0] if reg else (codes_for(head, "IPRS") or [None])[0])
                    if new_w or new_s or not code or not s["isrcs"]:
                        why = ("new " + ", ".join(new_w + new_s) + " not in the Original’s registration") if new_w or new_s \
                            else "no ISRC to link" if code else "the Original has no IPRS tunecode"
                        j["check"] = {"status": NEED_REG, "text": f"{NEED_REG} – {why}"}
                    else:
                        j["check"] = {"status": "link", "code": code, "isrc": s["isrcs"][0],
                                      "text": f"Same writers as the Original: its tunecode {code} with this version’s ISRC {s['isrcs'][0]} – {ISRC_REMARK}"}
            rows.append(j)
        answered = sum(1 for no in nos if cols[no]["answer"])
        # v3.6.0: a song made from one ISRC, "Check details later": to check like a work
        total = len(nos) + sum(1 for t in typed_by_fam.get(f["key"], []) if t["data"].get("place") == "check")
        done = f"done:{f['key']}" in answers and not total - len(nos)
        if not total and not done:
            state = "lnv_only"
        else:
            state = "complete" if done else "done" if answered == total else "part" if answered else "todo"
        fam_out.append({"key": f["key"], "title": f["title"], "album": f["album"], "head": f["head"], "rows": rows, "works": nos,
                        "answered": answered, "total": total, "state": state, "typed": typed_by_fam.get(f["key"], [])})
    counts = {"songs": len(fam_out), "with_iprs": sum(1 for f in fam_out if f["works"]), "works": len(works),
              "new_works": len(new_works), "new_open": sum(1 for no in new_works if not cols[no]["answer"]),
              "open": sum(1 for c in cols.values() if not c["answer"]) + sum(f["total"] - len(f["works"]) for f in fam_out),
              "client_less": sum(1 for c in cols.values() if c["place"] and c["place"]["to"] in ("original", "version") and LESS in c["checks"]["client_status"]),
              "need_reg": sum(1 for f in fam_out for r in f["rows"] if (r["check"] or {}).get("status") == NEED_REG),
              "on_rows": sum(1 for c in cols.values() if c["place"] and c["place"]["to"] in ("original", "version") and c["place"].get("row")),
              "new_rows": sum(1 for c in cols.values() if c["place"] and (c["place"]["to"] == "new" or (c["place"]["to"] == "version" and not c["place"].get("row")))),
              "not_ours": sum(1 for c in cols.values() if c["place"] and c["place"]["to"] == "not_ours"),
              "complete": sum(1 for f in fam_out if f["state"] == "complete"),
              "added": sum(len(f["typed"]) for f in fam_out)}
    return {"splits": {r: sorted(v) for r, v in moved.items()}, "families": fam_out, "works": cols, "new": new_works, "counts": counts,
            "client": {"name": client.name, "ipis": sorted(client.ipis)},
            "answers": {k: v for k, v in answers.items() if k.startswith("e:")}}


def typed_songs(answers):
    """v3.1.0: the songs typed by the reviewer (add:<id>), per song: {family key: [{"key", "data"}]} – by title."""
    out = defaultdict(list)
    for k, a in answers.items():
        if k.startswith("add:") and isinstance(a, dict) and a.get("to"):
            out[a["to"]].append({"key": k, "data": a})
    for v in out.values():
        v.sort(key=lambda t: (t["data"].get("title") or "").lower())
    return out


def orig_of(data, title):
    """The Orginal Title of a typed song's row: the song it is under – its own title when it is a song of its own – and
    (v3.6.0) the other songs it is a version of, with | between."""
    if data.get("place") == "original":
        return data.get("title") or ""
    out = []
    for t in [title, *(x.get("title") for x in data.get("also") or [])]:
        if t and not any(norm_title(t) == norm_title(x) for x in out):
            out.append(t)
    return " | ".join(out)


def typed_people(data, group):
    return [p["name"] for p in (data.get("people") or {}).get(group, []) if p.get("name")]


# ---------------------------------------------------------------- v3.0.1: Preview in LNV

PREVIEW_FIELDS = [("Title", "title"), ("Alternate title", "alt_title"), ("Film / album", "movie"), ("Alternate album", "alt_movie"),
                  ("Composer", "composers"), ("Lyricist", "authors"), ("Publisher", "publishers"), ("Singer", "singers"),
                  ("ISRC", "isrc"), ("ISWC", "iswc"), ("Language", "language"), ("Type of Work", "type_of_work"), ("Work type", "work_type"), ("Duration", "duration")]


def _split(text):
    return [x.strip() for x in re.split(r"[;|]", text or "") if x.strip()]


def preview(master, iprs, built, key):
    """The rows one song gets in the final LNV (iprs_final.write_final, the same rules): each LNV row with what step 3
    fills in – a blank cell only, the IPRS blocks with their tunecode, ISRC and statuses, the alternate titles kept –
    and the new rows of its versions the LNV lacked. {rows, left} – None when the song is not there."""
    fam = next((f for f in built["families"] if f["key"] == key), None)
    if fam is None:
        return None
    songs = {s["row"]: s for s in master["songs"]}
    works = {w["internal_no"]: w for w in iprs["works"]}
    nblocks = sum(1 for b in (master.get("layout") or {}).get("blocks", []) if b["society"] == "IPRS") or 99
    head = songs[fam["head"]]
    rows, left = [], []

    def cell(v, target, field, filled=()):
        return {"v": [x for x in v if x], "key": f"e:{target}:{field}", "filled": [x for x in filled if x]}

    for j in fam["rows"]:
        r = j["row"]
        s = songs[r]
        taken = {slot for soc, slot in s.get("occupied", []) if soc == "IPRS"}
        blocks = [{"slot": g["slot"], "code": g.get("code") or "", "isrc": norm_isrc(g.get("isrc")) or clean_text(g.get("isrc")),
                   "client": g.get("client_status") or "", "general": g.get("general_status") or "", "purpose": g.get("amendment_purpose") or "",
                   "new": False, "filled": []} for g in s["registrations"] if g["society"] == "IPRS"]
        alt_t, alt_m, isrc_fill, notes = [], [], [], []
        cae_fill = []

        def next_slot():
            for slot in range(1, nblocks + 1):
                if slot not in taken:
                    taken.add(slot)
                    return slot
            return None

        for no in j["works"]:
            col, w = built["works"][no], works[no]
            q = col["questions"]
            add = (q.get("isrc") or {}).get("add", True)
            isrc = col["checks"].get("version_isrc") or w["isrc_valid"] or w["isrc"]
            b = next((b for b in blocks if b["code"] == no), None)
            if b is None:
                slot = next_slot()
                if slot is None:
                    notes.append(f"IPRS {no}: every IPRS block is used")
                    continue
                b = {"slot": slot, "code": no, "isrc": isrc if add else "", "client": col["checks"]["client_status"],
                     "general": col["checks"]["general_status"], "purpose": col["purpose"], "new": True, "filled": ["code", "isrc", "client", "general", "purpose"]}
                blocks.append(b)
            else:
                for k, v in (("isrc", isrc if add else ""), ("client", col["checks"]["client_status"]), ("general", col["checks"]["general_status"]),
                             ("purpose", col["purpose"])):
                    if v and not b[k]:
                        b[k] = v
                        b["filled"].append(k)
            new_isrc = col["checks"]["isrc"]["new_isrc"]
            if add and new_isrc and not s.get("isrc") and not isrc_fill:
                isrc_fill.append(new_isrc)
            for part, into in (("title", alt_t), ("album", alt_m)):
                t = chosen_alt(q.get(part))
                have = _split(s.get("alt_title" if part == "title" else "alt_movie")) + into
                if t and not any(same_title(x, t) for x in have):
                    into.append(t)
            cae_fill += [f"{c['lnv_name']}: {c['ipi']}" for c in q.get("caes", []) if c.get("lnv")]
        chk = j.get("check")
        if chk and not taken:
            slot = next_slot()
            if slot:
                if chk["status"] == "link":
                    blocks.append({"slot": slot, "code": chk["code"], "isrc": chk["isrc"], "client": "", "general": "", "purpose": ISRC_REMARK,
                                   "new": True, "filled": ["code", "isrc", "purpose"]})
                else:
                    blocks.append({"slot": slot, "code": "", "isrc": "", "client": NEED_REG, "general": NEED_REG, "purpose": "",
                                   "new": True, "filled": ["client", "general"]})
        if r == fam["head"]:   # v3.1.0: a typed song put in Original – merged into this row
            for ty in fam.get("typed", []):
                td = ty["data"]
                if td.get("place") != "original" or td.get("split"):
                    continue
                have = _split(s.get("alt_title")) + alt_t
                if td.get("title") and norm_title(td["title"]) != norm_title(s["title"]) and not any(norm_title(x) == norm_title(td["title"]) for x in have):
                    alt_t.append(td["title"])
                for i in isrc_list(td.get("isrc")):
                    if i not in s["isrcs"] and i not in isrc_fill:
                        isrc_fill.append(i)
        blocks.sort(key=lambda b: b["slot"])
        t = f"r{r}"
        cells = {
            "Title": cell([s["title"]], t, "title"),
            "Alternate title": cell(_split(s.get("alt_title")) + alt_t, t, "alt_title", alt_t),
            "Film / album": cell([s.get("movie") or ""], t, "movie"),
            "Alternate album": cell(_split(s.get("alt_movie")) + alt_m, t, "alt_movie", alt_m),
            **{label: cell([p["name"] for p in s.get(f, [])], t, f) for label, f in PREVIEW_FIELDS[4:8]},
            "ISRC": cell(_split(s.get("isrc")) + isrc_fill, t, "isrc", isrc_fill),
            "ISWC": cell([s.get("iswc") or ""], t, "iswc"),
            "Language": cell([s.get("language") or ""], t, "language"),
            "Type of Work": cell([s.get("type_of_work") or ""], t, "type_of_work"), "Work type": cell([s.get("work_type") or ""], t, "work_type"),
            "Duration": cell([s.get("duration") or ""], t, "duration"),
        }
        orig = s.get("original_title") or head["title"]
        rows.append({"key": t, "row": r, "label": f"LNV row {r}", "tone": "keep" if r == fam["head"] else "version",
                     "note": "the Original" if r == fam["head"] else (s.get("track_version") or "Other version"),
                     "kind": s.get("track_version") or ("Original" if r == fam["head"] else "Other"), "orig": orig,
                     "cells": cells, "blocks": blocks, "caes": cae_fill, "notes": notes})
    # its versions the LNV lacks: new rows under the song (in the order the file gets them)
    mine = sorted((no for no in fam["works"] if (built["works"][no]["place"] or {}).get("to") == "version"
                   and not built["works"][no]["place"].get("row") and built["works"][no]["place"].get("family") == key), key=lambda no: works[no]["title"])
    for no in mine:
        w, col = works[no], built["works"][no]
        t = f"w{no}"
        cells = {
            "Title": cell([w["title"]], t, "title"), "Alternate title": cell([w["alt_title"]], t, "alt_title"),
            "Film / album": cell([w["production"]], t, "production"), "Alternate album": {"v": [], "key": None, "filled": []},
            "Composer": cell([c["name"] for c in w["composers"]], t, "composers"),
            "Lyricist": cell([c["name"] for c in w["authors"] if c["role"] != "CA"], t, "authors"),
            "Publisher": cell([c["name"] for c in w["publishers"]], t, "publishers"),
            "Singer": cell([x.strip() for x in w["performer"].split(",")], t, "performer"),
            "ISRC": cell([w["isrc"]], t, "isrc"), "ISWC": cell([w["iswc"]], t, "iswc"),
            "Language": cell([w["language"].title()], t, "language"), "Duration": cell([w["duration"]], t, "duration"),
        }
        rows.append({"key": t, "row": None, "label": "New row", "tone": "new", "note": f"IPRS {no} · under the song",
                     "kind": col["place"].get("kind") or "Other", "orig": head["title"], "cells": cells,
                     "blocks": [{"slot": 1, "code": no, "isrc": w["isrc"], "client": col["checks"]["client_status"], "general": col["checks"]["general_status"],
                                 "purpose": col["purpose"], "new": True, "filled": []}], "caes": [], "notes": []})
    # v3.1.0: the songs typed by the reviewer as Other versions – a row of their own under the song
    for ty in fam.get("typed", []):
        td = ty["data"]
        place, split = td.get("place"), td.get("split")
        if place in ("not_ours", "deleted") or (place == "original" and not split):
            continue
        own = place == "original"   # v3.6.0: made from one ISRC, a song of its own
        more = td.get("more") or {}
        none = {"v": [], "key": None, "filled": []}
        val = lambda v: {"v": [x for x in v if x], "key": None, "filled": []}
        cells = {**{label: none for label, _ in PREVIEW_FIELDS},
                 "Title": val([td.get("title", "")]), "Alternate title": val(_split(td.get("alt_title"))),
                 "Film / album": val([td.get("album", "")]), "Alternate album": val(_split(td.get("alt_movie"))),
                 "Composer": val(typed_people(td, "composers")), "Lyricist": val(typed_people(td, "authors")),
                 "Publisher": val(typed_people(td, "publishers")), "Singer": val(typed_people(td, "singers")),
                 "ISRC": val(isrc_list(td.get("isrc"))), "Language": val([more.get("LANGUAGE", "")]),
                 "Type of Work": val([more.get("TYPEOFWORK", "")]), "Work type": val([more.get("WORKTYPE", "")]),
                 "Duration": val([more.get("DURATIONHHMMSS", "")])}
        rows.append({"key": ty["key"], "row": None, "label": "New row", "tone": "new", "note": f"Added by {td.get('by') or 'you'} · " + ("a song of its own" if own else "still to check" if place == "check" else "under the song"),
                     "kind": "Original" if own else td.get("kind") or "Other", "orig": orig_of(td, head["title"]), "cells": cells, "blocks": [], "caes": [], "notes": []})
    for ty in fam.get("typed", []):
        if ty["data"].get("place") in ("not_ours", "deleted"):
            left.append(f"“{ty['data'].get('title')}” (ISRC {ty['data'].get('isrc')}) – {'not the client’s' if ty['data']['place'] == 'not_ours' else 'deleted, no row'}")
        elif ty["data"].get("place") == "original" and not ty["data"].get("split"):
            left.append(f"Typed “{ty['data'].get('title')}” (added by {ty['data'].get('by') or 'you'}) – merged into the Original row: its title in Alternate Work, its ISRC added")
    for no in fam["works"]:
        p = built["works"][no]["place"]
        if not p:
            left.append(f"IPRS {no} “{works[no]['title']}” – not answered yet (not in the LNV until it is)")
        elif p["to"] == "not_ours":
            left.append(f"IPRS {no} “{works[no]['title']}” – not the client’s")
        elif p["to"] == "new":
            left.append(f"IPRS {no} “{works[no]['title']}” – a new row of its own at the end of the LNV")
        elif p.get("family") and p["family"] != key:
            left.append(f"IPRS {no} “{works[no]['title']}” – mapped to another song")
    return {"rows": rows, "left": left}
