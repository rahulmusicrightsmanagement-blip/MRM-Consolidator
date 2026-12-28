/** v3.8.0 – an Other version kept with the Original's ISRC is never asked again for it; another ISRC is. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keepItems, keepSongs, sharedWith } from '../src/pages/client/recheckModel'

const A = 'INA092400001', B = 'INA092400002'
const row = (keys: string[], isrcs: string[]) => ({ key: keys[0], keys, label: '', kind: 'Lofi', title: 'Song – Lofi', film: '', singers: '', isrcs, canMove: true })

test('kept with an ISRC: that one is not flagged, another is', () => {
  assert.equal(sharedWith([A], [row(['12'], [A])], { 12: [A] }).length, 0)
  assert.equal(sharedWith([A], [row(['12'], [A])], { 13: [A] }).length, 1)
  assert.deepEqual(sharedWith([A, B], [row(['m7'], [A, B])], { m7: [A] })[0].shared, [B])
})

test('the answers saved: every row of the card, with the ISRCs kept before, on the song', () => {
  const items = keepItems([{ ...row(['12', '14'], [B]), shared: [B] }], { key: 'f:song', title: 'Song' }, { 12: [A] })
  assert.deepEqual(items.map((x) => [x.key, x.choice, x.data?.value]), [['sameisrc:12', 'keep', [A, B]], ['sameisrc:14', 'keep', [B]]])
  assert.deepEqual(items[0].log?.songs, [{ key: 'f:song', title: 'Song' }])
  const from = keepSongs([{ family: 'song', title: 'Song', row: 2, isrcs: [A], versions: [{ keys: ['m7'], title: 'Song – Lofi', kind: 'Lofi', film: '', row: 3, lnv: null, shared: [A] }] }])
  assert.deepEqual(from.map((x) => [x.key, x.log?.songs?.[0].key]), [['sameisrc:m7', 'f:song']])
})
