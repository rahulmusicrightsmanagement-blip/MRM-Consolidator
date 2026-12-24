/** v3.4.0 – ISRCs and Spotify links searched on the web: what can be searched, what is kept until the song is saved, the
 *  popup's place and size. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MIN, dropWeb, fitBox, forgetWeb, keepWeb, moveBox, newlySaved, openWeb, readWeb, sizeBox, webKey, webKind, webQuery } from '../src/pages/client/webModel'
import type { WebResult } from '../src/pages/client/webModel'

const T = '3n3Ppam7vgaVa1iaRUc9Lp'
const store = () => {
  const m = new Map<string, string>()
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, removeItem: (k: string) => { m.delete(k) } }
}
const res = (query: string, title = query): WebResult => ({ query, kind: 'isrc', found: true, at: '2026-12-24', notes: [], links: [], fields: [{ label: 'Title', values: [{ text: title, sources: ['Deezer'], exact: true }] }] })

test('an ISRC or a Spotify track link, one spelling each', () => {
  assert.equal(webQuery(' in-h10-05-10220 '), 'INH100510220')
  assert.equal(webQuery(`https://open.spotify.com/intl-in/track/${T}?si=x`), `https://open.spotify.com/track/${T}`)
  assert.equal(webQuery(`spotify:track:${T}`), `https://open.spotify.com/track/${T}`)
  for (const x of ['', null, 'Banjaara', 'INH10051022', `https://open.spotify.com/album/${T}`, 'https://youtu.be/abc', `https://x.in/?u=open.spotify.com/track/${T}`]) assert.equal(webQuery(x), null)
})

test('two sections: ISRC and Spotify', () => {
  assert.deepEqual(['INH100510220', `spotify:track:${T}`].map((x) => webKind(webQuery(x)!)), ['isrc', 'spotify'])
})

test('the newest on top, the same one once, gone when the song is saved', () => {
  const s = store(), key = webKey(3, 1, 9, 'f:banjaara')
  keepWeb(key, res('A'), s); keepWeb(key, res('B'), s); openWeb(key, true, s)
  keepWeb(key, res('A', 'again'), s)
  forgetWeb()   // the page loaded again: read from the browser
  const kept = readWeb(key, s)
  assert.deepEqual([kept.open, kept.results.map((r) => r.query), kept.results[0].fields[0].values[0].text], [true, ['A', 'B'], 'again'])
  // another user, song or stage has its own
  for (const k of [webKey(4, 1, 9, 'f:banjaara'), webKey(3, 2, 9, 'f:banjaara'), webKey(3, 1, 9, 'f:x')]) assert.equal(readWeb(k, s).results.length, 0)
  dropWeb(key, s)
  assert.deepEqual([readWeb(key, s).results, s.m.size], [[], 0])
})

test('no room in the browser: kept while the page is open', () => {
  const s = { ...store(), setItem: () => { throw new Error('full') } }, key = webKey(1, 1, 1, 'full')
  keepWeb(key, res('A'), s)
  assert.equal(readWeb(key, s).results.length, 1)
})

test('only songs saved since the last look', () => {
  assert.deepEqual(newlySaved(null, new Set(['a'])), [])
  assert.deepEqual(newlySaved(new Set(['a']), new Set(['a', 'b'])), ['b'])
})

test('the popup stays in the window; an edge dragged leaves the other side', () => {
  const b = { x: 100, y: 100, w: 400, h: 400 }
  assert.deepEqual(moveBox(b, 5000, -5000, 1000, 800), { x: 600, y: 0, w: 400, h: 400 })
  assert.deepEqual(sizeBox(b, 'se', 50, -20, 1000, 800), { x: 100, y: 100, w: 450, h: 380 })
  assert.deepEqual(sizeBox(b, 'nw', 900, 900, 1000, 800), { x: 500 - MIN.w, y: 500 - MIN.h, ...MIN })
  assert.deepEqual(sizeBox(b, 'w', -900, 0, 1000, 800), { x: 0, y: 100, w: 500, h: 400 })
  assert.deepEqual(fitBox(b, 280, 180), { x: 0, y: 0, w: 280, h: 180 })
})
