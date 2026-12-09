/** v2.5.11 – step 2's Duration row: typed as minutes:seconds, read from the LNV's HH:MM:SS – as the server reads it
 *  (normalize.duration_mmss). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { durationOf, typedValue, MUSO_FIELDS } from '../src/pages/client/editModel'
import { PICKABLE } from '../src/pages/client/reviewModel'

test('a duration is minutes:seconds – the LNV’s HH:MM:SS read as it', () => {
  const cases: [string, string][] = [['4:21', '04:21'], ['04:21', '04:21'], ['00:04:21', '04:21'], ['1:02:03', '62:03'], ['75:00', '75:00'],
    ['04:06:00', '04:06'], ['', ''], ['N/A', ''], ['4:61', ''], ['abc', '']]
  for (const [raw, want] of cases) assert.equal(durationOf(raw), want, raw)
})

test('typed: mm:ss kept, anything else said', () => {
  assert.deepEqual(typedValue('Duration', ' 3:05 '), { v: ['03:05'] })
  assert.ok(typedValue('Duration', 'three minutes').error?.includes('mm:ss'))
  assert.deepEqual(typedValue('Duration', ''), { v: [] })
})

test('the LNV row’s duration can be picked, Muso’s corrected', () => {
  assert.ok(PICKABLE.includes('Duration'))
  assert.ok(MUSO_FIELDS.includes('Duration'))
})
