/** v3.11.0 – Album wise in LNV vs IPRS: grouping, status, and what a paste across songs saves. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { iprsAlbumProgress, iprsAlbumsOf } from '../src/pages/client/iprsAlbumModel'
import { copyColsOf, copyItems, copyPeople } from '../src/pages/client/IprsReview'
import type { IprsFamily } from '../src/lib/api'

const row = (r: number, o: object = {}) => ({ row: r, title: `T${r}`, alt_title: '', movie: '', alt_movie: '', isrcs: [], isrc_cell: '', iswc: '', track: '', language: 'Hindi', type_of_work: 'Film Song', work_type: '', duration: '',
  composers: [{ name: 'A', ipi: '111', role: 'C', perf: null }], authors: [], publishers: [], singers: [], codes: [], works: [], ...o })
const fam = (key: number, album: string, state = 'todo', o: object = {}) => ({ key: `r${key}`, title: `S${key}`, album, head: key, rows: [row(key), row(key + 1, { track: 'Remix' })], works: ['1', '2'],
  total: 2, answered: state === 'todo' ? 0 : state === 'part' ? 1 : 2, state, ...o }) as unknown as IprsFamily

test('songs by album, each once; none lost', () => {
  const a = iprsAlbumsOf([fam(2, '3G (Original Motion Picture Soundtrack)'), fam(10, '3g'), fam(20, ''), fam(30, 'Other')])
  assert.deepEqual(a.map((x) => x.songs.length), [2, 1, 1])
  assert.equal(a[1].id, 'a:')
})
test('status of an album', () => {
  const s = (...st: string[]) => iprsAlbumProgress({ songs: st.map((x, i) => fam(i * 5, 'X', x)) }).status
  assert.deepEqual([s('todo', 'todo'), s('todo', 'done'), s('part'), s('done', 'complete'), s('complete', 'complete')], ['todo', 'part', 'part', 'done', 'complete'])
})
test('one Original a song; the new fields are there', () => {
  const c = copyColsOf(fam(2, 'X'))
  assert.deepEqual(c.map((x) => [x.key, x.orig, x.kind]), [['r2', true, 'Original'], ['r3', false, 'Remix']])
  assert.deepEqual(c[0].values['Type of Work'], ['Film Song'])
})
test('names pasted bring their CAE / IPI – never the one of the name that was there', () => {
  const f = fam(2, 'X')
  assert.deepEqual(copyPeople(f, 'r2', 'Composer'), [{ name: 'A', ipi: '111' }])
  const { items } = copyItems(f, 'r3', { Composer: ['B', 'C'], 'Work type': ['Vocals'] }, (_, x) => (x === 'B' ? '222' : ''), 'copied', 'album:r2')
  assert.deepEqual(items.map((x) => [x.key, x.data, x.song, x.log?.group]), [['e:r3:composers', { v: ['B', 'C'], ipi: ['222', ''] }, 'r2', 'album:r2'], ['e:r3:work_type', { v: ['Vocals'] }, 'r2', 'album:r2']])
})
