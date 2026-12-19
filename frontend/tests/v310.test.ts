/** v3.1.0 – Type all details: Credits (one list, a role each, shares 25 · 25 · 50 until typed, Mechanical = Performance
 *  until typed), Joshua ID from the LNV; Copy details within a song; today's work. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addCredit, blankCredit, changeCredit, creditsOf, creditsProblem, lnvPersonOf, peopleOf, removeCredit, standardAll, totalPerf, withShares } from '../src/pages/client/creditsModel'
import type { Credit } from '../src/pages/client/creditsModel'
import { cellKey, copyBlocker, copyPlan, fieldsFor, realChanges, sameValues } from '../src/pages/client/copyModel'
import type { CopyCol } from '../src/pages/client/copyModel'
import { dayText, localDay } from '../src/lib/today'

const named = (cs: Credit[], patch: Partial<Credit>[]) => patch.reduce((xs, p, i) => changeCredit(xs, xs[i].id, p), cs)
const lines = (k: number) => { let xs = [blankCredit()]; for (let i = 1; i < k; i += 1) xs = addCredit(xs); return xs }

test('shares follow the standard: composer 25, author 25, publisher 50 – split among the names of each role', () => {
  const cs = named(lines(5), [
    { role: 'composers', name: 'A' }, { role: 'composers', name: 'B' }, { role: 'authors', name: 'C' }, { role: 'publishers', name: 'D' }, { role: 'singers', name: 'E' }])
  assert.deepEqual(cs.map((c) => c.perf), ['12.5', '12.5', '25', '50', ''])
  assert.deepEqual(cs.map((c) => c.mech), ['12.5', '12.5', '25', '50', ''])
  assert.equal(totalPerf(cs), 100)
  // one name taken away: the others of its role share again
  const less = removeCredit(cs, cs[1].id)
  assert.equal(less[0].perf, '25')
})

test('a Performance share typed stops following; the Mechanical share follows it until typed otherwise', () => {
  let cs = named(lines(2), [{ role: 'composers', name: 'A' }, { role: 'authors', name: 'B' }])
  cs = changeCredit(cs, cs[0].id, { perf: '30' })
  assert.equal(cs[0].perf, '30'); assert.equal(cs[0].mech, '30'); assert.equal(cs[0].auto, false)
  cs = changeCredit(cs, cs[0].id, { mech: '40' })
  assert.equal(cs[0].mech, '40'); assert.equal(cs[0].mechSame, false)
  cs = changeCredit(cs, cs[0].id, { perf: '35' })
  assert.equal(cs[0].mech, '40', 'a Mechanical share typed otherwise stays')
  // a new composer: the typed share stays, B (author) still standard
  cs = addCredit(cs, 'composers'); cs = changeCredit(cs, cs[2].id, { name: 'C' })
  assert.equal(cs[0].perf, '35'); assert.equal(cs[2].perf, '12.5', 'standard: 25 split between the two composers'); assert.equal(cs[1].perf, '25')
  cs = standardAll(cs)
  assert.deepEqual(cs.map((c) => [c.perf, c.mech]), [['12.5', '12.5'], ['25', '25'], ['12.5', '12.5']])
})

test('credits are saved as the LNV groups and read back with their shares', () => {
  const cs = named(lines(3), [{ role: 'composers', name: ' A ', ipi: '00123456789', joshua: 'J1' }, { role: 'singers', name: 'S' }, { role: 'publishers', name: 'P' }])
  const p = peopleOf(cs)
  assert.deepEqual(p.composers, [{ name: 'A', ipi: '00123456789', joshua: 'J1', perf: '25', mech: '25' }])
  assert.deepEqual(p.singers, [{ name: 'S', ipi: '', joshua: '', perf: '', mech: '' }])
  assert.equal(p.authors.length, 0)
  const back = creditsOf(p)
  assert.deepEqual(back.map((c) => [c.role, c.name, c.perf, c.auto]), [['composers', 'A', '25', true], ['publishers', 'P', '50', true], ['singers', 'S', '', true]])
  // a share typed before stays typed; a Mechanical share that differed stays its own
  const typed = creditsOf({ composers: [{ name: 'A', ipi: '', perf: 40, mech: 20 }] })
  assert.equal(typed[0].auto, false); assert.equal(typed[0].mechSame, false); assert.equal(typed[0].mech, '20')
  assert.deepEqual(creditsOf(undefined).map((c) => c.role), ['composers'])
})

test('credits problems: room in the LNV and shares 0–100', () => {
  const cs = named(lines(2), [{ role: 'singers', name: 'A' }, { role: 'singers', name: 'B' }])
  assert.match(creditsProblem(cs, { singers: 1 }), /room for 1 singer/)
  assert.equal(creditsProblem(cs, { singers: 2 }), '')
  const bad = changeCredit(named(lines(1), [{ name: 'X' }]), 0, {})
  assert.equal(creditsProblem(changeCredit(bad, bad[0].id, { perf: '120' }), {}), 'Composer X: a share must be a number from 0 to 100')
  assert.deepEqual(withShares([]), [])
})

test('the LNV’s Joshua ID by name (any case and spacing) or by IPI', () => {
  const people = [{ name: 'Mithoon  Sharma', ipi: '00513185379', joshua: 'JH-77', role: 'C' }]
  assert.equal(lnvPersonOf(people, 'mithoon sharma')?.joshua, 'JH-77')
  assert.equal(lnvPersonOf(people, 'Someone', '513185379')?.joshua, 'JH-77')
  assert.equal(lnvPersonOf(people, 'Someone'), null)
})

test('copy details: what each version gets, only within the song – one source, one field, one version needed', () => {
  const col = (key: string, values: Record<string, string[]>, can = true): CopyCol => ({ key, label: key, tone: 'version', values, can: can ? () => true : undefined })
  const orig = col('O', { Composer: ['A', 'B'], Language: ['Hindi'], ISRC: ['X1'] })
  const v1 = col('V1', { Composer: ['A'], Language: ['hindi'], ISRC: ['X2'] })
  const v2 = col('V2', { Composer: [], Language: [] }, false)
  assert.equal(copyBlocker(null, [], []), 'Pick the row to copy from')
  assert.equal(copyBlocker(orig, [], [v1]), 'Tick at least one field to copy')
  assert.equal(copyBlocker(orig, ['Composer'], [orig]), 'Tick at least one version to paste into')
  assert.equal(copyBlocker(orig, ['Composer'], [v1]), '')
  const plan = copyPlan(orig, [orig, v1, v2], ['Composer', 'Language'])
  assert.deepEqual(plan.map((r) => r.col.key), ['V1', 'V2'], 'never into itself')
  assert.deepEqual(plan[0].changes.map((c) => [c.field, c.same, c.can]), [['Composer', false, true], ['Language', true, true]])
  assert.deepEqual(realChanges(plan).map((c) => [c.col.key, c.field, c.after]), [['V1', 'Composer', ['A', 'B']]])
  assert.ok(sameValues(['Hindi '], ['hindi']))
})

test('copy details v3.1.2: a cell unticked keeps its value – Title into versions 3 and 4, Composer into 1 and 2', () => {
  const col = (key: string, values: Record<string, string[]>): CopyCol => ({ key, label: key, tone: 'check', values, can: () => true })
  const orig = col('O', { Title: ['Aaj Zid'], Composer: ['Mithoon'] })
  const vs = ['V1', 'V2', 'V3', 'V4'].map((k) => col(k, { Title: [`Aaj Zid ${k}`], Composer: ['Other'] }))
  const skip = new Set([cellKey('V1', 'Title'), cellKey('V2', 'Title'), cellKey('V3', 'Composer'), cellKey('V4', 'Composer')])
  const plan = copyPlan(orig, vs, ['Title', 'Composer'], skip)
  assert.deepEqual(vs.map((v) => fieldsFor(plan, v.key)), [['Composer'], ['Composer'], ['Title'], ['Title']])
  assert.equal(realChanges(plan).length, 4)
  assert.ok(plan[0].changes.find((c) => c.field === 'Title')!.skip)
  assert.deepEqual(fieldsFor(copyPlan(orig, vs, ['Title']), 'V1'), ['Title'], 'nothing unticked: every cell pasted')
})

test('today: the local date and the line the client list shows', () => {
  assert.equal(localDay(new Date(2026, 11, 9, 23, 59)), '2026-12-09')
  assert.equal(dayText({ songs: 1, versions: 3, added: 0 }), '1 song · 3 versions completed · 0 songs added')
  assert.equal(dayText({ songs: 2, versions: 1, added: 1 }, 'work'), '2 songs · 1 work completed · 1 song added')
})
