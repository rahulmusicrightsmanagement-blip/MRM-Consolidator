import type { CleanDecisionIn } from '../../lib/api'
import type { CaseRecord, ReviewCase, Step1, TypedSong } from '../../types'
import { list, norm } from './Block'
import { value } from './CaseParts'
import { familyKey } from './Families'
import type { Family, Group, Solo } from './Families'
import { typedLinkKey, typedPlace } from './addSongModel'
import { albumNameOf, albumText } from './albumModel'

/** v2.5.14: a match that is also an other version of other songs – a medley, a mashup, a song of two films: the
 *  reviewer links it to each of them. It stays where it is in its own song; in each song it is linked to it shows as an
 *  Other version; in the LNV its Orginal Title names its own song's Original (unless it is that Original) and each
 *  linked song's, a "|" between them. Saved as "versionof:<LNV row>" (an LNV row – each row of a card) or
 *  "versionof:m<recording id>" (a recording beside no LNV row): data.songs – the song name keys, data.value – their
 *  titles. No React here: unit-tested in Node. */

export type Linked = { songs: string[]; titles: string[] }
/** The keys a card's links are saved under: each of its LNV rows. */
export const linkKeysOfGroup = (g: Pick<Group, 'rows'>) => g.rows.map(String)
/** The key a recording beside no LNV row has its links under. */
export const linkKeyOfRec = (r: Pick<CaseRecord, 'id'>) => `m${r.id}`
/** The songs these keys are linked to (the first key that has any) – null: none. */
export function linkedOf(vo: Step1['version_of'], keys: string[]): Linked | null {
  for (const k of keys) { const x = vo?.[k]; if (x?.songs.length) return x }
  return null
}
/** v2.5.15: a song a match can be linked to – a song name of Songs, a song Not in the LNV or one sent to a new row. */
export type LinkTarget = { key: string; title: string; where: string; film: string; rows: number[]; isrc: string
  /** the song name's id (Songs) or the song's (case id): where the change log opens it */
  id?: string
  /** v3.9.0: its album – "Album wise" picks the album first */
  album?: string }
/** The key a song Not in the LNV (or sent to a new row) is linked to by: its own song – never its song name's, which
 *  a song of Songs may share. */
export const caseLinkKey = (c: Pick<ReviewCase, 'id' | 'answer'>) => `s:${c.answer.song || c.id}`
/** Every song a match can be linked to: the song names of Songs, then the songs Not in the LNV and sent to a new row
 *  (where: the song list's section each is in). */
export function linkTargets(families: Family[], cases: { c: ReviewCase; where: string }[] = []): LinkTarget[] {
  const out: LinkTarget[] = families.map((f) => ({ key: familyKey(f), id: f.id, title: f.title, where: 'Songs', album: albumNameOf(f), film: value(f.main.fields['Film / album']),
    rows: [...new Set(f.groups.flatMap((g) => g.rows))], isrc: list(f.main.fields.ISRC)[0] ?? '' }))
  const seen = new Set(out.map((x) => x.key))
  for (const { c, where } of cases) {
    const key = caseLinkKey(c), r = c.muso[0]
    if (!r || seen.has(key)) continue
    seen.add(key)
    out.push({ key, id: c.id, title: c.title || value(r.fields.Title), where, album: albumText(value(r.fields['Film / album'])), film: value(r.fields['Film / album']), rows: [], isrc: list(r.fields.ISRC)[0] ?? '' })
  }
  return out
}
/** The titles of the songs it is linked to – each song's title now (its main version's), else the one saved with it. */
export function linkedTitles(l: Linked | null, targets: Pick<LinkTarget, 'key' | 'title'>[]): string[] {
  if (!l) return []
  const by = new Map(targets.map((x) => [x.key, x.title]))
  return l.songs.map((k, i) => by.get(k) || l.titles[i] || k)
}
/** Its Orginal Title in the LNV: its own song's Original (none when it is that Original itself) and each song it is
 *  linked to, each once, with " | " between them. */
export function originalTitle(own: string | null, linked: string[]): string {
  const out: string[] = []
  for (const t of [own ?? '', ...linked]) if (t.trim() && !out.some((x) => norm(x) === norm(t))) out.push(t.trim())
  return out.join(' | ')
}
/** What linking saves: for each key the songs (none – the link taken away). */
export function linkItems(keys: string[], songs: { key: string; title: string }[]): CleanDecisionIn[] {
  return keys.map((k) => songs.length
    ? { key: `versionof:${k}`, choice: 'set' as const, data: { songs: songs.map((s) => s.key), value: songs.map((s) => s.title) } }
    : { key: `versionof:${k}`, choice: null })
}

