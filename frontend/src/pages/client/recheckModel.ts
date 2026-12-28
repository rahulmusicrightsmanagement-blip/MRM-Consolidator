import type { CleanDecisionIn, SharedSong } from '../../lib/api'
import { sameName } from './editModel'

/** v3.7.0: a song saved to the LNV while an Other version has the Original's ISRC – one recording has one ISRC, so each
 *  such version is checked again first: it is the Original (its title an alternative one), or it really has the same
 *  ISRC and stays. No React here: unit-tested in Node. */

/** What becomes of it: merged into the Original, its title in the Alternative work name – or kept as it is. */
export type RecheckAnswer = 'original' | 'keep'
export type RecheckRow = { key: string
  /** what "sameisrc:<key>" answers it: its LNV rows, "m<recording id>", "t<typed song>" */
  keys: string[]; label: string; kind: string; title: string; film: string; singers: string; isrcs: string[]
  /** it can be merged into the Original (a song made from one ISRC is a song of its own) */
  canMove: boolean }
export type Shared = RecheckRow & { shared: string[] }

const flat = (x: string) => x.replace(/[^0-9a-z]/gi, '').toUpperCase()
/** The Other versions with an ISRC the Original has too, and which – not the ones kept so already (v3.8.0; another ISRC
 *  shared later is asked again). The server's export.same_isrcs. */
export function sharedWith(original: string[], versions: RecheckRow[], kept: Record<string, string[]> = {}): Shared[] {
  const own = new Set(original.map(flat).filter(Boolean))
  return versions.map((v) => ({ ...v, shared: [...new Set(v.isrcs.map(flat))].filter((x) => own.has(x) && !v.keys.some((k) => kept[k]?.includes(x))) })).filter((v) => v.shared.length)
}

/** v3.8.0: the answers "it really has the same ISRC" – with the ones it was kept with before. song: its "f:<name>". */
export function keepItems(rows: { keys: string[]; title: string; shared: string[] }[], song: { key: string; title: string }, kept: Record<string, string[]> = {}): CleanDecisionIn[] {
  return rows.flatMap((r) => r.keys.map((k) => ({ key: `sameisrc:${k}`, choice: 'keep' as const, data: { value: [...new Set([...(kept[k] ?? []), ...r.shared])] },
    log: { group: `sameisrc:${r.keys[0]}`, songs: [song], text: `“${r.title}” kept in Other version with the Original’s ISRC (${r.shared.join(', ')})` } })))
}
/** The same for songs of the download's list. */
export const keepSongs = (songs: SharedSong[], kept: Record<string, string[]> = {}) => songs.flatMap((s) => keepItems(s.versions, { key: `f:${s.family}`, title: s.title }, kept))

/** An Alternative work name with these titles in it, each once and none that is the title kept. */
export function withNames(now: string, final: string, names: string[]): string {
  const has = now.split(/[;|]/).map((x) => x.trim()).filter(Boolean)
  const add = names.map((x) => x.trim()).filter((x, i, all) => x && !sameName(x, final) && !has.some((y) => sameName(x, y)) && all.findIndex((y) => sameName(x, y)) === i)
  return [now.trim(), ...add].filter(Boolean).join(' | ')
}
