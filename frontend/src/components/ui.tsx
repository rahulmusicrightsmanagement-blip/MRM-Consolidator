import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ReactNode } from 'react'
import { saveBlob } from '../lib/files'
import { useToast } from '../lib/toast'
import {
  AlertTriangle, ArrowDown, ArrowUp, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleDashed, CircleHelp,
  Download as DownloadIcon, FileSpreadsheet, Info, Lightbulb, Lock, LockOpen, Search, Trash2, UploadCloud, X, XCircle,
} from 'lucide-react'

/* ---------- layout ---------- */

export function PageHeader({ eyebrow, title, description, actions }: {
  eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; actions?: ReactNode
}) {
  return (
    <header className="page-header">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p className="lede">{description}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  )
}

export function Card({ title, description, actions, children, className = '', flush }: {
  title?: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; flush?: boolean
}) {
  return (
    <section className={`card ${flush ? 'flush' : ''} ${className}`}>
      {(title || actions) && (
        <header className="card-head">
          <div>
            {title && <h3>{title}</h3>}
            {description && <p className="muted">{description}</p>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon ?? <CircleDashed size={22} />}</div>
      <strong>{title}</strong>
      {children && <p className="muted">{children}</p>}
      {action}
    </div>
  )
}

/* ---------- small pieces ---------- */

export function Stat({ label, value, hint, tone, icon, onClick, active }: {
  label: string; value: ReactNode; hint?: ReactNode; tone?: 'good' | 'warn' | 'bad' | 'info' | 'brand'
  icon?: ReactNode; onClick?: () => void; active?: boolean
}) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag className={`stat ${tone ?? ''} ${onClick ? 'clickable' : ''} ${active ? 'active' : ''}`} onClick={onClick}
      type={onClick ? 'button' : undefined}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {icon && <span className="stat-icon">{icon}</span>}
      </div>
      <span className="stat-value">{value}</span>
      {hint && <span className="stat-hint">{hint}</span>}
    </Tag>
  )
}

type Tone = 'good' | 'warn' | 'bad' | 'info' | 'neutral' | 'brand'
const TONE_ICON: Record<Tone, ReactNode> = {
  good: <CheckCircle2 size={13} />, warn: <AlertTriangle size={13} />, bad: <XCircle size={13} />,
  info: <Info size={13} />, neutral: <CircleDashed size={13} />, brand: <CircleHelp size={13} />,
}

export function Badge({ tone = 'neutral', children, icon = true }: { tone?: Tone; children: ReactNode; icon?: boolean }) {
  return <span className={`badge ${tone}`}>{icon && TONE_ICON[tone]}{children}</span>
}

const VALUE_TONES: Record<string, [Tone, string]> = {
  Match: ['good', 'Match'], Amend: ['warn', 'Amend'], Registration: ['bad', 'Registration'],
  matched: ['good', 'Matched'], differences: ['warn', 'Differences'], linked: ['good', 'Linked'],
  review: ['info', 'Needs review'], unmatched: ['bad', 'Not in master'],
  same: ['good', 'Same'], different: ['warn', 'Different'], missing_master: ['bad', 'Missing in master'],
  missing_iprs: ['info', 'Missing in IPRS'], fill: ['info', 'Filled in step 3'], ipi_mismatch: ['warn', 'IPI differs'],
  error: ['bad', 'Error'], warning: ['warn', 'Warning'], info: ['info', 'Info'],
  todo: ['neutral', 'To do'], in_progress: ['info', 'In progress'], submitted: ['brand', 'Submitted'],
  done: ['good', 'Done'], ignored: ['neutral', 'Not needed'],
}

export function StatusBadge({ value }: { value: string }) {
  const [tone, label] = VALUE_TONES[value] ?? ['neutral', value]
  return <Badge tone={tone}>{label}</Badge>
}

export function Button({ children, variant = 'default', size, icon, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'ghost' | 'danger' | 'danger-solid'; size?: 'sm'; icon?: ReactNode
}) {
  return (
    <button type="button" {...rest} className={`btn ${variant} ${size ?? ''} ${rest.className ?? ''}`}>
      {icon}{children}
    </button>
  )
}

