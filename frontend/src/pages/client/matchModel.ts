import type { CaseRecord, MatchClass } from '../../types'
import { list } from './Block'
import { shownOf } from './reviewModel'

/** Step 2's sections (v2.0) and what a match has in common with the song – no React here: unit-tested in Node.
 *  Every match starts in To check, compared with the main version; the reviewer puts it in Original (the song itself:
 *  the first one put there is its ONE row in the LNV, the titles of the others its Alternative work name), Other
 *  version (remix, lofi …: a row of its own) or Deleted (out of the LNV). Nothing goes into a section by itself – the
 *  main version's ISRC is only a suggestion. */

export const CLASSES: MatchClass[] = ['exact', 'version', 'deleted']
export const CLASS_NAME: Record<MatchClass, string> = { exact: 'Original', version: 'Other version', deleted: 'Deleted' }
/** A section saved by v1.8 (Possible match) is an other version now: a row of its own, as before. */
export const savedClass = (x: string | null | undefined): MatchClass | null => x === 'possible' ? 'version' : x === 'exact' || x === 'version' || x === 'deleted' ? x : null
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

/** The song list's filters: songs with an ISRC match, a singer match, a production match. */
export type FactFilter = 'all' | 'isrc' | 'singer' | 'production'
export const FACT_NAME: Record<Exclude<FactFilter, 'all'>, string> = { isrc: 'ISRC match', singer: 'Singer match', production: 'Production match' }
