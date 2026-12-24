/** v3.4.0: an ISRC or a Spotify link searched on the web from the song screen – what was found is kept in this browser
 *  for the user, song by song, until the song is saved to the LNV. No React here: unit-tested in Node. */

export type WebValue = { text: string; sources: string[]; exact: boolean }
export type WebResult = {
  query: string; kind: 'isrc' | 'spotify'; found: boolean; at: string; notes: string[]
  fields: { label: string; values: WebValue[] }[]
  /** exact: the site's own answer for the ISRC / link – else the same title, artist and length */
  links: { name: string; url: string; exact: boolean }[]
}

/** What can be searched in a cell's text: an ISRC (INH100510220, IN-H10-05-10220) or a Spotify track link – one spelling
 *  each, so that the same one is never searched twice. null: neither. */
export function webQuery(text: string | null | undefined): string | null {
  const t = (text ?? '').trim()
  const code = t.replace(/[\s-]/g, '').toUpperCase()
  if (/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(code)) return code
  const m = /(?:^spotify:track:|^(?:https?:\/\/)?open\.spotify\.com\/(?:[\w-]+\/)*track\/)([A-Za-z0-9]{22})(?![A-Za-z0-9])/.exec(t)
  return m ? `https://open.spotify.com/track/${m[1]}` : null
}

export type WebKind = WebResult['kind']
/** Which section of the popup a search is in (query: as webQuery writes it). */
export const webKind = (query: string): WebKind => query.startsWith('http') ? 'spotify' : 'isrc'

/* ---------- what was found, kept per user and song ---------- */

export type WebStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
/** open: the popup is open (else minimised: the yellow search mark beside the song's counts) */
export type WebKept = { at: number; open: boolean; results: WebResult[] }
const PREFIX = 'mrm-web:'
const NONE: WebKept = { at: 0, open: false, results: [] }
/** A song's place: the user, the stage (1 Muso vs LNV, 2 LNV vs IPRS), the client, the song. */
export const webKey = (user: number | undefined, stage: 1 | 2, client: number, song: string) => `${PREFIX}${user ?? 0}:${stage}:${client}:${song}`

const held = new Map<string, WebKept>()   // the browser's storage full or shut off: kept while the page is open
export function readWeb(key: string, store: WebStore): WebKept {
  const mine = held.get(key)
  if (mine) return mine
  let got = NONE
  try {
    const x = JSON.parse(store.getItem(key) ?? 'null') as WebKept | null
    if (x && Array.isArray(x.results)) got = { at: x.at, open: !!x.open, results: x.results }
  } catch { /* nothing kept */ }
  held.set(key, got)
  return got
}
function write(key: string, kept: WebKept, store: WebStore) {
  held.set(key, kept)
  try { store.setItem(key, JSON.stringify(kept)) } catch { /* full or private mode */ }
}
/** A search's answer: on top of the song's others – the same ISRC searched again takes its old answer's place. */
export function keepWeb(key: string, r: WebResult, store: WebStore, now = Date.now()) {
  const was = readWeb(key, store)
  write(key, { ...was, at: now, results: [r, ...was.results.filter((x) => x.query !== r.query)] }, store)
}
export function openWeb(key: string, open: boolean, store: WebStore) {
  const was = readWeb(key, store)
  if (was.open !== open) write(key, { ...was, open }, store)
}
/** The song is saved: its searches go. */
export function dropWeb(key: string, store: WebStore) {
  held.set(key, NONE)
  try { store.removeItem(key) } catch { /* private mode */ }
}
/** Read from the browser again (another tab changed it, another user signed in). */
export const forgetWeb = (key?: string) => { if (key) held.delete(key); else held.clear() }

/** The songs saved since the last look: the ones in `now` that `before` did not have (none on the first look). */
export const newlySaved = (before: ReadonlySet<string> | null, now: ReadonlySet<string>) => before ? [...now].filter((x) => !before.has(x)) : []

/* ---------- the popup's place and size ---------- */

export type Box = { x: number; y: number; w: number; h: number }
export const MIN = { w: 300, h: 200 }
const between = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi))
/** Inside the window, whatever its size is now. */
export function fitBox(b: Box, vw: number, vh: number): Box {
  const w = between(b.w, Math.min(MIN.w, vw), vw), h = between(b.h, Math.min(MIN.h, vh), vh)
  return { x: between(b.x, 0, vw - w), y: between(b.y, 0, vh - h), w, h }
}
export const moveBox = (b: Box, dx: number, dy: number, vw: number, vh: number) => fitBox({ ...b, x: b.x + dx, y: b.y + dy }, vw, vh)
/** An edge (n, e, s, w) or a corner (ne …) dragged: the opposite side stays where it is. */
export function sizeBox(b: Box, edge: string, dx: number, dy: number, vw: number, vh: number): Box {
  let { x, y, w, h } = b
  if (edge.includes('e')) w = between(b.w + dx, MIN.w, vw - b.x)
  if (edge.includes('s')) h = between(b.h + dy, MIN.h, vh - b.y)
  if (edge.includes('w')) { w = between(b.w - dx, MIN.w, b.x + b.w); x = b.x + b.w - w }
  if (edge.includes('n')) { h = between(b.h - dy, MIN.h, b.y + b.h); y = b.y + b.h - h }
  return fitBox({ x, y, w, h }, vw, vh)
}
