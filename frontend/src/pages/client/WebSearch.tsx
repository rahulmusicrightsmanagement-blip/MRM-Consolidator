import { Fragment, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ExternalLink, Minus, RotateCw, Search } from 'lucide-react'
import { api } from '../../lib/api'
import { onSignOut, useAuth } from '../../lib/auth'
import { dropWeb, fitBox, forgetWeb, keepWeb, moveBox, newlySaved, openWeb, readWeb, sizeBox, webKey, webKind, webQuery } from './webModel'
import type { Box, WebKind, WebResult } from './webModel'
import { whenText } from './when'

/** v3.4.0: the search icon beside every ISRC and Spotify link of a song. It looks the recording up on the web (never in
 *  the LNV, Muso or IPRS) and shows it in a popup that is moved and sized freely and stays over the song – minimised, it
 *  is the yellow search mark beside the song's counts – until the song is saved to the LNV. */

const CHANGED = 'mrm:web-search'
const said = () => window.dispatchEvent(new Event(CHANGED))
/** The searches on their way (or failed), by song: {song: {query: '' – searching | why it failed}} */
const going = new Map<string, Map<string, string>>()
onSignOut(() => { going.clear(); forgetWeb() })

type Web = {
  results: WebResult[]; going: [string, string][]; open: boolean
  /** the one asked for last: shown, and marked "already searched" when it was */
  at: { query: string; again: boolean; n: number } | null
  find: (query: string, fresh?: boolean) => void; show: (open: boolean) => void
}
const WebContext = createContext<Web | null>(null)

function useWeb(stage: 1 | 2, client: number, song: string): Web {
  const { user } = useAuth()
  const key = webKey(user?.id, stage, client, song)
  const [, again] = useState(0)
  const [at, setAt] = useState<Web['at']>(null)
  useEffect(() => {
    const on = () => again((x) => x + 1)
    const other = (e: StorageEvent) => { if (e.key === key) { forgetWeb(key); on() } }
    window.addEventListener(CHANGED, on)
    window.addEventListener('storage', other)
    return () => { window.removeEventListener(CHANGED, on); window.removeEventListener('storage', other) }
  }, [key])
  const show = useCallback((open: boolean) => { openWeb(key, open, localStorage); if (!open) setAt(null); said() }, [key])
  const find = useCallback((query: string, fresh = false) => {
    const have = readWeb(key, localStorage).results.some((r) => r.query === query)
    const mine = going.get(key) ?? new Map<string, string>()
    setAt((x) => ({ query, again: have && !fresh, n: (x?.n ?? 0) + 1 }))
    openWeb(key, true, localStorage)
    if ((!have || fresh) && mine.get(query) !== '') {
      going.set(key, mine.set(query, ''))
      // (the song saved – or the user gone – meanwhile: the answer is not kept)
      api.webSong(query).then((r) => { if (going.get(key) === mine) { mine.delete(query); keepWeb(key, { ...r, query }, localStorage) } })
        .catch((e) => { mine.set(query, (e as Error).message) }).finally(said)
    }
    said()
  }, [key])
  const kept = readWeb(key, localStorage)
  return { results: kept.results, going: [...going.get(key) ?? []].reverse(), open: kept.open, at, find, show }
}

/** Songs saved to the LNV now that were not a moment ago: their searches are removed. */
export function useWebSaved(stage: 1 | 2, client: number, saved: ReadonlySet<string> | null) {
  const { user } = useAuth()
  const before = useRef<{ client: number; saved: ReadonlySet<string> } | null>(null)
  useEffect(() => {
    if (!saved) return
    const done = newlySaved(before.current?.client === client ? before.current.saved : null, saved)
    before.current = { client, saved }
    done.forEach((song) => { const key = webKey(user?.id, stage, client, song); going.delete(key); dropWeb(key, localStorage) })
    if (done.length) said()
  }, [saved, stage, client, user?.id])
}

/** Around one song's screen: its search icons work, its popup is shown. */
export function WebSearch({ stage, client, song, children }: { stage: 1 | 2; client: number; song: string; children: ReactNode }) {
  const web = useWeb(stage, client, song)
  return <WebContext.Provider value={web}>{children}{web.open && web.results.length + web.going.length > 0 && <Popup web={web} />}</WebContext.Provider>
}

