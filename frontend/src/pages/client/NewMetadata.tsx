import { useEffect, useMemo, useState } from 'react'
import { Ban, Check, CircleCheck, Clock, Link2, Plus, Search, Trash2 } from 'lucide-react'
import { ConfirmDialog, Drawer, Dropdown } from '../../components/ui'
import { api } from '../../lib/api'
import type { SongForm, TypedData, TypedPlace } from '../../types'
import { n, norm } from './Block'
import { Credits, SongTagFields, TAG_COLUMN, useLnvPeople } from './Credits'
import { creditsOf, creditsProblem, lnvPersonOf, peopleOf } from './creditsModel'
import type { Credit } from './creditsModel'
import { GROUPS, blankSong, problems } from './addSongModel'
import { labelOf } from './editModel'
import { useKinds } from './kinds'
import { versionKindOf } from './matchModel'
import { PLACES, applyValues, differing, overlay, webValues } from './splitModel'
import type { SplitSrc } from './splitModel'

export type AlsoSong = { key: string; title: string; note?: string }
const ICON: Record<TypedPlace, typeof Check> = { original: CircleCheck, version: Check, not_ours: Ban, deleted: Trash2, check: Clock }
const CLS: Record<TypedPlace, string> = { original: 'exact', version: 'version', not_ours: 'deleted', deleted: 'deleted', check: '' }

/** v3.6.0: "Create new metadata" – the popup of both stages: the song's details with what the web says of the ISRC,
 *  every field editable, and where the new song goes. Any answer saves it and takes the ISRC out of its old cell. */
