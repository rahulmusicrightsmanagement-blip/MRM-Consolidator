import type { IprsFamily } from '../../lib/api'
import type { Status } from './Families'
import { albumText, groupAlbums } from './albumModel'
import { typedOpen } from './addSongModel'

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

/** How far an album is: its songs' IPRS works together – Completed once each of its songs is. */
export function iprsAlbumProgress(a: Pick<IprsAlbum, 'songs'>, isToday: (f: IprsFamily) => boolean = () => false) {
  const t = { songs: a.songs.length, rows: 0, total: 0, done: 0, left: 0, added: 0, completed: 0, today: 0 }
  let open = 0, idle = 0
  for (const f of a.songs) {
    t.rows += f.rows.length; t.total += f.total; t.done += f.answered; t.left += f.total - f.answered + typedOpen(f.typed ?? []); t.added += (f.typed ?? []).length
    if (f.state === 'complete') { t.completed += 1; if (isToday(f)) t.today += 1 }
    if (f.state === 'todo') idle += 1
    if (f.state === 'todo' || f.state === 'part') open += 1
  }
  const status: Status = t.completed === t.songs ? 'complete' : !open ? 'done' : idle === t.songs ? 'todo' : 'part'
  return { ...t, status }
}
