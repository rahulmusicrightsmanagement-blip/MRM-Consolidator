import { useState } from 'react'
import { ArrowRight, Check, CircleCheck, Search, TriangleAlert, X } from 'lucide-react'
import { onBackdrop, usePopup } from '../../components/ui'
import { n } from './Block'
import type { RecheckAnswer, Shared } from './recheckModel'

/** v3.7.0: asked before a song can be saved to the LNV (from its preview): these Other versions have the Original's ISRC. Each one is merged into
 *  the Original (an alternative title), or kept with the same ISRC – or looked at again. */
export function IsrcRecheck({ title, rows, busy, close, recheck, save }: {
  title: string; rows: Shared[]; busy: boolean; close: () => void; recheck: () => void; save: (answers: Record<string, RecheckAnswer>) => void
}) {
  const [answers, setAnswers] = useState<Record<string, RecheckAnswer>>({})
  usePopup(true, close)
  const left = rows.filter((r) => !answers[r.key]).length
  const btn = (r: Shared, a: RecheckAnswer, text: string, why: string) => (
    <button type="button" className={`cls-btn ${a === 'original' ? 'exact' : 'version'} ${answers[r.key] === a ? 'on' : ''}`} aria-pressed={answers[r.key] === a} title={why} disabled={busy}
      onClick={() => setAnswers((x) => ({ ...x, [r.key]: a }))}>{answers[r.key] === a ? <CircleCheck size={14} /> : <ArrowRight size={14} />}{text}</button>
  )
  return (
    <div className="modal-backdrop" onClick={onBackdrop(close)}>
      <div className="modal ir" role="dialog" aria-modal="true" aria-label="Same ISRC as the Original" onClick={(e) => e.stopPropagation()}>
        <header className="lp-head">
          <div className="modal-icon"><TriangleAlert size={20} /></div>
          <div className="grow"><h2>Recheck: same ISRC as the Original</h2>
            <p className="muted">{rows.length === 1 ? 'An Other version has' : `${n(rows.length)} Other versions have`} the ISRC of the Original “{title}”. Another version rarely has the same ISRC.</p></div>
          <button type="button" className="sm-nav" onClick={close} aria-label="Close"><X size={16} /></button>
        </header>
        <ul className="ir-list">{rows.map((r) => (
          <li key={r.key} className={answers[r.key] ? 'done' : ''}>
            <div className="ir-song"><b>{r.title}</b><span className="lp-kind-chip ver">{r.kind}</span><small className="muted">{[r.label, r.film, r.singers].filter(Boolean).join(' · ')}</small></div>
            <div className="ir-isrc">Same ISRC: <b className="mono">{r.shared.join(' | ')}</b></div>
            <div className="cls-btns" role="group" aria-label={`What becomes of “${r.title}”`}>
              {r.canMove && btn(r, 'original', 'Move to Original as alternate title', 'One row in the LNV: merged into the Original, this title in its Alternative work name')}
              {btn(r, 'keep', 'Keep in Other version, same ISRC', 'A row of its own, with the same ISRC as the Original')}
            </div>
          </li>))}</ul>
        <div className="modal-actions">
          <button type="button" className="btn" disabled={busy} onClick={recheck} title="Nothing is saved as completed – the Other versions open, to check or correct them"><Search size={15} />Recheck the songs</button>
          <button type="button" className="btn primary" disabled={busy || left > 0} onClick={() => save(answers)}
            title={left ? `Answer ${left === 1 ? 'the one' : `the ${n(left)}`} left first` : 'Then the song can be saved to the LNV'}><Check size={15} />Confirm</button>
        </div>
      </div>
    </div>
  )
}
