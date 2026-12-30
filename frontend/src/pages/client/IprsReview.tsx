import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, Ban, Check, CheckCheck, Circle, CircleCheck, CircleDot, CircleX, Clock, Copy, Ellipsis, Pencil, Trash2, Eye, Link2, ListMusic, Plus, Search, Undo2, X } from 'lucide-react'
import { ConfirmDialog, Dropdown, FileButton, InfoTip, LockToggle, ResizeHandle, onBackdrop, popupsOpen, usePopup } from '../../components/ui'
import { api } from '../../lib/api'
import type { IprsCaeQ, IprsContributor, IprsFamily, IprsItem, IprsLnvRow, IprsPerson, IprsPreview, IprsPreviewCell, IprsReady, IprsTitleQ, IprsTo, IprsWork } from '../../lib/api'
import { LIST_W, SIDE_W, TOP_SLOT, useFlag, usePeek, useWidth } from '../../lib/peek'
import { isToday, localDay } from '../../lib/today'
import { useToast } from '../../lib/toast'
import { Busy, SongTaken, WorkingNow, useWorking } from '../../lib/working'
import { blockedText, firstFree, holdsFor } from '../../lib/workingModel'
import { n } from './Block'
import { Kbd, useKeys } from './CaseParts'
import { EditBox, EditLine, TypeIn } from './EditParts'
import { SaveBar, SongMenu, STATUS, StatusChip } from './Families'
import type { Status } from './Families'
import { LastUpdated } from './LastUpdated'
import { DoneOpt, LayoutRow, ListOpt, Steps } from './SongReview'
import { UndoView } from './UndoView'
import { IprsAddSong } from './IprsAddSong'
import type { IprsTyped } from './IprsAddSong'
import { CopyDetails } from './CopyDetails'
import { IprsAlbumView } from './IprsAlbum'
import { iprsAlbumProgress, iprsAlbumsOf, iprsNotOurs } from './iprsAlbumModel'
import type { IprsAlbum } from './iprsAlbumModel'
import { ListTotals } from './ListTotals'
import { doneLast, useWalk } from '../../lib/walk'
import type { CopyCol } from './copyModel'
import { newTypedKey } from './IprsAddSong'
import { IsrcMore, SplitContext, useIsrcMore } from './IsrcMore'
import { NewMetadata } from './NewMetadata'
import { PLACES } from './splitModel'
import type { SplitSrc } from './splitModel'
import { placeName, typedBy, typedField, typedIn, typedOpen, typedPatch, typedPatchProblem } from './addSongModel'
import { ALT_FILM, mustOf } from './editModel'
import { useKinds } from './kinds'
import { versionKindOf } from './matchModel'
import { whenText } from './when'
import { Find, Isrcs, WebMark, WebSearch, useWebSaved } from './WebSearch'
import { XNav, XScroll, useXScroll } from './xscroll'
import type { XScrollT } from './xscroll'

/** v3.0.0 – step 3, LNV vs IPRS, laid out like Muso vs LNV: the stage 2 LNV's songs in a list, each song with its
 *  Original LNV row as the base, the IPRS works beside it (To check · Original · Other version · New row / not the
 *  client's) and the LNV's other versions with the works on them. Each IPRS work shows the IPRS stage's checks –
 *  tunecode on the row, ISRCs, shares 25 / 25 / 50, the client's CAE and share (Client status), the others (General
 *  status) – and asks what only the reviewer can say. The LNV's own values are never written over by IPRS.
 *  v3.0.1 – the tools of Muso vs LNV: Review songs · Saved to the LNV · Undo · the save state · the ⋯ menu (lists,
 *  progress, last updated song, layout); the steps at the top right; the song list closing by itself or locked open,
 *  as wide as dragged; Which songs · Match on · Order; tables held and dragged (left or right button) with a scroll bar
 *  on top; a pencil on every value (the LNV row's – or the IPRS work's – typed in place); Preview in LNV, then Save to
 *  LNV · completed. Engine: backend/catalogue/engine/iprs_review.py. */

type Section = 'songs' | 'new' | 'lnv'
const SECTION: Record<Section, string> = { songs: 'Songs', new: 'Not in the LNV', lnv: 'Only in the LNV' }
type Show = 'all' | 'todo' | 'new' | 'part' | 'done' | 'complete' | 'today'
type Sort = 'az' | 'za' | 'left1' | 'left2' | 'least' | 'todo' | 'updated'
const SORTS: [Sort, string][] = [['az', 'A → Z'], ['za', 'Z → A'], ['left1', 'Left to check 1'], ['left2', 'Left to check 2'],
  ['least', 'Least left to check'], ['todo', 'Most left to check'], ['updated', 'Last updated first']]
const SORT_HINT: Partial<Record<Sort, string>> = { left1: 'Only the songs with 1 IPRS work left to check', left2: 'Only the songs with 2 IPRS works left to check',
  least: 'Fewest works left to check first – the songs with none left at the end', todo: 'Most works left to check first' }
const onlyLeft = (s: Sort) => s === 'left1' ? 1 : s === 'left2' ? 2 : 0
type Fact = 'all' | 'tunecode' | 'iswc' | 'isrc' | 'title'
const FACT: Record<Exclude<Fact, 'all'>, [string, string]> = {
  tunecode: ['Tunecode', 'An IPRS work found by its tunecode on an LNV row'], iswc: ['ISWC', 'An IPRS work found by its ISWC'],
  isrc: ['ISRC', 'An IPRS work found by an ISRC of an LNV row'], title: ['Title / writers', 'An IPRS work found by its title and writers only – check it'] }
const factOf = (w: IprsWork): Exclude<Fact, 'all'> => /tunecode/i.test(w.method) ? 'tunecode' : /iswc/i.test(w.method) ? 'iswc' : /isrc/i.test(w.method) ? 'isrc' : 'title'
/** v3.11.0: the most songs of an open album kept for this user (the server keeps 200 a page). */
const ALBUM_HOLD = 150
type Item = { id: string; a?: IprsAlbum; f?: IprsFamily; w?: IprsWork }
const TO_NAME: Record<IprsTo, string> = { original: 'Original', version: 'Other version', new: 'New row', not_ours: 'Not our client' }
const GROUPS: [string, 'composers' | 'authors' | 'publishers', (c: IprsContributor) => boolean][] = [
  ['Composer', 'composers', (c) => ['C', 'CA', 'AR', 'SR'].includes(c.role)],
  ['Lyricist', 'authors', (c) => ['A', 'CA', 'AD', 'SA', 'TR'].includes(c.role)],
  ['Publisher', 'publishers', (c) => ['E', 'SE', 'AM', 'PA', 'ES'].includes(c.role)],
]
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const pct = (x: number | null | undefined) => x == null ? '' : `${Math.round(x * 100) / 100}%`
const split = (t: string) => t.split(/\s*[|;]\s*/).map((x) => x.trim()).filter(Boolean)
const statusOf = (f: IprsFamily): Status => f.state === 'lnv_only' ? 'complete' : f.state
const leftOf = (f: IprsFamily) => f.total - f.answered
const songOfWork = (w: IprsWork) => `w:${w.no}`

/** strict: false too when some of it was not written (somebody else has the song open) */
type Save = (items: IprsItem[], said?: string, strict?: boolean) => Promise<boolean>
/** What every part of a song needs: the data, the save, the values typed. */
type Ctx = { d: IprsReady; busy: boolean; save: Save; clientId: number }
const IrContext = createContext<Ctx | null>(null)
export const useIr = () => useContext(IrContext)!

