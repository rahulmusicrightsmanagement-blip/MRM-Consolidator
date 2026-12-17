import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Hourglass, SkipForward } from 'lucide-react'
import type { CSSProperties } from 'react'
import { popupsOpen } from '../components/ui'
import { hue, initials } from './people'
import { api } from './api'
import { PAGE } from './page'
import { grouped, holdsFor, newerOf, othersOf, songKey } from './workingModel'
import type { ChangedT, SongHold, WorkerT } from './workingModel'

/** v2.6.0: one song, one person. While a song is open here the server keeps it for this user; the others see who has it
 *  and check other songs. This page says what it has open every few seconds, and hears who works on what and which songs
 *  were saved by others since it loaded them. */

const EVERY = 15_000
const ALONE = 30_000         // v2.7.0: nobody else on the client: asked half as often (each time is work for the database)
const HIDDEN = 45_000        // the tab is in the background – it asks at once when it is looked at again (a song is kept 90 s)
const WAITING = 5_000        // the song on screen is somebody else's: asked more often, it opens by itself
const IDLE = 10 * 60_000     // nobody at the computer: the song is let go (taken again at the next move of the mouse)
const REFRESH = 45_000       // other people's answers in the list: loaded at most this often

type Entry = { holds: SongHold[]; rev?: number; stage?: 2 }
/** rev: the client's last save when the server answered */
type State = { now: WorkerT[]; changed: ChangedT[]; files: boolean; rev: number }
type Ctx = State & { put: (id: object, e: Entry | null) => void }
const NOBODY: State = { now: [], changed: [], files: false, rev: 0 }
const WorkingContext = createContext<Ctx>({ ...NOBODY, put: () => {} })

export function WorkingProvider({ clientId, children }: { clientId: number; children: ReactNode }) {
  const [state, setState] = useState<State>(NOBODY)
  const entries = useRef(new Map<object, Entry>())
  const timer = useRef<number | undefined>(undefined)
  const flying = useRef(false)    // one call at a time: two on the way could reach the server in the wrong order
  const again = useRef(false)
  const active = useRef(Date.now())
  const told = useRef('[]')       // the songs the server has for this page

  const sync = useCallback(async () => {
    if (flying.current) { again.current = true; return }
    window.clearTimeout(timer.current)
    const all = [...entries.current.values()]
    const idle = Date.now() - active.current > IDLE
    const hold = idle ? [] : holdsFor(...all.flatMap((e) => e.holds))
    const key = JSON.stringify(hold.map((h) => h.key))
    if ((!all.length || idle) && key === told.current) { if (!all.length) setState(NOBODY); return }
    told.current = key
    const revs = all.flatMap((e) => e.rev ?? [])
    let wait = EVERY
    flying.current = true
    try {
      const got = await api.working(clientId, { page: PAGE, hold, rev: revs.length ? Math.min(...revs) : undefined, stage: all.some((e) => e.stage === 2) ? 2 : 1 })
      setState(entries.current.size ? got : NOBODY)
      const others = othersOf(got.now)
      wait = hold.some((h) => others.has(h.key)) ? WAITING : document.hidden ? HIDDEN : others.size ? EVERY : ALONE
    } catch { /* the server is away for a moment: a save says so – this only asks again */ }
    flying.current = false
    if (again.current) { again.current = false; void sync() }
    else if (entries.current.size && !idle) timer.current = window.setTimeout(() => void sync(), wait)
  }, [clientId])

  const soon = useRef<number | undefined>(undefined)
  const put = useCallback((id: object, e: Entry | null) => {
    if (e) entries.current.set(id, e); else entries.current.delete(id)
    // one call for a song left and the next one opened
    window.clearTimeout(soon.current)
    soon.current = window.setTimeout(() => void sync(), 30)
  }, [sync])

  useEffect(() => {
    const move = () => {
      const was = active.current
      active.current = Date.now()
      if (active.current - was > IDLE && entries.current.size) void sync()
    }
    // closed or left: the songs are free at once (kept alive past the page)
    const leave = () => {
      if (told.current === '[]') return
      told.current = '[]'
      void api.working(clientId, { page: PAGE, hold: [] }, true).catch(() => {})
    }
    const back = (e: PageTransitionEvent) => { if (e.persisted) void sync() }
    const seen = () => { if (!document.hidden && entries.current.size) void sync() }
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const
    events.forEach((x) => window.addEventListener(x, move, { passive: true }))
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', back)
    document.addEventListener('visibilitychange', seen)
    return () => {
      events.forEach((x) => window.removeEventListener(x, move))
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('pageshow', back)
      document.removeEventListener('visibilitychange', seen)
      window.clearTimeout(timer.current); window.clearTimeout(soon.current)
      leave()
    }
  }, [clientId, sync])

  const value = useMemo(() => ({ ...state, put }), [state, put])
  return <WorkingContext.Provider value={value}>{children}</WorkingContext.Provider>
}

