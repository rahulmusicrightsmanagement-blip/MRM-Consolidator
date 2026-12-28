"""Excel outputs for each step. Every builder writes into a workbook so the
full report can reuse them."""
import io
import json
import re
from difflib import SequenceMatcher
from pathlib import Path

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from . import review, typed
from .dataclean import VERSION_RE, is_medley, other_films, person_key, phonetic, publisher_key, release_date, same_film, same_name, same_people, title_key
from .ipi import typed_key
from .iprs import SHARE_KEYS
from .master import LINK_FIELDS, lnv_link, lnv_links, read_layout
from .xlsx_patch import PatchSheet, compact
from .normalize import clean_text, duration_hms, is_link, isrc_list, isrc_rest, name_case, name_header, norm_ipi, norm_isrc, norm_title, pipe_isrcs, printable, same_party, show_date

HEADER_FILL = PatternFill("solid", fgColor="1F4E46")
HEADER_FONT = Font(bold=True, color="FFFFFF")
STATUS_FILLS = {
    "Match": PatternFill("solid", fgColor="D9F2E3"), "matched": PatternFill("solid", fgColor="D9F2E3"),
    "Amend": PatternFill("solid", fgColor="FFF1CC"), "differences": PatternFill("solid", fgColor="FFF1CC"),
    "Registration": PatternFill("solid", fgColor="FADBD8"), "unmatched": PatternFill("solid", fgColor="FADBD8"),
    "review": PatternFill("solid", fgColor="DDE7F7"),
    "error": PatternFill("solid", fgColor="FADBD8"), "warning": PatternFill("solid", fgColor="FFF1CC"),
}
ADDED_FILL = PatternFill("solid", fgColor="D9F2E3")
FILLED_FILL = PatternFill("solid", fgColor="FFF1CC")


def _sheet(wb, title, header, rows, status_col=None, widths=None):
    ws = wb.create_sheet(re.sub(r"[\[\]:*?/\\]", "-", title)[:31])  # Excel forbids these characters in sheet names
    ws.append(header)
    for cell in ws[1]:
        cell.fill, cell.font = HEADER_FILL, HEADER_FONT
        cell.alignment = Alignment(vertical="center", wrap_text=True)
    kinds = [name_header(h) for h in header]   # v2.5.3: names "Raju Singh", never "RAJU SINGH"
    for n, row in enumerate(rows, start=2):   # (ws.max_row walks every cell: not asked for each row)
        ws.append(["" if v is None else printable(name_case(v, kinds[c] == "company") if c < len(kinds) and kinds[c] and isinstance(v, str) else v)
                   for c, v in enumerate(row)])
        for c, v in enumerate(row, start=1):   # text stays text: a title that starts with "=" is never a formula
            if isinstance(v, str) and v[:1] == "=":
                ws.cell(n, c).data_type = "s"
        if status_col is not None:
            fill = STATUS_FILLS.get(str(row[status_col]))
            if fill:
                ws.cell(n, status_col + 1).fill = fill
    ws.freeze_panes = "B2"
    if rows:
        ws.auto_filter.ref = f"A1:{get_column_letter(len(header))}{len(rows) + 1}"
    for i, h in enumerate(header, start=1):
        width = (widths or {}).get(h)
        if width is None:
            sample = [len(str(h))] + [len(str(r[i - 1])) for r in rows[:200] if i - 1 < len(r)]
            width = min(max(sample) + 2, 60)
        ws.column_dimensions[get_column_letter(i)].width = width
    return ws


def _new_book():
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    return wb


def _bytes(wb):
    buf = io.BytesIO()
    wb.save(buf)
    return compact(buf.getvalue())


def name_columns(header):
    """v2.5.3: the columns of an LNV that hold names (0-based) -> "person" or "company": every Singer / Composer / Author
    / Publisher Name slot, Label, and the people the format has (Producer, Director, Principal, Supporting, Channel)."""
    layout = read_layout(header)
    out = {s["name"]: "company" if kind == "publishers" else "person" for kind, slots in layout["slots"].items() for s in slots}
    for i, h in enumerate(header):
        kind = name_header(h) if i not in out else None
        if kind and i not in out:
            out[i] = kind
    return out


def case_names(ws, last=None):
    """v2.5.3: every name in the sheet written "Raju Singh" – not "RAJU SINGH", "RAJU Singh" or "raju singh" – the cell's
    look kept. ws: a PatchSheet or an openpyxl sheet. How many cells changed."""
    cols = name_columns([c.value for c in ws[1]])
    if hasattr(ws, "_cells"):   # openpyxl: the cells it has (asking for one would add it)
        cells = [(cell, cols[c - 1]) for (r, c), cell in list(ws._cells.items()) if r > 1 and c - 1 in cols]
    else:
        cells = [(ws.cell(r, col + 1), kind) for col, kind in cols.items() for r in range(2, (last or ws.max_row) + 1)]
    n = 0
    for cell, kind in cells:
        v = cell.value
        if isinstance(v, str) and v:
            new = name_case(v, kind == "company")
            if new != v:
                cell.value = new
                n += 1
    return n


NAMES_NOTE = "names written with a capital first letter, the rest small (Raju Singh, not RAJU SINGH) – Singer, Composer, Lyricist, Publisher, Label …"


def names_cased(path):
    """v2.5.3: an LNV file as kept (the stage 2 LNV), with its names written "Raju Singh" – nothing else changed."""
    ws = PatchSheet(path)
    if not case_names(ws):
        with open(path, "rb") as fh:
            return compact(fh.read())
    return ws.save([], [], (), log_name=None)


# ---- Step 1 -----------------------------------------------------------------
def add_step1(wb, iprs):
    _sheet(wb, "1 Validation", ["Check", "Result", "Detail"],
           [[c["label"], "Passed" if c["passed"] else "Failed", c["detail"]] for c in iprs["checks"]])
    _sheet(wb, "1 Data issues", ["Internal No", "Title", "Severity", "Issue", "Detail"],
           [[i["internal_no"], i["title"], i["severity"], i["code"], i["message"]] for i in iprs["issues"]], status_col=2)
    _sheet(wb, "1 Cleanup log", ["Excel row", "Column", "Original value", "Cleaned value", "Action"],
           [[c["row"], c["column"], c["original"], c["cleaned"], c["action"]] for c in iprs["cleanup"]])


# ---- Step 2 -----------------------------------------------------------------
def oneline_table(iprs):
    works = iprs["works"]
    counts = {g: max([len(w[g]) for w in works] + [1]) for g in ("authors", "composers", "publishers")}
    header = ["Internal No", "Title", "Alternate Title", "ISWC", "ISRC", "Duration", "Language", "Category", "Status",
              "Performer", "Production Title", "Authors", "Composers", "Publishers"]
    for group, label in (("authors", "Author"), ("composers", "Composer"), ("publishers", "Publisher")):
        for n in range(1, counts[group] + 1):
            header += [f"{label} {n}", f"{label} {n} Role", f"{label} {n} IPI", f"{label} {n} Society", f"{label} {n} PER %"]
    header += ["Issues", "Source rows"]
    rows = []
    for w in works:
        row = [w["internal_no"], w["title"], w["alt_title"], w["iswc"], w["isrc"], w["duration"], w["language"],
               w["category"], w["status"], w["performer"], w["production"],
               len(w["authors"]), len(w["composers"]), len(w["publishers"])]
        for group in ("authors", "composers", "publishers"):
            people = w[group]
            for n in range(counts[group]):
                if n < len(people):
                    c = people[n]
                    row += [c["name"], c["role"], c["ipi"], c["society"], c["per_own"]]
                else:
                    row += ["", "", "", "", ""]
        row += [", ".join(w["issue_codes"]), ", ".join(map(str, w["source_rows"]))]
        rows.append(row)
    return header, rows


def add_step2(wb, iprs):
    header, rows = oneline_table(iprs)
    _sheet(wb, "2 One-line works", header, rows)
    share_labels = ["PER own %", "PER collect %", "MEC own %", "MEC collect %", "SYNC own %", "SYNC collect %"]
    _sheet(wb, "2 Contributors", ["Internal No", "Title", "Excel row", "Set", "Name type", "Role", "Name", "IPI", "Society"] + share_labels,
           [[w["internal_no"], w["title"], c["source_row"], c["set_no"], c["name_type"], c["role"], c["name"], c["ipi"], c["society"]]
            + [c[k] for k in SHARE_KEYS] for w in iprs["works"] for c in w["contributors"]])


# ---- Step 3 -----------------------------------------------------------------
STATE_LABELS = {"linked": "Linked", "review": "Needs review", "unmatched": "Not in master"}


def add_step3(wb, mapping):
    rows = []
    for l in mapping["links"]:
        comp = l.get("comparison") or {}
        diffs = [f"{f['field']}: {f['note'] or (f['iprs'] + ' ≠ ' + f['master'])}" for f in comp.get("fields", [])
                 if f["result"] in ("different", "missing_master")]
        rows.append([l["internal_no"], l["title"], STATE_LABELS[l["state"]], l["method"], l.get("master_row"),
                     l.get("master_title", ""), comp.get("status", l["state"]), "\n".join(diffs) or l["reason"]])
    _sheet(wb, "3 Mapping", ["IPRS Internal No", "IPRS title", "Link", "Linked by", "Master row", "Master title",
                             "Result", "Differences"], rows, status_col=6, widths={"Differences": 80})
    detail = [[l["internal_no"], l["title"], f["field"], f["iprs"], f["master"], f["result"], f["note"]]
              for l in mapping["links"] for f in l.get("comparison", {}).get("fields", [])]
    _sheet(wb, "3 Field comparison", ["IPRS Internal No", "Title", "Field", "IPRS value", "Master value", "Result", "Note"],
           detail, widths={"IPRS value": 50, "Master value": 50, "Note": 60})
    _sheet(wb, "3 Master only", ["Master row", "Title", "IPRS codes in master"],
           [[m["row"], m["title"], ", ".join(m["iprs_codes"])] for m in mapping["master_only"]])


# ---- Step 5 -----------------------------------------------------------------
STATE_NAMES = {"todo": "To do", "in_progress": "In progress", "submitted": "Submitted", "done": "Done", "ignored": "Not needed"}


def add_step5(wb, tunecodes, actions=None):
    actions = actions or {}
    societies = [s for s in ("IPRS", "PRS") if s in tunecodes["summary"]]
    header = ["Title", "Source", "Master row"]
    for s in societies:
        header += [f"{s} tunecode", f"{s} status", f"{s} found by", f"{s} reasons"]
    header += ["Master updates", "Progress"]
    rows = []
    for r in tunecodes["rows"]:
        row = [r["title"], "Added from IPRS" if r["origin"] == "iprs" else "Master", r["master_row"]]
        for s in societies:
            soc = r["societies"][s]
            row += [", ".join(soc["codes"]), soc["status"], soc["method"], "\n".join(soc["reasons"] + soc.get("notes", []))]
        row += ["\n".join(r["master_updates"])]
        targets = [s for s in societies if r["societies"][s]["status"] != "Match"] + (["MASTER"] if r["master_updates"] else [])
        row += ["\n".join(f"{t}: {STATE_NAMES[actions.get(r['key'] + '|' + t, {}).get('state', 'todo')]}" for t in targets)]
        rows.append(row)
    ws = _sheet(wb, "5 Tunecodes", header, rows, widths={f"{s} reasons": 60 for s in societies} | {"Master updates": 60})
    for i, s in enumerate(societies):
        col = 3 + i * 4 + 2
        for n in range(len(rows)):
            fill = STATUS_FILLS.get(rows[n][col - 1])
            if fill:
                ws.cell(n + 2, col).fill = fill
    if tunecodes.get("prs_not_in_report"):
        _sheet(wb, "5 PRS not in report", ["PRS tunecode", "Title", "Writers"],
               [[w["code"], w["title"], ", ".join(w["writers"])] for w in tunecodes["prs_not_in_report"]])


# ---- Step 4: final report in the master's own format -----------------------------
def _put(ws, row, col, value, fill):
    if col is None or value in (None, ""):
        return
    cell = ws.cell(row, col + 1)
    cell.value = printable(value)
    cell.fill = fill


def _write_iprs_work(ws, layout, row, w, sn, fill, status):
    """Write one IPRS work as a new row in the master's own (LNV) column layout."""
    fields, slots = layout["fields"], layout["slots"]
    category = [p.strip() for p in w["category"].split("/")]
    values = {"sn": sn, "title": w["title"], "isrc": w["isrc"], "iswc": w["iswc"], "alt_title": w["alt_title"],
              "movie": w["production"], "language": w["language"].title(), "duration": w["duration"],
              "sub_category": category[-1] if category else "", "label": ", ".join(p["name"] for p in w["publishers"])}
    for field, value in values.items():
        _put(ws, row, fields.get(field), value, fill)
    for n, singer in enumerate([s.strip() for s in w["performer"].split(",") if s.strip()][:len(slots.get("singers", []))]):
        _put(ws, row, slots["singers"][n]["name"], singer, fill)
        _put(ws, row, slots["singers"][n]["role"], "S", fill)
    for group in ("composers", "authors", "publishers"):
        people = [c for c in w[group] if not (group == "authors" and c["role"] == "CA")]
        for n, c in enumerate(people[:len(slots.get(group, []))]):
            slot = slots[group][n]
            _put(ws, row, slot["name"], c["name"], fill)
            _put(ws, row, slot["cae"], c["ipi"].lstrip("0"), fill)
            _put(ws, row, slot["role"], c["role"], fill)
            _put(ws, row, slot["perf"], c["per_own"], fill)
            _put(ws, row, slot["mech"], c["mec_own"], fill)
    iprs_blocks = [b for b in layout["blocks"] if b["society"] == "IPRS"]
    if iprs_blocks:
        b = iprs_blocks[0]
        _put(ws, row, b["isrc"], w["isrc"], fill)
        _put(ws, row, b["iswc"], w["iswc"], fill)
        _put(ws, row, b["code"], w["internal_no"], fill)
        _put(ws, row, b["fields"].get("client_status"), status, fill)


REPEAT_FILL = PatternFill("solid", fgColor="FBD9C9")
# Data clean fill fields -> the LNV's work field, or its contributor slots
DSP_FIELDS = {"ISRC": "isrc", "Release year": "release_year", "Release date": "release_date", "Duration": "duration", "Label": "label",
              "Movie / album": "movie", "Link": "website"}
