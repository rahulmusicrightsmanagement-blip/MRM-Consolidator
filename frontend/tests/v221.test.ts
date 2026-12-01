/** v2.2.1 – the main version gets its own section when it stands on no LNV row (it is no match to check: it counts once
 *  it is put in one), and the kinds of version are one list – the app's and the added ones, each name once. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CaseRecord, ReviewCase, Step1 } from '../src/types'
import { NO_PENDING, checkedIn, chooseSoloClass, classesNow, familiesOf, openOf, pendingItems, progressOf, toCheck } from '../src/pages/client/Families'
import { kindsOf, sameKind } from '../src/pages/client/kinds'
import { VERSION_KINDS } from '../src/pages/client/matchModel'

const rec = (f: Record<string, string | string[]>, x: Partial<CaseRecord> = {}): CaseRecord => ({ src: 'Muso', ref: 'r', fields: f, ...x } as CaseRecord)
const lnv = (n: number, f: Record<string, string | string[]>, via: number): CaseRecord =>
  rec(f, { src: 'LNV', ref: `Row ${n}`, row: n, check: { writers: 'same', publisher: 'same', level: 'exact', via } })
/** "Lobhai" – its main version (sheet row 1) is on no LNV row: rows 20 and 21 are its re-release (sheet row 2). */
function lobhai(): ReviewCase {
  const main = rec({ Title: 'Lobhai', ISRC: ['INAA1'], 'Film / album': 'Sarmauda' }, { id: 1, in: true, part: 'original', sheet_rows: [1] })
  const again = rec({ Title: 'Lobhai', ISRC: ['INAA2'], 'Film / album': 'Anurodha' }, { id: 2, in: true, part: 'version', version: 'Re-release', sheet_rows: [2] })
  return {
    id: 'L', kind: 'check', title: 'Lobhai', why: '', family: 'lobhai', merge: null, muso: [main, again],
    lnv: [lnv(20, { Title: 'Lobhai', ISRC: ['INAA2'], 'Film / album': 'Anurodha' }, 2), lnv(21, { Title: 'Lobhai', ISRC: ['INAA2'], 'Film / album': 'Pratibimba' }, 2)],
    answer: { song: 'L', choice: 'same', rows: [20, 21], by: 'app' }, done: true, auto: true, new_row: null, updates: [],
  } as unknown as ReviewCase
}
const step = (cases: ReviewCase[], over: Partial<Step1> = {}) => ({ source: 'Muso', cases, picks: {}, titles: {}, lnv_only: [], typed: [], ...over } as unknown as Step1)

test('the main version on no LNV row has a section of its own – Original suggested, not a match to check', () => {
  const d = step([lobhai()])
  const f = familiesOf(d.cases)[0]
  assert.equal(f.main.id, 1)
  assert.ok(f.mainSolo)
  assert.deepEqual([f.mainSolo!.key, f.mainSolo!.def, f.mainSolo!.cls, f.mainSolo!.main], ['class:m1', 'exact', null, true])
  // not in the solos (nothing more to check), the two LNV rows are
  assert.deepEqual([f.solos.length, toCheck(NO_PENDING, f), progressOf(NO_PENDING, f).total], [0, 2, 2])
  // put in Original: checked, counted, saved under its recording
  const p = chooseSoloClass(NO_PENDING, d, f.mainSolo!, 'exact')
  assert.deepEqual(pendingItems(p, d).map((x) => [x.key, x.choice]), [['class:m1', 'exact']])
  const g = familiesOf(d.cases, [], [], classesNow(d, p), {})[0]
  assert.deepEqual([g.mainSolo!.cls, g.solos.map((x) => x.key), toCheck(p, g), checkedIn(p, g), openOf(p, g).exact, progressOf(p, g).total],
    ['exact', ['class:m1'], 2, 1, 1, 3])
  // back to check: not counted again
  const q = chooseSoloClass(p, d, g.mainSolo!, null)
  assert.deepEqual(pendingItems(q, d), [])
})

test('the main version on an LNV row goes with that row: no section of its own', () => {
  const c = lobhai()
  c.lnv = [lnv(20, { Title: 'Lobhai', ISRC: ['INAA1'] }, 1)]
  c.answer = { ...c.answer, rows: [20] }
  const f = familiesOf([c])[0]
  assert.equal(f.mainSolo, null)
  assert.ok(f.groups[0].recs.some((r) => r.id === 1))
})

test('the kinds of version: the app’s first, each name once whatever its case or spaces', () => {
  const all = kindsOf(['Bhajan', 'lofi', '  Male   version ', 'Qawwali'], ['bhajan', 'Ghazal'])
  assert.deepEqual(all.slice(0, VERSION_KINDS.length), [...VERSION_KINDS])
  assert.deepEqual(all.slice(VERSION_KINDS.length), ['Bhajan', 'Qawwali', 'Ghazal'])
  assert.equal(sameKind('LOFI', all), 'Lofi')
  assert.equal(sameKind('male  version', all), 'Male version')
  assert.equal(sameKind('Sufi', all), null)
})
