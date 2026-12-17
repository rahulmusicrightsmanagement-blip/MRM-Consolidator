import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, ApiError } from './api'
import type { DecisionItem, MasterEditIn } from './api'
import { buildModel } from './model'
import { saveWorkList } from './worklist'
import type { RunModel } from './model'
import type { Check, EditChoice, FileKind, RunPayload } from '../types'
import { useToast } from './toast'
import { blockedText, workKey } from './workingModel'

/** A song of step 3 by its key on the server: the IPRS work's title, or its LNV row's ("M12"). */
const titleOf = (p: RunPayload, key: string) => (/^M\d+$/.test(key) ? p.result.master?.songs.find((x) => x.row === Number(key.slice(1))) : p.result.iprs?.works.find((w) => w.internal_no === key))?.title ?? ''

interface RunContextValue {
  runId: number
  payload: RunPayload | null
  model: RunModel | null
  /** v2.6.0: the report loaded again – somebody else saved answers. */
  reload: () => Promise<void>
  loading: boolean
  error: string | null
  busy: string | null
  rejected: Partial<Record<FileKind, { message: string; checks?: Check[] }>>
  upload: (kind: FileKind | 'auto', file: File) => Promise<{ ok: true; kind: FileKind } | { ok: false; error: string; checks?: Check[] }>
  decide: (internalNo: string, action: 'link' | 'reject' | 'clear', row?: number | null) => Promise<void>
  /** Choose which value our master keeps for fields that differ (null clears the choice). */
  editMaster: (edits: { master_row: number; field: string; internal_no: string; choice: EditChoice | null }[]) => Promise<void>
  /** Save a batch of review decisions (and master edits such as the IPRS title as alternate title) in one go. rev: the
   *  save they were made on (the one on screen). True: sent – those on somebody else's song are not written, the toast says so. */
  saveDecisions: (items: DecisionItem[], edits?: MasterEditIn[], rev?: number) => Promise<boolean>
  /** Link many IPRS works at once to the master song suggested for each. */
  confirmAll: (items: { internal_no: string; master_row: number }[]) => Promise<void>
  /** Mark songs "Not our work" (on) or clear the mark. */
  flagSongs: (keys: string[], on: boolean) => Promise<void>
  updateRun: (patch: { name?: string; report_date?: string | null; confirmed_step?: number; completed?: boolean }) => Promise<void>
  openSong: (key: string | null, list?: string[], label?: string) => void
  exportUrl: (name: string) => string
}

const RunContext = createContext<RunContextValue | null>(null)