/** The songs other people have open now: {key: who}, and who has one of them. */
export function useOthers() {
  const { now } = useContext(WorkingContext)
  return useMemo(() => {
    const others = othersOf(now)
    return { others, heldBy: (k: string | null | undefined) => (k ? others.get(songKey(k)) : undefined) }
  }, [now])
}

/** This screen has these songs open (the first is the one on screen), loaded at save number rev.
 *  reload: loads the answers again – called by itself when somebody else saved one of them (at once for a song open here,
 *  now and then for the others); ready: false while something here is not saved yet. */
export function useWorking({ holds, rev, stage, reload, ready = true }: { holds: SongHold[]; rev: number | undefined; stage?: 2; reload?: () => unknown; ready?: boolean }) {
  const { changed, files: replaced, rev: last, put } = useContext(WorkingContext)
  const { others, heldBy } = useOthers()
  const id = useRef({})
  const key = JSON.stringify(holds)
  useEffect(() => { put(id.current, { holds: JSON.parse(key) as SongHold[], rev, stage }) }, [put, key, rev, stage])
  useEffect(() => { const me = id.current; return () => put(me, null) }, [put])

  const files = replaced && rev !== undefined && rev < last   // (loaded again since: the server's next answer says so too)
  const newer = useMemo(() => newerOf(changed, rev), [changed, rev])
  const open = holds.length > 0 && newer.has(holds[0].key) && !others.has(holds[0].key)
  const loaded = useRef(Date.now())
  useEffect(() => { loaded.current = Date.now() }, [rev])
  const again = useRef(reload)
  again.current = reload
  useEffect(() => {
    if (!again.current || !ready || !(files || newer.size)) return
    if (files || open || (Date.now() - loaded.current > REFRESH && !popupsOpen())) { loaded.current = Date.now(); void again.current() }
  }, [files, newer, open, ready])
  return {
    others, heldBy,
    /** the song on screen was saved by somebody else since it was loaded: their answers are on the way */
    stale: open && !!reload ? newer.get(holds[0].key) : undefined,
  }
}

export function Face({ name, title }: { name: string; title?: string }) {
  return <span className="face" style={{ '--h': hue(name || '?') } as CSSProperties} title={title ?? name}>{initials(name) || '?'}</span>
}

/** On a song of a list: somebody has it open. */
export const Busy = ({ who }: { who: WorkerT }) => <span className="li-busy" title={`${who.name} has this song open – check it after they finish`}><Face name={who.name} />{who.name} is working</span>

/** In place of a song somebody else has open. */
export function SongTaken({ who, title, next }: { who: WorkerT; title: string; next?: (() => void) | null }) {
  return (
    <div className="taken" role="status">
      <Face name={who.name} />
      <h3>{who.name} is working on “{title}”</h3>
      <p>Check it after {who.name} finishes – it opens here by itself then. Until that, check other songs.</p>
      {next && <button type="button" className="btn primary" onClick={next}><SkipForward size={15} />Next free song</button>}
      <small className="muted"><Hourglass size={13} />Since {new Date(who.since).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</small>
    </div>
  )
}

/** Who else is on this client now, and on which song. */
export function WorkingNow({ others, open }: { others: Map<string, WorkerT>; open?: (key: string) => (() => void) | null }) {
  const people = grouped([...others.values()], (x) => x.user).map(([, songs]) => songs)
  if (!people.length) return null
  return (
    <div className="working" role="status" aria-label="Working on this client now">
      <span className="working-dot" aria-hidden /><b>Working now</b>
      {people.map((songs) => {
        // the song opened last is the one on their screen; the others wait to be saved
        const x = songs[songs.length - 1], go = open?.(x.song)
        const text = <><Face name={x.name} /><b>{x.name}</b><span>{x.title || 'a song'}{songs.length > 1 ? ` + ${songs.length - 1}` : ''}</span></>
        return go ? <button key={x.user} type="button" className="working-who" onClick={go} title={songs.map((s) => s.title).join(' · ')}>{text}</button>
          : <span key={x.user} className="working-who" title={songs.map((s) => s.title).join(' · ')}>{text}</span>
      })}
    </div>
  )
}
