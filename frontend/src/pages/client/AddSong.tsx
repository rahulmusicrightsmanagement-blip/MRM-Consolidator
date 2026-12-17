import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, ChevronRight, CircleCheck, Clock, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { Drawer, UnsavedDialog } from '../../components/ui'
import { dropDraft, keepDraft, readDraft, useUnsaved } from '../../lib/unsaved'
import { addKind, useKinds } from './kinds'
import { versionKindOf } from './matchModel'
import { ApiError, api } from '../../lib/api'
import type { CleanDecisionIn } from '../../lib/api'
import { useClient } from '../../lib/client'
import type { RemarkChoice, ReviewCase, SongForm, Step1, TypedData, TypedSong } from '../../types'
import { n, norm } from './Block'
import { GROUPS, addToSongItems, blankPerson, blankSong, canAddToSong, canNewRow, homeOf, isrcOf, newRowPickItems, picksFor, picksWithIsrc, problems, typedBy, typedKind, typedPlace } from './addSongModel'
import type { Pick } from './addSongModel'
import type { Family, Pending } from './Families'
import { RemarkPick } from './MapTo'
import { remarkItems, remarkOf } from './remarkModel'
import { value } from './CaseParts'
import { originalGroupOf } from './linkModel'

/** Add a song to the song on screen: chosen from the sheets – an exact or possible match of another song, a song not
 *  in the LNV, a song sent to a new row or deleted, or one of this song's own (v2.5.14) – or typed, with every field
 *  the client's LNV has. edit: a song typed earlier, to correct – or to swap for the sheet's song with its ISRC.
 *  v2.5.16: several songs ticked at once – "Add to <song>" puts them on its To check list, "Create new row" makes each
 *  song Not in the LNV a row of its own; the popup stays open for more. */
