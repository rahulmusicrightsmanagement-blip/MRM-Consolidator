import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IsrcMore, useIsrcMore } from './IsrcMore'
import type { ReactNode } from 'react'
import { Check, Eraser, Pencil, Undo2, UserRound, X } from 'lucide-react'
import { api } from '../../lib/api'
import type { CaseRecord, IpiHit } from '../../types'
import { isEdited, labelOf, mustOf, rawOf, typedText, typedValue } from './editModel'
import { list } from './Block'

/** Editing in place, shared by the review screens: the box to type a value, the pencil beside a value, and the DSP's
 *  (Muso's) own values – corrected where they are shown. */

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** The box to type a value in place: ready to type (the cursor after the text), with ✓ to keep it and ✕ to drop it –
 *  or Enter / leaving the box, and Esc. done(null): nothing changed. check: why a text cannot be kept (the box stays). */
export function EditBox({ initial, label, placeholder, done, check, names, must, keepBlank }: {
  initial: string; label: string; placeholder: string; done: (text: string | null) => void; check?: (text: string) => string | undefined
  /** v3.11.1: why the box cannot be kept empty (a title, an ISRC) – none: an emptied box leaves the field blank */
  must?: string
  /** v3.11.1: what "Keep blank" does (else: done('')) – given: the button is there for an empty box too */
  keepBlank?: () => void
  /** v2.3.0: people's names (comma between them): the IPI / CAE list's members suggested for the one being typed */
  names?: boolean
}) {
  const [text, setText] = useState(initial)
  const [error, setError] = useState<string | undefined>()
  const over = useRef(false)   // a click on ✓ or ✕ is on its way: leaving the box is not "keep"
  const input = useRef<HTMLInputElement>(null)
  const part = names ? lastName(text) : null
  const sug = useIpiSuggest(part && text !== initial ? part.name : '')   // (not for the value as it was)
  const [at, setAt] = useState(-1)   // the suggestion picked with ↑ ↓
  const [shut, setShut] = useState<string | null>(null)   // Esc closed the suggestions for this name
  const hits = sug && part && shut !== part.name ? [...sug.exact, ...sug.similar] : []
  const open = hits.length > 0 && !(sug!.exact.length === 1 && sug!.exact[0].name.toLowerCase() === part!.name.toLowerCase())
  const take = (h: IpiHit) => {   // the member's real name (PA) in place of the name typed
    const t = part!.before + h.name
    setText(t)
    setError(undefined)
    setAt(-1)
    setShut(h.name)
    over.current = false
    input.current?.focus()
  }
  const keep = () => {
    const t = text.trim()
    const wrong = t === initial.trim() ? undefined : t ? check?.(t) : must
    if (wrong) setError(wrong)
    else done(t)
  }
  return (
    <div className="fe-edit-wrap">
      <div className="fe-edit">
        <input ref={input} autoFocus className={`fc-in ${error ? 'wrong' : ''}`} value={text} onChange={(e) => { setText(e.target.value); setError(undefined); setAt(-1) }} aria-label={label} placeholder={must ? placeholder : `${placeholder} – empty: left blank`} aria-invalid={!!error}
          aria-autocomplete={names ? 'list' : undefined} aria-expanded={names ? open : undefined}
          onFocus={(e) => { const end = e.currentTarget.value.length; e.currentTarget.setSelectionRange(end, end) }}
          onBlur={() => { if (!over.current) keep() }}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : hits.length - 1) + 1) % (hits.length + 1) - 1); return }
            if (e.key === 'Enter') { e.preventDefault(); if (open && at >= 0 && hits[at]) take(hits[at]); else keep() }
            if (e.key === 'Escape') { e.preventDefault(); if (open) setShut(part!.name); else done(null) }
          }} />
        <button type="button" className="fe-btn ok" title="Keep (Enter)" aria-label="Keep"
          onPointerDown={() => { over.current = true }} onClick={() => { over.current = false; keep() }}><Check size={15} /></button>
        <button type="button" className="fe-btn" title="Cancel (Esc)" aria-label="Cancel"
          onPointerDown={() => { over.current = true }} onClick={() => { over.current = false; done(null) }}><X size={15} /></button>
      </div>
      {!must && (initial.trim() || keepBlank) && <button type="button" className="rv-text-btn fe-blank" title="Nothing in this cell – the value goes"
        onPointerDown={() => { over.current = true }} onClick={() => { over.current = false; if (keepBlank) keepBlank(); else done('') }}><Eraser size={13} />Keep blank</button>}
      {error && <small className="fe-error" role="alert">{error}</small>}
      {open && <NameHits anchor={input} typed={part!.name} exact={sug!.exact} similar={sug!.similar} at={at} take={take} />}
    </div>
  )
}

