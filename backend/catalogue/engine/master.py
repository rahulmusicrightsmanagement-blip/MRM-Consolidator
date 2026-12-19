"""Read the MRM client master ("LNV report"): one row per song, repeating
contributor slots and repeating society blocks, located by header text."""
import re
from collections import defaultdict

from .normalize import clean_id, clean_text, isrc_list, norm_ipi, norm_isrc, norm_iswc, show_date, to_number
from .xlsx import read_rows

WORK_FIELDS = {
    "SN": "sn", "WORK": "title", "ISRC": "isrc", "ISWC": "iswc", "ALTERNATEWORK": "alt_title",
    "MOVIENAME": "movie",
    # v2.5.9: the other film / album name (step 2's "Alternate Film / album") – the LNV Final Format's column after Movie Name
    "ALTERNATEMOVIENAME": "alt_movie", "ALTERNATEFILMALBUM": "alt_movie", "LABEL": "label", "RELEASEYEARYYYY": "release_year", "LANGUAGE": "language",
    "TYPEOFWORK": "type_of_work", "WORKTYPE": "work_type", "WORKSUBCATEGORY": "sub_category", "DURATIONHHMMSS": "duration",
    "VERSION": "version", "ORIGINALWORK": "original_work", "ORIGINALMOVIEALBUM": "original_movie",
    "DATEOFRELEASEDDMMYYYY": "release_date", "WEBSITE1": "website", "WEBSITE2": "website2", "YOUTUBE": "youtube", "SPOTIFYID": "spotify_id",
}
SLOT_KINDS = {"SINGERNAME": "singers", "COMPOSERNAME": "composers", "AUTHORNAME": "authors", "PUBLISHERNAME": "publishers"}
BLOCK_FIELDS = {
    "SOCIETYNO": "society_no", "PRODUCTIONID": "production_id", "LASTDATEOFDISTRIBUTION": "last_distribution",
    "ACTIVECASEINDICATOR": "active_case", "CLIENTSTATUS": "client_status", "GENERALSTATUS": "general_status",
    "PURPOSEOFAMENDMENT": "amendment_purpose", "AMENDMENTREGISTEREDONDDMMYYYY": "amendment_date",
    "ENJWNO": "enjw_no", "ICEWORKKEY": "ice_work_key", "MCPSLASTDISTRIBUTION": "mcps_last_distribution",
}
TUNECODE_RE = re.compile(r"^(.*?)\s*TUNECODE\s*(\d+)\s*$", re.I)
# v3.0.0: the stage 1 LNV's own columns – the song's Original and the kind of version – read for LNV vs IPRS (not layout
# fields: the exports and the IPRS verify keep treating them as the LNV's other columns)
TRACK_FIELDS = {"ORGINALTITLE": "original_title", "ORIGINALTITLE": "original_title", "TRACKVERSION": "track_version"}


class MasterFormatError(Exception):
    pass


def _key(text):
    return "".join(ch for ch in clean_text(text).upper() if ch.isalnum())


def _slot_kind(header_key):
    for prefix, kind in SLOT_KINDS.items():
        if re.fullmatch(prefix + r"\d+", header_key):
            return kind
    return None


def read_layout(header):
    """Locate work fields, contributor slots and society blocks from the header row."""
    layout = {"fields": {}, "slots": defaultdict(list), "blocks": []}
    keys = [_key(h) for h in header]
    for idx, k in enumerate(keys):
        if k in WORK_FIELDS and WORK_FIELDS[k] not in layout["fields"]:
            layout["fields"][WORK_FIELDS[k]] = idx
        kind = _slot_kind(k)
        if kind:
            layout["slots"][kind].append({"name": idx, "cae": idx + 1, "joshua": idx + 2, "role": idx + 3,
                                          "perf": idx + 4, "mech": idx + 5})
        m = TUNECODE_RE.match(clean_text(header[idx]))
        if m:
            block = {"society": clean_text(m.group(1)).upper(), "slot": int(m.group(2)),
                     "isrc": idx - 2, "iswc": idx - 1, "code": idx, "fields": {}}
            for j in range(idx + 1, min(idx + 14, len(keys))):
                if keys[j].startswith("ISRC"):
                    break
                field = BLOCK_FIELDS.get(keys[j])
                if field and field not in block["fields"]:
                    block["fields"][field] = j
            layout["blocks"].append(block)
    layout["slots"] = dict(layout["slots"])
    return layout