export function AddSong({ f, families, loose, gone = [], d, p, edit, commit, act, close, done }: {
  f: Family; families: Family[]; loose: ReviewCase[]
  /** v2.5.14: the songs sent to a new row and the deleted songs – they can be chosen too */
  gone?: ReviewCase[]
  d: Step1; p: Pending; edit?: TypedSong
  commit: (items: CleanDecisionIn[]) => Promise<boolean>; act: (work: () => Promise<unknown>) => Promise<boolean>
  close: () => void; done: (text: string) => void
}) {
  // v2.5.17: a song typed into this one can be corrected from here too – its Save or Cancel comes back here (the popup
  // it was opened from), not to the page. Opened to correct one (edit), it closes when done.
  const [editing, setEditing] = useState<TypedSong | null>(edit ?? null)
  const outside = !!edit
  const [tab, setTab] = useState<'sheet' | 'type'>(edit ? 'type' : 'sheet')
  // the sheet's list: its search and the songs ticked – kept when the tab changes; the typed ISRC can tick one
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<string[]>([])
  const [last, setLast] = useState('')   // what was just added: the popup stays open for more
  const all = useMemo(() => picksFor(f, families, loose, p, gone), [f, families, loose, p, gone])
  const choose = (x: Pick) => { setSel((s) => s.includes(x.key) ? s : [...s, x.key]); setQ(x.isrcs[0] ?? x.title); setTab('sheet') }
  const hits = useCallback((isrc: string) => picksWithIsrc(isrc, all), [all])
  // the form being typed: changes not saved are asked about before it is left (Save · Discard · Stay)
  const typing = useRef<Typing | null>(null)
  const [asking, setAsking] = useState<'close' | 'back' | null>(null)
  const back = () => { setEditing(null); setTab('sheet') }
  /** Done with the form (saved, cancelled, discarded): back to the list – or closed, when it was opened for it. */
  const finish = () => { if (outside) close(); else back() }
  const tryClose = () => { if (tab === 'type' && typing.current?.dirty) setAsking('close'); else close() }
  const tryBack = () => { if (typing.current?.dirty) setAsking('back'); else finish() }
  const go = (how: 'close' | 'back') => { setAsking(null); if (how === 'close') close(); else finish() }
  // Esc / ✕ / a click outside: a song being corrected from the list goes back to the list; else the popup closes
  const onClose = editing && !outside ? tryBack : tryClose
  return (
    <Drawer open onClose={onClose} title={editing ? <>Edit “{editing.data.title}”</> : <>Add a song to “{f.title}”</>}
      actions={editing && !outside ? <button type="button" className="btn sm ghost" onClick={tryBack} title="Back to Add a song (Esc)"><ArrowLeft size={14} />Back to the list</button> : undefined}
      subtitle={<span className="muted">{editing ? `Added by ${typedBy(editing)} – ${typedPlace(editing) === 'original' ? 'the song’s Original' : `an Other version (${typedKind(editing)})`}. A change shows in Original / Other version and in Added by you.` : 'Tick the songs from the uploaded sheets – then add them to this song or give each a new row. Or type all its details.'}</span>}>
      <div className="rv-tabs as-tabs" role="tablist" aria-label="How to add the song">
        <button type="button" role="tab" aria-selected={tab === 'sheet'} className={tab === 'sheet' ? 'on' : ''} onClick={() => setTab('sheet')}>{editing ? 'Choose from the sheet instead' : 'Choose from the sheet'}{sel.length > 0 && <b className="as-tab-n">{n(sel.length)}</b>}</button>
        <button type="button" role="tab" aria-selected={tab === 'type'} className={tab === 'type' ? 'on' : ''} onClick={() => setTab('type')}>{editing ? 'Typed details' : 'Type all details'}</button>
      </div>
      {/* v2.5.17: the songs typed into this one – corrected from here, back here when saved or cancelled */}
      {tab === 'sheet' && !editing && f.typed.length > 0 && (
        <div className="as-typed" aria-label="Songs added by typing">
          <b>Typed into “{f.title}”</b>
          {f.typed.map((t) => (
            <span key={t.key} className="as-typed-i">
              <span className={`ty-place ${typedPlace(t)}`}>{typedPlace(t) === 'original' ? 'Original' : `Other version · ${typedKind(t)}`}</span>
              <b>{t.data.title}</b><small className="muted">added by {typedBy(t)}</small>
              <button type="button" className="rv-text-btn" onClick={() => { setEditing(t); setTab('type') }} title="Correct it – Save or Cancel comes back here"><Pencil size={13} />Edit</button>
            </span>))}
        </div>
      )}
      {tab === 'sheet' ? <FromSheet f={f} all={all} d={d} q={q} setQ={setQ} sel={sel} setSel={setSel} last={last} setLast={setLast} edit={editing ?? undefined} commit={commit} close={finish} done={done} />
        : <TypeSong key={editing?.key ?? 'new'} f={f} d={d} edit={editing ?? undefined} hits={hits} choose={choose} commit={commit} act={act} typing={typing} cancel={tryBack}
          done={(t) => { done(t); if (editing) finish(); else { setLast(t); setTab('sheet') } }} />}
      <UnsavedDialog open={!!asking} title={editing ? `Save the changes to “${editing.data.title}”?` : 'Save the song you typed?'}
        saveLabel={editing ? 'Save' : 'Add the song'} leaveLabel="Discard"
        onStay={() => setAsking(null)}
        onLeave={() => { typing.current?.discard(); go(asking ?? 'back') }}
        onSave={async () => { const how = asking ?? 'back'; if (await typing.current?.save()) go(how); else setAsking(null) }}>
        <p>{editing ? 'What you changed is not saved yet.' : 'The song you are typing is not added yet.'} Save it, discard it, or stay to go on typing.</p>
      </UnsavedDialog>
    </Drawer>
  )
}

/** v2.5.17: the form being typed, as the popup sees it – changed since it opened, saved, thrown away. */
type Typing = { dirty: boolean; save: () => Promise<boolean>; discard: () => void }

const KINDS = [['all', 'All'], ['here', 'In this song'], ['exact', 'Exact match'], ['possible', 'Possible match'], ['new', 'Not in the LNV'], ['gone', 'New row · Deleted']] as const
type KindFilter = (typeof KINDS)[number][0]
const inKind = (x: Pick, k: KindFilter) => k === 'all' || x.kind === k || (k === 'gone' && (x.kind === 'newrow' || x.kind === 'deleted'))
const songs = (k: number) => `${n(k)} song${k === 1 ? '' : 's'}`

