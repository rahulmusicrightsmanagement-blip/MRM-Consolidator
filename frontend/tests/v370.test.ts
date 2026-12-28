/** v3.7.0 – what the reviewer types is what is shown and saved; and the Other versions with the Original's ISRC. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fieldChoices } from '../src/pages/client/fieldModel'
import { editItem } from '../src/pages/client/editModel'
import { pickItem } from '../src/pages/client/reviewModel'
import { sharedWith, withNames } from '../src/pages/client/recheckModel'
import type { Group } from '../src/pages/client/Families'
import type { CaseRecord } from '../src/types'

const PA = 'Mithun Naresh Sharma'
const ipi = { Composer: { names: [PA], ids: ['00513185379'] } }
const rec = (Composer: string[], more: Partial<CaseRecord> = {}) => ({ id: 7, src: 'Muso', ref: 'Row 1', fields: { Composer }, ...more }) as unknown as CaseRecord
const lnv = { src: 'LNV', ref: 'Row 4', row: 4, fields: { Composer: ['MITHOON'] }, ipi } as unknown as CaseRecord
const group = (recs: CaseRecord[]) => ({ key: 'g:4', rows: [4], entries: [], lnv, match: 'exact', recs, trs: recs }) as unknown as Group

test('a name typed as Muso writes it is saved as typed, not as the IPI / CAE list’s', () => {
  const muso = rec(['Mithoon'], { ipi })
  assert.equal(fieldChoices('Composer', group([muso]), undefined, 'Muso').now[0], PA)   // from the files: the list's
  assert.deepEqual(pickItem('pick:4:Composer', ['Mithoon'], [muso], lnv), { key: 'pick:4:Composer', choice: 'custom', data: { value: ['Mithoon'] } })
  const fc = fieldChoices('Composer', group([muso]), 'Mithoon', 'Muso')
  assert.deepEqual([fc.keep, fc.now], ['custom', ['Mithoon']])
  assert.equal(pickItem('pick:4:Composer', [PA], [muso], lnv).choice, 'ipi')   // the suggestion taken
})

test('a name in other letters is shown as typed, not as Muso spells it', () => {
  const g = group([rec(['Jeet Gannguli'])])
  const fc = fieldChoices('Composer', g, 'JEET GANNGULI', 'Muso')
  assert.deepEqual([fc.keep, fc.now], ['custom', ['JEET GANNGULI']])
  assert.equal(pickItem('pick:4:Composer', ['JEET GANNGULI'], g.recs, lnv).choice, 'custom')
  assert.equal(fieldChoices('Composer', g, 'Jeet Gannguli', 'Muso').keep, 'muso')
})

test('Muso’s own spelling typed over the list’s name is a correction; Put back is none', () => {
  const value = { key: 'muso:7:Composer', choice: 'set', data: { value: ['Mithoon'] } }
  assert.deepEqual(editItem(rec(['Mithoon'], { ipi }), 'Composer', ['Mithoon']), value)
  assert.deepEqual(editItem(rec(['Other'], { edited: { Composer: ['Mithoon'] } } as Partial<CaseRecord>), 'Composer', ['Mithoon']), value)
  assert.equal(editItem(rec(['Mithoon'], { ipi }), 'Composer', null).choice, null)
  assert.equal(editItem(rec(['Mithoon']), 'Composer', ['Mithoon']).choice, null)   // the list has no other name: nothing changed
})

test('the Other versions with an ISRC of the Original', () => {
  const v = (key: string, isrcs: string[]) => ({ key, keys: [key], label: '', kind: 'Lofi', title: key, film: '', singers: '', isrcs, canMove: true })
  const got = sharedWith(['INA092400001', 'INA092400002'], [v('a', ['INA092400003']), v('b', ['ina-09-24-00002', 'INA092400009']), v('c', [])])
  assert.deepEqual(got.map((x) => [x.key, x.shared]), [['b', ['INA092400002']]])
  assert.deepEqual(sharedWith([], [v('a', [''])]), [])
})

test('a title moved to Original joins its Alternative work name once', () => {
  assert.equal(withNames('Old name', 'Song', ['Song (Lofi)', 'song lofi', 'SONG', 'old name']), 'Old name | Song (Lofi)')
  assert.equal(withNames('', 'Song', ['Song Reprise']), 'Song Reprise')
})
