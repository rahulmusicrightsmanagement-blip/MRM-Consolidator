/** v2.6.0: who works on which song – the rules, without React (unit-tested in Node). */

export type SongHold = { key: string; title: string }
/** One song somebody has open. */
export type WorkerT = { song: string; title: string; user: number; name: string; since: string; me: boolean }
/** A song saved by another page: the number of that save. */
export type ChangedT = { song: string; rev: number; by: string }
/** An answer the server did not write: the song is somebody's now, was changed since this page loaded it – or a file was replaced. */
export type BlockedT = { song: string; title: string; by: string; why: 'working' | 'changed' | 'files' }

/** The server keeps 200 characters of a song's key. */
export const songKey = (k: string) => k.slice(0, 200)
/** The songs other people have open: {song key: who}. */
export const othersOf = (now: WorkerT[]) => new Map(now.filter((x) => !x.me).map((x) => [x.song, x]))
/** The songs saved by another page since this one loaded (rev). */
export const newerOf = (changed: ChangedT[], rev: number | undefined) => new Map(changed.filter((c) => rev !== undefined && c.rev > rev).map((c) => [c.song, c]))
/** The songs a page holds, each once: the open one first, then those with answers not saved yet. */
export const holdsFor = (...songs: (SongHold | null | undefined)[]): SongHold[] =>
  songs.filter((s): s is SongHold => !!s && !!s.key && s.key !== 'other').map((s) => ({ key: songKey(s.key), title: s.title }))
    .filter((s, i, all) => all.findIndex((x) => x.key === s.key) === i)

/** The next item in that direction nobody else has open – the direct neighbour's index when all of them are taken. */
export function nextFree<T>(items: T[], at: number, dir: number, taken: (x: T) => boolean): number {
  for (let i = at + dir; i >= 0 && i < items.length; i += dir) if (!taken(items[i])) return i
  const i = at + dir
  return i >= 0 && i < items.length ? i : at
}

/** The item a list opens at when none is picked: its first free one – and that one again while the list is the same
 *  (a song somebody leaves further up must not pull the screen there). last: where this is remembered. */
export function firstFree<T extends { id: string }>(items: T[], list: string, taken: (x: T) => boolean, last: { current: { list: string; id: string } }): T | null {
  const was = last.current.list === list ? items.find((x) => x.id === last.current.id && !taken(x)) : undefined
  const x = was ?? items.find((y) => !taken(y)) ?? items[0] ?? null
  last.current = { list, id: x?.id ?? '' }
  return x
}
/** Step 3's songs for the server: a work of a report (its number), or a song's LNV row ("M12"). */
export const workKey = (run: number, work: string) => `r${run}:${work}`

/** [[what they share, the ones that do]], in the order they come. */
export function grouped<T, K>(xs: T[], by: (x: T) => K): [K, T[]][] {
  const out = new Map<K, T[]>()
  for (const x of xs) out.set(by(x), [...(out.get(by(x)) ?? []), x])
  return [...out]
}

const list = (xs: string[]) => xs.length > 3 ? `${xs.slice(0, 3).join(', ')} and ${xs.length - 3} more` : xs.join(', ')
/** What was not saved and why, in one sentence or two. */
export function blockedText(blocked: BlockedT[]): string {
  if (blocked.some((b) => b.why === 'files')) return 'Not saved: a file of this client was replaced since you opened the page. The songs are loaded again – check them once more.'
  const of = (why: BlockedT['why']) => grouped(blocked.filter((b) => b.why === why), (b) => b.by)
    .map(([by, bs]) => [by || 'Somebody', list(bs.map((b) => b.title ? `“${b.title}”` : 'this song'))] as const)
  return [...of('working').map(([by, songs]) => `${by} is working on ${songs} – your change there was not saved. Check it after they finish.`),
    ...of('changed').map(([by, songs]) => `${by} changed ${songs} after you opened it – your change there was not saved. Their answers are on screen now.`)].join(' ')
}
