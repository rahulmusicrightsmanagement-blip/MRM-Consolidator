/** v3.2.0 – the song list's "Match on": ISRC, song name, movie, composer, lyricist, singer, label, year – each LNV row of
 *  a song compared with its main version. Before, a row was compared with the recordings matched to it by their ISRC,
 *  so "ISRC match" held every song matched by ISRC (160 of 160). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CaseRecord, ReviewCase } from '../src/types'
import { caseFacts, familiesOf, familyFacts } from '../src/pages/client/Families'
import { FACT_NAME, MATCH_ON, matchesOn, sharesField } from '../src/pages/client/matchModel'

const rec = (f: Record<string, string | string[]>, x: Partial<CaseRecord> = {}): CaseRecord => ({ src: 'Muso', ref: 'r', fields: f, ...x } as CaseRecord)
const lnv = (n: number, f: Record<string, string | string[]>, level: 'exact' | 'possible' = 'possible'): CaseRecord =>
  rec(f, { src: 'LNV', ref: `Row ${n}`, row: n, check: { writers: 'same', publisher: 'same', level } })
const MAIN = 'INAA10000001', REMIX = 'INAA10000009'
let id = 900
const MAIN_FIELDS = { Title: 'Aaj Zid', ISRC: [MAIN], 'Film / album': 'Aksar 2 (Original Motion Picture Soundtrack)', Composer: ['Mithoon'],
  Lyricist: ['Sayeed Quadri'], Singer: ['Arijit Singh'], Label: 'Zee Music Company', Year: '2017' }
/** A song whose one LNV row is a remix matched by ITS OWN ISRC: nothing but the ISRC of the remix recording is shared. */
function song(rows: CaseRecord[], over: Partial<ReviewCase> = {}): ReviewCase {
  const main = rec(MAIN_FIELDS, { id: ++id, in: true, part: 'original' })
  const remix = rec({ Title: 'Aaj Zid - Remix', ISRC: [REMIX] }, { id: ++id, in: true, part: 'version', version: 'Remix', lnv_row: rows[0]?.row ?? null })
  return { id: `S${id}`, kind: 'check', title: 'Aaj Zid', why: '', family: `aajzid${id}`, merge: null, muso: [main, remix], lnv: rows, in_lnv: [],
    answer: { song: 'A', choice: 'same', rows: rows.map((r) => r.row), by: 'app' }, done: false, auto: false, new_row: null, updates: [], ...over } as unknown as ReviewCase
}

test('the filter has the eight matches, each named', () => {
  assert.deepEqual(MATCH_ON.map((m) => m.key), ['isrc', 'title', 'film', 'composer', 'lyricist', 'singer', 'label', 'year'])
  assert.deepEqual(Object.values(FACT_NAME), ['ISRC match', 'Song name match', 'Movie name match', 'Composer match', 'Lyricist match', 'Singer match', 'Label match', 'Year match'])
  assert.ok(MATCH_ON.every((m) => m.hint.length > 10))
})

test('bug: a row matched by a version’s ISRC is no ISRC match of the song – it is compared with the main version', () => {
  const f = familiesOf([song([lnv(5, { Title: 'Different Song', ISRC: [REMIX], Singer: ['Nobody'] }, 'exact')])])[0]
  assert.equal(familyFacts(f).isrc, false)
  assert.equal(familyFacts(f).title, false)
  const g = familiesOf([song([lnv(6, { Title: 'AAJ ZID', ISRC: [REMIX, MAIN] }, 'exact')])])[0]
  assert.equal(familyFacts(g).isrc, true)   // one of the row's ISRCs is the main version's
  assert.equal(familyFacts(g).title, true)  // case and spelling aside
})

test('each field: shared when any LNV row has it in common with the main version', () => {
  const main = rec(MAIN_FIELDS)
  const all = matchesOn(main, [lnv(1, { Title: 'Aaj Zidd', ISRC: ['ina-a1-00-00001'], 'Film / album': 'Aksar 2', Composer: ['MITHOON'], Lyricist: ['Sayeed Quadri', 'X'],
    Singer: ['Arijit  Singh'], Label: 'Zee Music Co.', Year: '2017-05-01' })])
  assert.deepEqual(all, { isrc: true, title: true, film: true, composer: true, lyricist: true, singer: true, label: true, year: true })
  const none = matchesOn(main, [lnv(2, { Title: 'Tum Hi Ho', ISRC: ['INXX00000000'], 'Film / album': 'Aashiqui 2', Composer: ['Ankit Tiwari'], Lyricist: ['Kumaar'],
    Singer: ['Shreya Ghoshal'], Label: 'T-Series', Year: '2013' })])
  assert.deepEqual(none, { isrc: false, title: false, film: false, composer: false, lyricist: false, singer: false, label: false, year: false })
  // spread over rows: one row has the singer, another the year
  const spread = matchesOn(main, [lnv(3, { Singer: ['Arijit Singh'] }), lnv(4, { Year: '2017' })])
  assert.equal(spread.singer && spread.year && !spread.isrc, true)
})

