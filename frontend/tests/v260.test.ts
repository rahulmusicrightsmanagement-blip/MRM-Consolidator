/** v2.6.0 – several people on one client: who a client can be assigned to, which song is somebody's, what a page holds,
 *  which song the arrows go to, and what is said of an answer that was not saved. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { PersonT } from '../src/types'
import { MAX_ASSIGNEES, peopleToAssign, shortNames } from '../src/lib/assignModel'
import { blockedText, firstFree, grouped, holdsFor, newerOf, nextFree, othersOf, songKey, workKey } from '../src/lib/workingModel'
import type { WorkerT } from '../src/lib/workingModel'

const person = (id: number, name: string, x: Partial<PersonT> = {}): PersonT => ({ id, name, email: `${name.toLowerCase()}@example.com`, role: 'member', is_active: true, ...x })
const on = (song: string, name: string, me = false): WorkerT => ({ song, title: song.toUpperCase(), user: name.length, name, since: '2026-01-01T10:00:00Z', me })

test('the list of users: assigned first, then members, then admins – a disabled one only while assigned', () => {
  assert.equal(MAX_ASSIGNEES, 3)
  const a = person(1, 'Asha'), b = person(2, 'Bela'), c = person(3, 'Chirag', { role: 'admin' }), off = person(4, 'Dev', { is_active: false }), was = person(5, 'Esha', { is_active: false })
  assert.deepEqual(peopleToAssign([c, b, a, off, was], [was, b]).map((p) => p.name), ['Bela', 'Esha', 'Asha', 'Chirag'])
  // one assigned the list of users does not have (any more): still shown, to be taken off
  assert.deepEqual(peopleToAssign([a], [was]).map((p) => p.name), ['Esha', 'Asha'])
  // what goes in is not changed
  const list = [b, a]
  peopleToAssign(list, [])
  assert.deepEqual(list, [b, a])
})

test('who it is assigned to, in one line', () => {
  assert.equal(shortNames([]), '')
  assert.equal(shortNames(['Asha Rao']), 'Asha Rao')
  assert.equal(shortNames(['Asha Rao', 'Bela Shah', 'chirag.m@example.com']), 'Asha, Bela, chirag.m')
  assert.equal(shortNames(['Asha Rao', 'Asha Shah']), 'Asha Rao, Asha Shah')
})

test('a song somebody else has open is theirs – this user\'s own, in any window, is not in the way', () => {
  const others = othersOf([on('f:alpha', 'Asha'), on('f:beta', 'Bela', true)])
  assert.equal(others.get('f:alpha')?.name, 'Asha')
  assert.equal(others.has('f:beta'), false)
})

test('a page holds the open song first, then those not saved yet – each once, never "other answers"', () => {
  const long = 'f:' + 'x'.repeat(300)
  assert.deepEqual(holdsFor({ key: 'f:a', title: 'A' }, null, { key: 'f:b', title: 'B' }, { key: 'f:a', title: 'A' }, { key: 'other', title: 'Names' }, undefined), [{ key: 'f:a', title: 'A' }, { key: 'f:b', title: 'B' }])
  // (the server keeps 200 characters: the same here, or the song would not be found again)
  assert.equal(holdsFor({ key: long, title: 'X' })[0].key.length, 200)
  assert.equal(songKey(long), long.slice(0, 200))
  assert.equal(workKey(12, '21581'), 'r12:21581')
})

test('the songs saved by somebody since the page loaded', () => {
  const changed = [{ song: 'f:a', rev: 4, by: 'Asha' }, { song: 'f:b', rev: 7, by: 'Bela' }]
  assert.deepEqual([...newerOf(changed, 4).keys()], ['f:b'])
  assert.equal(newerOf(changed, undefined).size, 0)
})

test('the arrows go past a song somebody else has – to the neighbour when every one is taken', () => {
  const list = ['a', 'b', 'c', 'd'], taken = (...xs: string[]) => (x: string) => xs.includes(x)
  assert.equal(nextFree(list, 0, 1, taken('b')), 2)
  assert.equal(nextFree(list, 3, -1, taken('b', 'c')), 0)
  assert.equal(nextFree(list, 0, 1, taken('b', 'c', 'd')), 1)
  assert.equal(nextFree(list, 3, 1, taken()), 3)   // the last one: stays
  assert.equal(nextFree(list, 0, -1, taken()), 0)
})

test('the list opens at its first free song and stays there when one further up is free again', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }], last = { current: { list: '', id: '' } }
  const open = (name: string, ...taken: string[]) => firstFree(list, name, (x) => taken.includes(x.id), last)?.id
  assert.equal(open('all', 'a'), 'b')
  assert.equal(open('all'), 'b')          // a is free again: the screen does not jump
  assert.equal(open('all', 'b'), 'a')     // b is somebody's: on to a free one
  assert.equal(open('left to check'), 'a')
  assert.equal(open('other', 'a', 'b', 'c'), 'a')   // every one taken: the first, with who has it
  assert.equal(firstFree([], 'x', () => false, last), null)
})

test('what was not saved, and why – in plain words', () => {
  assert.equal(blockedText([{ song: 'f:a', title: 'Alpha', by: 'Asha', why: 'working' }]),
    'Asha is working on “Alpha” – your change there was not saved. Check it after they finish.')
  const two = blockedText([{ song: 'f:a', title: 'Alpha', by: 'Asha', why: 'working' }, { song: 'f:b', title: '', by: 'Bela', why: 'changed' }])
  assert.match(two, /Asha is working on “Alpha”/)
  assert.match(two, /Bela changed this song after you opened it/)
  const many = blockedText(['A', 'B', 'C', 'D', 'E'].map((t) => ({ song: t, title: t, by: 'Asha', why: 'changed' as const })))
  assert.match(many, /“A”, “B”, “C” and 2 more/)
  assert.match(blockedText([{ song: '', title: '', by: '', why: 'files' }]), /file of this client was replaced/)
})

test('grouped keeps the order things come in', () => {
  assert.deepEqual(grouped([1, 2, 3, 4], (x) => x % 2), [[1, [1, 3]], [0, [2, 4]]])
})
