import { createContext, useContext, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Check, Search, TriangleAlert, X } from 'lucide-react'
import { FileButton, onBackdrop, usePopup } from '../../components/ui'
import { api } from '../../lib/api'
import { useToast } from '../../lib/toast'
import type { SharedSong } from '../../lib/api'
import { n } from './Block'
import { keepSongs } from './recheckModel'

/** Where the song review is on the page: its songs are opened there, and it loads again after an answer given here. */
export const ReviewContext = createContext<{ open: (family: string) => void; reload: () => Promise<unknown> | void; kept?: Record<string, string[]> } | null>(null)

/** v3.8.0: before the stage 1 LNV is downloaded: the songs whose Other version has the Original's ISRC. Each is opened and
 *  checked, or goes on with the same ISRC – then it is never listed again (for that ISRC). close(true): answers were saved. */
export function SameIsrcSongs({ clientId, songs, url, close, left }: {
  clientId: number; songs: SharedSong[]; url: string; close: (changed: boolean) => void
  /** closes what is under it too, when a song is opened */
  left?: () => void
}) {
  const review = useContext(ReviewContext)
  const navigate = useNavigate()
  const toast = useToast()
  const [ok, setOk] = useState<string[]>([])   // the songs answered here
  const [busy, setBusy] = useState(false)
  const shut = () => close(ok.length > 0)
  usePopup(true, shut)
  const open = songs.filter((s) => !ok.includes(s.family))
  const proceed = async (which: SharedSong[]) => {
    if (!which.length) return true
    setBusy(true)
    try {
      const { blocked } = await api.mergeSave(clientId, keepSongs(which, review?.kept))
      const stopped = new Set(blocked.map((b) => b.song))
      setOk((x) => [...x, ...which.map((s) => s.family).filter((k) => !stopped.has(`f:${k}`))])
      void review?.reload()
      if (blocked.length) toast(`Not saved – ${blocked.map((b) => `“${b.title}” is open with ${b.by || 'somebody else'}`).join(', ')}`, 'bad')
      return !blocked.length
    } catch (e) { toast((e as Error).message, 'bad'); return false } finally { setBusy(false) }
  }
  const check = (s: SharedSong) => {
    shut()
    left?.()
    if (review) return review.open(s.family)
    try { localStorage.setItem(`mrm-place-${clientId}`, `f:${s.family}`) } catch { /* private mode */ }
    navigate(`/clients/${clientId}?step=2`)
  }
  return createPortal(
    <div className="modal-backdrop" onClick={onBackdrop(shut)}>
      <div className="modal ir" role="dialog" aria-modal="true" aria-label="Songs with the same ISRC" onClick={(e) => e.stopPropagation()}>
        <header className="lp-head">
          <div className="modal-icon"><TriangleAlert size={20} /></div>
          <div className="grow"><h2>{open.length ? `${n(open.length)} song${open.length > 1 ? 's' : ''} with the same ISRC twice` : 'Every song is confirmed'}</h2>
            <p className="muted">{open.length ? 'An Other version has the ISRC of its Original. Check the songs, or proceed with the same ISRC – a song you proceed with is not listed again.' : 'The LNV can be downloaded.'}</p></div>
          <button type="button" className="sm-nav" onClick={shut} aria-label="Close"><X size={16} /></button>
        </header>
        {open.length > 0 && <ul className="ir-list">{open.map((s) => (
          <li key={s.family}>
            <div className="ir-song"><b>{s.title}</b><span className="lp-kind-chip orig">Original</span></div>
            <ul className="ir-vers">{s.versions.map((v) => (
              <li key={v.row}>{v.title} <span className="lp-kind-chip ver">{v.kind || 'Other version'}</span> <small className="muted">{v.lnv ? `LNV row ${v.lnv}` : 'New row'}{v.film ? ` · ${v.film}` : ''}</small> <b className="mono">{v.shared.join(' | ')}</b></li>))}</ul>
            <div className="cls-btns">
              <button type="button" className="btn sm" disabled={busy} onClick={() => check(s)}><Search size={14} />Check this song</button>
              <button type="button" className="btn sm" disabled={busy} onClick={() => void proceed([s])}><Check size={14} />Proceed with same ISRC</button>
            </div>
          </li>))}</ul>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={shut}>Cancel</button>
          <FileButton className="primary" url={url} gate={() => proceed(open)} done={() => close(true)}
            title={open.length ? 'Every song listed keeps the same ISRC, and the LNV is downloaded' : undefined}>{open.length > 1 ? `Proceed with all ${n(open.length)} & download` : open.length ? 'Proceed & download' : 'Download'}</FileButton>
        </div>
      </div>
    </div>,
    document.body,
  )
}
