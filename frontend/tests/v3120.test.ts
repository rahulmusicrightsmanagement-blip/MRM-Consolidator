/** v3.12.0 – completed songs last, the next song after one that moved, and the counts of an album. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { doneLast, walkOf } from '../src/lib/walk'
import { albumProgress } from '../src/pages/client/albumModel'
import { iprsAlbumProgress } from '../src/pages/client/iprsAlbumModel'
import type { Family, Pending } from '../src/pages/client/Families'
import type { IprsFamily, IprsWork } from '../src/lib/api'

const NONE = { link: {}, picks: {}, titles: {}, vers: {}, cls: {}, at: {} } as unknown as Pending
const g = (key: string, chosen: boolean) => ({ key, rows: [1], recs: [], trs: [], entries: [], chosen, cls: chosen ? 'exact' : null, lnv: { fields: {} } }) as unknown as Family['groups'][number]
const fam = (title: string, checks: boolean[], more: object = {}) => ({ id: `f:${title}`, title, cases: [], main: { fields: {} }, groups: checks.map((c, i) => g(`${title}${i}`, c)),
  todo: [], exact: [], version: [], deleted: [], notOurs: [], solos: [], typed: [], out: [], rest: [], ...more }) as unknown as Family

test('song 1 saved: song 2, song 3, song 1', () => {
  assert.deepEqual(doneLast(['song 1', 'song 2', 'song 3'], (x) => x === 'song 1'), ['song 2', 'song 3', 'song 1'])
  assert.deepEqual(doneLast([1, 2, 3, 4], (x) => x < 3), [3, 4, 1, 2])
  assert.deepEqual(doneLast([1, 2], () => true), [1, 2])
})
test('the song after one that moved is the one that stood after it; what left the list is not walked', () => {
  const shown = ['b', 'c', 'a'].map((id) => ({ id }))
  assert.deepEqual(walkOf(shown, ['a', 'b', 'c']).map((x) => x.id), ['a', 'b', 'c'])
  assert.deepEqual(walkOf(shown, ['a', 'x', 'b']).map((x) => x.id), ['a', 'b'])
  assert.equal(walkOf(shown, null), shown)
})
test('an album counts songs and versions checked, added songs, not our client', () => {
  const off = (key: string, c: string, why = 'not_ours') => ({ key, why, c: { id: c } })
  const songs = [fam('A', [true, true, true]), fam('B', [true, false], { typed: [{ key: 'song:1', data: { place: 'version' } }] }),
    fam('C', [true], { notOurs: [g('n', true)], out: [off('1', 'c1'), off('2', 'c1'), off('3', 'c2', 'new')] })]
  const a = albumProgress(NONE, { id: 'a:x', name: 'X', songs }, new Set(['A']))
  assert.deepEqual([a.checked, a.songs, a.completed], [2, 3, 1])
  assert.deepEqual([a.done, a.total], [8, 9])
  assert.deepEqual([a.added, a.notOurs], [1, 2])
})
test('LNV vs IPRS: the same counts', () => {
  const f = (key: string, state: string, works: string[], typed: object[] = []) => ({ key, state, works, rows: [], total: works.length, answered: state === 'todo' ? 0 : works.length, typed }) as unknown as IprsFamily
  const works = { 1: { answer: {}, place: { to: 'not_ours' } }, 2: { answer: {}, place: { to: 'new' } }, 3: { answer: null, place: { to: 'not_ours' } } } as unknown as Record<string, IprsWork>
  const a = iprsAlbumProgress({ songs: [f('r1', 'done', ['1', '2'], [{ key: 'add:1', data: { place: 'not_ours' } }]), f('r2', 'complete', []), f('r3', 'todo', ['3'])] }, undefined, works)
  assert.deepEqual([a.checked, a.songs, a.done, a.total, a.added, a.notOurs], [2, 3, 2, 3, 1, 2])
})