DSP_SLOTS = {"Singers": "singers", "Lyricists": "authors", "Composers": "composers"}


def _put_names(ws, layout, row, group, names, fill, ipis=()):
    """Names into a contributor group's empty slots – with the CAE number of each one the IPI / CAE list knows."""
    slots = layout["slots"].get(group, [])
    for n, name in enumerate(names[:len(slots)]):
        _put(ws, row, slots[n]["name"], name, fill)
        if n < len(ipis) and ipis[n]:
            _put(ws, row, slots[n]["cae"], _cae(ipis[n]), fill)
        if group == "singers":
            _put(ws, row, slots[n]["role"], "S", fill)
    return len(names) > len(slots)


def _cae(ipi):
    """An IPI name number as the LNV writes its CAE numbers: a plain number (513185379), no leading zeros."""
    digits = re.sub(r"\D", "", str(ipi or ""))
    return int(digits) if digits else None


# The LNV's contributor groups and the step 2 field each one is
IPI_GROUPS = {"authors": "Lyricist", "composers": "Composer", "singers": "Singer", "publishers": "Publisher"}


def _listed(dsp, names, hints=frozenset(), typed=()):
    """Names (a DSP song's, going into the LNV) as the IPI / CAE list has them, and their IPIs. typed (v3.3.1): names the
    reviewer typed (ipi.typed_key) – kept as typed; only one that is the member's PA name gets its IPI."""
    index = (dsp or {}).get("ipi")
    if not index or not names:
        return list(names), []
    new, ids, _ = index.names(list(names), (), hints, typed)
    return new, ids


def _ipi_names(ws, layout, dsp):
    """The LNV's own names as the IPI / CAE list has them: a member's pseudonym or another spelling becomes the PA name
    (an LNV name is found by its CAE number first), and a slot with no CAE number gets the member's IPI (yellow). Not
    in a field where the reviewer chose the value – the LNV's own included. Names the list does not know stay."""
    from .normalize import norm_ipi
    index = dsp.get("ipi")
    if not index:
        return []
    kept = {(int(r), f) for r, f in dsp.get("kept", [])}
    groups = {g: layout["slots"].get(g, []) for g in IPI_GROUPS}
    title_col = layout["fields"].get("title")
    changes = []
    for row in range(2, len(ws.rows) + 1):
        cells = ws.rows[row - 1]
        at = lambda c: clean_text(cells[c]) if c < len(cells) else ""
        present = {g: [(sl, at(sl["name"]), norm_ipi(cells[sl["cae"]]) if sl["cae"] < len(cells) and cells[sl["cae"]] not in (None, "") else "")
                       for sl in slots if at(sl["name"])] for g, slots in groups.items()}
        if not any(present.values()):
            continue
        hints = index.hints([c for ps in present.values() for _, _, c in ps if c])
        title = at(title_col) if title_col is not None else ""
        for g, field in IPI_GROUPS.items():
            if (row, field) in kept:
                continue
            for sl, name, cae in present[g]:
                r = index.resolve(name, cae, hints)
                if not r:
                    continue
                renamed, numbered = r["name"] != name, not cae and bool(r["ipi"])
                if renamed:
                    _put(ws, row, sl["name"], r["name"], FILLED_FILL)
                if numbered:
                    _put(ws, row, sl["cae"], _cae(r["ipi"]), FILLED_FILL)
                if renamed or numbered:
                    changes.append([row, title, f"{field} – IPI / CAE list",
                                    (f"{name} → {r['name']}" if renamed else name) + (f" (IPI {r['ipi']} added)" if numbered else "")
                                    + " – the member's name in the IPI / CAE list"])
    return changes


def lnv_update(master_path, fills, adds, repeats, source):
    """The LNV updated from the DSP export only (no IPRS report yet) – see final_report."""
    return final_report(master_path, dsp={"fills": fills, "adds": adds, "repeats": repeats, "source": source})


PICK_FIELDS = {"Title": "title", "Film / album": "movie", "Year": "release_year", "ISRC": "isrc", "Label": "label",
               "Release date": "release_date", "Alternate title": "alt_title", "Link": "website",
               # v2.5.9: the other film / album name – the LNV Final Format's "Alternate Movie Name"
               "Alternate Film / album": "alt_movie",
               # v2.5.6: the song's language, Type of Work and Work type, picked in step 2 (the Original's, each other version's)
               "Language": "language", "Type of Work": "type_of_work", "Work type": "work_type",
               # v2.5.11: the song's length – typed mm:ss in step 2, written HH:MM:SS
               "Duration": "duration"}
# v2.5.6: the LNV columns of step 2's song details: a new row names its Original's unless one was picked for it ("tags")
SONG_TAGS = {"Language": "language", "Type of Work": "type_of_work", "Work type": "work_type"}
PICK_SLOTS = {"Lyricist": "authors", "Composer": "composers", "Singer": "singers", "Publisher": "publishers"}


# columns of the LNV a few sheets do not have: added after the last one when there is something to write
EXTRA_COLUMNS = {"release_date": "Date Of Release(DD-MM-YYYY)", "alt_title": "Alternate Work", "website": "Website1",
                 "alt_movie": "Alternate Movie Name",
                 # v2.5.6: the LNV Final Format's names – a sheet without them gets them when a value is picked
                 "language": "Language *", "type_of_work": "Type of Work *", "work_type": "Work Type *",
                 "duration": "Duration(HH:MM:SS)"}


def _last_column(ws):
    """The sheet's last column with a header (0-based) – one just added counts too."""
    return max([c for c, h in enumerate(ws[1]) if clean_text(h.value)] + [c - 1 for (r, c), v in ws.values.items() if r == 1 and clean_text(v)] + [-1])


def _column(ws, layout, field):
    """The LNV's column of a field – one of EXTRA_COLUMNS is added when the LNV has none (None for any other)."""
    fields = layout["fields"]
    if field not in fields and field in EXTRA_COLUMNS:
        fields[field] = _last_column(ws) + 1
        _put(ws, 1, fields[field], EXTRA_COLUMNS[field], ADDED_FILL)
    return fields.get(field)


SPOTIFY_TRACK = re.compile(r"spotify\.com/(?:[\w-]+/)?track/([A-Za-z0-9]{22})")


def _write_link(ws, layout, row, url, fill):
    """A link in the column the row's link stands in (a Spotify ID gets the track's ID), else in Website1. False when it
    is not a web link."""
    if not is_link(url):
        return False
    fields = layout["fields"]
    at = lambda f: clean_text(ws.cell(row, fields[f] + 1).value) if f in fields else ""
    _, field = lnv_link({f: at(f) for f in ("website", "website2", "spotify_id", "youtube")})
    track = SPOTIFY_TRACK.search(url)
    if track and at("spotify_id"):   # the ID names the old track: it goes with the link
        _put(ws, row, fields["spotify_id"], track.group(1), fill)
    if field != "spotify_id" or not track:
        _put(ws, row, fields[field] if field and field != "spotify_id" else _column(ws, layout, "website"), url, fill)
    return True


def _alternative_names(ws, layout, dsp):
    """The Alternative Work Name of each linked row: the work name of the source that was not kept joins the names the
    column has (yellow). Not where the reviewer chose the value."""
    kept = {(int(r), f) for r, f in dsp.get("kept", [])}
    fields, changes = layout["fields"], []
    for row, names in sorted((dsp.get("alternatives") or {}).items()):
        row = int(row)
        if (row, "Alternate title") in kept:
            continue
        old = clean_text(ws.cell(row, fields["alt_title"] + 1).value) if "alt_title" in fields else ""
        new = [x for x in names if not any(same_name(x, y) for y in re.split(r"[;|]", old))]
        if not new:
            continue
        _put(ws, row, _column(ws, layout, "alt_title"), " | ".join(([old] if old else []) + new), FILLED_FILL)
        changes.append([row, clean_text(ws.cell(row, fields["title"] + 1).value), "Alternative work name",
                        f"{'; '.join(new)} – the work name of the source that was not kept"])
    return changes


def _alternative_movies(ws, layout, dsp):
    """v2.5.9: the Alternate Film / album of each LNV row put in Original or Other version: the film / album names of
    the row and its recordings (the Original: of the rows and recordings merged into it too) that are not the one the
    row keeps – after the values chosen and filled are written – join the names the column has (yellow). Not where the
    reviewer chose the value."""
    kept = {(int(r), f) for r, f in dsp.get("kept", [])}
    fields, changes = layout["fields"], []
    if "movie" not in fields:
        return changes
    for row, names in sorted((dsp.get("films") or {}).items(), key=lambda t: int(t[0])):
        row = int(row)
        if (row, "Alternate Film / album") in kept:
            continue
        final = clean_text(ws.cell(row, fields["movie"] + 1).value)
        old = clean_text(ws.cell(row, fields["alt_movie"] + 1).value) if "alt_movie" in fields else ""
        new = [x for x in other_films(final, *names) if not any(same_film(x, y) for y in re.split(r"[;|]", old) if y.strip())]
        if not new:
            continue
        _put(ws, row, _column(ws, layout, "alt_movie"), " | ".join(([old] if old else []) + new), FILLED_FILL)
        changes.append([row, clean_text(ws.cell(row, fields["title"] + 1).value) if "title" in fields else "", "Alternate Film / album",
                        f"{'; '.join(new)} – the film / album name that was not kept"])
    return changes


def _merge_isrcs(ws, layout, dsp):
    """Every ISRC of a linked song in its ISRC cell – the LNV's and the DSP's – with a pipe between them, each once
    (yellow). A cell that holds other text is left alone; so is a row where the reviewer chose the value."""
    kept = {(int(r), f) for r, f in dsp.get("kept", [])}
    fields, changes = layout["fields"], []
    if "isrc" not in fields:
        return changes
    col = fields["isrc"] + 1
    plan = {int(r): list(v) for r, v in (dsp.get("isrcs") or {}).items()}
    # v2.3.0: the ISRCs the LNV itself has for a row – also the ones only in its society columns ("ISRC 1" …)
    lnv = {int(r): list(v) for r, v in (dsp.get("lnv_isrcs") or {}).items()}
    chosen = dsp.get("lnv_kept") or {}
    for row in range(2, len(ws.rows) + 1):
        old = clean_text(ws.cell(row, col).value)
        own = isrc_list(old)
        if not old and isrc_list(chosen.get(row)):   # the LNV's own, chosen: its ISRC cell has it too
            _put(ws, row, fields["isrc"], pipe_isrcs(isrc_list(chosen[row])), FILLED_FILL)
            changes.append([row, clean_text(ws.cell(row, fields["title"] + 1).value) if "title" in fields else "", "ISRC filled",
                            f"{pipe_isrcs(isrc_list(chosen[row]))} – the LNV's own ISRC from its society columns (ISRC 1 …), chosen by the reviewer"])
            continue
        if (row, "ISRC") in kept or (old and isrc_rest(old)):
            continue
        if not own:   # a blank ISRC cell: the row's ISRCs as the screens show them – the LNV's own, a linked song's too
            want = list(dict.fromkeys(lnv.get(row, []) + plan.get(row, [])))
            if want:
                _put(ws, row, fields["isrc"], pipe_isrcs(want), FILLED_FILL)
                theirs = [i for i in want if i not in lnv.get(row, [])]
                changes.append([row, clean_text(ws.cell(row, fields["title"] + 1).value) if "title" in fields else "", "ISRC filled",
                                f"{pipe_isrcs(want)} – " + ("the LNV's own ISRC from its society columns (ISRC 1 …)" if lnv.get(row) else "")
                                + (f"{'; ' if lnv.get(row) else ''}{', '.join(theirs)} from {dsp['source']}" if theirs else "")])
            continue
        # a row that is not linked only has what it holds written one way: no ISRC twice, a pipe between two
        want = list(dict.fromkeys(own + plan.get(row, [])))
        if not own or (want == own and (norm_isrc(old) == own[0] if len(own) == 1 else old == pipe_isrcs(own))):
            continue   # blank cells are filled with the other blanks (fills)
        _put(ws, row, fields["isrc"], pipe_isrcs(want), FILLED_FILL)
        added = [i for i in want if i not in own]
        changes.append([row, clean_text(ws.cell(row, fields["title"] + 1).value) if "title" in fields else "", "ISRCs merged",
                        f"{pipe_isrcs(want)} – " + (f"{', '.join(added)} added from {dsp['source']}" if added else "the same ISRCs, each once")])
    return changes


def _replace_names(ws, layout, row, group, names, fill, ipis=None):
    """The names of one contributor group replaced: a slot keeps its IPI only while it holds the same person; slots
    left over are emptied. ipis (names from the IPI / CAE list): each slot gets its name's IPI as its CAE number."""
    from .dataclean import person_key
    slots = layout["slots"].get(group, [])
    for n, slot in enumerate(slots):
        old = clean_text(ws.cell(row, slot["name"] + 1).value)
        new = names[n] if n < len(names) else ""
        ipi = (ipis[n] if ipis and n < len(ipis) else "") or ""
        if person_key(old) == person_key(new) and (ipis is None or old == new):
            if ipi and not clean_text(ws.cell(row, slot["cae"] + 1).value):
                ws.cell(row, slot["cae"] + 1).value = _cae(ipi)
                ws.cell(row, slot["cae"] + 1).fill = fill
            continue
        cell = ws.cell(row, slot["name"] + 1)
        cell.value = new or None
        cell.fill = fill
        for k in ("cae", "joshua"):
            ws.cell(row, slot[k] + 1).value = None
        if ipi:
            ws.cell(row, slot["cae"] + 1).value = _cae(ipi)
            ws.cell(row, slot["cae"] + 1).fill = fill
        if group == "singers":
            ws.cell(row, slot["role"] + 1).value = "S" if new else None
    return len(names) > len(slots)


def _row_links(ws, layout, row):
    """Every link an LNV row holds in its link columns (Website1, Website2, Spotify ID as a track link, YouTube)."""
    fields = layout["fields"]
    return lnv_links({f: clean_text(ws.cell(row, fields[f] + 1).value) for f in LINK_FIELDS if f in fields})


