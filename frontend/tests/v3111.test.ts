/** v3.11.1 – a cell can be left blank by hand (never a title or an ISRC); an instrumental needs no composer or lyricist. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blankSong, problems, typedPatch, typedPatchProblem } from '../src/pages/client/addSongModel'
import { albumPlan, destKey } from '../src/pages/client/albumModel'
import { copyPlan, realChanges } from '../src/pages/client/copyModel'
import { MUSO_FIELDS, editItem, mustOf } from '../src/pages/client/editModel'
import type { CaseRecord } from '../src/types'

const song = { ...blankSong('A', 'Alpha'), title: 'T', album: 'Al', isrc: 'INH100510220', links: ['https://x.y/z'], place: 'version' as const }
const p = (name: string) => ({ name, ipi: '' })
const full = { ...song, people: { ...song.people, composers: [p('C')] } }

test('only a title and an ISRC cannot be emptied', () => {
  assert.deepEqual(MUSO_FIELDS.filter((f) => mustOf(f)), ['Title', 'ISRC'])
  const r = { id: 3, src: 'Muso', ref: 'r', fields: { Composer: ['C'], 'Film / album': 'Al' } } as unknown as CaseRecord
  assert.deepEqual(editItem(r, 'Composer', []), { key: 'muso:3:Composer', choice: 'set', data: { value: [] } })
  assert.deepEqual(editItem(r, 'Film / album', []), { key: 'muso:3:Film / album', choice: 'set', data: { value: '' } })
})
test('an instrumental needs no composer or lyricist; any other song does', () => {
  assert.ok(problems(song).composers)
  assert.ok(problems({ ...song, more: { WORKTYPE: 'Vocals' } }).composers)
  for (const w of ['Instrumental', 'INSTRUMENTAL MUSIC']) assert.deepEqual(problems({ ...song, more: { WORKTYPE: w } }), {})
  assert.ok(problems({ ...song, isrc: '', title: '', more: { WORKTYPE: 'Instrumental' } }).isrc)
})
test('a song added by hand: a field emptied stays blank, filled again it is no longer', () => {
  for (const [fl, k] of [['Film / album', 'album'], ['Link', 'links'], ['Composer', 'people']]) {
    const x = typedPatch(full, fl, [])
    assert.deepEqual(x.blank, [k]); assert.equal(typedPatchProblem(x), '')
    assert.equal(typedPatch(x, fl, ['https://a.b/c']).blank, undefined)
  }
  assert.equal(typedPatchProblem(typedPatch(full, 'Title', [])), 'Title is required')
  assert.equal(typedPatchProblem(typedPatch(full, 'ISRC', [])), 'ISRC is required')
})
test('Bulk edit and Copy details: blanked by hand goes in, a title or ISRC never empties', () => {
  const col = (key: string, v: Record<string, string[]>) => ({ key, label: key, note: '', tone: 'version' as const, values: v, can: () => true })
  const songs = [{ id: 's', title: 'S', cols: [col('a', { Language: ['Hindi'], Composer: ['C'], ISRC: ['X'] })] }]
  const plan = (o: object) => albumPlan({ songs, dest: new Set([destKey('s', 'a')]), fields: ['Language', 'Composer', 'ISRC'], values: {}, blanks: false, off: new Set(), from: null, ...o }).changes.map((c) => c.field)
  assert.deepEqual(plan({}), [])
  assert.deepEqual(plan({ blankOk: new Set(['Language', 'ISRC']) }), ['Language'])
  assert.deepEqual(plan({ blanks: true }), ['Language', 'Composer'])
  assert.deepEqual(realChanges(copyPlan(col('b', {}), songs[0].cols, ['Composer', 'ISRC'])).map((c) => c.field), ['Composer'])
})
