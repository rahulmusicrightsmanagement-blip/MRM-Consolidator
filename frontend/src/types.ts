import type { Split } from './pages/client/splitModel'
// Shapes returned by the Django API (catalogue/engine).

export type FileKind = 'iprs' | 'master' | 'prs'
export type Status = 'Match' | 'Amend' | 'Registration'

/** Muso vs LNV (step 2) marked completed: when and by whom; changed – answers given since (steps payload only). */
export interface Stage1Done { done_at: string; by: string; changed?: boolean }
/** v2.6.0: a user a client is assigned to. */
export interface PersonT { id: number; name: string; email: string; role: Role; is_active: boolean }
/** owner: the names of the users it is assigned to (a client from before v2.6.0: the owner typed then). */
export interface ClientRef { id: number; name: string; ipi: string; owner: string; due_date: string | null; home_society: string; stage1?: Stage1Done | null; assignees?: PersonT[] }

export interface RunStats {
  stage?: number
  works?: number
  contributor_rows?: number
  errors?: number
  warnings?: number
  master_songs?: number
  master_issues?: number
  linked?: number
  matched?: number
  with_differences?: number
  review?: number
  iprs_only?: number
  master_only?: number
  final_total?: number
  added?: number
  societies?: Record<string, Record<Status, number>>
  master_updates?: number
  actions_open?: number
  actions_done?: number
  actions_started?: number
  work?: Record<string, Record<string, { open: number; done: number }>>
  track?: { index: number; label: string }
}

export interface RunSummary {
  id: number
  name: string
  client: ClientRef | null
  summary: RunStats
  report_date: string | null
  society: string
  confirmed_step: number
  completed_at: string | null
  steps: string[]
  client_name: string
  client_ipi: string
  created_at: string
  updated_at: string
  files: Record<FileKind, { name: string; uploaded_at: string } | null>
}

export interface Check { label: string; passed: boolean; detail: string }

export interface Contributor {
  source_row: number
  set_no: string
  name_type: string
  role: string
  name: string
  ipi: string
  society: string
  per_own: number | null
  per_collect: number | null
  mec_own: number | null
  mec_collect: number | null
  sync_own: number | null
  sync_collect: number | null
  wrapped_rows?: number[]
}

export interface IprsWork {
  internal_no: string
  title: string
  alt_title: string
  iswc: string
  isrc: string
  duration: string
  language: string
  category: string
  status: string
  performer: string
  production: string
  source_rows: number[]
  contributors: Contributor[]
  authors: Contributor[]
  composers: Contributor[]
  publishers: Contributor[]
  issue_codes: string[]
}

export interface Issue {
  internal_no?: string
  row?: number
  title: string
  severity: 'error' | 'warning' | 'info'
  code: string
  message: string
}

export interface CleanupEntry { row: number; column: string; original: string; cleaned: string; action: string }

export interface IprsResult {
  client: { internal_no: string; name: string; ipi_name_no: string; ipi_base_no: string }
  checks: Check[]
  works: IprsWork[]
  cleanup: CleanupEntry[]
  issues: Issue[]
  stats: {
    works: number
    contributor_rows: number
    footer_count: number | null
    rows_per_work: Record<string, number>
    languages: Record<string, number>
    categories: Record<string, number>
    client_roles: Record<string, number>
  }
}

export interface MasterPerson { slot: number; name: string; ipi: string; role: string; perf: number | null; mech: number | null }
export interface Registration { society: string; slot: number; code: string; isrc: string; iswc: string; client_status?: string; general_status?: string }

export interface MasterSong {
  row: number
  sn: string
  title: string
  alt_title?: string
  movie?: string
  duration?: string
  singers: MasterPerson[]
  composers: MasterPerson[]
  authors: MasterPerson[]
  publishers: MasterPerson[]
  registrations: Registration[]
  isrcs: string[]
  iswcs: string[]
  has_credits: boolean
}

export interface MasterResult {
  songs: MasterSong[]
  issues: Issue[]
  stats: { songs: number; columns: number; blocks: number; societies: string[]; multiline_cells: number; with_credits: number }
}

export interface FieldCompare {
  field: string
  iprs: string
  master: string
  result: 'same' | 'different' | 'missing_master' | 'missing_iprs' | 'ipi_mismatch' | 'fill'
  note: string
}

export interface Candidate { row: number; title: string; methods: string[]; title_score: number; shared_contributors: number; alt_title?: string; match?: MatchEvidence }