export default function IprsReview({ clientId, onChange, onNeeds, extra }: {
  clientId: number; onChange?: () => void; onNeeds?: (open: number) => void
  /** shown in the ⋯ menu (the earlier match & review view) */
  extra?: ReactNode
}) {
  const toast = useToast()
  const [d, setD] = useState<IprsReady | null>(null)
  const [why, setWhy] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [section, setSection] = useState<Section>('songs')
  const [show, setShow] = useState<Show>('all')
  const [sort, setSortState] = useState<Sort>(() => { try { const x = localStorage.getItem('mrm-ir-sort') as Sort; return SORTS.some(([id]) => id === x) ? x : 'az' } catch { return 'az' } })
  const setSort = (s: Sort) => { setSortState(s); try { if (!onlyLeft(s)) localStorage.setItem('mrm-ir-sort', s) } catch { /* private mode */ } }
  const [q, setQ] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const placeKey = `mrm-ir-place-${clientId}`
  const [selectedId, setSelectedId] = useState<string | null>(() => { try { return localStorage.getItem(placeKey) } catch { return null } })
  const [view, setView] = useState<'review' | 'saved' | 'undo' | 'notours'>('review')
  const [undoSong, setUndoSong] = useState<string | null>(null)
  const [help, setHelp] = useState(false)
  const [more, setMore] = useState(false)
  const [asking, setAsking] = useState<'confirm' | 'complete' | null>(null)
  // v2.3.0's way: a song with every work answered and not saved to the LNV shows its preview before another one opens
  const leaveGuard = useRef<((go: () => void) => boolean) | null>(null)
  const skipped = useRef(new Set<string>())
  const leave = (go: () => void) => { if (!leaveGuard.current?.(go)) go() }

  const load = useCallback(() => api.iprsReview(clientId).then((x) => {
    if (x.ready) { setD(x); setWhy(null) } else setWhy(x.why)
  }).catch((e) => setWhy((e as Error).message)), [clientId])
  useEffect(() => { void load() }, [load])
  // v3.4.0: a song completed, a work without an LNV song answered – its searches on the web go
  const webSaved = useMemo(() => d && new Set([...d.families.filter((f) => f.state === 'complete').map((f) => f.key), ...Object.values(d.works).filter((w) => w.answer).map(songOfWork)]), [d])
  useWebSaved(2, clientId, webSaved)
  const openCount = d?.counts.open
  useEffect(() => { if (openCount != null) onNeeds?.(openCount) }, [openCount, onNeeds])

  const save: Save = useCallback(async (items, said, strict) => {
    if (!d) return false
    setBusy(true)
    try {
      const x = await api.iprsSave(clientId, items, d.rev)
      if (x.ready) {
        setD(x)
        if (x.blocked.length) toast(blockedText(x.blocked), 'bad')
        else if (said) toast(said, 'good')
      }
      onChange?.()
      return !(strict && x.ready && x.blocked.length)
    } catch (e) { toast(`Not saved: ${(e as Error).message}`, 'bad'); return false } finally { setBusy(false) }
  }, [clientId, d, onChange, toast])

  const families = useMemo(() => (d?.families ?? []).filter((f) => f.state !== 'lnv_only'), [d])
  const lnvOnly = useMemo(() => (d?.families ?? []).filter((f) => f.state === 'lnv_only'), [d])
  const fams = useMemo(() => new Map((d?.families ?? []).map((f) => [f.key, f])), [d])
  const doneAt = (f: IprsFamily) => d?.who[`done:${f.key}`]?.at
  const updated = (key: string) => d?.updates.songs[key] ?? ''
  // v3.11.0: song wise or album wise – one choice for the client, the same in Muso vs LNV
  const byKey = `mrm-list-by-${clientId}`
  const [listBy, setListByState] = useState<'song' | 'album'>(() => { try { return localStorage.getItem(byKey) === 'album' ? 'album' : 'song' } catch { return 'song' } })
  const byAlbum = listBy === 'album' && section === 'songs'
  const albums = useMemo(() => iprsAlbumsOf(families), [families])
  const albumOf = useMemo(() => new Map(albums.flatMap((a) => a.songs.map((f) => [f.key, a.id] as const))), [albums])
  /** What is picked, as this list has it: a song opened from elsewhere is its album's here. */
  const pickedId = byAlbum && selectedId ? albumOf.get(selectedId) ?? selectedId : selectedId
  const lastSong = useRef<string | null>(null)
  const albumNow = (a: IprsAlbum) => iprsAlbumProgress(a, (f) => isToday(doneAt(f)), d?.works)

  const shown: Item[] = useMemo(() => {
    if (!d) return []
    const s = norm(q)
    const hit = (texts: string[]) => !s || texts.some((t) => norm(t).includes(s))
    const byTitle = (a: string, b: string) => sort === 'za' ? b.localeCompare(a) : a.localeCompare(b)
    if (section === 'new') {
      return d.new.map((no) => d.works[no])
        .filter((w) => w.no === selectedId?.slice(2) || ((show === 'all' || (show === 'done' ? !!w.answer : !w.answer)) && hit([w.title, w.no, w.isrc, w.production])))
        .sort((a, b) => sort === 'updated' ? updated(songOfWork(b)).localeCompare(updated(songOfWork(a))) || byTitle(a.title, b.title) : byTitle(a.title, b.title))
        .map((w) => ({ id: songOfWork(w), w }))
    }
    const fitsShow = (f: IprsFamily) => show === 'all' || (show === 'todo' ? f.state === 'todo' || f.state === 'part' : show === 'new' ? f.state === 'todo'
      : show === 'today' ? f.state === 'complete' && isToday(doneAt(f)) : f.state === show)
    const only = onlyLeft(sort)
    const score = (f: IprsFamily) => sort === 'todo' ? leftOf(f) : sort === 'least' ? (leftOf(f) ? -leftOf(f) : -Infinity) : 0
    const found = (f: IprsFamily) => hit([f.title, f.album, ...f.rows.flatMap((r) => [r.title, ...r.isrcs, ...r.codes.map((c) => c.code)]), ...f.works.flatMap((no) => [d.works[no].title, no, d.works[no].isrc]), ...(f.typed ?? []).flatMap((t) => [t.data.title, t.data.isrc])])
    // v3.12.0: what is saved to the LNV stands last – not in “Last updated first”, where it was just changed
    const sinks = sort !== 'updated'
    if (byAlbum) {
      const rows = albums.map((a) => ({ a, x: albumNow(a), at: a.songs.reduce((m, f) => updated(f.key) > m ? updated(f.key) : m, '') }))
        .filter(({ a, x }) => a.id === pickedId || ((!s || norm(a.name).includes(s) || a.songs.some(found)) && (!only || x.left === only)
          && (show === 'all' || (show === 'todo' ? x.status === 'todo' || x.status === 'part' : show === 'new' ? x.status === 'todo' : show === 'today' ? x.today > 0 : x.status === show))))
      const rank = (left: number) => sort === 'todo' ? left : sort === 'least' ? (left ? -left : -Infinity) : 0
      // (the songs without an album stand last, whichever way the names go)
      rows.sort((m, k) => (sort === 'updated' ? k.at.localeCompare(m.at) : (rank(k.x.left) - rank(m.x.left) || 0)) || Number(m.a.id === 'a:') - Number(k.a.id === 'a:') || byTitle(m.a.name, k.a.name))
      return doneLast(rows, ({ x }) => sinks && x.status === 'complete').map(({ a }) => ({ id: a.id, a: sort === 'za' ? { ...a, songs: [...a.songs].reverse() } : a }))
    }
    const list = (section === 'lnv' ? lnvOnly : families).filter((f) => f.key === selectedId || (
      (section === 'lnv' || fitsShow(f)) && (!only || leftOf(f) === only) && found(f)))
    list.sort((a, b) => sort === 'updated' ? updated(b.key).localeCompare(updated(a.key)) || byTitle(a.title, b.title) : (score(b) - score(a) || 0) || byTitle(a.title, b.title))
    return doneLast(list, (f) => sinks && f.state === 'complete').map((f) => ({ id: f.key, f }))
  }, [d, q, section, show, sort, selectedId, families, lnvOnly, byAlbum, albums])   // eslint-disable-line react-hooks/exhaustive-deps

  // the song picked – else the list's first nobody else has open
  const songKeyOf = (x: Item) => `i3:${x.f?.key ?? x.id}`
  const titleOf = (x: Item | null | undefined) => x?.a?.name ?? x?.f?.title ?? x?.w?.title ?? ''
  const first = useRef({ list: '', id: '' })   // (the song opened first stays, also once it is completed)
  const listKey = JSON.stringify([section, show, sort, q, listBy])
  const sel = shown.find((x) => x.id === pickedId) ?? firstFree(shown, listKey, () => false, first)
  const isComplete = (x: Item | null | undefined) => !!x && (x.a ? albumNow(x.a).status === 'complete' : x.f?.state === 'complete')
  const { walk, moved } = useWalk(shown, sel?.id, sort !== 'updated' && isComplete(sel), listKey)
  const at = sel ? walk.indexOf(sel) : -1
  const heldNow = useRef<((key: string) => unknown) | null>(null)   // (who has what open, as last heard)
  const { others, heldBy, stale } = useWorking({ holds: holdsFor(...(view !== 'review' || !sel ? [] : sel.a ? sel.a.songs.filter((f) => !heldNow.current?.(`i3:${f.key}`)).slice(0, ALBUM_HOLD).map((f) => ({ key: `i3:${f.key}`, title: f.title })) : [{ key: songKeyOf(sel), title: titleOf(sel) }])), rev: d?.rev, stage: 2, reload: load, ready: !busy })
  useEffect(() => { heldNow.current = heldBy })
  // (an album opens also when some of its songs are taken: those say so)
  const takenBy = (x: Item) => x.a ? undefined : heldBy(songKeyOf(x))
  const go = (delta: number) => {
    if (!walk.length) return
    for (let k = 1; k <= walk.length; k += 1) {
      const x = walk[(Math.max(0, at) + delta * k + walk.length * k) % walk.length]
      if (!takenBy(x)) { if (x !== sel) leave(() => setSelectedId(x.id)); return }
    }
  }
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  useEffect(() => { if (sel && !moved) refs.current[sel.id]?.scrollIntoView({ block: 'nearest' }) }, [sel, moved])
  useEffect(() => { if (sel) try { localStorage.setItem(placeKey, sel.id) } catch { /* private mode */ } }, [sel, placeKey])

  // the song list: closes by itself to a slim strip, or locked open (W) – as wide as dragged
  const [listLock, setListLock] = useFlag('mrm-list-lock', false)
  const listPeek = usePeek(60, 360)
  const lockList = () => { setListLock(!listLock); listPeek.set(false) }
  const [listW, setListW] = useWidth(LIST_W.key, LIST_W.min, LIST_W.max)
  const [sideLock, setSideLock] = useFlag('mrm-side-lock', false)
  const [sideW, setSideW] = useWidth(SIDE_W.key, SIDE_W.min, SIDE_W.max)
  const dockRef = useRef<HTMLDivElement>(null)
  const [topSlot] = useState(() => document.getElementById(TOP_SLOT))
  const moreBtn = useRef<HTMLButtonElement>(null)
  const morePop = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!more) return
    const away = (e: Event) => {
      const t = e.target as Element
      if (!morePop.current?.contains(t) && !moreBtn.current?.contains(t) && !t.closest?.('.dd-menu, .modal-backdrop')) setMore(false)
    }
    window.addEventListener('pointerdown', away, true)
    return () => window.removeEventListener('pointerdown', away, true)
  }, [more])
  const pick = (id: string) => {
    if (id === sel?.id) { if (!listLock) listPeek.set(false); return }
    leave(() => { setSelectedId(id); if (!listLock) listPeek.set(false) })
  }
  const pickSection = (s: Section) => leave(() => { setView('review'); setSection(s); setSelectedId(null) })
  useKeys({ w: lockList, '/': () => { if (!listLock) listPeek.set(true); searchRef.current?.focus() }, '?': () => setHelp((h) => !h), h: () => setMore((m) => !m), escape: () => setMore(false) })
  const showUndo = (song: string | null) => { setUndoSong(song); setView('undo') }

  // v3.1.0: today's work told to the server for the client list – songs completed, their works, songs added
  const dayKey = (() => {
    if (!d) return ''
    let songs = 0, versions = 0, added = 0
    for (const f of d.families) {
      if (f.state === 'complete' && isToday(d.who[`done:${f.key}`]?.at)) { songs += 1; versions += f.total }
      added += (f.typed ?? []).filter((x) => isToday(x.data.at)).length
    }
    return JSON.stringify({ date: localDay(), songs, versions, added, stage: 2 })
  })()
  const toldDay = useRef('')
  useEffect(() => {
    if (!dayKey || dayKey === toldDay.current) return
    toldDay.current = dayKey
    api.progress(clientId, null, JSON.parse(dayKey)).catch(() => { toldDay.current = '' })
  }, [dayKey, clientId])

  if (why) return <div className="cs-empty"><span>{why}</span></div>
  if (!d) return <div className="loading"><span className="spinner" />Comparing the stage 2 LNV with IPRS…</div>

  const works = Object.values(d.works)
  const open = works.filter((w) => !w.answer)
  const sure = open.filter((w) => w.suggest.to && w.suggest.sure)
  const typedLeft = families.reduce((t, f) => t + typedOpen(f.typed ?? []), 0)   // v3.6.0: "Check details later"
  const needs = open.length - sure.length + typedLeft
  const checked = families.filter((f) => f.state === 'done')
  const states = families.reduce((t, f) => {
    t[f.state as Status] += 1; t.works += f.total; t.answered += f.answered
    if (f.state === 'complete') { t.completeV += f.total; if (isToday(doneAt(f))) { t.today += 1; t.todayV += f.total } }
    return t
  }, { todo: 0, part: 0, done: 0, complete: 0, today: 0, completeV: 0, todayV: 0, works: 0, answered: 0 })
  // v3.1.0: the songs added today (Add a song)
  const addedToday = families.concat(lnvOnly).reduce((t, f) => t + (f.typed ?? []).filter((x) => isToday(x.data.at)).length, 0)
  // v3.12.0: the same counts song wise and album wise
  const totals = { checked: states.done + states.complete, songs: families.length, done: states.answered, total: states.works,
    added: families.reduce((t, f) => t + (f.typed ?? []).length, 0), notOurs: families.reduce((t, f) => t + iprsNotOurs(f, d.works), 0) }
  const counts = works.reduce((t, w) => {
    const p = w.answer ? w.place : null
    if (!w.answer) t.todo += 1
    else if (p?.to === 'original') t.exact += 1
    else if (p?.to === 'version') t.version += 1
    else if (p?.to === 'new') t.newrow += 1
    else if (p?.to === 'not_ours') t.out += 1
    return t
  }, { todo: 0, exact: 0, version: 0, newrow: 0, out: 0 })
  const sizeOf: Record<Section, number> = { songs: families.length, new: d.new.length, lnv: lnvOnly.length }
  const matchCounts = (
    <span className="ls-sub"><i className="todo">To check {n(counts.todo + typedLeft)}</i><i className="exact">Original {n(counts.exact)}</i>
      <i className="version">Other version {n(counts.version)}</i>{counts.out > 0 && <i className="deleted">Not our client {n(counts.out)}</i>}
      <i className="checked">Checked {n(works.length - counts.todo)}</i></span>
  )
  // v3.11.0: album wise – the same numbers over albums
  const aStates = { todo: 0, part: 0, done: 0, complete: 0, today: 0, left1: 0, left2: 0 }
  if (byAlbum) for (const a of albums) { const x = albumNow(a); aStates[x.status] += 1; if (x.today) aStates.today += 1; if (x.left === 1) aStates.left1 += 1; if (x.left === 2) aStates.left2 += 1 }
  const setListBy = (by: 'song' | 'album') => { if (by !== listBy) leave(() => {
    // the song on screen stays on screen: its album opens at it – and back
    if (by === 'song' && sel?.a) setSelectedId(sel.a.songs.find((f) => f.key === lastSong.current)?.key ?? sel.a.songs[0].key)
    if (by === 'album' && sel?.f) setSelectedId(sel.f.key)
    setListByState(by)
    try { localStorage.setItem(byKey, by) } catch { /* private mode */ }
  }) }
  const showCount = (k: Show) => byAlbum ? (k === 'all' ? albums.length : k === 'todo' ? aStates.todo + aStates.part : k === 'new' ? aStates.todo : aStates[k]) : section === 'new'
    ? (k === 'all' ? d.new.length : k === 'done' ? d.new.filter((no) => d.works[no].answer).length : d.new.filter((no) => !d.works[no].answer).length)
    : k === 'all' ? families.length : k === 'todo' ? states.todo + states.part : k === 'new' ? states.todo : k === 'today' ? states.today : states[k]
  const leftCount = (k: number) => byAlbum ? (k === 1 ? aStates.left1 : aStates.left2) : families.filter((f) => leftOf(f) === k).length
  const sorts = section === 'songs' ? SORTS : [...SORTS.slice(0, 2), SORTS[6]]
  const sortShown = sorts.some(([id]) => id === sort) ? sort : 'az'
  /** The heading over the completed ones, below those still to do. */
  const sep = (x: Item, i: number) => sort !== 'updated' && i > 0 && isComplete(x) && !isComplete(shown[i - 1]) && <p className="sm-list-sep">Completed</p>
  const whereIs = (key: string): (() => void) | null => {
    const k = key.replace(/^i3:/, '')
    const f = fams.get(k)
    if (f) return () => { setView('review'); setQ(''); setShow('all'); setSection(f.state === 'lnv_only' ? 'lnv' : 'songs'); setSelectedId(f.key); setMore(false) }
    const w = k.startsWith('w:') ? d.works[k.slice(2)] : null
    if (w) return () => { setView('review'); setQ(''); setShow('all'); const h = w.home && fams.get(w.home); setSection(h ? (h.state === 'lnv_only' ? 'lnv' : 'songs') : 'new'); setSelectedId(h ? h.key : songOfWork(w)); setMore(false) }
    return null
  }
  const takeSure = () => {
    const todo = sure.filter((w) => !(w.home && others.has(`i3:${w.home}`)))
    void save(todo.map((w) => ({ key: `w:${w.no}`, data: { to: w.suggest.to, family: w.suggest.family, row: w.suggest.row, kind: w.suggest.kind },
      song: w.suggest.family ?? songOfWork(w), title: w.suggest.family ? fams.get(w.suggest.family)?.title ?? w.title : w.title,
      log: { group: 'confirm-all', text: `The app’s answer taken on ${n(todo.length)} IPRS works` } })), `${n(todo.length)} app answer${todo.length === 1 ? '' : 's'} taken`)
  }
  const completeAll = () => void save(checked.map((f) => ({ key: `done:${f.key}`, data: {}, song: f.key, title: f.title,
    log: { group: 'complete-all', text: `${n(checked.length)} checked songs saved to the LNV – completed` } })), `${n(checked.length)} songs completed`)
  const ctx: Ctx = { d, busy, save, clientId }

  return (
    <IrContext.Provider value={ctx}>
    <section className="cs-body rv ir">
      <div className="rv-top">
        <div className="rv-views">
          <button type="button" className={view === 'review' ? 'on' : ''} onClick={() => setView('review')}>Review songs<span>{n(open.length + typedLeft)} open</span></button>
          <button type="button" className={`rv-view-saved ${view === 'saved' ? 'on' : ''}`} onClick={() => setView('saved')} title="Every saved answer and what it puts into the LNV">
            <Check size={14} />Saved to the LNV<span key={works.length - open.length} className="rv-bump">{n(works.length - open.length)}</span></button>
          <button type="button" className={`rv-view-notours ${view === 'notours' ? 'on' : ''}`} onClick={() => setView('notours')}
            title="Every IPRS work marked Not our client – left out of the LNV, a row each on the stage 2 LNV’s “Not our client IPRS” sheet"><Ban size={14} />Not our client<span>{n(works.filter((w) => w.place?.to === 'not_ours').length + d.families.reduce((t, f) => t + typedIn(f.typed ?? [], 'not_ours').length, 0))}</span></button>
          <button type="button" className={`rv-view-undo ${view === 'undo' ? 'on' : ''}`} onClick={() => showUndo(null)} title="Every change, song by song – undo any of them"><Undo2 size={14} />Undo</button>
          <SaveBar count={0} busy={busy} flush={() => undefined} />
          {(() => {
            const steps = <Steps steps={[
              { label: needs ? `Answer ${n(needs)} ${typedLeft ? 'version' : 'work'}${needs > 1 ? 's' : ''}` : 'Every doubt answered', left: needs,
                title: 'IPRS works the app could not place for sure: compare and pick where each goes', go: () => { pickSection('songs'); setShow('todo') } },
              { label: sure.length ? `Confirm ${n(sure.length)} app answer${sure.length > 1 ? 's' : ''}` : 'App’s answers confirmed', left: sure.length,
                title: 'The app has an answer: check it and take it – or take them all from the ⋯ menu', go: () => { pickSection('songs'); setShow('todo') } },
              { label: checked.length ? `Mark ${n(checked.length)} as completed` : 'Mark as completed', left: checked.length, title: 'Songs with every work answered: see them in the LNV and save them – or download the stage 2 LNV', go: () => { setMore(true) } },
            ]} />
            return topSlot ? createPortal(steps, topSlot) : steps
          })()}
          <button ref={moreBtn} type="button" className={`rv-more-btn ${more ? 'on' : ''}`} onClick={() => setMore(!more)} aria-expanded={more} aria-haspopup="dialog"
            aria-label="Stage 2 LNV, summary and layout" title="Complete the checked songs, take the app’s answers, download stage 2 LNV, which list, progress, the last updated song – and the layout (H)"><Ellipsis size={18} /></button>
        </div>
        <WorkingNow others={others} open={whereIs} />

        {more && <div ref={morePop} className="rv-pop" role="dialog" aria-label="Stage 2 LNV and summary">
          <div className="ir-final">
            <div className="ir-final-text"><b>LNV vs IPRS</b>
              <small className="muted">{n(d.counts.on_rows)} works on their LNV rows · {n(d.counts.new_rows)} new rows · {n(d.counts.need_reg)} LNV rows to register · {n(d.counts.client_less)} with the client’s share less</small></div>
            {sure.length > 0 && <button type="button" className="btn sm" disabled={busy} onClick={() => setAsking('confirm')}><CheckCheck size={14} />Take the app’s answers ({n(sure.length)})</button>}
            {checked.length > 0 && <button type="button" className="btn sm" disabled={busy} onClick={() => setAsking('complete')}><CircleCheck size={14} />Complete {n(checked.length)} checked song{checked.length === 1 ? '' : 's'}</button>}
            <FileButton className="primary" url={api.stage2LnvUrl(clientId)} title="The stage 2 LNV with step 3's answers written in – IPRS tunecodes, ISRCs, statuses, the values typed">Download stage 2 LNV</FileButton>
          </div>
          {view === 'review' && (
            <div className="rv-lists">
              <Dropdown className="rv-list-dd" label="Which list" value={section} onChange={(v) => { pickSection(v); setMore(false) }} menuWidth={420}
                shown={<span className="ls-shown"><b>{SECTION[section]}</b><span className="ls-n">{n(sizeOf[section])}</span>{section === 'songs' && matchCounts}</span>}
                options={[
                  { value: 'songs', label: <ListOpt name="Songs" count={sizeOf.songs} />, hint: matchCounts },
                  { value: 'new', label: <ListOpt name="Not in the LNV" count={sizeOf.new} />, hint: d.counts.new_open ? `${n(d.counts.new_open)} need an answer – a new row, mapped to a song, or not our client` : 'All answered' },
                  { value: 'lnv', label: <ListOpt name="Only in the LNV" count={sizeOf.lnv} />, hint: 'LNV songs IPRS has no work for – to register', sep: true },
                ]} />
              <span className="rv-total-note muted"><InfoTip label="How the songs are counted">A song is an LNV Original row with its other versions; each IPRS work is counted once.</InfoTip></span>
            </div>
          )}
          <div className="rv-strip">
            {view === 'review' && section === 'songs' && families.length > 0 && (
              <div className="pg" role="group" aria-label={byAlbum ? 'Progress of the albums' : 'Progress of the songs'}>
                {(['todo', 'part', 'done', 'complete'] as const).map((k) => {
                  const Icon = k === 'done' || k === 'complete' ? CircleCheck : k === 'part' ? CircleDot : Circle
                  const id: Show = k === 'todo' ? 'new' : k
                  return (
                    <button key={k} type="button" className={`pg-item ${k} ${show === id ? 'on' : ''}`} aria-pressed={show === id} onClick={() => { setMore(false); setShow(show === id ? 'all' : id); leave(() => setSelectedId(null)) }}>
                      <Icon size={15} /><span>{STATUS[k]}</span><b>{n((byAlbum ? aStates : states)[k])}{byAlbum ? ` album${aStates[k] === 1 ? '' : 's'}` : ''}</b><small>{k === 'todo' ? 'not started' : k === 'part' ? 'in progress' : k === 'done' ? 'to save to the LNV'
                        : `${n(states.completeV)} work${states.completeV === 1 ? '' : 's'} · saved to the LNV`}</small>
                    </button>
                  )
                })}
                <span className="pg-bar" role="img" aria-label={`${n(states.answered)} of ${n(states.works)} works answered`}>
                  <i className="done" style={{ width: `${(100 * (states.done + states.complete)) / families.length}%` }} /><i className="part" style={{ width: `${(100 * states.part) / families.length}%` }} /></span>
                <span className="muted pg-note">{n(states.answered)} of {n(states.works)} IPRS works answered</span>
                <button type="button" className={`pg-today ${show === 'today' ? 'on' : ''}`} aria-pressed={show === 'today'} onClick={() => { setMore(false); setShow(show === 'today' ? 'all' : 'today'); leave(() => setSelectedId(null)) }}
                  title="Today (this computer’s date): songs saved to the LNV, the IPRS works in them, and songs added with Add a song – click to list the songs completed today">
                  <b>Today</b><span>{n(states.today)} song{states.today === 1 ? '' : 's'} · {n(states.todayV)} work{states.todayV === 1 ? '' : 's'} completed</span><span>{n(addedToday)} song{addedToday === 1 ? '' : 's'} added</span></button>
              </div>
            )}
            <LastUpdated last={d.updates.last} has={(k) => !!whereIs(k)} open={(k) => whereIs(k)?.()} nameOf={(k) => fams.get(k)?.title ?? (k.startsWith('w:') ? d.works[k.slice(2)]?.title : undefined)} />
          </div>
          <div className="lay" role="group" aria-label="Layout">
            <b className="lay-title">Layout</b>
            <LayoutRow name="Song list" keyName="W" locked={listLock} lock={lockList} width={listW} own={() => dockRef.current?.offsetWidth} min={LIST_W.min} max={LIST_W.max} set={setListW} />
            <LayoutRow name="Sidebar" locked={sideLock} lock={() => setSideLock(!sideLock)} width={sideW} own={() => document.querySelector<HTMLElement>('.shell2 .side')?.offsetWidth} min={SIDE_W.min} max={SIDE_W.max} set={setSideW} />
          </div>
          {extra}
        </div>}
      </div>

      {view === 'undo' ? <UndoView key={undoSong ?? ''} song={undoSong} flush={async () => true} version={d.rev}
        act={async (work) => { try { await work(); await load(); onChange?.(); return true } catch (e) { toast((e as Error).message, 'bad'); return false } }}
        source={{ load: () => api.iprsChanges(clientId), undo: (ids) => api.iprsUndo(clientId, ids), redo: (id) => api.iprsRedo(clientId, id) }} />
        : view === 'saved' ? <SavedView open={(k) => whereIs(k)?.()} />
        : view === 'notours' ? <NotOursIprs open={(k) => whereIs(k)?.()} />
        : <div className={`sm-review ${listLock ? 'locked' : 'auto'} ${!listLock && listPeek.open ? 'peek' : ''} ${listLock && listW ? 'sized' : ''}`}
          style={listLock && listW ? { '--list-w': `${listW}px` } as CSSProperties : undefined}>
          <div className="sm-dock" ref={dockRef} {...(listLock ? {} : listPeek.handlers)}>
            {listLock && <ResizeHandle className="list-resize" what="song list" min={LIST_W.min} max={LIST_W.max} set={setListW} width={() => dockRef.current?.getBoundingClientRect().width ?? 390} />}
            {!listLock && (
              <button type="button" className="sm-rail" onClick={listPeek.toggle} aria-expanded={listPeek.open} title="The song list – point at it to open it; lock it to keep it open (W)">
                <ListMusic size={17} /><span className="sm-rail-text">{SECTION[section]}</span><b>{n(shown.length)}</b>
              </button>
            )}
            <div className="sm-list">
              <div className="sm-list-head">
                <div className="sm-list-top">
                  <label className="cs-search sm-search"><Search size={15} /><input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)}
                    placeholder={byAlbum ? 'Search: album, song, ISRC, tunecode…' : `Search in ${SECTION[section]}: song, ISRC, tunecode…`} /></label>
                  <LockToggle className="icon-btn" locked={listLock} what="song list" toggle={lockList} />
                </div>
                {help && <div className="rv-keys"><span><Kbd>↑</Kbd><Kbd>↓</Kbd> move</span><span><Kbd>←</Kbd><Kbd>→</Kbd> scroll a table</span><span><Kbd>/</Kbd> search</span><span><Kbd>W</Kbd> lock the list</span><span><Kbd>H</Kbd> the ⋯ menu</span></div>}
                <div className="rv-list-tools">
                  <Dropdown<Section> className="rv-dd" label="Which list" value={section} onChange={(v) => pickSection(v)}
                    options={(['songs', 'new', 'lnv'] as Section[]).map((l) => ({ value: l, label: <ListOpt name={SECTION[l]} count={sizeOf[l]} />,
                      hint: l === 'songs' ? 'LNV songs with IPRS works beside them' : l === 'new' ? 'IPRS works the LNV does not have' : 'LNV songs IPRS has no work for – to register' }))} />
                  {section === 'songs' && <Dropdown<'song' | 'album'> className="rv-dd" label="List by" value={listBy} onChange={setListBy} menuWidth={250} title="Song wise or album wise – remembered for this client"
                    options={[{ value: 'song', label: 'Song wise', hint: 'One song at a time' }, { value: 'album', label: 'Album wise', hint: 'All songs of a film / album on one page' }]} />}
                  {section !== 'lnv' && <Dropdown<Show> className="rv-dd" label="Which songs" value={show} onChange={(v) => { setShow(v); leave(() => setSelectedId(null)) }} options={section === 'new' ? [
                    { value: 'all', label: <ListOpt name="Show all" count={showCount('all')} /> },
                    { value: 'todo', label: <ListOpt name="Needs an answer" count={showCount('todo')} /> },
                    { value: 'done', label: <ListOpt name="Done" count={showCount('done')} /> }] : [
                    { value: 'all', label: <ListOpt name="Show all" count={showCount('all')} />, hint: byAlbum ? 'Every album with an IPRS work' : 'Every song with an IPRS work' },
                    { value: 'todo', label: <ListOpt name="Left to check" count={showCount('todo')} />, hint: 'An IPRS work not answered yet' },
                    { value: 'new', label: <ListOpt name="Not started" count={showCount('new')} />, hint: 'No work of it is answered yet' },
                    { value: 'part', label: <ListOpt name="Partly checked" count={showCount('part')} />, hint: 'Some works answered, others still to check' },
                    { value: 'done', label: <ListOpt name="All checked" count={showCount('done')} />, hint: 'Every work answered – not saved to the LNV yet' },
                    { value: 'complete', label: byAlbum ? <ListOpt name="Completed" count={aStates.complete} /> : <DoneOpt name="Completed" songs={states.complete} versions={states.completeV} />, hint: byAlbum ? 'Every song of the album saved to the LNV' : 'Saved to the LNV after the preview' },
                    { value: 'today', label: byAlbum ? <ListOpt name="Songs completed today" count={aStates.today} /> : <DoneOpt name="Completed today" songs={states.today} versions={states.todayV} />, hint: `Saved to the LNV today (this computer’s date) · ${n(addedToday)} song${addedToday === 1 ? '' : 's'} added today` }]} />}
                  <Dropdown className="rv-dd" label="Order" value={sortShown} onChange={(v) => { setSort(v); if (onlyLeft(v)) leave(() => setSelectedId(null)) }}
                    options={sorts.map(([id, label]) => ({ value: id, label: onlyLeft(id) ? <ListOpt name={label} count={leftCount(onlyLeft(id))} /> : label,
                      ...(SORT_HINT[id] ? { hint: byAlbum ? SORT_HINT[id]!.replace(/songs/g, 'albums') : SORT_HINT[id] } : {}), ...(id === 'left1' ? { sep: true } : {}) }))} />
                </div>
                {section === 'songs' && <ListTotals t={totals} what="IPRS works" />}
              </div>
              <div className="sm-list-items">
                {!shown.length ? <p className="sm-list-none">{q ? `Nothing matches in ${SECTION[section]}.` : show === 'todo' ? 'Nothing left to check here.' : 'Nothing here.'}</p> : shown.map((x, i) => {
                  const on = sel?.id === x.id, who = takenBy(x)
                  if (x.w) return (
                    <button key={x.id} type="button" ref={(el) => { refs.current[x.id] = el }} className={`sm-item s-${x.w.answer ? 'done' : 'todo'} ${on ? 'on' : ''}`} onClick={() => pick(x.id)}>
                      <span className="sm-item-text"><b>{x.w.title}</b><small>IPRS {x.w.no}{x.w.production ? ` · ${x.w.production}` : ''}{x.w.answer && x.w.place ? <> · <span className="rv-verdict">{TO_NAME[x.w.place.to]}</span></> : ''}</small>{who && <Busy who={who} />}</span>
                      {x.w.answer && <Check size={15} strokeWidth={2.5} className="rv-done" />}
                    </button>)
                  if (x.a) {
                    const t = albumNow(x.a), at2 = x.a.songs.reduce((m, f) => updated(f.key) > m ? updated(f.key) : m, ''), busyBy = x.a.songs.map((f) => heldBy(`i3:${f.key}`)).find(Boolean)
                    return (<Fragment key={x.id}>
                      {sep(x, i)}
                      <button key={x.id} type="button" ref={(el) => { refs.current[x.id] = el }} className={`sm-item s-${t.status} ${on ? 'on' : ''}`} onClick={() => pick(x.id)}>
                        <span className="sm-item-text"><b>{x.a.name}</b>
                          <small className="al-cnt"><span className="li-n">{n(t.checked)} of {n(t.songs)} song{t.songs === 1 ? '' : 's'} checked</span><span className="li-n">{n(t.done)} of {n(t.total)} IPRS work{t.total === 1 ? '' : 's'} checked</span><span className="li-n">{n(t.rows)} LNV row{t.rows === 1 ? '' : 's'}</span>
                            {t.added > 0 && <span className="li-n exact" title="Songs added with Add a song or Create new metadata">{n(t.added)} added</span>}
                            {t.notOurs > 0 && <span className="li-n deleted" title="Not our client – out of the LNV">{n(t.notOurs)} not our client</span>}
                            {t.left > 0 && <span className="rv-verdict">{n(t.left)} to check</span>}</small>
                          <span className="li-st"><StatusChip small status={t.status} done={t.done} total={t.total} />
                            {at2 && <span className="li-upd" title={`Last updated ${whenText(at2, true)}`}><Clock size={11} />{whenText(at2)}</span>}</span>
                          {t.completed > 0 && t.status !== 'complete' && <small>{n(t.completed)} of {n(t.songs)} songs completed</small>}
                          {busyBy && <Busy who={busyBy} />}</span>
                      </button></Fragment>)
                  }
                  const f = x.f!, upd = d.updates.songs[f.key]
                  const o = f.works.reduce((t, no) => { const p = d.works[no].answer ? d.works[no].place : null; if (p?.to === 'original') t.exact += 1; else if (p?.to === 'version') t.version += 1; else if (p && p.to !== 'not_ours') t.out += 1; return t }, { exact: 0, version: 0, out: 0 }), away = iprsNotOurs(f, d.works)
                  return (<Fragment key={x.id}>
                    {sep(x, i)}
                    <button key={x.id} type="button" ref={(el) => { refs.current[x.id] = el }} className={`sm-item s-${statusOf(f)} ${on ? 'on' : ''}`} onClick={() => pick(x.id)}>
                      <span className="sm-item-text"><b>{f.title}</b>
                        <small>{f.rows.length} LNV row{f.rows.length === 1 ? '' : 's'}{f.total > 0 ? <> · <span className="li-n exact">Original {n(o.exact)}</span>{o.version > 0 && <span className="li-n version">Other {n(o.version)}</span>}
                          {o.out > 0 && <span className="li-n version">New row {n(o.out)}</span>}
                          {(f.typed ?? []).length > 0 && <span className="li-n exact" title="Songs added with Add a song or Create new metadata">Added {n(f.typed!.length)}</span>}
                          {away > 0 && <span className="li-n deleted" title="Not our client – out of the LNV">Not our client {n(away)}</span>}{leftOf(f) > 0 && <span className="rv-verdict">{n(leftOf(f))} to check</span>}</> : ' · no IPRS work – to register'}</small>
                        {f.total > 0 && <span className="li-st"><StatusChip small status={statusOf(f)} done={f.answered} total={f.total} />
                          {upd && <span className={`li-upd ${d.updates.last[0]?.key === f.key ? 'last' : ''}`} title={`Last updated ${whenText(upd, true)}`}><Clock size={11} />{d.updates.last[0]?.key === f.key ? 'Last updated · ' : ''}{whenText(upd)}</span>}</span>}
                        {who && <Busy who={who} />}</span>
                    </button></Fragment>)
                })}
              </div>
            </div>
          </div>
          {!sel ? <div className="sm-detail sm-detail-none muted">Nothing to show.</div>
            : takenBy(sel) ? <div className="sm-detail rv-case"><SongTaken who={takenBy(sel)!} title={titleOf(sel)} next={() => go(1)} /></div>
            : stale && !sel.a && !popupsOpen() ? <div className="sm-detail sm-detail-none muted" role="status"><span><span className="spinner small-dark" /> {stale.by || 'Somebody'} changed this song – their answers are loading…</span></div>
            : sel.a ? <IprsAlbumView key={sel.a.id} album={sel.a} albums={albums} fams={fams} lnvOnly={lnvOnly} takenBy={(f) => heldBy(`i3:${f.key}`)} focus={selectedId && fams.has(selectedId) ? selectedId : null}
              seen={(k) => { lastSong.current = k }} pos={at + 1} total={walk.length} go={go} showUndo={showUndo} leaveGuard={leaveGuard} skipped={skipped.current} />
            : sel.f ? <WebSearch key={`web-${sel.f.key}`} stage={2} client={clientId} song={sel.f.key}><SongPanel key={sel.f.key} f={sel.f} fams={fams} pos={at + 1} total={walk.length} go={go} showUndo={showUndo} leaveGuard={leaveGuard} skipped={skipped.current} /></WebSearch>
            : <WebSearch key={`web-w:${sel.w!.no}`} stage={2} client={clientId} song={songOfWork(sel.w!)}><NewWork key={sel.w!.no} w={sel.w!} fams={fams} pos={at + 1} total={walk.length} go={go} showUndo={showUndo} /></WebSearch>}
        </div>}
      <ConfirmDialog open={asking === 'confirm'} tone="primary" title={`Take the app’s answer on ${n(sure.length)} IPRS works?`} confirmLabel="Take them all"
        onCancel={() => setAsking(null)} onConfirm={() => { setAsking(null); takeSure() }}>
        <p>Each goes where the app is sure of it (its tunecode, ISWC or ISRC on the LNV row). Works found by their title only stay to check. Any one can be changed again – or undone.</p>
      </ConfirmDialog>
      <ConfirmDialog open={asking === 'complete'} tone="primary" title={`Complete ${n(checked.length)} checked songs?`} confirmLabel="Complete them"
        onCancel={() => setAsking(null)} onConfirm={() => { setAsking(null); completeAll() }}>
        <p>Every IPRS work of these songs is answered. They are saved to the LNV as they are – Preview in LNV shows each one, and it can be opened again.</p>
      </ConfirmDialog>
    </section>
    </IrContext.Provider>
  )
}

