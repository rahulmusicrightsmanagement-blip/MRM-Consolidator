import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { ArrowRight, Check, CircleCheckBig, Eye, Flag, RotateCcw, Search, TriangleAlert, X } from 'lucide-react'
import { Button, ConfirmDialog, Dropdown, FileButton, InfoTip, onBackdrop, usePopup } from '../../components/ui'
import { api } from '../../lib/api'
import type { LnvOrder, LnvPreviewT, LnvRows, SharedSong } from '../../lib/api'
import { SameIsrcSongs } from './SameIsrcSongs'
import { fmtDate } from '../../lib/client'
import { colourCounts } from '../../lib/lnvColours'
import type { Stage1Done } from '../../types'
import { n } from './Block'

/** The two LNVs of a client: stage 1 – the LNV with Muso vs LNV's (step 2's) answers written in – and stage 2 – the one
 *  LNV vs IPRS (step 3) checks: step 2's result, kept when step 2 is marked completed, or a corrected one uploaded in
 *  its place. */

const ORDER_KEY = 'mrm-lnv-order'
function useLnvOrder(): [LnvOrder, (o: LnvOrder) => void] {
  const [o, setO] = useState<LnvOrder>(() => { try { return localStorage.getItem(ORDER_KEY) === 'album' ? 'album' : 'song' } catch { return 'song' } })
  return [o, (x) => { setO(x); try { localStorage.setItem(ORDER_KEY, x) } catch { /* private mode */ } }]
}

const ROWS_KEY = 'mrm-lnv-rows'
/** Which rows the stage 1 download holds – the songs checked in step 2, only the completed ones, or every row of the
 *  LNV – kept for next time. */
function useLnvRows(): [LnvRows, (r: LnvRows) => void] {
  const [r, setR] = useState<LnvRows>(() => { try { const x = localStorage.getItem(ROWS_KEY); return x === 'all' || x === 'completed' ? x : 'checked' } catch { return 'checked' } })
  return [r, (x) => { setR(x); try { localStorage.setItem(ROWS_KEY, x) } catch { /* private mode */ } }]
}
const ROWS = [
  { value: 'completed' as const, label: 'Completed songs', hint: 'Only the songs saved to the LNV after their preview – numbered 1, 2, 3 …' },
  { value: 'checked' as const, label: 'Checked songs', hint: 'Every song checked in step 2, completed or not – numbered 1, 2, 3 …' },
  { value: 'all' as const, label: 'Every row', hint: 'The whole LNV with the answers – what goes on to LNV vs IPRS' },
]
/** A cell's colour in the file (v2.4.0): the app's (filled or changed, a row added, entered twice), the LNV's own rule
 *  on two rows with one title, or the LNV's own colour (painted with its very colour). */
const markClass = (m?: string) => !m ? '' : m.startsWith('own') ? 'lpa-own' : `lpa-${m}`
/** width of the hover box with a colour's count by column (the CSS's .lpa-tip) */
const TIP_W = 400
const ROWS_NAME: Record<LnvRows, string> = { completed: 'Completed songs', checked: 'Checked songs', all: 'Every row' }

const ORDERS = [
  { value: 'song' as const, label: 'Songs A–Z', hint: "By song title – each song's rows together, its main version first" },
  { value: 'album' as const, label: 'Albums A–Z', hint: 'By album (film), then song – rows with no album last' },
]

/** Download the stage 1 LNV, the rows in the order picked: by song or by album. */
export function Stage1Download({ clientId, before, primary, label = 'Download stage 1 LNV' }: {
  clientId: number; before?: () => Promise<boolean>; primary?: boolean; label?: string
}) {
  const [order, setOrder] = useLnvOrder()
  const [rows, setRows] = useLnvRows()
  const [looking, setLooking] = useState(false)
  // v3.8.0: before the file: the songs whose Other version has the Original's ISRC
  const [shared, setShared] = useState<SharedSong[] | null>(null)
  const gate = async () => { const x = await api.stage1Shared(clientId, rows); if (x.length) setShared(x); return !x.length }
  return (
    <span className="lnv-dl">
      <Dropdown className="lnv-dl-order" label="Which rows" value={rows} options={ROWS} onChange={setRows} menuWidth={320}
        shown={<>{ROWS_NAME[rows]}</>} />
      <Dropdown className="lnv-dl-order" label="Order of the rows" value={order} options={ORDERS} onChange={setOrder} menuWidth={300}
        shown={<>Order: {order === 'album' ? 'Albums A–Z' : 'Songs A–Z'}</>} />
      <button type="button" className="btn" onClick={() => setLooking(true)} title="See every row of the file before downloading it"><Eye size={15} />Preview</button>
      <FileButton className={primary ? 'primary' : ''} url={api.stage1Url(clientId, order, rows)} before={before} gate={gate}
        title={`${rows === 'all' ? "The client's whole LNV" : rows === 'completed' ? 'The songs completed in step 2' : 'The songs checked in step 2'} with step 2's answers, ${order === 'album' ? 'sorted by album, then song' : 'sorted by song'} – takes a few seconds`}>{label}</FileButton>
      {looking && <Stage1Preview clientId={clientId} before={before} close={() => setLooking(false)} />}
      {shared && <SameIsrcSongs clientId={clientId} songs={shared} url={api.stage1Url(clientId, order, rows)} close={() => setShared(null)} />}
    </span>
  )
}