export interface Link {
  internal_no: string
  title: string
  candidates: Candidate[]
  master_row: number | null
  master_title?: string
  method: string
  state: 'linked' | 'review' | 'unmatched'
  reason: string
  needs_code_fill?: boolean
  comparison?: { fields: FieldCompare[]; differences: number; status: 'matched' | 'differences' }
  match?: MatchEvidence
  /** Further master rows the reviewer marked as the same song. */
  also_rows?: number[]
}

export interface MappingResult {
  links: Link[]
  master_only: { row: number; title: string; iprs_codes: string[] }[]
  summary: Record<string, number>
}

export interface FinalRow {
  key: string
  origin: 'master' | 'iprs'
  master_row: number | null
  title: string
  iprs_works: string[]
  fills: { field: string; value: string; reason: string }[]
  iswc?: string
  isrc?: string
  language?: string
  category?: string
}

export interface FinalResult {
  rows: FinalRow[]
  added: FinalRow[]
  pending: string[]
  summary: Record<string, number>
}

export interface SocietyStatus {
  society: string
  status: Status
  codes: string[]
  method: string
  reasons: string[]
  notes?: string[]
  issues?: { code: string; text: string }[]
  master_updates: string[]
}

export interface TunecodeRow {
  key: string
  origin: 'master' | 'iprs'
  master_row: number | null
  title: string
  societies: Record<string, SocietyStatus>
  master_updates: string[]
}

export interface TunecodeResult {
  rows: TunecodeRow[]
  summary: Record<string, Record<Status, number> | number>
  prs_not_in_report: { code: string; title: string; writers: string[] }[]
}

export interface PipelineResult {
  iprs: IprsResult | null
  master: MasterResult | null
  prs: { works: PrsWork[]; writer_columns: number; checks: Check[]; stats: { works: number } } | null
  mapping: MappingResult | null
  final: FinalResult | null
  tunecodes: TunecodeResult | null
  /** What goes into the master's IPRS columns (IPRS reports only). */
  fill?: FillResult | null
  errors: Partial<Record<FileKind, { message: string; checks?: Check[] }>>
}

export interface FillBlock {
  slot: number
  internal_no: string
  title: string
  isrc: string
  iswc: string
  client_status: string
  general_status: string
  client_reasons: string[]
  general_reasons: string[]
  purpose: string
  already_in_master: boolean
  /** first: written into this block now · kept: an earlier amendment round, left as it is · new: next block after it */
  round: 'first' | 'kept' | 'new'
  earlier: number[]
  date?: string
}
export type FillState = 'uploaded' | 'amend' | 'not_registered' | 'not_our_work' | 'pending'
export interface FillRow {
  key: string
  origin: 'master' | 'iprs'
  master_row: number | null
  title: string
  state: FillState
  blocks: FillBlock[]
  overflow: string[]
  not_our_work: boolean
  marked_in_master: boolean
  /** Where a "Not registered" / "Not our work" status is written: the first empty IPRS block; null = already marked. */
  status_slot: number | null
}
export interface FillResult {
  rows: FillRow[]
  slots: number
  summary: Record<FillState, number> & { blocks: number; multi: number; overflow: number; client_amend: number; general_amend: number; new_rounds: number; kept: number }
}

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'info'
export interface VerifyItem { row?: number | null; code?: string; title?: string; detail: string }
export interface VerifyCheck { step: number; id: string; label: string; status: CheckStatus; detail: string; items: VerifyItem[] }
/** [column index, before, after, state, why] */
export type PreviewCell = [number, string, string, 'same' | 'changed' | 'added' | 'unexpected', string]
export interface PreviewRow { row: number; title: string; kind: 'master' | 'added'; changed: number; unexpected: number; amend: boolean; cells: PreviewCell[] }
export interface PreviewColumn { col: number; letter: string; header: string; group: string }
export interface VerifyResult {
  checks: VerifyCheck[]
  summary: { pass: number; warn: number; fail: number; info: number; cells_changed: number; cells_unexplained: number; rows: number; added: number }
  preview: { columns: PreviewColumn[]; rows: PreviewRow[] }
}

export interface PrsWork {
  row: number
  title: string
  code: string
  iswc: string
  iswc_valid: string
  writers: string[]
  publishers: string[]
  work_status: string
  distributed: string
  other_info: string
}

/** The reviewer's pick for one field of one master song: write the IPRS value into our master, or keep ours. */
export type EditChoice = 'iprs' | 'master'
export interface MasterEdit { master_row: number; field: string; internal_no: string; choice: EditChoice }

