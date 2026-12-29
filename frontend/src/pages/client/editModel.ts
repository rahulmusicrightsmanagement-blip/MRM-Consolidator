import type { CleanDecisionIn } from '../../lib/api'
import type { CaseRecord } from '../../types'
import { list } from './Block'

/** Typed values – the LNV's and the DSP's (Muso's) – checked and tidied before they are saved, and the corrections of
 *  the DSP data. No React here: unit-tested in Node. */

/** Fields of a DSP recording that can be corrected. */
export const MUSO_FIELDS = ['Title', 'Film / album', 'Lyricist', 'Composer', 'Publisher', 'Singer', 'ISRC', 'Year', 'Release date', 'Link', 'Duration']
const NAMES = new Set(['Lyricist', 'Composer', 'Singer', 'Publisher'])

/** v2.5.9: the other film / album name of an LNV row – the LNV Final Format's "Alternate Movie Name". */
export const ALT_FILM = 'Alternate Film / album'
/** The fields filled by themselves with the names that are not kept (the work's, the film's): the DSP has none of its
 *  own, the reviewer may change, type or blank them – on a new row too. */
export const ALT_FIELDS: ReadonlySet<string> = new Set(['Alternate title', ALT_FILM])

/** What a field is called on screen. */
export const LABEL: Record<string, string> = { 'Alternate title': 'Alternative work name', Year: 'Release year' }
export const labelOf = (f: string) => LABEL[f] ?? f

/** v3.11.1: the fields a song always has – every other one can be left blank. */
export const NEVER_BLANK: ReadonlySet<string> = new Set(['Title', 'ISRC'])
/** Why an emptied box of this field cannot be kept (undefined: it can – the field is left blank). */
export const mustOf = (f: string) => (NEVER_BLANK.has(f) ? `The ${f === 'ISRC' ? 'ISRC' : 'title'} cannot be empty` : undefined)

export const ISRC_OK = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/
const flat = (t: string) => t.replace(/[^0-9a-z]/gi, '').toUpperCase()
/** Every ISRC of a text, each once – whatever stands between them – and the parts that are none. */
export function isrcsOf(text: string): { isrcs: string[]; wrong: string[] } {
  const isrcs: string[] = [], wrong: string[] = []
  const put = (x: string) => { if (!isrcs.includes(x)) isrcs.push(x) }
  if (ISRC_OK.test(flat(text))) return { isrcs: [flat(text)], wrong }
  for (const part of text.split(/[|,;/&\n]+/).map((x) => x.trim()).filter(Boolean)) {
    if (ISRC_OK.test(flat(part))) { put(flat(part)); continue }
    for (const w of part.split(/\s+/)) { if (ISRC_OK.test(flat(w))) put(flat(w)); else wrong.push(w) }
  }
  return { isrcs, wrong }
}
/** Several ISRCs as one cell: "ISRC1 | ISRC2", each once. */
export const pipe = (isrcs: string[]) => [...new Set(isrcs.filter(Boolean))].join(' | ')

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** A complete date as DD-MM-YYYY (day first); '' when it is none. */
export function dateOf(text: string): string {
  const t = text.trim()
  const day = (y: number, m: number, d: number) => {
    const x = new Date(Date.UTC(y, m - 1, d))
    return y >= 1000 && x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d
      ? `${String(d).padStart(2, '0')}-${String(m).padStart(2, '0')}-${y}` : ''
  }
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/)
  if (m) return day(+m[1], +m[2], +m[3])
  m = t.match(/^(\d{1,2})[-/.\s](\d{1,2})[-/.\s](\d{4})(?!\d)/)
  if (m) return day(+m[3], +m[2], +m[1]) || day(+m[3], +m[1], +m[2])
  m = t.match(/^(\d{1,2})(?:st|nd|rd|th)?[-\s]+([a-z]{3})[a-z]*\.?,?[-\s]+(\d{4})/i)
  if (m) return day(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1])
  m = t.match(/^([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/i)
  if (m) return day(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2])
  return ''
}
/** v2.5.11: a song's length as step 2 shows and takes it – minutes:seconds ('4:21' -> '04:21', '00:04:21' -> '04:21');
 *  '' when it is none. An LNV that wrote minutes:seconds as hours ('04:06:00') reads as 04:06 – as the server does. */