export function NewMetadata({ stage, clientId, src, isrc, base, shown, edit, to, toTitle, songs, lists, save, close }: {
  stage: 1 | 2; clientId: number; src: SplitSrc; isrc: string
  /** one made before, opened again: its details as saved */
  edit?: TypedData
  /** the LNV row its details are copied from (none: only what is shown) */
  base: number | null
  /** the values on screen, by field */
  shown: Record<string, string[]>
  to: string; toTitle: string; songs: AlsoSong[]; lists?: Partial<Record<string, string[]>>
  save: (data: TypedData, also: AlsoSong[]) => Promise<boolean>; close: () => void
}) {
  const people = useLnvPeople(clientId, stage)
  const [got, setGot] = useState<{ form: SongForm; song: TypedData; web: Record<string, string[]>; found: boolean; notes: string[] } | null>(null)
  const [failed, setFailed] = useState('')
  const [t, setT] = useState<TypedData | null>(null)
  const [credits, setCredits] = useState<Credit[]>([])
  const [linking, setLinking] = useState(false)
  const [also, setAlso] = useState<AlsoSong[]>([])
  const [q, setQ] = useState('')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const [dirty, setDirty] = useState(false)
  const kinds = useKinds()
  useEffect(() => {
    let live = true
    const getForm = () => stage === 1 ? api.songForm(clientId) : api.iprsSongForm(clientId)
    if (edit) {
      getForm().then((form) => {
        if (!live) return
        const start = { ...blankSong(to, toTitle), ...edit }
        setGot({ form, song: start, web: {}, found: true, notes: [] })
        setT(start)
        setCredits(creditsOf(start.people))
      }).catch((e) => { if (live) setFailed((e as Error).message) })
      return () => { live = false }
    }
    Promise.all([getForm(),
      api.splitStart(clientId, stage, isrc, base, src.kind === 'lnv' ? src.rows : []), api.webSong(isrc).catch(() => null)]).then(([form, s, r]) => {
      if (!live) return
      const blank = blankSong(to, toTitle)
      const song = overlay({ ...blank, ...(s.data ?? {}), isrc, place: '', split: { ...src, isrc } }, shown)
      const web = webValues(r), start = applyValues(song, web)
      setGot({ form, song, web, found: !!r?.found, notes: s.notes })
      setT(start)
      setCredits(creditsOf(start.people))
    }).catch((e) => { if (live) setFailed((e as Error).message) })
    return () => { live = false }
  }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  // a name the LNV knows brings its CAE / IPI and Joshua ID, where the form has none
  const full = useMemo(() => credits.map((c) => {
    if (c.ipi.trim() || !c.name.trim()) return c
    const p = lnvPersonOf(people, c.name)
    return p ? { ...c, ipi: p.ipi, joshua: c.joshua || p.joshua } : c
  }), [credits, people])
  const put = (patch: Partial<TypedData>) => { setDirty(true); setT((x) => x && ({ ...x, ...patch })) }
  const setCr = (fn: (c: Credit[]) => Credit[]) => { setDirty(true); setCredits(() => fn(full)) }
  const use = (fl: string, v: string[]) => {
    const next = applyValues({ ...t!, people: peopleOf(full) }, { [fl]: v })
    setDirty(true)
    setT(next)
    if (fl === 'Singer') setCredits(creditsOf(next.people))
  }
  const data = t && { ...t, people: peopleOf(full) }
  const wrong: Record<string, string> = tried && data && got ? { ...problems(data), ...(creditsProblem(full, got.form.slots) ? { credits: creditsProblem(full, got.form.slots) } : {}) } : {}
  const autoKind = versionKindOf([t?.title ?? ''])
  const kind = t?.kind || autoKind
  const answer = async (place: TypedPlace, links: AlsoSong[] = []) => {
    if (!data || !got || busy) return
    setTried(true)
    if (Object.keys(problems(data)).length || creditsProblem(full, got.form.slots)) { document.querySelector('.nm .drawer-body')?.scrollTo?.({ top: 0 }); return }
    setBusy(true)
    const ok = await save({ ...data, links: data.links.map((x) => x.trim()).filter(Boolean), place, kind: place === 'version' || place === 'check' ? kind : '' }, links)
    setBusy(false)
    if (ok) close()
  }
  const field = (k: 'title' | 'album' | 'alt_title' | 'alt_movie', label: string) => (
    <label className={`as-f ${wrong[k] ? 'bad' : ''}`}><span>{label}{k === 'title' && <i className="as-req"> required</i>}</span>
      <input value={t![k] ?? ''} onChange={(e) => put({ [k]: e.target.value })} aria-label={label} aria-invalid={!!wrong[k]} />{wrong[k] && <small>{wrong[k]}</small>}</label>
  )
  const tagCols = new Set(Object.values(TAG_COLUMN))
  const hits = linking ? songs.filter((x) => !also.some((a) => a.key === x.key) && (!q.trim() || norm(`${x.title} ${x.note ?? ''}`).includes(norm(q)))).slice(0, 30) : []
  const diff = got && data ? differing(data, got.song, got.web) : []
  const crWrong = wrong.credits || GROUPS.map((g) => wrong[g.id]).find(Boolean)
  return (
    <Drawer open onClose={() => { if (dirty) setAsking(true); else close() }} title={edit ? <>Edit “{edit.title}”</> : 'Create new metadata'}
      subtitle={edit ? <span className="muted">Made from ISRC <b className="mono">{isrc}</b> of “{src.title || toTitle}”.</span> : <span className="muted"><b className="mono">{isrc}</b> becomes a song of its own and leaves “{src.title || toTitle}” – {src.had.filter((x) => x !== isrc).join(' | ')} {src.had.length > 2 ? 'stay' : 'stays'} there.</span>}>
      {failed ? <div className="alert bad">{failed}</div> : !got || !t ? <div className="loading"><span className="spinner" />Copying the song’s details and searching the web for {isrc}…</div> : (
        <form className="as-form nm-form" onSubmit={(e) => e.preventDefault()} noValidate>
          {got.notes.map((x) => <p key={x} className="pc-warn">{x}.</p>)}
          {!got.found && <p className="muted">The web has nothing for this ISRC: every detail is the song’s – check the title, album and singers.</p>}
          {diff.length > 0 && (
            <table className="nm-diff" aria-label="Where the web and the song differ">
              <thead><tr><th>Differs</th><th>Web, for this ISRC</th><th>The song it leaves</th></tr></thead>
              <tbody>{diff.map((x) => (
                <tr key={x.fl}><th>{labelOf(x.fl)}</th>{(['web', 'song'] as const).map((k) => (
                  <td key={k}><button type="button" aria-pressed={x.at === k} className={`nm-pick ${x.at === k ? 'on' : ''}`} onClick={() => use(x.fl, x[k])}><i className="keep-radio" aria-hidden />{x[k].join(', ')}</button></td>))}</tr>))}</tbody>
            </table>
          )}
          <div className="as-grid">{field('title', 'Title')}{field('album', 'Album')}
            <label className="as-f"><span>ISRC</span><input className="mono" value={isrc} readOnly aria-label="ISRC" /></label>
            {field('alt_title', 'Alternative work name')}{field('alt_movie', 'Alternate Film / album')}
            <label className="as-f as-f-dd"><span>Kind of version</span><Dropdown className="rv-dd" label="Kind of version" value={kind} onChange={(k) => put({ kind: k })}
              options={(kinds.includes(kind) ? kinds : [...kinds, kind]).map((k) => ({ value: k, label: k, ...(k === autoKind ? { hint: 'What the title says' } : {}) }))} /></label></div>
          <Credits credits={full} set={setCr} people={people} error={crWrong} slots={got.form.slots} />
          <SongTagFields more={t.more} put={(more) => put({ more })} fromStep={lists} has={(k) => got.form.more.some((m) => m.key === k)} />
          <fieldset className={`as-set ${wrong.links ? 'bad' : ''}`}>
            <legend>Song links</legend>
            {(t.links.length ? t.links : ['']).map((u, i, all) => (
              <div key={i} className="as-line"><input value={u} onChange={(e) => put({ links: all.map((x, j) => (j === i ? e.target.value : x)) })} placeholder="https://open.spotify.com/…" aria-label={`Song link ${i + 1}`} />
                {all.length > 1 && <button type="button" className="icon-btn" onClick={() => put({ links: all.filter((_, j) => j !== i) })} aria-label={`Remove link ${i + 1}`}><Trash2 size={15} /></button>}</div>))}
            {wrong.links && <small>{wrong.links}</small>}
            <button type="button" className="rv-text-btn" onClick={() => put({ links: [...t.links, ''] })}><Plus size={14} />Add another link</button>
          </fieldset>
          <fieldset className="as-set"><legend>Other LNV fields</legend>
            <div className="as-grid">{got.form.more.filter((m) => !tagCols.has(m.key)).map((m) => (
              <label key={m.key} className="as-f"><span>{m.label}</span><input value={t.more[m.key] ?? ''} onChange={(e) => put({ more: { ...t.more, [m.key]: e.target.value } })} aria-label={m.label} /></label>))}</div>
          </fieldset>
          <div className="nm-foot">
            {Object.keys(wrong).length > 0 && <p className="as-wrong" role="alert">{Object.values(wrong).join(' · ')}</p>}
            {linking && (
              <div className="nm-also">
                <b>Which other songs is it a version of?</b>
                {also.length > 0 && <div className="nm-chips">{also.map((x) => <button key={x.key} type="button" className="vo-chip" title="Take away" onClick={() => setAlso((a) => a.filter((y) => y.key !== x.key))}><b>{x.title}</b><Trash2 size={12} /></button>)}</div>}
                <label className="cs-search"><Search size={15} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a song: title, film…" aria-label="Search a song" /></label>
                <div className="nm-hits">{hits.map((x) => <button key={x.key} type="button" className="fam-menu-item" onClick={() => setAlso((a) => [...a, x])}><Plus size={14} /><span><b>{x.title}</b>{x.note && <small>{x.note}</small>}</span></button>)}
                  {!hits.length && <p className="cv-none">No song like that.</p>}</div>
                <button type="button" className="btn primary" disabled={busy || !also.length} onClick={() => void answer('version', also)}><Link2 size={14} />Save as an Other version of “{toTitle}”{also.length ? ` and ${n(also.length)} more` : ''}</button>
              </div>
            )}
            <b className="nm-q">Where does it go?{edit && <small className="muted"> – the lit one keeps it there and saves the changes</small>}</b>
            <div className="cls-btns" role="group" aria-label="Where the new song goes">
              {PLACES.flatMap((x) => {
                const Icon = ICON[x.id]
                const b = <button key={x.id} type="button" className={`cls-btn ${CLS[x.id]} nm-${x.id} ${edit?.place === x.id ? 'on' : ''}`} disabled={busy} title={x.hint} onClick={() => void answer(x.id)}><Icon size={14} />{x.label}</button>
                return x.id !== 'version' ? [b] : [b, <button key="also" type="button" className={`cls-btn nm-link ${linking ? 'on' : ''}`} aria-expanded={linking} disabled={busy} title="An Other version of this song and of other songs too" onClick={() => setLinking(!linking)}><Link2 size={14} />Also a version of</button>]
              })}
              {busy && <span className="spinner small-dark" />}
            </div>
          </div>
        </form>
      )}
      <ConfirmDialog open={asking} title="Leave without saving?" confirmLabel="Leave it" onCancel={() => setAsking(false)} onConfirm={() => { setAsking(false); close() }}>
        <p>{edit ? 'What is changed here is not saved yet.' : `The new song is not saved: ${isrc} stays where it is.`}</p>
      </ConfirmDialog>
    </Drawer>
  )
}