def parse_master(path):
    rows = read_rows(path)
    if not rows:
        raise MasterFormatError("The master sheet is empty")
    header = rows[0]
    layout = read_layout(header)
    missing = [f for f in ("title",) if f not in layout["fields"]]
    if missing or not layout["blocks"]:
        raise MasterFormatError("Master needs a 'Work*' column and at least one '<Society> TUNECODE n' column")

    def get(row, idx):
        return row[idx] if idx is not None and idx < len(row) else None

    track_cols = {}
    for idx, h in enumerate(header):
        f = TRACK_FIELDS.get(_key(h))
        if f and f not in track_cols:
            track_cols[f] = idx
    songs, issues = [], []
    multiline_cells = 0
    for offset, row in enumerate(rows[1:]):
        row_no = offset + 2
        if all(v in (None, "") for v in row):
            continue
        multiline_cells += sum(1 for v in row if isinstance(v, str) and "\n" in v.strip())
        song = {"row": row_no}
        for field, idx in layout["fields"].items():
            song[field] = clean_id(get(row, idx)) if field in ("sn", "release_year") \
                else show_date(get(row, idx)) if field == "release_date" else clean_text(get(row, idx))
        if not song.get("title"):
            continue
        for f, idx in track_cols.items():
            song[f] = clean_text(get(row, idx))
        for kind in SLOT_KINDS.values():
            people = []
            for n, slot in enumerate(layout["slots"].get(kind, []), start=1):
                name = clean_text(get(row, slot["name"]))
                if not name:
                    continue
                people.append({"slot": n, "name": name, "ipi": norm_ipi(get(row, slot["cae"])),
                               # v3.1.0: only from a column that is the Joshua ID (an LNV without one has the role there)
                               "joshua": clean_text(get(row, slot["joshua"])) if "JOSHUA" in _key(header[slot["joshua"]] if slot["joshua"] < len(header) else "") else "",
                               "role": clean_text(get(row, slot["role"])).upper(),
                               "perf": to_number(get(row, slot["perf"])), "mech": to_number(get(row, slot["mech"]))})
            song[kind] = people

        registrations, isrcs, iswcs = [], set(), set()
        occupied = []  # [society, slot] of every block with anything in it – the export never writes into those
        isrcs.update(isrc_list(song.get("isrc")))   # the cell may hold several: 'ISRC1 | ISRC2'
        iswcs.add(norm_iswc(song.get("iswc")))
        for block in layout["blocks"]:
            code = clean_id(get(row, block["code"]))
            isrc_raw, iswc_raw = clean_text(get(row, block["isrc"])), clean_text(get(row, block["iswc"]))
            isrc, iswc = norm_isrc(isrc_raw), norm_iswc(iswc_raw)
            if iswc_raw and not iswc and norm_isrc(iswc_raw):
                issues.append({"row": row_no, "title": song["title"], "severity": "warning", "code": "ID_IN_WRONG_COLUMN",
                               "message": f"ISRC {iswc_raw} is stored in the ISWC column of the {block['society']} {block['slot']} block"})
                isrc = isrc or norm_isrc(iswc_raw)
            isrcs.add(isrc)
            isrcs.update(isrc_list(isrc_raw))
            iswcs.add(iswc)
            extra = {f: clean_text(get(row, idx)) for f, idx in block["fields"].items()}
            if code or isrc_raw or iswc_raw or any(extra.values()):
                occupied.append([block["society"], block["slot"]])
            if code or any(extra.values()):
                registrations.append({"society": block["society"], "slot": block["slot"], "code": code,
                                      "isrc": isrc_raw, "iswc": iswc_raw, **extra})
        song["registrations"] = registrations
        song["occupied"] = occupied
        song["isrcs"] = sorted(i for i in isrcs if i)
        song["iswcs"] = sorted(i for i in iswcs if i)
        song["has_credits"] = bool(song.get("composers") or song.get("authors") or song.get("publishers"))
        for col, other, code in (("authors", "Composer", "C"), ("composers", "Author", "A")):
            for p in song.get(col, []):
                if p["role"] == code:
                    issues.append({"row": row_no, "title": song["title"], "severity": "warning", "code": "MASTER_ROLE_COLUMN",
                                   "message": f"{p['name']} is in the {col[:-1].title()} column but has role code {code} "
                                              f"({other.lower()}) – move them to {'an' if other == 'Author' else 'a'} {other} column or fix the role code"})
        if not song["has_credits"]:
            issues.append({"row": row_no, "title": song["title"], "severity": "warning", "code": "NO_CREDITS",
                           "message": "No composer, author or publisher filled in"})
        songs.append(song)

    by_code = defaultdict(list)
    for s in songs:
        for r in s["registrations"]:
            if r["code"]:
                by_code[(r["society"], r["code"])].append(s)
    for (society, code), owners in by_code.items():
        if len({o["row"] for o in owners}) > 1:
            names = ", ".join(f"'{o['title']}' (row {o['row']})" for o in owners)
            for o in owners:
                issues.append({"row": o["row"], "title": o["title"], "severity": "error", "code": "DUPLICATE_CODE",
                               "message": f"{society} tunecode {code} is used on several songs: {names}"})

    stats = {"songs": len(songs), "columns": len(header), "blocks": len(layout["blocks"]),
             "societies": sorted({b["society"] for b in layout["blocks"]}),
             "multiline_cells": multiline_cells,
             "with_credits": sum(1 for s in songs if s["has_credits"])}
    return {"songs": songs, "issues": issues, "stats": stats, "layout": layout}