def _link_key(url):
    track = SPOTIFY_TRACK.search(url or "")
    return "spotify:" + track.group(1) if track else re.sub(r"^https?://(www\.)?", "", str(url or "").split("?")[0].split("#")[0].rstrip("/").lower())


def _add_links(ws, layout, row, urls, fill):
    """v2.4.0: the links a row lacks put in its link columns, the ones it has left where they are: a Spotify track's ID
    in a blank Spotify ID, a YouTube link in YouTube, any other in Website1, else Website2 (after what it holds).
    Returns the links added."""
    fields = layout["fields"]
    have = {_link_key(u) for u in _row_links(ws, layout, row)}
    added = []
    cell = lambda f: clean_text(ws.cell(row, fields[f] + 1).value) if f in fields else ""
    for url in urls:
        if not is_link(url) or _link_key(url) in have:
            continue
        have.add(_link_key(url))
        track = SPOTIFY_TRACK.search(url)
        if track and "spotify_id" in fields and not cell("spotify_id"):
            _put(ws, row, fields["spotify_id"], track.group(1), fill)
        elif re.search(r"youtu\.?be", url, re.I) and "youtube" in fields:
            _put(ws, row, fields["youtube"], ", ".join(x for x in (cell("youtube"), url) if x), fill)
        elif not cell("website"):
            _put(ws, row, _column(ws, layout, "website"), url, fill)
        elif "website2" in fields:
            _put(ws, row, fields["website2"], ", ".join(x for x in (cell("website2"), url) if x), fill)
        else:
            _put(ws, row, fields["website"], ", ".join(x for x in (cell("website"), url) if x), fill)
        added.append(url)
    return added


def _clear(ws, layout, row, field):
    """A field of an LNV row emptied (yellow): a person's every slot with its CAE, Joshua ID, role and shares; a link's
    every link column. Returns what it held ('' – it was blank already)."""
    fields, cells = layout["fields"], []
    if field in PICK_SLOTS:
        for sl in layout["slots"].get(PICK_SLOTS[field], []):
            if clean_text(ws.cell(row, sl["name"] + 1).value):
                cells.append((sl["name"], True))
                cells += [(sl[k], False) for k in ("cae", "joshua", "role", "perf", "mech")]
    elif field == "Link":
        cells = [(fields[f], True) for f in LINK_FIELDS if f in fields]
    elif PICK_FIELDS.get(field) in fields:
        cells = [(fields[PICK_FIELDS[field]], True)]
    old = []
    for col, shown in cells:
        cell = ws.cell(row, col + 1)
        v = clean_text(cell.value)
        if not v:
            continue
        if shown:
            old.append(v)
        cell.value, cell.fill = "", FILLED_FILL
    return ", ".join(old)


def _picks(ws, layout, dsp):
    """Values the reviewer took from the DSP over the LNV's own, where the two differ (yellow)."""
    fields, changes = layout["fields"], []
    title_of = lambda row: clean_text(ws.cell(row, fields["title"] + 1).value) if "title" in fields else ""
    for p in dsp.get("picks", []):
        row, field, value = p["row"], p["field"], p["value"]
        if p.get("choice") == "blank":   # v2.3.2: left blank on purpose – whatever the LNV has goes
            old = _clear(ws, layout, row, field)
            if old:
                changes.append([row, title_of(row), f"{field} left blank", f"{old} → (blank) – chosen by the reviewer"])
            continue
        values = [v for v in (value if isinstance(value, list) else [value]) if v]
        if not values:
            continue
        if field in PICK_SLOTS:
            slots = layout["slots"].get(PICK_SLOTS[field], [])
            old = ", ".join(x for x in (clean_text(ws.cell(row, sl["name"] + 1).value) for sl in slots) if x)
            title = title_of(row)
            ipis = p.get("ipis") if "ipis" in p else None
            if ipis is None and p.get("choice") in ("muso", "custom") and (dsp.get("ipi") or None):
                # v3.3.1: a name typed by the reviewer stays as typed (a suggestion taken is the PA name: it gets its IPI)
                # v3.7.0: a value the reviewer saved for the row is never changed, whoever wrote it first (typed as Muso
                # writes it, it was saved as Muso's): only the names of the uploaded files take the PA name by themselves
                listed, found = _listed(dsp, [str(v) for v in values], _row_hints(ws, layout, row, dsp), [typed_key(v) for v in values])
                if listed != [str(v) for v in values] or any(found):
                    values, ipis = listed, found
            more = _replace_names(ws, layout, row, PICK_SLOTS[field], values, FILLED_FILL, ipis)
            new = ", ".join(values) + (" (not all fit the LNV's slots)" if more else "")
        elif field == "Link" and len(values) > 1:   # several links chosen (every link of the Original): each one in
            title, old = title_of(row), ", ".join(_row_links(ws, layout, row))
            added = _add_links(ws, layout, row, [str(v).strip() for v in values], FILLED_FILL)
            if not added:
                continue
            new = ", ".join(added) + " added"
        elif field == "Link":
            title = title_of(row)
            old = next((clean_text(ws.cell(row, fields[f] + 1).value) for f in ("website", "website2", "spotify_id", "youtube")
                        if f in fields and clean_text(ws.cell(row, fields[f] + 1).value)), "")
            new = str(values[0]).strip()
            if not _write_link(ws, layout, row, new, FILLED_FILL):
                continue
        else:
            col = _column(ws, layout, PICK_FIELDS.get(field))
            if col is None:
                continue
            title = title_of(row)
            old = clean_text(ws.cell(row, col + 1).value)
            new = str(values[0])[:4] if field == "Year" else show_date(values[0]) if field == "Release date" \
                else (duration_hms(values[0]) or str(values[0])) if field == "Duration" \
                else (pipe_isrcs(isrc_list(values)) or " | ".join(str(v) for v in values)) if field == "ISRC" else values[0]
            cell = ws.cell(row, col + 1)
            cell.value, cell.fill = new, FILLED_FILL
        changes.append([row, title, f"{field} changed", f"{old or '(blank)'} → {new} – " + (p.get("why") or f"the {dsp['source']} value, chosen by the reviewer")])
    return changes


def _dsp_changes(ws, layout, dsp):
    """Step 1's answers on the LNV's own rows: blank fields the DSP fills (yellow – never over a value the LNV, or
    IPRS just now, has), and rows entered twice marked (orange – never deleted)."""
    # the LNV's names as the IPI / CAE list has them first: a value the reviewer chose (picks) is written over them
    fields, changes = layout["fields"], _ipi_names(ws, layout, dsp)
    changes += _alternative_names(ws, layout, dsp)   # before the titles chosen are written: they name the LNV's own
    changes += _merge_isrcs(ws, layout, dsp)
    changes += _picks(ws, layout, dsp)
    title_of = lambda row: clean_text(ws.cell(row, fields["title"] + 1).value) if "title" in fields else ""
    for f in dsp.get("fills", []):
        row, field, value = f["row"], f["field"], f["value"]
        if field in DSP_SLOTS:
            slots = layout["slots"].get(DSP_SLOTS[field], [])
            if any(clean_text(ws.cell(row, sl["name"] + 1).value) for sl in slots):
                continue
            names, ipis = _listed(dsp, [v.strip() for v in value.split(",") if v.strip()], _row_hints(ws, layout, row, dsp), f.get("typed") or ())
            if names != [v.strip() for v in value.split(",") if v.strip()]:
                value = ", ".join(names) + f" (the IPI / CAE list's names for {value})"
            if _put_names(ws, layout, row, DSP_SLOTS[field], names, FILLED_FILL, ipis):
                value += " (not all fit the LNV's slots)"
        else:
            col = _column(ws, layout, DSP_FIELDS.get(field))
            if col is None or clean_text(ws.cell(row, col + 1).value):
                continue
            if field == "Link" and not is_link(value):
                continue
            _put(ws, row, col, value, FILLED_FILL)
        changes.append([row, title_of(row), f"{field} filled", f"{value} – from {dsp['source']}"])
    # v2.5.9: once the row's film / album is written (chosen or filled), the names not kept are its Alternate Film / album
    changes += _alternative_movies(ws, layout, dsp)
    for r in dsp.get("repeats", []):
        if "title" in fields:
            ws.cell(r["row"], fields["title"] + 1).fill = REPEAT_FILL
        changes.append([r["row"], title_of(r["row"]), "Entered twice", f"The same song as row {r['keep']}, which is kept – check and remove"])
    return changes


def _row_hints(ws, layout, row, dsp):
    """The IPI / CAE list's members an LNV row names by CAE number: they decide a name two members share."""
    from .normalize import norm_ipi
    index = (dsp or {}).get("ipi")
    if not index:
        return frozenset()
    return index.hints([norm_ipi(ws.cell(row, sl["cae"] + 1).value) for g in IPI_GROUPS for sl in layout["slots"].get(g, [])
                        if ws.cell(row, sl["cae"] + 1).value not in (None, "")])


def _write_dsp_song(ws, layout, row, song, sn, extra=None, dsp=None):
    """One DSP song (or one version of it) as a new LNV row – its names as the IPI / CAE list has them."""
    fields = layout["fields"]
    year = (song.get("year") or "")[:4]
    values = {"sn": sn, "title": song["title"], "isrc": pipe_isrcs(song.get("isrcs") or []), "movie": song.get("album", ""),
              "release_year": year, "release_date": release_date(song.get("dates") or [], year),
              "duration": duration_hms(song.get("duration")) or song.get("duration", ""), "label": song.get("label", ""),
              "alt_title": " | ".join(song.get("alt") or []),
              "alt_movie": " | ".join(song.get("alt_movies") or []),
              "website": song.get("link", "") if is_link(song.get("link")) else "", **(extra or {})}
    for field, value in values.items():
        _put(ws, row, _column(ws, layout, field) if value else fields.get(field), value, ADDED_FILL)
    mine = song.get("typed") or {}   # v3.3.1: names typed in a correction – kept as typed
    for group, key, field in (("authors", "lyricists", "Lyricist"), ("composers", "composers", "Composer"), ("singers", "singers", "Singer")):
        names, ipis = _listed(dsp, song.get(key, []), typed=mine.get(field, ()))
        _put_names(ws, layout, row, group, names, ADDED_FILL, ipis)
    # v2.5.11: the publishers its recordings credit (a society or an administrator is no publisher) – they were left out
    pubs = [p for p in song.get("publishers") or [] if publisher_key(p)]
    if pubs:
        names, ipis = _listed(dsp, pubs, typed=mine.get("Publisher", ()))
        _put_names(ws, layout, row, "publishers", names, ADDED_FILL, ipis)
        for slot in layout["slots"].get("publishers", [])[:len(names)]:
            _put(ws, row, slot["role"], "E", ADDED_FILL)


def _has_publisher(ws, layout, row):
    return any(clean_text(ws.cell(row, sl["name"] + 1).value) for sl in layout["slots"].get("publishers", []))


def _original_publishers(ws, layout, row, original, uploaded):
    """v2.5.11: a new row of a version (or of a new recording of an LNV work) whose recording credits no publisher takes
    its Original's: that LNV row's publisher slots – name, CAE, role, shares – as they are written by now. Returns the
    names copied."""
    src = (original or {}).get("row")
    if not isinstance(src, int) or not 2 <= src <= uploaded or _has_publisher(ws, layout, row):
        return []
    names = []
    for sl in layout["slots"].get("publishers", []):
        name = clean_text(ws.cell(src, sl["name"] + 1).value)
        if not name:
            continue
        names.append(name)
        for k in SLOT_COLS:
            v = ws.cell(src, sl[k] + 1).value
            if v not in (None, ""):
                _put(ws, row, sl[k], v, ADDED_FILL)
    return names


ORIGINAL_COLUMNS = {"original_work": "Original Work", "original_movie": "Original Movie / Album"}


def _original_columns(ws, layout):
    """The columns naming a version's original work: the LNV's own, else two new ones after its last column."""
    fields = layout["fields"]
    last = _last_column(ws)
    for field, header in ORIGINAL_COLUMNS.items():
        if field not in fields:
            last += 1
            fields[field] = last
            _put(ws, 1, last, header, ADDED_FILL)


REMARK_COLUMN = "Remark"


def _remark_column(ws, why, uploaded):
    """The LNV's last column: why a song was mapped, in the dropdown's own words. An LNV that has it already (an earlier
    download, uploaded again) keeps it where it is – with the remarks of now."""
    head = {c: clean_text(v.value) for c, v in enumerate(ws[1], start=1)}
    head.update({c: clean_text(v) for (r, c), v in ws.values.items() if r == 1})
    col = next((c for c, h in sorted(head.items()) if h == REMARK_COLUMN), None) or max([c for c, h in head.items() if h] + [0]) + 1
    _put(ws, 1, col - 1, REMARK_COLUMN, ADDED_FILL)
    for r, ns in why.items():
        if ns:
            _put(ws, r, col - 1, "; ".join(ns), ADDED_FILL if r > uploaded else FILLED_FILL)


def _version_of(v):
    o = v["original"]
    return f"{v['type']} of '{o['title']}'" + (f" (row {o['row']})" if o.get("row") else "")


def _same_new_version(v, work):
    """A version to add and an IPRS-only work to add that are one recording: an ISRC, or the whole title (version
    tag and all) and the writers."""
    if work.get("isrc_valid") and work["isrc_valid"] in v["isrcs"]:
        return True
    return phonetic(v["title"]) == phonetic(work["title"]) and _same_new_song(v, work)


def _same_new_song(song, work):
    """A DSP song to add and an IPRS-only work to add that are one song: same title, and the same writers or ISRC."""
    if title_key(song["title"]) != title_key(work["title"]):
        return False
    if work.get("isrc_valid") and work["isrc_valid"] in (song.get("isrcs") or []):
        return True
    a = {person_key(n) for n in song.get("lyricists", []) + song.get("composers", [])} - {""}
    b = {person_key(p["name"]) for p in work.get("authors", []) + work.get("composers", [])} - {""}
    return bool(a and b) and same_people(a, b)


