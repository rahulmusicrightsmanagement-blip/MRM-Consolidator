import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { api, ApiError } from './api'
import type { TaskPatch } from './api'
import { onSignOut } from './auth'
import { useToast } from './toast'
import type { ClientDetail, PersonT, TaskT, WorkRow } from '../types'

/** The client's two long lists: loaded only for a screen that shows them (useClientList). */
type Part = 'tasks' | 'works'

interface ClientContextValue {
  clientId: number
  detail: ClientDetail | null
  tasks: TaskT[] | null
  works: WorkRow[] | null
  /** gone: there is no such client for this user (else it could not be loaded now) */
  error: { text: string; gone: boolean } | null
  /** After a change of files, reports or settings: the client loaded again now – and the lists a screen shows. */
  refresh: () => Promise<void>
  /** v2.7.0: after an answer was saved: the same a few seconds later, once for all the answers given meanwhile. */
  refreshSoon: () => void
  /** How many songs of a step still need a person, as the step itself just said. */
  noteNeeds: (step: '2' | '3', n: number | null | undefined) => void
  /** A screen that shows this list is open (until the function returned is called). */
  need: (part: Part) => () => void
  updateTasks: (ids: number[], patch: TaskPatch) => Promise<void>
  saveClient: (patch: { due_date?: string | null; name?: string }) => Promise<void>
  /** v2.6.0: assigned to these people from now on (saved by the Assign popup). */
  setAssignees: (people: PersonT[]) => void
}

const ClientContext = createContext<ClientContextValue | null>(null)
const SOON = 5000

/** Each client's last loaded data, shown at once when it is opened again while a fresh copy loads. */
const lastLoaded = new Map<number, { detail: ClientDetail | null; tasks: TaskT[] | null; works: WorkRow[] | null }>()
onSignOut(() => lastLoaded.clear())

/** Everything about one client: detail + metrics, and its tasks and works for the screens that show them. Pages read
 *  from here and call refresh() after changes. */
export function ClientProvider({ clientId, children }: { clientId: number; children: ReactNode }) {
  const [detail, setDetail] = useState<ClientDetail | null>(() => lastLoaded.get(clientId)?.detail ?? null)
  const [tasks, setTasks] = useState<TaskT[] | null>(() => lastLoaded.get(clientId)?.tasks ?? null)
  const [works, setWorks] = useState<WorkRow[] | null>(() => lastLoaded.get(clientId)?.works ?? null)
  const [error, setError] = useState<ClientContextValue['error']>(null)
  const toast = useToast()
  const shown = useRef({ tasks: 0, works: 0 })     // how many open screens show each list
  const asked = useRef({ detail: 0, tasks: 0, works: 0 })   // the newest request of each: an older one answering late is dropped
  const soon = useRef(0)

  const load = useCallback(async (part: 'detail' | Part) => {
    const mine = ++asked.current[part]
    const show = <T,>(set: (x: T) => void) => (x: T) => { if (mine === asked.current[part]) set(x) }
    try {
      if (part === 'tasks') await api.tasks(clientId).then(show(setTasks))
      else if (part === 'works') await api.works(clientId).then(show(setWorks))
      else await api.client(clientId).then(show((d) => { setDetail(d); setError(null) }))
    } catch (e) {
      if (mine !== asked.current[part]) return
      const status = e instanceof ApiError ? e.status : undefined
      const gone = status === 404 || status === 403
      if (gone) lastLoaded.delete(clientId)   // (not assigned to this user any more: nothing of it is shown again)
      // the server away for a moment: what is on screen stays there
      if (gone || part === 'detail') setError({ text: (e as Error).message, gone })
      else toast((e as Error).message, 'bad')
    }
  }, [clientId, toast])

  const refresh = useCallback(async () => {
    window.clearTimeout(soon.current); soon.current = 0
    await Promise.all([load('detail'), ...(['tasks', 'works'] as const).filter((p) => shown.current[p]).map(load)])
  }, [load])
  const refreshSoon = useCallback(() => { soon.current ||= window.setTimeout(() => void refresh(), SOON) }, [refresh])
  const need = useCallback((part: Part) => {
    if (!shown.current[part]++) void load(part)
    return () => { shown.current[part]-- }
  }, [load])
  const noteNeeds = useCallback((step: '2' | '3', n: number | null | undefined) =>
    setDetail((d) => !d || n == null || d.journey.needs[step] === n ? d : { ...d, journey: { ...d.journey, needs: { ...d.journey.needs, [step]: n } } }), [])

  useEffect(() => {
    const last = lastLoaded.get(clientId)
    setDetail(last?.detail ?? null); setTasks(last?.tasks ?? null); setWorks(last?.works ?? null); setError(null)
    void load('detail')   // (the lists: by the screens that need them)
    const counts = asked.current
    return () => {
      window.clearTimeout(soon.current); soon.current = 0
      counts.detail++; counts.tasks++; counts.works++   // another client now: answers on the way are not its own
    }
  }, [clientId, load])
  useEffect(() => { if (detail?.client.id === clientId) lastLoaded.set(clientId, { detail, tasks, works }) }, [clientId, detail, tasks, works])

  const updateTasks = useCallback(async (ids: number[], patch: TaskPatch) => {
    try {
      const list = await api.bulkTasks(clientId, ids, patch)
      asked.current.tasks++
      setTasks(list)
      await Promise.all([load('detail'), shown.current.works ? load('works') : null])
      toast(ids.length > 1 ? `${ids.length} tasks updated` : 'Task updated', 'good')
    } catch (e) {
      toast((e as Error).message, 'bad')
    }
  }, [clientId, toast, load])

  const saveClient = useCallback(async (patch: { due_date?: string | null; name?: string }) => {
    setDetail(await api.updateClient(clientId, patch))
    toast('Saved', 'good')
  }, [clientId, toast])

  const setAssignees = useCallback((people: PersonT[]) =>
    setDetail((d) => d && { ...d, client: { ...d.client, assignees: people, owner: people.map((p) => p.name).join(', ') } }), [])

  return (
    <ClientContext.Provider value={{ clientId, detail, tasks, works, error, refresh, refreshSoon, noteNeeds, need, updateTasks, saveClient, setAssignees }}>
      {children}
    </ClientContext.Provider>
  )
}