/** The search icon of one ISRC or Spotify link (nothing for any other text, or outside a song) – yellow once searched. */
export function Find({ q }: { q: string | null | undefined }) {
  const web = useContext(WebContext)
  const query = webQuery(q)
  if (!web || !query) return null
  const done = web.results.some((r) => r.query === query), busy = web.going.some(([x, why]) => x === query && !why)
  const what = query.startsWith('http') ? 'Spotify link' : `ISRC ${query}`
  return (
    <button type="button" className={`fe-btn wf-btn ${done ? 'done' : ''}`} onClick={(e) => { e.stopPropagation(); web.find(query) }} aria-label={`Search the ${what} on the web`}
      title={done ? 'Searched already – show what the web has' : `Search this ${query.startsWith('http') ? 'Spotify link' : 'ISRC'} on the web`}>
      {busy ? <span className="spinner small-dark" /> : <Search size={13} />}</button>
  )
}
/** v3.6.0: search one ISRC from a menu – null outside a song. */
export const useWebFind = () => useContext(WebContext)?.find ?? null
/** ISRCs as a cell shows them (| between two), each with its search icon. */
export const Isrcs = ({ v }: { v: string[] }) => <>{v.map((x, i) => <Fragment key={i}>{i > 0 && ' | '}<span className="wf-v">{x}<Find q={x} /></span></Fragment>)}</>

/** Beside the song's counts while the popup is minimised: the yellow search mark that opens it again. */
export function WebMark() {
  const web = useContext(WebContext)
  if (!web || web.open || !(web.results.length + web.going.length)) return null
  const n = web.results.length
  return <button type="button" className="wf-mark" onClick={() => web.show(true)} aria-label="Open what was searched on the web"
    title={`Searched on the web: ${n} result${n === 1 ? '' : 's'} – open again`}><Search size={15} strokeWidth={2.5} /></button>
}

/* ---------- the popup ---------- */

const PLACE = 'mrm-web-box'
const EDGES = ['n', 'e', 's', 'w', 'ne', 'nw', 'se', 'sw']
function firstBox(): Box {
  const vw = window.innerWidth, vh = window.innerHeight
  try {
    const b = JSON.parse(localStorage.getItem(PLACE) ?? 'null') as Box | null
    if (b && [b.x, b.y, b.w, b.h].every(Number.isFinite)) return fitBox(b, vw, vh)
  } catch { /* its first place */ }
  return fitBox({ x: vw - 464, y: 96, w: 440, h: 480 }, vw, vh)
}

