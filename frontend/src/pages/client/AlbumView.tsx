import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ComponentProps, RefObject } from 'react'
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, Copy, ListChecks } from 'lucide-react'
import { Dropdown, InfoTip } from '../../components/ui'
import { SongTaken } from '../../lib/working'
import { doneLast } from '../../lib/walk'
import type { WorkerT } from '../../lib/workingModel'
import type { CleanDecisionIn } from '../../lib/api'
import { AlbumCopy } from './AlbumCopy'
import { n } from './Block'
import { useKeys } from './CaseParts'
import { FamilyView, PREVIEW_FIELDS, STATUS, StatusChip, familyKey, progressOf } from './Families'
import type { Family, SongCopy, Status } from './Families'
import { WebSearch } from './WebSearch'
import { BULK_FIELDS, albumProgress, planSize, toPaste } from './albumModel'
import type { Album, AlbumPlan } from './albumModel'

type Song = ComponentProps<typeof FamilyView>
/** What every song of the album is given, as on its own screen. */
type Shared = Omit<Song, 'f' | 'pos' | 'total' | 'prev' | 'next' | 'wideBtn' | 'updated' | 'completed' | 'leaveGuard' | 'embed' | 'probe' | 'byAlbum'>
export type Guard = { current: ((go: () => void) => boolean) | null }
/** v3.9.1: the pastel colours the songs take in turn (index.css .tint-0 …): yellow, pink, purple, blue, orange, teal. */
export const TINTS = 6
type Tool = { mode: 'copy' | 'bulk'; start?: string }

/** v3.9.0 – "Album wise": every song of one album on one page, one below another – each with its To check, Original and
 *  Other version, checked the very same way as song wise. On top the album's counts, Bulk edit and Copy details. */