def _keep_rows(ws, keep):
    """Only the header and these rows stay, one below another – in one pass (delete_rows moves every cell below it each
    time: minutes on a large LNV). Each cell keeps its format and link, each row its height."""
    new = {old: n for n, old in enumerate([1, *sorted(r for r in keep if r > 1)], start=1)}
    cells = {}
    for (r, c), cell in ws._cells.items():
        if r in new:
            cell.row = new[r]
            cells[(new[r], c)] = cell
    ws._cells = cells
    for cell in cells.values():   # a link names its cell: it moves with it, and those of the rows left out go
        if cell.hyperlink:
            cell.hyperlink.ref = cell.coordinate
    ws._hyperlinks = [c.hyperlink for c in cells.values() if c.hyperlink]
    heights = {new[r]: d for r, d in ws.row_dimensions.items() if r in new}
    for r in list(ws.row_dimensions):
        del ws.row_dimensions[r]
    for r, d in heights.items():
        d.index = r
        ws.row_dimensions[r] = d


def lnv_action_report(master_path, iprs, final, tunecodes, society, status):
    """Our master (LNV format) cut down to the songs that need this action at this society.

    status "Amend"        → songs registered at the society whose registration differs from ours;
    status "Registration" → songs with no tune code at the society.
    The society's block gets Client status = Amendment / Registration and, for amendments, the reasons in
    "Purpose of amendment" (highlighted yellow). A sheet "Why" lists each song and its reasons.
    """
    wb = openpyxl.load_workbook(master_path)
    ws = wb.worksheets[0]
    layout = read_layout([c.value for c in ws[1]])
    blocks = [b for b in layout["blocks"] if b["society"] == society]
    works = {w["internal_no"]: w for w in (iprs or {}).get("works", [])}
    finals = {r["key"]: r for r in final["rows"]}
    label = "Amendment" if status == "Amend" else "Registration"
    picked = [r for r in tunecodes["rows"] if r["societies"].get(society, {}).get("status") == status]

    keep, notes = set(), []
    last = max([s for s in range(1, ws.max_row + 1) if any(ws.cell(s, c).value not in (None, "") for c in (1, 2))] + [1])
    for r in picked:
        res = r["societies"][society]
        if r["master_row"]:
            row = r["master_row"]
        else:  # a song the master does not have yet (added from the IPRS report)
            last += 1
            row = last
            ids = finals[r["key"]]["iprs_works"]
            if ids and ids[0] in works:
                _write_iprs_work(ws, layout, row, works[ids[0]], "", ADDED_FILL, "Added from IPRS report")
        keep.add(row)
        block = next((b for b in blocks if str(ws.cell(row, b["code"] + 1).value or "") in res["codes"]), None) \
            or next((b for b in blocks if ws.cell(row, b["code"] + 1).value in (None, "")), None) or (blocks[0] if blocks else None)
        if block:
            _put(ws, row, block["fields"].get("client_status"), label, FILLED_FILL)
            if status == "Amend":
                _put(ws, row, block["fields"].get("amendment_purpose"), "; ".join(res["reasons"]), FILLED_FILL)
        notes.append([r["title"], ", ".join(res["codes"]) or "—", label, "\n".join(res["reasons"])])

    _keep_rows(ws, keep)
    case_names(ws)   # v2.5.3: names "Raju Singh"
    sn_col = layout["fields"].get("sn")
    if sn_col is not None:
        for n in range(2, ws.max_row + 1):
            ws.cell(n, sn_col + 1).value = n - 1

    for name in ("MRM changes", "Why"):
        if name in wb.sheetnames:
            del wb[name]
    why = wb.create_sheet("Why")
    why.append(["Title", f"{society} tune code", "Action", "Reason"])
    for cell in why[1]:
        cell.fill, cell.font = HEADER_FILL, HEADER_FONT
    for r, n in enumerate(notes, start=2):
        why.append([printable(v) for v in n])
        for c, v in enumerate(n, start=1):
            if isinstance(v, str) and v[:1] == "=":
                why.cell(r, c).data_type = "s"
    for col, width in zip("ABCD", (45, 22, 16, 90)):
        why.column_dimensions[col].width = width
    return _bytes(wb)


GROUP_OF = {"Authors": "authors", "Composers": "composers", "Publishers": "publishers"}
SLOT_COLS = ("name", "cae", "joshua", "role", "perf", "mech")


def _master_people(ws, slots, row):
    return [{"name": clean_text(ws.cell(row, s["name"] + 1).value), "ipi": norm_ipi(ws.cell(row, s["cae"] + 1).value)}
            for s in slots if clean_text(ws.cell(row, s["name"] + 1).value)]


def apply_master_edits(ws, layout, edits, works):
    """Write the IPRS value into the master for every field the reviewer chose "IPRS" (or "Add to master") for.
    Returns change-log rows."""
    fields, slots = layout["fields"], layout["slots"]
    changes = []
    chosen = {}
    for e in edits:
        if e["choice"] == "iprs" and e["internal_no"] in works:
            chosen.setdefault(e["master_row"], {})[e["field"]] = works[e["internal_no"]]
    for row, picks in chosen.items():
        for field, w in picks.items():
            detail = f"From IPRS work {w['internal_no']}"
            if field == "Alternate title":
                # The IPRS title joins the master's "Alternate Work" names, so the next report matches by itself.
                old = clean_text(ws.cell(row, fields["alt_title"] + 1).value) if "alt_title" in fields else ""
                value = w["title"] if not old else old if norm_title(w["title"]) in {norm_title(t) for t in old.split(";")} \
                    else f"{old}; {w['title']}"
                _put(ws, row, fields.get("alt_title"), value, FILLED_FILL)
            elif field in ("Language", "Film / album"):
                value = w["language"] if field == "Language" else w["production"]
                _put(ws, row, fields.get("language" if field == "Language" else "movie"), value, FILLED_FILL)
            elif field == "Singers":
                names = [n.strip() for n in re.split(r"[,;]", w["performer"] or "") if n.strip()]
                group_slots = slots.get("singers", [])
                for slot in group_slots:
                    ws.cell(row, slot["name"] + 1).value = None
                for n, name in enumerate(names[:len(group_slots)]):
                    _put(ws, row, group_slots[n]["name"], name, FILLED_FILL)
                value = "; ".join(names)
                if len(names) > len(group_slots):
                    detail += f" (only {len(group_slots)} of {len(names)} fit the master's slots)"
            elif field in ("Title", "Duration"):
                value = w["title"] if field == "Title" else w["duration"]
                _put(ws, row, fields.get(field.lower()), value, FILLED_FILL)
            elif field in ("ISWC", "ISRC"):
                key = field.lower()
                value = w[f"{key}_valid"] or w[key]
                held = isrc_list(ws.cell(row, fields["isrc"] + 1).value) if key == "isrc" and "isrc" in fields else []
                # a cell with several ISRCs keeps them: IPRS's comes first
                _put(ws, row, fields.get(key), pipe_isrcs([value, *held]) if len(held) > 1 else value, FILLED_FILL)
                for b in layout["blocks"]:  # the IPRS block that carries this work's tune code
                    if b["society"] == "IPRS" and str(ws.cell(row, b["code"] + 1).value or "").strip() == w["internal_no"]:
                        _put(ws, row, b[key], value, FILLED_FILL)
            else:
                group = GROUP_OF[field]
                people = list(w[group])
                if group == "authors":
                    # A composer/author (CA) sits in the composer slots; list them as author only if the composers
                    # the master will end up with do not already hold them.
                    composers = w["composers"] if "Composers" in picks else _master_people(ws, slots.get("composers", []), row)
                    people = [c for c in people if c["role"] != "CA"
                              or not any(same_party(c["name"], p["name"], c["ipi"], p["ipi"]) for p in composers)]
                group_slots = slots.get(group, [])
                for slot in group_slots:
                    for col in SLOT_COLS:
                        ws.cell(row, slot[col] + 1).value = None
                for n, c in enumerate(people[:len(group_slots)]):
                    slot = group_slots[n]
                    _put(ws, row, slot["name"], c["name"], FILLED_FILL)
                    _put(ws, row, slot["cae"], c["ipi"].lstrip("0"), FILLED_FILL)
                    _put(ws, row, slot["role"], c["role"], FILLED_FILL)
                    _put(ws, row, slot["perf"], c["per_own"], FILLED_FILL)
                    _put(ws, row, slot["mech"], c["mec_own"], FILLED_FILL)
                value = "; ".join(c["name"] for c in people)
                if len(people) > len(group_slots):
                    detail += f" (only {len(group_slots)} of {len(people)} fit the master's slots)"
            title = clean_text(ws.cell(row, fields["title"] + 1).value) if "title" in fields else ""
            changes.append([row, title, f"{field} from IPRS", f"{value} – {detail}"])
    return changes


def _write_fill_row(ws, iprs_blocks, row, f):
    """Write one song's planned IPRS blocks (or its 'Not registered' / 'Not our work' status) into a master row."""
    changes = []
    for b in f["blocks"]:
        block = iprs_blocks[b["slot"] - 1] if b["slot"] <= len(iprs_blocks) else None
        if block is None or b.get("round") == "kept":  # an earlier amendment round stays exactly as it was
            continue
        _put(ws, row, block["isrc"], b["isrc"], FILLED_FILL)
        _put(ws, row, block["iswc"], b["iswc"], FILLED_FILL)
        _put(ws, row, block["code"], b["internal_no"], FILLED_FILL)
        _put(ws, row, block["fields"].get("client_status"), b["client_status"], FILLED_FILL)
        _put(ws, row, block["fields"].get("general_status"), b["general_status"], FILLED_FILL)
        _put(ws, row, block["fields"].get("amendment_purpose"), b["purpose"], FILLED_FILL)
        changes.append([row, f["title"], f"IPRS block {b['slot']}",
                        f"{b['internal_no']} · Client: {b['client_status']} · General: {b['general_status']}"
                        + (f" · {b['purpose']}" if b["purpose"] else "")])
    slot = f.get("status_slot")
    if not f["blocks"] and f["state"] in ("not_registered", "not_our_work") and slot and slot <= len(iprs_blocks):
        block = iprs_blocks[slot - 1]  # the first empty block – a block with anything in it is never written
        text = "Not our work" if f["state"] == "not_our_work" else "Not registered"
        _put(ws, row, block["fields"].get("client_status"), text, FILLED_FILL)
        _put(ws, row, block["fields"].get("general_status"), text, FILLED_FILL)
        changes.append([row, f["title"], f"IPRS block {slot}", text])
    for code in f["overflow"]:
        changes.append([row, f["title"], "Not filled", f"IPRS work {code}: all {len(iprs_blocks)} IPRS blocks are used"])
    return changes


