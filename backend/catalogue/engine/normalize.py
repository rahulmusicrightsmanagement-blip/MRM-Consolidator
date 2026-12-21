"""Value cleaning and comparison helpers shared by every step.

Originals are always kept by callers; these functions only produce
comparison-ready values.
"""
import re
from datetime import date, datetime, timedelta
from functools import lru_cache

from rapidfuzz import fuzz

# Words that carry no identity in company names ("TIPS MUSIC LIMITED" vs "TIPS MUSIC").
_CORP_WORDS = {
    "ltd", "limited", "pvt", "private", "co", "company", "the", "inc", "llc",
    "industries", "india", "entertainment", "entertainments", "records", "music",
}


def clean_text(value):
    """Trim, drop line breaks, collapse spaces and strip stray trailing commas."""
    if value is None:
        return ""
    text = str(value).replace("\r", " ").replace("\n", " ").replace("\xa0", " ")
    text = re.sub(r"\s+", " ", text).strip()
    return text.rstrip(",").strip()


# what XML, Excel and PostgreSQL cannot hold: control characters (tab and line breaks aside), lone surrogates
CONTROL = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff\ud800-\udfff]")


def printable(value):
    """A text without control characters; a list or an object with every text in it so."""
    if isinstance(value, str):
        return CONTROL.sub("", value)
    if isinstance(value, list):
        return [printable(v) for v in value]
    if isinstance(value, dict):
        return {printable(k): printable(v) for k, v in value.items()}
    return value


def clean_id(value):
    """Excel stores numeric IDs as floats (21313595.0) - return them as plain text."""
    if value is None or value == "":
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return clean_text(value)


def to_number(value):
    if value in (None, ""):
        return None
    try:
        return round(float(str(value).strip()), 4)
    except ValueError:
        return None


_NOT_ALNUM = re.compile(r"[^a-z0-9]")
_TITLE_TAIL = re.compile(r"\s+-\s+|\(|\bfeat\.?\b|\bft\.?\b")


# Cached: mapping compares every IPRS work with every master song, so each title would otherwise be cleaned
# thousands of times per report.
@lru_cache(maxsize=65536)
def norm_title(title):
    """Case, spacing and punctuation free title used for exact title comparison."""
    return _NOT_ALNUM.sub("", clean_text(title).lower())


VERSION_TAIL = re.compile(r"(\s+(live(\s+sessions?)?|lyric(al)?\s+video|video|unplugged|acoustic|reprise|remix|cover|version))+\s*$")


@lru_cache(maxsize=65536)
def title_core(title):
    """Title without featuring/version tails: 'KANNE - FEAT X' -> 'kanne', 'CHATHE LIVE' -> 'chathe'."""
    text = clean_text(title).lower()
    text = _TITLE_TAIL.split(text)[0]
    text = VERSION_TAIL.sub("", text)
    return _NOT_ALNUM.sub("", text)


_BY_TAIL = re.compile(r"\s+by\s+\S.*$", re.I)


@lru_cache(maxsize=65536)
def alternate_titles(text):
    """Names in an "Alternate Work" / "Alternate Title" cell, each also without a trailing "By <artist>":
    'Navarasam By Vipin Lal; Nava' -> ('Navarasam By Vipin Lal', 'Navarasam', 'Nava')."""
    out = []
    for part in re.split(r"[;|]", clean_text(text)):
        part = part.strip()
        for name in (part, _BY_TAIL.sub("", part)):
            if name and name not in out:
                out.append(name)
    return tuple(out)


def title_similarity(a, b):
    """0-100 similarity of two titles after normalisation."""
    na, nb = norm_title(a), norm_title(b)
    if not na or not nb:
        return 0
    if na == nb:
        return 100
    ca = title_core(a)
    if ca and ca == title_core(b):
        return 92
    return round(fuzz.ratio(na, nb))


def norm_iswc(value):
    """'T-332.565.700-5' / 'T3325657005' -> 'T3325657005'; '' if not a valid ISWC."""
    text = re.sub(r"[^0-9A-Za-z]", "", clean_text(value)).upper()
    return text if re.fullmatch(r"T\d{10}", text) else ""


