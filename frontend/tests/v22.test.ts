/** v2.2 – an other version says what kind of version it is: picked from its title, changed by the reviewer, saved with
 *  its section (the class decision's data.type) – and the layout widths kept within their bounds. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Step1 } from '../src/types'
import { NO_PENDING, kindNow, pendingCount, pendingItems, stripSaved } from '../src/pages/client/Families'
import { VERSION_KINDS, isVersionKind, versionKindOf } from '../src/pages/client/matchModel'

const step = (over: Partial<Step1> = {}) => ({ source: 'Muso', cases: [], picks: {}, titles: {}, lnv_only: [], typed: [], ...over } as unknown as Step1)

test('the kind of version comes from the title – the most telling word first', () => {
  assert.equal(versionKindOf(['Tum Hi Ho - Lofi Mix']), 'Lofi')
  assert.equal(versionKindOf(['Pyaar Ka Geet - Female Version']), 'Female version')
  assert.equal(versionKindOf(['Pyaar Ka Geet (Male Version)']), 'Male version')
  assert.equal(versionKindOf(['Kesariya (Remix) - DJ Chetas']), 'Remix')
  assert.equal(versionKindOf(['Tip Tip Barsa Pani 2.0']), 'Remake')
  assert.equal(versionKindOf(['Raataan Lambiyan (Recreated)']), 'Remake')
  assert.equal(versionKindOf(['Channa Mereya - Slowed + Reverb']), 'Slowed / Reverb')
  assert.equal(versionKindOf(['Agar Tum Saath Ho (Unplugged)']), 'Unplugged / Acoustic')
  assert.equal(versionKindOf(['Bollywood Mashup 2022']), 'Medley / Mashup')
  // nothing in the titles: the recording's version tag, else Other
  assert.equal(versionKindOf(['Maanthalirin'], 'Recreated / Cover'), 'Remake')
  assert.equal(versionKindOf(['Maanthalirin', 'Maanthalirin']), 'Other')
  // the LNV row's title when the recording's says nothing
  assert.equal(versionKindOf(['Maanthalirin', 'Maanthalirin - Reprise']), 'Reprise')
  // a word inside another is no kind: 'Trapped', 'Housefull', 'Female' never 'Male'
  assert.equal(versionKindOf(['Trapped In Love']), 'Other')
  assert.equal(versionKindOf(['Housefull Title Track']), 'Other')
  assert.ok(VERSION_KINDS.every(isVersionKind) && !isVersionKind('Something'))
})

test('the kind is saved with its section – and a kind changed by itself saves the section again', () => {
  // put in Other version with a kind: one decision, the kind in its data
  const p = { ...NO_PENDING, cls: { 'class:12': 'version' as const }, at: { 'class:12': 5 }, vtype: { 'class:12': 'Lofi' } }
  assert.deepEqual(pendingItems(p, step()).filter((x) => x.key === 'class:12'), [{ key: 'class:12', choice: 'version', data: { at: 5, type: 'Lofi' } }])
  assert.equal(pendingCount(p), 2)
  // Original takes no kind
  const q = { ...NO_PENDING, cls: { 'class:12': 'exact' as const }, at: { 'class:12': 5 }, vtype: { 'class:12': 'Lofi' } }
  assert.deepEqual(pendingItems(q, step()).find((x) => x.key === 'class:12')!.data, { at: 5 })
  // already saved in Other version: the kind changed alone saves the section again, with its time
  const d = step({ classes: { 'class:12': 'version' }, class_at: { 'class:12': 7 }, class_type: { 'class:12': 'Remix' } })
  assert.equal(kindNow(d, NO_PENDING, 'class:12'), 'Remix')
  const r = { ...NO_PENDING, vtype: { 'class:12': 'Male version' } }
  assert.equal(kindNow(d, r, 'class:12'), 'Male version')
  assert.deepEqual(pendingItems(r, d), [{ key: 'class:12', choice: 'version', data: { at: 7, type: 'Male version' } }])
  // a kind for a match not in Other version: nothing to save
  assert.deepEqual(pendingItems(r, step({ classes: { 'class:12': 'exact' } })), [])
  // once saved, it leaves the queue
  assert.equal(pendingCount(stripSaved(r, r)), 0)
})