function Popup({ web }: { web: Web }) {
  const [box, setBox] = useState(firstBox)
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const fit = () => setBox((b) => fitBox(b, window.innerWidth, window.innerHeight))
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])
  /** Held and dragged: the head moves the popup, an edge or a corner sizes it. */
  const drag = (edge: string) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, a')) return
    e.preventDefault()
    const el = e.currentTarget, x = e.clientX, y = e.clientY, from = box
    let last = from
    el.setPointerCapture(e.pointerId)
    const move = (m: PointerEvent) => {
      const by = [m.clientX - x, m.clientY - y, window.innerWidth, window.innerHeight] as const
      last = edge ? sizeBox(from, edge, ...by) : moveBox(from, ...by)
      setBox(last)
    }
    const end = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', end)
      el.removeEventListener('pointercancel', end)
      try { localStorage.setItem(PLACE, JSON.stringify(last)) } catch { /* private mode */ }
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
  }
  // the one asked for is scrolled to: a fresh one is on top, one searched before is where it was
  const at = web.at
  useEffect(() => {
    if (at) body.current?.querySelector(`[data-q="${CSS.escape(at.query)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [at, web.results.length])
  const waiting = useMemo(() => new Map(web.going), [web.going])
  // v3.5.1: two sections – the ISRCs searched, the Spotify links searched. The one searched last is open, until the other is picked
  const [picked, setPicked] = useState<{ n: number; kind: WebKind } | null>(null)
  const last = at?.query ?? web.going[0]?.[0] ?? web.results[0]?.query ?? ''
  const kind = picked && picked.n === (at?.n ?? 0) ? picked.kind : webKind(last)
  const top = web.going.filter(([q]) => !web.results.some((r) => r.query === q))
  const topHere = top.filter(([q]) => webKind(q) === kind), here = web.results.filter((r) => webKind(r.query) === kind)
  return createPortal(
    <section className="wf" role="dialog" aria-label="Searched on the web" style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
      <header className="wf-head" onPointerDown={drag('')} title="Hold and drag to move">
        <Search size={15} /><b>Searched on the web</b><span className="grow" />
        <button type="button" className="sm-nav" onClick={() => web.show(false)} aria-label="Minimise" title="Minimise – the yellow search mark beside the song’s counts opens it again"><Minus size={16} /></button>
      </header>
      <div className="wf-tabs" role="tablist" aria-label="What was searched">
        {(['isrc', 'spotify'] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={kind === k} className={kind === k ? 'on' : ''} onClick={() => setPicked({ n: at?.n ?? 0, kind: k })}
            title={k === 'isrc' ? 'What was found by an ISRC' : 'What was found by a Spotify link'}>{k === 'isrc' ? 'ISRC' : 'Spotify'}
            <b>{web.results.filter((r) => webKind(r.query) === k).length + top.filter(([q]) => webKind(q) === k).length}</b></button>))}
      </div>
      <div className="wf-body" ref={body} role="tabpanel">
        {!topHere.length && !here.length && <p className="cv-none wf-none">{kind === 'isrc' ? 'No ISRC searched for this song yet – press the search icon beside one.' : 'No Spotify link searched for this song yet – press the search icon beside one.'}</p>}
        {topHere.map(([q, why]) => (
          <article key={q} className="wf-one" data-q={q}>
            <Name q={q} />
            {why ? <p className="alert bad">{why} <button type="button" className="rv-text-btn" onClick={() => web.find(q, true)}><RotateCw size={12} />Search again</button></p>
              : <p className="wf-wait"><span className="spinner small-dark" />Searching the web…</p>}
          </article>
        ))}
        {here.map((r) => <Found key={r.query} r={r} why={waiting.get(r.query)} again={at?.query === r.query && at.again ? at.n : 0} find={() => web.find(r.query, true)} />)}
      </div>
      {EDGES.map((e) => <i key={e} className={`wf-edge ${e}`} onPointerDown={drag(e)} aria-hidden />)}
    </section>,
    document.body,
  )
}

const Name = ({ q, children }: { q: string; children?: ReactNode }) => (
  <header className="wf-name"><span className="cv-badge">{webKind(q) === 'spotify' ? 'Spotify link' : 'ISRC'}</span>
    <b className="mono">{q.replace(/^https:\/\/open\.spotify\.com\/track\//, '')}</b><span className="grow" />{children}</header>
)

function Found({ r, why, again, find }: { r: WebResult; why?: string; again: number; find: () => void }) {
  return (
    <article className={`wf-one ${again ? 'again' : ''}`} data-q={r.query}>
      <Name q={r.query}>
        {again > 0 && <span key={again} className="wf-again" role="status">Already searched</span>}
        <button type="button" className="fe-btn" disabled={why === ''} onClick={find} aria-label="Search it again" title={`Found ${whenText(r.at, true)} – search it again`}>
          {why === '' ? <span className="spinner small-dark" /> : <RotateCw size={13} />}</button>
      </Name>
      {why && <p className="alert bad">{why}</p>}
      {!r.found ? <p className="cv-none">No song with this {r.kind === 'isrc' ? 'ISRC' : 'link'} {r.kind === 'isrc' ? 'found on the web' : 'on Spotify'}.</p> : (
        <dl className="wf-fields">{r.fields.map((f) => (
          <Fragment key={f.label}><dt>{f.label}</dt>
            <dd className={f.label === 'ISRC' ? 'mono' : ''}>{f.values.map((v) => (
              <div key={v.text}>{v.text}<small className={v.exact ? 'muted' : 'warn'} title={v.exact ? `${v.sources.join(', ')}: its own answer for this ${r.kind === 'isrc' ? 'ISRC' : 'link'}`
                : `${v.sources.join(', ')} does not show ISRCs: found by the same title, artist and length – check it`}>{v.exact ? '' : '≈ '}{v.sources.join(', ')}</small></div>))}</dd></Fragment>
        ))}</dl>
      )}
      <footer className="wf-foot">
        {r.links.map((l) => <a key={l.url} className="lk-a" href={l.url} target="_blank" rel="noreferrer">{l.name}<ExternalLink size={12} /></a>)}
        {r.links.some((l) => !l.exact) && <small className="warn">≈ found by title, artist and length, not by the {r.kind === 'isrc' ? 'ISRC' : 'link'}</small>}
        {r.notes.map((x) => <small key={x} className="muted">{x}</small>)}
      </footer>
    </article>
  )
}