/* ---------- one LNV song ---------- */

type Col = { kind: 'lnv'; r: IprsLnvRow } | { kind: 'work'; w: IprsWork; target: IprsLnvRow | null }
type Kind = 'todo' | 'exact' | 'version' | 'out'
const songItem = (f: IprsFamily | null, w: IprsWork | null, key: string, data: Record<string, unknown> | null, text: string, group?: string): IprsItem =>
  ({ key, data, song: f?.key ?? (w ? songOfWork(w) : key), title: f?.title ?? w?.title ?? '', log: { text, ...(group ? { group } : {}) } })

export function SongPanel({ f, fams, pos, total, go, showUndo, leaveGuard, skipped, embed }: {
  f: IprsFamily; fams: Map<string, IprsFamily>; pos: number; total: number; go: (d: number) => void; showUndo: (song: string | null) => void
  leaveGuard: { current: ((go: () => void) => boolean) | null }; skipped: Set<string>
  /** v3.11.0: inside its album (IprsAlbumView): its number, and Copy details into the album's other songs */
  embed?: { no: ReactNode; copy?: () => void }
}) {
  const { d, busy, save, clientId } = useIr()
  const root = useRef<HTMLDivElement>(null)
  /** A count pressed: its section of this song (an album has several of each). */
  const jump = (e: { preventDefault: () => void }, id: string) => { e.preventDefault(); root.current?.querySelector(`#${id}`)?.scrollIntoView({ block: 'start' }) }
  // v3.1.0: Add a song (typed) and Copy details
  const [adding, setAdding] = useState<{ edit?: IprsTyped } | null>(null)
  // v3.1.1: opened from To check – the Original to copy from, the other rows ticked to paste into
  const [copying, setCopying] = useState<null | 'all' | 'todo'>(null)
  const typed = f.typed ?? []
  // v3.6.0: "Create new metadata" – the ISRC picked, or one made before opened again; the ones left to check
  const [splitting, setSplitting] = useState<{ src: SplitSrc; isrc: string; edit?: IprsTyped } | null>(null)
  const checks = typedIn(typed, 'check')
  const editTyped = (t: IprsTyped) => t.data.split ? setSplitting({ src: t.data.split, isrc: t.data.split.isrc, edit: t }) : setAdding({ edit: t })
  const [previewing, setPreviewing] = useState(false)
  const [leaving, setLeaving] = useState<(() => void) | null>(null)
  const head = f.rows[0]
  const works = f.works.map((no) => d.works[no])
  const rowOf = (r: number | null | undefined) => f.rows.find((x) => x.row === r) ?? null
  // v3.3.0: "Match on" moved here from the song list (as in Muso vs LNV): it orders the IPRS works of each table – the
  // ones found by that (tunecode, ISWC, ISRC, title) first, each part in its own order; Copy details follows it
  const [orderOn, setOrderOnState] = useState<Fact>(() => { try { const x = localStorage.getItem('mrm-iprs-match-order') as Fact; return x === 'all' || (x && x in FACT) ? x : 'all' } catch { return 'all' } })
  const setOrderOn = (x: Fact) => { setOrderOnState(x); try { localStorage.setItem('mrm-iprs-match-order', x) } catch { /* private mode */ } }
  const ordered = (ws: IprsWork[]) => orderOn === 'all' ? ws : [...ws.filter((w) => factOf(w) === orderOn), ...ws.filter((w) => factOf(w) !== orderOn)]
  const cols: Record<Kind, Col[]> = {
    todo: ordered(works.filter((w) => !w.answer)).map((w) => ({ kind: 'work', w, target: rowOf(w.suggest.row) ?? head })),
    exact: ordered(works.filter((w) => w.answer && w.place?.to === 'original')).map((w) => ({ kind: 'work', w, target: head })),
    version: [
      ...f.rows.slice(1).flatMap((r): Col[] => [{ kind: 'lnv', r }, ...ordered(works.filter((w) => w.answer && w.place?.to === 'version' && w.place.row === r.row)).map((w): Col => ({ kind: 'work', w, target: r }))]),
      ...ordered(works.filter((w) => w.answer && w.place?.to === 'version' && !w.place.row)).map((w): Col => ({ kind: 'work', w, target: null })),
    ],
    out: ordered(works.filter((w) => w.answer && (w.place?.to === 'new' || w.place?.to === 'not_ours' || (w.place?.family && w.place.family !== f.key)))).map((w) => ({ kind: 'work', w, target: null })),
  }
  const orderPick = (kind: Kind) => {
    const ws = cols[kind].flatMap((c) => c.kind === 'work' ? [c.w] : [])
    if (!ws.length) return null
    const cnt = (k: Exclude<Fact, 'all'>) => ws.filter((w) => factOf(w) === k).length
    return <Dropdown<Fact> className="rv-dd rv-fact fam-order" label="Match on" value={orderOn} onChange={setOrderOn} menuWidth={260}
      title="The order of the IPRS works here: the ones found by this first"
      shown={<>{orderOn === 'all' ? 'Any match' : `${FACT[orderOn][0]} ${n(cnt(orderOn))}`}</>}
      options={[{ value: 'all', label: <ListOpt name="Any match" count={ws.length} />, hint: 'The song’s own order' },
        ...(Object.keys(FACT) as Exclude<Fact, 'all'>[]).map((k) => ({ value: k, label: <ListOpt name={FACT[k][0]} count={cnt(k)} />, hint: `${FACT[k][1]} – those first` }))]} />
  }
  const nWorks = (k: Kind) => cols[k].filter((c) => c.kind === 'work').length + (k === 'todo' ? checks.length : 0)
  const scT = useXScroll(`${f.key}:t`), scE = useXScroll(`${f.key}:e`), scV = useXScroll(`${f.key}:v`), scO = useXScroll(`${f.key}:o`)
  const open = works.filter((w) => !w.answer)
  const accept = open.filter((w) => w.suggest.to && w.suggest.sure)   // a title-only suggestion waits for the reviewer
  const complete = f.state === 'complete'
  const upd = d.updates.songs[f.key]
  const left = open.length + checks.length
  const ready = !left && f.total > 0 && !complete
  // the last work answered: the song as the LNV gets it opens by itself (v2.3.0's way)
  const before = useRef(left)
  useEffect(() => {
    if (before.current > 0 && left === 0 && f.total > 0 && !complete) setPreviewing(true)   // eslint-disable-line react-hooks/set-state-in-effect
    before.current = left
  }, [left])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    leaveGuard.current = (next) => {
      if (!ready || skipped.has(f.key)) return false
      setLeaving(() => next)
      setPreviewing(true)
      return true
    }
    return () => { leaveGuard.current = null }
  })
  const mark = async (on: boolean) => {
    const ok = await save([songItem(f, null, `done:${f.key}`, on ? {} : null, on ? `“${f.title}” saved to the LNV – completed` : `“${f.title}”: completed taken back`)],
      on ? `“${f.title}” is saved to the LNV – completed. Preview in LNV shows it again any time` : `“${f.title}” is not completed any more`)
    if (ok && on) { setPreviewing(false); const next = leaving; setLeaving(null); next?.() }
  }
  const closePreview = () => { setPreviewing(false); setLeaving(null) }
  const goOn = () => { const next = leaving; skipped.add(f.key); setPreviewing(false); setLeaving(null); next?.() }
  useKeys(embed ? {} : { arrowdown: () => go(1), j: () => go(1), arrowup: () => go(-1), k: () => go(-1) })
  const copyBtn = (from: 'all' | 'todo') => f.rows.length + typed.length < 2 ? null : (
    <button type="button" className="btn sm fam-copy-btn" disabled={busy} onClick={() => setCopying(from)}
      title={from === 'todo' ? 'Copy fields from the Original row onto the other LNV rows of this song – many fields, many rows at once, with a preview first' : 'Copy fields from the Original or a version onto other versions of this song – with a preview first'}>
      <Copy size={14} />Copy details{from === 'todo' ? ' from the Original' : ''}</button>)
  const sec = (kind: Kind, id: string, title: string, text: ReactNode, sc: XScrollT, none: ReactNode, tools?: ReactNode) => (
    <section className={`fam-sec ${kind === 'out' ? 'gone' : kind}`} id={id}>
      <header className="fam-sec-head">
        <div className="grow"><h4>{title} : {n(nWorks(kind))}<InfoTip wide label={`What “${title}” means`}>{text}</InfoTip></h4></div>
        {cols[kind].length > 0 && <XNav sc={sc} what={title} />}{tools}
      </header>
      {!cols[kind].length ? !(kind === 'todo' && checks.length) && <p className="cv-none">{none}</p> : <Table head={head} cols={cols[kind]} f={f} fams={fams} sc={sc} label={title} />}
      {kind === 'todo' && checks.length > 0 && <div className="ir-typed-list">{checks.map((t) => <TypedCard key={t.key} t={t} f={f} edit={editTyped} />)}</div>}
    </section>
  )

  return (
    <SplitContext.Provider value={{ open: (src, isrc) => setSplitting({ src, isrc }), busy }}>
    <div ref={root} className={`sm-detail rv-case fam ir-song terse ${embed ? 'embed' : ''}`}>
      <div className="sm-detail-top fam-top">
        <div className="sm-detail-nav">
          {embed?.no}
          <h3 title={f.title}>{f.title}</h3>
          {f.total > 0 ? <StatusChip status={statusOf(f)} done={f.answered} total={f.total} /> : <span className="st out">No IPRS work – to register</span>}
          {upd && <span className="muted fam-upd" title={`Last updated ${whenText(upd, true)}`}><Clock size={13} />{whenText(upd)}</span>}
          <span className="grow" />
          {!embed && <><span className="muted rv-pos">{n(pos)} of {n(total)}</span>
            <button type="button" className="sm-nav" disabled={total < 2} onClick={() => go(-1)} title="Previous song (↑)"><ArrowLeft size={15} /></button>
            <button type="button" className="sm-nav" disabled={total < 2} onClick={() => go(1)} title="Next song (↓)"><ArrowRight size={15} /></button></>}
          <button type="button" className={`btn sm ${ready ? 'primary' : ''}`} onClick={() => setPreviewing(true)} title="How this song looks in the final LNV – change a value there, then save it to the LNV"><Eye size={14} />Preview in LNV</button>
          {accept.length > 0 && <button type="button" className="btn sm" disabled={busy} title="Each work where the app is sure of it (its tunecode, ISWC or ISRC on the LNV row)"
            onClick={() => void save(accept.map((w) => songItem(f, w, `w:${w.no}`, { to: w.suggest.to, family: w.suggest.family, row: w.suggest.row, kind: w.suggest.kind },
              `“${w.title}” (IPRS ${w.no}) → ${TO_NAME[w.suggest.to!]}`, `take:${f.key}`)), `${accept.length} app answer${accept.length === 1 ? '' : 's'} taken`)}>
            <CheckCheck size={14} /><span className="lbl">Take the app’s answer{accept.length === 1 ? '' : 's'} ({accept.length})</span></button>}
          <button type="button" className="btn sm fam-add" disabled={busy} onClick={() => setAdding({})} title="Add a song to this one – type all its details"><Plus size={14} /><span className="lbl">Add a song</span></button>
          <SongMenu items={[
            ...(embed?.copy ? [{ icon: <Copy size={15} />, label: 'Copy details to other songs', note: 'From this song into the other songs of the album – with a preview first', onClick: embed.copy }] : []),
            { icon: <Undo2 size={15} />, label: 'Undo a change', note: 'The changes made to this song – undo any of them', onClick: () => showUndo(f.key) },
            ...(complete ? [{ icon: <Undo2 size={15} />, label: 'Open the song again', note: 'Not completed any more – its answers stay', disabled: busy, onClick: () => void mark(false) }] : []),
          ]} />
        </div>
        <div className="fam-counts">
          <a href="#ir-todo" onClick={(e) => jump(e, 'ir-todo')} className={`fam-count ${nWorks('todo') ? 'todo' : 'checked'}`}>To check <b>{n(nWorks('todo'))}</b></a>
          <a href="#ir-exact" onClick={(e) => jump(e, 'ir-exact')} className="fam-count exact">Original <b>{n(nWorks('exact'))}</b></a>
          <a href="#ir-version" onClick={(e) => jump(e, 'ir-version')} className="fam-count version">Other version <b>{n(nWorks('version'))}</b></a>
          {nWorks('out') > 0 && <a href="#ir-out" onClick={(e) => jump(e, 'ir-out')} className="fam-count deleted">New row · not our client <b>{n(nWorks('out'))}</b></a>}
          <span className="fam-count checked">Checked <b>{n(f.answered)}</b></span>
          {typed.length > checks.length && <a href="#ir-typed" onClick={(e) => jump(e, 'ir-typed')} className="fam-count version" title="Songs typed with Add a song, or made from one ISRC">Added by you <b>{n(typed.length - checks.length)}</b></a>}
          <span className="muted fam-songs">{n(f.rows.length)} LNV row{f.rows.length === 1 ? '' : 's'}{f.album ? ` · ${f.album}` : ''}</span>
          <WebMark />
          <span className="grow" />
        </div>
      </div>
      <div className="rv-scroll">
        {sec('todo', 'ir-todo', 'To check', <>Every IPRS work of the song not answered yet, against the LNV’s <b>Original</b> row on the left – what differs is yellow. Under each: <b>Original</b> · <b>Other version</b> · <b>New row</b> · <b>Map to a song</b> · <b>Not our client</b>; the ringed one is the app’s answer. Every value has its pencil: the LNV row’s is typed into the LNV, the IPRS work’s is used for its checks and its new row.</>,
          scT, f.total ? <><CircleCheck size={15} /> Every IPRS work is answered{complete ? ' – the song is completed' : <> – <button type="button" className="rv-text-btn" onClick={() => setPreviewing(true)}>see it in the LNV and save it</button></>}.</> : 'IPRS has no work for this song – each LNV row is to register.', <>{orderPick('todo')}{copyBtn('todo')}</>)}
        {sec('exact', 'ir-exact', 'Original', <>The works that are the song itself: their tunecode goes on the Original row (its next empty IPRS block), their title – when it differs and you keep it – into its Alternate Work. The LNV’s own values are never written over.</>,
          scE, <>Nothing here yet – press <b>Original</b> under a work above.</>)}
        {sec('version', 'ir-version', 'Other version', <>The LNV’s other versions of the song, each with the IPRS works put on it in the next columns – and the works the LNV has no row for: a new row under the song.</>,
          scV, <>The LNV has no other version of this song, and no IPRS work is one.</>, cols.version.length > 0 ? <>{orderPick('version')}{copyBtn('all')}</> : null)}
        {sec('out', 'ir-out', 'New row · not our client', <>Works of this song put on a new row of their own, mapped to another song, or not our client.</>, scO, <>None.</>)}
        {typed.length > checks.length && <TypedSection f={f} edit={editTyped} />}
      </div>
      {adding && <IprsAddSong f={f} clientId={clientId} edit={adding.edit} save={save} close={() => setAdding(null)} />}
      {copying && <IprsCopy f={f} todo={copying === 'todo'} close={() => setCopying(null)} />}
      {previewing && <PreviewModal key={`${f.key}-${d.rev}`} f={f} close={closePreview} mark={(on) => void mark(on)} todo={left} leaving={!!leaving} goOn={goOn} />}
      {splitting && (() => {
        const { src, isrc, edit } = splitting
        const r = (src.kind === 'lnv' && rowOf(src.rows[0])) || head
        // (the ISWC comes with the row's other columns)
        const shown = Object.fromEntries(FIELDS.filter((fl) => fl.lnv && fl.label !== 'ISWC').map((fl) => [TYPED_FL[fl.label] ?? fl.label, fl.lnv!.now(r)]))
        return <NewMetadata stage={2} clientId={clientId} src={src} isrc={isrc} base={r.row} shown={shown} edit={edit?.data} to={f.key} toTitle={f.title} close={() => setSplitting(null)}
          songs={[...fams.values()].filter((x) => x.key !== f.key).map((x) => ({ key: x.key, title: x.title, note: [x.album, `LNV row ${x.head}`].filter(Boolean).join(' · ') }))}
          save={(data, also) => save([songItem(f, null, edit?.key ?? newTypedKey(), { ...data, also: also.length ? also.map((x) => ({ key: x.key, title: x.title })) : data.place === 'version' ? data.also : undefined, to: f.key, to_title: f.title } as unknown as Record<string, unknown>,
            edit ? `“${data.title}” (from ISRC ${isrc}) corrected – ${placeName({ data })}` : `New metadata from ISRC ${isrc}: “${data.title}” – ${placeName({ data })}`)],
          `“${data.title}” (${isrc}): ${placeName({ data })}${edit ? '' : ` – the ISRC left LNV row ${r.row}`}`)} />
      })()}
    </div>
    </SplitContext.Provider>
  )
}