export function AlbumView({ album, albums, shared, clientId, completed, updates, takenBy, focus, seen, pos, total, prev, next, leaveGuard }: {
  album: Album; albums: Album[]; shared: Shared; clientId: number
  completed: ReadonlySet<string>; updates: Record<string, string>
  takenBy: (f: Family) => WorkerT | undefined
  /** the song to show first (opened from elsewhere) */
  focus: string | null
  /** tells which song was looked at last */
  seen: (id: string) => void
  pos: number; total: number; prev: () => void; next: () => void
  leaveGuard: Guard
}) {
  const [show, setShow] = useState<'all' | Status>('all')
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set())
  const [tool, setTool] = useState<Tool | null>(null)
  const scroll = useRef<HTMLDivElement>(null)
  useKeys({ arrowdown: next, j: next, arrowup: prev, k: prev })
  const { p } = shared
  const a = albumProgress(p, album, completed)
  const statusOf = (f: Family) => progressOf(p, f, completed).status
  // a song stays on the page while it is worked on, also when it no longer fits "Which songs" (as in the song list)
  const [stay, setStay] = useState<ReadonlySet<string>>(new Set())
  const fits = (f: Family) => show === 'all' || stay.has(f.id) || statusOf(f) === show
  const pickShow = (s: 'all' | Status) => { setShow(s); setStay(new Set(s === 'all' ? [] : album.songs.filter((f) => statusOf(f) === s).map((f) => f.id))) }
  const flip = (id: string) => setShut((x) => { const y = new Set(x); if (!y.delete(id)) y.add(id); return y })

  // the song opened from elsewhere: scrolled to (again once the songs above it are there)
  useEffect(() => {
    if (!focus) { if (scroll.current) scroll.current.scrollTop = 0; return }
    const to = () => [...(scroll.current?.querySelectorAll<HTMLElement>('[data-song]') ?? [])].find((x) => x.dataset.song === focus)?.scrollIntoView({ block: 'start' })
    to()
    const ts = [120, 500].map((ms) => window.setTimeout(to, ms))
    return () => ts.forEach((t) => window.clearTimeout(t))
  }, [focus, album.id])

  const guardOf = useGuards(leaveGuard)

  // v3.12.0: a song saved to the LNV goes below the ones still to do – with its own number and colour
  const songs = doneLast(album.songs.filter(fits), (f) => statusOf(f) === 'complete')
  const touched = useNextOnTop(scroll, songs.map((f) => f.id))
  const countOf = (s: Status) => album.songs.filter((f) => statusOf(f) === s).length
  return (
    <div className="sm-detail rv-case fam al">
      <div className="sm-detail-top fam-top al-top">
        <div className="sm-detail-nav">
          <h3 title={album.name}>{album.name}</h3>
          <StatusChip status={a.status} done={a.done} total={a.total} />
          <span className="grow" />
          <span className="muted rv-pos">{n(pos)} of {n(total)}</span>
          <button type="button" className="sm-nav" disabled={pos <= 1} onClick={prev} title="Previous album (↑)"><ArrowLeft size={15} /></button>
          <button type="button" className="sm-nav" disabled={pos >= total} onClick={next} title="Next album (↓)"><ArrowRight size={15} /></button>
          <button type="button" className="btn sm" onClick={() => setTool({ mode: 'bulk' })} title="One language, composer, lyricist, publisher, work type or type of work for all or some songs of the album"><ListChecks size={14} />Bulk edit</button>
          <button type="button" className="btn sm fam-copy-btn" onClick={() => setTool({ mode: 'copy' })} title="Copy details from one song into the other songs of the album and their versions"><Copy size={14} />Copy details</button>
        </div>
        <div className="fam-counts">
          <span className="fam-count al-n" title="Songs with everything checked – All checked or Completed">Songs checked <b>{n(a.checked)}</b> of {n(a.songs)}</span><span className="fam-count al-n">Versions checked <b>{n(a.done)}</b> of {n(a.total)}</span>
          <span className="fam-count al-n" title="Songs added with Add a song or Create new metadata">Added songs <b>{n(a.added)}</b></span>
          <span className={`fam-count ${a.todo ? 'todo' : 'checked'}`}>To check <b>{n(a.todo)}</b></span><span className="fam-count exact">Original <b>{n(a.exact)}</b></span>
          <span className="fam-count version">Other version <b>{n(a.version)}</b></span>{a.deleted > 0 && <span className="fam-count deleted">Deleted <b>{n(a.deleted)}</b></span>}
          <span className="fam-count notours">Not our client <b>{n(a.notOurs)}</b></span>
          <InfoTip wide label="How an album is checked"><>Every song of the album, one below another – check each as in Song wise. A song is in the album of its main version’s LNV row (the LNV’s film / album), else of its {shared.d.source} recording. A song saved to the LNV moves below the others. The album is completed once each song is saved.</></InfoTip>
          <span className="grow" />
          <Dropdown<'all' | Status> className="rv-dd al-show" label="Which songs of the album" value={show} onChange={pickShow} menuWidth={220}
            options={[{ value: 'all', label: `All songs ${n(album.songs.length)}` }, ...(['todo', 'part', 'done', 'complete'] as const).map((s) => ({ value: s, label: `${STATUS[s]} ${n(countOf(s))}` }))]} />
          <button type="button" className="rv-text-btn" onClick={() => setShut(shut.size ? new Set() : new Set(album.songs.map((f) => f.id)))}>{shut.size ? 'Expand all' : 'Collapse all'}</button>
        </div>
      </div>
      <div className="rv-scroll al-scroll" ref={scroll}>
        {!songs.length && <p className="cv-none">No song of this album is “{show === 'all' ? 'here' : STATUS[show]}”.</p>}
        {songs.map((f) => {
          const no = album.songs.indexOf(f) + 1, who = takenBy(f), closed = shut.has(f.id), pr = progressOf(p, f, completed)
          const head = <button type="button" className="al-no" onClick={() => flip(f.id)} aria-expanded={!closed} title={closed ? 'Open this song' : 'Fold this song'}>{closed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}Song {n(no)}</button>
          return (
            <section key={f.id} data-song={f.id} className={`al-song tint-${(no - 1) % TINTS}`} aria-label={f.title} onPointerDown={() => { touched.current = f.id; seen(f.id) }}>
              {who ? <SongTaken who={who} title={f.title} />
                : closed ? <div className="al-shut">{head}<b>{f.title}</b><StatusChip small status={pr.status} done={pr.done} total={pr.total} /></div>
                  : <Near root={scroll} now={focus === f.id}>
                    <WebSearch stage={1} client={clientId} song={f.id}><FamilyView {...shared} f={f} byAlbum pos={no} total={album.songs.length} prev={prev} next={next} wideBtn={null}
                      updated={updates[f.id]} completed={completed.has(familyKey(f))} leaveGuard={guardOf(f.id)}
                      embed={{ no: head, copy: album.songs.length > 1 ? () => setTool({ mode: 'copy', start: f.id }) : undefined }} /></WebSearch></Near>}
            </section>)
        })}
      </div>
      {tool && <AlbumTool clientId={clientId} tool={tool} first={album.id} albums={albums} shared={shared} completed={completed} takenBy={takenBy} close={() => setTool(null)} />}
    </div>
  )
}