def final_report(master_path, iprs=None, final=None, edits=(), fill=None, dsp=None, arrange=None, order="song", log_name="MRM changes"):
    """The final LNV: the client's own LNV file with everything applied – the IPRS columns filled from the IPRS
    report and the values the reviewer chose to take from IPRS (yellow), step 1's answers from the DSP export (blank
    fields filled, yellow; repeats marked, orange), and the songs the LNV was missing appended (green): the DSP's new
    songs and the IPRS-only works, a song that is both added once. A DSP song's versions the LNV lacks (remix, lofi …)
    get rows of their own (VERSION "MOD") naming their original in two columns, Original Work and Original Movie /
    Album, added after the LNV's last column. Every change is listed in "MRM changes".
    arrange (review.families, the step 2 download): the rows in alphabetical order, each song's rows together under its
    main version, with three columns more – the main version's row, its title, and the row in the uploaded LNV;
    order "album": A–Z by album first. log_name: the change list's sheet (a stage 2 LNV keeps step 2's own list)."""
    ws = PatchSheet(master_path)   # only the changed cells are written: a whole LNV takes openpyxl about a minute
    layout = read_layout([c.value for c in ws[1]])
    iprs_blocks = [b for b in layout["blocks"] if b["society"] == "IPRS"]
    works = {w["internal_no"]: w for w in (iprs or {}).get("works", [])}
    plan = {f["key"]: f for f in (fill or {}).get("rows", [])}
    changes = []

    for r in (final or {}).get("rows", []):
        if r["origin"] == "master" and r["key"] in plan:
            changes += _write_fill_row(ws, iprs_blocks, r["master_row"], plan[r["key"]])
    changes += apply_master_edits(ws, layout, edits, works)
    if dsp:
        changes += _dsp_changes(ws, layout, dsp)

    last = max([s for s in range(1, ws.max_row + 1) if any(ws.cell(s, c).value not in (None, "") for c in (1, 2))] + [1])
    uploaded = last   # the uploaded LNV's last row: the rows after it are new
    sn = last - 1
    added_works = [works[r["iprs_works"][0]] for r in (final or {}).get("added", [])]
    iprs_rows = {}
    for r in (final or {}).get("added", []):
        w = works[r["iprs_works"][0]]
        last += 1
        sn += 1
        iprs_rows[w["internal_no"]] = last
        _write_iprs_work(ws, layout, last, w, sn, ADDED_FILL, "")
        changes.append([last, w["title"], "Added song", f"Missing from master; IPRS work {w['internal_no']}"])
        if r["key"] in plan:
            changes += _write_fill_row(ws, iprs_blocks, last, plan[r["key"]])
    added = {}   # song key -> its new row, for the versions naming it
    answered = {}   # new rows of songs the reviewer answered themselves: the "Checked as" column
    who = {}   # v3.8.0: new row -> whose it is: {"ids": [recordings]} or {"typed": key, "place"}, "isrcs": every ISRC it had
    track = {}   # v2.2.1: the new rows' "Track version" – Original, or the kind of version (Lofi, Remix …)
    why = {int(r): list(ns) for r, ns in ((dsp or {}).get("remarks") or {}).items()}   # row -> its remarks

    def remark(row, names):
        for x in names or ():
            if x not in why.setdefault(row, []):
                why[row].append(x)
    versions = (dsp or {}).get("versions") or {}
    if versions.get("rows") or versions.get("named") or any(s.get("origin") for s in (dsp or {}).get("adds", [])) \
            or any(t.get("original") for t in (dsp or {}).get("typed", [])):
        _original_columns(ws, layout)
    for song in (dsp or {}).get("adds", []):
        if "original" in song:   # the song's row holds its original only; each version gets a row of its own below
            if not song["original"]:
                continue
            song = {**song, **song["original"]}
        twin = next((w for w in added_works if _same_new_song(song, w)), None)
        if twin:
            added[song["key"]] = iprs_rows[twin["internal_no"]]
            remark(added[song["key"]], song.get("remark"))
            changes.append([None, song["title"], "Not added twice", f"Also new from {dsp['source']}; added once, from IPRS work {twin['internal_no']}"])
            continue
        last += 1
        sn += 1
        added[song["key"]] = last
        if (song.get("decision") or {}).get("choice") == "add" and not (song.get("decision") or {}).get("auto"):
            answered[last] = "New row"
        remark(last, song.get("remark"))
        g = song.get("origin")
        track[last] = review.version_kind([song["title"]], song.get("type")) if g else "Original"
        # v2.5.6: the language, Type of Work and Work type picked for the recording, else (a new recording of an LNV work)
        # its Original's
        tags = {c: (song.get("tags") or {}).get(c, (g or {}).get(c, "")) for c in SONG_TAGS.values()}
        _write_dsp_song(ws, layout, last, song, sn,
                        {"version": "MOD", **tags, "original_work": g["title"], "original_movie": g["album"]} if g
                        else {"version": "ORI", **{c: t for c, t in tags.items() if t}} if "original" in song
                        else {c: t for c, t in tags.items() if t} or None, dsp=dsp)
        changes.append([last, song["title"], "Added recording" if g else "Added song",
                        (f"A new recording of '{g['title']}' (row {g['row']}); " if g else "Not in the LNV; ") + f"from {dsp['source']}"
                        + (f" (ISRC {song['isrcs'][0]})" if song.get("isrcs") else "")])
        if g and (pubs := _original_publishers(ws, layout, last, g, uploaded)):
            changes.append([last, song["title"], "Publisher filled", f"{', '.join(pubs)} – its Original's (row {g['row']}); {dsp['source']} credits none"])

    fields = layout["fields"]
    for v in versions.get("named", []):
        o = v["original"]
        if not any(clean_text(ws.cell(v["row"], fields[f] + 1).value) for f in ORIGINAL_COLUMNS):
            _put(ws, v["row"], fields["original_work"], o["title"], FILLED_FILL)
            _put(ws, v["row"], fields["original_movie"], o["album"], FILLED_FILL)
            changes.append([v["row"], clean_text(ws.cell(v["row"], fields["title"] + 1).value), "Original named", _version_of(v)])
    # v2.5.13: the recordings of the songs the reviewer sent to a new row – their versions' rows are checked too
    mine = {x for song in (dsp or {}).get("adds", []) if (song.get("decision") or {}).get("choice") == "add" and not (song.get("decision") or {}).get("auto")
            for q in [song, song.get("original") or {}, *(song.get("parts") or [])] for x in q.get("sheet") or ()}
    for v in versions.get("rows", []):
        o = v["original"]
        twin = next((w for w in added_works if _same_new_version(v, w)), None)
        if twin:
            remark(iprs_rows[twin["internal_no"]], v.get("remark"))
            changes.append([None, v["title"], "Not added twice", f"Also new from {dsp['source']}; added once, from IPRS work {twin['internal_no']}"])
            continue
        last += 1
        sn += 1
        remark(last, v.get("remark"))
        who[last] = {"ids": list(v.get("sheet") or ()), "isrcs": v.get("had") or v.get("isrcs") or []}
        # v2.5.13: a version of a song the reviewer sent to a new row: checked with it
        if set(v.get("sheet") or ()) & mine:
            answered[last] = "New row"
        if o.get("add"):
            o = {**o, "row": added.get(o["add"])}
        track[last] = "Original" if v.get("lead") else review.version_kind([v["title"]], v.get("type"))
        if v.get("lead"):   # v2.2.1: the main version put in Original with no LNV row there – the song itself
            _write_dsp_song(ws, layout, last, v, sn, {"version": "ORI", **{c: t for c, t in (v.get("tags") or {}).items() if t}}, dsp=dsp)
            changes.append([last, v["title"], "Added song", f"The main version, put in Original; not in the LNV; from {dsp['source']}"
                            + (f" (ISRC {v['isrcs'][0]})" if v.get("isrcs") else "")])
            continue
        # v2.5.6: the language, Type of Work and Work type picked for the recording, else the Original's
        tags = {c: (v.get("tags") or {}).get(c, o.get(c, "")) for c in SONG_TAGS.values()}
        _write_dsp_song(ws, layout, last, v, sn, {"version": "MOD", **tags,
                                                  "original_work": o["title"], "original_movie": o["album"]}, dsp=dsp)
        changes.append([last, v["title"], "Added version", f"{_version_of({**v, 'original': o})}; not in the LNV; from {dsp['source']}"
                        + (f" (ISRC {v['isrcs'][0]})" if v.get("isrcs") else "")])
        if pubs := _original_publishers(ws, layout, last, o, uploaded):
            changes.append([last, v["title"], "Publisher filled", f"{', '.join(pubs)} – its Original's (row {o['row']}); {dsp['source']} credits none"])

    header = [c.value for c in ws[1]]
    for t in (dsp or {}).get("typed", []):
        if t.get("merged") is not None:   # v2.5.17: put in Original – merged into the song's one row, no row of its own
            changes.append([t["merged"] if isinstance(t["merged"], int) else None, t["data"]["title"], "Added song (typed)",
                            "Typed by the reviewer" + (f", added to '{t['data'].get('to_title')}'" if t["data"].get("to_title") else "")
                            + " – Original: merged into the song's row (its title in the Alternative work name, its ISRC in the ISRC cell)"
                            + f" (ISRC {t['data']['isrc']})"])
            continue
        last += 1
        sn += 1
        who[last] = {"typed": t.get("key"), "place": "check" if t.get("open") else t.get("place"), "isrcs": isrc_list(t["data"].get("isrc"))}
        o = t.get("original")
        if o and o.get("add"):
            o = {**o, "row": added.get(o["add"])}
        typed.write(ws, layout, header, last, sn, t["data"], o, _put, ADDED_FILL, _cae)
        for f in ("alt_title", "alt_movie"):   # v2.5.14: its Alternative work name, its Alternate Film / album
            if t["data"].get(f):
                _put(ws, last, _column(ws, layout, f), t["data"][f], ADDED_FILL)
        if not t.get("open"):   # v3.6.0: "Check details later" – in the file, not as checked
            answered[last] = "Typed by you"
        # v2.5.17: the kind of version picked for it (else what its title says) – Original when it is the song itself
        track[last] = "Original" if t.get("place") == "original" or not o else (t["data"].get("kind") or review.version_kind([t["data"]["title"]]))
        changes.append([last, t["data"]["title"], "Added song (typed)", ("Its details are still to check – made from one ISRC" if t.get("open") else
                        "Made from one ISRC" if t["data"].get("split") else "Typed by the reviewer") + (f", added to '{o['title']}'" + (f" (row {o['row']})" if o.get("row") else "") if o else "")
                        + f" (ISRC {t['data']['isrc']})"])
        if arrange is not None and t.get("family"):
            arrange = {**arrange, "rows": {**(arrange.get("rows") or {}), last: t["family"]}}

    for r, ns in sorted(why.items()):
        if ns:
            changes.append([r, clean_text(ws.cell(r, layout["fields"]["title"] + 1).value), "Remark", "; ".join(ns)])
    # v2.4.0: the Original keeps every link – its own, the rows merged into it, its recordings' – unless a link was chosen
    picked = {(int(r), f) for r, f in (dsp or {}).get("kept", [])}
    for keep, urls in sorted(((dsp or {}).get("links") or {}).items(), key=lambda t: int(t[0])):
        keep = int(keep)
        if (keep, "Link") in picked or not 2 <= keep <= uploaded:
            continue
        drops = [int(r) for r in ((dsp or {}).get("merge") or {}).get(keep, ((dsp or {}).get("merge") or {}).get(str(keep), [])) if 2 <= int(r) <= uploaded]
        added = _add_links(ws, layout, keep, [u for r in drops for u in _row_links(ws, layout, r)] + list(urls), FILLED_FILL)
        if added:
            changes.append([keep, clean_text(ws.cell(keep, layout["fields"]["title"] + 1).value) if "title" in layout["fields"] else "",
                            "Links added", f"{', '.join(added)} – the Original keeps every link of the song (its rows' and {(dsp or {}).get('source') or 'the DSP'}'s)"])
    # Original is one row (step 2, v2.0: the matches the reviewer put in Original): its other rows are merged into the
    # first one put there – their titles are its Alternative Work Name, their ISRCs in its ISRC cell – and left out
    merged = {}
    for keep, drop in sorted(((dsp or {}).get("merge") or {}).items()):
        for r in drop:
            if 2 <= int(r) <= uploaded and int(r) != int(keep) and int(r) not in merged:
                merged[int(r)] = int(keep)
    # the LNV rows the reviewer deleted in step 2 (v2.0): out of the file
    deleted = {int(r) for r in (dsp or {}).get("delete") or () if 2 <= int(r) <= uploaded and int(r) not in merged}
    if deleted:
        title_of = lambda r: clean_text(ws.cell(r, layout["fields"]["title"] + 1).value) if "title" in layout["fields"] else ""
        changes = [c for c in changes if c[0] not in deleted]
        changes += [[None, title_of(r), "Deleted", f"Row {r} '{title_of(r)}' deleted in step 2 – left out of the file"] for r in sorted(deleted)]
        ws.drop = set(ws.drop) | deleted
        if arrange is None and not merged:
            ws.order = [r for r in range(2, last + 1) if r not in deleted]
    if merged:
        title_of = lambda r: clean_text(ws.cell(r, layout["fields"]["title"] + 1).value) if "title" in layout["fields"] else ""
        changes = [c for c in changes if c[0] not in merged]
        # the ISRCs of the rows that go (their society blocks too) stay in the file: in the kept row's ISRC cell
        kept_fields = {(int(r), f) for r, f in (dsp or {}).get("kept", [])}
        col = layout["fields"].get("isrc")
        for keep in sorted(set(merged.values())):
            want = list(dict.fromkeys(isrc_list(((dsp or {}).get("isrcs") or {}).get(keep) or ((dsp or {}).get("isrcs") or {}).get(str(keep)) or [])))
            if col is None or not want or (keep, "ISRC") in kept_fields or clean_text(ws.cell(keep, col + 1).value):
                continue
            _put(ws, keep, col, pipe_isrcs(want), FILLED_FILL)
            changes.append([keep, title_of(keep), "ISRCs merged", f"{pipe_isrcs(want)} – every ISRC of the exact match's rows, in one row"])
        for r, keep in sorted(merged.items()):
            changes.append([keep, title_of(keep), "Original – one row", f"Row {r} '{title_of(r)}' merged into this row (put in Original); "
                            "its title is in the Alternative Work Name"])
        ws.drop = set(ws.drop) | set(merged)
        if arrange is None:
            ws.order = [r for r in range(2, last + 1) if r not in merged and r not in deleted]
    if arrange is not None:
        changes = _arrange(ws, layout, last, uploaded, {**arrange, "dropped": set(merged) | deleted, "checked": {**(arrange.get("checked") or {}), **answered},
                                                        "track": track, "who": who}, changes, by=order)
    if dsp:
        _remark_column(ws, why, uploaded)
    # v2.5.3: every name "Raju Singh" – the LNV's own too
    cased = case_names(ws, last)
    if cased:
        changes.append([None, "", "Names", f"{cased} {NAMES_NOTE}"])
    # v2.2.1: the LNV Final Format – its columns in its order; the app's own columns on a sheet of their own
    changes, details = _final_format(ws, last, changes)
    # v3.3.0: the songs marked Not our client in step 2 – out of the client's LNV, a row each on a sheet of their own
    not_ours = not_ours_sheet((dsp or {}).get("not_ours") or [], (dsp or {}).get("source") or "Muso")
    if not_ours:
        changes.append([None, "", "Not our client", f"{len(not_ours['rows'])} song{'' if len(not_ours['rows']) == 1 else 's'} marked Not our client in step 2 – "
                        f"out of this LNV, listed on the '{NOT_OURS_NAME}' sheet"])
    changes.insert(0, [None, "", "Colours", " · ".join(f"{name}: {means}" for _, _, name, means in COLOURS)])
    return ws.save(changes, ["LNV row", "Title", "Change", "Detail"], (10, 45, 22, 90), log_name=log_name,
                   extra=[x for x in (details, not_ours) if x] or None)


# v3.3.0: the download's "Not our client" sheet – one row per match / song marked Not our client in step 2
NOT_OURS_NAME = "Not our client"
NOT_OURS_FIELDS = ("Title", "Film / album", "ISRC", "Composer", "Lyricist", "Singer", "Publisher", "Label", "Year")
NOT_OURS_PEOPLE = {"Composer", "Lyricist", "Singer"}


def not_ours_sheet(items, source="Muso"):
    """The "Not our client" sheet ({"name", "header", "rows", "widths"}) – None when nothing is marked so. items:
    [{"row": LNV row | None, "song", "what", "fields": {field: value | [values]}}], from review.export_plan and the whole
    songs answered Not our client. Names as "Raju Singh" (every download)."""
    if not items:
        return None

    def cell(field, v):
        vals = [clean_text(x) for x in (v if isinstance(v, (list, tuple)) else [v]) if clean_text(x)]
        vals = [name_case(x, company=field in ("Publisher", "Label")) if field in NOT_OURS_PEOPLE or field in ("Publisher", "Label") else x for x in vals]
        return (" | " if field == "ISRC" else ", ").join(dict.fromkeys(vals))
    rows, seen = [], set()
    for it in items:
        f = it.get("fields") or {}
        key = (it.get("row"), cell("Title", f.get("Title")), cell("ISRC", f.get("ISRC")))
        if key in seen:
            continue
        seen.add(key)
        what = it.get("what") or ""
        rows.append([it.get("row"), it.get("song") or "", "LNV row" if it.get("row") else f"{source} – {what}" if what else source,
                     *(cell(fl, f.get(fl)) for fl in NOT_OURS_FIELDS)])
    rows.sort(key=lambda r: (str(r[1]).lower(), r[0] or 1 << 30))
    return {"name": NOT_OURS_NAME, "header": ["Row in the uploaded LNV", "Song", "Marked as", *NOT_OURS_FIELDS],
            "rows": rows, "widths": (12, 34, 30, 34, 28, 26, 24, 24, 24, 24, 24, 8)}