export function durationOf(text: string): string {
  const t = text.trim()
  let secs: number | null = null
  let m = t.match(/^(\d{1,3}):([0-5]\d)$/)
  if (m) secs = +m[1] * 60 + +m[2]
  else if ((m = t.match(/^(\d{1,2}):([0-5]\d):([0-5]\d)(?:\.\d+)?$/))) secs = +m[1] && !+m[3] ? +m[1] * 60 + +m[2] : +m[1] * 3600 + +m[2] * 60 + +m[3]
  return secs == null ? '' : `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`
}
export const isLink = (t: string) => t.length <= 2000 && /^https?:\/\/[^\s/?#\\<>"'`]+\.[^\s/?#\\<>"'`]+(?:[/?#][^\s<>"`]*)?$/i.test(t)

/** A typed value as it is kept – names and ISRCs a list – or why it cannot be. */
export function typedValue(f: string, text: string): { v: string[]; error?: string } {
  const t = text.trim().replace(/\s+/g, ' ')
  if (!t) return { v: [] }
  if (NAMES.has(f)) return { v: [...new Set(t.split(/[,;]/).map((x) => x.trim()).filter(Boolean))] }
  if (f === 'ISRC') {
    const { isrcs, wrong } = isrcsOf(t)
    return wrong.length || !isrcs.length ? { v: isrcs, error: 'An ISRC has 12 characters, e.g. INH100510220 – put | between two' } : { v: isrcs }
  }
  if (f === 'Release date') { const x = dateOf(t); return x ? { v: [x] } : { v: [], error: 'Type the date as DD-MM-YYYY, e.g. 08-05-2013' } }
  if (f === 'Year') return /^(18|19|20)\d{2}$/.test(t) ? { v: [t] } : { v: [], error: 'A year has 4 digits, e.g. 2013' }
  if (f === 'Link') return isLink(t) ? { v: [t] } : { v: [], error: 'A link starts with http:// or https://' }
  if (f === 'Duration') { const x = durationOf(t); return x ? { v: [x] } : { v: [], error: 'Type the duration as mm:ss, e.g. 04:21' } }
  return { v: [t] }
}
/** A value as the box to type it shows it. */
export const typedText = (f: string, v: string[]) => v.join(f === 'ISRC' ? ' | ' : ', ')

/** What the sheet itself has in a field of a DSP recording, a correction aside. */
export const rawOf = (r: CaseRecord, f: string): string[] => list(r.edited && f in r.edited ? r.edited[f] : r.fields[f])
export const isEdited = (r: CaseRecord, f: string) => !!r.edited && f in r.edited

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])
/** The decision that corrects a DSP recording's field – or takes the correction back (null, or the sheet's own value).
 *  v3.7.0: a name typed as the sheet writes it, where the IPI / CAE list's name (or a correction) is on screen, is kept as
 *  typed: taken back, the list's name would come in its place. */
export function editItem(r: CaseRecord, f: string, v: string[] | null): CleanDecisionIn {
  const key = `muso:${r.id}:${f}`
  const listed = NAMES.has(f) && (!!r.ipi?.[f] || isEdited(r, f))
  if (v == null || (same(v, rawOf(r, f)) && !listed)) return { key, choice: null }
  return { key, choice: 'set', data: { value: NAMES.has(f) || f === 'ISRC' ? v : v[0] ?? '' } }
}

/** Two work names are written the same – case, spaces and punctuation aside, in any script. */
export function sameName(a: string, b: string) {
  const k = (t: string) => t.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') || t.trim()
  return k(a) === k(b)
}
/** The work names that are not the one kept, each once. */
export function otherNames(final: string, ...names: string[]) {
  const out: string[] = []
  for (const x of names.map((y) => y.trim())) if (x && !sameName(x, final) && !out.some((y) => sameName(x, y))) out.push(x)
  return out
}
/** The Alternative Work Name an LNV row gets by itself: the names it has, and the work name of the source that is not
 *  kept – Muso's when the LNV's title is kept, the LNV's when Muso's is – with a pipe between them. others: the rows of
 *  an exact match merged into this one (the same ISRC): their titles and alternative names join it. */
export function autoAlternative(final: string, lnv: CaseRecord, recs: CaseRecord[], others: CaseRecord[] = []): string {
  const old = list(lnv.fields['Alternate title']).join(' | ')
  const has = old.split(/[;|]/)
  const theirs = others.flatMap((r) => [list(r.fields.Title)[0] ?? '', ...list(r.fields['Alternate title']).join('|').split(/[;|]/)])
  const fresh = otherNames(final, list(lnv.fields.Title)[0] ?? '', ...theirs, ...recs.map((r) => list(r.fields.Title)[0] ?? '')).filter((x) => !has.some((y) => sameName(x, y.trim())))
  return [old, ...fresh].filter(Boolean).join(' | ')
}

/** A film / album name as compared: what stands in brackets and after " - " aside – 'Ghulami (Original Motion Picture
 *  Soundtrack)' is 'Ghulami'. The server's dataclean.film_core. */
export const filmCore = (t: string) => t.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s+-\s+/)[0].trim() || t.trim()
/** Two film / album names are the same film (filmCore), written alike (sameName). */
export const sameFilm = (a: string, b: string) => sameName(filmCore(a), filmCore(b))
/** v2.5.9: the film / album names that are not the one kept, each once ("A | B" counts as each of them). */
export function otherFilms(final: string, ...names: string[]) {
  const out: string[] = []
  for (const x of names.flatMap((n) => n.split(/[;|]/)).map((y) => y.trim())) if (x && !sameFilm(x, final) && !out.some((y) => sameFilm(x, y))) out.push(x)
  return out
}
/** v2.5.9: the film / album names an LNV row holds, in the server's order (review._films_of): its own, its Alternate
 *  Film / album, its recordings'. */
export const filmsOf = (lnv: CaseRecord, recs: CaseRecord[]) =>
  [list(lnv.fields['Film / album'])[0] ?? '', ...list(lnv.fields[ALT_FILM]), ...recs.map((r) => list(r.fields['Film / album'])[0] ?? '')]
/** v2.5.9: the Alternate Film / album an LNV row gets by itself: the names it has, then the film / album names (filmsOf –
 *  of the Original's every row and recording) that are not the one it keeps – with a pipe between them. The server's
 *  export._alternative_movies. */
export function autoAltFilm(final: string, lnv: CaseRecord, names: string[]): string {
  const old = list(lnv.fields[ALT_FILM]).join(' | ')
  const has = old.split(/[;|]/).map((y) => y.trim()).filter(Boolean)
  const fresh = otherFilms(final, ...names).filter((x) => !has.some((y) => sameFilm(x, y)))
  return [old, ...fresh].filter(Boolean).join(' | ')
}
