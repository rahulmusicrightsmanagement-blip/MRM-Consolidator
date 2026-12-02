/** v2.4.0 – the Original keeps every link of the song (its rows', its recordings'), each once. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CaseRecord } from '../src/types'
import type { Group } from '../src/pages/client/Families'
import { allLinks, fieldChoices } from '../src/pages/client/fieldModel'

test('links once: a Spotify track by its ID, any other link by its address', () => {
  assert.deepEqual(allLinks(['https://open.spotify.com/track/0Rmg29KC0YqzAv0000000a?si=1', 'https://open.spotify.com/intl-en/track/0Rmg29KC0YqzAv0000000a',
    'https://www.youtube.com/watch?v=x', 'https://youtube.com/watch?v=x/', '', null, 'not a link']),
  ['https://open.spotify.com/track/0Rmg29KC0YqzAv0000000a?si=1', 'https://www.youtube.com/watch?v=x'])
})

test('the Original keeps every link – an other version its own', () => {
  const rec = (f: Record<string, string>, x: Partial<CaseRecord> = {}) => ({ src: 'Muso', ref: 'r', fields: f, ...x }) as CaseRecord
  const lnv = rec({ Link: 'https://www.youtube.com/watch?v=a' }, { src: 'LNV', ref: 'Row 4', row: 4, links: ['https://www.youtube.com/watch?v=a', 'https://open.spotify.com/track/1n8vkTtvTZ62oGeNseq6pQ'] })
  const muso = rec({ Link: 'https://open.spotify.com/track/4f0lPElIYx481Xjo3nrs15' }, { link: 'https://open.spotify.com/track/4f0lPElIYx481Xjo3nrs15' })
  const g = { lnv, recs: [muso], trs: [muso], entries: [], rows: [4] } as unknown as Group
  const fc = fieldChoices('Link', g, undefined, 'Muso', undefined, [], true)
  assert.equal(fc.def, 'all')
  assert.deepEqual(fc.now, ['https://www.youtube.com/watch?v=a', 'https://open.spotify.com/track/1n8vkTtvTZ62oGeNseq6pQ', 'https://open.spotify.com/track/4f0lPElIYx481Xjo3nrs15'])
  assert.equal(fc.pickOf('all'), null)   // what the download does anyway
  assert.deepEqual(fc.pickOf('lnv'), ['https://www.youtube.com/watch?v=a'])
  // not the Original: the row's link as before
  assert.notEqual(fieldChoices('Link', g, undefined, 'Muso').def, 'all')
})