/** The card that stands for its song's Original in the LNV: the one put in Original, else the main version's LNV row
 *  (as the download takes it) – linked, its Orginal Title names only the songs it is linked to. */
export const originalGroupOf = (f: Pick<Family, 'exact' | 'groups' | 'main'>): Group | null =>
  f.exact[0] ?? f.groups.find((g) => g.recs.some((r) => r.id === f.main.id)) ?? null

/** One match of another song linked to this one: shown here as an Other version. */
export type LinkedIn = { key: string; keys: string[]; from: { id: string; title: string }; title: string; rows: number[]; r?: CaseRecord; g?: Group; x?: Solo
  /** v2.5.17: a song typed by a reviewer (its own new row) */
  t?: TypedSong
  /** where it is in its own song */
  where: string; isrc: string; film: string
  /** it is its own song's Original (a song Not in the LNV itself): its Orginal Title names only the songs linked */
  own: boolean }
/** The matches of the other songs that are linked to this one ("Linked from other songs"). */
export function linkedInto(f: Family, families: Family[], vo: Step1['version_of'], cases: { c: ReviewCase; where: string }[] = []): LinkedIn[] {
  return linkedTo(familyKey(f), f.id, families, vo, cases)
}
/** v2.5.15: the matches linked to the song of this key – a song name's (Songs) or a song's Not in the LNV
 *  (caseLinkKey): every other song name's, and (cases) each song Not in the LNV or sent to a new row, by its main
 *  recording. skip: the song name or case itself. */
export function linkedTo(me: string, skip: string | null, families: Family[], vo: Step1['version_of'], cases: { c: ReviewCase; where: string }[] = []): LinkedIn[] {
  const out: LinkedIn[] = []
  if (!vo || !Object.keys(vo).length) return out
  const has = (keys: string[]) => !!linkedOf(vo, keys)?.songs.includes(me)
  const SECTION: Record<string, string> = { exact: 'Original', version: 'Other version', not_ours: 'Not our client', deleted: 'Deleted' }
  for (const x of families) {
    if (x.id === skip) continue
    const orig = originalGroupOf(x)
    for (const g of x.groups) {
      const keys = linkKeysOfGroup(g)
      if (has(keys)) out.push({ key: `${x.id}|${g.key}`, keys, from: x, g, rows: g.rows, title: value(g.lnv.fields.Title) || value(g.recs[0]?.fields.Title),
        where: g.cls ? SECTION[g.cls] : 'To check', isrc: list(g.lnv.fields.ISRC)[0] ?? list(g.recs[0]?.fields.ISRC)[0] ?? '', film: value(g.lnv.fields['Film / album']),
        own: orig?.key === g.key })
    }
    const recs = [...x.solos.map((s) => ({ r: s.r, s })), ...(x.mainSolo && !x.mainSolo.chosen ? [{ r: x.mainSolo.r, s: x.mainSolo }] : []),
      ...x.rest.map((y) => ({ r: y.r, s: undefined as Solo | undefined }))]
    const seen = new Set<number>()
    for (const { r, s } of recs) {
      if (r.id == null || seen.has(r.id)) continue
      seen.add(r.id)
      const keys = [linkKeyOfRec(r)]
      if (has(keys)) out.push({ key: `${x.id}|m${r.id}`, keys, from: x, r, x: s, rows: [], title: value(r.fields.Title),
        where: s?.cls ? SECTION[s.cls] : s ? 'To check' : 'Beside no LNV row', isrc: list(r.fields.ISRC)[0] ?? '', film: value(r.fields['Film / album']),
        own: !orig && !!s && (s.key === x.solos.find((y) => y.cls === 'exact')?.key || s.key === x.mainSolo?.key) })
    }
    // v2.5.17: the songs typed by a reviewer into it, as Other versions (a row of their own each)
    for (const t of x.typed ?? []) {
      const keys = [typedLinkKey(t)]
      if (typedPlace(t) === 'version' && has(keys)) out.push({ key: `${x.id}|${t.key}`, keys, from: x, t, rows: [], title: t.data.title,
        where: 'Other version · added by a reviewer', isrc: list(t.record.fields.ISRC)[0] ?? '', film: t.data.album, own: false })
    }
  }
  // the songs Not in the LNV and sent to a new row: each its own Original, linked by its main recording
  for (const { c, where } of cases) {
    const r = c.muso[0]
    if (!r || r.id == null || caseLinkKey(c) === skip) continue
    const keys = [linkKeyOfRec(r)]
    if (has(keys)) out.push({ key: `c|${c.id}`, keys, from: { id: c.id, title: c.title || value(r.fields.Title) }, r, rows: [], title: value(r.fields.Title) || c.title,
      where, isrc: list(r.fields.ISRC)[0] ?? '', film: value(r.fields['Film / album']), own: true })
  }
  return out
}
