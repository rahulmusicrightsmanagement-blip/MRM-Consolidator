import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, Copy, ListChecks } from 'lucide-react'
import { Dropdown, InfoTip } from '../../components/ui'
import type { IprsFamily, IprsItem } from '../../lib/api'
import { useToast } from '../../lib/toast'
import { SongTaken } from '../../lib/working'
import { doneLast } from '../../lib/walk'
import type { WorkerT } from '../../lib/workingModel'
import { AlbumCopy } from './AlbumCopy'
import { Near, TINTS, useGuards, useNextOnTop } from './AlbumView'
import type { Guard } from './AlbumView'
import { n } from './Block'
import { useKeys } from './CaseParts'
import { STATUS, StatusChip } from './Families'
import type { Status } from './Families'
import { SongPanel, copyColsOf, copyFields, copyItems, copyPeople, useIr } from './IprsReview'
import { WebSearch } from './WebSearch'
import { BULK_FIELDS, albumKey, planSize, toPaste } from './albumModel'
import type { AlbumPlan } from './albumModel'
import { iprsAlbumName, iprsAlbumProgress } from './iprsAlbumModel'
import type { IprsAlbum } from './iprsAlbumModel'

type Tool = { mode: 'copy' | 'bulk'; start?: string }
const statusOf = (f: IprsFamily) => f.state as Status

/** v3.11.0 – "Album wise" in LNV vs IPRS: every song of one album on one page, each checked the very same way as song
 *  wise (SongPanel) – with Bulk edit and Copy details across them, as in Muso vs LNV (AlbumView). */
