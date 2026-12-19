import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, Check, ClipboardPaste, Copy, Info, RotateCcw, X } from 'lucide-react'
import { onBackdrop, usePopup } from '../../components/ui'
import { n } from './Block'
import { cellKey, copyBlocker, copyPlan, fieldsFor, realChanges, sameValues } from './copyModel'
import type { CopyCol } from './copyModel'
import { XNav, XScroll, useXScroll } from './xscroll'

/** The badge of a column: the Original, a version, a new row, a song typed, a match still to check (v3.1.1). */
const badgeOf = (tone: CopyCol['tone']) => ({ keep: 'keep', typed: 'lnv', new: 'muso', check: 'check', version: 'version' })[tone]

/** v3.1.0 – Copy details: within one song, the fields ticked are copied from one row (the Original or another version)
 *  onto the versions ticked. One table – the song's rows side by side, scrolled across: "Copy from" on one column,
 *  the fields ticked on the left, "Paste here" on the others; then a preview of what each version will look like,
 *  then Paste. Shared by Muso vs LNV and LNV vs IPRS. */
export function CopyDetails({ song, cols, fields, apply, close, start, startTo }: {
  song: string; cols: CopyCol[]; fields: { id: string; label: string; mono?: boolean }[]
  /** pastes; resolves to true when it was saved (the popup closes). only (v3.1.2): the fields really pasted into a
   *  version – the cells unticked, the values it has already and the fields it cannot take left out */
  apply: (from: CopyCol, to: CopyCol[], fields: string[], only: (col: string) => string[]) => Promise<boolean>
  close: () => void
  /** the row to copy from, picked already */
  start?: string
  /** v3.1.1: the rows to paste into, ticked already */
  startTo?: string[]
}) {
  usePopup(true, close)
  const [from, setFrom] = useState<string | null>(start ?? null)
  const [picked, setPicked] = useState<string[]>([])
  const [to, setTo] = useState<string[]>(startTo ?? [])
  const [step, setStep] = useState<'pick' | 'preview'>('pick')
  const [busy, setBusy] = useState(false)
  // v3.1.2: the cells unticked (a version's field that keeps its own value), and the steps written out behind "i"
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set())
  const [help, setHelp] = useState(false)
  const sc = useXScroll(`copy:${song}:${step}`, '.cp-col')
  const src = cols.find((c) => c.key === from) ?? null
  const targets = cols.filter((c) => to.includes(c.key) && c.key !== from)
  const order = fields.filter((f) => picked.includes(f.id)).map((f) => f.id)
  const plan = useMemo(() => (src ? copyPlan(src, targets, order, skipped) : []), [src, targets, order, skipped])   // eslint-disable-line react-hooks/exhaustive-deps
  const real = realChanges(plan)
  const nSkipped = plan.reduce((k, r) => k + r.changes.filter((c) => c.skip && c.can && !c.same).length, 0)
  const flipCell = (col: string, field: string) => setSkipped((x) => {
    const k = cellKey(col, field), y = new Set(x)
    if (y.has(k)) y.delete(k); else y.add(k)
    return y
  })
  /** One cell of the table: its value – and, where the ticked field is pasted into this version, what it gets, with its
   *  tick (unticked: the version keeps its own value). */
  const cellOf = (c: CopyCol, f: { id: string; label: string; mono?: boolean }) => {
    const now = c.values[f.id] ?? []
    const base = `${f.mono ? 'mono' : ''} ${c.key === from ? 'cp-from' : ''} ${to.includes(c.key) && c.key !== from ? 'cp-to' : ''} ${c.can && c.key !== from && !c.can(f.id) ? 'cp-no' : ''}`
    const live = !!src && picked.includes(f.id) && to.includes(c.key) && c.key !== from && !!c.can?.(f.id)
    if (!live) return <td key={c.key} className={base}>{show(now)}</td>
    const after = src!.values[f.id] ?? []
    if (sameValues(now, after)) return <td key={c.key} className={`${base} cp-cell same`}>{show(now)}<small className="cp-cell-note"><Check size={12} />the same already</small></td>
    const off = skipped.has(cellKey(c.key, f.id))
    return (
      <td key={c.key} className={`${base} cp-cell ${off ? 'off' : 'on'}`}>
        {off ? show(now) : <><s className="cp-was">{show(now)}</s><b className="cp-now">{show(after)}</b></>}
        <label className={`cp-cell-tick ${off ? 'off' : 'on'}`} title={off ? `Not pasted – “${c.label}” keeps its own ${f.label}. Tick to paste it here` : `${f.label} is pasted here. Untick to keep “${c.label}”’s own value`}>
          <input type="checkbox" checked={!off} onChange={() => flipCell(c.key, f.id)} aria-label={`Paste ${f.label} into ${c.label}`} />
          {off ? <><RotateCcw size={12} />Not pasted</> : 'Pastes here'}</label>
      </td>)
  }
  const why = copyBlocker(src, order, targets)
  const label = (id: string) => fields.find((f) => f.id === id)?.label ?? id
  const mono = (id: string) => !!fields.find((f) => f.id === id)?.mono
  const show = (v: string[]) => v.length ? v.join(' | ') : <span className="muted">—</span>
  const flip = (list: string[], set: (x: string[]) => void, k: string) => set(list.includes(k) ? list.filter((x) => x !== k) : [...list, k])
  const canPaste = (c: CopyCol) => !!c.can && c.key !== from && fields.some((f) => c.can!(f.id))
  const pasteable = cols.filter(canPaste)
  const paste = async () => {
    if (!src || !real.length) return
    setBusy(true)
    const ok = await apply(src, targets, order, (col) => fieldsFor(plan, col))
    setBusy(false)
    if (ok) close()
  }
  return createPortal(
    <div className="modal-backdrop" onClick={onBackdrop(close)}>
      <div className="modal cp-dlg" role="dialog" aria-modal="true" aria-label={`Copy details – ${song}`} onClick={(e) => e.stopPropagation()}>
        <div className="keep-head">
          <div className="grow"><h2><Copy size={18} />Copy details · “{song}”</h2>
            <p className="muted">{step === 'pick' ? 'Pick the row to copy from, tick the fields to copy (one or more) and the versions to paste into – only within this song.'
              : 'Each version as it will look – the copied values in green, the ones they replace struck through.'}</p></div>
          <button type="button" className={`sm-nav cp-help-btn ${help ? 'on' : ''}`} onClick={() => setHelp(!help)} aria-expanded={help} aria-label="How Copy details works" title="How Copy details works – step by step"><Info size={16} /></button>
          {step === 'pick' && <XNav sc={sc} what="song’s rows" />}
          <button type="button" className="sm-nav keep-x" onClick={close} aria-label="Close" title="Close (Esc)"><X size={16} /></button>
        </div>
        {help && (
          <div className="cp-help" role="note">
            <b>How Copy details works</b>
            <ol>
              <li><b>Copy from</b> – pick one row of the song (the Original, or a version) with its <i>Copy from</i> button. Its values are the ones copied.</li>
              <li><b>Fields</b> – tick each field to copy on the left (one or more), or <i>Every field</i>.</li>
              <li><b>Paste into</b> – tick <i>Paste here</i> on every version that takes any of them.</li>
              <li><b>Untick a cell</b> – each cell that will change shows its value now struck through and the copied one in green, with a <i>Pastes here</i> tick. Untick it where that version should keep its own value; tick it again to paste after all.</li>
              <li><b>Preview</b> – every version as it will look: green is pasted, “not pasted” is kept as it is. <i>Back</i> changes anything.</li>
              <li><b>Paste</b> – saves it. <i>Undo</i> on the song takes it back.</li>
            </ol>
            <p><b>Example</b> – the Title into versions 3 and 4, the Composer into versions 1 and 2: tick <i>Title</i> and <i>Composer</i>, tick <i>Paste here</i> on versions 1 – 4, then untick the Title cells of versions 1 and 2 and the Composer cells of versions 3 and 4.</p>
            <p className="muted">A cell marked “the same already” has the value – nothing to paste. A greyed cell cannot be changed on that row.</p>
          </div>)}
        <ol className="cp-steps" aria-label="Steps">
          <li className={src ? 'ok' : 'now'}><i>1</i>Copy from{src ? <b>{src.label}</b> : null}</li>
          <li className={order.length ? 'ok' : src ? 'now' : ''}><i>2</i>Fields{order.length ? <b>{n(order.length)}</b> : null}</li>
          <li className={targets.length ? 'ok' : src && order.length ? 'now' : ''}><i>3</i>Paste into{targets.length ? <b>{n(targets.length)}</b> : null}</li>
          <li className={real.length && step === 'pick' ? 'now' : real.length ? 'ok' : ''} title="Untick a cell where that version keeps its own value"><i>4</i>Untick cells{nSkipped ? <b>{n(nSkipped)} not pasted</b> : null}</li>
          <li className={step === 'preview' ? 'now' : ''}><i>5</i>Preview</li>
        </ol>
        {step === 'pick' ? (
          <XScroll sc={sc} label="the song’s rows">
            <table className="fx cp-t">
              <thead><tr>
                <th className="fx-f cp-f">
                  <label className="cp-all"><input type="checkbox" disabled={!src} checked={!!src && picked.length === fields.length} onChange={(e) => setPicked(e.target.checked ? fields.map((f) => f.id) : [])} />Every field</label>
                </th>
                {cols.map((c) => {
                  const isFrom = c.key === from, isTo = to.includes(c.key) && !isFrom
                  return (
                    <th key={c.key} className={`cp-col fx-col ${isFrom ? 'cp-from' : ''} ${isTo ? 'cp-to' : ''}`}>
                      <span className={`cv-badge ${badgeOf(c.tone)}`}>{c.label}</span>
                      {c.note && <small className="muted cp-note">{c.note}</small>}
                      <span className="cp-acts">
                        <label className={`cp-pick ${isFrom ? 'on' : ''}`}><input type="radio" name="cp-from" checked={isFrom} onChange={() => { setFrom(c.key); setTo((x) => x.filter((k) => k !== c.key)) }} />Copy from</label>
                        <label className={`cp-pick ${isTo ? 'on' : ''} ${canPaste(c) ? '' : 'off'}`} title={canPaste(c) ? 'Paste the ticked fields here' : isFrom ? 'Copied from here' : 'Can only be copied from'}>
                          <input type="checkbox" disabled={!canPaste(c)} checked={isTo} onChange={() => flip(to, setTo, c.key)} />Paste here</label>
                      </span>
                    </th>)
                })}
              </tr></thead>
              <tbody>
                {fields.map((f) => {
                  const on = picked.includes(f.id)
                  return (
                    <tr key={f.id} className={on ? 'cp-on' : ''}>
                      <th className="fx-f cp-f"><label><input type="checkbox" disabled={!src} checked={on} onChange={() => flip(picked, setPicked, f.id)} />{f.label}</label></th>
                      {cols.map((c) => cellOf(c, f))}
                    </tr>)
                })}
              </tbody>
            </table>
          </XScroll>
        ) : (
          <div className="cp-preview">
            {plan.map((r) => (
              <section key={r.col.key} className="cp-card">
                <header><span className={`cv-badge ${badgeOf(r.col.tone)}`}>{r.col.label}</span>
                  {r.col.note && <small className="muted">{r.col.note}</small>}<span className="grow" />
                  <small className="muted">{n(fieldsFor(plan, r.col.key).length)} change{fieldsFor(plan, r.col.key).length === 1 ? '' : 's'} · from {src?.label}</small></header>
                <dl>{r.changes.map((c) => (
                  <div key={c.field} className={!c.can || (c.skip && !c.same) ? 'cp-skip' : c.same ? 'cp-same' : 'cp-new'}>
                    <dt>{label(c.field)}</dt>
                    <dd className={mono(c.field) ? 'mono' : ''}>{!c.can ? <><span>{show(c.before)}</span><small className="muted"> – cannot be changed on this row</small></>
                      : c.same ? <><span>{show(c.after)}</span><small className="muted"> – the same already</small></>
                      : c.skip ? <><span>{show(c.before)}</span><small className="muted"> – not pasted, kept as it is (cell unticked)</small></>
                        : <><s className="cp-was">{show(c.before)}</s><ArrowRight size={13} className="cp-arrow" /><b className="cp-now">{show(c.after)}</b></>}</dd>
                  </div>))}</dl>
              </section>))}
            {!real.length ? <p className="cv-none">Nothing to change – the versions picked have these values already.</p>
              : <p className="cp-undo muted"><Check size={13} />Undo can take it back afterwards.</p>}
          </div>
        )}
        <div className="modal-actions cp-foot">
          {step === 'pick' ? <>
            {why ? <span className="muted cp-why">{why}{!pasteable.length && from ? ' – no other row here can take a value' : ''}</span> : <span className="muted cp-why">{n(order.length)} field{order.length === 1 ? '' : 's'} from {src!.label} into {n(targets.length)} version{targets.length === 1 ? '' : 's'} · {n(real.length)} value{real.length === 1 ? '' : 's'} to paste{nSkipped ? ` · ${n(nSkipped)} not pasted` : ''} – untick a cell to keep its value</span>}
            <span className="grow" />
            <button type="button" className="btn ghost" onClick={close}>Cancel</button>
            <button type="button" className="btn primary" disabled={!!why} onClick={() => setStep('preview')}>Preview<ArrowRight size={14} /></button>
          </> : <>
            <button type="button" className="btn ghost" onClick={() => setStep('pick')}><ArrowLeft size={14} />Back</button>
            <span className="grow" />
            <span className="muted cp-why">{n(real.length)} value{real.length === 1 ? '' : 's'} to paste{nSkipped ? ` · ${n(nSkipped)} not pasted` : ''}</span>
            <button type="button" className="btn primary" disabled={busy || !real.length} onClick={() => void paste()}>
              {busy ? <span className="spinner small" /> : <ClipboardPaste size={15} />}Paste into {n(targets.length)} version{targets.length === 1 ? '' : 's'}</button>
          </>}
        </div>
      </div>
    </div>, document.body)
}
