import { useEffect, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

/** v3.0.1 – a table scrolled across (LNV vs IPRS), the Muso vs LNV way and more: hold the mouse on it and drag (the left
 *  button away from a button or a box – the right button anywhere), the ← → keys while it is on screen, the arrow
 *  buttons (one column at a time), and a scroll bar on top as well as below. */
export function useXScroll(reset: string, item = '.fx-col') {
  const ref = useRef<HTMLDivElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const [edge, setEdge] = useState({ start: true, end: true, width: 0 })
  const measure = () => {
    const w = ref.current
    if (!w) return
    if (top.current && Math.abs(top.current.scrollLeft - w.scrollLeft) > 1) top.current.scrollLeft = w.scrollLeft
    setEdge({ start: w.scrollLeft <= 1, end: w.scrollLeft + w.clientWidth >= w.scrollWidth - 1, width: w.scrollWidth })
  }
  /** the bar on top moved: the table follows */
  const fromTop = () => {
    const w = ref.current, t = top.current
    if (w && t && Math.abs(w.scrollLeft - t.scrollLeft) > 1) w.scrollLeft = t.scrollLeft
  }
  const go = (dir: number) => {
    const w = ref.current
    if (!w) return
    w.scrollBy({ left: dir * (w.querySelector<HTMLElement>(item)?.offsetWidth ?? 300), behavior: 'smooth' })
  }
  useEffect(() => {
    if (ref.current) ref.current.scrollLeft = 0
    measure()
    const w = ref.current
    const ro = w ? new ResizeObserver(measure) : null
    if (w && ro) { ro.observe(w); const t = w.querySelector('table'); if (t) ro.observe(t) }
    return () => ro?.disconnect()
  }, [reset])   // eslint-disable-line react-hooks/exhaustive-deps
  const goRef = useRef(go)
  goRef.current = go
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.drawer, .modal')) return
      const t = e.target as HTMLElement
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable) return
      const w = ref.current
      if (!w || w.scrollWidth <= w.clientWidth) return
      const r = w.getBoundingClientRect()
      if (r.bottom < 0 || r.top > window.innerHeight) return
      // several tables on screen: the one across the middle of it
      const others = [...document.querySelectorAll<HTMLElement>('.fx-wrap')].filter((x) => x !== w && x.scrollWidth > x.clientWidth)
        .filter((x) => { const b = x.getBoundingClientRect(); return b.bottom > 0 && b.top < window.innerHeight })
      const mid = window.innerHeight / 2
      if (others.length && !(r.top <= mid && r.bottom >= mid)) return
      e.preventDefault()
      goRef.current(e.key === 'ArrowLeft' ? -1 : 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // hold and drag – the right button never opens the browser's menu over the table (unless text is selected to copy)
  const dragged = useRef(false)
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    const w = ref.current
    if (!w || e.pointerType === 'touch' || w.scrollWidth <= w.clientWidth) return
    const right = e.button === 2
    if (!right && (e.button !== 0 || (e.target as HTMLElement).closest('button, a, input, select, textarea, label'))) return
    const x0 = e.clientX, left0 = w.scrollLeft
    let moved = false
    dragged.current = false
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0
      if (!moved && Math.abs(dx) < 4) return
      if (!moved) { moved = true; dragged.current = true; w.classList.add('dragging'); window.getSelection()?.removeAllRanges() }
      w.scrollLeft = left0 - dx
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      w.classList.remove('dragging')
      if (!moved || right) return
      const eat = (ev: MouseEvent) => { ev.stopPropagation(); ev.preventDefault() }   // a drag is no click on what it ends over
      window.addEventListener('click', eat, { capture: true, once: true })
      window.setTimeout(() => window.removeEventListener('click', eat, { capture: true }), 0)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const menu = (e: ReactMouseEvent<HTMLDivElement>) => {
    const w = ref.current
    const t = e.target as HTMLElement
    if (!w || w.scrollWidth <= w.clientWidth || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return
    if (!dragged.current && String(window.getSelection() ?? '').trim()) return   // text to copy: the browser's menu
    e.preventDefault()
  }
  return { ref, top, go, down, menu, measure, fromTop, start: edge.start, end: edge.end, width: edge.width }
}
export type XScrollT = ReturnType<typeof useXScroll>

/** The table with its scroll bar on top (only when it is wider than the screen). */
export function XScroll({ sc, children, label }: { sc: XScrollT; children: ReactNode; label: string }) {
  const wide = !(sc.start && sc.end)
  return (
    <div className="xs">
      <div className={`xs-top ${wide ? '' : 'off'}`} ref={sc.top} onScroll={sc.fromTop} aria-label={`Scroll ${label} across`}>
        <div style={{ width: sc.width }} /></div>
      <div className={`fx-wrap ${wide ? 'can' : ''}`} ref={sc.ref} onScroll={sc.measure} onPointerDown={sc.down} onContextMenu={sc.menu}>{children}</div>
    </div>
  )
}

/** A table's ← → buttons: one column at a time. */
export function XNav({ sc, what }: { sc: XScrollT; what: string }) {
  if (sc.start && sc.end) return null
  return (
    <span className="fx-nav">
      <button type="button" className="sm-nav" disabled={sc.start} onClick={() => sc.go(-1)} title="Scroll left (←)" aria-label={`Scroll the ${what} left`}><ChevronLeft size={18} /></button>
      <button type="button" className="sm-nav" disabled={sc.end} onClick={() => sc.go(1)} title="Scroll right (→)" aria-label={`Scroll the ${what} right`}><ChevronRight size={18} /></button>
    </span>
  )
}