/** v2.3.0: every row of the stage 1 LNV before it is downloaded – read back from the very file the download gives, so
 *  what is seen is what is downloaded. Which rows (completed songs, checked songs, every row) and their order (songs or
 *  albums A–Z) are picked here, then the file downloads as shown. */
export function Stage1Preview({ clientId, before, close, rows: start }: {
  clientId: number; before?: () => Promise<boolean>; close: () => void
  /** the rows to start with (the song list's filter): else the ones picked last time */
  rows?: LnvRows
}) {
  const [order, setOrder] = useLnvOrder()
  const [kept, setKept] = useLnvRows()
  const [rows, setRowsHere] = useState<LnvRows>(start ?? kept)
  const setRows = (r: LnvRows) => { setRowsHere(r); setKept(r) }
  const [got, setGot] = useState<{ key: string; data?: LnvPreviewT; error?: string } | null>(null)
  const [q, setQ] = useState('')
  // v3.8.0: the songs whose Other version has the Original's ISRC – shown here, and asked before the download
  const [asking, setAsking] = useState(false)
  const [answered, setAnswered] = useState(0)
  const key = `${rows}|${order}|${answered}`
  useEffect(() => {
    let live = true
    void (async () => {
      try {
        if (before && !(await before())) throw new Error('Your latest changes could not be saved – try again.')
        const data = await api.stage1Preview(clientId, order, rows)
        if (live) setGot({ key, data })
      } catch (e) { if (live) setGot({ key, error: (e as Error).message }) }
    })()
    return () => { live = false }
  }, [key])   // eslint-disable-line react-hooks/exhaustive-deps
  usePopup(!asking, close)
  const ready = got?.key === key ? got : null
  const data = ready?.data
  const shared = data?.shared ?? []
  const bad = new Map(shared.flatMap((s) => [[s.row, s.isrcs] as const, ...s.versions.map((v) => [v.row, v.shared] as const)]))
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const shown = (data?.rows ?? []).filter((r) => !words.length || words.every((w) => Object.values(r).some((v) => typeof v === 'string' && v.toLowerCase().includes(w))))
  // v2.5.1: cells in each colour (in the rows shown), and on hover column by column
  const counts = useMemo(() => colourCounts(shown, data?.columns ?? []), [data, q])   // eslint-disable-line react-hooks/exhaustive-deps
  const legend = useRef<HTMLDivElement>(null)
  const [tip, setTip] = useState<{ key: string; left: number; top: number } | null>(null)
  const showTip = (key: string, el: HTMLElement) => {
    const box = legend.current?.getBoundingClientRect()
    if (!box) return
    const r = el.getBoundingClientRect()
    setTip({ key, left: Math.max(8, Math.min(r.left - box.left, box.width - TIP_W - 8)), top: r.bottom - box.top + 6 })
  }
  const wide = (c: string) => ['Work*', 'Alternate Work', 'Movie Name *', 'Alternate Movie Name', 'Orginal Title', 'Singer', 'Composer', 'Lyricist', 'Publisher', 'Remark'].includes(c)
  return createPortal(
    <div className="modal-backdrop" onClick={onBackdrop(close)}>
      <div className="modal lp lpa" role="dialog" aria-modal="true" aria-label="The stage 1 LNV before downloading it" onClick={(e) => e.stopPropagation()}>
        <header className="lp-head">
          <div className="modal-icon primary"><Eye size={20} /></div>
          <div className="grow">
            <h2>The stage 1 LNV – before you download it
              <InfoTip label="What this preview shows">Every row exactly as the file has it (the LNV Final Format’s columns; Checked as and Row in the uploaded LNV from its MRM details sheet). Pick the rows and their order, then download. Hover a colour below for what it means and its cells column by column.</InfoTip></h2>
          </div>
          <button type="button" className="sm-nav" onClick={close} aria-label="Close"><X size={16} /></button>
        </header>
        <div className="lpa-tools">
          <Dropdown className="lnv-dl-order" label="Which rows" value={rows} options={ROWS} onChange={setRows} menuWidth={320} shown={<>{ROWS_NAME[rows]}</>} />
          <Dropdown className="lnv-dl-order" label="Order of the rows" value={order} options={ORDERS} onChange={setOrder} menuWidth={300}
            shown={<>Order: {order === 'album' ? 'Albums A–Z' : 'Songs A–Z'}</>} />
          <label className="cs-search lpa-search"><Search size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a song, ISRC, name…" aria-label="Find in the preview" /></label>
          <span className="grow" />
          {data && <span className="muted">{n(shown.length)}{shown.length !== data.total ? ` of ${n(data.total)}` : ''} row{data.total === 1 ? '' : 's'}</span>}
        </div>
        {shared.length > 0 && <div className="lp-same" role="alert"><TriangleAlert size={17} />
          <span><b>{n(shared.length)} song{shared.length > 1 ? 's' : ''} not ready – an Other version has the Original’s ISRC.</b> Check {shared.length > 1 ? 'them' : 'it'}, or confirm the same ISRC. Marked red below.</span>
          <button type="button" className="btn sm" onClick={() => setAsking(true)}>See the song{shared.length > 1 ? 's' : ''}</button></div>}
        {data?.colours && <div className="lpa-legend" ref={legend} role="list" aria-label="What the colours mean – hover a colour for its count by column">
          {data.colours.map((c) => {
            const k = counts[c.key]
            return (
              <span key={c.key} role="listitem" tabIndex={0} aria-describedby={tip?.key === c.key ? 'lpa-tip' : undefined}
                onMouseEnter={(e) => showTip(c.key, e.currentTarget)} onFocus={(e) => showTip(c.key, e.currentTarget)}
                onMouseLeave={() => setTip(null)} onBlur={() => setTip(null)}>
                <i className={`lpa-sw sw-${c.key}`} style={c.key === 'own' ? { background: `#${c.rgb}` } : undefined} />
                <b>{c.name}</b><em className={`lpa-n ${k ? '' : 'zero'}`}>{n(k?.cells)}</em>
              </span>
            )
          })}
          {tip && (() => {
            const c = data.colours.find((x) => x.key === tip.key)!
            const k = counts[tip.key]
            return (
              <div id="lpa-tip" role="tooltip" className="lpa-tip" style={{ left: tip.left, top: tip.top, background: `#${c.rgb}` }}>
                <p className="lpa-tip-means"><b>{c.name}</b> – {c.means}</p>
                <p><b>{n(k?.cells)}</b> cell{k?.cells === 1 ? '' : 's'} in this colour{k ? ` · in ${n(k.rows)} row${k.rows === 1 ? '' : 's'}` : ''}{words.length ? ' found' : ''}</p>
                {k ? <ul>{k.cols.map((x) => <li key={x.col}><span>{x.col}</span><b>{n(x.n)}</b></li>)}</ul>
                  : <p className="lpa-tip-none">No cell in this colour{words.length ? ' in the rows found' : ''}.</p>}
              </div>
            )
          })()}
        </div>}
        {!ready ? <div className="loading"><span className="spinner" />Preparing the file – a few seconds…</div>
          : ready.error ? <div className="alert bad">{ready.error}</div>
            : !data!.rows.length ? <p className="cv-none">No row – {rows === 'completed' ? 'no song is completed yet: save a song to the LNV from its preview.' : rows === 'checked' ? 'no song is checked yet.' : 'the LNV is empty.'}</p>
              : (
                <div className="lp-wrap lpa-wrap">
                  <table className="lp-t lpa-t">
                    <thead><tr><th className="lp-row">Row</th>{data!.columns.map((c) => <th key={c} className={wide(c) ? 'lpa-wide' : ''}>{c}</th>)}</tr></thead>
                    <tbody>{shown.map((r) => (
                      <tr key={r.row} className={r['Track version'] === 'Original' ? 'lp-keep' : r['Track version'] ? 'lp-version' : ''}>
                        <th className="lp-row"><b>{r.row}</b>{r.changes.length > 0 && <small className="lpa-ch" title={r.changes.join('\n')}>{n(r.changes.length)} change{r.changes.length > 1 ? 's' : ''}</small>}</th>
                        {data!.columns.map((c) => <td key={c} className={`${c === 'ISRC' ? 'mono' : c === 'Work*' ? 'lp-title' : ''} ${markClass(r.marks?.[c])} ${c === 'ISRC' && bad.has(r.row) ? 'lp-dup' : ''}`}
                          style={r.marks?.[c]?.startsWith('own:') ? { background: `#${r.marks[c].slice(4)}` } : undefined}
                          title={r.marks?.[c] ? data!.colours?.find((x) => x.key === r.marks![c].split(':')[0])?.means : undefined}>
                          {c === 'Track version' && r[c] ? <span className={`lp-kind-chip ${r[c] === 'Original' ? 'orig' : 'ver'}`}>{r[c]}</span> : r[c] || <span className="muted">—</span>}</td>)}
                      </tr>))}</tbody>
                  </table>
                </div>
              )}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={close}>Close</button>
          <FileButton className="primary" url={api.stage1Url(clientId, order, rows)} before={before}
            gate={async () => { if (shared.length) setAsking(true); return !shared.length }}
            title="The file shown here, as an Excel download">Download {ROWS_NAME[rows].toLowerCase()} · {order === 'album' ? 'albums A–Z' : 'songs A–Z'}</FileButton>
        </div>
      </div>
      {asking && shared.length > 0 && <SameIsrcSongs clientId={clientId} songs={shared} url={api.stage1Url(clientId, order, rows)}
        close={(changed) => { setAsking(false); if (changed) setAnswered((x) => x + 1) }} left={close} />}
    </div>,
    document.body,
  )
}

