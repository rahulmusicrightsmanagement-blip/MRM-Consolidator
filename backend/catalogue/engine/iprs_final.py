"""v3.0.0 – the final LNV from LNV vs IPRS: the stage 2 LNV with step 3's answers (iprs_review.build) written in.

Never written over: a cell the LNV has a value in (titles, films, ISRCs, CAEs, statuses) – only blank cells are filled
(yellow) and an IPRS work not yet on its row goes into the row's next empty IPRS block. The IPRS title or album, when
it differs and the reviewer keeps it, joins the row's Alternate Work / Alternate Movie Name. An IPRS version the LNV
lacks gets a new row under its song's last row (green); a work the LNV lacks, put on a new row, goes at the end.
"""
from .export import ADDED_FILL, FILLED_FILL, NAMES_NOTE, _cae, _column_named, _final_format, _put, _write_iprs_work, case_names, not_ours_sheet
from .iprs_review import ISRC_REMARK, NEED_REG, PEOPLE, _shares, chosen_alt, edits_of, orig_of, same_title
from . import typed
from .master import read_layout
from .normalize import clean_text, isrc_list, norm_title
from .xlsx import Book
from .xlsx_patch import PatchSheet

DETAILS = "MRM details"


def _text(ws, r, col):
    return clean_text(ws.cell(r, col + 1).value) if col is not None else ""


def _details(path, order, added):
    """The stage 2 LNV's own MRM details sheet with its row numbers moved like the rows (None when it has none)."""
    try:
        with Book(path) as book:
            if DETAILS not in book.sheetnames:
                return None
            rows = [list(r) for r in book.rows(DETAILS)]
    except Exception:   # noqa: BLE001 – a sheet that cannot be read is left as it is
        return None
    if not rows:
        return None
    header = [clean_text(h) for h in rows[0]]
    new_of = {old: n for n, old in enumerate(order, start=2)}
    checked = next((i for i, h in enumerate(header) if h.lower() == "checked as"), None)
    out = []
    for r in rows[1:]:
        if not r or r[0] in (None, ""):
            continue
        try:
            old = int(float(r[0]))
        except (TypeError, ValueError):
            continue
        if old in new_of:
            out.append([new_of[old], *r[1:len(header)]] + [None] * (len(header) - len(r)))
    for row, sn, title, what in added:
        line = [new_of[row], sn, title] + [None] * (len(header) - 3)
        if checked is not None:
            line[checked] = what
        out.append(line)
    out.sort(key=lambda x: x[0])
    widths = tuple(10 if i == 0 else 8 if i == 1 else 40 if i == 2 else 18 for i in range(len(header)))
    return {"name": DETAILS, "header": header, "rows": out, "widths": widths}


HEADERS = {"alt_title": "Alternate Work", "alt_movie": "Alternate Movie Name",
           # v3.11.0: a sheet without the column gets it when a value is typed
           "language": "Language *", "type_of_work": "Type of Work *", "work_type": "Work Type *"}