LINK_FIELDS = ("website", "website2", "spotify_id", "youtube")


def lnv_link(song):
    """The LNV row's link and the column it stands in: Website1, else Website2, else its Spotify ID as a track link,
    else YouTube – ("", "") when none of them holds a link (a column sometimes holds other text)."""
    for field in LINK_FIELDS:
        text = str(song.get(field) or "").strip()
        if field == "spotify_id":
            url = f"https://open.spotify.com/track/{text}" if re.fullmatch(r"[A-Za-z0-9]{22}", text) else ""
        else:
            url = text if re.match(r"https?://", text, re.I) else f"https://{text}" if re.match(r"([\w-]+\.)+[a-z]{2,}([/?]|$)", text, re.I) else ""
        if url:
            return url, field
    return "", ""


def lnv_links(song):
    """v2.4.0: every link an LNV row has – Website1, Website2 (a cell may hold several), its Spotify ID as a track link,
    YouTube – each once, in that order."""
    out = []
    for field in LINK_FIELDS:
        for text in re.split(r"[\s,;|]+", str(song.get(field) or "").strip()):
            if field == "spotify_id":
                url = f"https://open.spotify.com/track/{text}" if re.fullmatch(r"[A-Za-z0-9]{22}", text) else (text if re.match(r"https?://", text, re.I) else "")
            else:
                url = text if re.match(r"https?://", text, re.I) else f"https://{text}" if re.match(r"([\w-]+\.)+[a-z]{2,}([/?]|$)", text, re.I) else ""
            if url and url not in out:
                out.append(url)
    return out


def codes_for(song, society):
    return [r["code"] for r in song["registrations"] if r["society"] == society and r["code"]]