export function RunProvider({ runId, children, onChange }: { runId: number; children: ReactNode
  /** something of the report was saved. files: a file, its date or its state – not only answers */
  onChange?: (files?: boolean) => void }) {
  const [payload, setPayload] = useState<RunPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [rejected, setRejected] = useState<RunContextValue['rejected']>({})
  const navigate = useNavigate()
  const toast = useToast()

  useEffect(() => {
    setLoading(true)
    setRejected({})
    api.run(runId).then(setPayload).catch((e) => setError(e.message)).finally(() => setLoading(false))
  }, [runId])

  const model = useMemo(() => (payload ? buildModel(payload.result) : null), [payload])

  // v2.6.0: every save says which one this page had loaded, and takes in what came back: an answer on a song somebody
  // else has open, or changed meanwhile, is not written
  const rev = useRef(payload?.rev)
  rev.current = payload?.rev
  /** Shows the answer of a save. True: all of it was written. */
  const took = useCallback((res: RunPayload) => {
    setPayload(res)
    if (!res.blocked?.length) return true
    const head = workKey(runId, '')
    toast(blockedText(res.blocked.map((b) => ({ ...b, title: b.title || titleOf(res, b.song.slice(head.length)) }))), 'bad')
    return false
  }, [runId, toast])
  const loadingAgain = useRef<Promise<void> | null>(null)
  const reload = useCallback(() => loadingAgain.current ??= api.run(runId).then((res) => {
    // a save answered meanwhile is newer: it stays
    setPayload((now) => (now?.rev ?? 0) > (res.rev ?? 0) ? now : res)
    onChange?.()
  }).catch(() => { /* asked again a moment later */ }).finally(() => { loadingAgain.current = null }), [runId, onChange])
  const refused = useCallback((e: unknown) => {
    toast((e as Error).message, 'bad')
    if (e instanceof ApiError && e.status === 409) void reload()   // somebody else's song: their answer on screen
  }, [toast, reload])

  const upload = useCallback(async (kind: FileKind | 'auto', file: File) => {
    setBusy(kind)
    try {
      const res = await api.upload(runId, kind, file)
      setPayload(res)
      onChange?.(true)
      setRejected((r) => ({ ...r, [res.detected]: undefined }))
      toast(`${file.name} loaded`, 'good')
      return { ok: true as const, kind: res.detected }
    } catch (e) {
      const err = e as ApiError
      if (kind !== 'auto') setRejected((r) => ({ ...r, [kind]: { message: err.message, checks: err.checks } }))
      toast(`${file.name} was rejected`, 'bad')
      return { ok: false as const, error: err.message, checks: err.checks }
    } finally {
      setBusy(null)
    }
  }, [runId, toast, onChange])

  const decide = useCallback(async (internalNo: string, action: 'link' | 'reject' | 'clear', row?: number | null) => {
    setBusy('decision')
    try {
      const all = took(await api.decide(runId, internalNo, action, row, rev.current))
      onChange?.()
      if (all) toast(action === 'link' ? 'Link confirmed' : action === 'reject' ? 'Suggestion rejected' : 'Back to automatic', 'good')
    } catch (e) {
      refused(e)
    } finally {
      setBusy(null)
    }
  }, [runId, toast, onChange, took, refused])

  const editMaster = useCallback(async (edits: { master_row: number; field: string; internal_no: string; choice: EditChoice | null }[]) => {
    setBusy('edit')
    try {
      const all = took(await api.masterEdits(runId, edits, rev.current))
      const c = edits[0]?.choice
      if (all) toast(edits.length > 1 ? `${edits.length} fields will be added to our master` : c === 'iprs' ? 'IPRS value will go into our master' : c === 'master' ? 'Keeping our master value' : 'Choice cleared', 'good')
    } catch (e) {
      refused(e)
    } finally {
      setBusy(null)
    }
  }, [runId, toast, took, refused])

  const saveDecisions = useCallback(async (items: DecisionItem[], edits: MasterEditIn[] = [], madeOn = rev.current) => {
    if (!items.length && !edits.length) return true
    setBusy('decision')
    try {
      const first = items.length ? await api.decideMany(runId, items, madeOn) : null
      const not = new Set(first?.blocked?.map((b) => b.song))
      // (the titles of a song not written stay out with it)
      const also = edits.filter((e) => !not.has(workKey(runId, e.internal_no)))
      const next = also.length ? await api.masterEdits(runId, also, madeOn) : first
      if (next) took({ ...next, blocked: [...(first?.blocked ?? []), ...(next === first ? [] : next.blocked ?? [])] })
      onChange?.()
      const saved = items.length - not.size
      if (saved > 0) toast(`${saved} decision${saved === 1 ? '' : 's'} saved`, 'good')
      return true
    } catch (e) {
      refused(e)
      return false
    } finally {
      setBusy(null)
    }
  }, [runId, toast, onChange, took, refused])

  const confirmAll = useCallback(async (items: { internal_no: string; master_row: number }[]) => {
    setBusy('decision')
    try {
      const all = took(await api.confirmAll(runId, items, rev.current))
      onChange?.()
      if (all) toast(`${items.length} link${items.length === 1 ? '' : 's'} confirmed`, 'good')
    } catch (e) {
      refused(e)
    } finally {
      setBusy(null)
    }
  }, [runId, toast, onChange, took, refused])

  const flagSongs = useCallback(async (keys: string[], on: boolean) => {
    setBusy('flag')
    try {
      const all = took(await api.flagSongs(runId, keys, on, rev.current))
      onChange?.()
      if (all) toast(on ? `${keys.length} song${keys.length === 1 ? '' : 's'} marked Not our work` : 'Not our work removed', 'good')
    } catch (e) {
      refused(e)
    } finally {
      setBusy(null)
    }
  }, [runId, toast, onChange, took, refused])

  const updateRun = useCallback(async (patch: { name?: string; report_date?: string | null; confirmed_step?: number; completed?: boolean }) => {
    setPayload(await api.updateRun(runId, patch))
    onChange?.(true)
  }, [runId, onChange])

  /** Open the permanent work page for a song of this report. */
  const openSong = useCallback((key: string | null, list?: string[], label?: string) => {
    const id = key ? payload?.work_ids[key] : undefined
    if (!id || !payload?.run.client) return
    // Remember the list the work was opened from so the work page can show Previous / Next.
    const ids = (list ?? [key!]).map((k) => payload.work_ids[k]).filter((x): x is number => !!x)
    saveWorkList({ ids: [...new Set(ids)], label: label ?? 'List', back: window.location.pathname + window.location.search })
    navigate(`/clients/${payload.run.client.id}/works/${id}`)
  }, [payload, navigate])

  const value: RunContextValue = {
    runId, payload, model, reload, loading, error, busy, rejected, upload, decide, editMaster, saveDecisions, confirmAll, flagSongs, updateRun, openSong,
    exportUrl: (name) => api.exportUrl(runId, name),
  }
  return <RunContext.Provider value={value}>{children}</RunContext.Provider>
}

export function useRun() {
  const ctx = useContext(RunContext)
  if (!ctx) throw new Error('useRun must be used inside a run')
  return ctx
}

export function useOptionalRun() {
  return useContext(RunContext)
}
