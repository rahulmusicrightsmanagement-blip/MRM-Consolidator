import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, Check, CheckCheck, ChevronDown, ChevronRight, Copy, Eye, ListChecks, Pencil, RotateCcw, Save, TriangleAlert, Undo2, X } from 'lucide-react'
import { ConfirmDialog, Dropdown, onBackdrop, usePopup } from '../../components/ui'
import { SONG_TAGS } from '../../lib/songTags'
import type { SongTag } from '../../lib/songTags'
import { n } from './Block'
import { EditBox, NAME_FIELDS } from './EditParts'
import { TagPick } from './TagPick'
import { labelOf, mustOf, typedText, typedValue } from './editModel'
import { addSongValue, useSongLists } from './songLists'
import { BULK_FIELDS, OWN_FIELDS, albumPlan, destKey, planSize, quickPick } from './albumModel'
import type { AlbumChange, AlbumPlan, CopySong, Quick } from './albumModel'
import type { CopyCol } from './copyModel'

const isTag = (f: string): f is SongTag => (SONG_TAGS as readonly string[]).includes(f)
const plural = (k: number, one: string) => `${n(k)} ${one}${k === 1 ? '' : 's'}`
const QUICK: [Quick, string, string][] = [['all', 'All songs', 'Every song of the album, with all its versions'], ['original', 'Original only', 'Only the Original of each song'],
  ['versions', 'All versions', 'Every version of the songs already ticked'], ['custom', 'Custom', 'Tick songs and versions one by one']]
const ROWS_SHOWN = 300

/** v3.9.3: what was picked when the popup was closed without saving – it opens there again (this browser tab only). */
type Kept = { songId: string; colKey: string; byHand: boolean; picked: string[]; typed: Record<string, string[]>; dest: string[]; quick: Quick; shut: string[]; off: string[]; blanks: boolean; wide: boolean }
const readKept = (key: string): Kept | null => {
  try {
    const x = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Kept | null
    return x && [x.picked, x.dest, x.shut, x.off].every(Array.isArray) && x.typed && typeof x.typed === 'object' ? x : null
  } catch { return null }
}
const dropKept = (key: string) => { try { sessionStorage.removeItem(key) } catch { /* private mode */ } }

/** A version's name in the lists: Original, Remix … and where it is. */
const nameOf = (c: CopyCol) => (c.orig ? 'Original' : c.kind || c.label)
const whereOf = (c: CopyCol) => (c.tone === 'typed' ? c.label : c.label === nameOf(c) ? '' : c.label)

/** v3.9.0 – details across the songs of one album, on one screen: on the left what is copied – one version of one song and
 *  the fields ticked; Bulk edit asks for the song first (v3.9.2), then each value can be changed – or all of them typed; in the middle the songs and versions they go into;
 *  on the right every change, live – each can be taken out by itself. Nothing is saved before Save changes and its yes. */
