import type {
  ChangeT, LastUpdate, CleanChoice, CompletedCount, DayCount, LnvPerson, CleanPayload, ClientDetail, IpiPayload, RemarkT, SongForm, VersionKindT, IpiHit, TypedData, SongRecord, StepsPayload, ClientRef, Role, ClientRow, EditChoice, PersonT, FileKind, PairResult, RunPayload, RunSummary, TaskState, TaskT, User, VerifyResult, WorkDetail, WorkRow,
} from '../types'
import { noteServerVersion } from './release'
import { askAgain, noteTrouble } from './server'
import { PAGE } from './page'
import type { WebResult } from '../pages/client/webModel'
import type { BlockedT, ChangedT, SongHold, WorkerT } from './workingModel'

export class ApiError extends Error {
  checks?: { label: string; passed: boolean; detail: string }[]
  /** what is wrong, per field of the form that was sent */
  fields?: Record<string, string>
  /** the server's answer (409: somebody else's work is in the way) – none when it did not answer */
  status?: number
  constructor(message: string, checks?: ApiError['checks'], fields?: ApiError['fields'], status?: number) {
    super(message)
    this.status = status
    this.checks = checks
    this.fields = fields
  }
}

/** Fired when the server says the session has ended, so the app can show the login page. */
export const SIGNED_OUT_EVENT = 'mrm:signed-out'

function csrfToken() {
  return document.cookie.split('; ').find((c) => c.startsWith('csrftoken='))?.slice('csrftoken='.length) ?? ''
}

/** v2.7.0: the database did not answer – loading is tried again by itself (a save is not: the person decides). */
const noDatabase = (e: unknown) => e instanceof ApiError && e.status === 503
const request = <T,>(url: string, init: RequestInit = {}): Promise<T> =>
  (init.method ?? 'GET').toUpperCase() === 'GET' ? askAgain(url, () => ask<T>(url, init), noDatabase) : ask<T>(url, init)

async function ask<T>(url: string, init: RequestInit): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase()
  const headers = new Headers(init.headers)
  if (method !== 'GET' && method !== 'HEAD') headers.set('X-CSRFToken', decodeURIComponent(csrfToken()))
  let res: Response
  try {
    res = await fetch(url, { ...init, headers, credentials: 'same-origin' })
  } catch {
    throw new ApiError('Cannot reach the server. Start it with ./start.sh')
  }
  noteServerVersion(res.headers.get('X-MRM-Version'))
  const data = await res.json().catch(() => ({}))
  noteTrouble(res.status === 503 && data.database === 'down' ? data.error : '')
  if (res.status === 401 && data.auth === 'required') window.dispatchEvent(new Event(SIGNED_OUT_EVENT))
  if (res.status === 403 && !data.error) throw new ApiError('This page was open too long – reload it and try again.')
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, data.checks, data.fields, res.status)
  return data as T
}

const send = (body: unknown, method = 'POST'): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export type DecisionItem = { internal_no: string; master_row: number; also_rows?: number[] } | { internal_no: string; action: 'new'; rejected_rows: number[] }
export type MasterEditIn = { master_row: number; field: string; internal_no: string; choice: EditChoice | null }

export type CleanDecisionIn = {
  key: string; choice: CleanChoice | null
  data?: { keep?: number | string; row?: number; rows?: number[]; excluded?: number[]; type?: string; cover?: string; a?: string; b?: string; songs?: string[]; name?: string; was?: number[]; family?: string; then?: string; level?: string; value?: string | string[]; to?: number | string; title?: string; from?: string; ipis?: string[]; also?: number[]; remark?: number | null; at?: number; both?: boolean }
  /** for the Undo section: the songs it concerns, what it did in plain words; items with one group are one change */
  log?: ChangeLog
}
export type ChangeLog = { group?: string; songs?: { key: string; title: string }[]; text: string; minor?: boolean }
export type ListSheet = { name: string; header: string[]; rows: (string | number)[][] }

/** v2.6.0: what a save goes by – the page it comes from, and the client's save that page had loaded (the answers on a song
 *  saved by somebody else since are not written). */
export type Stamp = { page: string; rev?: number }
const stamp = (s?: Stamp | number): Stamp => typeof s === 'object' ? s : { page: PAGE, rev: s }

