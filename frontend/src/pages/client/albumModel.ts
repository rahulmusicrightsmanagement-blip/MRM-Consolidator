import type { CopyCol } from './copyModel'
import { sameValues } from './copyModel'
import { list } from './Block'
import { NEVER_BLANK, filmCore } from './editModel'
import { groupsIn, openOf, progressOf } from './Families'
import type { Family, Pending, Status } from './Families'

/** v3.9.0 – "Album wise": the song names of Songs grouped by film / album, and copying (or typing) details across the
 *  songs of one album. No React here: unit-tested in Node. */

export type Album = { id: string; name: string; songs: Family[] }
export const NO_ALBUM = 'No film / album'
/** What stands for a film / album nobody wrote. */
const BLANK = /^(n\s*\/?\s*a|na|none|null|unknown|-+|–|—)$/i
const first = (v: unknown) => (list(v as string)[0] ?? '').split(/[;|]/)[0].trim()
/** A film / album name as the list shows it: "Aksar 2 (Original Motion Picture Soundtrack)" is "Aksar 2" – '' for none. */
export const albumText = (t: string) => { const x = filmCore(t.trim()); return !x || BLANK.test(x) ? '' : x }
/** The same album, however it is written: case, spaces and punctuation aside. */
export const albumKey = (name: string) => name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** The album of a song name: the one of its main version's LNV row (the LNV is the master), else the main version's own,
 *  else the first of its LNV rows that has one. As the files have it – a value picked while reviewing never moves a song
 *  to another album under the reviewer's hands. */
export function albumNameOf(f: Pick<Family, 'groups' | 'main'>): string {
  const mine = f.groups.filter((g) => g.recs.some((r) => r.id != null && r.id === f.main?.id))
  for (const v of [...mine.map((g) => g.lnv.fields['Film / album']), f.main?.fields['Film / album'], ...f.groups.map((g) => g.lnv.fields['Film / album'])]) {
    const x = albumText(first(v))
    if (x) return x
  }
  return ''
}
/** Every album with its songs A – Z; the songs without one together. An album has the name most of its songs write. */
export const albumsOf = (families: Family[]): Album[] => groupAlbums(families, albumNameOf)
/** v3.11.0: the same for the songs of LNV vs IPRS. */
export function groupAlbums<F extends { title: string }>(families: F[], nameOf: (f: F) => string): { id: string; name: string; songs: F[] }[] {
  const by = new Map<string, { names: Map<string, number>; songs: F[] }>()
  for (const f of families) {
    const name = nameOf(f), k = albumKey(name)
    const a = by.get(k) ?? { names: new Map<string, number>(), songs: [] as F[] }
    a.names.set(name, (a.names.get(name) ?? 0) + 1)
    a.songs.push(f)
    by.set(k, a)
  }
  return [...by].map(([k, a]) => ({ id: `a:${k}`, name: [...a.names].sort((x, y) => y[1] - x[1])[0][0] || NO_ALBUM,
    songs: [...a.songs].sort((x, y) => x.title.localeCompare(y.title)) }))
}

/** v3.12.0: a song's rows and recordings marked Not our client – with its songs answered so as a whole. */
export const notOursIn = (p: Pending, f: Family) => openOf(p, f).notOurs + new Set(f.out.filter((o) => o.why === 'not_ours').map((o) => o.c?.id ?? o.key)).size
/** How far an album is: its songs' matches together – Completed once each of its songs is. */
export function albumProgress(p: Pending, a: Album, completed: ReadonlySet<string>, isToday: (f: Family) => boolean = () => false) {
  const t = { total: 0, left: 0, done: 0, songs: a.songs.length, completed: 0, checked: 0, today: 0, versions: 0, added: 0, todo: 0, exact: 0, version: 0, deleted: 0, notOurs: 0 }
  for (const f of a.songs) {
    const x = progressOf(p, f, completed), o = openOf(p, f)
    t.total += x.total; t.left += x.left; t.done += x.done; if (!x.left) t.checked += 1
    if (x.status === 'complete') { t.completed += 1; if (isToday(f)) t.today += 1 }
    t.versions += groupsIn(f).length + f.solos.length; t.added += f.typed.length
    t.todo += o.todo; t.exact += o.exact; t.version += o.version; t.deleted += o.deleted; t.notOurs += notOursIn(p, f)
  }
  const status: Status = !t.left ? (t.completed === t.songs ? 'complete' : 'done') : t.left === t.total ? 'todo' : 'part'
  return { ...t, status }
}

