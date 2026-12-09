// v2.5.13: a song name whose every match was answered "not this one" (sent to a new row, mapped onto another song)
// stays in Songs – all checked, to preview and complete; a recording mapped onto another song is checked there as an
// Other version; a version given a row of its own is checked as one at once; Put back takes all of it back.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CaseRecord, MovedOut, ReviewCase, Step1 } from '../src/types'
import { NO_PENDING, checkedIn, familiesOf, newRowItems, outRows, progressOf, putBackItems } from '../src/pages/client/Families'
import { mapClassItems, mappedClassKeys } from '../src/pages/client/matchModel'

const rec = (f: Record<string, string | string[]>, x: Partial<CaseRecord> = {}): CaseRecord => ({ src: 'Muso', ref: 'r', fields: f, ...x } as CaseRecord)
const lnv = (n: number, f: Record<string, string | string[]>, level: 'exact' | 'possible' = 'possible'): CaseRecord =>
  rec(f, { src: 'LNV', ref: `Row ${n}`, row: n, check: { writers: 'same', publisher: 'same', level } })
const step = (cases: ReviewCase[]) => ({ source: 'Muso', cases, picks: {}, titles: {}, lnv_only: [], typed: [] } as unknown as Step1)
let id = 900

/** "Aawari" – its one match (LNV row 104) sent to a new row by the reviewer. */
function sent(): ReviewCase {
  const main = rec({ Title: 'Aawari', ISRC: ['INAA20000001'] }, { id: ++id, in: true, part: 'original' })
  return { id: 'missing:INAA20000001', kind: 'missing', title: 'Aawari', why: '', family: 'avari', merge: null, muso: [main], lnv: [], in_lnv: [],
    was: [lnv(104, { Title: 'Aawari' }, 'exact')], answer: { song: 'S', choice: 'add', rows: [], by: 'you' }, done: true, new_row: null, updates: [] } as unknown as ReviewCase
}
/** "Aawari" with a version the LNV has (row 105, the Reprise) – still in the match. */
function withVersion(): ReviewCase {
  const main = rec({ Title: 'Aawari', ISRC: ['INAA20000001'] }, { id: ++id, in: true, part: 'original' })
  const rep = rec({ Title: 'Aawari - Reprise', ISRC: ['INAA20000002'] }, { id: ++id, in: true, part: 'version', version: 'Reprise', lnv_row: 105 })
  return { id: 'A', kind: 'check', title: 'Aawari', why: '', family: 'avari', merge: null, muso: [main, rep],
    lnv: [lnv(104, { Title: 'Aawari', ISRC: ['INAA20000001'] }, 'exact')],
    in_lnv: [{ key: 'version:R', type: 'Reprise', row: 105, muso: rep, lnv: lnv(105, { Title: 'Aawari (Reprise)', ISRC: ['INAA20000002'] }), isrc: true, album: true, year: true, answer: null }],
    answer: { song: 'A', choice: 'same', rows: [104], by: 'app' }, done: true, auto: true, new_row: null, updates: [] } as unknown as ReviewCase
}
const movedOf = (r: CaseRecord): MovedOut => ({ id: r.id!, family: 'avari', title: 'Aawari', to_title: 'Tere Bin', row: 7, level: 'possible', muso: r,
  lnv: [lnv(105, { Title: 'Aawari (Reprise)' })] } as MovedOut)

test('the last match sent to a new row: the song stays, all checked – it can be previewed and completed', () => {
  const c = sent()
  const fs = familiesOf([c])
  assert.equal(fs.length, 1)
  const f = fs[0]
  assert.deepEqual([f.id, f.title, f.cases.length, f.groups.length, f.solos.length, f.out.map((o) => [o.why, o.rows])], ['f:avari', 'Aawari', 0, 0, 0, [['new', [104]]]])
  assert.deepEqual(progressOf(NO_PENDING, f), { total: 1, left: 0, done: 1, status: 'done' })
  assert.equal(progressOf(NO_PENDING, f, ['avari']).status, 'complete')
  assert.equal(checkedIn(NO_PENDING, f), 0)   // (counted apart: Not a match)
  // the preview: its new row, once
  assert.deepEqual(outRows(f.out).map((x) => [x.r.fields.Title, x.note]), [['Aawari', 'Not a match – a new row of its own']])
  // Put back: the song is a match to check again
  const back = putBackItems(f.out[0], step([c]))
  assert.ok(back.length > 0 && back.every((x) => x.choice === null && x.key.endsWith(':S')), JSON.stringify(back))
})