export function DownloadLink({ href, children, primary }: { href: string; children: ReactNode; primary?: boolean }) {
  return <a className={`btn ${primary ? 'primary' : 'default'}`} href={href}><DownloadIcon size={15} />{children}</a>
}

/** A download that says it is working and never leaves the page: the file is fetched (the big lists take up to half
 *  a minute), then saved; an error shows as a message instead of a page of raw text. `before` runs first – e.g. the
 *  step 2 queue is saved, so the file holds the latest answers. */
export function FileButton({ url, className = '', size = 15, title, before, gate, done, children }: {
  url: string; className?: string; size?: number; title?: string; before?: () => Promise<boolean>; children: ReactNode
  /** v3.8.0: asked after before – false: something is asked first, no download now. done: it is downloaded */
  gate?: () => Promise<boolean>; done?: () => void
}) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const get = async () => {
    setBusy(true)
    try {
      if (before && !(await before())) throw new Error('Your latest changes could not be saved – try again.')
      if (gate && !(await gate())) return
      const res = await fetch(url, { credentials: 'same-origin' })
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'The file could not be prepared.')
      const name = /filename="?([^";]+)"?/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'download.xlsx'
      saveBlob(await res.blob(), name)
      toast(`${name} downloaded`, 'good')
      done?.()
    } catch (e) { toast((e as Error).message, 'bad') } finally { setBusy(false) }
  }
  return <button type="button" className={`btn ${className}`} disabled={busy} onClick={get} title={title}>
    {busy ? <><span className={`spinner ${className.includes('primary') ? 'small' : 'small-dark'}`} />Preparing…</> : <><DownloadIcon size={size} />{children}</>}</button>
}

/* ---------- dropdown ---------- */

export type DropOption<T extends string = string> = { value: T; label: ReactNode; hint?: ReactNode; disabled?: boolean; sep?: boolean
  /** v2.5.6: the words a search box finds it by (else its label, when that is text) */
  search?: string }
/** v2.5.6: a dropdown with a search box on top of its list – typing narrows it; extra: an option made from what is
 *  typed (e.g. "Add “…”"), offered when the search finds nothing. */
export type DropSearch<T extends string = string> = { placeholder: string; extra?: (q: string) => DropOption<T> | null; empty?: string }

const searchText = (o: DropOption) => (o.search ?? (typeof o.label === 'string' ? o.label : String(o.value))).toLowerCase()
/** The options a search keeps: every word typed in its words – the ones that start with it first. */
export function searched<T extends string>(options: DropOption<T>[], q: string, extra?: (q: string) => DropOption<T> | null): DropOption<T>[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return options
  const hits = options.filter((o) => !o.disabled && words.every((w) => searchText(o).includes(w)))
  const starts = (o: DropOption) => searchText(o).split(/[^a-z0-9]+/).some((x) => x.startsWith(words[0]))
  const out: DropOption<T>[] = [...hits.filter(starts), ...hits.filter((o) => !starts(o))].map((o) => ({ ...o, sep: false }))
  // the option made from what is typed: only when nothing in the list has it ('ben' finds Bengali – no "Add “ben”")
  const more = out.length ? null : extra?.(q.trim())
  if (more && !options.some((o) => o.value === more.value)) out.push(more)
  return out
}

/** The app's dropdown: a button showing the choice, and a list under it (above it near the bottom of the screen) –
 *  each option with a line of detail. Keys: ↑ ↓ Home End to move, Enter or Space to choose, Esc to close; they never
 *  reach the page's own shortcuts. The list is in <body>, so a table that scrolls never cuts it off. With search, a box
 *  on top of the list narrows it as one types (↑ ↓ Enter still choose). */
