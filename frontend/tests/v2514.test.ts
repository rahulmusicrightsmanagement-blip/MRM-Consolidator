// v2.5.14: Add a song finds this song's own matches (to check, beside no LNV row, "not this song") and the songs sent
// to a new row or deleted – by title and by ISRC; the ISRC typed for a new song names the sheet songs that have it.
// A match linked to other songs (a medley, a mashup …): shown there as an Other version, its Orginal Title names each
// song with " | " between.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CaseRecord, ReviewCase, Step1 } from '../src/types'
import { NO_PENDING, familiesOf } from '../src/pages/client/Families'
import { addItems, blankSong, hereItems, picksFor, picksWithIsrc } from '../src/pages/client/addSongModel'
import { linkItems, linkKeyOfRec, linkKeysOfGroup, linkTargets, linkedInto, linkedOf, linkedTitles, originalGroupOf, originalTitle } from '../src/pages/client/linkModel'

const rec = (f: Record<string, string | string[]>, x: Partial<CaseRecord> = {}): CaseRecord => ({ src: 'Muso', ref: 'r', fields: f, ...x } as CaseRecord)
const lnv = (n: number, f: Record<string, string | string[]>, level: 'exact' | 'possible' = 'possible'): CaseRecord =>
  rec(f, { src: 'LNV', ref: `Row ${n}`, row: n, check: { writers: 'same', publisher: 'same', level } })
const step = (cases: ReviewCase[], x: Partial<Step1> = {}) => ({ source: 'Muso', cases, picks: {}, titles: {}, lnv_only: [], typed: [], ...x } as unknown as Step1)
let id = 1400

/** "Beete Lamhein" – its Original (LNV row 401) and a Remix the LNV has on row 402 (to check). */
function beete(): ReviewCase {
  const main = rec({ Title: 'Beete Lamhein', ISRC: ['INS180700001'] }, { id: ++id, in: true, part: 'original' })
  const mix = rec({ Title: 'Beete Lamhein (Recharged Remix)', ISRC: ['INS180702946'] }, { id: ++id, in: true, part: 'version', version: 'Remix', lnv_row: 402 })
  return { id: 'B', kind: 'check', title: 'Beete Lamhein', why: '', family: 'betelamhein', merge: null, muso: [main, mix],
    lnv: [lnv(401, { Title: 'Beete Lamhein', ISRC: ['INS180700001'] }, 'exact')],
    in_lnv: [{ key: 'version:X', type: 'Remix', row: 402, muso: mix, lnv: lnv(402, { Title: 'Beete Lamhein (Recharged Remix)', ISRC: ['INS180702946'] }), isrc: true, album: true, year: true, answer: null }],
    answer: { song: 'B', choice: 'same', rows: [401], by: 'app' }, done: true, auto: true, new_row: null, updates: [] } as unknown as ReviewCase
}
/** "Aadat" – one exact match, LNV row 23, which holds the Remix's ISRC in a society column (not its own ISRC cell). */
function aadat(): ReviewCase {
  const main = rec({ Title: 'Aadat', ISRC: ['INS180500001'] }, { id: ++id, in: true, part: 'original' })
  return { id: 'A', kind: 'check', title: 'Aadat', why: '', family: 'adat', merge: null, muso: [main],
    lnv: [lnv(23, { Title: 'Aadat', ISRC: ['INS180500001', 'INS180702946'] }, 'exact')], in_lnv: [],
    answer: { song: 'A', choice: 'same', rows: [23], by: 'app' }, done: true, auto: true, new_row: null, updates: [] } as unknown as ReviewCase
}
/** "Tere Bin" – sent to a new row by the reviewer (no LNV row of its own any more). */
function sentAway(choice: 'add' | 'deleted' = 'add'): ReviewCase {
  const main = rec({ Title: 'Tere Bin', ISRC: ['INS180900009'] }, { id: ++id, in: true, part: 'original' })
  return { id: `missing:${id}`, kind: 'missing', title: 'Tere Bin', why: '', family: 'terebin', merge: null, muso: [main], lnv: [], in_lnv: [],
    was: [lnv(77, { Title: 'Tere Bin' }, 'possible')], answer: { song: `T${id}`, choice, rows: [], by: 'you' }, done: true, new_row: null, updates: [] } as unknown as ReviewCase
}

test('Add a song: this song’s own matches are offered too – a version still to check is found by title and by ISRC', () => {
  const fs = familiesOf([beete(), aadat()])
  const f = fs.find((x) => x.id === 'f:betelamhein')!
  const picks = picksFor(f, fs, [], NO_PENDING)
  const here = picks.filter((x) => x.kind === 'here')
  assert.deepEqual(here.map((x) => [x.rows, x.where]).sort(), [[[401], 'To check'], [[402], 'To check']].sort())
  assert.ok(picks.some((x) => x.kind !== 'here' && x.from === 'Aadat'), 'the other songs stay offered')
  // the ISRC typed: the sheet song whose own recording has it comes first, before the LNV row holding it elsewhere
  const hits = picksWithIsrc('ins180702946', picks)
  assert.deepEqual(hits.map((x) => [x.kind, x.rows]), [['here', [402]], ['exact', [23]]])
  assert.deepEqual(picksWithIsrc('INS18070294', picks), [])   // not a whole ISRC yet
  // the recording matched to several rows by that ISRC: the row holding fewest ISRCs (its own) first
  const own = hits[0], orig = { ...hits[1], g: { ...hits[1].g!, recs: own.g!.recs } }
  assert.deepEqual(picksWithIsrc('INS180702946', [orig, own]).map((x) => x.rows), [[402], [23]])
})