/* ---------- v3.1.0: songs typed with Add a song, and Copy details ---------- */

/** The songs typed into this song: what they are, where they go – Edit, Remove. */
function TypedSection({ f, edit }: { f: IprsFamily; edit: (t: IprsTyped) => void }) {
  const cards = f.typed!.filter((t) => t.data.place !== 'check')
  return (
    <section className="fam-sec typed" id="ir-typed">
      <header className="fam-sec-head"><div className="grow"><h4>Added by you : {n(cards.length)}<InfoTip wide label="What “Added by you” means"><>Songs typed with <b>Add a song</b> or made with <b>Create new metadata</b> – merged into the Original row, or a row of their own under the song. Preview in LNV shows them.</></InfoTip></h4></div></header>
      <div className="ir-typed-list">
        {cards.map((t) => <TypedCard key={t.key} t={t} f={f} edit={edit} />)}
      </div>
    </section>
  )
}
const placeText = (t: IprsTyped) => t.data.place === 'original' && !t.data.split ? 'Original · merged into its row' : placeName(t)
function TypedCard({ t, f, edit }: { t: IprsTyped; f: IprsFamily; edit: (t: IprsTyped) => void }) {
  const { busy, save } = useIr()
  const { split } = t.data
  const remove = () => void save([songItem(f, null, t.key, null, split ? `“${t.data.title}” removed – ISRC ${split.isrc} back where it was` : `Typed song “${t.data.title}” removed`)],
    split ? `“${t.data.title}” is removed – ${split.isrc} is back where it was` : `“${t.data.title}” is removed – Undo brings it back`)
  const move = (place: string) => void save([songItem(f, null, t.key, { ...t.data, place, kind: place === 'version' ? t.data.kind || versionKindOf([t.data.title]) : t.data.kind } as unknown as Record<string, unknown>, `“${t.data.title}” → ${PLACES.find((x) => x.id === place)!.label}`)],
    `“${t.data.title}”: ${PLACES.find((x) => x.id === place)!.label}`)
          const p = t.data.people, names = (g: keyof typeof p) => (p?.[g] ?? []).map((x) => x.name).filter(Boolean).join(', ')
          return (
            <article className="ir-typed-card">
              <header><b>{t.data.title}</b><span className={`cv-badge ${t.data.place === 'version' ? 'version' : t.data.place === 'original' ? 'keep' : 'typed'}`}>{placeText(t)}</span>{split && <small className="muted">from one ISRC</small>}
                <span className="grow" /><small className="muted">Added by {t.data.by || 'you'}{t.data.at ? ` · ${whenText(t.data.at)}` : ''}</small></header>
              <dl>
                <div><dt>Album</dt><dd>{t.data.album || '—'}</dd></div>
                <div><dt>ISRC</dt><dd className="mono">{t.data.isrc || '—'}</dd></div>
                {(['composers', 'authors', 'publishers', 'singers'] as const).map((g) => names(g) && <div key={g}><dt>{g === 'authors' ? 'Authors' : g[0].toUpperCase() + g.slice(1)}</dt><dd>{names(g)}</dd></div>)}
                {t.data.also?.length ? <div><dt>Also a version of</dt><dd>{t.data.also.map((x) => x.title).join(' | ')}</dd></div> : null}
                {['LANGUAGE', 'TYPEOFWORK', 'WORKTYPE'].map((k) => t.data.more?.[k] && <div key={k}><dt>{k === 'LANGUAGE' ? 'Language' : k === 'TYPEOFWORK' ? 'Type of Work' : 'Work type'}</dt><dd>{t.data.more[k]}</dd></div>)}
              </dl>
              {split && <div className="cls-btns" role="group" aria-label={`Where “${t.data.title}” goes`}>{PLACES.map((x) => (
                <button key={x.id} type="button" className={`cls-btn ${x.id === 'original' ? 'exact' : x.id === 'version' ? 'version' : x.id === 'check' ? '' : 'deleted'} ${t.data.place === x.id ? 'on' : ''}`} aria-pressed={t.data.place === x.id}
                  disabled={busy || t.data.place === x.id} title={x.hint} onClick={() => move(x.id)}>{x.label}</button>))}</div>}
              <div className="fx-acts ty-acts">
                <button type="button" className="btn sm" disabled={busy} onClick={() => edit(t)}><Pencil size={13} />Edit</button>
                <button type="button" className="btn sm danger" disabled={busy} onClick={remove}><Trash2 size={13} />Remove</button>
              </div>
            </article>)
}