export interface RunPayload {
  run: RunSummary; result: PipelineResult; latest: boolean; work_ids: Record<string, number>; master_edits: MasterEdit[]
  /** v2.6.0: the client's save these answers include · the answers of the last save that were not written, and why */
  rev?: number; blocked?: import('./lib/workingModel').BlockedT[]
}

/* ---------------- persistent catalogue ---------------- */

export type TaskState = 'open' | 'in_progress' | 'submitted' | 'verified' | 'done' | 'dismissed'
export type TaskType = 'register' | 'add_client_credit' | 'correct_credits' | 'merge_duplicates' | 'fix_master'
export type RegStatus = 'registered' | 'not_registered' | 'needs_amend' | 'duplicate'

export interface TaskEventT { kind: string; text: string; at: string }
export interface TaskT {
  id: number
  work: { id: number; mrm_id: string; title: string }
  society: string
  type: TaskType
  type_label: string
  state: TaskState
  state_label: string
  detail: string[]
  owner: string
  due_date: string | null
  note: string
  created_at: string
  updated_at: string
  opened_report: string | null
  closed_report: string | null
  codes: string[]
  events?: TaskEventT[]
}

export interface Coverage { total: number; registered: number; clean: number; statuses: Partial<Record<RegStatus, number>> }
export interface SocietyMeta { code: string; name: string; country: string; kind: string; file: string; available: boolean }
export interface SocietySummary {
  code: string
  meta: SocietyMeta
  status: 'not_started' | 'in_progress' | 'completed'
  steps: string[]
  report: RunSummary | null
  report_count: number
  coverage: Coverage | null
  open_tasks: number
  tasks: number
  review: number
}
/** An LNV file. stage 1: as uploaded · 2: after Muso vs LNV – origin stage1 (made from step 2's answers) or upload (a corrected one). */
export interface MasterInfo { id: number; name: string; uploaded_at: string; stage?: 1 | 2; origin?: 'upload' | 'stage1'; by?: string; stats: { songs?: number; columns?: number; societies?: string[]; with_credits?: number; issues?: number; issue_counts?: Record<string, number> } }

export interface ClientMetrics {
  master: MasterInfo | null
  societies: SocietySummary[]
  works: number
  with_iswc: number
  credited: number
  coverage: Record<string, Coverage>
  tasks: { open: number; closed: number; total: number; overdue: number; verified: number; by_type: Record<string, { open: number; closed: number }> }
  stage: { index: number; label: string }
  /** Where the client is in the consolidate flow: 1 files · 2 Muso & LNV · 3 LNV vs IPRS · 4 final LNV */
  journey: { step: number; label: string; steps: string[]; files: { lnv: boolean; dsp: boolean; iprs: boolean; lnv2: boolean }
    needs: { '2': number | null; '3': number | null }; source: string
    /** v2.5.11: step 2's completed songs and the matches (versions) checked in them – null until the step is opened */
    completed?: CompletedCount | null
    /** v3.1.0: what was done on a day, per stage ("1" Muso vs LNV · "2" LNV vs IPRS) – as the step page counted it */
    today?: Record<string, DayCount> | null
    stage1: Stage1Done | null; lnv2: MasterInfo | null
    iprs: { run: number; name: string; uploaded_at: string; works: number | null } | null }
  review: number
  latest_report: RunSummary | null
}
export interface ClientRow extends ClientRef, ClientMetrics { report_count: number; last_song?: { title: string; at: string; by: string } | null }
export interface ClientDetail extends ClientMetrics {
  client: ClientRef
  reports: RunSummary[]
  clean: DspInfo | null
  available_societies: (SocietyMeta & { added: boolean })[]
  changes: {
    new_works: number
    new_tasks: number
    status_changes: { work: string; title: string; society: string; from: RegStatus; to: RegStatus }[]
    verified: { id: number; title: string; label: string }[]
    reopened: { id: number; title: string; label: string }[]
  }
}

export interface WorkRow {
  id: number
  mrm_id: string
  title: string
  origin: 'master' | 'iprs'
  identifiers: Partial<Record<'IPRS' | 'PRS' | 'ISWC' | 'ISRC', string[]>>
  registrations: Record<string, { status: RegStatus; label: string; codes: string[] }>
  open_tasks: number
  task_types: TaskType[]
  credited: boolean
  in_latest: boolean
  writers: string[]
}

export interface Credit { name: string; role: string; ipi: string; share: number | null; master_share?: number | null; society: string; sources: string[] }
export interface MatchEvidence { score: number; evidence: { field: string; points: number; note: string }[] }

