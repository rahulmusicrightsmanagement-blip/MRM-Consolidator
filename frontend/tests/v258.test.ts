/** v2.5.8 – a page left open while the server was updated offers a reload (the server's X-MRM-Version is not its own). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { noteServerVersion, reloadFor, serverVersion } from '../src/lib/release'

test('a reload is offered only for another version than the page’s', () => {
  assert.equal(reloadFor('2.5.4', '2.5.8'), '2.5.8')
  assert.equal(reloadFor('2.5.8', '2.5.8'), null)
  assert.equal(reloadFor('2.5.8\n', ' 2.5.8 '), null)
  assert.equal(reloadFor('2.5.8', '2.5.7'), '2.5.7')   // the server went back: the page should match it too
  assert.equal(reloadFor('2.5.8', null), null)          // an answer without the header (an old server, a proxy page)
  assert.equal(reloadFor('2.5.8', ''), null)
})

test('the version that answered is kept; the app is told once per version', () => {
  const told: string[] = []
  const g = globalThis as { window?: unknown }
  const had = 'window' in g
  g.window = { dispatchEvent: (e: CustomEvent<string>) => { told.push(e.detail); return true } }
  try {
    assert.equal(serverVersion(), '')
    noteServerVersion(null)
    noteServerVersion('2.5.8')
    noteServerVersion('2.5.8')
    noteServerVersion(' 2.5.9 ')
    assert.deepEqual(told, ['2.5.8', '2.5.9'])
    assert.equal(serverVersion(), '2.5.9')
  } finally {
    if (!had) delete g.window
  }
})