test('blank on either side is no match; no main version or no rows – nothing', () => {
  assert.equal(sharesField('Composer', rec({ Composer: [] }), rec({ Composer: ['A'] })), false)
  assert.equal(sharesField('ISRC', rec({ ISRC: [''] }), rec({ ISRC: [''] })), false)
  assert.deepEqual(Object.values(matchesOn(null, [lnv(1, MAIN_FIELDS)])).some(Boolean), false)
  assert.deepEqual(Object.values(matchesOn(rec(MAIN_FIELDS), [])).some(Boolean), false)
})

test('label words, T-Series = Super Cassettes; a movie in “From "X"”; an IPI name counts for a person', () => {
  assert.equal(sharesField('Label', rec({ Label: 'T-Series' }), rec({ Label: 'Super Cassettes Industries Ltd' })), true)
  assert.equal(sharesField('Label', rec({ Label: 'Saregama' }), rec({ Label: 'Universal Music Publishing Pvt Ltd' })), false)
  assert.equal(sharesField('Film / album', rec({ 'Film / album': 'Jo Tum Saath Ho (From "Salaam Venky")' }), rec({ 'Film / album': 'Salaam Venky' })), true)
  assert.equal(sharesField('Film / album', rec({ 'Film / album': 'Darkhaast' }), rec({ 'Film / album': 'Shivaay' })), false)
  const ipi = rec({ Lyricist: ['MM'] }, { ipi: { Lyricist: { names: ['Manoj Muntashir'], ids: ['1'] } } })
  assert.equal(sharesField('Lyricist', ipi, rec({ Lyricist: ['Manoj Muntashir'] })), true)
  assert.equal(sharesField('Year', rec({ Year: '2020' }), rec({ Year: '2022' })), false)
})

test('a song outside the families (a name question) is filtered too: its main recording against its LNV rows', () => {
  const c = song([lnv(8, { Title: 'Aaj Zid', Singer: ['Arijit Singh'] })], { kind: 'names' })
  const x = caseFacts(c)
  assert.equal(x.title && x.singer && !x.isrc, true)
  assert.equal(Object.values(caseFacts({ ...c, lnv: [] } as ReviewCase)).some(Boolean), false)
})

test('performance: 2,000 songs × 20 rows are compared in well under a second', () => {
  const cs = Array.from({ length: 2000 }, (_, i) => song(Array.from({ length: 20 }, (_, k) => lnv(i * 20 + k, { Title: `Song ${k}`, ISRC: [`INXX${i}${k}`], Singer: ['A', 'B'], Label: 'Saregama India Ltd', Year: '2001' }))))
  const fs = familiesOf(cs)
  const t = performance.now()
  fs.forEach(familyFacts)
  assert.ok(performance.now() - t < 1000, `${performance.now() - t} ms`)
})

test('security: hostile or huge values neither hang nor throw (no slow regex), and nothing is run', () => {
  const evil = [
    'from "'.repeat(20000), 'From “' + 'x'.repeat(200000), '(From "' + 'a"'.repeat(50000) + ')', '<img src=x onerror=alert(1)>', '\u0000\uFFFF'.repeat(1000), ''.padEnd(100000, '-'),
  ]
  const t = performance.now()
  for (const v of evil) {
    for (const fl of ['Film / album', 'Title', 'Label', 'Year', 'ISRC', 'Composer']) {
      assert.doesNotThrow(() => sharesField(fl, rec({ [fl]: v }), rec({ [fl]: [v, 'Aksar 2'] })))
    }
  }
  assert.ok(performance.now() - t < 2000, `${performance.now() - t} ms`)
  // odd shapes the server never sends, yet nothing throws
  assert.doesNotThrow(() => matchesOn(rec({ Title: undefined as unknown as string }), [rec({ ISRC: [] }), rec({})]))
})