/** v3.12.0: the song worked on was saved and went below the others: the one that took its place is on top of the page.
 *  The song touched last goes into what this gives back – a song somebody else saves never scrolls the page. */
export function useNextOnTop(scroll: RefObject<HTMLDivElement | null>, ids: string[]) {
  const touched = useRef<string | null>(null)
  const before = useRef(ids)
  const key = ids.join('|')
  useLayoutEffect(() => {
    const was = before.current, i = touched.current ? was.indexOf(touched.current) : -1
    before.current = ids
    if (i < 0 || ids.length !== was.length || ids.indexOf(touched.current!) <= i) return
    [...(scroll.current?.querySelectorAll<HTMLElement>('[data-song]') ?? [])].find((x) => x.dataset.song === ids[i])?.scrollIntoView({ block: 'start' })
  }, [key])   // eslint-disable-line react-hooks/exhaustive-deps
  return touched
}

/** The leave guards of an album's songs as one. */
export function useGuards(leaveGuard: Guard) {
  // before another album (or song) opens: each song checked through but not saved to the LNV shows its preview, one after another
  const guards = useRef(new Map<string, Guard>())
  const guardOf = useCallback((id: string) => {
    let g = guards.current.get(id)
    if (!g) { g = { current: null }; guards.current.set(id, g) }
    return g
  }, [])
  useEffect(() => {
    leaveGuard.current = (go) => {
      const asked = new Set<string>()
      const ask = (): boolean => {
        for (const [id, g] of guards.current) {
          if (asked.has(id)) continue
          asked.add(id)
          if (g.current?.(() => { if (!ask()) go() })) return true
        }
        return false
      }
      return ask()
    }
    return () => { leaveGuard.current = null }
  }, [leaveGuard])
  return guardOf
}

/** A song drawn once it comes near the screen – and kept from then on: an album of many songs opens at once. */
export function Near({ root, now, children }: { root: RefObject<HTMLDivElement | null>; now: boolean; children: React.ReactNode }) {
  const [on, setOn] = useState(now)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (now) setOn(true)   // eslint-disable-line react-hooks/set-state-in-effect
    if (on || now || !box.current) return
    // (narrow windows: the page scrolls, not the panel)
    const scrolls = root.current && getComputedStyle(root.current).overflowY !== 'visible'
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setOn(true) }, { root: scrolls ? root.current : null, rootMargin: '700px 0px' })
    io.observe(box.current)
    return () => io.disconnect()
  }, [on, now, root])
  return on || now ? <>{children}</> : <div ref={box} className="al-wait muted"><span className="spinner small-dark" /></div>
}