export function AlbumCopy({ mode, album, albums, pickAlbum, songs, taken, fields, lists: fromStep, start, keep, save, close, toast }: {
  mode: 'copy' | 'bulk'
  album: { id: string; name: string }; albums: { id: string; name: string; songs: number }[]; pickAlbum: (id: string) => void
  songs: CopySong[]
  /** songs of the album somebody else has open: not offered */
  taken: { title: string; by: string }[]
  fields: string[]; lists?: Partial<Record<string, string[]>>
  /** the song to copy from, picked already */
  start?: string
  /** where what is picked is kept while the popup is closed */
  keep: string
  /** src: the version copied from (none: typed by hand) */
  save: (plan: AlbumPlan, from: string, src: { song: string; col: CopyCol } | null) => Promise<boolean>
  close: () => void; toast: (text: string, tone?: 'good' | 'bad') => void
}) {
  const bulk = mode === 'bulk'
  const lists = useSongLists(fromStep)
  const origOf = (s?: CopySong) => (s?.cols.find((c) => c.orig) ?? s?.cols[0])?.key ?? ''
  const first = songs.find((s) => s.id === start) ?? songs[0]
  // v3.9.3: left before without saving: opened there again – unless it is opened to copy from another song
  const [was] = useState(() => { const x = readKept(keep); return x && (!start || x.songId === start) ? x : null })
  const wasSong = songs.find((s) => s.id === was?.songId)   // (a song or version gone since: the Original, or none)
  const [resumed, setResumed] = useState(!!was && (was.picked.length > 0 || (bulk ? !!wasSong || was.byHand || was.quick !== 'all' : was.dest.length > 0)))
  const [songId, setSongId] = useState(was ? wasSong?.id ?? (bulk ? '' : first?.id ?? '') : bulk ? start ?? '' : first?.id ?? '')
  const [colKey, setColKey] = useState(wasSong?.cols.some((c) => c.key === was?.colKey) ? was!.colKey : was ? (wasSong || !bulk ? origOf(wasSong ?? first) : '') : bulk && !start ? '' : origOf(first))
  // v3.9.2, Bulk edit: "Type the values" – no song to copy from
  const [byHand, setByHand] = useState(was?.byHand ?? false)
  const [picked, setPicked] = useState<string[]>(was?.picked.filter((f) => fields.includes(f)) ?? [])
  const [typed, setTyped] = useState<Record<string, string[]>>(was?.typed ?? {})
  const [typing, setTyping] = useState<string | null>(null)
  const every = () => quickPick(songs, 'all', new Set(), null)
  const [dest, setDest] = useState<ReadonlySet<string>>(() => (was ? new Set(was.dest) : bulk ? every() : new Set()))
  const [quick, setQuick] = useState<Quick>(was?.quick ?? (bulk ? 'all' : 'custom'))
  const [shut, setShut] = useState<ReadonlySet<string>>(() => new Set(was ? was.shut : songs.length > 15 ? songs.map((s) => s.id) : []))
  const [off, setOff] = useState<ReadonlySet<string>>(() => new Set(was?.off))
  const [blanks, setBlanks] = useState(was?.blanks ?? false)
  const [wide, setWide] = useState(was?.wide ?? false)
  const [allRows, setAllRows] = useState(false)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  usePopup(true, () => { if (!busy) close() })
  useEffect(() => {
    const now: Kept = { songId, colKey, byHand, picked, typed, dest: [...dest], quick, shut: [...shut], off: [...off], blanks, wide }
    try { sessionStorage.setItem(keep, JSON.stringify(now)) } catch { /* private mode, or full: it opens empty next time */ }
  }, [keep, songId, colKey, byHand, picked, typed, dest, quick, shut, off, blanks, wide])

  const song = songs.find((s) => s.id === songId)
  const src = song?.cols.find((c) => c.key === colKey)
  const srcKey = src ? destKey(songId, colKey) : null
  // (Bulk edit: the song copied from can be changed too – a value corrected here goes into it as well)
  const from = bulk ? null : srcKey
  const asking1 = bulk && !src && !byHand
  const order = fields.filter((f) => picked.includes(f))
  const values = useMemo(() => ({ ...src?.values, ...(bulk ? typed : {}) }), [bulk, typed, src])
  const plan = useMemo(() => albumPlan({ songs, dest, fields: order, values, blanks, blankOk: new Set(bulk ? Object.keys(typed).filter((f) => !typed[f].length) : []), off, from }), [songs, dest, picked, values, blanks, off, from, bulk, typed])   // eslint-disable-line react-hooks/exhaustive-deps
  const size = planSize(plan)
  const nOff = plan.changes.filter((c) => c.off).length
  /** The versions of a song that can take a value – never the one copied from. */
  const targets = (s: CopySong) => s.cols.filter((c) => c.can && destKey(s.id, c.key) !== from)
  const ticked = (s: CopySong) => targets(s).filter((c) => dest.has(destKey(s.id, c.key))).length
  const nSongs = songs.filter((s) => ticked(s)).length, nVersions = songs.reduce((t, s) => t + ticked(s), 0)
  const allOn = songs.every((s) => ticked(s) === targets(s).length) && nVersions > 0

  const flipField = (f: string) => setPicked((x) => (x.includes(f) ? x.filter((y) => y !== f) : [...x, f]))
  const setMany = (keys: string[], on: boolean) => { setQuick('custom'); setDest((x) => { const y = new Set(x); keys.forEach((k) => (on ? y.add(k) : y.delete(k))); return y }) }
  const pickQuick = (q: Quick) => {
    setQuick(q)
    if (q === 'custom') setShut(new Set())
    else if (q === 'versions' && !nSongs) toast('Tick the songs first – All versions then takes every version of them', 'bad')
    else setDest((x) => quickPick(songs, q, x, from))
  }
  const flip = (set: (fn: (x: ReadonlySet<string>) => ReadonlySet<string>) => void, k: string) => set((x) => { const y = new Set(x); if (!y.delete(k)) y.add(k); return y })
  /** Clear all: as if opened for the first time. */
  const reset = () => { setResumed(false); if (!bulk) { setSongId(songs[0]?.id ?? ''); setColKey(origOf(songs[0])) } setPicked([]); setTyped({}); setTyping(null); if (bulk) { setSongId(''); setColKey(''); setByHand(false) } setDest(bulk ? every() : new Set()); setQuick(bulk ? 'all' : 'custom'); setOff(new Set()); setBlanks(false); setWide(false) }
  const setValue = (f: string, v: string[]) => { setTyped((x) => ({ ...x, [f]: v })); setPicked((x) => (x.includes(f) ? x : [...x, f])) }

  /** v3.9.2: another song (or version) to copy from – its own values, the ones changed by hand go. */
  const pickSrc = (id: string, col = origOf(songs.find((s) => s.id === id))) => { setSongId(id); setColKey(col); setByHand(bulk && !id); setTyped({}); setTyping(null); setOff(new Set()) }
  const unset = (f: string) => setTyped((x) => { const { [f]: _, ...rest } = x; return rest })   // eslint-disable-line @typescript-eslint/no-unused-vars
  const why = !songs.length ? 'No song of this album can be changed now' : asking1 ? 'Pick the song to copy the details from' : !bulk && !src ? 'Pick the version to copy from' : !order.length ? 'Tick at least one field'
    : !nVersions ? 'Tick at least one version to change' : !size.values ? (plan.changes.length ? 'Every change is taken out of the preview' : plan.blank ? 'The value is empty – nothing is written over unless “Copy blank values” is on' : 'Nothing to change – the versions ticked have these values already') : ''
  const show = (f: string, v: string[]) => (v.length ? typedText(f, v) : <span className="muted">— blank</span>)
  const fromText = src && song ? `“${song.title}” – ${nameOf(src)}` : ''
  const commit = async () => {
    setBusy(true)
    const ok = await save(plan, !src ? 'set for the album' : `copied from ${fromText}${order.some((f) => f in typed) ? ', some changed by hand' : ''}`, src ? { song: songId, col: src } : null)
    setBusy(false); setAsking(false)
    if (ok) { dropKept(keep); close() }
  }

  const fieldRow = (f: string) => {
    const on = picked.includes(f)
    return (
      <div key={f} className={`ac-field ${on ? 'on' : ''}`}>
        <label><input type="checkbox" checked={on} onChange={() => flipField(f)} />{labelOf(f)}</label>
        <div className={`ac-val ${f === 'ISRC' ? 'mono' : ''}`}>
          {!bulk ? show(f, src?.values[f] ?? [])
            : isTag(f) ? <TagPick field={f} values={lists[f]} now={values[f]?.[0] ?? ''} def={src?.values[f]?.[0] ?? ''} from="Song" picked={f in typed && (!!src || !values[f]?.length)} blank label={`${f} for the songs ticked`}
              add={(name) => addSongValue(f, name, lists[f]).catch((e: unknown) => { toast((e as Error).message, 'bad'); throw e })} pick={(v) => { if (v == null && src) { unset(f); return } setValue(f, v ? [v] : []) }} />
              : typing === f ? <EditBox initial={typedText(f, values[f] ?? [])} label={labelOf(f)} placeholder="A comma between two names" names={NAME_FIELDS.includes(f)} check={(t) => typedValue(f, t).error} must={mustOf(f)} keepBlank={() => { setTyping(null); setValue(f, []) }}
                done={(t) => { setTyping(null); if (t != null && t.trim() !== typedText(f, values[f] ?? [])) setValue(f, typedValue(f, t).v) }} />
                : <button type="button" className="ac-type" onClick={() => setTyping(f)} aria-label={`Type the ${labelOf(f)}`}>{values[f]?.length ? <span>{typedText(f, values[f])}{src && f in typed && <small className="vk-auto">changed</small>}</span> : <span className="muted">{f in typed ? 'Left blank' : `Type the ${labelOf(f).toLowerCase()}…`}</span>}<Pencil size={13} /></button>}
          {bulk && src && f in typed && !isTag(f) && typing !== f && <button type="button" className="rv-text-btn" onClick={() => unset(f)}><Undo2 size={13} />The song’s own</button>}
        </div>
      </div>)
  }
  const common = fields.filter((f) => BULK_FIELDS.includes(f)), rest = fields.filter((f) => !BULK_FIELDS.includes(f) && !OWN_FIELDS.has(f)), own = fields.filter((f) => OWN_FIELDS.has(f))
  const shared = [...common, ...rest]
  const allFields = shared.length > 0 && shared.every((f) => picked.includes(f))
  const rows = allRows ? plan.changes : plan.changes.slice(0, ROWS_SHOWN)
  const line = (c: AlbumChange, i: number) => {
    const same = i > 0 && rows[i - 1].song.id === c.song.id && rows[i - 1].col.key === c.col.key
    return (
      <tr key={c.key} className={`${c.off ? 'off' : ''} ${same ? '' : 'top'}`}>
        <td className="ac-dest">{same ? <span className="ac-ditto">{c.song.title} – {nameOf(c.col)}</span> : <><b>{c.song.title}</b> – {nameOf(c.col)}{whereOf(c.col) && <small className="muted">{whereOf(c.col)}</small>}</>}</td>
        <td>{labelOf(c.field)}</td>
        <td className={`ac-was ${c.field === 'ISRC' ? 'mono' : ''}`}>{show(c.field, c.before)}</td>
        <td className={`ac-now ${c.field === 'ISRC' ? 'mono' : ''}`}>{c.off ? <span className="muted">kept as it is</span> : show(c.field, c.after)}</td>
        <td className="ac-x"><button type="button" className="fe-btn" onClick={() => flip(setOff, c.key)} aria-label={c.off ? `Put the ${labelOf(c.field)} of ${c.song.title} back` : `Leave out the ${labelOf(c.field)} of ${c.song.title}`}
          title={c.off ? 'Put this change back' : 'Leave this one change out – the others stay'}>{c.off ? <Undo2 size={14} /> : <X size={14} />}</button></td>
      </tr>)
  }

  return createPortal(
    <div className="modal-backdrop" onClick={onBackdrop(() => { if (!busy) close() })}>
      <div className="modal ac" role="dialog" aria-modal="true" aria-label={`${bulk ? 'Bulk edit' : 'Copy details'} – ${album.name}`} onClick={(e) => e.stopPropagation()}>
        <header className="ac-head">
          <div className="grow"><h2>{bulk ? <ListChecks size={18} /> : <Copy size={18} />}{bulk ? 'Bulk edit' : 'Copy details'} · {album.name}</h2>
            <p className="muted">{resumed && <b className="ac-resumed">Opened where you left it – Clear all starts again. </b>}{bulk ? 'Pick the song to copy the details from, change any value, tick the songs to change, check the preview, save.' : 'Pick what to copy, tick the songs and versions it goes into, check the preview, save.'}</p></div>
          <button type="button" className="sm-nav keep-x" onClick={close} disabled={busy} aria-label="Close" title="Close (Esc)"><X size={16} /></button>
        </header>

        {/* always on screen: what goes where */}
        <div className="ac-sum" aria-live="polite">
          <span><i>Copy from</i><b>{src && song ? `${album.name} › ${song.title} › ${nameOf(src)}` : byHand ? 'Values typed by hand' : '—'}</b></span>
          <span><i>{bulk ? 'Change' : 'Copy to'}</i><b>{plural(nSongs, 'song')} · {plural(nVersions, 'version')}</b></span>
          <span className="ac-sum-f"><i>Fields</i>{order.length ? order.map((f) => <button key={f} type="button" className="ac-chip" onClick={() => flipField(f)} title={`Leave ${labelOf(f)} out`}>{labelOf(f)}<X size={12} /></button>) : <b>—</b>}</span>
        </div>

        <div className={`ac-body ${wide ? 'wide' : ''}`}>
          {!wide && <section className="ac-pane" aria-label={bulk ? 'Copy from and new values' : 'Copy from'}>
            <h3><i>1</i>{bulk && !asking1 ? 'New values' : 'Copy from'}</h3>
            <div className="ac-pick">
              <span>Album</span><Dropdown label="Album" value={album.id} onChange={pickAlbum} menuWidth={320} search={{ placeholder: 'Search an album…', empty: 'No album with that name' }}
                options={albums.map((a) => ({ value: a.id, label: a.name, search: a.name, hint: plural(a.songs, 'song') }))} />
              {!asking1 && <><span>{bulk ? 'Copy from' : 'Song'}</span><Dropdown label="Song" value={songId} menuWidth={320} search={{ placeholder: 'Search a song…', empty: 'No song with that name' }}
                onChange={(id) => pickSrc(id)}
                options={[...songs.map((s) => ({ value: s.id, label: s.title, search: s.title, hint: plural(s.cols.length, 'version') })), ...(bulk ? [{ value: '', label: 'No song – type the values', sep: true }] : [])]} />
              {src && <><span>Version</span><Dropdown label="Version" value={colKey} onChange={(k) => pickSrc(songId, k)} menuWidth={320}
                options={(song?.cols ?? []).map((c) => ({ value: c.key, label: nameOf(c), hint: [whereOf(c), c.tone === 'check' && 'still to check'].filter(Boolean).join(' · ') || undefined }))} /></>}</>}
            </div>
            {asking1 ? (
              <div className="ac-scroll">
                <p className="ac-ask">Which song are the details copied from?</p>
                {songs.filter((s) => s.cols.length).map((s) => <button key={s.id} type="button" className="ac-from" onClick={() => pickSrc(s.id)}><b>{s.title}</b>
                  <small className="muted">{BULK_FIELDS.flatMap((f) => { const v = s.cols.find((c) => c.key === origOf(s))?.values[f]; return v?.length ? [typedText(f, v)] : [] }).slice(0, 3).join(' · ') || 'No details yet'}</small><ChevronRight size={15} /></button>)}
                <button type="button" className="rv-text-btn" onClick={() => pickSrc('')}><Pencil size={13} />No song – type the values</button>
              </div>) : <>
              <div className="ac-tools"><label className="ac-all"><input type="checkbox" checked={allFields} onChange={() => setPicked((x) => (allFields ? x.filter((f) => OWN_FIELDS.has(f)) : [...new Set([...x, ...shared])]))} />Every field below</label>
                <label className="ac-blank" title="Off: an empty value never goes over a value a version has"><input type="checkbox" checked={blanks} onChange={() => setBlanks(!blanks)} /><TriangleAlert size={13} />Copy blank values</label></div>
              <div className="ac-scroll">
                {shared.map(fieldRow)}
                {own.length > 0 && <p className="ac-own"><TriangleAlert size={13} />A song’s own – other songs seldom share these</p>}{own.map(fieldRow)}
              </div></>}
          </section>}

          {!wide && <section className="ac-pane" aria-label="Select destination songs">
            <h3><i>2</i>{bulk ? 'Songs to change' : 'Paste into'}<span className={`ac-count ${nVersions ? 'on' : ''}`}>{n(nVersions)} selected</span></h3>
            <div className="ac-quick" role="group" aria-label="Quick selection">{QUICK.map(([k, label, hint]) => <button key={k} type="button" className={quick === k ? 'on' : ''} aria-pressed={quick === k} title={hint} onClick={() => pickQuick(k)}>{label}</button>)}</div>
            <div className="ac-tools"><span className="muted">{album.name} · {plural(songs.length, 'song')}</span><span className="grow" />
              <button type="button" className="rv-text-btn" onClick={() => setShut(shut.size ? new Set() : new Set(songs.map((s) => s.id)))}>{shut.size ? 'Expand all' : 'Collapse all'}</button>
              <button type="button" className="rv-text-btn" onClick={() => { if (allOn) setMany(songs.flatMap((s) => targets(s).map((c) => destKey(s.id, c.key))), false); else pickQuick('all') }}>{allOn ? 'Untick all' : 'Select all'}</button></div>
            <div className="ac-scroll">
              {songs.map((s) => {
                const ts = targets(s), k = ticked(s), closed = shut.has(s.id)
                return (
                  <div key={s.id} className={`ac-song ${k ? 'on' : ''}`}>
                    <div className="ac-song-head">
                      <input type="checkbox" checked={k > 0 && k === ts.length} disabled={!ts.length} ref={(el) => { if (el) el.indeterminate = k > 0 && k < ts.length }} aria-label={`${s.title} – all its versions`}
                        onChange={() => setMany(ts.map((c) => destKey(s.id, c.key)), k < ts.length)} />
                      <button type="button" onClick={() => flip(setShut, s.id)} aria-expanded={!closed}><b>{s.title}</b>{closed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}</button>
                      <span className={`ac-count ${k ? 'on' : ''}`}>{n(k)}/{n(ts.length)}</span>
                    </div>
                    {!closed && s.cols.filter((c) => c.can).map((c) => {
                      const key = destKey(s.id, c.key), isFrom = key === from, isSrc = key === srcKey
                      return (
                        <label key={c.key} className={`ac-ver ${isFrom ? 'from' : ''}`} title={c.note}>
                          <input type="checkbox" checked={!isFrom && dest.has(key)} disabled={isFrom} onChange={() => setMany([key], !dest.has(key))} />
                          <span>{nameOf(c)}</span><small className="muted">{isSrc ? 'copied from here' : whereOf(c)}</small></label>)
                    })}
                    {!closed && !s.cols.length && <small className="muted ac-ver">No version of it can be changed yet</small>}
                  </div>)
              })}
              {taken.length > 0 && <p className="muted ac-taken">Left out – open on somebody else’s screen: {taken.map((t) => `“${t.title}” (${t.by})`).join(', ')}</p>}
            </div>
            <p className="muted ac-note">{plural(nVersions, 'version')} of {plural(nSongs, 'song')} selected.</p>
          </section>}

          <section className="ac-pane prev" aria-label="Preview of the changes">
            <h3><i>3</i>Preview of changes<span className="ac-count on">Live</span><span className="grow" /><small className="muted">{plural(size.values, 'change')}{nOff ? ` · ${n(nOff)} left out` : ''}</small></h3>
            <div className="ac-scroll">
              {!plan.changes.length ? <p className="cv-none">{why || 'Nothing to change.'}</p> : (
                <table className="ac-t"><thead><tr><th>Destination</th><th>Field</th><th>Current value</th><th>New value</th><th><span className="ac-sr">Leave out</span></th></tr></thead>
                  <tbody>{rows.map(line)}</tbody></table>)}
              {plan.changes.length > rows.length && <button type="button" className="cs-more" onClick={() => setAllRows(true)}>Show all {n(plan.changes.length)} changes</button>}
            </div>
            {(plan.same > 0 || plan.blank > 0 || plan.cannot > 0) && <p className="muted ac-note">Left alone: {[plan.same && `${n(plan.same)} the same already`, plan.blank && `${n(plan.blank)} where the new value is empty`, plan.cannot && `${n(plan.cannot)} that cannot take the field`].filter(Boolean).join(' · ')}.</p>}
          </section>
        </div>

        <footer className="ac-foot">
          <button type="button" className="btn ghost" onClick={reset} disabled={busy} title="Start again: the song copied from, the fields, the values typed, the songs ticked and the changes left out"><RotateCcw size={14} />Clear all</button>
          <span className="muted grow">{why}</span>
          <button type="button" className="btn" onClick={() => setWide(!wide)} disabled={!wide && !plan.changes.length} aria-pressed={wide}>{wide ? <><Check size={14} />Back to the selection</> : <><Eye size={14} />Preview changes</>}</button>
          <button type="button" className="btn primary" disabled={!!why || busy} onClick={() => setAsking(true)}><Save size={15} />Save changes</button>
        </footer>
        <ConfirmDialog open={asking} tone="primary" title={`Save ${plural(size.values, 'change')}?`} confirmLabel="Save changes" onCancel={() => setAsking(false)} onConfirm={commit}>
          <ul className="ac-confirm">
            {src && <li>From <b>{fromText}</b></li>}
            <li><CheckCheck size={14} /><b>{plural(size.songs, 'song')}</b> · <b>{plural(size.versions, 'version')}</b> · <b>{plural(size.fields, 'field')}</b></li>
            <li><ArrowRight size={14} />{order.filter((f) => plan.changes.some((c) => !c.off && c.field === f)).map(labelOf).join(', ')}</li>
          </ul>
          <p className="muted">Nothing else changes. Undo takes any of it back, song by song.</p>
        </ConfirmDialog>
      </div>
    </div>, document.body)
}