/* ---------- v2.3.0: names from the IPI / CAE list, suggested as they are typed ---------- */

/** The fields that hold people's names: what is typed there is looked up in the IPI / CAE list. */
export const NAME_FIELDS = ['Lyricist', 'Composer', 'Singer', 'Publisher']
/** The name being typed – the one after the last comma – and what stands before it. */
export function lastName(text: string): { before: string; name: string } {
  const i = text.lastIndexOf(',')
  return i < 0 ? { before: '', name: text.trim() } : { before: `${text.slice(0, i + 1).trimEnd()} `, name: text.slice(i + 1).trim() }
}
type Hits = { exact: IpiHit[]; similar: IpiHit[] }
const asked = new Map<string, Hits>()   // what the list said for each name, while the page is open
/** The members the list suggests for a name: asked a moment after typing stops (null: nothing to show yet). */
export function useIpiSuggest(q: string): Hits | null {
  const key = q.trim().toLowerCase()
  const [got, setGot] = useState<{ key: string; hits: Hits } | null>(null)
  useEffect(() => {
    if (key.length < 2 || asked.has(key)) return
    let live = true
    const t = window.setTimeout(() => {
      api.ipiSuggest(key).then((r) => {
        const hits = r.list ? { exact: r.exact, similar: r.similar.slice(0, r.exact.length ? 3 : 5) } : { exact: [], similar: [] }
        asked.set(key, hits)
        if (live) setGot({ key, hits })
      }).catch(() => { /* no suggestions: the name is kept as typed */ })
    }, 220)
    return () => { live = false; window.clearTimeout(t) }
  }, [key])
  if (key.length < 2) return null
  return asked.get(key) ?? (got?.key === key ? got.hits : null)
}

/** The suggestions under the box: "Did you mean" – members with this very name, their real name (PA) first and every
 *  other name of theirs – then names like it. A click (or ↑ ↓ and Enter) puts the member's PA name in. */
export function NameHits({ anchor, typed, exact, similar, at, take }: {
  anchor: React.RefObject<HTMLInputElement | null>; typed: string; exact: IpiHit[]; similar: IpiHit[]; at: number; take: (h: IpiHit) => void
}) {
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number } | null>(null)
  useLayoutEffect(() => {
    const place = () => {
      const b = anchor.current?.getBoundingClientRect()
      if (!b) return
      const width = Math.max(b.width, 340)
      const left = Math.max(8, Math.min(b.left, window.innerWidth - width - 8))
      setPos(window.innerHeight - b.bottom > 300 || window.innerHeight - b.bottom > b.top ? { left, top: b.bottom + 4, width } : { left, bottom: window.innerHeight - b.top + 4, width })
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place) }
  }, [anchor])
  if (!pos) return null
  const item = (h: IpiHit, i: number) => {
    const others = h.names.filter((x) => x.name.toLowerCase() !== h.name.toLowerCase())
    return (
      <button key={`${h.member}-${i}`} type="button" role="option" aria-selected={at === i} className={`nh-item ${at === i ? 'at' : ''}`}
        onClick={() => take(h)} title={`Use the member's real name (PA): ${h.name}`}>
        <span className="nh-main"><UserRound size={14} /><b>{h.name}</b><span className="nh-tag">PA</span>
          {(h.role || h.ipi) && <small className="nh-meta">{[h.role, h.ipi && `IPI ${h.ipi}`].filter(Boolean).join(' · ')}</small>}</span>
        {h.via && h.via.toLowerCase() !== h.name.toLowerCase() && <small className="nh-via">{i < exact.length ? 'You typed its name' : 'Like'} “{h.via}”</small>}
        {others.length > 0 && <small className="nh-names">{others.map((x) => <span key={x.name}>{x.name}<i>{x.type}</i></span>)}</small>}
      </button>
    )
  }
  return createPortal(
    <div className="nh" role="listbox" aria-label="Names in the IPI / CAE list" style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.width }}
      onMouseDown={(e) => e.preventDefault()}>{/* (the box keeps the focus: a click here is no "leave the box") */}
      {exact.length > 0 && <p className="nh-head">Did you mean</p>}
      {exact.map((h, i) => item(h, i))}
      {similar.length > 0 && <p className="nh-head">{exact.length ? 'Other names like it' : `Not in the list as “${typed}” – names like it`}</p>}
      {similar.map((h, i) => item(h, exact.length + i))}
      <p className="nh-foot">The member’s real name (PA) goes in · Enter keeps “{typed}” as typed · Esc closes</p>
    </div>,
    document.body,
  )
}

