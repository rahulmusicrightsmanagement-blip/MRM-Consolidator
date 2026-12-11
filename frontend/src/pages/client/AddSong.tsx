import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, ChevronRight, CircleCheck, Plus, Search, Trash2, X } from 'lucide-react'
import { Drawer } from '../../components/ui'
import { ApiError, api } from '../../lib/api'
import type { CleanDecisionIn } from '../../lib/api'
import { useClient } from '../../lib/client'
import type { RemarkChoice, ReviewCase, SongForm, Step1, TypedData, TypedSong } from '../../types'
import { n, norm } from './Block'
import { GROUPS, addToSongItems, blankPerson, blankSong, canAddToSong, canNewRow, homeOf, isrcOf, newRowPickItems, picksFor, picksWithIsrc, problems } from './addSongModel'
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
  const [tab, setTab] = useState<'sheet' | 'type'>(edit ? 'type' : 'sheet')
  // the sheet's list: its search and the songs ticked – kept when the tab changes; the typed ISRC can tick one
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<string[]>([])
  const [last, setLast] = useState('')   // what was just added: the popup stays open for more
  const all = useMemo(() => picksFor(f, families, loose, p, gone), [f, families, loose, p, gone])
  const choose = (x: Pick) => { setSel((s) => s.includes(x.key) ? s : [...s, x.key]); setQ(x.isrcs[0] ?? x.title); setTab('sheet') }
  const hits = useCallback((isrc: string) => picksWithIsrc(isrc, all), [all])
  return (
    <Drawer open onClose={close} title={edit ? <>Edit “{edit.data.title}”</> : <>Add a song to “{f.title}”</>}
      subtitle={<span className="muted">{edit ? 'A song you typed: it goes into the LNV as a new row.' : 'Tick the songs from the uploaded sheets – then add them to this song or give each a new row. Or type all its details.'}</span>}>
      <div className="rv-tabs as-tabs" role="tablist" aria-label="How to add the song">
        <button type="button" role="tab" aria-selected={tab === 'sheet'} className={tab === 'sheet' ? 'on' : ''} onClick={() => setTab('sheet')}>{edit ? 'Choose from the sheet instead' : 'Choose from the sheet'}{sel.length > 0 && <b className="as-tab-n">{n(sel.length)}</b>}</button>
        <button type="button" role="tab" aria-selected={tab === 'type'} className={tab === 'type' ? 'on' : ''} onClick={() => setTab('type')}>{edit ? 'Typed details' : 'Type all details'}</button>
      </div>
      {tab === 'sheet' ? <FromSheet f={f} all={all} d={d} q={q} setQ={setQ} sel={sel} setSel={setSel} last={last} setLast={setLast} edit={edit} commit={commit} close={close} done={done} />
        : <TypeSong f={f} edit={edit} hits={hits} choose={choose} commit={commit} act={act} close={close}
          done={(t) => { done(t); if (!edit) { setLast(t); setTab('sheet') } }} />}
    </Drawer>
  )
}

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

function TypeSong({ f, edit, hits, choose, commit, act, close, done }: {
  f: Family; edit?: TypedSong
  /** v2.5.14: the songs of the sheets with this ISRC – the one typed is chosen from there instead */
  hits: (isrc: string) => Pick[]; choose: (x: Pick) => void
  commit: (items: CleanDecisionIn[]) => Promise<boolean>; act: (work: () => Promise<unknown>) => Promise<boolean>
  close: () => void; done: (text: string) => void
}) {
  const { clientId } = useClient()
  const [form, setForm] = useState<SongForm | null>(null)
  const [failed, setFailed] = useState('')
  const [t, setT] = useState<TypedData>(() => {
    if (!edit) return blankSong(homeOf(f)?.answer.song ?? '', f.title)
    const b = blankSong(edit.data.to, edit.data.to_title)
    // (a song typed before v2.5.14 kept its Alternative work name among the other fields)
    const { ALTERNATEWORK: oldAlt = '', ...more } = edit.data.more ?? {}
    return { ...b, ...edit.data, alt_title: edit.data.alt_title || oldAlt, alt_movie: edit.data.alt_movie ?? '', more, links: edit.data.links.length ? edit.data.links : [''],
      people: Object.fromEntries(GROUPS.map((g) => [g.id, edit.data.people[g.id]?.length ? edit.data.people[g.id] : [blankPerson()]])) as TypedData['people'] }
  })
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
  const save = async () => {
    setTried(true)
    if (Object.keys(problems(t)).length) { window.setTimeout(() => document.querySelector('.as-form .bad')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 0); return }
    setBusy(true)
    let fields: Record<string, string> | undefined
    const ok = await commit([]) && await act(() => api.saveSong(clientId, { ...t, isrc: isrcOf(t.isrc) },
      { songs: [{ key: f.id, title: f.title }], text: edit ? `Typed song “${t.title}” corrected` : `Song typed and added: “${t.title}”` }, edit?.key)
      .catch((e) => { if (e instanceof ApiError && e.fields) fields = e.fields; throw e }))
    setBusy(false)
    if (ok) { done(edit ? `“${t.title}” is corrected` : `“${t.title}” is added to “${f.title}” – a new LNV row`); if (edit) close() } else if (fields) setServer(fields)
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
          <legend>{g.label}s {g.must ? <i className="as-req">CAE / IPI required</i> : <i className="as-opt">optional</i>}</legend>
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
      <div className="as-foot"><button type="submit" className="btn primary" disabled={busy}>{busy ? <span className="spinner small" /> : <Check size={15} />}{edit ? 'Save' : 'Add to this song'}</button>
        <button type="button" className="btn ghost" onClick={close}>Cancel</button></div>
    </form>
  )
}