export function Dropdown<T extends string>({ value, options, onChange, label, shown, className = '', tone, title, menuWidth, search }: {
  value: T; options: DropOption<T>[]; onChange: (v: T) => void; label: string
  /** what the closed button shows, when not the chosen option's label */
  shown?: ReactNode; className?: string; tone?: string; title?: string; menuWidth?: number
  search?: DropSearch<T>
}) {
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState(0)
  const [q, setQ] = useState('')
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number; max: number } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const id = `dd-${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const current = options.find((o) => o.value === value)
  const list = search && q.trim() ? searched(options, q, search.extra) : options
  const usable = list.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0)

  const place = () => {
    const b = btn.current?.getBoundingClientRect()
    if (!b) return
    const width = Math.max(b.width, menuWidth ?? 0)
    const left = Math.max(8, Math.min(b.left, window.innerWidth - width - 8))
    const below = window.innerHeight - b.bottom - 12, above = b.top - 12
    setPos(below >= 220 || below >= above ? { left, top: b.bottom + 4, width, max: Math.min(360, below) }
      : { left, bottom: window.innerHeight - b.top + 4, width, max: Math.min(360, above) })
  }
  const show = () => { place(); setQ(''); setAt(Math.max(0, options.findIndex((o) => o.value === value))); setOpen(true) }
  const close = (focus = true) => { setOpen(false); if (focus) btn.current?.focus({ preventScroll: true }) }
  // the chosen option again still counts: "Customise…" on a typed value opens it for editing
  const choose = (i: number) => { const o = list[i]; if (!o || o.disabled) return; close(); onChange(o.value) }

  useEffect(() => {
    if (!open) return
    const away = (e: Event) => { const t = e.target as Node; if (!menu.current?.contains(t) && !btn.current?.contains(t)) close(false) }
    // the page scrolled (a scroll still settling, the table moved across): the list follows its button, and closes
    // only once the button is off the screen
    const moved = (e: Event) => {
      if (menu.current?.contains(e.target as Node)) return
      const b = btn.current?.getBoundingClientRect()
      if (!b || b.bottom < 0 || b.top > window.innerHeight || b.right < 0 || b.left > window.innerWidth) close(false)
      else place()
    }
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('scroll', moved, true)
    window.addEventListener('resize', place)
    return () => { window.removeEventListener('pointerdown', away, true); window.removeEventListener('scroll', moved, true); window.removeEventListener('resize', place) }
  }, [open])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) menu.current?.querySelector(`#${id}-${at}`)?.scrollIntoView({ block: 'nearest' }) }, [open, at, id])

  const step = (dir: number) => {
    const k = usable.indexOf(at)
    const next = usable[k < 0 ? 0 : Math.max(0, Math.min(usable.length - 1, k + dir))]
    if (next != null) setAt(next)
  }
  const onKey = (e: React.KeyboardEvent) => {
    const keys: Record<string, () => void> = open ? {
      ArrowDown: () => step(1), ArrowUp: () => step(-1), Home: () => setAt(usable[0] ?? 0), End: () => setAt(usable[usable.length - 1] ?? 0),
      Enter: () => choose(at), ' ': () => choose(at), Escape: () => close(), Tab: () => close(false),
    } : { ArrowDown: show, ArrowUp: show, Enter: show, ' ': show }
    const fn = keys[e.key]
    if (!fn) return
    if (e.key !== 'Tab') e.preventDefault()
    e.stopPropagation()   // the page's shortcuts (↑ ↓ for the next song, Enter to accept) stay out of it
    fn()
  }
  // the search box: letters, space, Home / End type; ↑ ↓ Enter choose, Esc closes – none reaches the page or a popup
  const onSearchKey = (e: React.KeyboardEvent) => {
    e.stopPropagation()
    const keys: Record<string, () => void> = { ArrowDown: () => step(1), ArrowUp: () => step(-1), Enter: () => choose(at), Escape: () => close(), Tab: () => close(false) }
    const fn = keys[e.key]
    if (!fn) return
    if (e.key !== 'Tab') e.preventDefault()
    fn()
  }

  return (
    <>
      <button ref={btn} type="button" className={`dd ${tone ?? ''} ${open ? 'open' : ''} ${className}`} aria-label={label} title={title ?? label}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined} aria-activedescendant={open ? `${id}-${at}` : undefined}
        onClick={() => (open ? close() : show())} onKeyDown={onKey}>
        <span className="dd-text">{shown ?? current?.label ?? label}</span>
        <ChevronDown size={15} className="dd-chev" aria-hidden />
      </button>
      {open && pos && createPortal(
        <div ref={menu} id={id} role="listbox" aria-label={label} className={`dd-menu ${search ? 'has-search' : ''}`}
          style={{ left: pos.left, top: pos.top, bottom: pos.bottom, minWidth: pos.width, maxHeight: pos.max }}>
          {search && (
            <div className="dd-search">
              <Search size={14} aria-hidden />
              <input autoFocus value={q} placeholder={search.placeholder} aria-label={search.placeholder} aria-controls={id} aria-activedescendant={`${id}-${at}`}
                onChange={(e) => { setQ(e.target.value); setAt(0) }} onKeyDown={onSearchKey} />
              {q && <button type="button" className="dd-search-x" aria-label="Clear the search" onClick={() => { setQ(''); setAt(0) }}><X size={13} /></button>}
            </div>
          )}
          {!list.length && <p className="dd-empty muted">{search?.empty ?? 'Nothing found'}</p>}
          {list.map((o, i) => (
            <Fragment key={o.value}>
              {o.sep && i > 0 && <div className="dd-sep" role="separator" />}
              <div id={`${id}-${i}`} role="option" aria-selected={o.value === value} aria-disabled={o.disabled || undefined}
                className={`dd-opt ${i === at ? 'at' : ''} ${o.value === value ? 'on' : ''} ${o.disabled ? 'off' : ''}`}
                onPointerEnter={() => !o.disabled && setAt(i)} onClick={() => choose(i)}>
                <span className="dd-check">{o.value === value && <Check size={14} strokeWidth={2.5} />}</span>
                <span className="dd-opt-text"><span className="dd-opt-label">{o.label}</span>{o.hint && <small>{o.hint}</small>}</span>
              </div>
            </Fragment>
          ))}
        </div>,
        document.body,
      )}
    </>
  )
}