def norm_isrc(value):
    """'In-T20-24-04686' -> 'INT202404686'; '' if not a valid ISRC."""
    text = re.sub(r"[^0-9A-Za-z]", "", clean_text(value)).upper()
    return text if re.fullmatch(r"[A-Z]{2}[A-Z0-9]{3}\d{7}", text) else ""


ISRC_PIPE = " | "   # several ISRCs of one song in one cell


def _isrc_pieces(value):
    """(valid ISRCs in order, text that is no ISRC) of a cell that may hold several, whatever stands between them."""
    text = clean_text(value)
    whole = norm_isrc(text)
    if whole or not text:
        return ([whole] if whole else []), ""
    found, rest = [], []
    for part in re.split(r"[|,;/&]+", text):
        one = norm_isrc(part)
        if one:
            found.append(one)
            continue
        for word in part.split():
            (found if norm_isrc(word) else rest).append(norm_isrc(word) or word)
    return found, " ".join(rest)


def isrc_list(value):
    """Every valid ISRC a cell (or a list of cells) holds, each once: 'In-T20-24-04686, INT202404687' -> both."""
    values = value if isinstance(value, (list, tuple, set)) else [value]
    return list(dict.fromkeys(i for v in values for i in _isrc_pieces(v)[0]))


def isrc_rest(value):
    """What a cell holds that is no ISRC ('JUST MOHABBAT TITLE TRACK'): such a cell is never written over."""
    return _isrc_pieces(value)[1]


def pipe_isrcs(isrcs):
    """ISRCs as one cell: 'ISRC1 | ISRC2 | ISRC3', each once."""
    return ISRC_PIPE.join(dict.fromkeys(i for i in isrcs if i))


MONTHS = {m: n for n, m in enumerate(("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"), start=1)}


def _day(y, m, d):
    try:
        return date(int(y), int(m), int(d)).isoformat()
    except ValueError:
        return ""


def norm_date(value):
    """A complete date as 'YYYY-MM-DD'; '' when the day or the month is missing. Text is read day first ('08-05-2013'
    is 8 May 2013, as the LNV's column says: DD-MM-YYYY) unless only the other order is a date."""
    if isinstance(value, (datetime, date)):
        return (value.date() if isinstance(value, datetime) else value).isoformat()
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return (date(1899, 12, 30) + timedelta(days=int(value))).isoformat() if 10000 < value < 80000 else ""
    text = clean_text(value)
    if m := re.match(r"(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)", text):
        return _day(*m.groups())
    if m := re.match(r"(\d{1,2})[-/.\s](\d{1,2})[-/.\s](\d{4})(?!\d)", text):
        d, mo, y = m.groups()
        return _day(y, mo, d) or _day(y, d, mo)
    if m := re.match(r"(\d{1,2})(?:st|nd|rd|th)?[-\s]+([A-Za-z]{3})[A-Za-z]*\.?,?[-\s]+(\d{4})", text):
        return _day(m[3], MONTHS.get(m[2].lower(), 0), m[1])
    if m := re.match(r"([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})", text):
        return _day(m[3], MONTHS.get(m[1].lower(), 0), m[2])
    return ""


def show_date(value):
    """A date as the LNV writes it: '2013-05-08' -> '08-05-2013'; text that is no complete date stays as it is."""
    iso = norm_date(value)
    return f"{iso[8:]}-{iso[5:7]}-{iso[:4]}" if iso else clean_text(value)


def _seconds(value):
    """v2.5.11: a song's length in seconds from '4:21', '04:21', '00:04:21', '1:02:03' (None when it is no length). An
    LNV that wrote minutes:seconds as hours ('04:06:00' – a 4 h song) is read as 4:06."""
    text = clean_text(value)
    if m := re.fullmatch(r"(\d{1,3}):([0-5]\d)", text):
        return int(m[1]) * 60 + int(m[2])
    if m := re.fullmatch(r"(\d{1,2}):([0-5]\d):([0-5]\d)(?:\.\d+)?", text):
        h, mi, s = int(m[1]), int(m[2]), int(m[3])
        return h * 60 + mi if h and not s else h * 3600 + mi * 60 + s
    return None


def duration_mmss(value):
    """v2.5.11: a length as step 2 shows and takes it – minutes:seconds ('06:05'); '' when it is none."""
    s = _seconds(value)
    return f"{s // 60:02d}:{s % 60:02d}" if s is not None else ""