/** Copy details and Bulk edit of an album. Each song says how a value goes into it (FamilyView's probe – nothing on
 *  screen), so it is saved just as from the song's own screen. */
function AlbumTool({ clientId, tool, first, albums, shared, completed, takenBy, close }: {
  clientId: number; tool: Tool; first: string; albums: Album[]; shared: Shared; completed: ReadonlySet<string>; takenBy: (f: Family) => WorkerT | undefined; close: () => void
}) {
  // v3.9.3: closed on another album than the one it was opened from: it opens on that one again
  const at = `mrm-ac-at:${clientId}:${tool.mode}:${first}`
  const [id, setIdState] = useState(() => { try { const x = tool.start ? null : sessionStorage.getItem(at); return x && albums.some((a) => a.id === x) ? x : first } catch { return first } })
  const setId = (x: string) => { setIdState(x); try { sessionStorage.setItem(at, x) } catch { /* private mode */ } }
  const album = albums.find((x) => x.id === id) ?? albums[0]
  const { d, p, toast, commit } = shared
  // the songs offered are those free when the popup opened: one taken meanwhile is refused by the server
  const free = album.songs.filter((f) => !takenBy(f)), key = free.map((f) => f.id).join('|')
  const probes = useRef(new Map<string, SongCopy>())
  const [got, setGot] = useState<{ album: string; songs: SongCopy[] } | null>(null)
  useLayoutEffect(() => {
    setGot({ album: album.id, songs: key.split('|').flatMap((k) => probes.current.get(k) ?? []) })   // eslint-disable-line react-hooks/set-state-in-effect
  }, [album, key, d, p])
  const fields = useMemo(() => tool.mode === 'bulk' ? BULK_FIELDS : [...BULK_FIELDS, ...PREVIEW_FIELDS.filter((f) => !BULK_FIELDS.includes(f))], [tool.mode])

  const save = async (plan: AlbumPlan, from: string) => {
    const todo = [...toPaste(plan)].flatMap(([song, cols]) => { const x = probes.current.get(song); return x ? [{ x, values: [...cols].map(([k, values]) => ({ key: k, values })) }] : [] })
    // one version that cannot take a value stops all of it, before anything is changed
    const wrong = todo.map(({ x, values }) => x.problem(values)).find(Boolean)
    if (wrong) { toast(wrong, 'bad'); return false }
    const items: CleanDecisionIn[] = [], typed: (() => Promise<boolean>)[] = []
    for (const { x, values } of todo) { const r = x.paste(values, from); items.push(...r.items); typed.push(...r.typed) }
    await new Promise((r) => window.setTimeout(r, 60))   // (the values are in the queue: saved together, at once)
    let ok = await commit(items)
    for (const one of typed) if (ok) ok = await one()
    if (ok) { try { sessionStorage.removeItem(at) } catch { /* private mode */ } const s = planSize(plan); toast(`${n(s.values)} value${s.values === 1 ? '' : 's'} saved in ${n(s.versions)} version${s.versions === 1 ? '' : 's'} of ${n(s.songs)} song${s.songs === 1 ? '' : 's'}`, 'good') }
    return ok
  }
  return <>
    {free.map((f) => <FamilyView key={f.id} {...shared} f={f} pos={1} total={1} prev={close} next={close} wideBtn={null} completed={completed.has(familyKey(f))} probe={(x) => { probes.current.set(f.id, x) }} />)}
    {got && got.album === album.id && <AlbumCopy key={album.id} mode={tool.mode} album={album} albums={albums.map((x) => ({ id: x.id, name: x.name, songs: x.songs.length }))} pickAlbum={setId}
      songs={got.songs} taken={album.songs.flatMap((f) => { const w = takenBy(f); return w ? [{ title: f.title, by: w.name }] : [] })}
      fields={fields} lists={d.song_lists} start={album.id === first ? tool.start : undefined} keep={`mrm-ac:${clientId}:${tool.mode}:${album.id}`} save={save} close={close} toast={toast} />}
  </>
}