export function IprsAlbumView({ album, albums, fams, lnvOnly, takenBy, focus, seen, pos, total, go, showUndo, leaveGuard, skipped }: {
  album: IprsAlbum; albums: IprsAlbum[]; fams: Map<string, IprsFamily>; lnvOnly: IprsFamily[]
  takenBy: (f: IprsFamily) => WorkerT | undefined
  /** the song to show first (opened from elsewhere) */
  focus: string | null
  seen: (key: string) => void
  pos: number; total: number; go: (d: number) => void; showUndo: (song: string | null) => void
  leaveGuard: Guard; skipped: Set<string>
}) {
  const { d, clientId } = useIr()
  const [show, setShow] = useState<'all' | Status>('all')
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set())
  const [tool, setTool] = useState<Tool | null>(null)
  const scroll = useRef<HTMLDivElement>(null)
  useKeys({ arrowdown: () => go(1), j: () => go(1), arrowup: () => go(-1), k: () => go(-1) })
  // a song stays on the page while it is worked on, also when it no longer fits "Which songs"
  const [stay, setStay] = useState<ReadonlySet<string>>(new Set())
  const pickShow = (s: 'all' | Status) => { setShow(s); setStay(new Set(s === 'all' ? [] : album.songs.filter((f) => statusOf(f) === s).map((f) => f.key))) }
  const flip = (key: string) => setShut((x) => { const y = new Set(x); if (!y.delete(key)) y.add(key); return y })
  useEffect(() => {
    if (!focus) { if (scroll.current) scroll.current.scrollTop = 0; return }
    const to = () => [...(scroll.current?.querySelectorAll<HTMLElement>('[data-song]') ?? [])].find((x) => x.dataset.song === focus)?.scrollIntoView({ block: 'start' })
    to()
    const ts = [120, 500].map((ms) => window.setTimeout(to, ms))
    return () => ts.forEach((t) => window.clearTimeout(t))
  }, [focus, album.id])
  const guardOf = useGuards(leaveGuard)

  const a = iprsAlbumProgress(album, undefined, d.works)
  const at = { exact: 0, version: 0, out: 0 }
  for (const f of album.songs) for (const no of f.works) {
    const w = d.works[no], to = w.answer ? w.place?.to : null
    if (to === 'original') at.exact += 1; else if (to === 'version') at.version += 1; else if (to === 'new') at.out += 1
  }
  const alone = lnvOnly.filter((f) => `a:${albumKey(iprsAlbumName(f))}` === album.id).length
  // v3.12.0: a song saved to the LNV goes below the ones still to do – with its own number and colour
  const songs = doneLast(album.songs.filter((f) => show === 'all' || stay.has(f.key) || statusOf(f) === show), (f) => statusOf(f) === 'complete')
  const touched = useNextOnTop(scroll, songs.map((f) => f.key))
  const countOf = (s: Status) => album.songs.filter((f) => statusOf(f) === s).length
  return (
    <div className="sm-detail rv-case fam al">
      <div className="sm-detail-top fam-top al-top">
        <div className="sm-detail-nav">
          <h3 title={album.name}>{album.name}</h3>
          <StatusChip status={a.status} done={a.done} total={a.total} />
          <span className="grow" />
          <span className="muted rv-pos">{n(pos)} of {n(total)}</span>
          <button type="button" className="sm-nav" disabled={total < 2} onClick={() => go(-1)} title="Previous album (↑)"><ArrowLeft size={15} /></button>
          <button type="button" className="sm-nav" disabled={total < 2} onClick={() => go(1)} title="Next album (↓)"><ArrowRight size={15} /></button>
          <button type="button" className="btn sm" onClick={() => setTool({ mode: 'bulk' })} title="One language, composer, lyricist, publisher, work type or type of work for all or some songs of the album"><ListChecks size={14} />Bulk edit</button>
          <button type="button" className="btn sm fam-copy-btn" onClick={() => setTool({ mode: 'copy' })} title="Copy details from one song into the other songs of the album and their versions"><Copy size={14} />Copy details</button>
        </div>
        <div className="fam-counts">
          <span className="fam-count al-n" title="Songs with everything checked – All checked or Completed">Songs checked <b>{n(a.checked)}</b> of {n(a.songs)}</span><span className="fam-count al-n">IPRS works checked <b>{n(a.done)}</b> of {n(a.total)}</span><span className="fam-count al-n">LNV rows <b>{n(a.rows)}</b></span>
          <span className="fam-count al-n" title="Songs added with Add a song or Create new metadata">Added songs <b>{n(a.added)}</b></span>
          <span className={`fam-count ${a.left ? 'todo' : 'checked'}`}>To check <b>{n(a.left)}</b></span><span className="fam-count exact">Original <b>{n(at.exact)}</b></span>
          <span className="fam-count version">Other version <b>{n(at.version)}</b></span>{at.out > 0 && <span className="fam-count version">New row <b>{n(at.out)}</b></span>}
          <span className="fam-count notours">Not our client <b>{n(a.notOurs)}</b></span>
          <InfoTip wide label="How an album is checked"><>Every song of the album with an IPRS work, one below another – check each as in Song wise. A song is in the album of its Original LNV row. A song saved to the LNV moves below the others. The album is completed once each song is saved.{alone > 0 && <> {n(alone)} more song{alone === 1 ? '' : 's'} of this album {alone === 1 ? 'is' : 'are'} under <b>Only in the LNV</b> – IPRS has no work for {alone === 1 ? 'it' : 'them'}.</>}</></InfoTip>
          <span className="grow" />
          <Dropdown<'all' | Status> className="rv-dd al-show" label="Which songs of the album" value={show} onChange={pickShow} menuWidth={220}
            options={[{ value: 'all', label: `All songs ${n(album.songs.length)}` }, ...(['todo', 'part', 'done', 'complete'] as const).map((s) => ({ value: s, label: `${STATUS[s]} ${n(countOf(s))}` }))]} />
          <button type="button" className="rv-text-btn" onClick={() => setShut(shut.size ? new Set() : new Set(album.songs.map((f) => f.key)))}>{shut.size ? 'Expand all' : 'Collapse all'}</button>
        </div>
      </div>
      <div className="rv-scroll al-scroll" ref={scroll}>
        {!songs.length && <p className="cv-none">No song of this album is “{show === 'all' ? 'here' : STATUS[show]}”.</p>}
        {songs.map((f) => {
          const no = album.songs.indexOf(f) + 1, who = takenBy(f), closed = shut.has(f.key)
          const head = <button type="button" className="al-no" onClick={() => flip(f.key)} aria-expanded={!closed} title={closed ? 'Open this song' : 'Fold this song'}>{closed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}Song {n(no)}</button>
          return (
            <section key={f.key} data-song={f.key} className={`al-song tint-${(no - 1) % TINTS}`} aria-label={f.title} onPointerDown={() => { touched.current = f.key; seen(f.key) }}>
              {who ? <SongTaken who={who} title={f.title} />
                : closed ? <div className="al-shut">{head}<b>{f.title}</b><StatusChip small status={statusOf(f)} done={f.answered} total={f.total} /></div>
                  : <Near root={scroll} now={focus === f.key}>
                    <WebSearch stage={2} client={clientId} song={f.key}><SongPanel f={f} fams={fams} pos={no} total={album.songs.length} go={go} showUndo={showUndo} leaveGuard={guardOf(f.key)} skipped={skipped}
                      embed={{ no: head, copy: album.songs.length > 1 ? () => setTool({ mode: 'copy', start: f.key }) : undefined }} /></WebSearch></Near>}
            </section>)
        })}
      </div>
      {tool && <IprsAlbumTool tool={tool} first={album.id} albums={albums} takenBy={takenBy} close={() => setTool(null)} />}
    </div>
  )
}

