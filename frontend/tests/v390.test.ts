/** v3.9.0 – Album wise: grouping, status, and copying across the songs of an album. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { albumKey, albumNameOf, albumPlan, albumProgress, albumsOf, albumText, changeKey, destKey, NO_ALBUM, planSize, quickPick, toPaste } from '../src/pages/client/albumModel'
import type { CopySong } from '../src/pages/client/albumModel'
import type { CopyCol } from '../src/pages/client/copyModel'
import type { Family, Pending } from '../src/pages/client/Families'

const NONE = { picks: {}, ticks: {}, titles: {}, versions: {}, classes: {}, kinds: {}, rows: {}, tags: {} } as unknown as Pending
let id = 0
/** A song name: its main recording's film, its LNV row's film. */
const fam = (title: string, muso: string, lnv?: string, more: Partial<Family> = {}): Family => {
  const main = { id: ++id, fields: { Title: title, 'Film / album': muso } }
  const g = lnv === undefined ? [] : [{ key: `g${id}`, rows: [id], recs: [main], trs: [main], entries: [], lnv: { fields: { Title: title, 'Film / album': lnv } }, cls: null, chosen: false }]
  return { id: `f:${title}`, title, cases: [], main, groups: g, todo: g, exact: [], version: [], deleted: [], notOurs: [], solos: [], typed: [], out: [], rest: [], ...more } as unknown as Family
}
const col = (key: string, values: Record<string, string[]>, o: Partial<CopyCol> = {}): CopyCol => ({ key, label: key, tone: 'version', values, can: () => true, ...o })
const songs: CopySong[] = [
  { id: 's1', title: 'One', cols: [col('o', { Language: ['Hindi'], Composer: ['A'] }, { orig: true }), col('v', { Language: ['Tamil'], Composer: ['A'] })] },
  { id: 's2', title: 'Two', cols: [col('o', { Language: [], Composer: ['B'] }, { orig: true }), col('v', { Language: ['Hindi'], Composer: ['C'] }, { can: (f) => f !== 'Composer' }), col('r', {}, { can: undefined })] },
]
const all = quickPick(songs, 'all', new Set(), null)
const base = { songs, dest: all, values: { Language: ['Hindi'], Composer: [] as string[] }, blanks: false, off: new Set<string>(), from: null }

test('an album is one however it is written; the LNV’s name goes before Muso’s', () => {
  assert.equal(albumText('Aksar 2 (Original Motion Picture Soundtrack)'), 'Aksar 2')
  assert.equal(albumText('N/A'), '')
  assert.equal(albumKey('Aashiqui-2'), albumKey('AASHIQUI 2'))
  assert.equal(albumNameOf(fam('X', 'Muso film', 'LNV film')), 'LNV film')
  assert.equal(albumNameOf(fam('X', 'Muso film', '')), 'Muso film')
})
test('every song is in exactly one album; songs with no film together', () => {
  const fs = [fam('B', '3G (Original Motion Picture Soundtrack)', '3G'), fam('A', '3g'), fam('C', ''), fam('D', 'NA'), fam('E', 'Other', 'Other')]
  const as = albumsOf(fs)
  assert.deepEqual(as.map((a) => [a.name.toLowerCase(), a.songs.map((s) => s.title)]), [['3g', ['A', 'B']], [NO_ALBUM.toLowerCase(), ['C', 'D']], ['other', ['E']]])
  assert.equal(new Set(as.flatMap((a) => a.songs)).size, fs.length)
})
test('names in Hindi and names that are only signs stay apart from no album', () => {
  assert.notEqual(albumKey('आशिक़ी'), '')
  assert.equal(albumsOf([fam('A', 'आशिक़ी'), fam('B', 'सनम')]).length, 2)
})
test('an album is Not checked, Partly checked, Checked, then Completed', () => {
  const open = fam('A', 'X', 'X')
  const g = { ...fam('B', 'X', 'X').groups[0], cls: 'exact', chosen: true } as Family['groups'][number]
  const done = fam('B', 'X', 'X', { groups: [g], todo: [], exact: [g] })
  const at = (fs: Family[], c: string[] = []) => albumProgress(NONE, { id: 'a:x', name: 'X', songs: fs }, new Set(c))
  assert.equal(at([open]).status, 'todo')
  assert.equal(at([open, done]).status, 'part')
  assert.equal(at([done]).status, 'done')
  assert.deepEqual([at([open, done]).songs, at([open, done]).versions, at([open, done]).left], [2, 2, 1])
})
test('the plan: only what differs, no blank over a value unless asked, a field a row cannot take is left', () => {
  const p = albumPlan({ ...base, fields: ['Language', 'Composer'] })
  assert.deepEqual(p.changes.map((c) => c.key), [changeKey('s1', 'v', 'Language'), changeKey('s2', 'o', 'Language')])
  assert.deepEqual([p.same, p.blank, p.cannot], [2, 3, 1])
  const b = albumPlan({ ...base, fields: ['Composer'], blanks: true })
  assert.deepEqual(b.changes.map((c) => [c.song.id, c.col.key, c.after]), [['s1', 'o', []], ['s1', 'v', []], ['s2', 'o', []]])
})
test('the version copied from is never pasted into, ticked or not; what is not ticked never changes', () => {
  const from = destKey('s1', 'v')
  const p = albumPlan({ ...base, values: { Language: ['Tamil'] }, fields: ['Language'], from })
  assert.ok(!p.changes.some((c) => destKey(c.song.id, c.col.key) === from))
  assert.equal(albumPlan({ ...base, fields: ['Language'], dest: new Set() }).changes.length, 0)
  assert.ok(!quickPick(songs, 'all', new Set(), from).has(from))
})
test('a change left out is counted nowhere and not saved', () => {
  const p = albumPlan({ ...base, fields: ['Language'], off: new Set([changeKey('s1', 'v', 'Language')]) })
  assert.deepEqual(planSize(p), { songs: 1, versions: 1, fields: 1, values: 1 })
  assert.deepEqual([...toPaste(p)].map(([s, m]) => [s, [...m]]), [['s2', [['o', { Language: ['Hindi'] }]]]])
})
test('quick picks: all, Originals, every version of the songs ticked, by hand', () => {
  assert.equal(all.size, 4)
  assert.deepEqual([...quickPick(songs, 'original', new Set(), null)], [destKey('s1', 'o'), destKey('s2', 'o')])
  assert.deepEqual([...quickPick(songs, 'versions', new Set([destKey('s2', 'v')]), null)], [destKey('s2', 'o'), destKey('s2', 'v')])
  assert.deepEqual([...quickPick(songs, 'custom', new Set(['x']), null)], ['x'])
})