ARRANGE_COLUMNS = ("Main version row", "Main version title", "Row in the uploaded LNV", "Checked as")
# v2.2.1: the LNV Final Format (Docs/LNV Final Format.xlsx): the columns of every downloaded LNV, in this order – the
# LNV's own, with "Orginal Title" (the song's Original) and "Track version" (Original, Lofi, Remix …) after Movie Name
LNV_FORMAT = json.loads(Path(__file__).with_name("lnv_format.json").read_text("utf-8"))
TRACK_COLUMNS = ("Orginal Title", "Track version")
# the app's own columns: on the MRM details sheet, one line per row of the LNV, never in the LNV's columns
DETAILS_NAME = "MRM details"
DETAIL_COLUMNS = ("Row in the uploaded LNV", "Checked as", "Main version row", "Main version title", *ORIGINAL_COLUMNS.values(), REMARK_COLUMN)
_ALIASES = {"original title": "orginal title"}
# names an LNV gives a column of the format: {the format's name: the LNV's names}
_FORMAT_ALIASES = {"sn": ("sr no", "sr. no", "s no", "s.no", "sl no", "serial no")}


def _hkey(header):
    """A column's name as a key: spaces (no-break ones too) and case aside."""
    k = " ".join(str(header or "").replace("\xa0", " ").split()).casefold()
    return _ALIASES.get(k, k)


def _column_named(ws, header, fill=ADDED_FILL):
    """The column (0-based) with this name – a new one after the last when the sheet has none."""
    want = _hkey(header)
    width = max(len(ws.rows[0]) if ws.rows else 0, max([c for (r, c) in ws.values if r == 1], default=0))
    for c in range(1, width + 1):
        if _hkey(ws.cell(1, c).value) == want:
            return c - 1
    col = _last_column(ws) + 1
    if fill is None:
        ws.cell(1, col + 1).value = header
    else:
        _put(ws, 1, col, header, fill)
    return col


# the columns of a person's slot after the name, by what their names say
_SLOT_PARTS = (("cae", r"\bcae\b"), ("joshua", r"joshua"), ("role", r"^role\b"), ("perf", r"performance"), ("mech", r"mechanical"))


def _format_map(head):
    """Where each column of the LNV Final Format is in an LNV (its header, 0-based): {format column: LNV column}. The
    people's slots go as a whole – the n-th composer's name, CAE, Joshua ID, role and shares to the format's n-th
    composer, whatever an LNV numbers them ('Artist CAE 1' or 'Artist CAE 26') – and the society blocks by society and
    number; the other columns by their name, in order (a name twice: its first, then its second), one moved elsewhere
    too ('Sr No' is the SN)."""
    fmt, src = read_layout(LNV_FORMAT), read_layout(head)
    skeys = [_hkey(h) for h in head]
    names = sorted(s["name"] for slots in src["slots"].values() for s in slots)
    out = {}
    for kind, slots in fmt["slots"].items():
        for t, s in zip(slots, src["slots"].get(kind, [])):
            out[t["name"]] = s["name"]
            # the columns after a name, up to the next name: each by what it is (an LNV may lack one – Mithoon's slot
            # 43 has no Joshua ID and calls its role 'Role 44'), never by its place
            end = min([n for n in names if n > s["name"]] + [s["name"] + 7, len(head)])
            for k, rx in _SLOT_PARTS:
                c = next((c for c in range(s["name"] + 1, end) if re.search(rx, skeys[c] or "") and c not in out.values()), None)
                if c is not None:
                    out[t[k]] = c
    blocks = {(b["society"], b["slot"]): b for b in src["blocks"]}
    for t in fmt["blocks"]:
        s = blocks.get((t["society"], t["slot"]))
        if s:
            out.update({t[k]: s[k] for k in ("isrc", "iswc", "code") if 0 <= s[k] < len(head)})
            out.update({t["fields"][f]: s["fields"][f] for f in t["fields"] if f in s["fields"]})
    taken = set(out.values())
    tkeys = [_hkey(h) for h in LNV_FORMAT]
    stem = lambda k: re.sub(r"\d+", "#", k or "")
    rest_t = [i for i in range(len(LNV_FORMAT)) if i not in out]
    rest_s = [c for c in range(len(head)) if c not in taken and skeys[c]]
    sm = SequenceMatcher(a=[skeys[c] for c in rest_s], b=[tkeys[i] for i in rest_t], autojunk=False)
    for tag, a1, a2, b1, b2 in sm.get_opcodes():
        if tag == "equal":
            for a, b in zip(range(a1, a2), range(b1, b2)):
                out[rest_t[b]] = rest_s[a]
                taken.add(rest_s[a])
        elif tag == "replace":   # 'Role 44' where the format has 'Role 43': the same kind of column, in its place
            for b in range(b1, b2):
                a = next((a for a in range(a1, a2) if rest_s[a] not in taken and skeys[rest_s[a]] == tkeys[rest_t[b]]), None)
                a = a if a is not None else next((a for a in range(a1, a2) if rest_s[a] not in taken and stem(skeys[rest_s[a]]) == stem(tkeys[rest_t[b]])), None)
                if a is not None:
                    out[rest_t[b]] = rest_s[a]
                    taken.add(rest_s[a])
    for i in range(len(LNV_FORMAT)):   # a column moved elsewhere in the LNV: by its name
        if i not in out:
            want = _FORMAT_ALIASES.get(tkeys[i], ()) + (tkeys[i],)
            c = next((c for c in range(len(head)) if c not in taken and skeys[c] in want), None)
            if c is not None:
                out[i] = c
                taken.add(c)
    return out


def _final_format(ws, last, changes):
    """The LNV in the LNV Final Format: its columns in the format's order with the format's own names (_format_map); a
    column of the format the LNV lacks is there, blank. The app's columns (row in the uploaded LNV, checked as, main
    version, original work, remark) go to the MRM details sheet, line by line beside the LNV's rows. A column of neither
    that holds values stays, after the last one (said in the change list); an empty one goes. Returns (changes, the MRM
    details or None)."""
    width = max(len(ws.rows[0]) if ws.rows else 0, max([c for (r, c) in ws.values if r == 1], default=0))
    head = [ws.cell(1, c).value for c in range(1, width + 1)]
    keys = [None] + [_hkey(h) for h in head]
    where = _format_map(head)
    used, cols = set(), []
    for i, h in enumerate(LNV_FORMAT):
        src = where[i] + 1 if i in where else None
        if src is None:   # a column of the format the LNV lacks: blank, with the format's name and its neighbour's look
            width += 1
            src = width
            keys.append(_hkey(h))
            if cols:
                ws.like[(1, src)] = cols[-1]
        elif src > len(ws.rows[0] if ws.rows else ()) and cols:   # one the app added (Orginal Title …): the same
            ws.like[(1, src)] = cols[-1]
        if ws.cell(1, src).value != h:
            ws.cell(1, src).value = h
        used.add(src)
        cols.append(src)
    rows = ws.order if ws.order is not None else [r for r in range(2, max(last, ws.max_row) + 1) if r not in ws.drop]
    detail = {k for k in map(_hkey, DETAIL_COLUMNS)}
    # the columns that hold a value on a row of the file (read once: an LNV can be 16,000 columns wide) – the rows
    # after the last song too (they stay where they are)
    wanted = {r for r in range(2, max(last, ws.max_row) + 1) if r not in ws.drop}
    held = {c for (r, c), v in ws.values.items() if r in wanted and clean_text(v)}
    for r in wanted:
        if r - 1 < len(ws.rows):
            held.update(c for c, v in enumerate(ws.rows[r - 1], start=1) if v not in (None, "") and c not in held and clean_text(v))
    mine = [c for c in range(1, width + 1) if c not in used and keys[c] in detail]
    extra = [c for c in range(1, width + 1) if c not in used and c not in mine and c in held]
    for c in extra:
        changes.append([None, clean_text(ws.cell(1, c).value) or f"Column {get_column_letter(c)}", "Column kept",
                        "Not a column of the LNV Final Format – it holds values, so it stays after the format's last column"])
    ws.columns, ws.width = cols + extra, width
    if not mine:
        return changes, None
    # the MRM details: the row in this file, its SN and title, then the app's columns – each of them once
    by_name = {}
    for c in mine:
        by_name.setdefault(keys[c], c)
    shown = [(h, by_name[_hkey(h)]) for h in DETAIL_COLUMNS if _hkey(h) in by_name]
    out, n = [], 1
    for r in rows:
        n += 1
        sn, title = ws.cell(r, cols[0]).value, ws.cell(r, cols[1]).value
        if clean_text(sn) or clean_text(title):
            out.append([n, sn, title, *(ws.cell(r, c).value for _, c in shown)])
    header = ["Row in this file", LNV_FORMAT[0], LNV_FORMAT[1], *(h for h, _ in shown)]
    widths = (10, 8, 45, *(30 if "title" in h.lower() or h == REMARK_COLUMN else 16 for h, _ in shown))
    return changes, {"name": DETAILS_NAME, "header": header, "rows": out, "widths": widths}
_ISRC = re.compile(r"[A-Z]{2}[A-Z0-9]{3}\d{7}")
# letters and digits of any script kept (a Hindi album sorts by its words, after the Latin ones), the rest dropped
_sort_text = lambda t: re.sub(r"\s+", " ", re.sub(r"[\W_]+", " ", (t or "").lower())).strip()


def same_isrcs(order, uploaded, who, is_as, done_of, family_of, new_of, get, fam):
    """v3.8.0: the songs of the file with an Other version that has the Original's ISRC, and is not kept so by the reviewer
    ("same_isrc"): [{"family", "title", "isrcs", "row", "versions": [{"keys": what "sameisrc:<key>" answers it, "title",
    "kind", "film", "row": its row in the file, "lnv": in the uploaded LNV, "shared": [ISRCs]}]}]. Only rows the reviewer
    put in Original or Other version – as the song's own preview (recheckModel.ts)."""
    from . import review
    answered = fam.get("same_isrc") or {}
    songs = {}
    for x in order:
        r, w, k = x["row"], who.get(x["row"]) or {}, family_of(x)
        if not k or not done_of(x):
            continue
        if r <= uploaded:
            at, keys = x["rank"], [str(r)]
        elif w.get("typed"):
            at, keys = 1 if w["place"] == "version" else 2, ["t" + str(w["typed"])[5:]]
        else:
            s = is_as(r)
            at, keys = s["rank"] if s else 2, [f"m{i}" for i in w.get("ids") or ()]
        if at in (0, 1):
            songs.setdefault(k, ([], []))[at].append((x, keys, x["isrcs"] | set(w.get("isrcs") or ())))
    out = []
    for k, (originals, versions) in songs.items():
        own = {i for _, _, isrcs in originals for i in isrcs}
        hits = []
        for x, keys, isrcs in versions:
            shared = sorted((isrcs & own) - {i for key in keys for i in answered.get(key) or ()})
            if shared:
                done = done_of(x)
                kind = (fam.get("track") or {}).get(x["row"]) if done == "Typed by you" else review.track_version(done, x["title"])
                hits.append({"keys": keys, "title": x["title"], "kind": kind or "", "film": get(x["row"], "movie"), "row": new_of[x["row"]],
                             "lnv": x["row"] if x["row"] <= uploaded else None, "shared": shared})
        if hits:
            o = originals[0][0]
            out.append({"family": k, "title": o["title"], "row": new_of[o["row"]], "isrcs": sorted(own & {i for h in hits for i in h["shared"]}), "versions": hits})
    return out


