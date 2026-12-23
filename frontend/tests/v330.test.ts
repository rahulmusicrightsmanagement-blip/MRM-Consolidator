/** v3.3.0 – "Match on" orders a song's matches (beside Copy details) instead of filtering the song list; the
 *  "Not our client" section (a class of its own, out of the LNV like Deleted). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CaseRecord, ReviewCase } from '../src/types'
import { familiesOf, openOf, NO_PENDING } from '../src/pages/client/Families'
import { CLASSES, CLASS_NAME, isFactFilter, isOut, matchCount, orderByMatch, savedClass } from '../src/pages/client/matchModel'

const rec = (f: Record<string, string | string[]>, x: Partial<CaseRecord> = {}): CaseRecord => ({ src: 'Muso', ref: 'r', fields: f, ...x } as CaseRecord)
const A = rec({ Title: 'Song A', ISRC: ['INAA10000001'], 'Film / album': 'Film A' })
// sa3, sa4 share A's ISRC; sa1, sa2, sa5 share its title; sa6 shares nothing
const sa = (n: number, f: Record<string, string | string[]>) => ({ n, r: rec(f) })
const VARS = [
  sa(1, { Title: 'Song A', ISRC: ['INAA10000011'] }), sa(2, { Title: 'song a', ISRC: ['INAA10000012'] }),
  sa(3, { Title: 'Other Three', ISRC: ['INAA10000001'] }), sa(4, { Title: 'Other Four', ISRC: ['INAA10000001', 'INAA10000014'] }),
  sa(5, { Title: 'Song A', ISRC: ['INAA10000015'] }), sa(6, { Title: 'Nothing Alike', ISRC: ['INAA10000016'] }),
]

test('the user’s example: ISRC match → sa3, sa4 first, then the others in their own order', () => {
  assert.deepEqual(orderByMatch(VARS, 'isrc', A, (x) => x.r).map((x) => x.n), [3, 4, 1, 2, 5, 6])
})
test('song name match → sa1, sa2, sa5 first, then sa3, sa4, sa6', () => {
  assert.deepEqual(orderByMatch(VARS, 'title', A, (x) => x.r).map((x) => x.n), [1, 2, 5, 3, 4, 6])
})
test('Any match keeps the song’s own order; no main version keeps it too', () => {
  assert.deepEqual(orderByMatch(VARS, 'all', A, (x) => x.r).map((x) => x.n), [1, 2, 3, 4, 5, 6])
  assert.deepEqual(orderByMatch(VARS, 'isrc', null, (x) => x.r).map((x) => x.n), [1, 2, 3, 4, 5, 6])
})
test('a column with no record (a typed song) goes after the matches that share', () => {
  const xs = [{ n: 0, r: null }, ...VARS]
  assert.deepEqual(orderByMatch(xs, 'isrc', A, (x) => x.r).map((x) => x.n), [3, 4, 0, 1, 2, 5, 6])
})
test('the counts of the dropdown', () => {
  assert.equal(matchCount('isrc', A, VARS.map((x) => x.r)), 2)
  assert.equal(matchCount('title', A, VARS.map((x) => x.r)), 3)
  assert.equal(matchCount('film', A, VARS.map((x) => x.r)), 0)
  assert.ok(isFactFilter('isrc') && isFactFilter('all') && !isFactFilter('nope') && !isFactFilter(null))
})

test('Not our client: a section of its own, saved and read back, out of the LNV like Deleted', () => {
  assert.deepEqual(CLASSES, ['exact', 'version', 'not_ours', 'deleted'])
  assert.equal(CLASS_NAME.not_ours, 'Not our client')
  assert.equal(savedClass('not_ours'), 'not_ours')
  assert.ok(isOut('not_ours') && isOut('deleted') && !isOut('version') && !isOut(null))
})

let id = 500
const lnv = (n: number, f: Record<string, string | string[]>): CaseRecord =>
  rec(f, { src: 'LNV', ref: `Row ${n}`, row: n, check: { writers: 'same', publisher: 'same', level: 'possible' } })
function song(rows: CaseRecord[]): ReviewCase {
  const main = rec({ Title: 'Geeli Maachis', ISRC: ['INZ031400001'] }, { id: ++id, in: true, part: 'original' })
  return { id: `S${id}`, kind: 'check', title: 'Geeli Maachis', why: '', family: 'geelimaachis', merge: null, muso: [main], lnv: rows, in_lnv: [],
    answer: { song: 'A', choice: 'same', rows: rows.map((r) => r.row), by: 'app' }, done: false, auto: false, new_row: null, updates: [] } as unknown as ReviewCase
}
test('a row put in Not our client leaves To check, is checked and counted in its own section', () => {
  const c = song([lnv(199, { Title: 'Geeli Maachis' }), lnv(200, { Title: 'Geeli Maachis Lofi' })])
  const f = familiesOf([c], [], [], { 'class:199': 'not_ours' })[0]
  assert.deepEqual(f.notOurs.map((g) => g.rows), [[199]])
  assert.deepEqual(f.todo.map((g) => g.rows), [[200]])
  const o = openOf(NO_PENDING, f)
  assert.equal(o.notOurs, 1)
  assert.equal(o.deleted, 0)
  assert.equal(o.todo, 1)
})