export interface WorkDetail extends WorkRow {
  client: ClientRef
  alt_titles: string[]
  language: string
  category: string
  duration: string
  master_row: number | null
  credits: Credit[]
  sources: {
    iprs: IprsWork[]
    master: MasterSong | null
    prs: PrsWork[]
    links: Link[]
    fills: { field: string; value: string; reason: string }[]
    tunecode: TunecodeRow
  }
  first_report: string | null
  last_report: string | null
  registration_detail: { society: string; status: RegStatus; label: string; codes: string[]; found_by: string; issues: { code: string; text: string }[] }[]
  tasks: TaskT[]
  events: TaskEventT[]
  latest_run: number | null
}

/* Every column of one IPRS work next to every column of its master row (GET /api/runs/<id>/pair/). */
export type PairStatus = 'same' | 'different' | 'only_iprs' | 'only_master' | 'one_side'
export interface PairRow { label: string; iprs: string; iprs_col: string; master: string; master_col: string; letter: string; status: PairStatus; note: string }
export interface PairPerson {
  group: 'authors' | 'composers' | 'publishers' | 'others'
  iprs: { row: number; name: string; role: string; ipi: string; society: string; name_type: string; set_no: string
    per_own: number | null; per_collect: number | null; mec_own: number | null; mec_collect: number | null; sync_own: number | null; sync_collect: number | null } | null
  master: { slot: string; col: string; name: string; role: string; ipi: string; joshua: string; perf: number | null; mech: number | null } | null
  diffs: ('ipi' | 'role' | 'perf' | 'mech')[]
}
export interface PairResult {
  internal_no: string | null
  master_row: number | null
  sections: { id: string; title: string; note?: string; rows: PairRow[] }[]
  people: PairPerson[]
  iprs_raw: { columns: { letter: string; header: string }[]; rows: { row: number; cells: string[] }[] } | null
  master_raw: { row: number; columns: { letter: string; header: string; value: string }[] } | null
  counts: Partial<Record<PairStatus, number>>
  master_filled: number
}

export type Role = 'super_admin' | 'admin' | 'member'

export interface User {
  id: number
  email: string
  name: string
  is_active: boolean
  role: Role
  is_super_admin: boolean
  /** Admin or super admin: may open the Users page. */
  is_admin: boolean
  /** v3.1.3: may open Stage 2 (LNV vs IPRS) – every member, or the admins only while it is being built */
  stage2?: boolean
  /** v3.1.3: Stage 2 is closed to the members for now (the admins see it marked "Admins") */
  stage2_admins_only?: boolean
  last_login: string | null
  date_joined: string
}

/* ---------- data clean (step 1: today's LNV against one DSP sheet) ---------- */

export type CleanChoice = 'ignore' | 'keep' | 'duplicate' | 'different' | 'owner' | 'neither' | 'same' | 'fix' | 'ok' | 'add' | 'not_ours' | 'accept' | 'reject' | 'none' | 'accepted' | 'rejected' | 'pending' | 'set' | 'muso' | 'join' | 'main' | 'lnv' | 'custom' | 'deleted' | 'ipi' | 'rows' | 'typed' | 'exact' | 'possible' | 'version' | 'yes' | 'blank'
export interface CleanDecisionT { choice: CleanChoice; data?: { keep?: number | string; row?: number; rows?: number[] }; auto?: boolean; why?: string }
export type CreditKind = 'writer' | 'shared' | 'medley' | 'performer'

export interface DspSong {
  key: string; title: string; album: string; isrcs: string[]; isrc_count: number
  lyricists: string[]; composers: string[]; singers: string[]; year: string; popularity: number
  versions: Record<string, number>; recordings: number; link: string; client_writer: boolean; other_composers: string[]; credit: CreditKind
}
export interface LnvBrief {
  row: number; title: string; movie: string; isrcs: string[]; writers: string[]; year: string; codes: Record<string, number>; has_writers: boolean
  lyricists?: string[]; composers?: string[]; singers?: string[]; alt_title?: string; label?: string; duration?: string; language?: string
}
export interface CleanLink { row: number; score: number; points: number; evidence: string[]; flags: string[]; confirmed?: boolean; lnv: LnvBrief }
interface Decided { key: string; decision?: CleanDecisionT; auto?: Omit<CleanDecisionT, 'auto'> }
export interface MatchedItem extends Omit<Decided, 'auto'> { song: DspSong; confirmed: boolean; links: CleanLink[]; auto: string | null; notes: string[] }
export interface CheckItem extends Decided { song: DspSong; candidates: CleanLink[]; flagged: boolean }
export interface MissingItem extends Omit<DspSong, 'key'>, Decided { song_key: string; rejected: boolean }
export interface DupCase extends Decided { kind: 'duplicate' | 'wrong_isrc'; title: string; keeper: number | null; reasons: string[]; rows: LnvBrief[] }
export interface NameSide { spelling: string; spellings: string[]; lnv: number; dsp: number; songs: string[] }
export interface SpellingItem extends Decided { kind: 'spelling'; a_key: string; b_key: string; similarity: number; a: NameSide; b: NameSide; client: boolean; info: boolean }
export interface JunkItem extends Decided { kind: 'junk'; name: string; count: number; songs: string[]; info?: undefined }
export type NameItem = SpellingItem | JunkItem
export interface FillItem extends Decided { row: number; title: string; field: string; value: string; song: string; song_key: string; score: number; more: number }
export type CleanQueue = 'duplicates' | 'names' | 'missing' | 'fills' | 'check' | 'matched'

