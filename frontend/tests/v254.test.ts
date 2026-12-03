/** v2.5.4 – "Completed today": the songs marked completed on this computer's date, whenever in the day. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { doneToday, isToday } from '../src/lib/today'

test('today is the local date – from midnight to midnight', () => {
  const now = new Date(2026, 11, 3, 15, 30)
  assert.equal(isToday(new Date(2026, 11, 3, 0, 0, 1).toISOString(), now), true)
  assert.equal(isToday(new Date(2026, 11, 3, 23, 59).toISOString(), now), true)
  assert.equal(isToday(new Date(2026, 11, 2, 23, 59).toISOString(), now), false)
  assert.equal(isToday(new Date(2025, 11, 3, 12).toISOString(), now), false)
  assert.equal(isToday(undefined, now), false)
  assert.equal(isToday('not a time', now), false)
})

test('the songs completed today, of every completed one', () => {
  const now = new Date(2026, 11, 3, 10)
  const at = { 'pyaar ka geet': new Date(2026, 11, 3, 9).toISOString(), 'shor machaa': new Date(2026, 11, 1, 18).toISOString() }
  assert.deepEqual([...doneToday(at, now)], ['pyaar ka geet'])
  assert.equal(doneToday(undefined, now).size, 0)
})