def _typed(ws, layout, r, edits):
    """v3.0.1: the LNV row's cells the reviewer typed (Preview in LNV, the pencil) – written as typed (yellow); a name
    taken away empties its slot. [(field, text)] of what changed."""
    fields, done = layout["fields"], []

    def put(col, value):
        cell = ws.cell(r, col + 1)
        cell.value = value if value not in ("", None) else None
        cell.fill = FILLED_FILL

    for f, v in sorted(edits.items(), key=lambda x: x[0] == "shares"):   # the shares after the names
        if "#" in f:
            continue
        if f == "shares":
            for k, per in _shares(v).items():
                g, _, slot = k.partition(":")
                slots = layout["slots"].get(g, [])
                if slot.isdigit() and 0 < int(slot) <= len(slots) and slots[int(slot) - 1].get("perf") is not None:
                    cell = ws.cell(r, slots[int(slot) - 1]["perf"] + 1)
                    cell.value = int(per) if per == int(per) else per
                    cell.fill = FILLED_FILL
            done.append(("Performance shares", ", ".join(v)))
            continue
        if f in PEOPLE:
            slots = layout["slots"].get(f, [])
            ipis = edits.get(f"{f}#ipi")   # v3.1.0: names copied from another row – their CAE / IPI with them
            for i, slot in enumerate(slots):
                name, now = (v[i] if i < len(v) else ""), _text(ws, r, slot["name"])
                if ipis is not None and name and slot.get("cae") is not None:
                    want = (_cae(ipis[i]) if i < len(ipis) and ipis[i] else None) or ""
                    if str(want) != _text(ws, r, slot["cae"]):
                        put(slot["cae"], want)
                if name == now:
                    continue
                put(slot["name"], name)
                if not name:
                    for part in ("cae", "role", "perf", "mech"):
                        if _text(ws, r, slot[part]):
                            put(slot[part], "")
            done.append((f, ", ".join(v) or "blank"))
            continue
        col = fields.get(f)
        if col is None and f in HEADERS:
            col = fields[f] = _column_named(ws, HEADERS[f])
        if col is None:
            continue
        text = " | ".join(v) if f in ("alt_title", "alt_movie", "isrc") else ", ".join(v)
        if text != _text(ws, r, col):
            put(col, text)
            done.append((f, text or "blank"))
    return done