/** The fields Copy details offers here – an LNV row's (typed as e:r<row>:<field>), and a typed song's (its form). */
const TYPED_FL: Record<string, string> = { 'Alternate album': ALT_FILM }
const PEOPLE_KEYS = ['composers', 'authors', 'publishers', 'singers']
/** The fields that can be copied, and a song's rows as Copy details shows them (v3.11.0: the album's too). */
export const copyFields = () => FIELDS.filter((fl) => fl.lnv)
export function copyColsOf(f: IprsFamily): CopyCol[] {
  const fields = copyFields()
  return [
    ...f.rows.map((r, i): CopyCol => ({ key: `r${r.row}`, label: `LNV row ${r.row}`, note: i === 0 ? 'the Original' : `${r.track || 'Other version'} – “${r.title}”`, tone: i === 0 ? 'keep' : 'version',
      values: Object.fromEntries(fields.map((fl) => [fl.label, fl.lnv!.now(r)])), can: () => true, kind: i === 0 ? 'Original' : r.track || 'Other version', orig: i === 0 })),
    ...(f.typed ?? []).map((t): CopyCol => ({ key: t.key, label: `Added by ${t.data.by || 'you'}`, note: `${placeText(t)} – “${t.data.title}”`, tone: 'typed',
      values: Object.fromEntries(fields.map((fl) => [fl.label, typedField(t.data, TYPED_FL[fl.label] ?? fl.label)])), can: (fl) => fl !== 'ISWC', kind: t.data.place === 'version' ? t.data.kind || 'Other version' : placeText(t) })),
  ]
}
/** The CAE / IPI of each name of a row (an LNV row's slot, a typed song's person): they go along with the names. */
export function copyPeople(f: IprsFamily, col: string, label: string): { name: string; ipi: string }[] {
  const g = copyFields().find((x) => x.label === label)!.lnv!.key as 'composers'
  if (!PEOPLE_KEYS.includes(g)) return []
  const r = f.rows.find((x) => `r${x.row}` === col)
  return ((r ? r[g] : f.typed?.find((x) => x.key === col)?.data.people?.[g]) ?? []).filter((p) => p.name.trim()).map((p) => ({ name: p.name, ipi: p.ipi || '' }))
}
/** What pasting values into one row of a song saves – or why it cannot. ipiOf: the CAE / IPI a name brings. */
export function copyItems(f: IprsFamily, col: string, values: Record<string, string[]>, ipiOf: (label: string, name: string) => string, from: string, group: string): { items: IprsItem[]; wrong?: string } {
  const fields = copyFields(), todo = Object.keys(values), keyOf = (fl: string) => fields.find((x) => x.label === fl)!.lnv!.key
  const t = f.typed?.find((x) => x.key === col)
  if (t) {
    let next = todo.reduce((data, fl) => typedPatch(data, TYPED_FL[fl] ?? fl, values[fl]), t.data)
    // a name new to it takes the CAE / IPI it had where it was copied from
    for (const fl of todo) {
      const g = keyOf(fl) as 'composers'
      if (PEOPLE_KEYS.includes(g)) next = { ...next, people: { ...next.people, [g]: next.people[g].map((p) => p.ipi.trim() ? p : { ...p, ipi: ipiOf(fl, p.name) }) } }
    }
    const wrong = typedPatchProblem(next)
    return wrong ? { items: [], wrong: `“${t.data.title}”: ${wrong}` }
      : { items: [songItem(f, null, t.key, next as unknown as Record<string, unknown>, `“${t.data.title}” (added): ${todo.join(', ').toLowerCase()} ${from}`, group)] }
  }
  const row = Number(col.slice(1))
  return { items: todo.map((fl) => songItem(f, null, `e:r${row}:${keyOf(fl)}`, { v: values[fl], ...(PEOPLE_KEYS.includes(keyOf(fl)) ? { ipi: values[fl].map((x) => ipiOf(fl, x)) } : {}) },
    `“${f.title}”: ${fl} of LNV row ${row} ${from}`, group)) }
}

function IprsCopy({ f, todo: fromTodo = false, close }: { f: IprsFamily; todo?: boolean; close: () => void }) {
  const { save } = useIr()
  const toast = useToast()
  const cols = copyColsOf(f)
  const apply = async (from: CopyCol, to: CopyCol[], picked: string[], only: (col: string) => string[]) => {
    const items: IprsItem[] = []
    for (const c of to) {
      const todo = only(c.key)   // v3.1.2: without the cells unticked
      if (!todo.length) continue
      const got = copyItems(f, c.key, Object.fromEntries(todo.map((fl) => [fl, from.values[fl] ?? []])), (fl, name) => copyPeople(f, from.key, fl).find((p) => p.name === name)?.ipi ?? '', `copied from ${from.label}`, `copy:${from.key}`)
      if (got.wrong) { toast(got.wrong, 'bad'); return false }
      items.push(...got.items)
    }
    if (!items.length) return true
    return save(items, `${picked.join(', ')} copied from ${from.label} into ${to.length} version${to.length === 1 ? '' : 's'}`)
  }
  const orig = fromTodo ? cols.find((c) => c.tone === 'keep')?.key : undefined
  return <CopyDetails song={f.title} cols={cols} fields={copyFields().map((fl) => ({ id: fl.label, label: fl.label, mono: fl.mono }))} apply={apply} close={close}
    start={orig} startTo={orig ? cols.filter((c) => c.key !== orig).map((c) => c.key) : undefined} />
}

/* ---------- values: shown, and typed in place ---------- */

const people = (ps: IprsPerson[]) => ps.length ? ps.map((p, i) => <div key={i}>{p.name}{p.ipi && <small className="muted mono"> · {p.ipi.replace(/^0+/, '')}</small>}{p.perf != null && <small className="muted"> · {pct(p.perf)}</small>}</div>) : <span className="muted">—</span>
const contribs = (cs: IprsContributor[]) => cs.length ? cs.map((c, i) => <div key={i} className={c.society === 'NS' ? 'ir-ns' : ''}>{c.show}<small className="muted"> · {c.role}{c.ipi && <span className="mono"> · {c.ipi.replace(/^0+/, '')}</span>} · {c.society || '—'} · {pct(c.per)}</small></div>) : <span className="muted">—</span>
const isrcs = (v: string | string[]) => { const x = (Array.isArray(v) ? v : [v]).filter(Boolean); return x.length ? <Isrcs v={x} /> : plain(x) }
const plain = (v: string | string[]) => { const x = (Array.isArray(v) ? v : v ? [v] : []).filter(Boolean); return x.length ? x.join(' | ') : <span className="muted">—</span> }

/** How a value is typed: names (comma between – the IPI / CAE list suggests), names with | between (IPRS writes
 *  "SURNAME, NAME"), several values with | between, ISRCs, or one text. */
type Mode = 'names' | 'pipe-names' | 'pipe' | 'isrc' | 'text'
type Field = {
  label: string; mono?: boolean
  lnv?: { key: string; mode: Mode; now: (r: IprsLnvRow) => string[]; show: (r: IprsLnvRow) => ReactNode }
  work?: { key: string; mode: Mode; now: (w: IprsWork) => string[]; show: (w: IprsWork) => ReactNode }
  same?: (r: IprsLnvRow, w: IprsWork) => boolean
  /** shown only (the IPRS block) */
  lnvOnly?: (r: IprsLnvRow) => ReactNode; workOnly?: (w: IprsWork) => ReactNode
  /** v3.0.4: what the checks say under the IPRS value – only when there is something to do */
  workNote?: (w: IprsWork) => ReactNode
}
const one = (x: string) => x ? [x] : []
const FIELDS: Field[] = [
  { label: 'Title', lnv: { key: 'title', mode: 'text', now: (r) => one(r.title), show: (r) => <b>{r.title}</b> }, work: { key: 'title', mode: 'text', now: (w) => one(w.title), show: (w) => <b>{w.title}</b> },
    same: (r, w) => norm(r.title) === norm(w.title) },
  { label: 'Alternate title', lnv: { key: 'alt_title', mode: 'pipe', now: (r) => split(r.alt_title), show: (r) => plain(split(r.alt_title)) },
    work: { key: 'alt_title', mode: 'pipe', now: (w) => split(w.alt_title), show: (w) => plain(split(w.alt_title)) } },
  { label: 'Film / album', lnv: { key: 'movie', mode: 'text', now: (r) => one(r.movie), show: (r) => plain(r.movie) }, work: { key: 'production', mode: 'text', now: (w) => one(w.production), show: (w) => plain(w.production) },
    same: (r, w) => !w.production || norm(r.movie) === norm(w.production) },
  { label: 'Alternate album', lnv: { key: 'alt_movie', mode: 'pipe', now: (r) => split(r.alt_movie), show: (r) => plain(split(r.alt_movie)) }, workOnly: () => <span className="muted">—</span> },
  ...GROUPS.map(([label, g, has]): Field => ({ label, lnv: { key: g, mode: 'names', now: (r) => r[g].map((p) => p.name), show: (r) => people(r[g]) },
    work: { key: g, mode: 'pipe-names', now: (w) => w.contributors.filter(has).map((c) => c.name), show: (w) => contribs(w.contributors.filter(has)) } })),
  { label: 'Singer', lnv: { key: 'singers', mode: 'names', now: (r) => r.singers.map((p) => p.name), show: (r) => people(r.singers) },
    work: { key: 'performer', mode: 'names', now: (w) => w.performer.split(',').map((x) => x.trim()).filter(Boolean), show: (w) => plain(w.performer) } },
  { label: 'ISRC', mono: true, lnv: { key: 'isrc', mode: 'isrc', now: (r) => split(r.isrc_cell), show: (r) => isrcs(r.isrcs) }, work: { key: 'isrc', mode: 'isrc', now: (w) => one(w.isrc), show: (w) => isrcs(w.isrc) },
    same: (r, w) => !w.isrc || r.isrcs.includes(w.isrc), workNote: (w) => <IsrcNote w={w} /> },
  { label: 'ISWC', mono: true, lnv: { key: 'iswc', mode: 'text', now: (r) => one(r.iswc), show: (r) => plain(r.iswc) }, work: { key: 'iswc', mode: 'text', now: (w) => one(w.iswc), show: (w) => plain(w.iswc) } },
  { label: 'IPRS tunecode', mono: true, lnvOnly: (r) => r.codes.length ? r.codes.map((c) => <div key={c.slot}>{c.code || '—'}<small className="muted"> · block {c.slot}{c.isrc ? ` · ${c.isrc}` : ''}</small></div>) : <span className="muted">—</span>,
    workOnly: (w) => <b>{w.no}</b>, same: (r, w) => r.codes.some((c) => c.code === w.no) },
  { label: 'Language', lnv: { key: 'language', mode: 'text', now: (r) => one(r.language), show: (r) => plain(r.language) }, work: { key: 'language', mode: 'text', now: (w) => one(w.language), show: (w) => plain(w.language) } },
  { label: 'Type of Work', lnv: { key: 'type_of_work', mode: 'text', now: (r) => one(r.type_of_work), show: (r) => plain(r.type_of_work) } },
  { label: 'Work type', lnv: { key: 'work_type', mode: 'text', now: (r) => one(r.work_type), show: (r) => plain(r.work_type) } },
  { label: 'Duration', lnv: { key: 'duration', mode: 'text', now: (r) => one(r.duration), show: (r) => plain(r.duration) }, work: { key: 'duration', mode: 'text', now: (w) => one(w.duration), show: (w) => plain(w.duration) } },
]
const TYPE_FL: Record<string, string> = { Composer: 'Composer', Lyricist: 'Lyricist', Publisher: 'Publisher', Singer: 'Singer', ISRC: 'ISRC' }

/** A value with its pencil: typed, it is saved as an answer (e:…); a typed value says what the file had – Put back. */
function Typed({ k, label, mode, now, shown, where, song, title, row }: {
  /** the LNV row – ⋯ on several ISRCs (v3.6.0) */
  row?: number; k: string; label: string; mode: Mode; now: string[]; shown: ReactNode; where: string; song: string; title: string
}) {
  const { d, busy, save } = useIr()
  const [typing, setTyping] = useState<string | null>(null)
  const more = useIsrcMore(label, now) && row != null
  const was = d.edits[k]
  const put = (v: string[] | null) => void save([{ key: k, data: v == null ? null : { v }, song, title,
    log: { text: v == null ? `“${title}”: ${label} put back (${where})` : `“${title}”: ${label} → ${v.join(mode === 'names' ? ', ' : ' | ') || 'blank'} (${where})` } }])
  if (typing != null) {
    if (mode === 'names' || mode === 'isrc') return <TypeIn fl={TYPE_FL[label] ?? label} initial={typing} now={now} where={where} done={(v) => { setTyping(null); if (v) put(v) }} />
    return <EditBox initial={typing} label={`${label} – ${where}`} must={mustOf(label)}
      placeholder={mode === 'text' ? `Type the ${label.toLowerCase()}` : `${label} – | between two`}
      done={(t) => {
        setTyping(null)
        if (t == null) return
        const v = mode === 'text' ? one(t.trim()) : split(t)
        if (v.join('|') !== now.join('|')) put(v)
      }} />
  }
  return (
    <div className={`lv ${was ? 'typed' : ''}`}>
      {more ? <IsrcMore v={now} src={{ kind: 'lnv', rows: [row], had: now, title }} save={put} where={where} />
        : <EditLine label={`${label} (${where})`} what={`type it – ${where}`} edit={() => { if (!busy) setTyping(now.join(mode === 'names' ? ', ' : ' | ')) }}>{shown}</EditLine>}
      {was && <small className="lv-was">{was.v.length ? 'Typed' : 'Left blank'} – the file: {was.was.length ? was.was.join(mode === 'names' ? ', ' : ' | ') : 'blank'}
        <button type="button" className="rv-text-btn" disabled={busy} onClick={() => put(null)} title="Back to the file’s value"><Undo2 size={12} />Put back</button></small>}
    </div>
  )
}

function LnvCell({ fl, r, f }: { fl: Field; r: IprsLnvRow; f: IprsFamily | null }) {
  if (!fl.lnv) return <>{fl.lnvOnly?.(r) ?? <span className="muted">—</span>}</>
  return <Typed k={`e:r${r.row}:${fl.lnv.key}`} label={fl.label} mode={fl.lnv.mode} now={fl.lnv.now(r)} shown={fl.lnv.show(r)} where={`LNV row ${r.row}`}
    song={f?.key ?? r.family ?? `r${r.row}`} title={f?.title ?? r.title} row={r.row} />
}
function WorkCell({ fl, w, f }: { fl: Field; w: IprsWork; f: IprsFamily | null }) {
  if (!fl.work) return <>{fl.workOnly?.(w) ?? <span className="muted">—</span>}</>
  return <>
    <Typed k={`e:w${w.no}:${fl.work.key}`} label={fl.label} mode={fl.work.mode} now={fl.work.now(w)} shown={fl.work.show(w)} where={`IPRS ${w.no}`}
      song={f?.key ?? songOfWork(w)} title={f?.title ?? w.title} />
    {fl.workNote?.(w)}
  </>
}

