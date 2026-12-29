/** v2.5.17 – a typed song in Original or Other version ("Added by …"), linked like any version; CAE / IPI optional;
 *  drafts of work not saved kept 24 hours. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CaseRecord, ReviewCase, TypedSong } from '../src/types'
import { blankSong, linksOf, problems, typedBy, typedEditable, typedField, typedIn, typedKind, typedLinkKey, typedPatch, typedPatchProblem, typedPlace } from '../src/pages/client/addSongModel'
import { NO_PENDING, familiesOf, familyKey, openOf } from '../src/pages/client/Families'
import { linkedTo } from '../src/pages/client/linkModel'
import { dropDraft, keepDraft, purgeDrafts, readDraft } from '../src/lib/unsaved'

const rec = (f: Record<string, string | string[]>, x: Partial<CaseRecord> = {}): CaseRecord => ({ src: 'Muso', ref: 'r', fields: f, ...x } as CaseRecord)
const row = (n: number, title: string, level: 'exact' | 'possible' = 'possible'): CaseRecord =>
  rec({ Title: title, ISRC: [`INH10051${String(1000 + n)}`] }, { src: 'LNV', row: n, check: { writers: 'same', publisher: 'same', level } })
let id = 0
const song = (title: string, key: string, family: string, lnv: CaseRecord[]): ReviewCase => ({
  id: key, kind: 'check', title, why: '', family, merge: null, lnv,
  muso: [rec({ Title: title, ISRC: lnv.filter((l) => l.check?.level === 'exact').flatMap((l) => l.fields.ISRC as string[]) }, { id: ++id, in: true, part: 'original' })],
  answer: { song: key, choice: null, rows: [], by: null }, done: false, new_row: null, updates: [] } as unknown as ReviewCase)
const typed = (family: string, key: string, title: string, more: Partial<TypedSong['data']> = {}): TypedSong => ({ key, family, to: 'A', to_title: 'Alpha', rows: [], add: null,
  record: rec({ Title: title, ISRC: ['INH100510220'] }), data: { ...blankSong('A', 'Alpha'), title, album: 'Al', isrc: 'INH100510220', links: ['https://x.y/z'], ...more } })

test('a typed song is in Original or Other version – one typed before v2.5.17 is an Other version', () => {
  const old = typed('alpha', 'song:aa', 'Alpha Remix')
  assert.equal(typedPlace({ data: { ...old.data, place: undefined } }), 'version')
  assert.equal(typedPlace(typed('alpha', 'song:bb', 'Alpha', { place: 'original' })), 'original')
  // its kind: the one picked, else what its title says
  assert.equal(typedKind(old), 'Remix')
  assert.equal(typedKind(typed('alpha', 'song:cc', 'Alpha Remix', { place: 'version', kind: 'Lofi' })), 'Lofi')
  // who added it ("you" for one typed before)
  assert.equal(typedBy(old), 'you')
  assert.equal(typedBy(typed('alpha', 'song:dd', 'A', { by: 'Raju' })), 'Raju')
  assert.equal(typedLinkKey(old), 'taa')
})

test('the sections count the typed songs: Original and Other version', () => {
  const a = song('Alpha', 'A', 'alpha', [row(1, 'Alpha', 'exact')])
  const ts = [typed('alpha', 'song:1', 'Alpha Remix', { place: 'version', kind: 'Remix' }), typed('alpha', 'song:2', 'Alpha (Film cut)', { place: 'original' }),
    typed('alpha', 'song:3', 'Alpha Lofi')]
  const f = familiesOf([a], ts)[0]
  assert.equal(f.typed.length, 3)
  assert.deepEqual([typedIn(f.typed, 'original').length, typedIn(f.typed, 'version').length], [1, 2])
  const o = openOf(NO_PENDING, f)
  assert.deepEqual([o.exact, o.version], [1, 2])
})

test('a typed song in Other version linked to another song shows there – Added by a reviewer', () => {
  const a = song('Alpha', 'A', 'alpha', [row(1, 'Alpha', 'exact')]), b = song('Beta', 'B', 'beta', [row(2, 'Beta', 'exact')])
  const t = typed('alpha', 'song:ab12', 'Alpha Beta Mashup', { place: 'version', kind: 'Medley / Mashup' })
  const fams = familiesOf([a, b], [t])
  const beta = fams.find((f) => f.title === 'Beta')!
  const vo = { [typedLinkKey(t)]: { songs: [familyKey(beta)], titles: ['Beta'] } }
  const hits = linkedTo(familyKey(beta), beta.id, fams, vo)
  assert.equal(hits.length, 1)
  assert.equal(hits[0].t?.key, 'song:ab12')
  assert.equal(hits[0].title, 'Alpha Beta Mashup')
  // one put in Original is the song itself: not offered as a version of another
  const orig = { ...t, data: { ...t.data, place: 'original' as const } }
  assert.equal(linkedTo(familyKey(beta), beta.id, familiesOf([a, b], [orig]), vo).length, 0)
})

test('a typed song: where it goes is asked; a CAE / IPI number is optional (8 to 11 digits when typed)', () => {
  const t = { ...blankSong('A', 'Alpha'), title: 'T', album: 'A', isrc: 'INH100510220', links: ['https://open.spotify.com/track/1'],
    people: { ...blankSong('A', 'Alpha').people, composers: [{ name: 'Mithoon', ipi: '' }], authors: [{ name: 'Abdel Achahbar', ipi: '' }] } }
  assert.deepEqual(Object.keys(problems(t)), ['place'])
  assert.deepEqual(problems({ ...t, place: 'original' }), {})
  assert.deepEqual(problems({ ...t, place: 'version' }), {})
  assert.match(problems({ ...t, place: 'version', people: { ...t.people, composers: [{ name: 'Mithoon', ipi: '123' }] } }).composers, /8 to 11 digits/)
  assert.match(problems({ ...t, place: 'version', people: { ...t.people, composers: [], authors: [] } }).composers, /At least one composer or lyricist is required/)
})

test('work not saved is kept as a draft for 24 hours, then removed', () => {
  class Mem { [k: string]: unknown
    getItem(k: string) { return Object.prototype.hasOwnProperty.call(this, k) ? this[k] as string : null }
    setItem(k: string, v: string) { this[k] = String(v) }
    removeItem(k: string) { delete this[k] } }
  ;(globalThis as unknown as { localStorage: Mem }).localStorage = new Mem()
  keepDraft('review:1', '2 changes', { cls: { 'class:5': 'version' } })
  const d = readDraft<{ cls: Record<string, string> }>('review:1')
  assert.deepEqual(d?.data, { cls: { 'class:5': 'version' } })
  assert.equal(d?.label, '2 changes')
  // a day later it is gone – read or purged
  const later = Date.now() + 24 * 60 * 60 * 1000 + 1000
  assert.equal(readDraft('review:1', later), null)
  keepDraft('typed:1:f:a:new', 'a song', { title: 'T' })
  keepDraft('typed:1:f:b:new', 'a song', { title: 'U' })
  purgeDrafts(later)
  assert.equal(readDraft('typed:1:f:a:new'), null)
  keepDraft('x', 'y', 1)
  dropDraft('x')
  assert.equal(readDraft('x'), null)
})

test('a typed song\'s fields with their pencils: read and changed one at a time, kept by the form\'s rules', () => {
  const t = typed('alpha', 'song:dd', 'Alpha', {
    isrc: 'INH100510220 | INH100510221', alt_title: 'A | B',
    people: { composers: [{ name: 'Serop Milkon', ipi: '00123456789', perf: 50 }], authors: [{ name: 'Abdel', ipi: '' }], singers: [], publishers: [] },
    more: { RELEASEYEARYYYY: '2013', DURATIONHHMMSS: '00:04:21', LANGUAGE: 'Hindi' },
  }).data
  assert.deepEqual(typedField(t, 'ISRC'), ['INH100510220', 'INH100510221'])
  assert.deepEqual(typedField(t, 'Alternate title'), ['A | B'])
  assert.deepEqual(typedField(t, 'Composer'), ['Serop Milkon'])
  assert.deepEqual(typedField(t, 'Year'), ['2013'])
  assert.deepEqual(typedField(t, 'Duration'), ['04:21'])
  assert.deepEqual(typedField(t, 'Language'), ['Hindi'])
  assert.ok(typedEditable('Composer') && typedEditable('Release date') && typedEditable('Link') && !typedEditable('ISWC'))
  // a name corrected keeps its CAE / IPI and shares; a name added has none
  const fixed = typedPatch(t, 'Composer', ['Serop Milkon Jr'])
  assert.deepEqual(fixed.people.composers, [{ name: 'Serop Milkon Jr', ipi: '00123456789', perf: 50 }])
  const two = typedPatch(t, 'Composer', ['Serop Milkon', 'Asha'])
  assert.equal(two.people.composers[0].ipi, '00123456789')
  assert.equal(two.people.composers[1].ipi, '')
  // values into the LNV's own columns: a length as HH:MM:SS, blank takes it away
  assert.equal(typedPatch(t, 'Duration', ['75:30']).more.DURATIONHHMMSS, '01:15:30')
  assert.equal(typedPatch(t, 'Release date', ['08-05-2013']).more.DATEOFRELEASEDDMMYYYY, '08-05-2013')
  assert.ok(!('LANGUAGE' in typedPatch(t, 'Language', []).more))
  assert.equal(typedPatch(t, 'ISRC', ['INH100510222']).isrc, 'INH100510222')
  assert.deepEqual(typedPatch(t, 'Link', linksOf('https://a.b/c, https://d.e/f https://a.b/c')).links, ['https://a.b/c', 'https://d.e/f'])
  // what the form needs stays needed – where it goes aside (a song typed before v2.5.17 has none)
  assert.equal(typedPatchProblem({ ...typedPatch(t, 'ISRC', []), place: '' }), 'ISRC is required')
  // v3.11.1: emptied with the pencil, they are left blank (only a title and an ISRC are always needed)
  assert.equal(typedPatchProblem(typedPatch(typedPatch(t, 'Composer', []), 'Lyricist', [])), '')
  assert.equal(typedPatchProblem({ ...typedPatch(t, 'Album', ['X']), place: '' }), '')
})