/** Copy details and Bulk edit of an album: the LNV rows of its songs and the songs added to them. */
function IprsAlbumTool({ tool, first, albums, takenBy, close }: { tool: Tool; first: string; albums: IprsAlbum[]; takenBy: (f: IprsFamily) => WorkerT | undefined; close: () => void }) {
  const { save, clientId } = useIr()
  const toast = useToast()
  // closed on another album than the one it was opened from: it opens on that one again
  const at = `mrm-ac2-at:${clientId}:${tool.mode}:${first}`
  const [id, setIdState] = useState(() => { try { const x = tool.start ? null : sessionStorage.getItem(at); return x && albums.some((a) => a.id === x) ? x : first } catch { return first } })
  const setId = (x: string) => { setIdState(x); try { sessionStorage.setItem(at, x) } catch { /* private mode */ } }
  const album = albums.find((x) => x.id === id) ?? albums[0]
  const free = album.songs.filter((f) => !takenBy(f))
  const songs = free.map((f) => ({ id: f.key, title: f.title, cols: copyColsOf(f) }))
  const all = copyFields().map((x) => x.label)
  const fields = tool.mode === 'bulk' ? BULK_FIELDS : [...BULK_FIELDS, ...all.filter((x) => !BULK_FIELDS.includes(x))]

  const put = async (plan: AlbumPlan, from: string, src: { song: string; col: { key: string } } | null) => {
    const source = src && free.find((f) => f.key === src.song)
    const items: IprsItem[] = []
    for (const [song, cols] of toPaste(plan)) {
      const f = free.find((x) => x.key === song)
      if (!f) continue
      for (const [col, values] of cols) {
        // a name's CAE / IPI: where it is copied from, else the one it has on this row already
        const ipiOf = (label: string, name: string) => [...(source ? copyPeople(source, src.col.key, label) : []), ...copyPeople(f, col, label)].find((p) => p.ipi && p.name.toLowerCase() === name.toLowerCase())?.ipi ?? ''
        const got = copyItems(f, col, values, ipiOf, from, `album:${f.key}`)
        // one row that cannot take a value stops all of it, before anything is saved
        if (got.wrong) { toast(got.wrong, 'bad'); return false }
        items.push(...got.items)
      }
    }
    if (!items.length) return false
    const s = planSize(plan), many = (k: number, one: string) => `${n(k)} ${one}${k === 1 ? '' : 's'}`
    const ok = await save(items, `${many(s.values, 'value')} saved in ${many(s.versions, 'version')} of ${many(s.songs, 'song')}`, true)
    if (ok) try { sessionStorage.removeItem(at) } catch { /* private mode */ }
    return ok
  }
  return <AlbumCopy key={album.id} mode={tool.mode} album={album} albums={albums.map((x) => ({ id: x.id, name: x.name, songs: x.songs.length }))} pickAlbum={setId}
    songs={songs} taken={album.songs.flatMap((f) => { const w = takenBy(f); return w ? [{ title: f.title, by: w.name }] : [] })}
    fields={fields} start={album.id === first ? tool.start : undefined} keep={`mrm-ac2:${clientId}:${tool.mode}:${album.id}`} save={put} close={close} toast={toast} />
}