/* ---------- details copied (or typed) across the songs of an album ---------- */

/** The fields an album's songs share – what "Bulk edit" offers. */
export const BULK_FIELDS = ['Language', 'Composer', 'Lyricist', 'Publisher', 'Work type', 'Type of Work']
/** A song's own: two songs seldom share them – never ticked by "All". */
export const OWN_FIELDS = new Set(['Title', 'Alternate title', 'ISRC', 'ISWC', 'Link', 'Duration'])

/** A song as the album's Copy details shows it: its Original and versions. */
export type CopySong = { id: string; title: string; cols: CopyCol[] }
export const destKey = (song: string, col: string) => `${song}\u0000${col}`
export const changeKey = (song: string, col: string, field: string) => `${destKey(song, col)}\u0000${field}`

/** One line of the preview; off: taken out of the preview by the reviewer. */
export type AlbumChange = { key: string; song: CopySong; col: CopyCol; field: string; before: string[]; after: string[]; off: boolean }
export type AlbumPlan = {
  changes: AlbumChange[]
  /** left alone: the value is there already · the source is empty · the row cannot take the field */
  same: number; blank: number; cannot: number
}
/** What changes: each field ticked, in each version ticked. An empty value never goes over another unless blanks is on.
 *  blankOk (v3.11.1): the fields blanked by hand – those do. A title or an ISRC is never emptied.
 *  from: the version copied from – never pasted into, also when it is ticked. */
export function albumPlan({ songs, dest, fields, values, blanks, blankOk, off, from }: {
  songs: CopySong[]; dest: ReadonlySet<string>; fields: string[]; values: Record<string, string[]>; blanks: boolean; blankOk?: ReadonlySet<string>; off: ReadonlySet<string>; from: string | null
}): AlbumPlan {
  const out: AlbumPlan = { changes: [], same: 0, blank: 0, cannot: 0 }
  for (const song of songs) for (const col of song.cols) {
    const k = destKey(song.id, col.key)
    if (k === from || !dest.has(k)) continue
    for (const field of fields) {
      const before = col.values[field] ?? [], after = values[field] ?? []
      if (!col.can?.(field)) out.cannot += 1
      else if (sameValues(before, after)) out.same += 1
      else if (!after.length && (NEVER_BLANK.has(field) || !blanks && !blankOk?.has(field))) out.blank += 1
      else { const key = changeKey(song.id, col.key, field); out.changes.push({ key, song, col, field, before, after, off: off.has(key) }) }
    }
  }
  return out
}
/** The changes really saved, by song and version: [[song, [[version's key, {field: value}]]]]. */
export function toPaste(plan: AlbumPlan) {
  const out = new Map<string, Map<string, Record<string, string[]>>>()
  for (const c of plan.changes) if (!c.off) {
    const song = out.get(c.song.id) ?? new Map<string, Record<string, string[]>>()
    song.set(c.col.key, { ...song.get(c.col.key), [c.field]: c.after })
    out.set(c.song.id, song)
  }
  return out
}
/** How much is saved: songs, versions, fields, values. */
export function planSize(plan: AlbumPlan) {
  const on = plan.changes.filter((c) => !c.off)
  return { songs: new Set(on.map((c) => c.song.id)).size, versions: new Set(on.map((c) => destKey(c.song.id, c.col.key))).size, fields: new Set(on.map((c) => c.field)).size, values: on.length }
}

export type Quick = 'all' | 'original' | 'versions' | 'custom'
/** A quick choice: every version of every song · the Originals · every version of the songs picked · as picked by hand. */
export function quickPick(songs: CopySong[], how: Quick, now: ReadonlySet<string>, from: string | null): Set<string> {
  if (how === 'custom') return new Set(now)
  const out = new Set<string>()
  for (const s of songs) {
    const picked = s.cols.some((c) => now.has(destKey(s.id, c.key)))
    for (const c of s.cols) {
      const k = destKey(s.id, c.key)
      if (k !== from && c.can && (how === 'all' || (how === 'original' ? c.orig : picked))) out.add(k)
    }
  }
  return out
}
