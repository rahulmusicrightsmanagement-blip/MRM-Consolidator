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