export interface CleanSummary {
  songs: number; matched: number; check: number; unmatched: number; missing_writer: number; missing_credit: Partial<Record<CreditKind, number>>
  lnv_rows_matched: number; lnv_not_on_dsp: number; duplicates: number; duplicate_rows: number; names: number; fills: number; writers_differ: number
}
export interface CleanResult {
  source: { name: string; sheet: string; sheets: { name: string; songs: number }[]; rows: number; recordings: number; songs: number; versions: Record<string, number> }
  lnv: { songs: number; with_writers: number; with_isrc: number }
  client_names: string[]
  summary: CleanSummary
  matched: MatchedItem[]; check: CheckItem[]; missing: MissingItem[]; duplicates: DupCase[]; names: NameItem[]; fills: FillItem[]
  open: Record<CleanQueue, number>
  auto: Record<CleanQueue, number>
  decided: number
}
export interface DspInfo {
  id: number; name: string; uploaded_at: string; source: string; sheet: string
  stats: { rows?: number; with_isrc?: number; sheets?: { name: string; songs: number }[] }
  summary: Partial<CleanSummary> & { open?: Record<CleanQueue, number>; source?: string }
}
export interface CleanPayload { master: MasterInfo | null; dsp: DspInfo | null; result: CleanResult | null }

/* ---------- the consolidate flow: 1 clean the DSP sheet · 2 DSP vs LNV · 3 LNV vs IPRS ---------- */

