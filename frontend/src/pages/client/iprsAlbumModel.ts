import type { IprsFamily, IprsWork } from '../../lib/api'
import type { Status } from './Families'
import { albumText, groupAlbums } from './albumModel'
import { typedIn, typedOpen } from './addSongModel'

/** v3.11.0 – "Album wise" in LNV vs IPRS: the LNV's songs with IPRS works, by film / album. No React here: unit-tested in Node. */

export type IprsAlbum = { id: string; name: string; songs: IprsFamily[] }

/** The film / album of a song: its Original row's, else the first of its other rows that has one. */
export function iprsAlbumName(f: Pick<IprsFamily, 'album' | 'rows'>): string {
  for (const v of [f.album, ...f.rows.map((r) => r.movie)]) {
    const x = albumText((v ?? '').split(/[;|]/)[0])
    if (x) return x
  }
  return ''
}
export const iprsAlbumsOf = (songs: IprsFamily[]): IprsAlbum[] => groupAlbums(songs, iprsAlbumName)

/** v3.12.0: a song's IPRS works – and songs added to it – marked Not our client. */
export const iprsNotOurs = (f: IprsFamily, works: Record<string, IprsWork>) => f.works.filter((no) => works[no]?.answer && works[no].place?.to === 'not_ours').length + typedIn(f.typed ?? [], 'not_ours').length
/** How far an album is: its songs' IPRS works together – Completed once each of its songs is. */
export function iprsAlbumProgress(a: Pick<IprsAlbum, 'songs'>, isToday: (f: IprsFamily) => boolean = () => false, works: Record<string, IprsWork> = {}) {
  const t = { songs: a.songs.length, rows: 0, total: 0, done: 0, left: 0, added: 0, completed: 0, checked: 0, today: 0, notOurs: 0 }
  let open = 0, idle = 0
  for (const f of a.songs) {
    t.rows += f.rows.length; t.total += f.total; t.done += f.answered; t.left += f.total - f.answered + typedOpen(f.typed ?? []); t.added += (f.typed ?? []).length
    t.notOurs += iprsNotOurs(f, works)
    if (f.state === 'done' || f.state === 'complete') t.checked += 1
    if (f.state === 'complete') { t.completed += 1; if (isToday(f)) t.today += 1 }
    if (f.state === 'todo') idle += 1
    if (f.state === 'todo' || f.state === 'part') open += 1
  }
  const status: Status = t.completed === t.songs ? 'complete' : !open ? 'done' : idle === t.songs ? 'todo' : 'part'
  return { ...t, status }
}
