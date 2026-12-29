import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ChevronRight, Ellipsis, FilePlus2, Pencil, Search } from 'lucide-react'
import { usePopup } from '../../components/ui'
import { TypeIn } from './EditParts'
import type { SplitSrc } from './splitModel'
import { useWebFind } from './WebSearch'

/** v3.6.0: an ISRC cell with several ISRCs has ⋯ in place of its pencil and search icons: first which ISRC, then what to
 *  do with it – Edit, Search, Create new metadata (a song of its own – NewMetadata.tsx). */

export const SplitContext = createContext<{ open: (src: SplitSrc, isrc: string) => void; busy: boolean } | null>(null)

/** Is ⋯ shown for this cell? (Two ISRCs or more, inside a song's screen.) */
export const useIsrcMore = (fl: string, v: string[]) => { const ctx = useContext(SplitContext); return !!ctx && fl === 'ISRC' && v.length > 1 }

export function IsrcMore({ v, src, save, where, children }: {
  v: string[]; src: SplitSrc; save: (v: string[]) => void; where?: string; children?: ReactNode
}) {
  const ctx = useContext(SplitContext)
  const web = useWebFind()
  const btn = useRef<HTMLButtonElement>(null)
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)
  const [one, setOne] = useState<string | null>(null)
  const [typing, setTyping] = useState<string | null>(null)
  if (typing) return <TypeIn fl="ISRC" initial={typing} now={[typing]} where={where} must="" done={(x) => {
    const was = typing
    setTyping(null)
    if (x) save([...new Set(v.flatMap((i) => i === was ? x : [i]))])
  }} />
  const open = () => { const b = btn.current!.getBoundingClientRect(); setOne(null); setAt({ left: b.right, top: b.bottom + 4 }) }
  const close = () => setAt(null)
  const act = (go: () => void) => { close(); go() }
  return (
    <div className="fe">
      <span className="fe-text">{v.join(' | ')}{children}</span>
      <button ref={btn} type="button" className="fe-btn pen im-btn" disabled={ctx?.busy} onClick={open} aria-haspopup="menu" aria-expanded={!!at}
        aria-label={`Work on one of ${v.length} ISRCs`} title="Pick an ISRC: edit it, search it, or create new metadata from it"><Ellipsis size={15} /></button>
      {at && <Menu at={at} close={close}>
        {one == null ? <>
          <p className="im-head">Which ISRC?</p>
          {v.map((x) => <button key={x} type="button" role="menuitem" className="fam-menu-item" onClick={() => setOne(x)}><span><b className="mono">{x}</b></span><ChevronRight size={15} /></button>)}
        </> : <>
          <p className="im-head"><button type="button" className="fe-btn" onClick={() => setOne(null)} aria-label="Another ISRC" title="Another ISRC"><ArrowLeft size={14} /></button><b className="mono">{one}</b></p>
          <button type="button" role="menuitem" className="fam-menu-item" onClick={() => act(() => setTyping(one))}><Pencil size={15} /><span><b>Edit</b><small>Change this ISRC only</small></span></button>
          {web && <button type="button" role="menuitem" className="fam-menu-item" onClick={() => act(() => web(one))}><Search size={15} /><span><b>Search</b><small>What the web has for it</small></span></button>}
          <button type="button" role="menuitem" className="fam-menu-item" onClick={() => act(() => ctx!.open(src, one))}><FilePlus2 size={15} /><span><b>Create new metadata</b><small>A song of its own – it leaves this cell</small></span></button>
        </>}
      </Menu>}
    </div>
  )
}

/** In <body>: the table it stands in scrolls and would cut it. */
function Menu({ at, close, children }: { at: { left: number; top: number }; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: 0, top: 0 })
  usePopup(true, close)
  useLayoutEffect(() => {
    const el = ref.current!, fit = () => setPos({ left: Math.max(8, Math.min(at.left - el.offsetWidth, window.innerWidth - el.offsetWidth - 8)),
      top: Math.max(8, Math.min(at.top, window.innerHeight - el.offsetHeight - 8)) })
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [at])
  return createPortal(
    <div className="im-back" onPointerDown={(e) => { if (e.target === e.currentTarget) close() }} onClick={(e) => e.stopPropagation()}>
      <div ref={ref} className="im-menu" role="menu" aria-label="Work on an ISRC" style={pos}>{children}</div>
    </div>, document.body)
}