/** One source's record of a song; a block shows several one below another. */
export interface SongRecord {
  src: string; ref: string; row?: number; sheet_row?: number; key?: string; code?: string; link?: string
  fields: Record<string, string | string[]>
  version?: string; why?: string | { text: string; good: boolean }[] | null; score?: number | null; popularity?: number
}
/** Step 1: the DSP export and the LNV in one pass, one case per song (a block of records one below another). */
export type CaseKind = 'names' | 'versions' | 'isrc' | 'check' | 'missing' | 'left_out' | 'twice'
export interface CaseRecord extends SongRecord {
  id?: number; sheet_rows?: number[]; in?: boolean
  /** The names as the IPI / CAE list has them (the member's PA name for a pseudonym or another spelling), per field –
   *  only where they differ from what the file wrote – with each name's IPI */
  ipi?: Record<string, { names: string[]; ids: string[] }>
  /** An LNV record's CAE numbers, beside its names */
  cae?: Record<string, string[]>
  /** A DSP record's fields the reviewer corrected: what the sheet itself has in them */
  edited?: Record<string, string | string[]>
  /** An LNV record: the ISRCs its cell gets besides its own (each ISRC on one row only), the release date and the link
   *  that fill a blank one, and the text a cell holds that is no ISRC (never written over) */
  isrc_add?: string[]; date_add?: string; link_add?: string; isrc_text?: string
  /** v2.4.0: an LNV row's every link (Website1, Website2, Spotify ID, YouTube) */
  links?: string[]
  /** An LNV record that was on screen when the song was begun and that the match no longer offers: still to answer */
  kept?: boolean
  /** Where this DSP recording goes in the LNV: the song's own row (original), or a version's row – lnv_row when the LNV has it */
  part?: 'original' | 'version'; lnv_row?: number | null
  /** Mapped by the reviewer onto this (exactly matched) song: the song it came from, and the LNV row it joined */
  moved?: { from?: string; row?: number; title?: string } | null
  /** The same-song rule on this LNV row: writers same · differ · blank; publisher same · differ · unchecked */
  check?: {
    writers: 'same' | 'close' | 'differ' | 'blank'; publisher: 'same' | 'differ' | 'unchecked'
    /** a shared ISRC · title likeness 0-100 · writers on the DSP side only, on the LNV side only */
    isrc?: boolean; title?: number; odd?: [number, number]
    /** writers on both sides besides the client */
    shared?: number
    /** the user's rule against the DSP recording that fits best (its first sheet row: via): exact – the same
     *  credits (title, version, album, writers, publisher) and ISRC · possible – one of the two · null – neither */
    level?: 'exact' | 'possible' | 'isrc_only' | null; via?: number
    /** the user's two stages: 1 the recording (title, album, ISRC, year) · 2 the work (title, album, writers, publisher) */
    stage1?: boolean; stage2?: boolean
    /** the exact match's second criterion: a singer on both sides – shown, never deciding */
    singer?: 'same' | 'differ' | 'blank' | null
  } | null
}
export interface CaseAnswer {
  /** Song cases: the DSP song's key; choice same (rows) · add · not_ours · deleted (the reviewer deleted the song) */
  song?: string
  /** LNV-twice cases: the decision key; choice duplicate/owner (keep) · different/neither */
  key?: string
  choice: string | null; rows?: number[]; keep?: number | null; by: 'app' | 'you' | null; why?: string
  /** v3.1.6, LNV-twice: one song, but both rows stay (nothing marked a repeat) */
  both?: boolean
  /** the other LNV rows that were on screen when it was linked: still shown, still to check */
  also?: number[]
  /** saved earlier as a new song, but an LNV row now passes the same-song rule: asked again so it is not added twice */
  recheck?: boolean
}
export interface ReviewCase {
  id: string; kind: CaseKind; title: string; why: string; tone?: string | null; isrc?: boolean; popularity?: number
  /** One song name's songs share it – its original, remixes, lofis, parts (the screen shows them together); none for a medley */
  family?: string | null
  /** step 1's merge items this song is made of: each one's recordings (ids) and answer */
  merge: { key: string; status: 'pending' | 'accepted' | 'rejected'; by: 'app' | 'you'; items: { key: string; ids: number[]; status: string }[] } | null
  muso: CaseRecord[]; lnv: CaseRecord[]; answer: CaseAnswer; done: boolean
  /** Sent out of its match by the reviewer (a new row, deleted): the LNV rows it was matched to – to map it back */
  was?: CaseRecord[]
  /** LNV rows the reviewer said this song is not – still shown, answered, beside its other matches; off_then "add": a
   *  new row once no other row is it */
  off?: number[]; off_lnv?: CaseRecord[]; off_then?: string | null
  /** Its versions were on screen when the reviewer began the song: they stay there until each is answered */
  begun?: boolean
  /** Added by the reviewer to another song: it sits under that song's name (to: that song's key) */
  joined?: { to: string; title: string; from: string; was?: string | null }
  /** Linked surely by the app, never asked: listed only under the match tabs */
  auto?: boolean
  /** Song cases: the LNV row an added song becomes */
  new_row: Record<string, string | string[]> | null
  /** Blank fields of the chosen LNV rows the DSP song fills in */
  updates: { key: string; row: number; field: string; value: string; more: number; accept: boolean; by: 'app' | 'you' }[]
  /** The song's versions the LNV already has, each beside its LNV row; answer: same (right) · none (not this
   *  version – added as a new row) · null (the app's match) */
  in_lnv?: { key: string; type: string; row: number; muso: CaseRecord; lnv: CaseRecord; isrc: boolean; album: boolean; year: boolean; answer: 'same' | 'none' | null
    /** the reviewer gave its LNV row to this other recording: shown until it is answered too */
    taken?: string }[]
  /** "Same person?" cases: the two spellings and songs they keep apart */
  names?: { a: string; b: string; songs: string[] }
  /** A song not in the LNV that is a new recording of an LNV work: that row (named as its original in the new row);
   *  sure – the same writers, else only a shared writer */
  origin?: (CaseRecord & { sure: boolean }) | null
}
export type TitleMode = 'main' | 'muso' | 'lnv' | 'custom'
/** Step 2's sections (v2.0): Original (stored as "exact": one row in the LNV – the first match put there, the others its
 *  Alternative work name), Other version (a row of its own), Deleted (out of the LNV). */
export type MatchClass = 'exact' | 'version' | 'deleted' | 'not_ours'
export interface MovedOut { id: number; family: string; title: string; to_title: string; row?: number | null; level?: 'exact' | 'possible'; muso: CaseRecord; lnv: CaseRecord[] }
export interface LastUpdate { key: string; title: string; at: string; by: string; what: string }
/** v2.5.11: songs completed in step 2 and the matches – the versions – checked in them. */
export type CompletedCount = { songs: number; versions: number }
/** v3.1.0: one day's work – songs completed, the versions checked in them, songs added by typing (stage 1 | 2) */
export type DayCount = { date: string; songs: number; versions: number; added: number; stage?: 1 | 2 }
/** v3.1.0: a person the LNV names, with the numbers it has for them */
export type LnvPerson = { name: string; ipi: string; joshua: string; role: string }

