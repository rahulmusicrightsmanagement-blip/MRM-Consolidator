/** v2.7.0 – the database server away for a moment: loading is asked again, anything else is not; what the page says of it. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { askAgain, noteTrouble, serverTrouble } from '../src/lib/server'

const away = new Error('away'), other = new Error('not found')
const isAway = (e: unknown) => e === away

test('asked again until it answers, with a wait before each', async () => {
  const waited: number[] = []
  let n = 0
  const out = await askAgain('/a', async () => { if (++n < 3) throw away; return n }, isAway, [5, 7], async (ms) => { waited.push(ms) })
  assert.deepEqual([out, waited], [3, [5, 7]])
})

test('it gives up after the last wait – and at once for any other error', async () => {
  let n = 0
  const sleep = async () => {}
  await assert.rejects(askAgain('/a', async () => { n++; throw away }, isAway, [1, 1], sleep), away)
  assert.equal(n, 3)
  n = 0
  await assert.rejects(askAgain('/a', async () => { n++; throw other }, isAway, [1, 1], sleep), other)
  assert.equal(n, 1)
})

test('asked for by several at once: one row of tries, all get its answer, and the next one starts afresh', async () => {
  let n = 0, back = false
  const work = async () => { n++; if (!back) throw away; return 'list' }
  const sleep = async () => { await new Promise((done) => setTimeout(done, 5)); back = true }
  assert.deepEqual(await Promise.all([1, 2, 3].map(() => askAgain('/b', work, isAway, [1, 1], sleep))), ['list', 'list', 'list'])
  assert.equal(n, 4)   // each its own first try, then one for all
  assert.equal(await askAgain('/b', work, isAway, [1], sleep), 'list')
  assert.equal(n, 5)
})

test('the line at the top: said while it lasts, gone with the next answer', () => {
  assert.equal(serverTrouble(), '')
  noteTrouble('The database server does not answer')
  assert.equal(serverTrouble(), 'The database server does not answer')
  noteTrouble('')
  assert.equal(serverTrouble(), '')
})