/** A handle on a locked panel's right edge (the sidebar, the song list): drag it – or ← → while it has focus – to make
 *  the panel narrower or wider; a double-click gives it its own width back. width: the panel's width now (px). */
export function ResizeHandle({ width, min, max, set, what, className = '' }: {
  width: () => number; min: number; max: number; set: (w: number | null) => void; what: string; className?: string
}) {
  const clamp = (w: number) => Math.round(Math.min(max, Math.max(min, w)))
  const start = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const el = e.currentTarget, x0 = e.clientX, w0 = width()
    let frame = 0, next = w0
    el.setPointerCapture(e.pointerId)
    document.body.classList.add('resizing')
    const move = (ev: PointerEvent) => {
      next = clamp(w0 + ev.clientX - x0)
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; set(next) })
    }
    const up = () => {
      if (frame) cancelAnimationFrame(frame)
      set(next)
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up)
      document.body.classList.remove('resizing')
    }
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up)
  }
  const onKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 48 : 16
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); set(clamp(width() + (e.key === 'ArrowLeft' ? -step : step))) }
    else if (e.key === 'Home') { e.preventDefault(); set(min) } else if (e.key === 'End') { e.preventDefault(); set(max) }
  }
  return (
    <div role="separator" aria-orientation="vertical" aria-label={`Width of the ${what}`} aria-valuemin={min} aria-valuemax={max} tabIndex={0}
      className={`resize-handle ${className}`} onPointerDown={start} onDoubleClick={() => set(null)} onKeyDown={onKey}
      title={`Drag to make the ${what} narrower or wider – double-click: its own width`} />
  )
}

/** Lock a panel open (the sidebar, the song list), or let it close by itself. */
export function LockToggle({ locked, toggle, what, label, className = '' }: {
  locked: boolean; toggle: () => void; what: string; label?: ReactNode; className?: string
}) {
  const tip = locked ? `Unlock – the ${what} closes by itself` : `Lock the ${what} open`
  return (
    <button type="button" className={`lock-btn ${locked ? 'on' : ''} ${className}`} onClick={toggle} title={tip} aria-label={tip} aria-pressed={locked}>
      {locked ? <Lock size={15} /> : <LockOpen size={15} />}{label}
    </button>
  )
}

