/** v2.5.6 – step 2's song details: Language, Type of Work, Work type. Each picked from a list with a search box (the
 *  LNV's own spellings read as the list's value), a value the list lacks added for everyone, an LNV row's value a pick
 *  ("pick:<row>:<field>"), a recording's beside no LNV row its own decision ("tag:m<id>:<field>"). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Step1 } from '../src/types'
import { NO_PENDING, pendingCount, pendingItems, stripSaved } from '../src/pages/client/Families'
import { PICKABLE, PICK_SHOWN, pickItem } from '../src/pages/client/reviewModel'
import { searched } from '../src/components/ui'
import type { DropOption } from '../src/components/ui'
import { OWN_TAGS, SONG_TAGS, tagKey, tagName, tagSearch, tagValues, tagsDiffer } from '../src/lib/songTags'

const step = (over: Partial<Step1> = {}) => ({ source: 'Muso', cases: [], picks: {}, titles: {}, lnv_only: [], typed: [], ...over } as unknown as Step1)
const lang = tagValues('Language'), tow = tagValues('Type of Work'), wt = tagValues('Work type')

test('the lists hold what was asked for – Indian languages, the ten types of work, vocals and instrumental', () => {
  assert.deepEqual(SONG_TAGS, ['Language', 'Type of Work', 'Work type'])
  assert.deepEqual(OWN_TAGS['Type of Work'].map((v) => v.name), ['Film Song', 'Album Song', 'Film BGM', 'TV BGM', 'TV Title', 'TV Songs',
    'WEB Series BGM', 'WEB Series Songs', 'AD Jingle', 'Channel ID'])
  assert.deepEqual(OWN_TAGS['Work type'].map((v) => v.name), ['Vocals', 'Instrumental'])
  const names = lang.map((v) => v.name)
  // the 22 scheduled languages, then regional ones songs are sung in
  for (const l of ['Hindi', 'Bengali', 'Telugu', 'Marathi', 'Tamil', 'Urdu', 'Gujarati', 'Kannada', 'Odia', 'Malayalam', 'Punjabi', 'Assamese',
    'Maithili', 'Santali', 'Kashmiri', 'Nepali', 'Sindhi', 'Dogri', 'Konkani', 'Manipuri', 'Bodo', 'Sanskrit', 'Bhojpuri', 'Haryanvi', 'Rajasthani'])
    assert.ok(names.includes(l), l)
  assert.equal(new Set(names.map((x) => x.toLowerCase())).size, names.length, 'each language once')
})

test('the LNV’s own spellings read as the list’s value – and as one value when compared', () => {
  assert.equal(tagName(lang, 'HINDI'), 'Hindi')
  assert.equal(tagName(lang, ' hindi '), 'Hindi')
  assert.equal(tagName(lang, 'BENGALI(BANGLA)'), 'Bengali')
  assert.equal(tagName(lang, 'ORIYA'), 'Odia')
  assert.equal(tagName(lang, 'Hinglish'), null)
  assert.equal(tagName(tow, 'FILM SONG'), 'Film Song')
  assert.equal(tagName(tow, 'Flim Song '), 'Film Song')
  assert.equal(tagName(tow, 'Flim BGM'), 'Film BGM')
  assert.equal(tagName(tow, 'Album Songs'), 'Album Song')
  assert.equal(tagName(tow, 'TV SONG'), 'TV Songs')
  assert.equal(tagName(tow, 'POP'), null)
  assert.equal(tagName(wt, 'VOCAL'), 'Vocals')
  assert.equal(tagName(wt, 'Instrumental'), 'Instrumental')
  // compared: case, spelling and order aside – a blank is nothing to compare
  assert.equal(tagsDiffer('Language', lang, 'HINDI', 'Hindi'), false)
  assert.equal(tagsDiffer('Language', lang, 'Hindi', 'Tamil'), true)
  assert.equal(tagsDiffer('Language', lang, 'HINDI / HARYANVI', 'Haryanvi, Hindi'), false)
  assert.equal(tagsDiffer('Language', lang, 'HINDI / HARYANVI', 'Hindi'), true)
  assert.equal(tagsDiffer('Language', lang, '', 'Hindi'), false)
  assert.equal(tagsDiffer('Type of Work', tow, 'Flim Song', 'FILM SONG'), false)
  assert.equal(tagsDiffer('Type of Work', tow, 'Film Song', 'Film BGM'), true)
  assert.equal(tagsDiffer('Work type', wt, 'Vocal', 'Vocals'), false)
  // a Type of Work is one value: 'TV BGM / Film BGM' is not split
  assert.notEqual(tagKey('Type of Work', tow, 'TV BGM / Film BGM'), tagKey('Type of Work', tow, 'Film BGM / TV BGM'))
})

test('a value added by a reviewer joins the list once, its spelling aside', () => {
  const vs = tagValues('Language', ['Hinglish', 'hinglish', 'HINDI', 'Oriya'])
  assert.equal(vs.filter((v) => v.added).map((v) => v.name).join(), 'Hinglish')
  assert.equal(tagName(vs, 'HINGLISH'), 'Hinglish')
  assert.equal(tagValues('Type of Work', ['Short Film Song']).at(-1)!.name, 'Short Film Song')
})

test('the search box finds a language by any spelling – the ones that start with it first – and offers to add the rest', () => {
  const opts: DropOption[] = lang.map((v) => ({ value: v.name, label: v.name, search: tagSearch(v) }))
  const add = (q: string) => (tagName(lang, q) ? null : { value: `add:${q}`, label: `Add “${q}”` })
  assert.equal(searched(opts, 'ben', add)[0].value, 'Bengali')
  assert.equal(searched(opts, 'oriya', add)[0].value, 'Odia')
  assert.equal(searched(opts, 'BANGLA', add)[0].value, 'Bengali')
  // 'ma' starts Marathi, Maithili … before the ones it is only inside (Kumaoni)
  const ma = searched(opts, 'ma', add).map((o) => o.value)
  assert.ok(ma.indexOf('Marathi') >= 0 && ma.indexOf('Marathi') < ma.indexOf('Kumaoni'))
  // nothing in the list: only the add option
  assert.deepEqual(searched(opts, 'Hinglish', add).map((o) => o.value), ['add:Hinglish'])
  // a value the list has – or a part of one: never offered to add
  assert.ok(!searched(opts, 'hindi', add).some((o) => String(o.value).startsWith('add:')))
  assert.deepEqual(searched(opts, 'ben', add).map((o) => o.value), ['Bengali'])
  // two words, one of them a language the list has: no match – it can be added
  assert.deepEqual(searched(opts, 'Hindi Rap', add).map((o) => o.value), ['add:Hindi Rap'])
  // nothing typed: the whole list
  assert.equal(searched(opts, '  ', add).length, opts.length)
})

test('an LNV row’s details are picks – saved like any value the LNV keeps, never in the value lists', () => {
  for (const f of SONG_TAGS) assert.ok(PICKABLE.includes(f) && !PICK_SHOWN.includes(f), f)
  const lnv = { fields: { Language: 'HINDI', 'Type of Work': 'FILM SONG', 'Work type': '' } } as never
  assert.deepEqual(pickItem('pick:12:Language', ['Tamil'], [], lnv), { key: 'pick:12:Language', choice: 'custom', data: { value: ['Tamil'] } })
  assert.deepEqual(pickItem('pick:12:Language', [], [], lnv), { key: 'pick:12:Language', choice: 'blank', data: { value: [] } })
  assert.deepEqual(pickItem('pick:12:Type of Work', ['FILM SONG'], [], lnv), { key: 'pick:12:Type of Work', choice: 'lnv', data: { value: ['FILM SONG'] } })
  assert.deepEqual(pickItem('pick:12:Work type', ['Vocals'], [], lnv), { key: 'pick:12:Work type', choice: 'custom', data: { value: ['Vocals'] } })
  // a pick on a row no song here owns goes out by itself
  const p = { ...NO_PENDING, picks: { 'pick:12:Language': ['Tamil'] } }
  assert.deepEqual(pendingItems(p, step()), [{ key: 'pick:12:Language', choice: 'custom', data: { value: ['Tamil'] } }])
})

test('a recording beside no LNV row keeps its own details – back to the Original’s with null', () => {
  const p = { ...NO_PENDING, tags: { 'tag:m5:Language': 'Punjabi', 'tag:m5:Type of Work': 'Album Song', 'tag:m5:Work type': '', 'tag:m6:Language': null } }
  assert.equal(pendingCount(p), 4)
  assert.deepEqual(pendingItems(p, step()), [
    { key: 'tag:m5:Language', choice: 'set', data: { value: 'Punjabi' } },
    { key: 'tag:m5:Type of Work', choice: 'set', data: { value: 'Album Song' } },
    { key: 'tag:m5:Work type', choice: 'set', data: { value: '' } },
    { key: 'tag:m6:Language', choice: null },
  ])
  // once saved it leaves the queue – unless it changed meanwhile
  assert.equal(pendingCount(stripSaved(p, p)), 0)
  const q = { ...p, tags: { ...p.tags, 'tag:m5:Language': 'Hindi' } }
  assert.deepEqual(stripSaved(q, p).tags, { 'tag:m5:Language': 'Hindi' })
})
