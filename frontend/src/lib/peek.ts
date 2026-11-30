import { useEffect, useRef, useState } from 'react'
import type { FocusEvent } from 'react'

/** A panel that closes by itself: it opens while the pointer is on it (or focus is in it) and closes a moment after
 *  the pointer leaves. Used by the sidebar and the song list when they are not locked open. */
export function usePeek(openDelay = 90, closeDelay = 320) {
  const [open, setOpen] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const clear = () => { if (timer.current !== undefined) { window.clearTimeout(timer.current); timer.current = undefined } }
  const later = (v: boolean, ms: number) => { clear(); timer.current = window.setTimeout(() => setOpen(v), ms) }
  useEffect(() => clear, [])
  return {
    open,
    set: (v: boolean) => { clear(); setOpen(v) },
    toggle: () => { clear(); setOpen((o) => !o) },
    handlers: {
      onMouseEnter: () => later(true, openDelay),
      onMouseLeave: () => later(false, closeDelay),
      onFocus: () => { clear(); setOpen(true) },
      onBlur: (e: FocusEvent<HTMLElement>) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) later(false, closeDelay) },
    },
  }
}

/** A value kept in the browser, the same on every part of the screen that reads it: set in one place (the ⋯ menu),
 *  the others follow at once. */
const STORE_EVENT = 'mrm-store'
function useStoredValue<T>(key: string, read: (raw: string | null) => T, write: (v: T) => string): [T, (v: T) => void] {
  const load = () => { try { return read(localStorage.getItem(key)) } catch { return read(null) } }
  const [v, setV] = useState<T>(load)
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent<string>).detail === key) setV(load()) }
    window.addEventListener(STORE_EVENT, on)
    return () => window.removeEventListener(STORE_EVENT, on)
  }, [key])   // eslint-disable-line react-hooks/exhaustive-deps
  return [v, (x: T) => {
    setV(x)
    try { localStorage.setItem(key, write(x)) } catch { /* private mode */ }
    window.dispatchEvent(new CustomEvent(STORE_EVENT, { detail: key }))
  }]
}

/** A yes/no kept in the browser (a panel locked open …). */
export function useFlag(key: string, initial: boolean): [boolean, (v: boolean) => void] {
  return useStoredValue(key, (x) => x == null ? initial : x === '1', (x) => x ? '1' : '0')
}

/** A width kept in the browser (px), within min–max; null: the screen's own. */
export function useWidth(key: string, min: number, max: number): [number | null, (v: number | null) => void] {
  const clamp = (n: number) => Math.round(Math.min(max, Math.max(min, n)))
  return useStoredValue<number | null>(key, (x) => x && Number.isFinite(Number(x)) ? clamp(Number(x)) : null, (x) => x == null ? '' : String(clamp(x)))
}

/** The locked sidebar's width (px): dragged at its edge or set in a page's ⋯ menu – the page's own when none. */
export const SIDE_W = { key: 'mrm-side-w', min: 200, max: 400 }
/** The locked song list's width (px) on the review – the same way. */
export const LIST_W = { key: 'mrm-list-w', min: 240, max: 640 }
/** Where a page puts what belongs at the top right, opposite the trail (the review's steps). */
export const TOP_SLOT = 'mrm-top-slot'