export interface Step1 {
  source: string
  /** v2.6.0: the client's save these answers include (put here by the page, from StepsPayload) */
  rev?: number
  counts: {
    rows: number; recordings: number; songs: number; in_lnv: number; adding: number; not_ours: number; undecided: number
    lnv: number; lnv_only: number; cases: number; open: number; needs: number; kinds: Record<CaseKind, number>; fills: number; filled_rows: number
    /** versions getting a row of their own · LNV version rows getting their original named */
    versions_new: number; versions_named: number
    /** values taken from the DSP over the LNV's own */
    picks: number
    /** songs the reviewer deleted · typed */
    deleted?: number; typed?: number
  }
  /** why a song is mapped: a recording (its ISRC, else "#" and its sheet row) -> its remark · the dropdown's choices */
  remarks?: Record<string, { id: number | null; name: string }>; remark_list?: RemarkChoice[]
  /** Songs the reviewer typed ("Add a song"): each a new LNV row under the song it was added to */
  typed?: TypedSong[]
  /** The IPI / CAE list the names were looked up in (none uploaded: absent) */
  ipi?: { version: number; members: number }
  /** Recordings mapped onto another song: their old song name shows them, answered, until it is all checked */
  moved?: MovedOut[]
  /** Last updated: the songs changed last, newest first – and when each song was last changed (by song key) */
  updates?: { last: LastUpdate[]; songs: Record<string, string> }
  /** "pick:<row>:<field>" -> the DSP value the reviewer chose over the LNV's */
  picks: Record<string, string | string[]>
  /** recording id -> the title the reviewer chose for it in the LNV: main · muso · lnv · custom */
  titles: Record<string, { mode: TitleMode; value: string }>
  /** the section the reviewer checked a match in: "class:<LNV row>" · "class:m<recording id>" -> exact (Original) · version · deleted */
  classes?: Record<string, MatchClass>
  /** when each was put there (ms): the first one put in Original is the song's row */
  class_at?: Record<string, number>
  /** v2.2: the kind of version of a match in Other version (Lofi, Remix, Male version …), the class decision's key -> kind */
  class_type?: Record<string, string>
  /** v2.5.6: the Language, Type of Work, Work type picked for a recording beside no LNV row – "tag:m<recording id>:<field>"
   *  -> its new row's ("" left blank) */
  tags?: Record<string, string>
  /** v2.5.14: the songs a match is also an other version of – linked by a reviewer: "<LNV row>" · "m<recording id>" ->
   *  their song name keys and their titles (its Orginal Title names each, a "|" between) */
  version_of?: Record<string, { songs: string[]; titles: string[] }>
  /** v3.8.0: the Other versions kept with an ISRC the Original has too ("<LNV row>" · "m<recording id>" · "t<typed song>" -> the ISRCs) */
  same_isrc?: Record<string, string[]>
  /** v2.5.6: the values reviewers added to the Language, Type of Work and Work type lists, for everyone */
  song_lists?: Record<string, string[]>
  /** v2.2.1: the kinds of version reviewers added (beside the app's own), one list for every user */
  version_kinds?: string[]
  /** the song names marked completed after their preview in the LNV (song name keys) */
  completed?: string[]
  /** v2.5.4: when each was marked completed (song name key -> ISO time) */
  completed_at?: Record<string, string>
  /** v2.5.11: the completed songs and the matches (versions) checked in them, as this page last told the server (the
   *  client list shows them) */
  completed_count?: CompletedCount | null
  cases: ReviewCase[]
  lnv_only: { row: number; title: string; film: string; year: string; writers: string[] }[]
  /** One answer that settles many songs: a name under two spellings, a DSP name that is no writer, one company under two names */
  wins: { key: string; kind: 'name' | 'writer' | 'publisher'; songs: number; examples: string[]; a?: string; b?: string; name?: string }[]
}
export interface StepDecision { choice: string; data: { keep?: number | string; row?: number; rows?: number[] }; by?: 'app' | 'you' }
export interface Step3Line { row: number; title: string; film: string; codes: string[]; why: string[] }
export interface Step3 {
  counts: { works: number; matched: number; review: number; review_open: number; amend: number; register: number; on_screen_amend: number; on_screen_register: number; waiting: number; iprs_only: number }
  review: { key: string; title: string; reason: string; records: SongRecord[]; decision: { row?: number; none?: boolean } | null }[]
  amend: (Step3Line & { detail: string[]; records: SongRecord[] })[]
  register: (Step3Line & { record: SongRecord })[]
  iprs_only: { key: string; title: string; record: SongRecord; not_ours: boolean }[]
  matched: Step3Line[]
}
export interface StepsPayload {
  files: {
    lnv: MasterInfo | null; dsp: DspInfo | null; lnv2: MasterInfo | null
    iprs: { name: string; uploaded_at: string; run: number; report_date: string | null; works: number | null } | null
  }
  run: number | null; source: string; stage1: Stage1Done | null
  /** v2.6.0: the client's save these answers include */
  rev: number
  counts: { '1': Step1['counts'] | null; '3': Step3['counts'] | null }
  step: Step1 | Step3 | null
}

