import type { CaseRecord, MatchClass } from '../../types'
import { cellOf, list } from './Block'
import { shownOf } from './reviewModel'

/** Step 2's sections (v2.0) and what a match has in common with the song – no React here: unit-tested in Node.
 *  Every match starts in To check, compared with the main version; the reviewer puts it in Original (the song itself:
 *  the first one put there is its ONE row in the LNV, the titles of the others its Alternative work name), Other
 *  version (remix, lofi …: a row of its own) or Deleted (out of the LNV). Nothing goes into a section by itself – the
 *  main version's ISRC is only a suggestion. */

export const CLASSES: MatchClass[] = ['exact', 'version', 'not_ours', 'deleted']
/** v3.3.0: "Not our client" – out of the client's LNV like Deleted, but kept: on the download's "Not our client" sheet. */
export const CLASS_NAME: Record<MatchClass, string> = { exact: 'Original', version: 'Other version', not_ours: 'Not our client', deleted: 'Deleted' }
/** Out of the LNV: the sections whose rows leave the client's LNV (deleted, or not the client's). */
export const isOut = (x: MatchClass | null | undefined) => x === 'deleted' || x === 'not_ours'
/** A section saved by v1.8 (Possible match) is an other version now: a row of its own, as before. */
export const savedClass = (x: string | null | undefined): MatchClass | null => x === 'possible' ? 'version' : x === 'exact' || x === 'version' || x === 'deleted' || x === 'not_ours' ? x : null
/** The decision a section is saved under: an LNV row, or a recording beside no LNV row. */
export const rowClassKey = (row: number) => `class:${row}`
export const recClassKey = (id: number) => `class:m${id}`
/** v2.5.13: a recording mapped onto another song is checked there as an Other version – in the section of its own LNV
 *  row (a version the LNV has) and in its own (beside no LNV row: the song it joins decides which one it is). */
export const mappedClassKeys = (r: Pick<CaseRecord, 'id' | 'lnv_row'>) => [...(r.lnv_row != null ? [rowClassKey(r.lnv_row)] : []), ...(r.id != null ? [recClassKey(r.id)] : [])]
export function mapClassItems(recs: CaseRecord[], at = Date.now()): { key: string; choice: 'version'; data: { at: number; type: string } }[] {
  return recs.flatMap((r, i) => mappedClassKeys(r).map((key) => ({ key, choice: 'version' as const,
    data: { at: at + i, type: versionKindOf(list(r.fields.Title), r.version) } })))
}

/** v2.2: what kind of version a match in Other version is (review.VERSION_KINDS) – picked from its title, changed by the
 *  reviewer. It goes into "Checked as" in the downloaded LNV: "Other version · Lofi". */
export const VERSION_KINDS = ['Lofi', 'Remix', 'Remake', 'Male version', 'Female version', 'Slowed / Reverb', 'Reprise', 'Unplugged / Acoustic',
  'Live', 'Instrumental', 'Jhankar', 'Sad version', 'Medley / Mashup', 'Other'] as const
export type VersionKind = typeof VERSION_KINDS[number]
/** The words in a title that say the kind – the most telling first: a 'Lofi Mix' is a lofi, a 'Female Version' never male. */
const KIND_WORDS: [VersionKind, RegExp][] = [
  ['Medley / Mashup', /medley|mash-?up|smashup|jukebox|non[\s-]?stop/i],
  ['Lofi', /lo[\s-]?fi/i],
  ['Slowed / Reverb', /slowed|reverb|sped[\s-]?up/i],
  ['Female version', /\bfemale\b/i],
  ['Male version', /\bmale\b/i],
  ['Remake', /remake|recreat|revisit|reloaded|\b[23]\.0\b|\bcover\b|tribute/i],
  ['Jhankar', /jh?ank+aa?r|\(jb\)/i],
  ['Remix', /remix|\brmx\b|\bmix\b|\bclub\b|\btrap\b|\bhouse\b|phonk|\bedm\b|\bdj\b|rework|bootleg/i],
  ['Reprise', /reprise/i],
  ['Unplugged / Acoustic', /unplugged|acoustic/i],
  ['Live', /\blive\b|concert/i],
  ['Instrumental', /instrumental|karaoke/i],
  ['Sad version', /\bsad\b/i],
]
/** The app's version tag of a recording (dataclean.VERSION_TYPES) as one of the kinds. */
const TAG_KIND: Record<string, VersionKind> = { 'Lofi': 'Lofi', 'Remix': 'Remix', 'Jhankar': 'Jhankar', 'Slowed / Reverb': 'Slowed / Reverb',
  'Reprise': 'Reprise', 'Unplugged / Acoustic': 'Unplugged / Acoustic', 'Live': 'Live', 'Instrumental': 'Instrumental',
  'Recreated / Cover': 'Remake', 'Medley / Mashup': 'Medley / Mashup', 'Sad / Happy Version': 'Sad version' }