/** v3.0.4: the ISRC check in the ISRC row itself – nothing when both have the same ISRC. */
function IsrcNote({ w }: { w: IprsWork }) {
  const i = w.checks.isrc
  if (!i.new_isrc && !i.remark && !w.checks.version_note) return null
  return <>
    {i.new_isrc && <small className="ir-chk warn">Only IPRS has {i.new_isrc}</small>}
    {i.remark && <small className="ir-chk warn">{i.remark} <span className="muted">({i.lnv_only.join(', ')})</span></small>}
    {w.checks.version_note && <small className="ir-chk">{w.checks.version_note}</small>}
  </>
}

function Table({ head, cols, f, fams, sc, label }: { head: IprsLnvRow; cols: Col[]; f: IprsFamily; fams: Map<string, IprsFamily>; sc: XScrollT; label: string }) {
  return (
    <XScroll sc={sc} label={label}>
      <table className="fx ir-t">
        <thead><tr>
          <th className="fx-f" />
          <th className="fx-main fx-base"><span className="cv-badge keep">Original · LNV row {head.row}</span><small className="muted">The stage 2 LNV – compared with it</small></th>
          {cols.map((c) => c.kind === 'lnv' ? (
            <th key={`l${c.r.row}`} className="fx-col"><span className="cv-badge lnv">LNV row {c.r.row} · {c.r.track || 'Other version'}</span><b className="fx-rec plain">{c.r.title}</b>
              {c.r.works.length > 0 ? <small className="fx-hint">{c.r.works.length} IPRS work{c.r.works.length === 1 ? '' : 's'} on it – next column{c.r.works.length === 1 ? '' : 's'}</small> : <small className="fx-hint">No IPRS work on it</small>}</th>
          ) : (
            <th key={c.w.no} className={`fx-col fx-mcol ${c.w.answer ? 'on' : ''}`}>
              <span className="cv-badge muso">IPRS · {c.w.no}</span><b className="fx-rec plain">{c.w.title}</b>
              <small className="fx-hint">{c.w.answer ? <>Answered · {TO_NAME[c.w.place!.to]}{c.w.place?.to === 'version' ? (c.target ? ` on LNV row ${c.target.row}` : ' · a new row under the song') : ''}</>
                : c.w.suggest.to ? <>{c.w.suggest.sure ? 'The app’s answer' : 'Suggested'}: {TO_NAME[c.w.suggest.to]}{c.w.suggest.to === 'version' ? (c.w.suggest.row ? ` (LNV row ${c.w.suggest.row})` : ' (a new row)') : ''}{c.w.method ? ` · by ${c.w.method}` : ''}</> : 'No LNV song found'}</small>
              {c.w.reason && !c.w.answer && <small className="pc-warn">{c.w.reason}</small>}
              {c.w.place?.family && c.w.place.family !== f.key && <span className="as-joined"><Link2 size={12} />Mapped to “{fams.get(c.w.place.family)?.title}”</span>}
            </th>))}
        </tr></thead>
        <tbody>
          {FIELDS.map((fl) => (
            <tr key={fl.label}><th className="fx-f">{fl.label}</th>
              <td className={`fx-main ${fl.mono ? 'mono' : ''}`}><LnvCell fl={fl} r={head} f={f} /></td>
              {cols.map((c) => c.kind === 'lnv' ? <td key={`l${c.r.row}`} className={`fx-src ${fl.mono ? 'mono' : ''}`}><LnvCell fl={fl} r={c.r} f={f} /></td>
                : <td key={c.w.no} className={`fx-mc ${fl.same && !fl.same(c.target ?? head, c.w) ? 'fx-dm' : ''} ${fl.mono ? 'mono' : ''}`}><WorkCell fl={fl} w={c.w} f={f} /></td>)}
            </tr>))}
          <CheckRows head={head} cols={cols} f={f} />
          <QuestionRows cols={cols} f={f} />
          <tr className="fx-yes"><th className="fx-f">Where does it go?</th>
            <td className="fx-main"><small className="fx-hint">The LNV’s Original row – its title stays; an IPRS title put here joins its Alternate Work.</small></td>
            {cols.map((c) => c.kind === 'lnv' ? <td key={`l${c.r.row}`} className="fx-out"><small className="muted">An LNV row – its IPRS works are in the next columns</small></td>
              : <td key={c.w.no} className={c.w.answer ? 'on' : ''}><Where w={c.w} f={f} fams={fams} /></td>)}
          </tr>
        </tbody>
      </table>
    </XScroll>
  )
}

const tone = (s: string) => /^Updated$/.test(s) ? 'good' : s ? 'warn' : ''

function CheckRows({ head, cols, f }: { head: IprsLnvRow; cols: Col[]; f: IprsFamily | null }) {
  const lnvStatus = (r: IprsLnvRow) => r.check ? <span className={`ir-chk ${r.check.status === 'link' ? 'warn' : 'bad'}`}>{r.check.text}</span>
    : r.codes.length ? r.codes.map((c) => <div key={c.slot}><small className="muted">Block {c.slot}:</small> {c.client_status || '—'} / {c.general_status || '—'}</div>) : <span className="muted">—</span>
  const rows: [string, ((r: IprsLnvRow) => ReactNode) | null, (w: IprsWork, t: IprsLnvRow | null) => ReactNode][] = [
    ['Tunecode on the LNV row', lnvStatus, (w, t) => !t ? <span className="ir-chk">A new row – tunecode {w.no} in its IPRS block 1</span>
      : w.checks.isrc.linked ? <span className="ir-chk good"><Check size={13} />On row {t.row}, IPRS block {w.checks.isrc.slot}</span>
      : <span className="ir-chk warn">Not on row {t.row} – goes into its next empty IPRS block</span>],
    ['Shares C · A · E', (r) => <LnvShares r={r} f={f} />, (w) => <WorkShares w={w} f={f} />],
    ['Client status', null, (w) => <StatusCell w={w} f={f} field="client_status" label="Client status" />],
    ['General status', null, (w) => <StatusCell w={w} f={f} field="general_status" label="General status" />],
    ['Purpose of amendment', null, (w) => <StatusCell w={w} f={f} field="purpose" label="Purpose of amendment" />],
  ]
  return <>{rows.map(([label, lnv, cell]) => (
    <tr key={label} className="ir-check"><th className="fx-f">{label}</th>
      <td className="fx-main">{lnv ? lnv(head) : <span className="muted">—</span>}</td>
      {cols.map((c) => c.kind === 'lnv' ? <td key={`l${c.r.row}`} className="fx-src">{lnv ? lnv(c.r) : <span className="muted">—</span>}</td>
        : <td key={c.w.no} className="fx-mc">{c.w.place?.to === 'not_ours' ? <span className="muted">—</span> : cell(c.w, c.target)}</td>)}
    </tr>))}</>
}

/* ---------- v3.0.3: statuses and shares typed ---------- */

/** Client status, General status, Purpose of amendment: the checks' – or typed over them (what goes into the IPRS block). */
function StatusCell({ w, f, field, label }: { w: IprsWork; f: IprsFamily | null; field: 'client_status' | 'general_status' | 'purpose'; label: string }) {
  const { busy, save } = useIr()
  const [typing, setTyping] = useState<string | null>(null)
  const now = field === 'purpose' ? w.purpose : w.checks[field]
  const was = w.typed?.[field]
  const key = `e:w${w.no}:${field}`
  const put = (v: string[] | null) => void save([songItem(f, w, key, v == null ? null : { v }, `“${w.title}” (IPRS ${w.no}): ${label} ${v == null ? 'back to the checks’' : `→ ${v[0] || 'blank'}`}`)])
  if (typing != null) return <EditBox initial={typing} label={`${label} – IPRS ${w.no}`} placeholder={`Type the ${label.toLowerCase()}`}
    done={(t) => { setTyping(null); if (t != null && t.trim() !== now) put(t.trim() ? [t.trim()] : []) }} />
  const notes = field === 'client_status' ? w.checks.client_notes : field === 'general_status' ? w.checks.general_notes : []
  return (
    <div className={`lv ${was != null ? 'typed' : ''}`}>
      <EditLine label={`${label} (IPRS ${w.no})`} what="type what goes into its IPRS block" edit={() => { if (!busy) setTyping(now) }}>
        {field === 'purpose' ? (now ? <span>{now}</span> : <span className="muted">—</span>)
          : <span className={`ir-chk ${tone(now)}`}>{now || '—'}{field === 'client_status' && w.checks.client_share != null && <small className="muted" title="The client’s share: what IPRS gives them (their names’ PER SHARES OWN %) – and what the LNV row gives them (their Performance shares)"> · client IPRS {pct(w.checks.client_share)}{w.checks.client_want != null ? ` · LNV ${pct(w.checks.client_want)}` : ''}</small>}</span>}
      </EditLine>
      {was == null && notes.map((x, i) => <small key={i} className="fx-hint">{x}</small>)}
      {was != null && <small className="lv-was">Typed – the checks: {was || 'blank'}
        <button type="button" className="rv-text-btn" disabled={busy} onClick={() => put(null)}><Undo2 size={12} />Put back</button></small>}
    </div>
  )
}

/** One party in the shares box: who, in which part, the % typed. */
type Party = { k: string; name: string; part: string; group: 'C' | 'A' | 'E' | 'S'; per: string }
const totalOf = (ps: Party[]) => Math.round(ps.reduce((t, p) => t + (Number(p.per) || 0), 0) * 100) / 100
const sumBy = (ps: { group: string; per: number }[]) => ['C', 'A', 'E'].map((g) => pct(ps.filter((p) => p.group.includes(g)).reduce((t, p) => t + p.per, 0) || 0))

/** The shares of an LNV row: Composer · Lyricist · Publisher – from its names' Performance shares. */
function LnvShares({ r, f }: { r: IprsLnvRow; f: IprsFamily | null }) {
  const { d, busy, save } = useIr()
  const [open, setOpen] = useState(false)
  const all = [...r.composers.map((p) => ({ group: 'C', per: p.perf ?? 0 })), ...r.authors.map((p) => ({ group: 'A', per: p.perf ?? 0 })), ...r.publishers.map((p) => ({ group: 'E', per: p.perf ?? 0 }))]
  const singers = r.singers.reduce((t, p) => t + (p.perf ?? 0), 0)
  const was = d.edits[`e:r${r.row}:shares`]
  const parties = (): Party[] => {
    const std = (g: 'C' | 'A' | 'E', n: number) => String(Math.round(((g === 'E' ? 50 : 25) / Math.max(1, n)) * 100) / 100)
    const none = ![...r.composers, ...r.authors, ...r.publishers, ...r.singers].some((p) => p.perf != null)
    const of = (ps: IprsPerson[], g: 'composers' | 'authors' | 'publishers' | 'singers', group: Party['group'], part: string) =>
      ps.map((p, i) => ({ k: `${g}:${p.slot ?? i + 1}`, name: p.name, part, group, per: p.perf != null ? String(p.perf) : none && group !== 'S' ? std(group, ps.length) : '' }))
    return [...of(r.composers, 'composers', 'C', 'Composer'), ...of(r.authors, 'authors', 'A', 'Lyricist'), ...of(r.publishers, 'publishers', 'E', 'Publisher'), ...of(r.singers, 'singers', 'S', 'Singer')]
  }
  return (
    <div className={`lv ${was ? 'typed' : ''}`}>
      <EditLine label={`shares of LNV row ${r.row}`} what="each name’s Performance share – 100% in all" edit={() => setOpen(true)}>
        <span>{sumBy(all).join(' · ')}{singers > 0 && <small className="muted"> · singers {pct(singers)}</small>}</span></EditLine>
      {was && <small className="lv-was">Typed – IPRS gets these shares in the stage 2 LNV
        <button type="button" className="rv-text-btn" disabled={busy} onClick={() => void save([songItem(f, null, `e:r${r.row}:shares`, null, `“${r.title}” (LNV row ${r.row}): shares put back`)])}><Undo2 size={12} />Put back</button></small>}
      {open && <SharesDialog title={`Shares of LNV row ${r.row} – “${r.title}”`} parties={parties()} close={() => setOpen(false)}
        k={`e:r${r.row}:shares`} song={f} typed={!!was} text={`“${r.title}” (LNV row ${r.row}): shares typed`} />}
    </div>
  )
}

const ROLE_PART: Record<string, string> = { C: 'Composer', CA: 'Composer + Lyricist', A: 'Lyricist', AR: 'Arranger', SR: 'Sub-arranger', AD: 'Adapter', SA: 'Sub-author', TR: 'Translator', E: 'Publisher', SE: 'Sub-publisher', AM: 'Administrator', PA: 'Publisher', ES: 'Publisher' }
const roleGroup = (role: string): Party['group'] => GROUPS[2][2]({ role } as IprsContributor) ? 'E' : GROUPS[0][2]({ role } as IprsContributor) ? 'C' : 'A'

/** The shares of an IPRS work (its first share set): changed, its checks – Shares, Client and General status – follow. */
function WorkShares({ w, f }: { w: IprsWork; f: IprsFamily | null }) {
  const { d, busy, save } = useIr()
  const [open, setOpen] = useState(false)
  const was = d.edits[`e:w${w.no}:shares`]
  const first = w.contributors[0]?.set ?? ''
  const parties = (): Party[] => w.contributors.flatMap((c, i) => c.set !== first ? [] : [{ k: String(i), name: c.show, part: `${ROLE_PART[c.role] ?? c.role} (${c.role})`, group: roleGroup(c.role), per: c.per != null ? String(c.per) : '' }])
  return (
    <div className={`lv ${was ? 'typed' : ''}`}>
      <EditLine label={`shares of IPRS ${w.no}`} what="each name’s share – 100% in all" edit={() => setOpen(true)}>
        <span className={`ir-chk ${w.checks.standard ? 'good' : 'warn'}`}>{w.checks.standard && <Check size={13} />}{pct(w.checks.shares.C)} · {pct(w.checks.shares.A)} · {pct(w.checks.shares.E)}{!w.checks.standard && <small className="muted"> – standard 25 · 25 · 50</small>}</span></EditLine>
      {was && <small className="lv-was">Typed – IPRS had {was.was.map((x) => x.split('=')[1] || '0').join(' · ')}
        <button type="button" className="rv-text-btn" disabled={busy} onClick={() => void save([songItem(f, w, `e:w${w.no}:shares`, null, `“${w.title}” (IPRS ${w.no}): shares put back`)])}><Undo2 size={12} />Put back</button></small>}
      {open && <SharesDialog title={`Shares of IPRS ${w.no} – “${w.title}”`} parties={parties()} close={() => setOpen(false)}
        k={`e:w${w.no}:shares`} song={f} work={w} typed={!!was} text={`“${w.title}” (IPRS ${w.no}): shares typed`} />}
    </div>
  )
}

/** Every name with its share, typed – kept only when they add up to 100%. The names above show the new shares at once. */
function SharesDialog({ title, parties, close, k, song, work, typed, text }: {
  title: string; parties: Party[]; close: () => void; k: string; song: IprsFamily | null; work?: IprsWork; typed: boolean; text: string
}) {
  const { busy, save } = useIr()
  const [ps, setPs] = useState(parties)
  const total = totalOf(ps)
  const ok = Math.abs(total - 100) < 0.01
  const by = (g: Party['group']) => Math.round(ps.filter((p) => p.group === g).reduce((t, p) => t + (Number(p.per) || 0), 0) * 100) / 100
  const standard = () => setPs((x) => x.map((p) => {
    const n = x.filter((y) => y.group === p.group).length
    return { ...p, per: p.group === 'S' ? '0' : String(Math.round(((p.group === 'E' ? 50 : 25) / n) * 10000) / 10000) }
  }))
  const keep = async () => {
    const v = ps.filter((p) => p.per.trim() !== '').map((p) => `${p.k}=${Number(p.per)}`)
    if (await save([songItem(song, work ?? null, k, { v }, text)], 'Shares saved – the names above show them')) close()
  }
  return (
    <Modal title={title} sub="Each name’s share. They must add up to 100% – then they are kept, and the names above show them." close={close} className="ir-shares-dlg"
      actions={<>
        {typed && <button type="button" className="btn" disabled={busy} onClick={() => void save([songItem(song, work ?? null, k, null, `${text.replace(' typed', '')} put back`)]).then((x) => { if (x) close() })}><Undo2 size={14} />Put back the file’s</button>}
        <button type="button" className="btn primary" disabled={busy || !ok} onClick={() => void keep()} title={ok ? 'Keep these shares' : `They add up to ${total}% – 100% is needed`}><Check size={15} />Keep the shares</button></>}>
      <table className="ir-sh">
        <thead><tr><th>Name</th><th>Part</th><th className="num">Share %</th></tr></thead>
        <tbody>{ps.map((p, i) => (
          <tr key={p.k}><td>{p.name}</td><td className="muted">{p.part}</td>
            <td className="num"><input type="number" min={0} max={100} step="0.01" value={p.per} aria-label={`Share of ${p.name}`}
              onChange={(e) => { const v = e.target.value; setPs((x) => x.map((y, j) => j === i ? { ...y, per: v } : y)) }} /></td></tr>))}</tbody>
        <tfoot><tr><td colSpan={2}><span className="muted">Composer {by('C')}% · Lyricist {by('A')}% · Publisher {by('E')}%{ps.some((p) => p.group === 'S') ? ` · Singer ${by('S')}%` : ''}</span></td>
          <td className={`num ir-sh-total ${ok ? 'ok' : 'bad'}`}>{total}%</td></tr></tfoot>
      </table>
      <div className="ir-sh-foot">
        {!ok && <span className="ir-chk bad">{total < 100 ? `${Math.round((100 - total) * 100) / 100}% still to give` : `${Math.round((total - 100) * 100) / 100}% too much`} – they must add up to 100%</span>}
        <span className="grow" />
        <button type="button" className="rv-text-btn" onClick={standard} title="Composer 25 · Lyricist 25 · Publisher 50, split among the names of each part">Standard 25 · 25 · 50</button>
      </div>
    </Modal>
  )
}