test('Add a song: a song sent to a new row or deleted is offered – it joins this song checked as an Other version', () => {
  const b = beete(), t = sentAway(), del = sentAway('deleted')
  const fs = familiesOf([b])
  const f = fs[0]
  const picks = picksFor(f, fs, [], NO_PENDING, [t, del])
  const gone = picks.filter((x) => x.kind === 'newrow' || x.kind === 'deleted')
  assert.deepEqual(gone.map((x) => [x.kind, x.title, x.rows]), [['newrow', 'Tere Bin', [77]], ['deleted', 'Tere Bin', [77]]])
  assert.deepEqual(picksWithIsrc('INS180900009', picks).map((x) => x.kind).sort(), ['deleted', 'newrow'])
  const items = addItems(gone[0], f, step([b]))
  assert.equal(items[0].key, `map:${t.muso[0].id}`)
  assert.equal(items[0].choice, 'join')
  assert.ok(items.some((x) => x.key === `class:m${t.muso[0].id}` && x.choice === 'version'), JSON.stringify(items))
})

test('a pick of this song’s own: one still to check is checked as an Other version; one checked already – nothing', () => {
  const b = beete()
  const d = step([b])
  const f = familiesOf([b])[0]
  const pick = picksFor(f, [f], [], NO_PENDING).find((x) => x.kind === 'here' && x.rows[0] === 402)!
  const items = hereItems(pick, d)
  const cls = items.find((x) => x.key === 'class:402')
  assert.ok(cls, JSON.stringify(items))
  assert.equal(cls!.choice, 'version')
  assert.equal((cls!.data as { type?: string }).type, 'Remix')
  // checked as an Other version already: nothing more to save
  const f2 = familiesOf([b], [], [], { 'class:402': 'version' })[0]
  const p2 = picksFor(f2, [f2], [], NO_PENDING).find((x) => x.kind === 'here' && x.rows[0] === 402)!
  assert.equal(p2.where, 'Other version')
  assert.deepEqual(hereItems(p2, d), [])
})

test('a song typed by hand has its Alternative work name and Alternate Film / album, blank to start', () => {
  const t = blankSong('B', 'Beete Lamhein')
  assert.equal(t.alt_title, '')
  assert.equal(t.alt_movie, '')
})

test('link: the keys of a card (each LNV row) and of a recording beside no LNV row', () => {
  assert.deepEqual(linkKeysOfGroup({ rows: [402, 403] }), ['402', '403'])
  assert.equal(linkKeyOfRec({ id: 55 }), 'm55')
  const vo = { 403: { songs: ['adat'], titles: ['Aadat'] }, m55: { songs: [], titles: [] } }
  assert.deepEqual(linkedOf(vo, ['402', '403']), { songs: ['adat'], titles: ['Aadat'] })
  assert.equal(linkedOf(vo, ['m55']), null)
  assert.equal(linkedOf(undefined, ['402']), null)
})

test('link: Orginal Title – its own Original (unless it is it) and each linked song once, " | " between', () => {
  assert.equal(originalTitle('Beete Lamhein', ['Aadat', 'Tere Bin']), 'Beete Lamhein | Aadat | Tere Bin')
  assert.equal(originalTitle(null, ['Aadat', 'Tere Bin']), 'Aadat | Tere Bin')
  assert.equal(originalTitle('Aadat', ['aadat', ' Tere Bin ']), 'Aadat | Tere Bin')
  assert.equal(originalTitle('Aadat', []), 'Aadat')
  assert.equal(originalTitle(null, []), '')
})

test('link: what is saved – each key the songs and their titles; none – the link goes', () => {
  assert.deepEqual(linkItems(['402', '403'], [{ key: 'adat', title: 'Aadat' }, { key: 'terebin', title: 'Tere Bin' }]), [
    { key: 'versionof:402', choice: 'set', data: { songs: ['adat', 'terebin'], value: ['Aadat', 'Tere Bin'] } },
    { key: 'versionof:403', choice: 'set', data: { songs: ['adat', 'terebin'], value: ['Aadat', 'Tere Bin'] } }])
  assert.deepEqual(linkItems(['m9'], []), [{ key: 'versionof:m9', choice: null }])
})

test('link: shown in each song linked as an Other version – with the title each song has now', () => {
  const b = beete(), a = aadat()
  const fs = familiesOf([b, a])
  const fa = fs.find((x) => x.id === 'f:adat')!, fb = fs.find((x) => x.id === 'f:betelamhein')!
  const mixId = b.muso[1].id!
  const vo = { 402: { songs: ['adat', 'gone'], titles: ['Aadat (old)', 'A song gone'] } }
  assert.deepEqual(linkedTitles(linkedOf(vo, ['402']), linkTargets(fs)), ['Aadat', 'A song gone'])
  const inA = linkedInto(fa, fs, vo)
  assert.deepEqual(inA.map((x) => [x.from.title, x.rows, x.title, x.where, x.isrc]), [['Beete Lamhein', [402], 'Beete Lamhein (Recharged Remix)', 'To check', 'INS180702946']])
  assert.deepEqual(linkedInto(fb, fs, vo), [])   // not in its own song
  // a recording beside no LNV row, linked by its id
  const vo2 = { [`m${mixId}`]: { songs: ['betelamhein'], titles: ['Beete Lamhein'] } }
  assert.deepEqual(linkedInto(fb, fs, vo2), [])
  assert.deepEqual(linkedInto(fa, fs, {}), [])
})

test('link: the card that is its song’s Original – the one put in Original, else the main version’s row (as the download)', () => {
  const b = beete()
  assert.deepEqual(originalGroupOf(familiesOf([b])[0])?.rows, [401])
  assert.deepEqual(originalGroupOf(familiesOf([b], [], [], { 'class:402': 'exact' })[0])?.rows, [402])
  const t = familiesOf([sentAway()])[0]
  assert.equal(originalGroupOf(t), null)
})