/** The kind of version its titles say (the recording's first, then the LNV row's) – else its version tag – else Other. */
export function versionKindOf(titles: (string | undefined | null)[], tag?: string | null): VersionKind {
  for (const t of titles) {
    const hit = t ? KIND_WORDS.find(([, rx]) => rx.test(t)) : undefined
    if (hit) return hit[0]
  }
  return (tag && TAG_KIND[tag]) || 'Other'
}
export const isVersionKind = (x: unknown): x is VersionKind => typeof x === 'string' && (VERSION_KINDS as readonly string[]).includes(x)

/** What the screen suggests for a match nobody checked yet (review.default_class): the main version's ISRC – Original;
 *  a version the LNV has – Other version; else nothing. */
export function defaultClass(lnvIsrcs: string[], mainIsrcs: string[], version: boolean): MatchClass | null {
  return lnvIsrcs.some((i) => mainIsrcs.includes(i)) ? 'exact' : version ? 'version' : null
}

const LEGAL = new Set(['the', 'm', 's', 'pvt', 'private', 'ltd', 'limited', 'llp', 'llc', 'inc', 'co', 'company', 'corp', 'india', 'indian', 'music',
  'musics', 'entertainment', 'records', 'recording', 'recordings', 'digital', 'media', 'films', 'film', 'productions', 'production', 'pictures',
  'studio', 'studios', 'label', 'worldwide', 'global', 'international', 'industries', 'and', 'of'])
const ALIAS: Record<string, string> = { tseries: 'super', hmv: 'saregama', gramophone: 'saregama', yrf: 'yash', sme: 'sony' }
/** A company as words that tell it apart – 'Saregama India Ltd' and 'Saregama' are one, 'T-Series' is Super Cassettes. */
export function companyWords(name: string): Set<string> {
  const flat = name.toLowerCase().replace(/t[\s-]*series/g, 'tseries').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  return new Set(flat.split(' ').filter((w) => w.length >= 2 && !LEGAL.has(w)).map((w) => ALIAS[w] ?? w))
}
/** A person's name as a key: case, dots and spaces aside ('A.R. Rahman' is 'AR Rahman'). */
export const personKey = (name: string) => name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** What a match has in common with its song: the ISRC, a singer, the production (label) – null where a side has none. */
export type Facts = { isrc: boolean; singer: boolean | null; production: boolean | null }
export function factsOf(lnv: CaseRecord, recs: CaseRecord[]): Facts {
  const li = list(lnv.fields.ISRC)
  const isrc = li.length > 0 && recs.some((r) => list(r.fields.ISRC).some((i) => li.includes(i)))
  const ls = shownOf(lnv, 'Singer').map(personKey).filter(Boolean)
  const ms = recs.flatMap((r) => shownOf(r, 'Singer')).map(personKey).filter(Boolean)
  const singer = ls.length && ms.length ? ms.some((x) => ls.includes(x)) : null
  const lw = list(lnv.fields.Label).flatMap((x) => [...companyWords(x)])
  const mw = recs.flatMap((r) => list(r.fields.Label)).flatMap((x) => [...companyWords(x)])
  const production = lw.length && mw.length ? mw.some((w) => lw.includes(w)) : null
  return { isrc, singer, production }
}

/** v3.2.0: the song list's "Match on" filter – a song whose matches (LNV rows) have this field in common with the song's
 *  main version: the ISRC, the song name, the movie, a composer, a lyricist, a singer, the label, the year. (Before,
 *  each LNV row was compared with the recordings matched to it by their ISRC – so nearly every song "matched".) */