test('the last match mapped onto another song: the song stays with it, Mapped to … – deleted whole, it leaves Songs', () => {
  assert.deepEqual(familiesOf([{ ...sent(), answer: { song: 'S', choice: 'deleted', rows: [], by: 'you' } } as ReviewCase]), [])
  const r = rec({ Title: 'Aawari - Reprise', ISRC: ['INAA20000002'] }, { id: ++id, in: true, part: 'version', version: 'Reprise', lnv_row: 105 })
  const f = familiesOf([], [], [movedOf(r)])[0]
  assert.deepEqual([f.id, f.title, f.out.map((o) => [o.why, o.text])], ['f:avari', 'Aawari', [['mapped', 'Mapped to “Tere Bin” (LNV row 7)']]])
  assert.deepEqual(progressOf(NO_PENDING, f).status, 'done')
  assert.deepEqual(outRows(f.out), [])   // no row of this song: it is a version of the other one
  // Put back: the mapping and the section it was checked in there
  assert.deepEqual(putBackItems(f.out[0], step([])).map((x) => [x.key, x.choice]), [[`map:${r.id}`, null], ['class:105', null], [`class:m${r.id}`, null]])
})

test('a song name with other matches left: no second card – the answered match is under Not a match', () => {
  const a = withVersion(), c = sent()
  const fs = familiesOf([a, c])
  assert.equal(fs.length, 1)
  assert.deepEqual([fs[0].groups.map((g) => g.rows[0]), fs[0].out.map((o) => o.why)], [[104, 105], ['new']])
  assert.equal(progressOf(NO_PENDING, fs[0]).status, 'part')
})

test('mapped: checked where it goes – its own LNV row (a version the LNV has), else beside no LNV row', () => {
  const r1 = rec({ Title: 'Aawari - Reprise' }, { id: 41, version: 'Reprise', lnv_row: 105 })
  const r2 = rec({ Title: 'Aawari (Lofi Mix)' }, { id: 42, version: 'Lofi' })
  assert.deepEqual(mappedClassKeys(r1), ['class:105', 'class:m41'])
  assert.deepEqual(mappedClassKeys(r2), ['class:m42'])
  const items = mapClassItems([r1, r2], 1000)
  assert.deepEqual(items.map((x) => [x.key, x.choice, x.data.type]), [['class:105', 'version', 'Reprise'], ['class:m41', 'version', 'Reprise'], ['class:m42', 'version', 'Lofi']])
  assert.ok(items[0].data.at < items[2].data.at)
})

test('a version given a row of its own is checked as an Other version at once; Put back unchecks it', () => {
  const a = withVersion(), d = step([a])
  const f = familiesOf([a])[0]
  const g = f.groups.find((x) => x.rows[0] === 105)!
  const { items, songs } = newRowItems(g, d)
  const rep = a.muso[1]
  assert.equal(songs, 0)
  assert.deepEqual(items.map((x) => [x.key, x.choice, x.data?.type]), [['version:R', 'none', undefined], [`class:m${rep.id}`, 'version', 'Reprise']])
  // saved: the version is out (its LNV row not it) and its recording – beside no LNV row now – is checked in Other version
  const a2 = { ...a, muso: [a.muso[0], { ...rep, lnv_row: null }], in_lnv: [{ ...a.in_lnv![0], answer: 'none' as const }] } as ReviewCase
  const f2 = familiesOf([a2], [], [], { [`class:m${rep.id}`]: 'version' })[0]
  assert.deepEqual([f2.solos.map((x) => [x.r.id, x.cls]), f2.out.map((o) => o.why)], [[[rep.id, 'version']], ['off']])
  assert.equal(progressOf(NO_PENDING, f2).left, 1)   // only row 104 is left to check – not the version again
  assert.deepEqual(putBackItems(f2.out[0], step([a2])).map((x) => [x.key, x.choice]), [['version:R', null], [`class:m${rep.id}`, null]])
})
