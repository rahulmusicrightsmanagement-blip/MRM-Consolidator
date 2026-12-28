import type { TypedData, TypedPlace } from '../../types'
import { list } from './Block'
import { typedField, typedPatch } from './addSongModel'
import type { WebResult } from './webModel'

/** v3.6.0 – "Create new metadata": one ISRC of a cell that has several becomes a song of its own. What its form opens
 *  with: the song's details, and over them what the web says of that very ISRC. No React here: unit-tested in Node. */

/** Where the ISRC is taken from. had: every ISRC the cell shows. */
export type SplitSrc = { had: string[]; title: string } & ({ kind: 'lnv'; rows: number[] } | { kind: 'muso'; id: number })
export type Split = SplitSrc & { isrc: string }

export const PLACES: { id: TypedPlace; label: string; hint: string }[] = [
  { id: 'original', label: 'Original', hint: 'A song of its own: a new row in the LNV, its own Original' },
  { id: 'version', label: 'Other version', hint: 'A new row in the LNV, an Other version of this song' },
  { id: 'not_ours', label: 'Not our client', hint: 'No row in the LNV – listed on the “Not our client” sheet' },
  { id: 'deleted', label: 'Delete', hint: 'No row in the LNV' },
  { id: 'check', label: 'Check details later', hint: 'Kept in To check, to answer when its details are checked' },
]

/** The details shown on screen (values typed or picked among them) over the row's own: a blank changes nothing; the
 *  ISRC and link are the old recording's. */
export const overlay = (t: TypedData, shown: Record<string, string[]>): TypedData =>
  Object.entries(shown).reduce((d, [fl, v]) => fl === 'ISRC' || fl === 'Link' || !v.length ? d : typedPatch(d, fl, v), t)

/** What the web says of the ISRC itself (never what was only found by a like title), by the form's fields. */
export function webValues(r: WebResult | null): Record<string, string[]> {
  if (!r?.found) return {}
  const of = (label: string) => r.fields.find((f) => f.label === label)?.values.find((v) => v.exact)?.text ?? ''
  const date = of('Release date'), year = date.match(/(?:^|-)((?:18|19|20)\d{2})(?:-|$)/)?.[1] ?? ''
  const out: Record<string, string[]> = {
    Title: list(of('Title')), 'Film / album': list(of('Film / album')), Singer: of('Artists').split(',').map((x) => x.trim()).filter(Boolean),
    'Release date': /^\d{2}-\d{2}-\d{4}$/.test(date) ? [date] : [], Year: list(year), Duration: list(of('Duration')),
    Link: r.links.filter((l) => l.exact && !/musicbrainz\.org/i.test(l.url)).map((l) => l.url),
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v.length))
}
export const applyValues = (t: TypedData, vals: Record<string, string[]>): TypedData => Object.entries(vals).reduce((d, [fl, v]) => typedPatch(d, fl, v), t)

const same = (a: string[], b: string[]) => a.join('|').toLowerCase() === b.join('|').toLowerCase()
/** The fields where the web and the song differ: both values, and which one the form has now. */
export const differing = (t: TypedData, song: TypedData, web: Record<string, string[]>) => Object.entries(web).filter(([fl]) => fl !== 'Link').flatMap(([fl, v]) => {
  const s = typedField(song, fl), now = typedField(t, fl)
  return !s.length || same(s, v) ? [] : [{ fl, song: s, web: v, at: same(now, v) ? 'web' as const : same(now, s) ? 'song' as const : null }]
})

/** The ISRCs made a song of their own, among these typed songs. */
export const movedIsrcs = (typed: { data: TypedData }[]) => new Set(typed.flatMap((t) => t.data.split ? [t.data.split.isrc] : []))
