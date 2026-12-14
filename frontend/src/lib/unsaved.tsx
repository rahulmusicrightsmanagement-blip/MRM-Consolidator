import { useEffect, useRef, useState } from 'react'
import { useBlocker } from 'react-router-dom'
import { UnsavedDialog } from '../components/ui'

/** v2.5.17: changes not saved yet – never lost by leaving.
 *  - Each screen with work not saved yet (the song review's queue, a song being typed …) says so with useUnsaved.
 *  - Closing or reloading the window while there is any: the browser asks first (its own "Leave site?" box – a page
 *    cannot show its own there).
 *  - Going to another page of the app: asked first – Save, Discard, or Stay (UnsavedGuard).
 *  - Meanwhile the work is kept in this browser as a draft (keepDraft) for 24 hours: closed by mistake, it is offered
 *    back the next time the screen opens; after 24 hours it is removed. */

const PREFIX = 'mrm-draft:'
export const DRAFT_HOURS = 24
const DAY = DRAFT_HOURS * 60 * 60 * 1000

export type Draft<T> = { at: number; label: string; data: T }

/** Keep a draft of work not saved yet (replaces the one kept before). */
export function keepDraft<T>(id: string, label: string, data: T) {
  try { localStorage.setItem(PREFIX + id, JSON.stringify({ at: Date.now(), label, data })) } catch { /* full or private mode: nothing kept */ }
}
/** The draft kept for this screen – none when there is none or it is older than 24 hours (then it is removed). */
export function readDraft<T>(id: string, now = Date.now()): Draft<T> | null {
  try {
    const raw = localStorage.getItem(PREFIX + id)
    if (!raw) return null
    const x = JSON.parse(raw) as Draft<T>
    if (!x || typeof x.at !== 'number' || now - x.at > DAY) { localStorage.removeItem(PREFIX + id); return null }
    return x
  } catch { return null }
}
export function dropDraft(id: string) {
  try { localStorage.removeItem(PREFIX + id) } catch { /* private mode */ }
}
/** Every draft older than 24 hours removed (when the app opens). */
export function purgeDrafts(now = Date.now()) {
  try {
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(PREFIX)) continue
      try { const x = JSON.parse(localStorage.getItem(k) ?? 'null') as Draft<unknown> | null; if (!x || typeof x.at !== 'number' || now - x.at > DAY) localStorage.removeItem(k) }
      catch { localStorage.removeItem(k) }
    }
  } catch { /* private mode */ }
}

/* ---------- the work not saved on screen ---------- */

export type Work = {
  /** what it is, in a few words: "3 changes to the song review", "the song you are typing" */
  label: string; count: number
  /** saves it – true when saved */
  save?: () => Promise<boolean>
  /** throws it away (its draft too) */
  discard?: () => void
}
type Entry = { work: { current: Work } }
const works = new Set<Entry>()
/** The work not saved on screen now. */
export const unsavedNow = (): Work[] => [...works].map((e) => e.work.current).filter((w) => w.count > 0)

/** Says this screen has work not saved (count > 0) – the window and the app's links ask before it is left. */
export function useUnsaved(work: Work) {
  const ref = useRef(work)
  ref.current = work
  useEffect(() => {
    const e: Entry = { work: ref }
    works.add(e)
    return () => { works.delete(e) }
  }, [])
}

if (typeof window !== 'undefined') {
  purgeDrafts()
  // closing or reloading the window: the browser's own "Leave site?" box (drafts are kept already)
  window.addEventListener('beforeunload', (e) => {
    if (!unsavedNow().length) return
    e.preventDefault()
    e.returnValue = ''
  })
}

/** Going to another page of the app (or another step) with work not saved: Save · Discard · Stay. */
export function UnsavedGuard() {
  const blocker = useBlocker(({ currentLocation: a, nextLocation: b }) => unsavedNow().length > 0
    && (a.pathname !== b.pathname || new URLSearchParams(a.search).get('step') !== new URLSearchParams(b.search).get('step')))
  const [failed, setFailed] = useState('')
  const open = blocker.state === 'blocked'
  useEffect(() => { if (!open) setFailed('') }, [open])
  const list = open ? unsavedNow() : []
  return (
    <UnsavedDialog open={open} title="Save your changes before leaving?" saveLabel="Save and leave" leaveLabel="Leave without saving"
      onStay={() => blocker.reset?.()}
      onLeave={() => { list.forEach((w) => w.discard?.()); blocker.proceed?.() }}
      onSave={async () => {
        for (const w of list) {
          if (w.save && !(await w.save())) { setFailed(`“${w.label}” could not be saved – try again, or leave without saving.`); return }
        }
        blocker.proceed?.()
      }}>
      <p>Not saved yet:</p>
      <ul className="unsaved-list">{list.map((w, i) => <li key={i}>{w.label}</li>)}</ul>
      <p className="muted">Leave without saving throws them away. Closed by mistake, the window keeps them in this browser for {DRAFT_HOURS} hours.</p>
      {failed && <p className="alert bad">{failed}</p>}
    </UnsavedDialog>
  )
}