/** A pick's tag: where the song stands now. */
export const PickTag = ({ x }: { x: Pick }) => <span className={`mp-match ${x.kind}`}>{x.kind === 'exact' ? 'Exact' : x.kind === 'possible' ? 'Possible'
  : x.kind === 'here' ? `In this song · ${x.where}` : x.kind === 'newrow' ? 'New row' : x.kind === 'deleted' ? 'Deleted' : 'Not in the LNV'}</span>

function FromSheet({ f, all, d, q, setQ, sel, setSel, last, setLast, edit, commit, close, done }: {
  f: Family; all: Pick[]; d: Step1; q: string; setQ: (q: string) => void; sel: string[]; setSel: (fn: (s: string[]) => string[]) => void
  last: string; setLast: (t: string) => void
  /** a typed song being corrected: the sheet's song takes its place (the typed one is removed) */
  edit?: TypedSong
  commit: (items: CleanDecisionIn[]) => Promise<boolean>; close: () => void; done: (text: string) => void
}) {
  const [kind, setKind] = useState<KindFilter>('all')
  const [remark, setRemark] = useState<RemarkChoice | null | undefined>(undefined)   // the songs not in the LNV: why they are mapped
  const [busy, setBusy] = useState(false)
  const found = useMemo(() => {
    const s = norm(q)
    return all.filter((x) => inKind(x, kind) && (!s || norm(`${x.title} ${x.from} ${x.c.title} ${x.film} ${x.writers} ${x.isrcs.join(' ')} ${x.rows.join(' ')} ${x.where ?? ''}`).includes(s)))
  }, [all, q, kind])
  const byKey = useMemo(() => new Map(all.map((x) => [x.key, x])), [all])
  // (a song added since is no longer the same pick: it drops out of the ticks)
  const chosen = sel.map((k) => byKey.get(k)).filter((x): x is Pick => !!x && (canAddToSong(x) || canNewRow(x)))
  const flip = (x: Pick) => setSel((s) => s.includes(x.key) ? s.filter((k) => k !== x.key) : [...s, x.key])
  const toSong = chosen.filter(canAddToSong), toRow = chosen.filter(canNewRow)
  const newOnes = chosen.filter((x) => x.kind === 'new')
  const home = homeOf(f)
  const orig = originalGroupOf(f)
  const origName = orig ? value(orig.lnv.fields.Title) || f.title : f.title
  const remarkRecs = newOnes.flatMap((x) => x.c.muso.filter((r) => r.in))
  const run = async (how: 'song' | 'row') => {
    const ones = how === 'song' ? toSong : toRow
    if (!ones.length) return
    setBusy(true)
    const items = how === 'song' ? addToSongItems(ones, f, d) : newRowPickItems(ones, d)
    const ok = await commit([...items, ...(remark !== undefined && remarkRecs.length ? remarkItems(remarkRecs, remark) : []),
      ...(edit ? [{ key: edit.key, choice: null }] : [])])
    setBusy(false)
    if (!ok) return
    const names = ones.slice(0, 3).map((x) => `“${x.title}”`).join(', ') + (ones.length > 3 ? ` and ${n(ones.length - 3)} more` : '')
    const text = how === 'song' ? `${names} added to “${f.title}” – to check there: Original, Other version or New row`
      : `${names} ${ones.length > 1 ? 'each get' : 'gets'} a new row of ${ones.length > 1 ? 'their' : 'its'} own (New row)`
    done(`${text}${edit ? ` – the typed “${edit.data.title}” is removed` : ''}`)
    setSel(() => [])
    setRemark(undefined)
    setLast(text)
    if (edit) close()   // (the typed song is gone: nothing left to edit)
  }
  return (
    <div className="mp as-multi">
      {last && <p className="as-done" role="status"><CircleCheck size={16} /><span>{last}. Tick more, or close.</span><button type="button" className="sm-nav" onClick={() => setLast('')} aria-label="Hide"><X size={14} /></button></p>}
      <label className="cs-search mp-search"><Search size={17} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a title, film, writer, ISRC or LNV row…" /></label>
      <div className="as-kinds" role="group" aria-label="From where">{KINDS.map(([id, label]) => (
        <button key={id} type="button" className={kind === id ? 'on' : ''} aria-pressed={kind === id} onClick={() => setKind(id)}>{label}<b>{n(all.filter((x) => inKind(x, id)).length)}</b></button>))}</div>
      <p className="muted mp-count">{songs(found.length)}{found.length > 100 ? ' (first 100 – type to narrow)' : ''}</p>
      <div className="mp-list">
        {!found.length && <p className="cv-none">Nothing matches. Try fewer words – or type the song’s details.</p>}
        {found.slice(0, 100).map((x) => {
          const can = canAddToSong(x) || canNewRow(x), on = sel.includes(x.key) && can
          return (
            <label key={x.key} className={`mp-item as-pick ${on ? 'on' : ''} ${can ? '' : 'off'}`} title={can ? undefined : `In “${f.title}” already – ${x.where}`}>
              <input type="checkbox" checked={on} disabled={!can} onChange={() => flip(x)} aria-label={`Tick “${x.title}”`} />
              <PickTag x={x} />{x.rows.length > 0 && <span className="cv-badge lnv">LNV row {x.rows.join(', ')}</span>}
              <span className="grow mp-text"><b>{x.title}</b><small className="muted">{[x.kind !== 'here' && norm(x.from) !== norm(x.title) && `In “${x.from}”`, x.film, x.writers].filter(Boolean).join(' · ')}</small>
                {x.isrcs[0] && <small className="mp-isrc mono">ISRC {x.isrcs.find((i) => norm(q).length >= 4 && norm(i).includes(norm(q))) ?? x.isrcs[0]}{x.isrcs.length > 1 ? ` +${x.isrcs.length - 1}` : ''}</small>}</span>
              {x.checked && x.kind !== 'newrow' && x.kind !== 'deleted' && x.kind !== 'here' && <span className="as-checked"><Check size={13} />Checked</span>}
            </label>)
        })}
      </div>
      {/* the songs ticked and what to do with them – one click for all */}
      <div className="as-bar">
        <div className="as-bar-sel">
          {chosen.length ? <><b>{songs(chosen.length)} ticked</b>{chosen.slice(0, 6).map((x) => (
            <button key={x.key} type="button" className="vo-chip" onClick={() => flip(x)} title="Untick"><b>{x.title}</b><X size={13} /></button>))}
            {chosen.length > 6 && <span className="muted">+{n(chosen.length - 6)}</span>}
            <button type="button" className="rv-text-btn" onClick={() => setSel(() => [])}>Clear</button></>
            : <span className="muted">Tick one or more songs above.</span>}
        </div>
        {newOnes.length > 0 && <div className="rm-line"><b>Remark</b><RemarkPick d={d} now={remark === undefined ? remarkOf(d, remarkRecs) : remark} pick={setRemark} /></div>}
        <div className="as-bar-btns">
          <button type="button" className="btn primary as-big" disabled={busy || !toSong.length || !home} onClick={() => void run('song')}
            title={!home ? 'No song can be added here: every recording of this name was mapped from another song' : 'Each goes to this song’s To check list – there mark it Original, Other version or New row'}>
            {busy ? <span className="spinner small" /> : <Plus size={15} />}<span><b>Add to “{f.title}”{toSong.length && toSong.length !== chosen.length ? ` (${n(toSong.length)})` : ''}</b>
              <small>Original: {origName}{orig ? ` · LNV row ${orig.rows[0]}` : ''} – to check there</small></span></button>
          <button type="button" className="btn as-big" disabled={busy || !toRow.length} onClick={() => void run('row')}
            title="Each song Not in the LNV (or deleted) gets a row of its own in the LNV – New row">
            <Plus size={15} /><span><b>Create new row{toRow.length && toRow.length !== chosen.length ? ` (${n(toRow.length)})` : ''}</b>
              <small>{chosen.length && !toRow.length ? 'Only for songs Not in the LNV or deleted' : 'Each its own song in the LNV'}</small></span></button>
        </div>
        {!home && <p className="cv-none">No song can be added here: every recording of this name was mapped from another song.</p>}
      </div>
    </div>
  )
}