const PLACEHOLDER: Record<string, string> = {
  Lyricist: 'Names, comma between them', Composer: 'Names, comma between them', Singer: 'Names, comma between them', Publisher: 'Names, comma between them',
  Year: 'e.g. 2015', 'Release date': 'DD-MM-YYYY', ISRC: 'ISRC1 | ISRC2', Link: 'https://…', Duration: 'mm:ss, e.g. 04:21',
}

/** A field's value typed: names split at their commas, several ISRCs at their pipes. done(null) when nothing changed. */
export function TypeIn({ fl, initial, now, done, where = 'the LNV', must = mustOf(fl) }: {
  fl: string; initial: string; now: string[]; done: (v: string[] | null) => void; where?: string
  /** v3.11.1: why it cannot be emptied (a title, an ISRC); '' – it can: the box emptied and kept is done([]) */
  must?: string
}) {
  return (
    <EditBox initial={initial} label={`${labelOf(fl)} for ${where}`} check={(t) => typedValue(fl, t).error} names={NAME_FIELDS.includes(fl)}
      must={must || undefined}
      placeholder={PLACEHOLDER[fl] ?? `Type the ${labelOf(fl).toLowerCase()} for ${where}`}
      done={(t) => {
        if (t == null) return done(null)
        if (!t.trim()) return done(now.length && !must ? [] : null)   // emptied: left blank
        const { v, error } = typedValue(fl, t)
        done(!error && v.length && !same(v, now) ? v : null)
      }} />
  )
}

/** A value as it goes into the LNV, and its pencil – always at the same place, the top right; only the pencil opens
 *  the box to type it. */
export function EditLine({ label, edit, children, what = 'type the value the LNV keeps' }: { label: string; edit: () => void; children: ReactNode; what?: string }) {
  return (
    <div className="fe">
      <span className="fe-text">{children}</span>
      <button type="button" className="fe-btn pen" onClick={edit} title={`Edit the ${label} – ${what}`} aria-label={`Edit the ${label}`}><Pencil size={14} /></button>
    </div>
  )
}

/* ---------- the DSP's (Muso's) data, corrected ---------- */

/** How a correction is saved (null: taken back – the sheet's own value again). Absent: the data is only shown. */
export type MusoEditing = { source: string; save: (r: CaseRecord, f: string, v: string[] | null) => void; busy?: boolean }
export const MusoContext = createContext<MusoEditing | null>(null)

/** One field of a DSP recording, with its pencil: the value is corrected right here – what goes into the LNV from it
 *  changes with it, the sheet's own value stays written under it and can be brought back. */
export function MusoField({ r, f, children, compact }: { r: CaseRecord; f: string; children: ReactNode; compact?: boolean }) {
  const ctx = useContext(MusoContext)
  const [typing, setTyping] = useState(false)
  const edited = isEdited(r, f)
  const more = useIsrcMore(f, list(r.fields[f]))   // v3.6.0
  const was = edited && ctx && (
    <small className="mf-was">Edited – {ctx.source} file: {rawOf(r, f).join(', ') || 'blank'}
      <button type="button" className="rv-text-btn" disabled={ctx.busy} onClick={() => ctx.save(r, f, null)} title={`Back to the value in the ${ctx.source} file`}><Undo2 size={12} />Put back</button></small>
  )
  if (!ctx || r.id == null || r.src === 'LNV') return <>{children}</>
  const now = r.ipi?.[f]?.names ?? list(r.fields[f])   // v3.7.0: the pencil opens with the value on screen – the list's name
  if (more) return (
    <div className={`mf ${compact ? 'compact' : ''} ${edited ? 'edited' : ''}`}>
      <IsrcMore v={now} src={{ kind: 'muso', id: r.id, had: now, title: list(r.fields.Title)[0] ?? '' }} where={ctx.source} save={(v) => ctx.save(r, f, v)} />
      {was}
    </div>
  )
  if (typing) return (
    <TypeIn fl={f} initial={typedText(f, now)} now={now} where={ctx.source} done={(v) => { setTyping(false); if (v) ctx.save(r, f, v) }} />
  )
  return (
    <div className={`mf ${compact ? 'compact' : ''} ${edited ? 'edited' : ''}`}>
      <EditLine label={`${ctx.source} ${labelOf(f).toLowerCase()}`} what={`correct the ${ctx.source} data`} edit={() => setTyping(true)}>{children}</EditLine>
      {was}
    </div>
  )
}
