// v2.5.16: Add a song – several songs ticked at once. "Add to <song>" puts each on its To check list (a song Not in the
// LNV becomes versions of it, to check; this song's own answer "not this song" is put back); "Create new row" answers
// each song Not in the LNV (or deleted) New row. A song of this song still in it can take neither.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CaseRecord, ReviewCase, Step1 } from '../src/types'
import { NO_PENDING, familiesOf } from '../src/pages/client/Families'
import { addToSongItems, canAddToSong, canNewRow, newRowPickItems, picksFor } from '../src/pages/client/addSongModel'

const rec = (f: Record<string, string | string[]>, x: Partial<CaseRecord> = {}): CaseRecord => ({ src: 'Muso', ref: 'r', fields: f, ...x } as CaseRecord)
const lnv = (n: number, f: Record<string, string | string[]>, level: 'exact' | 'possible' = 'possible'): CaseRecord =>
  rec(f, { src: 'LNV', ref: `Row ${n}`, row: n, check: { writers: 'same', publisher: 'same', level } })
const step = (cases: ReviewCase[]) => ({ source: 'Muso', cases, picks: {}, titles: {}, lnv_only: [], typed: [] } as unknown as Step1)
let id = 1600

function maula(): ReviewCase {
  const main = rec({ Title: 'Maula Mere Maula', ISRC: ['INH100000001'] }, { id: ++id, in: true, part: 'original' })
  const lofi = rec({ Title: 'Maula Mere Maula (Lofi)', ISRC: ['INH100000002'] }, { id: ++id, in: true, part: 'version', version: 'Lofi', lnv_row: 51 })
  return { id: 'M', kind: 'check', title: 'Maula Mere Maula', why: '', family: 'maulameremaula', merge: null, muso: [main, lofi],
    lnv: [lnv(50, { Title: 'Maula Mere Maula', ISRC: ['INH100000001'] }, 'exact')],
    in_lnv: [{ key: 'version:L', type: 'Lofi', row: 51, muso: lofi, lnv: lnv(51, { Title: 'Maula Mere Maula (Lofi)', ISRC: ['INH100000002'] }), isrc: true, album: true, year: true, answer: null }],
    answer: { song: 'M', choice: 'same', rows: [50], by: 'app' }, done: true, auto: true, new_row: null, updates: [] } as unknown as ReviewCase
}
function notInLnv(title: string, isrc: string, answer: Partial<ReviewCase['answer']> = {}): ReviewCase {
  const main = rec({ Title: title, ISRC: [isrc] }, { id: ++id, in: true, part: 'original' })
  const ver = rec({ Title: `${title} (Slowed)`, ISRC: [`${isrc.slice(0, 11)}9`] }, { id: ++id, in: true, part: 'version', version: 'Slowed' })
  return { id: `missing:${isrc}`, kind: 'missing', title, why: '', family: 'x' + isrc, merge: null, muso: [main, ver], lnv: [], in_lnv: [],
    answer: { song: isrc, choice: null, rows: [], by: null, ...answer }, done: false, new_row: null, updates: [] } as unknown as ReviewCase
}
/** "Maula Mere Maula" with a match answered "not this song" (sent to a new row): under Not a match. */
function sentAway(): ReviewCase {
  const main = rec({ Title: 'Maula Mere Maula (Cover)', ISRC: ['INH100000005'] }, { id: ++id, in: true, part: 'original' })
  return { id: 'missing:INH100000005', kind: 'missing', title: 'Maula Mere Maula (Cover)', why: '', family: 'maulameremaula', merge: null, muso: [main], lnv: [], in_lnv: [],
    was: [lnv(52, { Title: 'Maula Mere Maula (Cover)' }, 'exact')], answer: { song: 'C', choice: 'add', rows: [], by: 'you' }, done: true, new_row: null, updates: [] } as unknown as ReviewCase
}

test('what a ticked song can take: Add to the song, Create new row – a song of this one still in it neither', () => {
  const m = maula(), a = notInLnv('Chill Hop', 'INH102407874'), out = sentAway()
  const fs = familiesOf([m, out]), f = fs[0]
  const picks = picksFor(f, fs, [a], NO_PENDING)
  const by = (k: string) => picks.filter((x) => x.kind === k)
  const own = by('here').filter((x) => !x.o), back = by('here').filter((x) => x.o)
  assert.ok(own.length >= 1 && back.length === 1, JSON.stringify(picks.map((x) => [x.kind, x.title])))
  assert.deepEqual(own.map((x) => [canAddToSong(x), canNewRow(x)]), own.map(() => [false, false]))
  assert.deepEqual([canAddToSong(back[0]), canNewRow(back[0])], [true, false])
  assert.deepEqual([canAddToSong(by('new')[0]), canNewRow(by('new')[0])], [true, true])
})

test('Add to the song: songs Not in the LNV join it to check – every recording, no section yet; Not a match is put back', () => {
  const m = maula(), a = notInLnv('Chill Hop', 'INH102407874'), b = notInLnv('Deep House', 'INH102407072'), out = sentAway()
  const d = step([m, out, a, b])
  const fs = familiesOf([m, out]), f = fs[0]
  const picks = picksFor(f, fs, [a, b], NO_PENDING)
  const ticked = picks.filter((x) => x.kind === 'new' || x.o || (x.kind === 'here' && !x.o))
  const items = addToSongItems(ticked, f, d)
  const maps = items.filter((x) => x.key.startsWith('map:'))
  assert.deepEqual(maps.map((x) => x.key).sort(), [...a.muso, ...b.muso].map((r) => `map:${r.id}`).sort())
  assert.ok(maps.every((x) => x.choice === 'join' && (x.data as { to: number }).to === m.muso[0].id))
  // to check there: no section chosen for them
  assert.ok(!items.some((x) => x.key.startsWith('class:m') && [...a.muso, ...b.muso].some((r) => x.key === `class:m${r.id}`)), JSON.stringify(items))
  // the answer "not this song" taken back
  assert.ok(items.some((x) => x.key === 'missing:C' && x.choice === null), JSON.stringify(items))
  // one of its own still in it: nothing
  assert.deepEqual(addToSongItems(picks.filter((x) => x.kind === 'here' && !x.o), f, d), [])
})

test('Create new row: each song Not in the LNV (or deleted) is answered New row, once; the others are left as they are', () => {
  const m = maula(), a = notInLnv('Chill Hop', 'INH102407874'), del = notInLnv('Gone Song', 'INH100000077', { choice: 'deleted', by: 'you' })
  const d = step([m, a, del])
  const fs = familiesOf([m]), f = fs[0]
  const picks = picksFor(f, fs, [a], NO_PENDING, [del])
  const items = newRowPickItems([...picks, ...picks], d)
  assert.deepEqual(items.filter((x) => x.key.startsWith('missing:')).map((x) => [x.key, x.choice]).sort(), [['missing:INH100000077', 'add'], ['missing:INH102407874', 'add']])
  assert.ok(items.filter((x) => x.key.startsWith('link:')).every((x) => x.choice === 'none'))
  assert.deepEqual(newRowPickItems(picks.filter((x) => x.kind === 'here'), d), [])
})