/* ---------- the IPI / CAE list ---------- */

export interface IpiUploadT { id: number; name: string; kind: 'upload' | 'replace' | 'clear'; by: string; at: string
  stats: { names?: number; members?: number; added?: number; updated?: number; unchanged?: number; removed?: number; kept?: number; total?: number } }
export interface IpiNameT { name: string; type: string; ipi: string; role: string; internal_no: string; new: boolean; updated: boolean }
export interface IpiMemberT { member: string; name: string; ipi: string; role: string; names: IpiNameT[]; new: boolean; updated: boolean }
export interface IpiPayload {
  summary: { version: number; names: number; members: number; types: Record<string, number>; latest: IpiUploadT | null; uploads: IpiUploadT[] }
  members: IpiMemberT[]; total: number; page: number; pages: number; q: string; show: string
  upload?: IpiUploadT
}

/* ---------- songs typed by the reviewer, and the change log ---------- */

export interface TypedPerson { name: string; ipi: string; joshua?: string; perf?: number | string; mech?: number | string }
export interface TypedData {
  /** v3.1.0: when it was added (set by the server) – Added today */
  at?: string
  title: string; album: string; isrc: string; links: string[]; to: string; to_title: string
  /** v2.5.14: its Alternative work name and Alternate Film / album (optional, "A | B" for several) */
  alt_title?: string; alt_movie?: string
  people: Record<'composers' | 'authors' | 'singers' | 'publishers', TypedPerson[]>; more: Record<string, string>
  /** v2.5.17: where it goes – the song's Original (merged into its row) or an Other version of it (a row of its own);
   *  none yet: asked in the form (a song typed before: Other version) */
  place?: TypedPlace | ''
  /** v2.5.17: its kind of version (Remix, Lofi …) – Other version only */
  kind?: string
  /** v3.6.0: made from one ISRC of a cell that had several – where it was taken from; also: the other songs it is a version of (stage 2) */
  split?: Split; also?: { key: string; title: string }[]
  /** v3.11.1: the fields the form asks for that were left blank by hand: album · links · people (composer and lyricist) */
  blank?: string[]
  /** v2.5.17: who added it – "Added by …" (set by the server) */
  by?: string
}
/** v3.6.0: not_ours, deleted, check (details checked later) – only a song made from one ISRC (split) */
export type TypedPlace = 'original' | 'version' | 'not_ours' | 'deleted' | 'check'
export interface TypedSong { key: string; data: TypedData; record: CaseRecord; family: string | null; to: string; to_title: string; rows: number[]; add: string | null }
export interface SongForm { more: { key: string; label: string }[]; slots: Record<string, number> }
export interface ChangeT {
  id: number; songs: { key: string; title: string }[]; lines: string[]; by: string; at: string; closed: boolean
  undone_at: string | null; undone_by: string
  /** later changes on the same decisions: undone with it */
  with: number[]
}

/* ---------- remarks (Settings) ---------- */

export interface RemarkChoice { id: number; name: string; help: string }
export interface RemarkT extends RemarkChoice { active: boolean; by: string; at: string }
/** v2.3.0: a member of the IPI / CAE list suggested for a name typed: its real name (PA), IPI, role, its other names (PP …),
 *  the name of it that matched (via) and how close (score, 1 – the very name). */
export interface IpiHit { member: string; name: string; ipi: string; role: string; names: { name: string; type: string }[]; via: string; score: number }
/** v2.2.1: a kind of version (Other version): the app's own, or added by a reviewer – for everyone. */
export interface VersionKindT { name: string; own: boolean; by: string; at: string | null }