def write_final(path, master, iprs, built):
    ws = PatchSheet(path)
    layout = read_layout([c.value for c in ws[1]])
    fields = layout["fields"]
    blocks = [b for b in layout["blocks"] if b["society"] == "IPRS"]
    songs = {s["row"]: s for s in master["songs"]}
    works = {w["internal_no"]: w for w in iprs["works"]}
    fams = {f["key"]: f for f in built["families"]}
    changes = []
    # the values the reviewer typed into LNV rows first: the fills below see them
    for r, e in sorted(edits_of(built.get("answers") or {})["r"].items()):
        if r in songs:
            for f, text in _typed(ws, layout, r, e):
                changes.append([r, _text(ws, r, fields.get("title")), "Typed by the reviewer", f"{f}: {text}"])
    # v3.6.0: an ISRC made a song of its own leaves the cell it was in
    for r, gone in sorted((built.get("splits") or {}).items()):
        now = isrc_list(_text(ws, r, fields.get("isrc")))
        if r in songs and set(now) & set(gone):
            cell = ws.cell(r, fields["isrc"] + 1)
            cell.value, cell.fill = " | ".join(i for i in now if i not in gone) or None, FILLED_FILL
            changes.append([r, _text(ws, r, fields.get("title")), "ISRC moved", f"{', '.join(gone)} – a song of its own now"])
    taken = {r: {slot for soc, slot in s["occupied"] if soc == "IPRS"} for r, s in songs.items()}

    def title_of(r):
        return _text(ws, r, fields.get("title"))

    def next_empty(r):
        b = next((b for b in blocks if b["slot"] not in taken.setdefault(r, set())), None)
        if b:
            taken[r].add(b["slot"])
        return b

    def fill(r, col, value):
        """Into a blank cell only."""
        if col is None or value in (None, "") or _text(ws, r, col):
            return False
        _put(ws, r, col, value, FILLED_FILL)
        return True

    def add_alt(r, field, header, text):
        if not text:
            return False
        col = fields.get(field)
        if col is None:
            col = _column_named(ws, header)
            fields[field] = col
        now = _text(ws, r, col)
        parts = [p.strip() for p in now.replace(";", "|").split("|") if p.strip()]
        if any(same_title(p, text) for p in parts):
            return False
        _put(ws, r, col, " | ".join(parts + [text]), FILLED_FILL)
        return True

    def statuses(r, b, col):
        c, typed = col["checks"], col.get("typed") or {}
        for f, key, value in (("client_status", "client_status", c["client_status"]), ("general_status", "general_status", c["general_status"]),
                              ("purpose", "amendment_purpose", col["purpose"])):
            if f in typed and b["fields"].get(key) is not None:   # v3.0.3: typed by the reviewer – over what is there
                cell = ws.cell(r, b["fields"][key] + 1)
                cell.value, cell.fill = (value or None), FILLED_FILL
            else:
                fill(r, b["fields"].get(key), value)

    new_rows = []   # (after row, work no, place)
    not_ours = []   # v3.3.0: the IPRS works marked Not our client – a row each on the "Not our client" sheet
    for no, col in built["works"].items():
        p, w = col["place"], works[no]
        if not p:
            continue
        if p["to"] == "not_ours":
            changes.append([None, w["title"], "Not our client", f"IPRS work {no} – left out, on the 'Not our client' sheet"])
            names = lambda k: [c.get("name") for c in w.get(k) or [] if c.get("name")]
            not_ours.append({"row": None, "song": w.get("title") or "", "what": f"IPRS work {no}",
                             "fields": {"Title": w.get("title"), "Film / album": w.get("production"), "ISRC": isrc_list(w.get("isrc") or ""),
                                        "Composer": names("composers"), "Lyricist": names("authors"), "Publisher": names("publishers")}})
            continue
        if p["to"] == "new" or (p["to"] == "version" and not p.get("row")):
            new_rows.append((p, no))
            continue
        r = p["row"]
        if r not in songs:
            continue
        q = col["questions"]
        add_isrc = (q.get("isrc") or {}).get("add", True)
        isrc = col["checks"].get("version_isrc") or w["isrc_valid"] or w["isrc"]
        reg = next((g for g in songs[r]["registrations"] if g["society"] == "IPRS" and g.get("code") == no), None)
        if reg:
            b = blocks[reg["slot"] - 1] if reg["slot"] <= len(blocks) else None
            if b is None:
                continue
            done = []
            if add_isrc and fill(r, b["isrc"], isrc):
                done.append(f"ISRC {isrc}")
            if fill(r, b["iswc"], w["iswc_valid"] or w["iswc"]):
                done.append("ISWC")
            statuses(r, b, col)
            changes.append([r, title_of(r), f"IPRS block {b['slot']}", f"Tunecode {no} on this row" + (f" · filled {', '.join(done)}" if done else "")
                            + f" · Client: {col['checks']['client_status']} · General: {col['checks']['general_status']}"])
        else:
            b = next_empty(r)
            if b is None:
                changes.append([r, title_of(r), "Not filled", f"IPRS work {no}: all {len(blocks)} IPRS blocks are used"])
                continue
            _put(ws, r, b["code"], no, FILLED_FILL)
            if add_isrc:
                _put(ws, r, b["isrc"], isrc, FILLED_FILL)
            _put(ws, r, b["iswc"], w["iswc_valid"] or w["iswc"], FILLED_FILL)
            statuses(r, b, col)
            changes.append([r, title_of(r), f"IPRS block {b['slot']}", f"Tunecode {no} linked" + (f" with ISRC {isrc}" if add_isrc and isrc else "")
                            + f" · Client: {col['checks']['client_status']} · General: {col['checks']['general_status']}" + (f" · {col['purpose']}" if col["purpose"] else "")])
        if add_isrc and col["checks"]["isrc"]["new_isrc"] and fill(r, fields.get("isrc"), col["checks"]["isrc"]["new_isrc"]):
            changes.append([r, title_of(r), "ISRC filled", f"{col['checks']['isrc']['new_isrc']} – from IPRS work {no}"])
        if add_alt(r, "alt_title", "Alternate Work", chosen_alt(q.get("title"))):
            changes.append([r, title_of(r), "Alternate title", f"“{chosen_alt(q.get('title'))}” – IPRS work {no}; the LNV title is kept"])
        if add_alt(r, "alt_movie", "Alternate Movie Name", chosen_alt(q.get("album"))):
            changes.append([r, title_of(r), "Alternate album", f"“{chosen_alt(q.get('album'))}” – IPRS work {no}; the LNV film / album is kept"])
        for c in q.get("caes", []):
            slots = layout["slots"].get(c["group"], [])
            if c.get("lnv") and c["slot"] <= len(slots) and fill(r, slots[c["slot"] - 1]["cae"], _cae(c["ipi"])):
                changes.append([r, title_of(r), "CAE filled", f"{c['lnv_name']}: {c['ipi']} – from IPRS"])

    # the LNV rows with no IPRS work: a version with the Original's writers – the Original's tunecode with its ISRC;
    # otherwise to register
    for f in built["families"]:
        for j in f["rows"]:
            chk, r = j.get("check"), j["row"]
            if not chk or taken.get(r):
                continue
            b = next_empty(r)
            if b is None:
                continue
            if chk["status"] == "link":
                _put(ws, r, b["code"], chk["code"], FILLED_FILL)
                _put(ws, r, b["isrc"], chk["isrc"], FILLED_FILL)
                _put(ws, r, b["fields"].get("amendment_purpose"), ISRC_REMARK, FILLED_FILL)
                changes.append([r, title_of(r), f"IPRS block {b['slot']}", chk["text"]])
            else:
                _put(ws, r, b["fields"].get("client_status"), NEED_REG, FILLED_FILL)
                _put(ws, r, b["fields"].get("general_status"), NEED_REG, FILLED_FILL)
                changes.append([r, title_of(r), f"IPRS block {b['slot']}", chk["text"]])

    # new rows: under the song's last row (a version), or at the end (a work of its own)
    last = max([s for s in range(1, ws.max_row + 1) if any(ws.cell(s, c).value not in (None, "") for c in (1, 2))] + [1])
    uploaded = last
    sns = [int(float(v)) for v in (ws.cell(r, fields["sn"] + 1).value for r in range(2, last + 1)) if _num(v)] if "sn" in fields else []
    sn = max(sns + [last - 1])
    under, at_end, added = {}, [], []
    track = _column_named(ws, "Track version")
    orig = _column_named(ws, "Orginal Title")
    for p, no in sorted(new_rows, key=lambda t: works[t[1]]["title"]):
        w, col = works[no], built["works"][no]
        last += 1
        sn += 1
        _write_iprs_work(ws, layout, last, w, sn, ADDED_FILL, col["checks"]["client_status"])
        if blocks:
            _put(ws, last, blocks[0]["fields"].get("general_status"), col["checks"]["general_status"], ADDED_FILL)
            _put(ws, last, blocks[0]["fields"].get("amendment_purpose"), col["purpose"], ADDED_FILL)
        fam = fams.get(p.get("family"))
        if p["to"] == "version" and fam:
            head = songs[fam["head"]]
            _put(ws, last, fields.get("version"), "MOD", ADDED_FILL)
            _put(ws, last, track, p.get("kind") or "Other", ADDED_FILL)
            _put(ws, last, orig, head["title"], ADDED_FILL)
            anchor = max(j["row"] for j in fam["rows"])
            under.setdefault(anchor, []).append(last)
            added.append((last, sn, w["title"], f"IPRS · Other version · {p.get('kind') or 'Other'}"))
            changes.append([last, w["title"], "Added version", f"IPRS work {no} – an Other version ({p.get('kind') or 'Other'}) of “{head['title']}” (row {head['row']}), under its last row"])
        else:
            _put(ws, last, fields.get("version"), "ORI", ADDED_FILL)
            _put(ws, last, track, "Original", ADDED_FILL)
            _put(ws, last, orig, w["title"], ADDED_FILL)
            at_end.append(last)
            added.append((last, sn, w["title"], "IPRS · New row"))
            changes.append([last, w["title"], "Added song", f"IPRS work {no} – not in the LNV; a new row"])
    # v3.1.0: the songs typed by the reviewer (Add a song) – Original: merged into the song's row (its title the
    # Alternate Work, its ISRC added to the ISRC cell); Other version: a row of its own under the song's last row
    header = [c.value for c in ws[1]]
    for f in built["families"]:
        head_row = f["head"]
        for ty in f.get("typed", []):
            td = ty["data"]
            who = td.get("by") or "the reviewer"
            split, place = td.get("split"), td.get("place")
            if place == "deleted":
                changes.append([None, td.get("title") or "", "Deleted", f"ISRC {td.get('isrc')} – by {who}, no row"])
                continue
            if place == "not_ours":
                names = lambda g: [p.get("name") for p in (td.get("people") or {}).get(g) or []]
                not_ours.append({"row": None, "song": title_of(head_row), "what": "one ISRC of the song",
                                 "fields": {"Title": td.get("title"), "Film / album": td.get("album"), "ISRC": isrc_list(td.get("isrc")), "Composer": names("composers"),
                                            "Lyricist": names("authors"), "Singer": names("singers"), "Publisher": names("publishers")}})
                changes.append([None, td.get("title") or "", "Not our client", f"ISRC {td.get('isrc')} – by {who}, on the 'Not our client' sheet"])
                continue
            own = place == "original" and split   # a song of its own: never merged back
            if place == "original" and not split:
                if add_alt(head_row, "alt_title", "Alternate Work", td.get("title") if norm_title(td.get("title") or "") != norm_title(title_of(head_row)) else ""):
                    changes.append([head_row, title_of(head_row), "Alternate title", f"“{td.get('title')}” – typed by {who}; the LNV title is kept"])
                col = fields.get("isrc")
                if col is not None:
                    now = isrc_list(_text(ws, head_row, col))
                    fresh = [i for i in isrc_list(td.get("isrc")) if i not in now]
                    if fresh:
                        _put(ws, head_row, col, " | ".join(now + fresh), FILLED_FILL)
                        changes.append([head_row, title_of(head_row), "ISRC added", f"{', '.join(fresh)} – typed by {who}"])
                continue
            last += 1
            sn += 1
            typed.write(ws, layout, header, last, sn, td, None if own else {"title": title_of(head_row), "album": _text(ws, head_row, fields.get("movie"))},
                        _put, ADDED_FILL, _cae)
            for k, h in (("alt_title", "Alternate Work"), ("alt_movie", "Alternate Movie Name")):
                if split:
                    add_alt(last, k, h, td.get(k))
            kind = "Original" if own else td.get("kind") or "Other"
            _put(ws, last, track, kind, ADDED_FILL)
            _put(ws, last, orig, orig_of(td, title_of(head_row)), ADDED_FILL)
            anchor = max(j["row"] for j in f["rows"])
            under.setdefault(anchor, []).append(last)
            added.append((last, sn, td.get("title") or "", f"Typed by {who} · " + ("still to check" if place == "check" else "Original" if own else f"Other version · {kind}")))
            changes.append([last, td.get("title") or "", "Added song" if own else "Added version", f"By {who}, from an ISRC of row {head_row}'s song – a song of its own" if own else f"Typed by {who} – an Other version ({td.get('kind') or 'Other'}) of “{title_of(head_row)}” (row {head_row}), under its last row"])
    details = None
    if under:
        order = []
        for r in range(2, uploaded + 1):
            order.append(r)
            order += under.get(r, [])
        ws.order = order + at_end
        details = _details(path, ws.order, added)
        new_of = {old: n for n, old in enumerate(ws.order, start=2)}
        changes = [[new_of.get(c[0], c[0]) if c[0] else c[0], *c[1:]] for c in changes]
    cased = case_names(ws, last)
    if cased:
        changes.append([None, "", "Names", f"{cased} {NAMES_NOTE}"])
    changes, own = _final_format(ws, last, changes)
    changes.insert(0, [None, "", "Colours", "Yellow: filled from IPRS (a cell that was blank) · Green: a row added from IPRS"])
    # v3.3.0: the stage 1 LNV's "Not our client" sheet (when it has one) stays as it is; the IPRS works marked so get their own
    sheet = not_ours_sheet(not_ours, "IPRS")
    if sheet:
        sheet["name"] = "Not our client IPRS"
    return ws.save(changes, ["LNV row", "Title", "Change", "Detail"], (10, 45, 22, 90), log_name="MRM changes IPRS", extra=[x for x in (own or details, sheet) if x] or None)


def _num(v):
    try:
        float(v)
        return True
    except (TypeError, ValueError):
        return False