def duration_hms(value):
    """v2.5.11: a length as the LNV writes it (Duration(HH:MM:SS)): '6:05' -> '00:06:05'; '' when it is none."""
    s = _seconds(value)
    return f"{s // 3600:02d}:{s % 3600 // 60:02d}:{s % 60:02d}" if s is not None else ""


def is_link(value):
    """A web link that is safe to open: http(s) with a host, no spaces or control characters (never javascript:)."""
    text = str(value or "")
    return len(text) <= 2000 and bool(re.fullmatch(r"https?://[^\s/?#\\<>\"'`]+\.[^\s/?#\\<>\"'`]+(?:[/?#][^\s<>\"`]*)?", text, re.I))


@lru_cache(maxsize=131072)
def norm_ipi(value):
    """IPI / CAE numbers are 11 digits; the master drops leading zeros."""
    digits = re.sub(r"\D", "", clean_id(value))
    return digits.zfill(11) if digits else ""


@lru_cache(maxsize=131072)
def name_tokens(name):
    tokens = re.findall(r"[a-z0-9]+", clean_text(name).lower())
    meaningful = frozenset(t for t in tokens if t not in _CORP_WORDS)
    return meaningful or frozenset(tokens)


def same_party(name_a, name_b, ipi_a="", ipi_b=""):
    """True when two contributor entries are the same person or company.

    Equal IPI numbers decide. Otherwise names are compared as word sets so
    'SURESH, DHANYA', 'DHANYA, SURESH' and 'Dhanya Suresh Menon' agree (a person
    can hold several IPI name numbers, and the master often has them mistyped).
    """
    ipi_a, ipi_b = norm_ipi(ipi_a), norm_ipi(ipi_b)
    if ipi_a and ipi_a == ipi_b:
        return True
    a, b = name_tokens(name_a), name_tokens(name_b)
    if not a or not b:
        return False
    return _covers(a, b) or _covers(b, a)


def _covers(small, big):
    """Every word of `small` pairs with its own word of `big`: the same word, or a one-letter initial of it.
    Each word is used once and at least one full word must be the same, so 'S Rafeeq Ahmed' never matches
    'Sushin Shyamprakash' (one initial "S" cannot stand for two words)."""
    pool = list(big)
    exact = 0
    for x in sorted(small, key=len, reverse=True):  # full words first, initials last
        y = next((y for y in pool if y == x), None) \
            or next((y for y in pool if (len(x) == 1 and y.startswith(x)) or (len(y) == 1 and x.startswith(y))), None)
        if y is None:
            return False
        pool.remove(y)
        exact += x == y and len(x) > 1
    return exact > 0


def display_name(name):
    """'SURESH, DHANYA' -> 'Dhanya Suresh' for readable reports."""
    text = clean_text(name)
    if "," in text:
        last, first = [p.strip() for p in text.split(",", 1)]
        text = f"{first} {last}".strip()
    return text.title()


# ---- v2.5.3: names in every download written "Raju Singh" – never "RAJU SINGH", "RAJU Singh" or "raju singh" ----------
# two-letter words that are words, not initials ("AR Rahman", "KK" stay in capitals)
_WORDS2 = {"AL", "AN", "AS", "AT", "BY", "CO", "DA", "DE", "DI", "DO", "DU", "ED", "EL", "IN", "IS", "IT", "LA", "LE", "MY",
           "NO", "OF", "OM", "ON", "OR", "SO", "TO", "UP", "US", "WE", "DR", "MR", "MS", "JR", "SR", "ST"}
# short words in capitals that are words, not a company's letters ("ZEE", "UTV", "AVK" stay in capitals)
_WORDS3 = {"AND", "THE", "FOR", "NEW", "ART", "BIG", "TOP", "ONE", "TWO", "RED", "SUN", "OUR", "ALL", "BAY", "INC", "MRS",
           "PVT", "LTD", "AUR", "HUM", "TUM", "DIL", "MAA", "RAM"}
_ROMAN = {"II", "III", "IV", "VI", "VII", "VIII", "IX", "XI", "XII"}
_NAME_WORD = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)*")


def _capital(word):
    """'D'CRUZ' -> "D'Cruz", 'SKIPPY'S' -> "Skippy's", 'MERGULHÃO' -> 'Mergulhão'."""
    head, *rest = re.split(r"(['’])", word)
    out = head[:1].upper() + head[1:].lower()
    for sep, part in zip(rest[::2], rest[1::2]):
        out += sep + (part[:1].upper() + part[1:].lower() if len(head) == 1 else part.lower())
    return out