/* ---------- what only the reviewer can say ---------- */

function QuestionRows({ cols, f }: { cols: Col[]; f: IprsFamily }) {
  const { busy, save } = useIr()
  const works = cols.filter((c): c is Extract<Col, { kind: 'work' }> => c.kind === 'work').map((c) => c.w)
  const has = (k: 'title' | 'album' | 'isrc' | 'caes') => works.some((w) => k === 'caes' ? w.questions.caes.length > 0 : !!w.questions[k])
  const item = (w: IprsWork, key: string, data: Record<string, unknown> | null, text: string) => songItem(f, w, key, data, `“${w.title}” (IPRS ${w.no}): ${text}`)
  const saveT = (w: IprsWork, part: 'title' | 'album', choice: string, text = '') => {
    const now = w.questions
    const data: Record<string, unknown> = {}
    for (const p of ['title', 'album'] as const) {
      const qq = now[p]
      if (qq?.asked || p === part) { data[p] = p === part ? choice : qq!.choice; data[`${p}_text`] = p === part ? text : qq!.text }
    }
    void save([item(w, `t:${w.no}`, data, `alternate ${part} – ${choice === 'lnv' ? 'LNV only' : choice === 'custom' ? `“${text}”` : 'the IPRS one'}`)])
  }
  const row = (label: string, info: string, cell: (w: IprsWork) => ReactNode) => (
    <tr className="ir-ask"><th className="fx-f">{label}<InfoTip>{info}</InfoTip></th><td className="fx-main" />
      {cols.map((c) => c.kind === 'lnv' ? <td key={`l${c.r.row}`} className="fx-out" /> : <td key={c.w.no} className="fx-mc">{cell(c.w)}</td>)}</tr>)
  return <>
    {has('title') && row('Alternate title?', 'The IPRS title differs from the LNV’s. The LNV title is never changed: the IPRS title (or one you type) joins the row’s Alternate Work – or nothing is added.',
      (w) => w.questions.title ? <TitleAsk q={w.questions.title} busy={busy} pick={(c, t) => saveT(w, 'title', c, t)} /> : null)}
    {has('album') && row('Alternate album?', 'The IPRS production title differs from the LNV’s film / album. The LNV’s stays: the IPRS one (or one you type) joins the Alternate Movie Name – or nothing is added.',
      (w) => w.questions.album ? <TitleAsk q={w.questions.album} busy={busy} pick={(c, t) => saveT(w, 'album', c, t)} /> : null)}
    {has('isrc') && row('ISRC only IPRS has', 'Add it to the LNV row (its ISRC cell when blank, and the IPRS block of this tunecode) – or leave the LNV as it is.',
      (w) => w.questions.isrc ? <div className="cls-btns">
        <button type="button" className={`cls-btn exact ${w.questions.isrc.add ? (w.questions.isrc.asked ? 'on' : 'now') : ''}`} disabled={busy} onClick={() => void save([item(w, `i:${w.no}`, { add: true }, `ISRC ${w.questions.isrc!.isrc} added`)])}><Plus size={14} />Add {w.questions.isrc.isrc}</button>
        <button type="button" className={`cls-btn deleted ${!w.questions.isrc.add ? 'on' : ''}`} disabled={busy} onClick={() => void save([item(w, `i:${w.no}`, { add: false }, `ISRC ${w.questions.isrc!.isrc} not added`)])}><X size={14} />Do not add</button></div> : null)}
    {has('caes') && row('CAE / IPI from IPRS', 'IPRS has a CAE / IPI for a name whose CAE is blank in the LNV row. Into the LNV: written into that name’s CAE cell. Into the IPI / CAE list: added to the list every client is checked with.',
      (w) => w.questions.caes.map((qq) => <CaeAsk key={qq.key} q={qq} busy={busy}
        pick={(lnv, list) => void save([item(w, qq.key, { lnv, list, ipi: qq.ipi, name: qq.name, role: qq.role }, `CAE ${qq.ipi} of ${qq.lnv_name} – ${lnv ? 'into the LNV' : 'not into the LNV'}${list ? ', into the IPI / CAE list' : ''}`)])} />))}
  </>
}

function TitleAsk({ q, busy, pick }: { q: IprsTitleQ; busy: boolean; pick: (choice: string, text?: string) => void }) {
  const [text, setText] = useState(q.text || q.iprs)
  const [typing, setTyping] = useState(q.choice === 'custom')
  const on = (c: string) => q.choice === c ? (q.asked ? 'on' : 'now') : ''
  return (
    <div className="ir-q">
      <div className="cls-btns">
        <button type="button" className={`cls-btn exact ${on('iprs')}`} disabled={busy} onClick={() => { setTyping(false); pick('iprs') }} title={q.already ? 'The Alternate column has it already – nothing is added twice' : 'It joins the Alternate column'}>IPRS: {q.iprs}</button>
        <button type="button" className={`cls-btn version ${on('lnv')}`} disabled={busy} onClick={() => { setTyping(false); pick('lnv') }} title="Nothing is added – the LNV keeps its own">LNV only</button>
        <button type="button" className={`cls-btn ${on('custom')}`} disabled={busy} onClick={() => setTyping(true)}>Other…</button>
      </div>
      {typing && <form className="ir-custom" onSubmit={(e) => { e.preventDefault(); if (text.trim()) pick('custom', text.trim()) }}>
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} aria-label="The alternate name" />
        <button type="submit" className="btn sm" disabled={busy || !text.trim()}><Check size={14} />Keep</button></form>}
      {q.already && q.choice === 'iprs' && <small className="fx-hint">Already in the Alternate column</small>}
    </div>
  )
}

function CaeAsk({ q, busy, pick }: { q: IprsCaeQ; busy: boolean; pick: (lnv: boolean, list: boolean) => void }) {
  return (
    <div className="ir-cae">
      <b>{q.lnv_name}</b> <small className="muted mono">{q.ipi.replace(/^0+/, '')} · {q.role}</small>
      <label className={`cv-tick ${q.lnv ? 'on' : ''}`}><input type="checkbox" checked={q.lnv} disabled={busy} onChange={(e) => pick(e.target.checked, q.list)} />Into the LNV</label>
      <label className={`cv-tick ${q.list ? 'on' : ''}`}><input type="checkbox" checked={q.list} disabled={busy} onChange={(e) => pick(q.lnv, e.target.checked)} />Into the IPI / CAE list</label>
    </div>
  )
}

/* ---------- where a work goes ---------- */

function Where({ w, f, fams }: { w: IprsWork; f: IprsFamily | null; fams: Map<string, IprsFamily> }) {
  const { d, busy, save } = useIr()
  const [asking, setAsking] = useState<null | 'version' | 'map'>(null)
  const put = (data: Record<string, unknown> | null, text: string, said?: string) => save([songItem(f, w, `w:${w.no}`, data, `“${w.title}” (IPRS ${w.no}) ${text}`)], said)
  const now = w.answer?.to ?? null
  const sug = !w.answer ? w.suggest.to : null
  const btn = (to: IprsTo, label: string, cls: string, click: () => void) => (
    <button type="button" className={`cls-btn ${cls} ${now === to ? 'on' : sug === to ? 'now' : ''}`} disabled={busy} aria-pressed={now === to}
      title={now === to ? 'Answered – click to take it back (to check again)' : sug === to ? 'The app’s answer – click to take it' : ''}
      onClick={() => now === to ? void put(null, '– taken back, to check again') : click()}>
      {now === to ? <CircleCheck size={14} /> : sug === to ? <Circle size={14} /> : to === 'not_ours' ? <CircleX size={14} /> : <ArrowRight size={14} />}{label}</button>)
  return (
    <>
      <div className="cls-btns" role="group" aria-label={`Where “${w.title}” goes`}>
        {f && btn('original', 'Original', 'exact', () => void put({ to: 'original', family: f.key }, '→ Original'))}
        {f && btn('version', 'Other version', 'version', () => setAsking('version'))}
        {btn('new', 'New row', 'possible', () => void put({ to: 'new' }, '→ a new row of its own'))}
        <button type="button" className={`cls-btn ${w.answer?.family && w.answer.family !== f?.key ? 'on version' : ''}`} disabled={busy} onClick={() => setAsking('map')}><Link2 size={14} />Map to a song</button>
        {btn('not_ours', 'Not our client', 'deleted', () => void put({ to: 'not_ours' }, '→ not our client'))}
      </div>
      <small className="fx-hint">{w.place ? <>{w.place.to === 'original' ? 'Its title joins the Original row’s Alternate Work when it differs' : w.place.to === 'version' ? (w.place.row ? `Its tunecode goes on LNV row ${w.place.row}` : `A new row under “${fams.get(w.place.family ?? '')?.title ?? f?.title}” – ${w.place.kind ?? 'Other'}`) : w.place.to === 'new' ? 'A new row of its own at the end of the LNV' : 'Left out of the LNV'}{w.place.by === 'app' ? ' (the app’s answer)' : ''}</> : 'Not in the final LNV until answered'}</small>
      {asking === 'version' && f && <VersionAsk w={w} f={f} close={() => setAsking(null)} pick={(row, kind) => { setAsking(null); void put({ to: 'version', family: f.key, row, kind }, `→ Other version${row ? ` on LNV row ${row}` : ` · ${kind}, a new row`}`) }} />}
      {asking === 'map' && <MapAsk w={w} d={d} here={f?.key ?? null} close={() => setAsking(null)} pick={(fam, to, row, kind) => { setAsking(null); void put({ to, family: fam.key, row, kind }, `mapped to “${fam.title}” (${TO_NAME[to]})`, `“${w.title}” mapped to “${fam.title}”`) }} />}
    </>
  )
}

