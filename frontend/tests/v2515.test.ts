// v2.5.15: a match can be linked to a song Not in the LNV (or sent to a new row) too – and such a song linked to
// other songs: it shows there as an Other version, its Orginal Title names them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CaseRecord, ReviewCase } from '../src/types'
import { familiesOf, linkCasesOf } from '../src/pages/client/Families'
import { caseLinkKey, linkItems, linkTargets, linkedInto, linkedOf, linkedTitles, linkedTo, originalTitle } from '../src/pages/client/linkModel'

const rec = (f: Record<string, string | string[]>, x: Partial<CaseRecord> = {}): CaseRecord => ({ src: 'Muso', ref: 'r', fields: f, ...x } as CaseRecord)
const lnv = (n: number, f: Record<string, string | string[]>, level: 'exact' | 'possible' = 'possible'): CaseRecord =>
  rec(f, { src: 'LNV', ref: `Row ${n}`, row: n, check: { writers: 'same', publisher: 'same', level } })
let id = 1500

/** "Maula Mere Maula" – its LNV row 50, and a Lofi the LNV has on row 51. */
function maula(): ReviewCase {
  const main = rec({ Title: 'Maula Mere Maula', ISRC: ['INH100000001'], 'Film / album': 'Anwar' }, { id: ++id, in: true, part: 'original' })
  const lofi = rec({ Title: 'Maula Mere Maula (Lofi)', ISRC: ['INH100000002'] }, { id: ++id, in: true, part: 'version', version: 'Lofi', lnv_row: 51 })
  return { id: 'M', kind: 'check', title: 'Maula Mere Maula', why: '', family: 'maulameremaula', merge: null, muso: [main, lofi],
    lnv: [lnv(50, { Title: 'Maula Mere Maula', ISRC: ['INH100000001'] }, 'exact')],
    in_lnv: [{ key: 'version:L', type: 'Lofi', row: 51, muso: lofi, lnv: lnv(51, { Title: 'Maula Mere Maula (Lofi)', ISRC: ['INH100000002'] }), isrc: true, album: true, year: true, answer: null }],
    answer: { song: 'M', choice: 'same', rows: [50], by: 'app' }, done: true, auto: true, new_row: null, updates: [] } as unknown as ReviewCase
}
/** A song no LNV row matched – the same song name as one of Songs ("Maula Mere Maula", a cover), or another. */
function notInLnv(title: string, family: string, isrc: string, answer: Partial<ReviewCase['answer']> = {}): ReviewCase {
  const main = rec({ Title: title, ISRC: [isrc], 'Film / album': 'Open Stage Covers - Vol 50' }, { id: ++id, in: true, part: 'original' })
  return { id: `missing:${isrc}`, kind: 'missing', title, why: '', family, merge: null, muso: [main], lnv: [], in_lnv: [],
    answer: { song: `S${id}`, choice: null, rows: [], by: 'app', ...answer }, done: false, new_row: null, updates: [] } as unknown as ReviewCase
}

test('the songs to link to: the song names, then the songs Not in the LNV and sent to a new row – a deleted one never', () => {
  const m = maula()
  const cover = notInLnv('Maula Mere Maula', 'maulameremaula', 'INH102308134')
  const chill = notInLnv('Maula Mere - Chill Hop', 'maulamerechillhop', 'INH102407874')
  const sent = notInLnv('Arziyan', 'arziyan', 'INH100000009', { choice: 'add', by: 'you' })
  const gone = notInLnv('Old Song', 'oldsong', 'INH100000010', { choice: 'deleted', by: 'you' })
  const fs = familiesOf([m])
  const cases = linkCasesOf([cover, chill], [sent, gone])
  assert.deepEqual(cases.map((x) => [x.c.title, x.where]), [['Maula Mere Maula', 'Not in the LNV'], ['Maula Mere - Chill Hop', 'Not in the LNV'], ['Arziyan', 'New row']])
  const ts = linkTargets(fs, cases)
  assert.deepEqual(ts.map((x) => [x.key, x.title, x.where, x.rows]), [
    ['maulameremaula', 'Maula Mere Maula', 'Songs', [50, 51]],
    [caseLinkKey(cover), 'Maula Mere Maula', 'Not in the LNV', []],
    [caseLinkKey(chill), 'Maula Mere - Chill Hop', 'Not in the LNV', []],
    [caseLinkKey(sent), 'Arziyan', 'New row', []]])
  // a song Not in the LNV is its own target – never its song name's, which a song of Songs shares
  assert.notEqual(caseLinkKey(cover), 'maulameremaula')
  assert.equal(ts[1].isrc, 'INH102308134')
})

test('a match linked to a song Not in the LNV: named in its Orginal Title, shown with that song', () => {
  const m = maula(), chill = notInLnv('Maula Mere - Chill Hop', 'maulamerechillhop', 'INH102407874')
  const fs = familiesOf([m]), cases = linkCasesOf([chill])
  const ts = linkTargets(fs, cases)
  const items = linkItems(['51'], [{ key: caseLinkKey(chill), title: chill.title }])
  const vo = { 51: { songs: (items[0].data as { songs: string[] }).songs, titles: ['Maula Mere - Chill Hop'] } }
  assert.deepEqual(linkedTitles(linkedOf(vo, ['51']), ts), ['Maula Mere - Chill Hop'])
  assert.equal(originalTitle('Maula Mere Maula', linkedTitles(linkedOf(vo, ['51']), ts)), 'Maula Mere Maula | Maula Mere - Chill Hop')
  // in the song Not in the LNV: the match linked to it, from its own song
  const here = linkedTo(caseLinkKey(chill), caseLinkKey(chill), fs, vo, cases)
  assert.deepEqual(here.map((x) => [x.title, x.rows, x.from.title, x.where, x.own]), [['Maula Mere Maula (Lofi)', [51], 'Maula Mere Maula', 'To check', false]])
  // not in the song name of the same title
  assert.deepEqual(linkedInto(fs[0], fs, vo, cases), [])
})

test('a song Not in the LNV linked to a song of Songs: an Other version there – its own Original, so only the songs it is linked to are named', () => {
  const m = maula(), chill = notInLnv('Maula Mere - Chill Hop', 'maulamerechillhop', 'INH102407874')
  const fs = familiesOf([m]), cases = linkCasesOf([chill])
  const vo = { [`m${chill.muso[0].id}`]: { songs: ['maulameremaula'], titles: ['Maula Mere Maula'] } }
  const inM = linkedInto(fs[0], fs, vo, cases)
  assert.deepEqual(inM.map((x) => [x.title, x.from.title, x.where, x.own, x.rows]), [['Maula Mere - Chill Hop', 'Maula Mere - Chill Hop', 'Not in the LNV', true, []]])
  assert.equal(originalTitle(inM[0].own ? null : inM[0].from.title, linkedTitles(linkedOf(vo, inM[0].keys), linkTargets(fs, cases))), 'Maula Mere Maula')
  // the song itself is never among its own "linked from"
  assert.deepEqual(linkedTo(caseLinkKey(chill), caseLinkKey(chill), fs, { [`m${chill.muso[0].id}`]: { songs: [caseLinkKey(chill)], titles: ['x'] } }, cases), [])
})