function TypeSong({ f, d, edit, hits, choose, commit, act, cancel, done, typing }: {
  f: Family; d: Step1; edit?: TypedSong
  /** v2.5.14: the songs of the sheets with this ISRC – the one typed is chosen from there instead */
  hits: (isrc: string) => Pick[]; choose: (x: Pick) => void
  commit: (items: CleanDecisionIn[]) => Promise<boolean>; act: (work: () => Promise<unknown>) => Promise<boolean>
  /** Cancel: back to where it was opened from (asked first when something is typed) */
  cancel: () => void; done: (text: string) => void
  /** v2.5.17: the form as the popup sees it – to ask before it is left */
  typing: { current: Typing | null }
}) {
  const { clientId } = useClient()
  const [form, setForm] = useState<SongForm | null>(null)
  const [failed, setFailed] = useState('')
  const [start] = useState<TypedData>(() => {
    if (!edit) return blankSong(homeOf(f)?.answer.song ?? '', f.title)
    const b = blankSong(edit.data.to, edit.data.to_title)
    // (a song typed before v2.5.14 kept its Alternative work name among the other fields)
    const { ALTERNATEWORK: oldAlt = '', ...more } = edit.data.more ?? {}
    return { ...b, ...edit.data, alt_title: edit.data.alt_title || oldAlt, alt_movie: edit.data.alt_movie ?? '', more, links: edit.data.links.length ? edit.data.links : [''],
      // (a song typed before v2.5.17: an Other version, as it was written)
      place: typedPlace(edit), kind: edit.data.kind ?? '',
      people: Object.fromEntries(GROUPS.map((g) => [g.id, edit.data.people[g.id]?.length ? edit.data.people[g.id] : [blankPerson()]])) as TypedData['people'] }
  })
  // v2.5.17: what was typed is kept in this browser for 24 hours until it is saved – a tab changed, the popup or the
  // window closed by mistake: it is back when the form opens again
  const draftId = `typed:${clientId}:${f.id}:${edit?.key ?? 'new'}`
  const [kept, setKept] = useState(() => readDraft<TypedData>(draftId))
  const [t, setT] = useState<TypedData>(() => kept?.data ?? start)
  const [saved, setSaved] = useState(false)
  const dirty = !saved && JSON.stringify(t) !== JSON.stringify(start)
  useEffect(() => { if (dirty) keepDraft(draftId, `the song “${t.title || 'with no title yet'}” being typed`, t); else dropDraft(draftId) }, [t, dirty])   // eslint-disable-line react-hooks/exhaustive-deps
  const kinds = useKinds(d.version_kinds)
  const [newKind, setNewKind] = useState('')
  const [tried, setTried] = useState(false)
  const [server, setServer] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  useEffect(() => { api.songForm(clientId).then(setForm).catch((e) => setFailed((e as Error).message)) }, [clientId])
  const wrong = { ...(tried ? problems(t) : {}), ...server }
  const put = (patch: Partial<TypedData>) => { setServer({}); setT((x) => ({ ...x, ...patch })) }
  const person = (g: keyof TypedData['people'], i: number, patch: object) => put({ people: { ...t.people, [g]: t.people[g].map((x, j) => (j === i ? { ...x, ...patch } : x)) } })
  /** A name the IPI / CAE list knows brings its number. */
  const lookup = async (g: keyof TypedData['people'], i: number) => {
    const x = t.people[g][i]
    if (!x.name.trim() || x.ipi.trim()) return
    const hit = await api.ipiLookup(x.name.trim()).catch(() => null)
    if (hit?.ipi) setT((y) => ({ ...y, people: { ...y.people, [g]: y.people[g].map((z, j) => (j === i && !z.ipi.trim() && z.name.trim() === x.name.trim() ? { ...z, ipi: hit.ipi } : z)) } }))
  }
  // where it goes: the song's Original – merged into its row – or an Other version of it, a row of its own
  const autoKind = versionKindOf([t.title])
  const origRow = f.exact[0]?.rows[0]
  const origSolo = (f.solos ?? []).find((x) => x.cls === 'exact')
  const origNote = origRow != null ? `Merged into the Original, LNV row ${origRow} – its title goes into the Alternative work name, its ISRC into the ISRC cell`
    : origSolo ? `Merged into the Original’s new row (“${value(origSolo.r.fields.Title)}”) – its title in the Alternative work name, its ISRC in the ISRC cell`
      : 'No Original yet – it becomes the song’s row (a new row in the LNV)'
  const placeText = (x: TypedData) => x.place === 'original' ? 'Original' : `Other version · ${x.kind || versionKindOf([x.title])}`
  const save = async (): Promise<boolean> => {
    setTried(true)
    if (Object.keys(problems(t)).length) { window.setTimeout(() => document.querySelector('.as-form .bad')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 0); return false }
    setBusy(true)
    let fields: Record<string, string> | undefined
    const data = { ...t, isrc: isrcOf(t.isrc), kind: t.place === 'version' ? t.kind || autoKind : '' }
    const ok = await commit([]) && await act(() => api.saveSong(clientId, data,
      { songs: [{ key: f.id, title: f.title }], text: edit ? `Typed song “${t.title}” corrected` : `Song typed and added: “${t.title}” – ${placeText(data)}` }, edit?.key, d.rev)
      .catch((e) => { if (e instanceof ApiError && e.fields) fields = e.fields; throw e }))
    setBusy(false)
    if (ok) {
      setSaved(true)
      dropDraft(draftId)
      done(edit ? `“${t.title}” is corrected – ${placeText(data)}` : `“${t.title}” is added to “${f.title}” – ${data.place === 'original' ? 'Original (merged into its row)' : `Other version · ${data.kind}, a new LNV row`}`)
    } else if (fields) setServer(fields)
    return ok
  }
  typing.current = { dirty, save, discard: () => { dropDraft(draftId); setSaved(true) } }
  useEffect(() => () => { typing.current = null }, [])   // (another tab: the form is not on screen – its draft is kept)
  // v2.5.17: leaving the page while it is typed asks too (the window: the browser asks)
  useUnsaved({ label: edit ? `Changes to the typed song “${edit.data.title}”` : `The song “${t.title || 'with no title yet'}” being typed`, count: dirty ? 1 : 0,
    save, discard: () => { dropDraft(draftId); setSaved(true) } })
  const addKindNow = async () => {
    const name = newKind.trim()
    if (!name) return
    try { const k = await addKind(name, kinds); put({ place: 'version', kind: k }); setNewKind('') } catch (e) { setServer({ place: (e as Error).message }) }
  }
  const field = (k: 'title' | 'album' | 'isrc' | 'alt_title' | 'alt_movie', label: string, ph: string, must = true) => (
    <label className={`as-f ${wrong[k] ? 'bad' : ''}`}><span>{label} {must ? <i className="as-req">required</i> : <i className="as-opt">optional</i>}</span>
      <input value={t[k] ?? ''} onChange={(e) => put({ [k]: e.target.value })} placeholder={ph} aria-label={label} aria-invalid={!!wrong[k]} />{wrong[k] && <small>{wrong[k]}</small>}</label>
  )
  // v2.5.14: an ISRC the sheets have already – the song is there: choose it rather than type it again
  const isrcHits = useMemo(() => hits(t.isrc), [hits, t.isrc])
  if (failed) return <div className="alert bad">{failed}</div>
  if (!form) return <div className="loading"><span className="spinner" />Reading the LNV’s fields…</div>
  return (
    <form className="as-form" onSubmit={(e) => { e.preventDefault(); void save() }} noValidate>
      <div className="as-grid">{field('title', 'Title', 'Song title')}{field('album', 'Album', 'Film / album')}{field('isrc', 'ISRC', 'INH100510220 | INH100510221')}
        {field('alt_title', 'Alternative work name', 'Another name of the song (A | B for several)', false)}{field('alt_movie', 'Alternate Film / album', 'Another film / album name', false)}</div>
      {isrcHits.length > 0 && (
        <div className="as-isrc-hit" role="status">
          <b>{isrcHits.length > 1 ? `${n(isrcHits.length)} songs of the sheets have this ISRC` : 'The sheets have this ISRC'} – choose {isrcHits.length > 1 ? 'one' : 'it'} rather than typing it:</b>
          {isrcHits.slice(0, 5).map((x) => (
            <button key={x.key} type="button" className="mp-item" onClick={() => choose(x)}>
              <PickTag x={x} />{x.rows.length > 0 && <span className="cv-badge lnv">LNV row {x.rows.join(', ')}</span>}
              <span className="grow mp-text"><b>{x.title}</b><small className="muted">{[x.kind !== 'here' && norm(x.from) !== norm(x.title) && `In “${x.from}”`, x.film].filter(Boolean).join(' · ')}</small></span>
              <span className="as-choose">Choose it<ChevronRight size={15} /></span>
            </button>))}
        </div>
      )}
      {kept && JSON.stringify(kept.data) !== JSON.stringify(start) && (
        <p className="as-kept" role="status"><Clock size={15} /><span>What you typed before is back ({new Date(kept.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}) – kept in this browser for 24 hours until it is saved.</span>
          <button type="button" className="rv-text-btn" onClick={() => { setKept(null); setT(start) }}>Start again</button></p>
      )}
      {/* v2.5.17: where it goes – asked: the song's Original, or an Other version of it (and what kind) */}
      <fieldset className={`as-set as-place ${wrong.place ? 'bad' : ''}`}>
        <legend>Where does it go? <i className="as-req">required</i></legend>
        <div className="as-place-opts" role="radiogroup" aria-label="Where the song goes">
          <button type="button" role="radio" aria-checked={t.place === 'original'} className={`as-place-o ${t.place === 'original' ? 'on' : ''}`} onClick={() => put({ place: 'original', kind: '' })}>
            <i className="keep-radio" aria-hidden /><span><b>Original</b><small>The song itself. {origNote}.</small></span></button>
          <button type="button" role="radio" aria-checked={t.place === 'version'} className={`as-place-o ${t.place === 'version' ? 'on' : ''}`} onClick={() => put({ place: 'version', kind: t.kind || autoKind })}>
            <i className="keep-radio" aria-hidden /><span><b>Other version</b><small>A remix, lofi, unplugged … – a row of its own in the LNV, under the song’s Original.</small></span></button>
        </div>
        {t.place === 'version' && (
          <div className="as-kind">
            <span className="as-kind-q">What kind of version is it?</span>
            <div className="kind-grid" role="radiogroup" aria-label="Kinds of version">
              {(t.kind && !kinds.includes(t.kind) ? [...kinds, t.kind] : kinds).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={(t.kind || autoKind) === k} className={`kind-o ${(t.kind || autoKind) === k ? 'on' : ''}`} onClick={() => put({ kind: k })}>
                  <i className="keep-radio" aria-hidden /><span>{k}{k === autoKind && <small>from the title</small>}</span></button>))}
            </div>
            <div className="kind-add">
              <input value={newKind} maxLength={60} onChange={(e) => setNewKind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addKindNow() } }}
                placeholder="Another kind – type it (for every user)" aria-label="A new kind of version" />
              <button type="button" className="btn sm" disabled={!newKind.trim()} onClick={() => void addKindNow()}><Plus size={14} />Add</button>
            </div>
          </div>
        )}
        {wrong.place && <small>{wrong.place}</small>}
      </fieldset>
      <fieldset className={`as-set ${wrong.links ? 'bad' : ''}`}>
        <legend>Song links <i className="as-req">required</i></legend>
        {t.links.map((u, i) => (
          <div key={i} className="as-line"><input value={u} onChange={(e) => put({ links: t.links.map((x, j) => (j === i ? e.target.value : x)) })} placeholder="https://open.spotify.com/… or any other platform" aria-label={`Song link ${i + 1}`} />
            {t.links.length > 1 && <button type="button" className="icon-btn" onClick={() => put({ links: t.links.filter((_, j) => j !== i) })} aria-label={`Remove link ${i + 1}`}><Trash2 size={15} /></button>}</div>
        ))}
        {wrong.links && <small>{wrong.links}</small>}
        <button type="button" className="rv-text-btn" onClick={() => put({ links: [...t.links, ''] })}><Plus size={14} />Add another link</button>
      </fieldset>
      {GROUPS.map((g) => (
        <fieldset key={g.id} className={`as-set ${wrong[g.id] ? 'bad' : ''}`}>
          <legend>{g.label}s {g.must ? <i className="as-opt">a composer or lyricist needed · CAE / IPI optional</i> : <i className="as-opt">optional</i>}</legend>
          {t.people[g.id].map((x, i) => (
            <div key={i} className="as-line as-person">
              <input className="as-name" value={x.name} onChange={(e) => person(g.id, i, { name: e.target.value })} onBlur={() => void lookup(g.id, i)} placeholder={`${g.label} name`} aria-label={`${g.label} ${i + 1} name`} />
              <input className="mono" value={x.ipi} onChange={(e) => person(g.id, i, { ipi: e.target.value })} placeholder="CAE / IPI" aria-label={`${g.label} ${i + 1} CAE / IPI`} />
              <input value={x.joshua ?? ''} onChange={(e) => person(g.id, i, { joshua: e.target.value })} placeholder="Joshua ID" aria-label={`${g.label} ${i + 1} Joshua ID`} />
              <input value={x.perf ?? ''} onChange={(e) => person(g.id, i, { perf: e.target.value })} placeholder="Perf. %" aria-label={`${g.label} ${i + 1} performance share`} inputMode="decimal" />
              <input value={x.mech ?? ''} onChange={(e) => person(g.id, i, { mech: e.target.value })} placeholder="Mech. %" aria-label={`${g.label} ${i + 1} mechanical share`} inputMode="decimal" />
              <button type="button" className="icon-btn" disabled={t.people[g.id].length < 2} onClick={() => put({ people: { ...t.people, [g.id]: t.people[g.id].filter((_, j) => j !== i) } })} aria-label={`Remove ${g.label.toLowerCase()} ${i + 1}`}><Trash2 size={15} /></button>
            </div>
          ))}
          {wrong[g.id] && <small>{wrong[g.id]}</small>}
          {t.people[g.id].length < (form.slots[g.id] ?? 1) && <button type="button" className="rv-text-btn" onClick={() => put({ people: { ...t.people, [g.id]: [...t.people[g.id], blankPerson()] } })}><Plus size={14} />Add another {g.label.toLowerCase()}</button>}
        </fieldset>
      ))}
      <details className="as-more"><summary>Every other LNV field ({n(form.more.length)})</summary>
        <div className="as-grid">{form.more.map((m) => (
          <label key={m.key} className="as-f"><span>{m.label}</span><input value={t.more[m.key] ?? ''} onChange={(e) => put({ more: { ...t.more, [m.key]: e.target.value } })} aria-label={m.label} /></label>))}</div>
      </details>
      {Object.keys(wrong).length > 0 && <p className="as-wrong" role="alert">{n(Object.keys(wrong).length)} field{Object.keys(wrong).length > 1 ? 's need' : ' needs'} a look: {Object.values(wrong).join(' · ')}</p>}
      <div className="as-foot"><button type="submit" className="btn primary" disabled={busy}>{busy ? <span className="spinner small" /> : <Check size={15} />}{edit ? 'Save' : t.place ? `Add to this song · ${placeText(t)}` : 'Add to this song'}</button>
        <button type="button" className="btn ghost" onClick={cancel} title={edit ? 'Back without saving' : 'Back to Choose from the sheet'}>Cancel</button></div>
    </form>
  )
}