export interface TaskPatch { state?: TaskState; owner?: string; due_date?: string | null; note?: string }

export const api = {
  /** v3.4.0: one ISRC or Spotify track link, looked up on the web. */
  webSong: (q: string) => request<WebResult>(`/api/web-song/?${new URLSearchParams({ q })}`),
  me: () => request<{ user: User | null }>('/api/auth/me/').then((d) => d.user),
  login: (email: string, password: string) => request<{ user: User }>('/api/auth/login/', send({ email, password })).then((d) => d.user),
  logout: () => request('/api/auth/logout/', send({})),
  changePassword: (current: string, next: string) => request<{ user: User }>('/api/auth/password/', send({ current, new: next })),
  users: () => request<{ users: User[] }>('/api/users/').then((d) => d.users),
  createUser: (body: { email: string; name: string; password: string; role?: Role }) => request<User>('/api/users/', send(body)),
  updateUser: (id: number, patch: { name?: string; is_active?: boolean; password?: string; role?: Role }) => request<User>(`/api/users/${id}/`, send(patch, 'PATCH')),
  deleteUser: (id: number) => request(`/api/users/${id}/`, { method: 'DELETE' }),
  clients: () => request<{ clients: ClientRow[]; stages: string[] }>('/api/clients/'),
  client: (id: number) => request<ClientDetail>(`/api/clients/${id}/`),
  updateClient: (id: number, patch: Partial<Pick<ClientRef, 'name' | 'due_date'>>) =>
    request<ClientDetail>(`/api/clients/${id}/`, send(patch, 'PATCH')),
  createClient: (body: { name: string; ipi?: string; assignees?: number[]; due_date?: string | null; home_society?: string }) =>
    request<ClientRef>('/api/clients/', send(body)),
  assignees: (id: number) => request<{ assignees: PersonT[] }>(`/api/clients/${id}/assignees/`).then((d) => d.assignees),
  /** v2.6.0: who the client is assigned to – exactly these users from now on (admins). */
  assign: (id: number, users: number[]) => request<{ assignees: PersonT[]; max: number }>(`/api/clients/${id}/assignees/`, send({ users })).then((d) => d.assignees),
  /** v2.6.0: the songs this page has open – and who works on what, and what others saved since rev. last: the page is being closed. */
  working: (id: number, body: { page: string; hold: SongHold[]; rev?: number; stage?: 1 | 2 }, last = false) =>
    request<{ now: WorkerT[]; changed: ChangedT[]; files: boolean; rev: number }>(`/api/clients/${id}/working/`, { ...send(body), keepalive: last }),
  uploadMaster: (id: number, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request<ClientDetail>(`/api/clients/${id}/master/`, { method: 'POST', body: form })
  },
  deleteMaster: (id: number) => request<ClientDetail>(`/api/clients/${id}/master/`, { method: 'DELETE' }),
  addSocieties: (id: number, societies: string[]) => request<ClientDetail>(`/api/clients/${id}/societies/`, send({ societies })),
  removeSociety: (id: number, society: string) => request<ClientDetail>(`/api/clients/${id}/societies/${society}/`, { method: 'DELETE' }),
  startReport: (id: number, society: string, report_date?: string) =>
    request<RunSummary>(`/api/clients/${id}/societies/${society}/`, send({ report_date })),
  deleteClient: (id: number) => request<{ deleted: number; runs_deleted: number }>(`/api/clients/${id}/`, { method: 'DELETE' }),
  tasks: (clientId: number) => request<{ tasks: TaskT[] }>(`/api/clients/${clientId}/tasks/`).then((d) => d.tasks),
  bulkTasks: (clientId: number, ids: number[], patch: TaskPatch) =>
    request<{ tasks: TaskT[] }>(`/api/clients/${clientId}/tasks/bulk/`, send({ ids, ...patch })).then((d) => d.tasks),
  task: (id: number) => request<TaskT>(`/api/tasks/${id}/`),
  updateTask: (id: number, patch: TaskPatch) => request<TaskT>(`/api/tasks/${id}/`, send(patch, 'PATCH')),
  works: (clientId: number) => request<{ works: WorkRow[] }>(`/api/clients/${clientId}/works/`).then((d) => d.works),
  work: (id: number) => request<WorkDetail>(`/api/works/${id}/`),
  clientExportUrl: (clientId: number, name: 'tasks' | 'catalogue') => `/api/clients/${clientId}/export/${name}/`,
  createRun: (body: { name?: string; client_id?: number | null; report_date?: string }) => request<RunSummary>('/api/runs/', send(body)),
  run: (id: number) => request<RunPayload>(`/api/runs/${id}/`),
  updateRun: (id: number, patch: { name?: string; report_date?: string | null; confirmed_step?: number; completed?: boolean }) => request<RunPayload>(`/api/runs/${id}/`, send(patch, 'PATCH')),
  deleteRun: (id: number) => request(`/api/runs/${id}/`, { method: 'DELETE' }),
  upload: (id: number, kind: FileKind | 'auto', file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request<RunPayload & { detected: FileKind }>(`/api/runs/${id}/files/${kind}/`, { method: 'POST', body: form })
  },
  decide: (id: number, internal_no: string, action: 'link' | 'reject' | 'clear', master_row?: number | null, rev?: number) =>
    request<RunPayload>(`/api/runs/${id}/decisions/`, send({ internal_no, action, master_row, stamp: stamp(rev) })),
  masterEdits: (id: number, edits: { master_row: number; field: string; internal_no: string; choice: EditChoice | null }[], rev?: number) =>
    request<RunPayload>(`/api/runs/${id}/master-edits/`, send({ edits, stamp: stamp(rev) })),
  confirmAll: (id: number, items: { internal_no: string; master_row: number }[], rev?: number) =>
    request<RunPayload>(`/api/runs/${id}/decisions/`, send({ items, stamp: stamp(rev) })),
  /** Many review decisions in one request: links, and "new song" (every suggestion rejected). */
  decideMany: (id: number, items: DecisionItem[], rev?: number) => request<RunPayload>(`/api/runs/${id}/decisions/`, send({ items, stamp: stamp(rev) })),
  flagSongs: (id: number, keys: string[], on: boolean, rev?: number) => request<RunPayload>(`/api/runs/${id}/song-flags/`, send({ keys, on, stamp: stamp(rev) })),
  verify: (id: number) => request<VerifyResult>(`/api/runs/${id}/verify/`),
  pair: (id: number, work?: string | null, row?: number | null) =>
    request<PairResult>(`/api/runs/${id}/pair/?${new URLSearchParams({ work: work ?? '', row: row ? String(row) : '' })}`),
  exportUrl: (id: number, name: string) => `/api/runs/${id}/export/${name}/`,
  /** The consolidate flow: each step's comparison blocks (step 1–3) and every step's counts. */
  steps: (clientId: number, step: number) => request<StepsPayload>(`/api/clients/${clientId}/steps/?step=${step}`),
  /** What the three files hold for one LNV row. */
  stepRow: (clientId: number, row: number) => request<{ records: SongRecord[] }>(`/api/clients/${clientId}/steps/?row=${row}`).then((d) => d.records),
  clean: (clientId: number) => request<CleanPayload>(`/api/clients/${clientId}/clean/`),
  uploadDsp: (clientId: number, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request<CleanPayload>(`/api/clients/${clientId}/clean/`, { method: 'POST', body: form })
  },
  chooseDspSheet: (clientId: number, sheet: string) => request<CleanPayload>(`/api/clients/${clientId}/clean/`, send({ sheet })),
  deleteDsp: (clientId: number) => request<CleanPayload>(`/api/clients/${clientId}/clean/`, { method: 'DELETE' }),
  /** Many Data clean decisions in one request; choice null clears one. */
  cleanDecide: (clientId: number, items: CleanDecisionIn[]) => request<CleanPayload>(`/api/clients/${clientId}/clean/decisions/`, send({ items })),
  /** Every filled column of these DSP sheet rows. */
  cleanRows: (clientId: number, rows: number[]) => request<{ rows: { row: number; fields: { name: string; value: string }[] }[] }>(`/api/clients/${clientId}/clean/rows/?rows=${rows.join(',')}`),
  cleanExportUrl: (clientId: number) => `/api/clients/${clientId}/clean/export/`,
  /** Save step 1 decisions without rebuilding the result (step 1 keeps its own state while the reviewer works). */
  mergeSave: (clientId: number, items: CleanDecisionIn[], hold?: Record<string, { rows: Record<string, string>; vers: Record<string, number> }>, from?: Stamp | number) =>
    request<{ saved: number; blocked: BlockedT[] }>(`/api/clients/${clientId}/clean/decisions/`, send({ items, quiet: true, hold, stamp: stamp(from) })),
  mergeExportUrl: (clientId: number) => `/api/clients/${clientId}/steps/merged/`,
  /** The final LNV: the stage 2 LNV with step 3's (IPRS) answers. */
  lnvUpdateUrl: (clientId: number) => `/api/clients/${clientId}/steps/lnv/`,
  /** v3.0.2: step 3's result – the stage 2 LNV with the IPRS answers written in */
  stage2LnvUrl: (clientId: number) => `/api/clients/${clientId}/steps/lnv/?stage=2`,
  /** The stage 1 LNV: the LNV with step 2's answers, A–Z by song or by album. */
  /** rows: the songs checked in step 2 (the default), only the completed ones (v2.3.0), or every row of the LNV */
  stage1Url: (clientId: number, order: LnvOrder = 'song', rows: LnvRows = 'checked') =>
    `/api/clients/${clientId}/steps/lnv/?stage=1${rows === 'checked' ? '' : `&rows=${rows}`}${order === 'album' ? '&order=album' : ''}`,
  /** v2.3.0: the stage 1 LNV as rows to look at – read back from the very file the download gives. */
  stage1Preview: (clientId: number, order: LnvOrder, rows: LnvRows) =>
    request<LnvPreviewT>(`${api.stage1Url(clientId, order, rows)}&preview=1`),
  /** v3.8.0: the songs of that file whose Other version has the Original's ISRC, not kept so by the reviewer – asked before the download. */
  stage1Shared: (clientId: number, rows: LnvRows) => request<{ shared: SharedSong[] }>(`${api.stage1Url(clientId, 'song', rows)}&check=1`).then((d) => d.shared),
  /** Mark Muso vs LNV completed (its result is kept as the stage 2 LNV), or open it again. */
  completeStage1: (clientId: number, done: boolean) => request<ClientDetail>(`/api/clients/${clientId}/stage1/`, send({ done })),
  /** v2.5.11: step 2's completed songs and their checked matches, for the client list */
  progress: (clientId: number, completed: CompletedCount | null, today?: DayCount) =>
    request<{ completed: CompletedCount }>(`/api/clients/${clientId}/progress/`, send({ ...(completed ? { completed } : {}), ...(today ? { today } : {}) })),
  /** v3.1.0: the people the client's LNV names with their CAE / IPI and Joshua ID (stage 2: the stage 2 LNV) */
  lnvPeople: (clientId: number, stage: 1 | 2 = 1) => request<{ people: LnvPerson[] }>(`/api/clients/${clientId}/people/${stage === 2 ? '?stage=2' : ''}`).then((d) => d.people),
  stage2Url: (clientId: number) => `/api/clients/${clientId}/stage2/`,
  /** A corrected stage 2 LNV, in place of the one step 2 made. */
  uploadStage2: (clientId: number, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request<ClientDetail>(`/api/clients/${clientId}/stage2/`, { method: 'POST', body: form })
  },
  /** The Undo section: every change made to a song in Muso vs LNV; undone (with the later ones on the same decisions), or made again. */
  changes: (clientId: number) => request<{ changes: ChangeT[] }>(`/api/clients/${clientId}/changes/`).then((d) => d.changes),
  undo: (clientId: number, ids: number[]) => request<{ undone: number[]; changes: ChangeT[] }>(`/api/clients/${clientId}/changes/`, send({ undo: ids, stamp: stamp() })),
  redo: (clientId: number, id: number) => request<{ changes: ChangeT[] }>(`/api/clients/${clientId}/changes/`, send({ redo: id, stamp: stamp() })),
  /** Add a song by typing it: the LNV's fields, and the song saved (key: an earlier one corrected). */
  songForm: (clientId: number) => request<SongForm>(`/api/clients/${clientId}/songs/`),
  saveSong: (clientId: number, data: TypedData, log: ChangeLog, key?: string, rev?: number, also?: { key: string; title: string }[]) =>
    request<{ key: string }>(`/api/clients/${clientId}/songs/`, send({ data, log, key, stamp: stamp(rev), split: data.split, also })),
  /** v3.6.0: what "Create new metadata" opens with – the LNV row's details (row), who else has the ISRC */
  splitStart: (clientId: number, stage: 1 | 2, isrc: string, row: number | null, mine: number[]) =>
    request<{ data: Partial<TypedData> | null; notes: string[] }>(`/api/clients/${clientId}/${stage === 1 ? 'songs' : 'iprs-review'}/?${new URLSearchParams({ split: isrc, row: String(row ?? ''), mine: mine.join(',') })}`),
  /** How the IPI / CAE list has a name. */
  /** v2.3.0: the members a name typed may be – the very name (PA or PP) first, then names like it. */
  ipiSuggest: (q: string) => request<{ list: boolean; exact: IpiHit[]; similar: IpiHit[] }>(`/api/ipi/suggest/?${new URLSearchParams({ q })}`),
  ipiLookup: (name: string) => request<{ found: { name: string; ipi: string } | null }>(`/api/ipi/lookup/?${new URLSearchParams({ name })}`).then((d) => d.found),
  /** The Remark dropdown's list (Settings), one for every user and client. */
  remarks: () => request<{ remarks: RemarkT[] }>('/api/remarks/').then((d) => d.remarks),
  addRemark: (name: string, help: string) => request<{ remarks: RemarkT[] }>('/api/remarks/', send({ name, help })).then((d) => d.remarks),
  updateRemark: (id: number, patch: { name?: string; help?: string; active?: boolean; move?: -1 | 1 }) => request<{ remarks: RemarkT[] }>(`/api/remarks/${id}/`, send(patch, 'PATCH')).then((d) => d.remarks),
  removeRemark: (id: number) => request<{ remarks: RemarkT[] }>(`/api/remarks/${id}/`, { method: 'DELETE' }).then((d) => d.remarks),
  /** v2.2.1: the kinds of version (Other version), the app's and the ones reviewers added – one list for everyone. */
  versionKinds: () => request<{ kinds: VersionKindT[] }>('/api/version-kinds/').then((d) => d.kinds),
  addVersionKind: (name: string) => request<{ kinds: VersionKindT[] }>('/api/version-kinds/', send({ name })).then((d) => d.kinds),
  /** v2.5.6: step 2's lists – Language, Type of Work, Work type: the app's values and the ones reviewers added, for everyone. */
  songLists: () => request<{ lists: Record<string, VersionKindT[]> }>('/api/song-lists/').then((d) => d.lists),
  addSongValue: (field: string, name: string) => request<{ lists: Record<string, VersionKindT[]> }>('/api/song-lists/', send({ field, name })).then((d) => d.lists),
  /** A list of the review screen as Excel. */
  listFile: async (clientId: number, name: string, sheets: ListSheet[]) => {
    const res = await fetch(`/api/clients/${clientId}/lists/`, { ...send({ name, sheets }), credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': decodeURIComponent(csrfToken()) } })
    if (!res.ok) throw new ApiError((await res.json().catch(() => null))?.error ?? 'The file could not be prepared.')
    return { name: /filename="?([^";]+)"?/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `${name}.xlsx`, blob: await res.blob() }
  },
  /** The IPI / CAE list: its summary and uploads, and one page of members (search, filter). */
  ipi: (q = '', show: IpiShow = 'all', page = 1) => request<IpiPayload>(`/api/ipi/?${new URLSearchParams({ q, show, page: String(page) })}`),
  /** A member list uploaded: new names added, changed ones updated – replace also removes the names it does not have. */
  uploadIpi: (file: File, replace = false) => {
    const form = new FormData()
    form.append('file', file)
    if (replace) form.append('replace', '1')
    return request<IpiPayload>('/api/ipi/', { method: 'POST', body: form })
  },
  clearIpi: () => request<IpiPayload>('/api/ipi/', { method: 'DELETE' }),
  /** v3.0.0: LNV vs IPRS in the Muso vs LNV way – the stage 2 LNV's songs with the IPRS works beside them. */
  iprsReview: (clientId: number) => request<IprsReviewPayload>(`/api/clients/${clientId}/iprs-review/`),
  /** v3.1.0: Add a song in LNV vs IPRS – the stage 2 LNV's fields */
  iprsSongForm: (clientId: number) => request<SongForm>(`/api/clients/${clientId}/iprs-review/?form=1`),
  iprsCounts: (clientId: number) => request<{ ready: boolean; counts?: IprsCounts; why?: string }>(`/api/clients/${clientId}/iprs-review/?counts=1`),
  iprsSave: (clientId: number, items: IprsItem[], rev?: number) =>
    request<IprsReviewPayload>(`/api/clients/${clientId}/iprs-review/`, send({ items, stamp: stamp(rev) })),
  /** v3.0.1: Preview in LNV – the rows one song gets in the final LNV */
  iprsPreview: (clientId: number, song: string) => request<IprsPreview>(`/api/clients/${clientId}/iprs-review/?preview=${encodeURIComponent(song)}`),
  /** v3.0.1: the Undo section of step 3 */
  iprsChanges: (clientId: number) => request<{ changes: ChangeT[] }>(`/api/clients/${clientId}/iprs-review/?changes=1`).then((d) => d.changes),
  iprsUndo: (clientId: number, ids: number[]) => request<{ changes: ChangeT[] }>(`/api/clients/${clientId}/iprs-review/`, send({ undo: ids })).then((d) => d.changes),
  iprsRedo: (clientId: number, id: number) => request<{ changes: ChangeT[] }>(`/api/clients/${clientId}/iprs-review/`, send({ redo: id })).then((d) => d.changes),
  /** The IPRS report, added in LNV vs IPRS: the society is added and its report opened when needed. */
  uploadIprs: async (clientId: number, file: File, run?: number | null) => {
    if (!run) {
      await request<ClientDetail>(`/api/clients/${clientId}/societies/`, send({ societies: ['IPRS'] }))
      run = (await request<RunSummary>(`/api/clients/${clientId}/societies/IPRS/`, send({ report_date: new Date().toISOString().slice(0, 10) }))).id
    }
    const form = new FormData()
    form.append('file', file)
    return request<RunPayload & { detected: FileKind }>(`/api/runs/${run}/files/iprs/`, { method: 'POST', body: form })
  },
}

export type LnvOrder = 'song' | 'album'
/** Which rows the stage 1 LNV holds: the songs checked in step 2, only the completed ones, or every row. */
export type LnvRows = 'checked' | 'completed' | 'all'
/** The stage 1 LNV's preview: its columns, and each row – the row in the file, what the app changed on it. */
/** v3.8.0: a song with the Original's ISRC on an Other version too. keys: what "sameisrc:<key>" answers it · row: in the file · lnv: in the uploaded LNV */
export type SharedSong = { family: string; title: string; row: number; isrcs: string[]
  versions: { keys: string[]; title: string; kind: string; film: string; row: number; lnv: number | null; shared: string[] }[] }
export type LnvPreviewT = { shared?: SharedSong[]; columns: string[]; total: number
  rows: (Record<string, string> & { row: number; changes: string[]; marks?: Record<string, string> })[]
  /** v2.4.0: what each colour of the file means */
  colours?: { key: string; rgb: string; name: string; means: string }[] }
export type IpiShow = 'all' | 'new' | 'updated'

/* ---------- v3.0.0: LNV vs IPRS (step 3) ---------- */
export type IprsPerson = { name: string; ipi: string; role: string; perf: number | null; slot?: number | null }
export type IprsCode = { slot: number; code: string; isrc: string; client_status: string; general_status: string; purpose: string }
export type IprsLnvRow = {
  row: number; role: 'original' | 'version'; title: string; alt_title: string; movie: string; alt_movie: string; isrcs: string[]; isrc_cell: string
  iswc: string; track: string; original_title: string; language: string; type_of_work: string; work_type: string; duration: string; year: string
  composers: IprsPerson[]; authors: IprsPerson[]; publishers: IprsPerson[]; singers: IprsPerson[]; codes: IprsCode[]; family: string | null
  /** the IPRS works put on this row */
  works: string[]
  /** a row with no IPRS work: to register, or (a version with the Original's writers) the Original's tunecode with its ISRC */
  check: { status: string; text: string; code?: string; isrc?: string } | null
}
export type IprsContributor = { role: string; name: string; show: string; ipi: string; society: string; per: number | null; mec: number | null; set: string }
export type IprsTo = 'original' | 'version' | 'new' | 'not_ours'
export type IprsPlace = { to: IprsTo; family: string | null; row: number | null; kind: string | null; by?: 'you' | 'app'; sure?: boolean }
export type IprsTitleQ = { iprs: string; lnv: string; choice: 'iprs' | 'lnv' | 'custom'; text: string; already: boolean; asked: boolean }
export type IprsCaeQ = { key: string; name: string; iprs_name: string; ipi: string; role: string; group: string; slot: number; lnv_name: string; lnv: boolean; list: boolean; asked: boolean }
export type IprsChecks = {
  isrc: { linked: boolean; slot: number | null; block_isrc: string; new_isrc: string; lnv_only: string[]; remark: string }
  shares: { C: number; A: number; E: number }; standard: boolean
  client_status: string; general_status: string; client_notes: string[]; general_notes: string[]
  client_share?: number; client_want?: number | null; version_note: string; version_isrc?: string
}
export type IprsWork = {
  no: string; title: string; alt_title: string; production: string; isrc: string; iswc: string; language: string; duration: string
  category: string; status: string; performer: string; contributors: IprsContributor[]
  /** the app's answer (to null: a work the LNV lacks) · where it goes now (the reviewer's answer, else the app's sure one) */
  suggest: { to: IprsTo | null; family: string | null; row: number | null; kind: string | null; sure: boolean }
  place: IprsPlace | null; answer: { to?: IprsTo; family?: string; row?: number | null; kind?: string } | null
  method: string; reason: string; score: number | null; home: string | null
  checks: IprsChecks
  questions: { title?: IprsTitleQ; album?: IprsTitleQ; isrc?: { isrc: string; add: boolean; asked: boolean }; caes: IprsCaeQ[] }
  purpose: string
  /** v3.0.3: statuses / remark typed by the reviewer – what the checks said before */
  typed?: Partial<Record<'client_status' | 'general_status' | 'purpose', string>>
}
export type IprsFamily = { key: string; title: string; album: string; head: number; rows: IprsLnvRow[]; works: string[]; answered: number; total: number
  state: 'todo' | 'part' | 'done' | 'complete' | 'lnv_only'
  /** v3.1.0: the songs typed by the reviewer (Add a song) – key add:<id> */
  typed?: { key: string; data: TypedData }[] }
export type IprsCounts = { songs: number; with_iprs: number; works: number; new_works: number; new_open: number; open: number; client_less: number; need_reg: number
  on_rows: number; new_rows: number; not_ours: number; complete: number; added?: number }
export type IprsReady = { ready: true; families: IprsFamily[]; works: Record<string, IprsWork>; new: string[]; counts: IprsCounts
  client: { name: string; ipis: string[] }; who: Record<string, { by: string; at: string }>; rev: number; blocked: BlockedT[]; files: { lnv2: string; iprs: string }
  /** v3.0.1: the values typed (key e:r<row>:<field> / e:w<work>:<field>) – and what was there before */
  edits: Record<string, { v: string[]; was: string[] }>
  /** v3.0.1: Last updated – the songs changed last, and when each song was (key: r<row> or w:<work>) */
  updates: { last: LastUpdate[]; songs: Record<string, string> } }
/** v3.0.1: one cell of Preview in LNV – its value, the answer key it is typed with (none: not typed here), what step 3 fills */
export type IprsPreviewCell = { v: string[]; key: string | null; filled: string[] }
export type IprsPreviewBlock = { slot: number; code: string; isrc: string; client: string; general: string; purpose: string; new: boolean; filled: string[] }
export type IprsPreviewRow = { key: string; row: number | null; label: string; tone: 'keep' | 'version' | 'new'; note: string; kind: string; orig: string
  cells: Record<string, IprsPreviewCell>; blocks: IprsPreviewBlock[]; caes: string[]; notes: string[] }
export type IprsPreview = { rows: IprsPreviewRow[]; left: string[] }
export type IprsReviewPayload = IprsReady | { ready: false; why: string; rev: number }
/** key: w:<work> (where it goes) · t:<work> (title / album) · i:<work> (its ISRC) · c:<work>:<ipi> (a CAE) · done:<song> */
export type IprsItem = { key: string; data: Record<string, unknown> | null; song?: string; title?: string
  /** v3.0.1: the Undo section's line for it (one group: one change) */
  log?: { group?: string; text: string } }