export function useClient() {
  const ctx = useContext(ClientContext)
  if (!ctx) throw new Error('useClient must be used inside a client')
  return ctx
}

export function useOptionalClient() {
  return useContext(ClientContext)
}

/** The client's tasks / works for a screen that shows them: the last copy at once, a fresh one loads. */
export function useClientList<P extends Part>(part: P) {
  const ctx = useClient()
  const { need } = ctx
  useEffect(() => need(part), [need, part])
  return ctx[part]
}

/* ---------- shared labels ---------- */

export const TASK_TYPES: { id: string; label: string; short: string; tone: 'bad' | 'warn' | 'brand' | 'info' }[] = [
  { id: 'register', label: 'Register', short: 'Register', tone: 'bad' },
  { id: 'add_client_credit', label: 'Add client credit', short: 'Add credit', tone: 'bad' },
  { id: 'correct_credits', label: 'Correct writers / shares', short: 'Correct', tone: 'warn' },
  { id: 'merge_duplicates', label: 'Merge duplicate registrations', short: 'Merge', tone: 'info' },
  { id: 'fix_master', label: 'Fix our master', short: 'Fix master', tone: 'brand' },
]
export const TASK_TYPE = Object.fromEntries(TASK_TYPES.map((t) => [t.id, t]))

export const TASK_STATES: { id: TaskT['state']; label: string; closed: boolean }[] = [
  { id: 'open', label: 'Open', closed: false },
  { id: 'in_progress', label: 'In progress', closed: false },
  { id: 'submitted', label: 'Submitted', closed: false },
  { id: 'verified', label: 'Verified in report', closed: true },
  { id: 'done', label: 'Done', closed: true },
  { id: 'dismissed', label: 'Dismissed', closed: true },
]
export const isClosed = (s: TaskT['state']) => s === 'verified' || s === 'done' || s === 'dismissed'

export const REG_LABEL: Record<string, { label: string; tone: 'good' | 'bad' | 'warn' | 'info' }> = {
  registered: { label: 'Registered', tone: 'good' },
  not_registered: { label: 'Not registered', tone: 'bad' },
  needs_amend: { label: 'Needs amendment', tone: 'warn' },
  duplicate: { label: 'Duplicate', tone: 'info' },
}

export const today = () => new Date().toISOString().slice(0, 10)
export const fmtDate = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
