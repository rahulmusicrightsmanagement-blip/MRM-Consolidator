/** v3.5.2 – the Alternative work name / Alternate Film / album taken over from the Muso song or the Original. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CaseRecord } from '../src/types'
import { ALT_FILM } from '../src/pages/client/editModel'
import { altAt, altSources, newRowChoices } from '../src/pages/client/fieldModel'

const rec = (Title: string, film: string) => ({ src: 'Muso', ref: '', fields: { Title, 'Film / album': film } } as unknown as CaseRecord)
const remix = rec('Aaj Zid - DJ Aqeel Remix', 'Aksar 2 (Remixes)')
const base = { tag: 'Original', title: 'Aaj Zid', film: 'Aksar 2' }
const fc = (fl: string, taken?: string, auto = '') => newRowChoices(fl, auto, taken, 'Muso')
const say = (fl: string, ...x: Parameters<typeof altSources> extends [string, ...infer R] ? R : never) => altSources(fl, ...x).map((o) => [o.tag, o.v[0]])

test('the Muso song’s own name, then the Original’s', () => {
  assert.deepEqual(say('Alternate title', [remix], base, fc('Alternate title'), 'Muso'), [['Muso', 'Aaj Zid - DJ Aqeel Remix'], ['Original', 'Aaj Zid']])
  assert.deepEqual(say(ALT_FILM, [remix], base, fc(ALT_FILM), 'Muso'), [['Muso', 'Aksar 2 (Remixes)'], ['Original', 'Aksar 2']])
})

test('the one picked is the one shown; a typed name is typed', () => {
  const from = altSources('Alternate title', [remix], base, fc('Alternate title'), 'Muso')
  assert.deepEqual([undefined, '', 'Aaj Zid - DJ Aqeel Remix', 'Aaj Zid', 'Aaj Zid Again'].map((t) => altAt(from, fc('Alternate title', t))), [-1, -1, 0, 1, -1])
})

test('two alike once, a blank one never, one offered already not again', () => {
  const same = altSources(ALT_FILM, [rec('X', 'Aksar 2')], base, fc(ALT_FILM), 'Muso')
  assert.deepEqual([same.length, /Muso song and the Original/.test(same[0].text)], [1, true])
  assert.deepEqual(say(ALT_FILM, [rec('X', '')], { ...base, film: '' }, fc(ALT_FILM), 'Muso'), [])
  assert.deepEqual(say('Alternate title', [remix], base, fc('Alternate title', undefined, 'Aaj Zid'), 'Muso'), [['Muso', 'Aaj Zid - DJ Aqeel Remix']])
  // the Original itself: only a name it does not keep already
  assert.deepEqual(say('Alternate title', [rec('Aaj Zid', '')], null, fc('Alternate title'), 'Muso', 'Aaj Zid'), [])
})
