/** v2.3.0 – names typed in Customise: the one being typed is the one after the last comma; the member's real name (PA)
 *  takes its place. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NAME_FIELDS, lastName } from '../src/pages/client/EditParts'

test('the name being typed is the last one, after its comma', () => {
  assert.deepEqual(lastName('Raju Singh'), { before: '', name: 'Raju Singh' })
  assert.deepEqual(lastName('Sayeed Quadri,  Raju Si'), { before: 'Sayeed Quadri, ', name: 'Raju Si' })
  assert.deepEqual(lastName('Sayeed Quadri, '), { before: 'Sayeed Quadri, ', name: '' })
  // the PA name in place of the one typed: the names before it stay as they are
  const p = lastName('Sayeed Quadri, Raju Singh')
  assert.equal(p.before + 'Rajinder Singh Panesar', 'Sayeed Quadri, Rajinder Singh Panesar')
  assert.deepEqual(NAME_FIELDS, ['Lyricist', 'Composer', 'Singer', 'Publisher'])
})

import type { CaseRecord } from '../src/types'
import type { Group } from '../src/pages/client/Families'
import { fieldChoices } from '../src/pages/client/fieldModel'
import { pickItem } from '../src/pages/client/reviewModel'

test('v2.3.2: any field can be left blank – the LNV’s value too', () => {
  const rec = (f: Record<string, string[]>, x: Partial<CaseRecord> = {}) => ({ src: 'Muso', ref: 'r', fields: f, ...x }) as CaseRecord
  const lnv = rec({ Lyricist: ['Gulzar'] }, { src: 'LNV', ref: 'Row 4', row: 4 })
  const g = { lnv, recs: [rec({ Lyricist: ['Javed Akhtar'] })], entries: [], rows: [4], trs: [] } as unknown as Group
  const fc = fieldChoices('Lyricist', g, [], 'Muso')
  assert.deepEqual([fc.mode, fc.keep, fc.now], ['blank', 'blank', []])   // neither the LNV's, Muso's nor a typed one
  assert.deepEqual(fieldChoices('Lyricist', g, undefined, 'Muso').pickOf('blank'), [])
  // saved as "blank" where the LNV has a value (the download empties the cell); a blank LNV field stays as before
  assert.equal(pickItem('pick:4:Lyricist', [], [], lnv).choice, 'blank')
  assert.equal(pickItem('pick:4:Release date', [], [], lnv).choice, 'lnv')
})