function Modal({ title, sub, close, children, actions, className = '' }: { title: string; sub?: ReactNode; close: () => void; children: ReactNode; actions?: ReactNode; className?: string }) {
  usePopup(true, close)
  return createPortal(
    <div className="modal-backdrop" onClick={onBackdrop(close)}>
      <div className={`modal kind-dlg ir-dlg ${className}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="keep-head"><div className="grow"><h2>{title}</h2>{sub && <p className="muted">{sub}</p>}</div>
          <button type="button" className="sm-nav keep-x" onClick={close} aria-label="Close" title="Close (Esc)"><X size={16} /></button></div>
        {children}
        <div className="modal-actions"><button type="button" className="btn ghost" onClick={close}>Cancel</button>{actions}</div>
      </div>
    </div>, document.body)
}

function KindPick({ kind, set }: { kind: string; set: (k: string) => void }) {
  const kinds = useKinds()
  return <Dropdown className="rv-dd" label="Kind of version" value={kind} onChange={set} options={kinds.map((k) => ({ value: k, label: k }))} search={{ placeholder: 'Search a kind…' }} />
}

function VersionAsk({ w, f, close, pick }: { w: IprsWork; f: IprsFamily; close: () => void; pick: (row: number | null, kind: string) => void }) {
  const best = w.suggest.family === f.key && w.suggest.to === 'version' ? w.suggest.row : null
  const [row, setRow] = useState<number | null>(w.answer?.row ?? best)
  const [kind, setKind] = useState(w.answer?.kind ?? w.suggest.kind ?? 'Other')
  return (
    <Modal title="Which other version is it?" sub={<>“{w.title}” (IPRS {w.no}) – an Other version of “{f.title}”.</>} close={close}
      actions={<button type="button" className="btn primary" autoFocus onClick={() => pick(row, kind)}><Check size={15} />{row ? `On LNV row ${row}` : `A new row · ${kind}`}</button>}>
      <div className="ir-pick" role="radiogroup">
        {f.rows.slice(1).map((r) => (
          <button key={r.row} type="button" role="radio" aria-checked={row === r.row} className={`kind-o ${row === r.row ? 'on' : ''}`} onClick={() => setRow(r.row)}>
            <i className="keep-radio" aria-hidden /><span>{r.title}<small>LNV row {r.row} · {r.track || 'Other version'}{r.isrcs.length ? ` · ${r.isrcs.join(', ')}` : ''}{r.works.length ? ` · IPRS ${r.works.join(', ')}` : ''}</small></span></button>))}
        <button type="button" role="radio" aria-checked={row === null} className={`kind-o ${row === null ? 'on' : ''}`} onClick={() => setRow(null)}>
          <i className="keep-radio" aria-hidden /><span>A new row under the song<small>The LNV has no row for it – added under “{f.rows[f.rows.length - 1].title}”</small></span></button>
      </div>
      {row === null && <div className="ir-kind"><span className="muted small">Kind of version</span><KindPick kind={kind} set={setKind} /></div>}
    </Modal>
  )
}

function MapAsk({ w, d, here, close, pick }: { w: IprsWork; d: IprsReady; here: string | null; close: () => void; pick: (f: IprsFamily, to: IprsTo, row: number | null, kind: string) => void }) {
  const [q, setQ] = useState(w.title.split(/\s+[-(]/)[0])
  const [chosen, setChosen] = useState<IprsFamily | null>(null)
  const [as, setAs] = useState<'original' | 'version'>('original')
  const [row, setRow] = useState<number | null>(null)
  const [kind, setKind] = useState(w.suggest.kind ?? 'Other')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])
  const s = norm(q)
  const hits = d.families.filter((f) => f.key !== here && (!s || norm(f.title).includes(s) || f.rows.some((r) => norm(r.title).includes(s) || r.isrcs.some((i) => norm(i).includes(s))))).slice(0, 40)
  return (
    <Modal title="Map it to another song" sub={<>“{w.title}” (IPRS {w.no}): pick the LNV song it is – as its Original (the title joins its Alternate Work) or as an Other version.</>} close={close}
      actions={<button type="button" className="btn primary" disabled={!chosen} onClick={() => chosen && pick(chosen, as, as === 'version' ? row : null, kind)}><Check size={15} />Map it</button>}>
      <label className="cs-search"><Search size={15} /><input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a song: title, ISRC…" /></label>
      <div className="ir-pick ir-songs">
        {hits.map((f) => (
          <button key={f.key} type="button" className={`kind-o ${chosen?.key === f.key ? 'on' : ''}`} onClick={() => { setChosen(f); setRow(null) }}>
            <i className="keep-radio" aria-hidden /><span>{f.title}<small>{f.album || '—'} · {f.rows.length} LNV row{f.rows.length === 1 ? '' : 's'} · from row {f.head}</small></span></button>))}
        {!hits.length && <p className="muted">No song matches.</p>}
      </div>
      {chosen && <div className="ir-map-as">
        <div className="cls-btns">
          <button type="button" className={`cls-btn exact ${as === 'original' ? 'on' : ''}`} onClick={() => setAs('original')}>As its Original</button>
          <button type="button" className={`cls-btn version ${as === 'version' ? 'on' : ''}`} onClick={() => setAs('version')}>As an Other version</button>
        </div>
        {as === 'version' && <>
          <Dropdown className="rv-dd" label="Which row" value={String(row ?? 'new')} onChange={(v) => setRow(v === 'new' ? null : Number(v))}
            options={[{ value: 'new', label: 'A new row under the song' }, ...chosen.rows.slice(1).map((r) => ({ value: String(r.row), label: `Row ${r.row} · ${r.title}` }))]} />
          {row === null && <KindPick kind={kind} set={setKind} />}
        </>}
      </div>}
    </Modal>
  )
}

/* ---------- a work the LNV lacks ---------- */

function NewWork({ w, fams, pos, total, go, showUndo }: { w: IprsWork; fams: Map<string, IprsFamily>; pos: number; total: number; go: (d: number) => void; showUndo: (song: string | null) => void }) {
  const { d } = useIr()
  const sc = useXScroll(w.no)
  const upd = d.updates.songs[songOfWork(w)]
  useKeys({ arrowdown: () => go(1), j: () => go(1), arrowup: () => go(-1), k: () => go(-1) })
  return (
    <div className="sm-detail rv-case fam ir-song">
      <div className="sm-detail-top fam-top">
        <div className="sm-detail-nav"><h3>{w.title}</h3>
          <span className={`st ${w.answer ? 'done' : 'todo'}`}>{w.answer ? 'Answered' : 'Needs an answer'}</span><WebMark />
          {upd && <span className="muted fam-upd" title={`Last updated ${whenText(upd, true)}`}><Clock size={13} />{whenText(upd)}</span>}
          <span className="grow" /><span className="muted rv-pos">{n(pos)} of {n(total)}</span>
          <button type="button" className="sm-nav" disabled={total < 2} onClick={() => go(-1)} title="Previous (↑)"><ArrowLeft size={15} /></button>
          <button type="button" className="sm-nav" disabled={total < 2} onClick={() => go(1)} title="Next (↓)"><ArrowRight size={15} /></button>
          <SongMenu items={[{ icon: <Undo2 size={15} />, label: 'Undo a change', note: 'The changes made to this work – undo any of them', onClick: () => showUndo(songOfWork(w)) }]} />
        </div>
        <p className="rv-why">IPRS {w.no} – no LNV song was found for it. Add it to the stage 2 LNV as a new row, map it to an LNV song (as its Original or an Other version), or leave it out. Its values can be typed before it goes in.</p>
      </div>
      <div className="rv-scroll">
        <XScroll sc={sc} label="the IPRS work">
          <table className="fx ir-t no-main">
            <thead><tr><th className="fx-f" /><th className={`fx-col fx-mcol ${w.answer ? 'on' : ''}`}><span className="cv-badge muso">IPRS · {w.no}</span><b className="fx-rec plain">{w.title}</b>
              <small className="fx-hint">{w.answer && w.place ? `Answered · ${TO_NAME[w.place.to]}${w.place.family ? ` · “${fams.get(w.place.family)?.title}”` : ''}` : 'Not answered'}</small></th></tr></thead>
            <tbody>
              {FIELDS.map((fl) => <tr key={fl.label}><th className="fx-f">{fl.label}</th><td className={`fx-mc ${fl.mono ? 'mono' : ''}`}><WorkCell fl={fl} w={w} f={null} /></td></tr>)}
              <tr><th className="fx-f">Shares C · A · E</th><td className="fx-mc"><WorkShares w={w} f={null} /></td></tr>
              <tr><th className="fx-f">Client status</th><td className="fx-mc"><StatusCell w={w} f={null} field="client_status" label="Client status" /></td></tr>
              <tr><th className="fx-f">General status</th><td className="fx-mc"><StatusCell w={w} f={null} field="general_status" label="General status" /></td></tr>
              <tr><th className="fx-f">Purpose of amendment</th><td className="fx-mc"><StatusCell w={w} f={null} field="purpose" label="Purpose of amendment" /></td></tr>
              <tr className="fx-yes"><th className="fx-f">Add it to the stage 2 LNV?</th><td className={w.answer ? 'on' : ''}><Where w={w} f={null} fams={fams} /></td></tr>
            </tbody>
          </table>
        </XScroll>
      </div>
    </div>
  )
}

/* ---------- Preview in LNV ---------- */

const PREVIEW = ['Title', 'Alternate title', 'Film / album', 'Alternate album', 'Composer', 'Lyricist', 'Publisher', 'Singer', 'ISRC', 'ISWC', 'Language', 'Type of Work', 'Work type', 'Duration']
const MODE_OF: Record<string, Mode> = { 'Alternate title': 'pipe', 'Alternate album': 'pipe', Composer: 'names', Lyricist: 'names', Publisher: 'names', Singer: 'names', ISRC: 'isrc' }

/** The rows the song gets in the final LNV – each value typed over in place (saved like any answer) – and
 *  "Save to LNV · completed". It opens by itself once every IPRS work of the song is answered. */
function PreviewModal({ f, close, mark, todo, leaving, goOn }: { f: IprsFamily; close: () => void; mark: (on: boolean) => void; todo: number; leaving: boolean; goOn: () => void }) {
  const { clientId, busy } = useIr()
  const [p, setP] = useState<IprsPreview | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => { api.iprsPreview(clientId, f.key).then(setP).catch((e) => setErr((e as Error).message)) }, [clientId, f.key])
  usePopup(true, close)
  const complete = f.state === 'complete'
  const cell = (row: string, fl: string, c: IprsPreviewCell | undefined) => {
    if (!c) return <span className="muted">—</span>
    const filled = c.filled.length > 0
    const shown = c.v.length ? <>{c.v.map((x, i) => <span key={i} className={c.filled.includes(x) ? 'ir-fill' : ''}>{i ? (MODE_OF[fl] === 'names' ? ', ' : ' | ') : ''}{x}{fl === 'ISRC' && <Find q={x} />}</span>)}</> : <span className="muted">—</span>
    if (!c.key) return shown
    return <Typed k={c.key} label={fl} mode={c.key.startsWith('e:w') && ['Composer', 'Lyricist', 'Publisher'].includes(fl) ? 'pipe-names' : MODE_OF[fl] ?? 'text'}
      now={c.v.filter((x) => !filled || !c.filled.includes(x))} shown={shown} where={row} song={f.key} title={f.title} />
  }
  return createPortal(
    <div className="modal-backdrop" onClick={onBackdrop(close)}>
      <div className="modal lp" role="dialog" aria-modal="true" aria-label={`“${f.title}” in the LNV`} onClick={(e) => e.stopPropagation()}>
        <header className="lp-head">
          <div className="modal-icon primary"><Eye size={20} /></div>
          <div className="grow"><h2>“{f.title}” in the LNV
            <InfoTip label="What this shows">The rows this song gets in the final LNV after LNV vs IPRS. Green: what step 3 fills in (a blank cell, a new IPRS block). A value that needs a change: its pencil, type, Enter – it is saved like any other answer.</InfoTip></h2></div>
          {f.total > 0 && <StatusChip status={statusOf(f)} done={f.answered} total={f.total} />}
          <button type="button" className="sm-nav" onClick={close} aria-label="Close"><X size={16} /></button>
        </header>
        {todo > 0 && <p className="pc-warn">{n(todo)} IPRS work{todo > 1 ? 's are' : ' is'} still to check – the rows below may change. Answer {todo > 1 ? 'them' : 'it'} first, then save the song to the LNV.</p>}
        {leaving && <p className="lp-leave"><CircleCheck size={16} /><span>Every IPRS work of “{f.title}” is answered, but it is not saved to the LNV yet. <b>Save to LNV · completed</b> moves it to Completed and opens the next song.</span></p>}
        {err ? <p className="alert bad">{err}</p> : !p ? <div className="loading"><span className="spinner" />Reading the rows…</div> : (
          <div className="lp-wrap">
            <table className="lp-t ir-lp">
              <thead><tr><th className="lp-row">Row</th>{PREVIEW.map((fl) => <th key={fl}>{fl}</th>)}<th>IPRS blocks</th><th>Orginal Title</th><th className="lp-kind">Track version</th></tr></thead>
              <tbody>{p.rows.map((r) => (
                <tr key={r.key} className={`lp-${r.tone}`}>
                  <th className="lp-row"><b>{r.label}</b><small>{r.note}</small></th>
                  {PREVIEW.map((fl) => <td key={fl} className={fl === 'ISRC' || fl === 'ISWC' ? 'mono' : fl === 'Title' ? 'lp-title' : ''}>{cell(r.label, fl, r.cells[fl])}</td>)}
                  <td className="ir-blocks">{r.blocks.length ? r.blocks.map((b) => (
                    <div key={b.slot} className={`ir-block ${b.new ? 'new' : ''}`}><b>Block {b.slot}</b>{b.code && <> · <span className={`mono ${b.filled.includes('code') ? 'ir-fill' : ''}`}>{b.code}</span></>}
                      {b.isrc && <> · <span className={`mono ${b.filled.includes('isrc') ? 'ir-fill' : ''}`}>{b.isrc}</span></>}
                      {(b.client || b.general) && <small className="muted"> Client: <span className={b.filled.includes('client') ? 'ir-fill' : ''}>{b.client || '—'}</span> · General: <span className={b.filled.includes('general') ? 'ir-fill' : ''}>{b.general || '—'}</span></small>}
                      {b.purpose && <small className={`ir-purpose ${b.filled.includes('purpose') ? 'ir-fill' : ''}`}>{b.purpose}</small>}</div>))
                    : <span className="muted">—</span>}
                    {r.caes.map((x) => <small key={x} className="ir-fill">CAE {x}</small>)}{r.notes.map((x) => <small key={x} className="pc-warn">{x}</small>)}</td>
                  <td>{r.orig}</td>
                  <td className="lp-kind"><span className={`lp-kind-chip ${r.tone === 'keep' ? 'orig' : 'ver'}`}>{r.kind}</span></td>
                </tr>))}</tbody>
            </table>
          </div>
        )}
        {p && p.left.length > 0 && <p className="lp-left"><b>Not on these rows:</b> {p.left.join(' · ')}</p>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={close}>{leaving ? 'Stay here' : 'Close'}</button>
          {complete ? <>
            <span className="st complete"><CircleCheck size={14} />Completed</span>
            <button type="button" className="btn" disabled={busy} onClick={() => mark(false)}>Not completed</button>
          </> : <>
            {leaving && <button type="button" className="btn" disabled={busy} onClick={goOn} title="Open the next song – this one stays All checked, not completed">Go on without saving</button>}
            <button type="button" className="btn primary" autoFocus disabled={busy || todo > 0 || !p} onClick={() => mark(true)}
              title={todo > 0 ? 'Answer every IPRS work first' : 'Save the song to the LNV as shown, and mark it completed'}><Check size={15} />Save to LNV · completed</button>
          </>}
        </div>
      </div>
    </div>, document.body)
}

/* ---------- Saved to the LNV ---------- */

/** Every saved answer, newest first – what it puts into the LNV – with the way to its song and back. */
/** v3.3.0: every IPRS work marked Not our client – left out of the LNV; the stage 2 LNV lists them on a sheet of their own. */
function NotOursIprs({ open }: { open: (key: string) => void }) {
  const { d, busy, save, clientId } = useIr()
  const [q, setQ] = useState('')
  const fams = new Map(d.families.map((f) => [f.key, f]))
  const lines = Object.values(d.works).filter((w) => w.place?.to === 'not_ours')
    .filter((w) => !q || norm(`${w.title} ${w.no} ${w.isrc}`).includes(norm(q))).sort((a, b) => a.title.localeCompare(b.title))
  // v3.6.0: the songs made from one ISRC that are not the client's
  const made = d.families.flatMap((f) => typedIn(f.typed ?? [], 'not_ours').map((t) => ({ f, t }))).filter(({ t }) => !q || norm(`${t.data.title} ${t.data.isrc}`).includes(norm(q)))
  return (
    <div className="ir-saved">
      <div className="ir-saved-head"><label className="cs-search"><Search size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a work marked Not our client…" /></label>
        <span className="muted">{n(lines.length)} IPRS work{lines.length === 1 ? '' : 's'} marked Not our client – left out of the LNV, a row each on the “Not our client IPRS” sheet</span>
        <span className="grow" /><FileButton className="primary" url={api.stage2LnvUrl(clientId)} title="The stage 2 LNV – with its Not our client IPRS sheet">Download stage 2 LNV</FileButton></div>
      {made.length > 0 && <ul className="ir-saved-list">{made.map(({ f, t }) => (
        <li key={t.key}><span className="grow"><b>{t.data.title} · ISRC {t.data.isrc}</b><span>Made from one ISRC of “{f.title}” · by {typedBy(t)}</span></span>
          <button type="button" className="btn sm" onClick={() => open(f.key)}>Open<ArrowRight size={13} /></button></li>))}</ul>}
      {!lines.length ? made.length > 0 ? null : <p className="un-none">No IPRS work marked Not our client yet. Press <b>Not our client</b> under a work – it is listed here.</p> : (
        <ul className="ir-saved-list">{lines.map((w) => {
          const home = w.home ? fams.get(w.home) : null, song = home?.key ?? songOfWork(w)
          return <li key={w.no}><span className="grow"><b>{w.title} · IPRS {w.no}</b><span>{[home && `In “${home.title}”`, w.isrc && `ISRC ${w.isrc}`, w.production].filter(Boolean).join(' · ')}</span></span>
            <button type="button" className="btn sm" onClick={() => open(song)}>Open<ArrowRight size={13} /></button>
            <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void save([{ key: `w:${w.no}`, data: null, song, title: w.title, log: { text: `“${w.title}” (IPRS ${w.no}): Not our client taken back` } }], 'Taken back – it is to check again')}><Undo2 size={13} />Take back</button></li>
        })}</ul>
      )}
    </div>
  )
}

function SavedView({ open }: { open: (key: string) => void }) {
  const { d, busy, save } = useIr()
  const [q, setQ] = useState('')
  const fams = new Map(d.families.map((f) => [f.key, f]))
  const lines = Object.entries(d.who).flatMap(([key, who]) => {
    if (key.startsWith('w:')) {
      const w = d.works[key.slice(2)]
      if (!w?.place) return []
      const home = w.home ? fams.get(w.home) : null
      const p = w.place
      const what = p.to === 'original' ? `Original of “${home?.title}” – its tunecode on LNV row ${p.row}` : p.to === 'version' ? (p.row ? `Other version of “${home?.title}” – on LNV row ${p.row}` : `Other version of “${home?.title}” – a new row (${p.kind ?? 'Other'})`)
        : p.to === 'new' ? 'A new row of its own at the end of the LNV' : 'Not our client – left out'
      return [{ key, at: who.at, by: who.by, title: `${w.title} · IPRS ${w.no}`, what, song: home?.key ?? songOfWork(w) }]
    }
    if (key.startsWith('done:')) { const f = fams.get(key.slice(5)); return f ? [{ key, at: who.at, by: who.by, title: f.title, what: 'Saved to the LNV – completed', song: f.key }] : [] }
    if (key.startsWith('e:')) {
      const e = d.edits[key]
      const [, target, field] = key.split(':')
      const f = target.startsWith('r') ? d.families.find((x) => x.rows.some((r) => `r${r.row}` === target)) : null
      const w = target.startsWith('w') ? d.works[target.slice(1)] : null
      return e ? [{ key, at: who.at, by: who.by, title: f?.title ?? w?.title ?? key, what: `${field.replace('_', ' ')} typed: ${e.v.join(' | ') || 'blank'} (${target.startsWith('r') ? `LNV row ${target.slice(1)}` : `IPRS ${target.slice(1)}`})`, song: f?.key ?? (w ? (w.home ?? songOfWork(w)) : '') }] : []
    }
    if (key.startsWith('add:')) {
      const f = d.families.find((x) => x.typed?.some((t) => t.key === key)), t = f?.typed?.find((x) => x.key === key)
      return f && t?.data.split ? [{ key, at: who.at, by: who.by, title: t.data.title, what: `Made from ISRC ${t.data.isrc} of “${f.title}” – ${placeName(t)}`, song: f.key }] : []
    }
    return []
  }).filter((x) => !q || norm(`${x.title} ${x.what}`).includes(norm(q))).sort((a, b) => b.at.localeCompare(a.at))
  return (
    <div className="ir-saved">
      <div className="ir-saved-head"><label className="cs-search"><Search size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a saved answer…" /></label>
        <span className="muted">{n(lines.length)} saved answer{lines.length === 1 ? '' : 's'}, newest first – the app’s sure answers not taken yet are used too, but are not listed here</span></div>
      {!lines.length ? <p className="un-none">Nothing saved yet. Every answer you give is listed here with what it puts into the LNV.</p> : (
        <ul className="ir-saved-list">{lines.map((x) => (
          <li key={x.key}><span className="grow"><b>{x.title}</b><span>{x.what}</span><small className="muted">{whenText(x.at)}{x.by ? ` · by ${x.by}` : ''}</small></span>
            <button type="button" className="btn sm" onClick={() => open(x.song)}>Open<ArrowRight size={13} /></button>
            <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void save([{ key: x.key, data: null, song: x.song, title: x.title, log: { text: `“${x.title}”: taken back` } }], 'Taken back – Undo brings it back')}><Undo2 size={13} />Take back</button></li>))}</ul>
      )}
    </div>
  )
}