def name_case(text, company=False):
    """A person's or company's name as "Raju Singh": each word a capital then small letters. Kept as written: initials and
    letters with no vowel (NK, KK, AR, RDB, TV, LLP), a single letter, Roman numerals, a word already written that way
    (D'Cruz, McDonald) – and, in a company's name, its letters (ZEE, UTV, AVK Records). Text with no letters (N/A's
    letters stay) is returned as it is."""
    if not isinstance(text, str) or not text:
        return text

    def word(m):
        w = m.group(0)
        letters = re.sub(r"['’]", "", w)
        if letters.upper() == letters.lower():   # a script with no capitals
            return w
        up = letters.upper()
        short = len(letters) <= 3 and not re.search(r"[AEIOU]", up)
        if w.isupper():
            if len(letters) == 1 or up in _ROMAN:
                return w
            if short and up not in ("PVT", "LTD", "MR", "DR", "MS", "JR", "SR", "ST", "MRS"):
                return w
            if len(letters) == 2 and up not in _WORDS2:
                return w   # initials: AR, KK, SP
            if company and len(letters) == 3 and up not in _WORDS3:
                return w   # a company's letters: ZEE, UTV, EMI
            return _capital(w)
        if w.islower():
            return w.upper() if short and up not in ("PVT", "LTD", "MR", "DR", "MS", "JR", "SR", "ST", "MRS") else _capital(w)
        # capitals and small letters mixed: kept when it starts with a capital and has at most two (D'Cruz, McDonald)
        if w[0].isupper() and sum(c.isupper() for c in letters) <= 2:
            return w
        return _capital(w)

    return _NAME_WORD.sub(word, text)


# v3.1.8: IPRS text comes in capitals – written the LNV way on upload ("BOLO HAR HAR HAR" -> "Bolo Har Har Har")
_TITLE_KEEP = {"DJ", "MTV", "TV", "VS", "PT", "OST", "EP", "LP", "NH", "UK", "USA", "IPRS", "IPTV", "AI"}


def title_case(text):
    """A title, film or language in capitals as "Bolo Har Har Har (Remix By DJ Tatva K)": each word a capital then small
    letters; kept: single letters, Roman numerals, letters with no vowel (DJ, MTV) and a few known letters (OST, EP).
    Text with small letters in it is the way someone wrote it – returned as it is."""
    if not isinstance(text, str) or not text or any(c.islower() for c in text):
        return text

    def word(m):
        w = m.group(0)
        letters = re.sub(r"['’]", "", w)
        up = letters.upper()
        if letters.upper() == letters.lower() or len(letters) == 1 or up in _ROMAN or up in _TITLE_KEEP:
            return w
        if not re.search(r"[AEIOUY]", up):
            return w
        return _capital(w)

    return _NAME_WORD.sub(word, text)


def standard_case(text, company=False):
    """v3.1.8: a person's or company's name in capitals (IPRS) as "Raju Singh" – name_case; text with small letters kept."""
    if not isinstance(text, str) or not text or any(c.islower() for c in text):
        return text
    return name_case(text, company)


_PEOPLE_HEADERS = {"singer", "singers", "singer name", "composer", "composers", "composer name", "lyricist", "lyricists", "author",
                   "authors", "author name", "writer", "writers", "performer", "performers", "artist", "artists",
                   "main artist (all)", "featured artist", "producer", "director", "principal", "supporting"}
_COMPANY_HEADERS = {"publisher", "publishers", "publisher name", "label", "music label", "record label (credited org)", "channel"}


def name_header(header):
    """Whether a column holds names, by its header: None (no), "person" or "company". 'Singer Name 3', 'Label *',
    'Lyricist – LNV keeps', 'Composer (Duplicates)' all count."""
    h = clean_text(header).lower()
    h = re.split(r"\s+[–-]\s+|\s+\(duplicates\)", h)[0]
    h = re.sub(r"\s*\*$", "", re.sub(r"\s+\d+$", "", h)).strip()
    return "person" if h in _PEOPLE_HEADERS else "company" if h in _COMPANY_HEADERS else None
