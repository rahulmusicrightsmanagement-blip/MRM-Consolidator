/** v2.5.9 – step 2's Alternate Film / album (the LNV's "Alternate Movie Name"): filled by itself with the film / album
 *  names not kept, changed, typed or blanked like the Alternative work name; and a new row's (a recording beside no
 *  LNV row) Alternate title and Alternate Film / album chosen for it ("tag:m<id>:<field>"). The film rules are the
 *  server's (dataclean.film_core / other_films). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CaseRecord, Step1 } from '../src/types'
import { NO_PENDING, pendingItems } from '../src/pages/client/Families'
import type { Group } from '../src/pages/client/Families'
import { ALT_FIELDS, ALT_FILM, autoAltFilm, filmCore, filmsOf, otherFilms, sameFilm } from '../src/pages/client/editModel'
import { fieldChoices, newRowChoices } from '../src/pages/client/fieldModel'
import { PICKABLE, PICK_SHOWN } from '../src/pages/client/reviewModel'

const step = (over: Partial<Step1> = {}) => ({ source: 'Muso', cases: [], picks: {}, titles: {}, lnv_only: [], typed: [], ...over } as unknown as Step1)
const rec = (fields: Record<string, string | string[]>, row?: number, id?: number) => ({ src: row ? 'LNV' : 'Muso', ref: '', row, id, fields } as unknown as CaseRecord)
const group = (lnv: CaseRecord, recs: CaseRecord[]) =>
  ({ key: `g:${lnv.row}`, rows: [lnv.row!], entries: [], lnv, match: 'exact', recs, trs: recs, cls: 'version', def: null, chosen: true, at: 1 } as unknown as Group)

test('a film is compared without its brackets and dash part – as the server does', () => {
  assert.equal(filmCore('Ghulami (Original Motion Picture Soundtrack)'), 'Ghulami')
  assert.equal(filmCore('Aashiqui 2 - Deluxe Edition'), 'Aashiqui 2')
  assert.equal(filmCore('(Bonus)'), '(Bonus)')
  assert.ok(sameFilm('Film H', 'FILM H (Original Motion Picture Soundtrack)'))
  assert.ok(sameFilm('Dil Se', 'Dil-Se [Remastered]'))
  assert.ok(!sameFilm('Film H', 'Golden Hits'))
  assert.deepEqual(otherFilms('Film A', 'Film A', '', 'Golden Hits', 'golden hits (Vol 1)', 'Film Q | Film A'), ['Golden Hits', 'Film Q'])
  assert.deepEqual(otherFilms('', 'Film A'), ['Film A'])
})

test('the row gets the film / album names it does not keep', () => {
  const lnv = rec({ Title: 'Has A Date', 'Film / album': 'Film H' }, 9)
  const comp = rec({ Title: 'Has A Date', 'Film / album': 'Golden Hits Vol 1' }, undefined, 9)
  assert.deepEqual(filmsOf(lnv, [comp]), ['Film H', 'Golden Hits Vol 1'])
  assert.equal(autoAltFilm('Film H', lnv, filmsOf(lnv, [comp])), 'Golden Hits Vol 1')
  assert.equal(autoAltFilm('Golden Hits Vol 1', lnv, filmsOf(lnv, [comp])), 'Film H')   // Muso's kept: the LNV's is the other one
  assert.equal(autoAltFilm('Film H', lnv, filmsOf(lnv, [rec({ 'Film / album': 'Film H (Original Motion Picture Soundtrack)' })])), '')
  // the LNV's own stays first; then the row's, then a merged row's – each once, the first spelling kept
  const own = rec({ Title: 'Has A Date', 'Film / album': 'Film H', [ALT_FILM]: 'Old Name' }, 9)
  const merged = rec({ 'Film / album': 'Film Q', [ALT_FILM]: 'golden hits vol 1' }, 11)
  assert.equal(autoAltFilm('Film H', own, [...filmsOf(own, [comp]), ...filmsOf(merged, [])]), 'Old Name | Golden Hits Vol 1 | Film Q')
})

test('Alternate Film / album: chosen like the alternative work name – auto, typed, blank, the LNV’s own', () => {
  assert.ok(ALT_FIELDS.has(ALT_FILM) && ALT_FIELDS.has('Alternate title'))
  assert.equal(PICKABLE[PICKABLE.indexOf('Film / album') + 1], ALT_FILM)
  assert.ok(PICK_SHOWN.includes(ALT_FILM))
  const g = group(rec({ Title: 'Has A Date', 'Film / album': 'Film H' }, 9), [rec({ Title: 'Has A Date', 'Film / album': 'Golden Hits Vol 1' }, undefined, 9)])
  let fc = fieldChoices(ALT_FILM, g, undefined, 'Muso', 'Golden Hits Vol 1')
  assert.deepEqual([fc.def, fc.mode, fc.now, fc.opts], ['auto', 'auto', ['Golden Hits Vol 1'], []])   // Muso has none of its own to offer
  assert.equal(fc.pickOf('auto'), null)
  assert.deepEqual(fc.pickOf('blank'), [])
  fc = fieldChoices(ALT_FILM, g, ['Typed Film'], 'Muso', 'Golden Hits Vol 1')
  assert.deepEqual([fc.mode, fc.keep, fc.now], ['custom', 'custom', ['Typed Film']])
  fc = fieldChoices(ALT_FILM, g, [], 'Muso', 'Golden Hits Vol 1')
  assert.deepEqual([fc.mode, fc.now], ['blank', []])
  // the LNV has one and nothing new: its own
  const g2 = group(rec({ Title: 'X', 'Film / album': 'Film H', [ALT_FILM]: 'Old Name' }, 9), [])
  fc = fieldChoices(ALT_FILM, g2, undefined, 'Muso', 'Old Name')
  assert.deepEqual([fc.def, fc.now], ['lnv', ['Old Name']])
})

test('a new row’s alternates: what it gets by itself, typed or blank – saved for its recording', () => {
  let fc = newRowChoices('Alternate title', '', undefined, 'Muso')
  assert.deepEqual([fc.def, fc.mode, fc.now], ['blank', 'blank', []])
  fc = newRowChoices(ALT_FILM, 'Lofi Hits', undefined, 'Muso')
  assert.deepEqual([fc.def, fc.mode, fc.now, fc.keep], ['auto', 'auto', ['Lofi Hits'], 'auto'])
  fc = newRowChoices(ALT_FILM, 'Lofi Hits', '', 'Muso')
  assert.deepEqual([fc.mode, fc.now], ['blank', []])
  assert.equal(fc.pickOf('auto'), null)   // back to what it gets by itself: the choice goes
  fc = newRowChoices('Alternate title', 'Lofi Hits', 'Pyaar Lofi', 'Muso')
  assert.deepEqual([fc.mode, fc.now], ['custom', ['Pyaar Lofi']])
  fc = newRowChoices(ALT_FILM, 'Lofi Hits', 'Lofi Hits', 'Muso')
  assert.equal(fc.mode, 'auto')   // typed the very name it gets: the same
  // the queue saves it as the recording's own decision; '' – left blank; null – taken back
  const items = pendingItems({ ...NO_PENDING, tags: { 'tag:m7:Alternate title': 'Pyaar Lofi', 'tag:m7:Alternate Film / album': '', 'tag:m8:Alternate title': null } } as never, step())
  assert.deepEqual(items.filter((x) => x.key.startsWith('tag:')), [
    { key: 'tag:m7:Alternate title', choice: 'set', data: { value: 'Pyaar Lofi' } },
    { key: 'tag:m7:Alternate Film / album', choice: 'set', data: { value: '' } },
    { key: 'tag:m8:Alternate title', choice: null },
  ])
})