def _arrange(ws, layout, last, uploaded, fam, changes, by="song"):
    """The LNV in alphabetical order with each song's rows together: the songs A–Z by their main version's title,
    the main version's row first, then the song's other rows A–Z. by="album": the albums A–Z (Movie name; rows with
    none at the end), in each album its songs in that order. A song is one song name as step 2 groups it
    (review._family, a name only versions carry joined to the shorter one); its main version is the oldest DSP
    recording with no tag (review.families) – its row found by ISRC, else the row it is linked to – or, when the LNV
    has no row of it, the LNV's own oldest plain row of that name. Three columns after the last: the main version's row
    (in this sorted file), its title, and the row each one had in the uploaded LNV (blank for a new row). The change
    list's row numbers follow the new order."""
    from .review import _family, plainness
    fields = layout["fields"]
    get = lambda r, f: clean_text(ws.cell(r, fields[f] + 1).value) if f in fields else ""
    joins, mains = fam.get("joins") or {}, fam.get("mains") or {}
    moved_rows, moved_isrcs = fam.get("rows") or {}, fam.get("isrcs") or {}
    # step 2's sections: the exact match's row first, then the possible matches, then the other versions (by ISRC for a
    # new row); the rows merged into the exact one are left out
    rank, isrc_rank, keeps, dropped = fam.get("rank") or {}, fam.get("isrc_rank") or {}, fam.get("keep") or {}, fam.get("dropped") or set()
    # the rows the reviewer checked in step 2, with the section: an LNV row by its number, a new row by its ISRC
    checked, isrc_checked = fam.get("checked") or {}, fam.get("isrc_checked") or {}

    def key_of(title):
        k = _family(title) if title else None
        while k in joins:
            k = joins[k]
        return k
    # v3.8.0: a new row by the recording it is (its section, its song name) – its ISRC may be another row's too
    who, solo_as = fam.get("who") or {}, fam.get("solo_as") or {}
    is_as = lambda r: next((solo_as[i] for i in (who.get(r) or {}).get("ids") or () if i in solo_as), None)
    rows = []
    for r in range(2, last + 1):
        if r in dropped:
            continue
        title = get(r, "title")
        isrcs = set(_ISRC.findall(get(r, "isrc").upper()))
        # a song the reviewer added to another sits under that song's name, whatever its title
        key = moved_rows.get(r) or (next((moved_isrcs[i] for i in sorted(isrcs) if i in moved_isrcs), None) if r > uploaded else None)
        while key in joins:
            key = joins[key]
        rows.append({"row": r, "title": title, "key": key or key_of(title), "fixed": bool(key), "isrcs": isrcs,
                     "year": (get(r, "release_year") or "")[:4],
                     "rank": is_as(r)["rank"] if is_as(r) else rank.get(r, next((isrc_rank[i] for i in sorted(isrcs) if i in isrc_rank), 3) if r > uploaded else 3)})
    # a name only the LNV's versions carry joins the shorter name it starts with ('Maula Mere Maula Anwar Flip'), as
    # step 2 does for the DSP's
    names = sorted({x["key"] for x in rows if x["key"]}, key=len)
    for k in reversed(names):
        xs = [x for x in rows if x["key"] == k]
        base = next((b for b in reversed(names) if 8 <= len(b) < len(k) and k.startswith(b)), None)
        if base and k not in mains and xs and all(VERSION_RE.search(x["title"]) for x in xs):
            for x in xs:
                x["key"] = x["key"] if x["fixed"] else base
    by_isrc = {}
    for x in rows:
        for i in x["isrcs"]:
            by_isrc.setdefault(i, []).append(x)
    groups = {}
    for x in rows:
        if x["title"]:
            groups.setdefault(x["key"] or "row:" + str(x["row"]), []).append(x)

    main_of = {}
    for k, xs in groups.items():
        m = mains.get(k)
        here = {x["row"] for x in xs}
        found = None
        if m:
            hits = [y for i in m["isrcs"] for y in by_isrc.get(i, [])]
            hits.sort(key=lambda y: (y["row"] not in here, y["row"] not in m["rows"], y["row"]))
            found = hits[0] if hits else next((y for y in rows if y["row"] in m["rows"]), None)
        # the exact match's one row stands for the main version
        kept = next((y for y in xs if keeps.get(y["row"]) == k), None)
        if kept:
            found = kept
        if not found:   # no row of the DSP's main version: the LNV's oldest plain row of the name
            found = min(xs, key=lambda y: (plainness(y["title"]), y["year"] or "9999", y["row"]))
        main_of[k] = found

    def name(k):
        m = main_of[k]
        return _sort_text(m["title"] if m["key"] == k or k.startswith("row:") else min(x["title"] for x in groups[k]))
    order = []
    for k in sorted(groups, key=lambda k: (name(k), k)):
        m = main_of[k]
        order += sorted(groups[k], key=lambda y: (y is not m, y["rank"], _sort_text(y["title"]), y["row"]))
    if by == "album":   # the same order inside each album; the albums A–Z, rows with no album last
        at = {x["row"]: i for i, x in enumerate(order)}
        album = lambda x: _sort_text(get(x["row"], "movie"))
        order.sort(key=lambda x: (not album(x), album(x), at[x["row"]]))
    done_of = lambda x: checked.get(x["row"]) or (is_as(x["row"]) or {}).get("as") or (None if x["row"] <= uploaded else next((isrc_checked[i] for i in sorted(x["isrcs"]) if i in isrc_checked), None))
    only = bool(fam.get("only_checked"))
    families, isrc_family = fam.get("only_families"), fam.get("isrc_family") or {}
    # v2.3.0: the song name a checked row belongs to – its LNV row's, else (a new row) its ISRC's
    family_of = lambda x: moved_rows.get(x["row"]) or (is_as(x["row"]) or {}).get("family") or (next((isrc_family[i] for i in sorted(x["isrcs"]) if i in isrc_family), None) if x["row"] > uploaded else None)
    if only:   # the songs checked in step 2 only (or only the completed ones): every other row is left out of the file
        order = [x for x in order if done_of(x) and (families is None or family_of(x) in families)]
        inside = {x["row"] for x in order}
        ws.drop = set(ws.drop) | {x["row"] for x in rows if x["row"] not in inside}
    else:
        order += [x for x in rows if not x["title"]]   # rows with no title stay together at the end
    new_of = {x["row"]: n for n, x in enumerate(order, start=2)}
    ws.order = [x["row"] for x in order]
    # the serial numbers follow the new order: 1, 2, 3 … (each row's old number is in "Row in the uploaded LNV")
    sn_col = layout["fields"].get("sn")
    if sn_col is not None:
        for n, x in enumerate((x for x in order if x["title"]), start=1):
            ws.cell(x["row"], sn_col + 1).value = n

    if fam.get("found") is not None:
        fam["found"] += same_isrcs(order, uploaded, who, is_as, done_of, family_of, new_of, get, fam)

    # the app's columns (the MRM details sheet), each once – an LNV downloaded before and uploaded again has them
    col = {h: _column_named(ws, h) for h in ARRANGE_COLUMNS}
    for k, xs in groups.items():
        m = main_of[k]
        for x in xs:
            ws.cell(x["row"], col["Main version row"] + 1).value = new_of.get(m["row"])   # (blank: its main version is not in this file)
            ws.cell(x["row"], col["Main version title"] + 1).value = m["title"]
    for x in rows:
        if x["row"] <= uploaded and x["title"]:
            ws.cell(x["row"], col["Row in the uploaded LNV"] + 1).value = x["row"]
        done = done_of(x)
        if done:
            ws.cell(x["row"], col["Checked as"] + 1).value = done
    # v2.2.1, the LNV Final Format: "Orginal Title" – the song's Original (its main version's row: its own title on that
    # row) – and "Track version": Original, or the kind of version (Lofi, Remix …) it was checked as / added as
    track, fmt = fam.get("track") or {}, {h: _column_named(ws, h, None) for h in TRACK_COLUMNS}
    # v2.5.14: a row linked to other songs is also an other version of each – its Orginal Title names its own song's
    # Original (unless it is that Original itself) and each linked song's Original, a "|" between them
    also = fam.get("also") or {}
    also_rows, also_isrcs = also.get("rows") or {}, also.get("isrcs") or {}
    originals = {}   # song name key -> the title of its Original's row in this file
    for r, k in keeps.items():
        originals.setdefault(k, get(int(r), "title"))

    def original_of(k, stored):
        seen = set()
        while k in joins and k not in seen and k not in originals:
            seen.add(k)
            k = joins[k]
        return originals.get(k) or (main_of[k]["title"] if k in main_of else "") or stored
    for k, xs in groups.items():
        m = main_of[k]
        for x in xs:
            links = also_rows.get(x["row"]) if x["row"] <= uploaded else next((also_isrcs[i] for i in sorted(x["isrcs"]) if i in also_isrcs), None)
            names = [] if links and m is x else [m["title"]]
            for key, stored in links or ():
                t = original_of(key, stored)
                if t and not any(same_name(t, y) for y in names):
                    names.append(t)
            ws.cell(x["row"], fmt["Orginal Title"] + 1).value = " | ".join(names)
            done = done_of(x)
            # (v2.5.13: a new row the reviewer asked for is the song, or – a version's row naming its original – that kind)
            kind = track.get(x["row"]) if done == "Typed by you" or done == "New row" and track.get(x["row"]) \
                else review.track_version(done, x["title"]) if done else track.get(x["row"])
            if links and kind in (None, "Original"):   # a version of the songs it is linked to
                kind = "Medley / Mashup" if is_medley(x["title"]) else review.version_kind([x["title"]])
            if kind:
                ws.cell(x["row"], fmt["Track version"] + 1).value = kind

    renum = lambda text: re.sub(r"\b(rows?) (\d+)", lambda m: f"{m.group(1)} {new_of.get(int(m.group(2)), m.group(2))}", text)
    out = [[new_of.get(c[0], c[0]) if isinstance(c[0], int) else c[0], c[1], c[2], renum(c[3]) if isinstance(c[3], str) else c[3]] for c in changes
           if not isinstance(c[0], int) or c[0] in new_of]   # (a row left out of the file: its changes too)
    if only and families is not None:
        out.insert(0, [None, "", "Completed songs only", f"The {len(order)} rows of the songs saved to the LNV (completed) after their preview "
                       "– every other row of the LNV is left out. Download 'Checked songs' or 'Every row' for more."])
    elif only:
        out.insert(0, [None, "", "Checked songs only", f"The {len(order)} rows of the songs checked in step 2 (Original, Other version, "
                       "a new row, a typed song) – every other row of the LNV is left out. Download 'Every row' for the whole LNV."])
    out.insert(0, [None, "", "Serial numbers", "SN is 1, 2, 3 … in this file's order; the number each row had is in 'Row in the uploaded LNV' (the MRM details sheet)."] if sn_col is not None else None)
    out = [c for c in out if c]
    out.insert(0, [None, "", "Sorted A–Z by album" if by == "album" else "Sorted A–Z",
                   ("Rows by album A–Z (rows with no album last); in each album " if by == "album" else "Rows in alphabetical order, ")
                   + "each song's rows together, its main version first (Original is one row), then its other versions. "
                   "The columns are the LNV Final Format's: 'Orginal Title' names the song's Original, 'Track version' says Original or the "
                   "kind of version (Lofi, Remix …). On the MRM details sheet, line by line: 'Main version row' and 'Main version title' name "
                   "each song's main version; 'Checked as' the section a row was checked in (Original, Other version); 'Row in the uploaded LNV' "
                   "is the row each one had before. Row numbers in this list are the new ones."])
    return out


def step_workbook(step, result, actions=None):
    wb = _new_book()
    if step == "step1":
        add_step1(wb, result["iprs"])
    elif step == "step2":
        add_step2(wb, result["iprs"])
    elif step == "step3":
        add_step3(wb, result["mapping"])
    elif step == "step5":
        add_step5(wb, result["tunecodes"], actions)
    elif step == "all":
        if result["iprs"]:
            add_step1(wb, result["iprs"])
            add_step2(wb, result["iprs"])
        if result["mapping"]:
            add_step3(wb, result["mapping"])
        if result["tunecodes"]:
            add_step5(wb, result["tunecodes"], actions)
    return _bytes(wb)


# ---- client-level exports ------------------------------------------------------
def tasks_workbook(client, tasks):
    """Every follow-up for one client, ready to work from or send to a society."""
    wb = _new_book()
    rows = [[t["work"]["mrm_id"], t["work"]["title"], t["society"], t["type_label"], ", ".join(t["codes"]), t["state_label"],
             t["owner"], t["due_date"] or "", "\n".join(t["detail"]), t["note"], t["opened_report"] or "", t["closed_report"] or "",
             t["events"][-1]["text"] if t.get("events") else ""] for t in tasks]
    order = {"Open": 0, "In progress": 1, "Submitted": 2, "Verified in report": 3, "Done": 4, "Dismissed": 5}
    rows.sort(key=lambda r: (order.get(r[5], 9), r[2], r[3], r[1]))
    _sheet(wb, "Tasks", ["MRM ID", "Work", "Where", "Task", "Tune codes", "Status", "Owner", "Due", "Why", "Note",
                         "Found in report", "Closed in report", "Last update"], rows,
           widths={"Why": 70, "Note": 40, "Last update": 50})
    by_society = {}
    for t in tasks:
        if t["state"] not in ("verified", "done", "dismissed"):
            by_society.setdefault((t["society"], t["type_label"]), []).append(t)
    for (society, label), items in sorted(by_society.items()):
        _sheet(wb, f"{society} {label}"[:31], ["MRM ID", "Work", "Tune codes", "Why"],
               [[t["work"]["mrm_id"], t["work"]["title"], ", ".join(t["codes"]), "\n".join(t["detail"])] for t in items],
               widths={"Why": 80})
    return _bytes(wb)


def catalogue_workbook(client, works):
    """Works × society status matrix."""
    wb = _new_book()
    societies = sorted({s for w in works for s in w["registrations"]})
    header = ["MRM ID", "Work", "Source", "ISWC", "IPRS tune codes", "PRS tune codes"] + societies + ["Open tasks", "Client credited"]
    rows = []
    for w in works:
        rows.append([w["mrm_id"], w["title"], "Added from IPRS" if w["origin"] == "iprs" else "Master",
                     ", ".join(w["identifiers"].get("ISWC", [])), ", ".join(w["identifiers"].get("IPRS", [])),
                     ", ".join(w["identifiers"].get("PRS", []))]
                    + [w["registrations"].get(s, {}).get("label", "—") for s in societies]
                    + [w["open_tasks"], "Yes" if w["credited"] else "No"])
    _sheet(wb, "Catalogue", header, rows)
    return _bytes(wb)


# ---- Data clean -------------------------------------------------------------
def list_workbook(sheets):
    """A list of the review screen as Excel – the rows as the screen counts them, one sheet per list. Text stays text:
    a title that starts with "=" is not a formula."""
    wb = _new_book()
    used = set()
    for s in sheets:
        name = re.sub(r"[\[\]:*?/\\]", "-", str(s["name"]))[:31] or "List"
        while name.lower() in used:
            name = name[:28] + f" {len(used)}"
        used.add(name.lower())
        ws = _sheet(wb, name, s["header"], s["rows"])
        for line in ws.iter_rows(min_row=2):
            for cell in line:
                if isinstance(cell.value, str) and cell.data_type == "f":
                    cell.data_type = "s"
                cell.alignment = Alignment(vertical="top", wrap_text=True)
    return _bytes(wb)


CLEAN_CHOICES = {"duplicate": "Duplicate", "different": "Not the same", "owner": "ISRC belongs to one row",
                 "neither": "Neither row", "same": "Same", "fix": "Fix in LNV", "ok": "OK as is", "add": "Add to LNV",
                 "not_ours": "Not our work", "deleted": "Deleted", "accept": "Accept", "reject": "Reject", "none": "Not in LNV"}
CREDIT_LABELS = {"writer": "Client is a writer", "shared": "Other composers credited too", "medley": "Medley / mashup",
                 "performer": "Client not credited as writer"}


def _decision(item):
    d = item.get("decision")
    if not d:
        return "Open"
    label = ("App: " if d.get("auto") else "") + CLEAN_CHOICES.get(d["choice"], d["choice"])
    data = d.get("data") or {}
    if data.get("keep"):
        label += f" – keep {data['keep']}"
    if data.get("row"):
        label += f" – row {data['row']}"
    if data.get("rows"):
        label += " – rows " + ", ".join(str(r) for r in data["rows"])
    return label