/** v2.5.1: an "i" – the extra words behind it show only while it is hovered (or focused), in a box over the page that no
 *  scrolling panel can cut off. */
export function InfoTip({ children, label = 'More about this', className = '', wide = false }: { children: ReactNode; label?: string; className?: string
  /** v3.1.3: a wider box – a section's whole explanation */
  wide?: boolean }) {
  const id = useId()
  const me = useRef<HTMLSpanElement>(null)
  const [at, setAt] = useState<{ x: number; y: number; up: boolean } | null>(null)
  const show = () => {
    const r = me.current?.getBoundingClientRect()
    if (!r) return
    const w = Math.min(wide ? 480 : 340, window.innerWidth - 16), room = wide ? 260 : 160
    const up = r.bottom + room > window.innerHeight && r.top > room
    setAt({ x: Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8)), y: up ? window.innerHeight - r.top + 8 : r.bottom + 8, up })
  }
  return (
    <span ref={me} className={`itip ${at ? 'on' : ''} ${className}`} tabIndex={0} aria-label={label} aria-describedby={at ? id : undefined}
      onMouseEnter={show} onFocus={show} onMouseLeave={() => setAt(null)} onBlur={() => setAt(null)} onClick={(e) => e.stopPropagation()}>
      <Info size={14} aria-hidden />
      {at && createPortal(<span id={id} role="tooltip" className={`itip-box ${wide ? 'wide' : ''}`} style={{ left: at.x, ...(at.up ? { bottom: at.y } : { top: at.y }) }}>{children}</span>, document.body)}
    </span>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>
}

