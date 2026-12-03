/** v2.5.1 – the download preview counts the cells in each colour, in all and column by column. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { colourCounts, markKey } from '../src/lib/lnvColours'

test('a mark is its colour key – every LNV colour is "own"', () => {
  assert.equal(markKey('own:FFFF00'), 'own')
  assert.equal(markKey('own'), 'own')
  assert.equal(markKey('app'), 'app')
  assert.equal(markKey(undefined), '')
})

test('cells, rows and columns of each colour – most first, then in the column order', () => {
  const columns = ['SN', 'Work*', 'ISRC', 'Singer', 'Label *']
  const rows = [
    { marks: { ISRC: 'app', Singer: 'app', 'Work*': 'own:FFFF00' } },
    { marks: { ISRC: 'app', 'Label *': 'app' } },
    { marks: { SN: 'added', 'Work*': 'added', ISRC: 'added' } },
    { marks: { 'Work*': 'own:00B0F0', Hidden: 'app' } },   // a column the preview does not show is not counted
    {},
  ]
  const c = colourCounts(rows, columns)
  assert.deepEqual(c.app, { cells: 4, rows: 2, cols: [{ col: 'ISRC', n: 2 }, { col: 'Singer', n: 1 }, { col: 'Label *', n: 1 }] })
  assert.deepEqual(c.added, { cells: 3, rows: 1, cols: [{ col: 'SN', n: 1 }, { col: 'Work*', n: 1 }, { col: 'ISRC', n: 1 }] })
  assert.deepEqual(c.own, { cells: 2, rows: 2, cols: [{ col: 'Work*', n: 2 }] })
  assert.equal(c.twice, undefined)
})