def clean_workbook(client, dsp_name, result):
    """Step 1 discrepancy and duplicate report: today's LNV against one DSP sheet, with every reviewer decision."""
    wb = _new_book()
    s, src = result["summary"], result["source"]
    _sheet(wb, "Summary", ["", ""], [
        ["Client", client.name], ["DSP sheet", f"{dsp_name} ({src['name']} · sheet {src['sheet']})"],
        ["DSP rows", src["rows"]], ["Recordings (by ISRC)", src["recordings"]], ["Songs (versions together)", src["songs"]],
        ["LNV songs", result["lnv"]["songs"]], ["DSP songs found in the LNV", s["matched"]],
        ["LNV rows confirmed by the DSP", s["lnv_rows_matched"]], ["LNV rows not on this DSP sheet", s["lnv_not_on_dsp"]],
        ["Possible LNV duplicates (cases)", s["duplicates"]], ["Artist name spellings to check", s["names"]],
        ["DSP songs not in the LNV", s["unmatched"]], ["… where the client is a writer", s["missing_writer"]],
        ["LNV blanks the DSP can fill", s["fills"]], ["Links to check", s["check"]],
        ["Treated as the client", ", ".join(result["client_names"])],
    ], widths={"": 40})
    links = lambda ls: "; ".join(f"row {l['row']}: {l['lnv']['title']}" for l in ls)
    _sheet(wb, "Matched", ["DSP song", "Album", "ISRCs", "LNV rows", "Score /10", "Evidence", "How", "Decision", "Note"],
           [[m["song"]["title"], m["song"]["album"], ", ".join(m["song"]["isrcs"]), links(m["links"]),
             max(l["score"] for l in m["links"]), " · ".join(m["links"][0]["evidence"]),
             "Confirmed by reviewer" if m["confirmed"] else m.get("auto") or "Automatic", _decision(m),
             " · ".join(m.get("notes") or [])] for m in result["matched"]],
           widths={"Evidence": 60, "LNV rows": 50, "Note": 60})
    dup_rows = []
    for c in result["duplicates"]:
        for n, r in enumerate(c["rows"]):
            dup_rows.append([c["key"], "Wrong ISRC" if c["kind"] == "wrong_isrc" else "Duplicate", r["row"], r["title"], r["movie"],
                             ", ".join(r["isrcs"]), ", ".join(r["writers"]),
                             ", ".join(f"{k} {v}" for k, v in r["codes"].items()),
                             "Suggested keeper" if r["row"] == c["keeper"] else "",
                             " · ".join(c["reasons"]) if n == 0 else "", _decision(c) if n == 0 else ""])
    _sheet(wb, "LNV duplicates", ["Case", "Kind", "LNV row", "Title", "Movie", "ISRC", "Writers", "Society codes", "Keeper",
                                  "Why", "Decision"], dup_rows, widths={"Why": 60, "Case": 18})
    names = [n for n in result["names"] if n["kind"] == "spelling"]
    _sheet(wb, "Artist names", ["Spelling", "Other spellings", "Times (LNV / DSP)", "Looks like", "Times (LNV / DSP) ",
                                "Similarity %", "Songs", "Changes a match?", "Decision"],
           [[n["a"]["spelling"], ", ".join(n["a"]["spellings"][1:]), f"{n['a']['lnv']} / {n['a']['dsp']}", n["b"]["spelling"],
             f"{n['b']['lnv']} / {n['b']['dsp']}", n["similarity"], "; ".join(n["a"]["songs"] + n["b"]["songs"]),
             "No – for information" if n.get("info") else "Yes", _decision(n)]
            for n in names])
    _sheet(wb, "Junk names", ["Name", "Times", "Songs", "Decision"],
           [[n["name"], n["count"], "; ".join(n["songs"]), _decision(n)] for n in result["names"] if n["kind"] == "junk"])
    _sheet(wb, "Missing in LNV", ["DSP song", "Album", "Year", "Popularity", "Credit", "Lyricists", "Composers",
                                  "Other composers", "Versions", "ISRCs", "Link", "Decision"],
           [[m["title"], m["album"], m["year"], m["popularity"], CREDIT_LABELS[m["credit"]], ", ".join(m["lyricists"]),
             ", ".join(m["composers"]), ", ".join(m["other_composers"]),
             ", ".join(f"{k} ×{v}" for k, v in m["versions"].items()), ", ".join(m["isrcs"]), m["link"], _decision(m)]
            for m in result["missing"]], widths={"Link": 40})
    _sheet(wb, "Fill blanks", ["LNV row", "LNV title", "Field", "Value from DSP", "From DSP song", "Match score", "Decision"],
           [[f["row"], f["title"], f["field"], f["value"], f["song"], f["score"], _decision(f)] for f in result["fills"]])
    check_rows = []
    for c in result["check"]:
        for n, x in enumerate(c["candidates"]):
            check_rows.append([c["song"]["title"] if n == 0 else "", c["song"]["album"] if n == 0 else "",
                               ", ".join(c["song"]["isrcs"]) if n == 0 else "", x["row"], x["lnv"]["title"], x["score"],
                               " · ".join(x["evidence"]), " · ".join(x["flags"]), _decision(c) if n == 0 else ""])
    _sheet(wb, "To check", ["DSP song", "Album", "ISRCs", "LNV row", "LNV title", "Score /10", "Evidence", "Problem",
                            "Decision"], check_rows, widths={"Evidence": 50, "Problem": 60})
    return _bytes(wb)


# ---------------------------------------------------------------- v2.3.0: the stage 1 LNV to look at before downloading it

# the columns the preview shows (the LNV Final Format's names) – the people's slots joined into one column each
PREVIEW_COLUMNS = ("SN", "Work*", "ISRC", "Alternate Work", "Movie Name *", "Alternate Movie Name", "Orginal Title", "Track version", "Label *",
                   "Release Year(YYYY) *", "Date Of Release(DD-MM-YYYY)", "Language *",
                   "Duration(HH:MM:SS)",   # v2.5.11: step 2's Duration row
                   # v2.5.6: step 2's Work type (Vocals · Instrumental) and Type of Work (Film Song …), in the format's order
                   "Work Type *", "Type of Work *")
PREVIEW_PEOPLE = (("Singer", "singers"), ("Composer", "composers"), ("Lyricist", "authors"), ("Publisher", "publishers"))
PREVIEW_AFTER = ("VERSION *", "Website1")


# v2.4.0: what each colour of the downloaded LNV means – said on the preview and at the top of the change list
COLOURS = (("app", "FFF1CC", "Pale yellow", "filled or changed by the app – Muso's value, one you picked or typed, an ISRC from the LNV's IPRS columns, links added, a cell left blank"),
           ("added", "D9F2E3", "Light green", "a row the app added – a new song or version"),
           ("twice", "FBD9C9", "Orange", "the title of a row entered twice in the LNV – check it and remove one"),
           ("dup", "FFC7CE", "Pink, dark red text", "the LNV's own Excel rule \"Duplicate values\" on Work*: two rows with one title (an Original and its Other version)"),
           ("own", "FFFF00", "Bright yellow and other colours", "the LNV's own colours, as it was uploaded"))
MEANING = {rgb: key for key, rgb, _, _ in COLOURS[:3]}


def _cell_fills(content, wanted_cols):
    """The fill colour of each cell of the first sheet in the given columns (0-based): {(row, col): "RRGGBB"} – the
    cell's own look, else its row's, else its column's – and the columns a "Duplicate values" rule covers."""
    import zipfile
    from openpyxl.utils import column_index_from_string
    with zipfile.ZipFile(io.BytesIO(content)) as z:
        wb, rels = z.read("xl/workbook.xml").decode("utf-8"), z.read("xl/_rels/workbook.xml.rels").decode("utf-8")
        rid = re.search(r'\bid="([^"]+)"', re.search(r"<sheet\b[^>]*/>", wb).group(0)).group(1)
        target = re.search(r'Target="([^"]+)"', re.search(rf'<Relationship\b[^>]*Id="{rid}"[^>]*/>', rels).group(0)).group(1)
        sheet = z.read("xl/" + target.lstrip("/").removeprefix("xl/")).decode("utf-8")
        styles = z.read("xl/styles.xml").decode("utf-8")
    fills = []
    for f in re.findall(r"<fill>(.*?)</fill>|<fill/>", re.search(r"<fills[^>]*>(.*?)</fills>", styles, re.S).group(1), re.S):
        solid = re.search(r'patternType="(solid|gray\w*|dark\w*|light\w*)"', f or "")
        rgb = re.search(r'<fgColor rgb="(?:[0-9A-F]{2})?([0-9A-F]{6})"', f or "", re.I)
        fills.append((rgb.group(1).upper() if rgb else "theme") if solid else None)
    xfs = re.findall(r"<xf\b[^>]*?(?:/>|>.*?</xf>)", re.search(r"<cellXfs[^>]*>(.*?)</cellXfs>", styles, re.S).group(1), re.S)
    fill_of = lambda s: fills[int(re.search(r'fillId="(\d+)"', xfs[s]).group(1))] if s is not None and s < len(xfs) and re.search(r'fillId="(\d+)"', xfs[s]) else None
    cols = {}
    for t in re.findall(r"<col\b[^>]*/>", sheet[:sheet.find("<sheetData")]):
        st = re.search(r'\sstyle="(\d+)"', t)
        if st:
            lo, hi = int(re.search(r'\smin="(\d+)"', t).group(1)), int(re.search(r'\smax="(\d+)"', t).group(1))
            for c in wanted_cols:
                if lo <= c + 1 <= hi:
                    cols[c] = int(st.group(1))
    out, at = {}, {c: None for c in wanted_cols}
    for m in re.finditer(r"<row\b([^>]*)>(.*?)</row>", sheet, re.S):
        n = int(re.search(r'\br="(\d+)"', m.group(1)).group(1))
        own = re.search(r'\bs="(\d+)"', m.group(1)) if 'customFormat="1"' in m.group(1) else None
        cells, i = {}, 0
        for c in re.finditer(r"<c\b([^>]*?)(?:/>|>)", m.group(2)):
            ref = re.search(r'\br="([A-Z]+)\d+"', c.group(1))
            i = column_index_from_string(ref.group(1)) - 1 if ref else i + 1
            if i in at:
                st = re.search(r'\bs="(\d+)"', c.group(1))
                cells[i] = int(st.group(1)) if st else 0
        for col in wanted_cols:
            s = cells[col] if col in cells else int(own.group(1)) if own else cols.get(col)
            rgb = fill_of(s)
            if rgb and rgb not in ("FFFFFF",):
                out[(n, col)] = rgb
    dup = set()
    for sq, body in re.findall(r'<conditionalFormatting\b[^>]*?sqref="([^"]+)"[^>]*>(.*?)</conditionalFormatting>', sheet, re.S):
        if 'type="duplicateValues"' in body:
            for tok in sq.split():
                a = re.match(r"([A-Z]+)\d*(?::([A-Z]+)\d*)?", tok)
                if a:
                    lo, hi = column_index_from_string(a.group(1)) - 1, column_index_from_string(a.group(2) or a.group(1)) - 1
                    dup.update(c for c in wanted_cols if lo <= c <= hi)
    return out, dup


def lnv_preview(content):
    """The stage 1 LNV as rows to look at – read back from the very file the download gives, so what is seen is what is
    downloaded: {"columns", "rows": [{column: value, "row": its row in the file, "changes": [what the app changed]}],
    "total"}. The MRM details sheet's columns (Checked as, Row in the uploaded LNV, Remark) are on each row too."""
    from .xlsx import Book
    with Book(io.BytesIO(content)) as b:
        rows = b.rows(b.sheetnames[0])
        details = b.rows(DETAILS_NAME) if DETAILS_NAME in b.sheetnames else []
        log = b.rows("MRM changes") if "MRM changes" in b.sheetnames else []
    head = list(rows[0]) if rows else []
    keys = [_hkey(h) for h in head]
    layout = read_layout(head)
    at = lambda name: keys.index(_hkey(name)) if _hkey(name) in keys else None
    show = lambda v: "" if v is None else clean_text(str(int(v)) if isinstance(v, float) and v.is_integer() else str(v))
    plain = [(name, at(name)) for name in PREVIEW_COLUMNS + PREVIEW_AFTER if at(name) is not None]
    people = [(label, [s["name"] for s in layout["slots"].get(kind, [])]) for label, kind in PREVIEW_PEOPLE]
    extra = list(details[0][3:]) if details else []
    lines = {int(d[0]): d for d in details[1:] if d and isinstance(d[0], (int, float))}
    changed = {}
    for c in log[1:]:
        if c and isinstance(c[0], (int, float)):
            changed.setdefault(int(c[0]), []).append(f"{show(c[2])}: {show(c[3])}")
    # each cell's colour as the file has it (v2.4.0): what it means, said beside the preview
    wanted = sorted({i for _, i in plain} | {i for _, idxs in people for i in idxs})
    try:
        fills, dup_cols = _cell_fills(content, wanted)
    except (KeyError, AttributeError, ValueError, IndexError):
        fills, dup_cols = {}, set()
    work = at("Work*")
    seen_titles = {}
    for r in rows[1:]:
        t = show(r[work] if work is not None and work < len(r) else None).casefold()
        if t:
            seen_titles[t] = seen_titles.get(t, 0) + 1
    mark = lambda rgb: MEANING.get(rgb, "own:" + rgb if rgb != "theme" else "own")
    out = []
    for n, r in enumerate(rows[1:], start=2):
        get = lambda i: r[i] if i is not None and i < len(r) else None
        if not show(get(at("Work*"))) and not show(get(at("SN"))):
            continue
        line = {name: show(get(i)) for name, i in plain}
        marks = {name: mark(fills[(n, i)]) for name, i in plain if (n, i) in fills}
        for label, idxs in people:
            line[label] = ", ".join(x for x in (show(get(i)) for i in idxs) if x)
            looks = [mark(fills[(n, i)]) for i in idxs if (n, i) in fills]
            if looks:
                marks[label] = next((x for x in looks if x in ("app", "added", "twice")), looks[0])
        if work in dup_cols and seen_titles.get(show(get(work)).casefold(), 0) > 1 and marks.get("Work*") in (None, "app"):
            marks["Work*"] = "dup"
        d = lines.get(n)
        for h, v in zip(extra, (d[3:] if d else [])):
            line[h] = show(v)
        line["row"], line["changes"], line["marks"] = n, changed.get(n, []), marks
        out.append(line)
    names = [name for name, _ in plain if name not in PREVIEW_AFTER]
    columns = names + [label for label, _ in people] + [name for name, _ in plain if name in PREVIEW_AFTER] + [h for h in extra if h]
    return {"columns": columns, "rows": out, "total": len(out),
            "colours": [{"key": k, "rgb": rgb, "name": name, "means": means} for k, rgb, name, means in COLOURS]}