export function Tabs<T extends string>({ tabs, value, onChange }: {
  tabs: { id: T; label: ReactNode; count?: number }[]; value: T; onChange: (id: T) => void
}) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} className={value === t.id ? 'active' : ''}
          onClick={() => onChange(t.id)}>
          {t.label}{t.count !== undefined && <span className="count">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function Progress({ value, max, tone = 'brand' }: { value: number; max: number; tone?: string }) {
  const pct = max ? Math.round((value / max) * 100) : 0
  return (
    <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className={`progress-fill ${tone}`} style={{ width: `${pct}%` }} />
    </div>
  )
}

export function Mono({ children }: { children: ReactNode }) {
  return <span className="mono">{children}</span>
}

/* ---------- file drop ---------- */

export function FileDrop({ title, hint, accept, fileName, busy, onFile, compact }: {
  title: string; hint: string; accept: string; fileName?: string | null; busy?: boolean; onFile: (f: File) => void; compact?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return (
    <div
      className={`drop ${over ? 'over' : ''} ${fileName ? 'has-file' : ''} ${compact ? 'compact' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f) }}
      onClick={() => !busy && input.current?.click()}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') input.current?.click() }}
      role="button" tabIndex={0} aria-label={title}
    >
      <input ref={input} type="file" accept={accept} hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = '' }} />
      <div className="drop-icon" aria-hidden>
        {busy ? <span className="spinner" /> : fileName ? <FileSpreadsheet size={20} /> : <UploadCloud size={20} />}
      </div>
      <div className="drop-text">
        <strong>{fileName ?? title}</strong>
        <span className="muted">{busy ? 'Checking the file…' : fileName ? 'Drop a new file or click to replace' : hint}</span>
      </div>
    </div>
  )
}

/* ---------- popups, one over the other (v2.5.17) ---------- */

// Every open popup – a drawer, a dialog, a menu that acts like one – in the order it opened. Esc closes only the top
// one: a popup opened from another one (popup 1 → popup 2) closes back to it, never to the page underneath.
type Layer = { close: { current: () => void } }
const layers: Layer[] = []
if (typeof window !== 'undefined') window.addEventListener('keydown', (e) => {
  // (a box, a list or a menu that took the Esc for itself – its own popup stays)
  if (e.key !== 'Escape' || e.defaultPrevented || !layers.length) return
  e.preventDefault()
  layers[layers.length - 1].close.current()
})
/** A popup on the stack while it is open: Esc closes it only when it is on top. Returns: is it on top now? */
export function usePopup(open: boolean, onClose: () => void): () => boolean {
  const close = useRef(onClose)
  close.current = onClose
  const me = useRef<Layer | null>(null)
  useEffect(() => {
    if (!open) return
    const layer: Layer = { close }
    me.current = layer
    layers.push(layer)
    return () => { const i = layers.indexOf(layer); if (i >= 0) layers.splice(i, 1); if (me.current === layer) me.current = null }
  }, [open])
  return () => !!me.current && layers[layers.length - 1] === me.current
}
/** How many popups are open (the page's own keys keep still while there are). */
export const popupsOpen = () => layers.length
/** A backdrop's click: only a click on the backdrop itself closes its popup (not one that started inside it). */
export const onBackdrop = (close: () => void) => (e: React.MouseEvent) => { if (e.target === e.currentTarget) close() }

/* ---------- drawer ---------- */

/** The details popup: 80% of the screen, centred over the page, which is dimmed and blurred behind it. Esc or a click
 *  outside closes it; the popup takes the keyboard focus, so arrow keys its opener listens for work at once. */
export function Drawer({ open, onClose, title, subtitle, children, actions }: {
  open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; width?: number; actions?: ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  usePopup(open, onClose)
  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    ref.current?.focus({ preventScroll: true })
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = overflow; before?.focus?.({ preventScroll: true }) }
  }, [open])
  if (!open) return null
  // in <body>: above the sidebar and every sticky bar, so the whole page is dimmed and blurred
  return createPortal(
    <div className="drawer-backdrop pop-backdrop" onClick={onBackdrop(onClose)}>
      <aside ref={ref} tabIndex={-1} className="drawer pop" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <header className="drawer-head">
          <div className="grow">
            <h2>{title}</h2>
            {subtitle && <div className="drawer-sub">{subtitle}</div>}
          </div>
          {actions}
          <Button variant="ghost" onClick={onClose} aria-label="Close (Esc)" title="Close (Esc)" icon={<X size={20} />} />
        </header>
        <div className="drawer-body">{children}</div>
      </aside>
    </div>,
    document.body,
  )
}

/** A short "how this screen works" card for people new to the app: numbered steps in plain words. Hiding it is
 *  remembered in this browser; a small link brings it back. */
export function Guide({ id, title, steps, children }: { id: string; title: ReactNode; steps: ReactNode[]; children?: ReactNode }) {
  const key = `mrm-guide-${id}`
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(key) !== '0' } catch { return true } })
  const set = (v: boolean) => { setOpen(v); try { localStorage.setItem(key, v ? '1' : '0') } catch { /* private mode */ } }
  if (!open) return <button type="button" className="guide-show" onClick={() => set(true)}><Lightbulb size={15} />How this screen works</button>
  return (
    <section className="guide" aria-label="How this screen works">
      <header><Lightbulb size={18} /><b>{title}</b><span className="grow" /><button type="button" className="guide-hide" onClick={() => set(false)}>Got it – hide</button></header>
      <ol>{steps.map((s, i) => <li key={i}><span className="guide-n">{i + 1}</span><span>{s}</span></li>)}</ol>
      {children}
    </section>
  )
}

/* ---------- data table ---------- */

export interface Column<T> {
  key: string
  header: ReactNode
  render: (row: T) => ReactNode
  sort?: (row: T) => string | number
  width?: string
  align?: 'right'
}

export interface Filter<T> {
  label: string
  options: { id: string; label: string }[]
  test: (row: T, id: string) => boolean
}

export function DataTable<T>({
  rows, columns, rowKey, search, filters, onRowClick, expand, pageSize = 50, empty, toolbar, selectable, bulk, initialSort,
}: {
  rows: T[]
  columns: Column<T>[]
  rowKey: (row: T) => string
  search?: (row: T) => string
  filters?: Filter<T>[]
  onRowClick?: (row: T, visible: T[]) => void
  expand?: (row: T) => ReactNode
  pageSize?: number
  empty?: ReactNode
  toolbar?: ReactNode
  selectable?: boolean
  bulk?: (selected: T[], clear: () => void) => ReactNode
  initialSort?: { key: string; desc?: boolean }
}) {
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<Record<string, string>>({})
  const [sortKey, setSortKey] = useState<string | null>(initialSort?.key ?? null)
  const [desc, setDesc] = useState(initialSort?.desc ?? false)
  const [open, setOpen] = useState<string | null>(null)
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<Set<string>>(new Set())

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    let out = rows.filter((r) => (!q || !search || search(r).toLowerCase().includes(q)) &&
      (filters ?? []).every((f) => !chosen[f.label] || f.test(r, chosen[f.label])))
    const col = columns.find((c) => c.key === sortKey)
    if (col?.sort) {
      const get = col.sort
      out = [...out].sort((a, b) => {
        const x = get(a), y = get(b)
        const cmp = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })
        return desc ? -cmp : cmp
      })
    }
    return out
  }, [rows, query, chosen, sortKey, desc, columns, filters, search])

  const pages = Math.max(1, Math.ceil(visible.length / pageSize))
  const current = Math.min(page, pages - 1)
  const slice = visible.slice(current * pageSize, (current + 1) * pageSize)
  const selectedRows = rows.filter((r) => selected.has(rowKey(r)))
  const allVisibleSelected = visible.length > 0 && visible.every((r) => selected.has(rowKey(r)))
  const toggleAll = () => setSelected(allVisibleSelected ? new Set() : new Set(visible.map(rowKey)))
  const extraCols = (expand ? 1 : 0) + (selectable ? 1 : 0)

  return (
    <div className="table-wrap">
      {(search || filters?.length || toolbar) && <div className="table-toolbar">
        {search && (
          <label className="search">
            <Search size={15} />
            <input type="search" placeholder="Search…" value={query} onChange={(e) => { setQuery(e.target.value); setPage(0) }} />
          </label>
        )}
        {(filters ?? []).map((f) => (
          <select key={f.label} value={chosen[f.label] ?? ''} aria-label={f.label} className={chosen[f.label] ? 'set' : ''}
            onChange={(e) => { setChosen({ ...chosen, [f.label]: e.target.value }); setPage(0) }}>
            <option value="">{f.label}: all</option>
            {f.options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        ))}
        <span className="muted small grow">{visible.length === rows.length ? `${rows.length} rows` : `${visible.length} of ${rows.length} rows`}</span>
        {toolbar}
      </div>}
      {selectable && bulk && selectedRows.length > 0 && (
        <div className="bulk-bar">
          <strong>{selectedRows.length} selected</strong>
          {bulk(selectedRows, () => setSelected(new Set()))}
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Clear</Button>
        </div>
      )}
      {visible.length === 0 ? (
        <div className="table-empty">{empty ?? 'Nothing matches.'}</div>
      ) : (
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                {selectable && <th className="check"><input type="checkbox" checked={allVisibleSelected} onChange={toggleAll} aria-label="Select all" /></th>}
                {expand && <th className="check" />}
                {columns.map((c) => (
                  <th key={c.key} style={{ width: c.width }} className={`${c.sort ? 'sortable' : ''} ${c.align === 'right' ? 'right' : ''}`}
                    onClick={() => { if (!c.sort) return; if (sortKey === c.key) setDesc(!desc); else { setSortKey(c.key); setDesc(false) } }}>
                    <span>{c.header}{sortKey === c.key && (desc ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {slice.map((r) => {
                const k = rowKey(r)
                const isOpen = open === k
                const clickable = !!(onRowClick || expand)
                return [
                  <tr key={k} className={`${clickable ? 'clickable' : ''} ${isOpen ? 'open' : ''} ${selected.has(k) ? 'selected' : ''}`}
                    onClick={() => { if (onRowClick) onRowClick(r, visible); else if (expand) setOpen(isOpen ? null : k) }}>
                    {selectable && (
                      <td className="check" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={selected.has(k)} aria-label="Select row"
                          onChange={() => { const n = new Set(selected); if (n.has(k)) n.delete(k); else n.add(k); setSelected(n) }} />
                      </td>
                    )}
                    {expand && <td className="check chevron">{isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</td>}
                    {columns.map((c) => <td key={c.key} className={c.align === 'right' ? 'right' : ''}>{c.render(r)}</td>)}
                  </tr>,
                  isOpen && expand ? (
                    <tr key={k + '-detail'} className="detail-row"><td colSpan={columns.length + extraCols}>{expand(r)}</td></tr>
                  ) : null,
                ]
              })}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="pager">
          <span className="muted small">Page {current + 1} of {pages}</span>
          <Button size="sm" disabled={current === 0} onClick={() => setPage(current - 1)} icon={<ChevronLeft size={14} />}>Prev</Button>
          <Button size="sm" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next<ChevronRight size={14} /></Button>
        </div>
      )}
    </div>
  )
}

/* ---------- confirm dialog ---------- */

export function ConfirmDialog({ open, title, children, confirmLabel = 'Delete', onConfirm, onCancel, tone = 'danger' }: {
  open: boolean; title: ReactNode; children: ReactNode; confirmLabel?: string
  onConfirm: () => Promise<void> | void; onCancel: () => void
  /** 'primary' for a confirmation that removes nothing. */
  tone?: 'danger' | 'primary'
}) {
  const [busy, setBusy] = useState(false)
  usePopup(open, () => { if (!busy) onCancel() })
  if (!open) return null
  // on the page's top layer: a dialog opened from a menu or panel is not held under it
  return createPortal(
    <div className="modal-backdrop" onClick={onBackdrop(() => { if (!busy) onCancel() })}>
      <div className="modal" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className={`modal-icon ${tone}`}>{tone === 'danger' ? <Trash2 size={20} /> : <Check size={20} />}</div>
        <h2>{title}</h2>
        <div className="modal-body">{children}</div>
        <div className="modal-actions">
          <Button variant="ghost" disabled={busy} onClick={onCancel} autoFocus>Cancel</Button>
          <Button variant={tone === 'danger' ? 'danger-solid' : 'primary'} disabled={busy} icon={busy ? <span className="spinner small" /> : tone === 'danger' ? <Trash2 size={15} /> : <Check size={15} />}
            onClick={async () => { setBusy(true); try { await onConfirm() } finally { setBusy(false) } }}>{confirmLabel}</Button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/* ---------- v2.5.17: changes not saved yet – asked before they are left ---------- */

/** Save · Leave without saving · Stay: asked when a popup or a page with changes not saved is closed or left. */
export function UnsavedDialog({ open, title = 'Save your changes?', children, saveLabel = 'Save', leaveLabel = 'Discard', onSave, onLeave, onStay }: {
  open: boolean; title?: ReactNode; children?: ReactNode; saveLabel?: string; leaveLabel?: string
  onSave: () => Promise<unknown> | void; onLeave: () => void; onStay: () => void
}) {
  const [busy, setBusy] = useState(false)
  usePopup(open, () => { if (!busy) onStay() })
  if (!open) return null
  return createPortal(
    <div className="modal-backdrop unsaved-backdrop" onClick={onBackdrop(() => { if (!busy) onStay() })}>
      <div className="modal unsaved-dlg" role="alertdialog" aria-modal="true" aria-label="Changes not saved">
        <div className="modal-icon primary"><AlertTriangle size={20} /></div>
        <h2>{title}</h2>
        <div className="modal-body">{children ?? <p>Some changes are not saved yet.</p>}</div>
        <div className="modal-actions">
          <Button variant="ghost" disabled={busy} onClick={onStay} autoFocus>Stay</Button>
          <Button variant="danger" disabled={busy} onClick={onLeave} icon={<Trash2 size={15} />}>{leaveLabel}</Button>
          <Button variant="primary" disabled={busy} icon={busy ? <span className="spinner small" /> : <Check size={15} />}
            onClick={async () => { setBusy(true); try { await onSave() } finally { setBusy(false) } }}>{saveLabel}</Button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