export type MatchOn = 'isrc' | 'title' | 'film' | 'composer' | 'lyricist' | 'singer' | 'label' | 'year'
export type FactFilter = 'all' | MatchOn
export const MATCH_ON: { key: MatchOn; field: string; name: string; hint: string }[] = [
  { key: 'isrc', field: 'ISRC', name: 'ISRC match', hint: 'An LNV row has the main version’s ISRC' },
  { key: 'title', field: 'Title', name: 'Song name match', hint: 'An LNV row has the song’s name (spelling aside)' },
  { key: 'film', field: 'Film / album', name: 'Movie name match', hint: 'An LNV row has the song’s movie / album' },
  { key: 'composer', field: 'Composer', name: 'Composer match', hint: 'An LNV row names one of its composers' },
  { key: 'lyricist', field: 'Lyricist', name: 'Lyricist match', hint: 'An LNV row names one of its lyricists' },
  { key: 'singer', field: 'Singer', name: 'Singer match', hint: 'An LNV row names one of its singers' },
  { key: 'label', field: 'Label', name: 'Label match', hint: 'An LNV row has its label / production company' },
  { key: 'year', field: 'Year', name: 'Year match', hint: 'An LNV row has its year' },
]
export const FACT_NAME = Object.fromEntries(MATCH_ON.map((x) => [x.key, x.name])) as Record<MatchOn, string>
const PERSON = new Set(['Composer', 'Lyricist', 'Singer'])
/** A record's values of a field to compare: a person's names as the file writes them and as the IPI / CAE list has them. */
const FROM = /\bfrom\s+["“'‘]([^"”'’]{1,200})["”'’]/i
/** (a cell is cut to its first 50 values, a value to 500 characters: pairs are compared, and a hostile file must not hang the page) */
const valuesOf = (r: CaseRecord, fl: string) => [...new Set(PERSON.has(fl) ? [...list(r.fields[fl]), ...shownOf(r, fl)]
  // an album 'Jo Tum Saath Ho (From "Salaam Venky")' is from the movie Salaam Venky
  : fl === 'Film / album' ? list(r.fields[fl]).flatMap((x) => { const m = x.match(FROM); return m ? [x, m[1].trim()] : [x] })
    : list(r.fields[fl]))].filter((x) => typeof x === 'string' && x.trim()).slice(0, 50).map((x) => x.slice(0, 500))
/** Do two records have a value of this field in common? (One side blank: nothing to compare – no.) */
export function sharesField(fl: string, a: CaseRecord, b: CaseRecord): boolean {
  const x = valuesOf(a, fl), y = valuesOf(b, fl)
  if (!x.length || !y.length) return false
  if (fl === 'ISRC') { const k = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, ''); return x.some((i) => y.some((j) => k(i) !== '' && k(i) === k(j))) }
  if (fl === 'Label') { const w = y.flatMap((s) => [...companyWords(s)]); return x.some((s) => [...companyWords(s)].some((v) => w.includes(v))) }
  if (fl === 'Year') { const yr = (s: string) => (s.match(/\b(19|20)\d\d\b/) ?? [s.slice(0, 4)])[0]; return x.some((i) => y.some((j) => yr(i) === yr(j))) }
  return cellOf(fl, x, y) !== 'diff'
}
/** What a song's matches have in common with it: for each field, does any of its LNV rows share it with the main version? */
export function matchesOn(main: CaseRecord | null | undefined, rows: CaseRecord[]): Record<MatchOn, boolean> {
  return Object.fromEntries(MATCH_ON.map(({ key, field }) => [key, !!main && rows.some((r) => sharesField(field, main, r))])) as Record<MatchOn, boolean>
}

/** v3.3.0: "Match on" moved from the song list to the song's tables (beside Copy details): it orders a song's matches –
 *  the ones sharing that field with the main version first, then the others, each part in its own order. (Song A with
 *  sa1…sa6, sa3 + sa4 with A's ISRC: ISRC match gives sa3, sa4, sa1, sa2, sa5, sa6.) 'all': as they are. */
export function orderByMatch<T>(items: T[], on: FactFilter, main: CaseRecord | null | undefined, recOf: (x: T) => CaseRecord | null | undefined): T[] {
  const m = MATCH_ON.find((x) => x.key === on)
  if (!m || !main) return items
  const hit = items.map((x) => { const r = recOf(x); return !!r && sharesField(m.field, main, r) })
  return [...items.filter((_, i) => hit[i]), ...items.filter((_, i) => !hit[i])]
}
/** How many of these records share the field with the main version (the counts of the order dropdown). */
export const matchCount = (on: MatchOn, main: CaseRecord | null | undefined, recs: (CaseRecord | null | undefined)[]) => {
  const m = MATCH_ON.find((x) => x.key === on)!
  return main ? recs.filter((r) => !!r && sharesField(m.field, main, r)).length : 0
}
export const isFactFilter = (x: unknown): x is FactFilter => x === 'all' || MATCH_ON.some((m) => m.key === x)
