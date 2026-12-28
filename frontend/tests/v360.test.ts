/** v3.6.0 – "Create new metadata": the form opened from one ISRC (the song's details, the web's over them), the relaxed
 *  rules, the places in words. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blankSong, placeName, problems, typedOpen, typedPlace } from '../src/pages/client/addSongModel'
import { applyValues, differing, movedIsrcs, overlay, webValues } from '../src/pages/client/splitModel'
import type { WebResult } from '../src/pages/client/webModel'
import type { TypedData } from '../src/types'

const split = { isrc: 'INAAA2400002', kind: 'lnv' as const, rows: [2], had: ['INAAA2400001', 'INAAA2400002'], title: 'Song A' }
const song: TypedData = { ...blankSong('r2', 'Song A'), title: 'Song A', album: 'Film A', isrc: split.isrc, split }
const v = (text: string, exact = true) => ({ text, from: ['Deezer'], exact, sure: exact })
const web = { found: true, links: [{ url: 'https://www.deezer.com/track/1', exact: true }, { url: 'https://music.apple.com/x', exact: false }], fields: [
  { label: 'Title', values: [v('Guess', false), v('Song A (Lofi)')] }, { label: 'Film / album', values: [v('Film A')] },
  { label: 'Artists', values: [v('One, Two')] }, { label: 'Release date', values: [v('03-02-2021')] }] } as unknown as WebResult

test('only what the web says of the ISRC itself fills the form', () => {
  const w = webValues(web)
  assert.deepEqual(w.Title, ['Song A (Lofi)'])
  assert.deepEqual(w.Singer, ['One', 'Two'])
  assert.deepEqual([w['Release date'], w.Year], [['03-02-2021'], ['2021']])
  assert.deepEqual(w.Link, ['https://www.deezer.com/track/1'])
  assert.deepEqual(webValues(null), {})
})

test('the values on screen go over the row’s; blanks, the ISRCs and the links do not', () => {
  const t = overlay(song, { Title: ['Song A!'], ISRC: split.had, Link: ['https://x.y'], 'Film / album': [], Composer: ['Asha'] })
  assert.deepEqual([t.title, t.album, t.isrc, t.links.filter(Boolean)], ['Song A!', 'Film A', split.isrc, []])
  assert.equal(t.people.composers[0].name, 'Asha')
})

test('where the web and the song differ: both, and the one the form has', () => {
  const w = webValues(web), t = applyValues(song, w)
  assert.deepEqual(differing(t, song, w).map((x) => [x.fl, x.at]), [['Title', 'web']])
  assert.deepEqual(differing({ ...t, title: 'Song A' }, song, w).map((x) => x.at), ['song'])
})

test('made from one ISRC: a title is enough; a typed song still needs the rest', () => {
  assert.deepEqual(problems({ ...song, album: '' }), {})
  assert.ok(problems({ ...song, title: '' }).title)
  const typed = problems({ ...song, album: '', split: undefined })
  assert.ok(typed.album && typed.links && typed.composers)
})

test('places in words, what is left to check, the ISRCs moved', () => {
  const at = (place: TypedData['place']) => ({ data: { ...song, place, kind: 'Lofi' } })
  assert.deepEqual(['original', 'version', 'not_ours', 'deleted', 'check'].map((p) => placeName(at(p as TypedData['place']))),
    ['Original', 'Other version · Lofi', 'Not our client', 'Deleted', 'To check'])
  assert.equal(typedPlace({ data: { ...song, place: '' } }), 'version')
  assert.equal(typedOpen([at('check'), at('version')]), 1)
  assert.deepEqual([...movedIsrcs([at('deleted'), { data: { ...song, split: undefined } }])], [split.isrc])
})