/** The end of Muso vs LNV: mark it completed – its LNV goes on to LNV vs IPRS as the stage 2 LNV – or, once done, when
 *  and by whom, open it again, and the download. needs: songs with no answer yet. flush saves the answers waiting. */
export function CompleteBar({ clientId, stage1, needs, flush, complete }: {
  clientId: number; stage1: Stage1Done | null; needs: number; flush: () => Promise<boolean>
  complete: (done: boolean) => Promise<boolean>
}) {
  const [ask, setAsk] = useState<'done' | 'reopen' | null>(null)
  const [busy, setBusy] = useState(false)
  const go = async (done: boolean) => {
    setBusy(true)
    try { if (!done || await flush()) await complete(done) } finally { setBusy(false); setAsk(null) }
  }
  return (
    <div className={`lnv-bar ${stage1 ? 'done' : ''} ${stage1?.changed ? 'stale' : ''}`}>
      <span className="lnv-bar-icon" aria-hidden>{stage1 ? <CircleCheckBig size={20} /> : <Flag size={18} />}</span>
      <div className="lnv-bar-text">
        {stage1 ? <>
          <b>Muso vs LNV completed<span className="lnv-stage">Stage 1 LNV</span>
            <InfoTip label="What completed means">Its LNV is the stage 2 LNV in LNV vs IPRS. Answers changed later go into it only when you complete the step again.</InfoTip></b>
          <span>{fmtDate(stage1.done_at)}{stage1.by ? ` · by ${stage1.by}` : ''}</span>
          {stage1.changed && <span className="t-warn">Answers changed since then – complete again to put them into the stage 2 LNV.</span>}
        </> : <>
          <b>{needs ? `${n(needs)} song${needs === 1 ? '' : 's'} still need an answer` : 'Every song answered'}<span className="lnv-stage">Stage 1 LNV</span>
            <InfoTip label="When to mark it completed">When the checks are done, mark it completed: the LNV with these answers goes on to LNV vs IPRS as the stage 2 LNV.</InfoTip></b>
        </>}
      </div>
      <div className="lnv-bar-acts">
        <Stage1Download clientId={clientId} before={flush} />
        {stage1 ? <>
          {stage1.changed && <Button variant="primary" disabled={busy} icon={busy ? <span className="spinner small" /> : <Check size={15} />} onClick={() => go(true)}>Complete again</Button>}
          <Link className="btn" to={`/iprs?client=${clientId}`}>LNV vs IPRS<ArrowRight size={15} /></Link>
          <Button variant="ghost" disabled={busy} icon={<RotateCcw size={14} />} onClick={() => setAsk('reopen')}>Reopen</Button>
        </> : (
          <Button variant="primary" className="lnv-complete" disabled={busy} icon={busy ? <span className="spinner small" /> : <Check size={15} />}
            onClick={() => needs ? setAsk('done') : go(true)}>{busy ? 'Completing…' : 'Mark as completed'}</Button>
        )}
      </div>
      <ConfirmDialog open={ask === 'done'} tone="primary" title="Complete Muso vs LNV?" confirmLabel="Complete anyway"
        onCancel={() => setAsk(null)} onConfirm={() => go(true)}>
        <p><b>{n(needs)}</b> song{needs === 1 ? ' has' : 's have'} no answer yet. Where the app has an answer it is used; a new song with none stays out of the LNV.</p>
        <p>The LNV with these answers becomes the stage 2 LNV, the one LNV vs IPRS checks.</p>
      </ConfirmDialog>
      <ConfirmDialog open={ask === 'reopen'} tone="primary" title="Open Muso vs LNV again?" confirmLabel="Reopen"
        onCancel={() => setAsk(null)} onConfirm={() => go(false)}>
        <p>The client goes back to step 2. The stage 2 LNV stays as it is until step 2 is completed again.</p>
      </ConfirmDialog>
    </div>
  )
}
