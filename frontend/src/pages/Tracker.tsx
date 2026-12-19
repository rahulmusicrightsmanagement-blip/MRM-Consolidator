import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, CalendarCheck, CalendarDays, CheckCircle2, ChevronRight, Clock, RefreshCw, Trash2, UserPlus, Users } from 'lucide-react'
import type { CSSProperties } from 'react'
import { AppShell } from '../components/AppShell'
import { Button, ConfirmDialog, DataTable, Empty, Guide } from '../components/ui'
import type { Filter } from '../components/ui'
import { AssignDialog, AssignedTo } from '../components/Assign'
import { api } from '../lib/api'
import { onSignOut, useAuth } from '../lib/auth'
import { fmtDate, pct, today } from '../lib/client'
import { dayText, localDay } from '../lib/today'
import { hue, initials } from '../lib/people'
import { useToast } from '../lib/toast'
import type { ClientMetrics, ClientRow, SocietySummary } from '../types'
import { whenText } from './client/when'

/** The consolidate flow every client goes through, one step after the other. */
export const STAGES = ['Add the files', 'Muso vs LNV', 'LNV vs IPRS', 'Final LNV']
const at = (c: ClientMetrics) => (c.journey?.step ?? 1) - 1

/** What still needs a person in the client's current step, in a few words. */
export function journeyNote(j?: ClientMetrics['journey']) {
  if (!j) return ''
  if (j.step === 1) return [!j.files.lnv && 'the LNV', !j.files.dsp && `the ${j.source} export`].filter(Boolean).join(', ').replace(/^/, 'Needs ')
  const n = j.needs[String(j.step) as '2' | '3']
  if (j.step === 4) return 'Ready to download'
  if (j.step === 3 && !j.files.iprs) return 'Needs the IPRS report'
  if (j.step === 2 && n === 0) return 'Ready to mark completed'
  return n == null ? 'Not opened yet' : `${n.toLocaleString('en-IN')} need you`
}

export function StageDots({ journey }: { journey?: ClientMetrics['journey'] }) {
  const n = (journey?.step ?? 1) - 1
  return (
    <div className="stage-cell" title={STAGES[n]}>
      <span className="stage-dots" aria-hidden>
        {[0, 1, 2, 3].map((i) => <span key={i} className={i <= n ? (n === 3 ? 'on done' : 'on') : ''} />)}
      </span>
      <span className={`stage-label s${n}`}>Step {n + 1} of 4 · {STAGES[n]}</span>
    </div>
  )
}

/** One society for one client: status, step, and a bar of registered / to amend / to register. */
export function SocietyCell({ s, code }: { s?: SocietySummary; code?: string }) {
  if (!s) return <div className="soc-mini empty"><span className="soc-code">{code}</span><span className="small muted">Not added</span></div>
  const c = s.coverage
  const amend = c?.statuses.needs_amend ?? 0   // as step 3 counts them
  const register = c?.statuses.not_registered ?? 0
  return (
    <div className={`soc-mini ${s.status}`}>
      <div className="soc-mini-head">
        <span className="soc-code">{s.code}</span>
        <span className={`soc-state ${s.status}`}>
          {s.status === 'completed' ? <><CheckCircle2 size={12} />Done</> : c ? 'Checked' : 'Not started'}
        </span>
      </div>
      {c ? <>
        <span className="soc-bar" title={`${c.registered} registered · ${amend} to amend · ${register} to register (of ${c.total})`}>
          <i className="good" style={{ flexGrow: c.registered }} />
          <i className="warn" style={{ flexGrow: amend }} />
          <i className="bad" style={{ flexGrow: register }} />
        </span>
        <span className="soc-nums"><b>{pct(c.registered, c.total)}%</b>
          {amend > 0 && <span className="t-warn">{amend} amend</span>}
          {register > 0 && <span className="t-bad">{register} register</span>}</span>
      </> : <span className="small muted">Not checked yet</span>}
    </div>
  )
}

const daysUntil = (d: string) => Math.round((new Date(d + 'T00:00:00').getTime() - new Date(today() + 'T00:00:00').getTime()) / 86400000)

function ago(d?: string | null) {
  if (!d) return 'No report'
  const n = -daysUntil(d.slice(0, 10))
  return n <= 0 ? 'Today' : n === 1 ? 'Yesterday' : n < 30 ? `${n} days ago` : fmtDate(d)
}

/** Due date as a pill ("Due in 3 days", "5 days overdue"); clicking opens the date picker. */
function DuePill({ value, done, onSave }: { value: string | null; done: boolean; onSave: (v: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const n = value ? daysUntil(value) : 0
  const tone = !value ? 'unset' : done ? 'done' : n < 0 ? 'overdue' : n <= 7 ? 'soon' : 'later'
  const text = !value ? 'Set due date' : done ? fmtDate(value)
    : n < 0 ? `${-n} day${n === -1 ? '' : 's'} overdue` : n === 0 ? 'Due today' : n <= 7 ? `Due in ${n} day${n === 1 ? '' : 's'}` : fmtDate(value)
  return (
    <span className="due-wrap" onClick={(e) => e.stopPropagation()}>
      <button type="button" className={`due-pill ${tone}`} title={value ? `Due ${fmtDate(value)}` : 'Set a due date'}
        onClick={() => { try { ref.current?.showPicker() } catch { ref.current?.focus() } }}>
        <CalendarDays size={13} />{text}
      </button>
      <input ref={ref} type="date" className="due-input" tabIndex={-1} value={value ?? ''} aria-label="Due date"
        onChange={(e) => onSave(e.target.value || null)} />
    </span>
  )
}

/** The last list loaded, shown at once when the tracker is opened again while a fresh copy loads. */
let lastClients: ClientRow[] | null = null
onSignOut(() => { lastClients = null })   // (the next user sees their own clients only)

export default function Tracker() {
  const [clients, setClients] = useState<ClientRow[] | null>(lastClients)
  const [error, setError] = useState<string | null>(null)
  const [stage, setStage] = useState<number | null>(null)
  const [ask, setAsk] = useState<ClientRow | null>(null)
  const [assigning, setAssigning] = useState<ClientRow | null>(null)   // v2.6.0: its list of users is open
  const { user } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const load = useCallback(() => {
    setError(null)
    api.clients().then((d) => setClients(d.clients)).catch((e) => setError((e as Error).message))
  }, [])
  useEffect(load, [load])
  useEffect(() => { if (clients) lastClients = clients }, [clients])
  const loading = clients === null

  const patch = async (c: ClientRow, p: { due_date?: string | null }) => {
    await api.updateClient(c.id, p)
    setClients((cs) => (cs ?? []).map((x) => x.id === c.id ? { ...x, ...p } : x))
    toast('Saved', 'good')
  }

  const stats = useMemo(() => {
    const list = clients ?? []
    return {
      total: list.length,
      works: list.reduce((n, c) => n + c.works, 0),
      overdue: list.filter((c) => c.due_date && c.due_date < today() && at(c) < 3).length,
      byStage: STAGES.map((_, i) => list.filter((c) => at(c) === i).length),
    }
  }, [clients])

  const rows = (clients ?? []).filter((c) => stage === null || at(c) === stage)
  const societyCodes = [...new Set((clients ?? []).flatMap((c) => c.societies.map((s) => s.code)))]
  const people = [...new Map((clients ?? []).flatMap((c) => c.assignees ?? []).map((p) => [p.id, p])).values()].sort((a, b) => a.name.localeCompare(b.name))
  const filters: Filter<ClientRow>[] = [
    { label: 'Assigned to', options: [...people.map((p) => ({ id: String(p.id), label: p.name })), ...(user?.is_admin ? [{ id: '__none', label: 'Unassigned' }] : [])],
      test: (c, v) => v === '__none' ? !c.assignees?.length : !!c.assignees?.some((p) => String(p.id) === v) },
    { label: 'Due', options: [{ id: 'overdue', label: 'Overdue' }, { id: 'none', label: 'No due date' }], test: (c, v) =>
      v === 'none' ? !c.due_date : (!!c.due_date && c.due_date < today() && at(c) < 3) },
  ]

  return (
    <AppShell>
      <header className="page-header">
        <div><h1>Clients</h1>
          <p className="lede">{loading ? 'Loading…' : <>{stats.total} client{stats.total === 1 ? '' : 's'} · {stats.works.toLocaleString()} works
            {stats.overdue > 0 && <> · <span className="t-bad">{stats.overdue} overdue</span></>}</>}</p></div>
        <div className="page-actions"><Button variant="primary" icon={<UserPlus size={15} />} onClick={() => navigate('/clients/new')}>Add client</Button></div>
      </header>

      <Guide id="clients" title="Getting started" steps={[
        <><b>Add client</b> (top right): the client's name, who works on it, then their two files – the LNV and the Muso export.</>,
        <>Open a client: its <b>two stages</b> are in the sidebar – Stage 1 (files, Muso vs LNV) and Stage 2 (the stage 2 LNV, LNV vs IPRS, the final LNV). The sidebar closes by itself; the lock keeps it open.</>,
        <>Mark <b>Muso vs LNV</b> completed and the client moves to <b>LNV vs IPRS</b> (sidebar): there its stage 2 LNV is checked against the IPRS report, added then.</>,
      ]} />

      <section className="card flush tracker">
        <div className="tracker-tabs" role="tablist" aria-label="Stage">
          <button type="button" role="tab" aria-selected={stage === null} className={stage === null ? 'active' : ''} onClick={() => setStage(null)}>
            All<span className="tab-count">{loading ? '…' : stats.total}</span></button>
          {STAGES.map((label, i) => (
            <button key={label} type="button" role="tab" aria-selected={stage === i} className={stage === i ? 'active' : ''} onClick={() => setStage(stage === i ? null : i)}>
              <span className={`stage-pip p${i}`} />{label}<span className="tab-count">{loading ? '…' : stats.byStage[i]}</span>
            </button>
          ))}
        </div>
        {loading ? (error ? (
          <Empty icon={<AlertTriangle size={22} />} title="Could not load the clients"
            action={<Button icon={<RefreshCw size={14} />} onClick={load}>Try again</Button>}>{error}</Empty>
        ) : (
          <div className="loading"><span className="spinner" />Loading clients…</div>
        )) : clients.length === 0 && !user?.is_admin ? (
          <Empty icon={<Users size={22} />} title="No client is assigned to you yet" action={<Button variant="primary" onClick={() => navigate('/clients/new')}>Add a client</Button>}>
            Ask an admin to assign you one – it shows here then. A client you add yourself is assigned to you.
          </Empty>
        ) : clients.length === 0 ? (
          <Empty icon={<Users size={22} />} title="No clients yet" action={<Button variant="primary" onClick={() => navigate('/clients/new')}>Add the first client</Button>}>
            Add a client with its two files – the LNV and the Muso export – then go through the four steps. The IPRS report comes in step 3.
          </Empty>
        ) : (
          <DataTable<ClientRow> rows={rows} rowKey={(c) => String(c.id)} filters={filters}
            search={(c) => `${c.name} ${c.ipi} ${c.owner} ${(c.assignees ?? []).map((p) => p.email).join(' ')}`} onRowClick={(c) => navigate(`/clients/${c.id}`)}
            empty="No clients at this stage."
            columns={[
              { key: 'client', header: 'Client', sort: (c) => c.name, render: (c) => (
                <div className="client-cell">
                  <span className="client-avatar" style={{ '--h': hue(c.name) } as CSSProperties}>{initials(c.name)}</span>
                  <div className="client-id"><strong>{c.name}</strong>
                    <span className="client-sub"><span>{c.works.toLocaleString()} works</span><span className="mono">IPI {c.ipi || '—'}</span></span></div>
                </div>
              ) },
              { key: 'progress', header: 'Where it is', sort: (c) => at(c) * 100000 - (c.journey.needs[String(at(c) + 1) as '2'] ?? 0), render: (c) => (
                <div className="progress-cell"><span className={`journey-n p${at(c)}`}>{at(c) + 1}</span>
                  <div><span className={`stage-name p${at(c)}`}>{STAGES[at(c)]}</span>
                    <span className="stage-steps" aria-hidden>{[0, 1, 2, 3].map((i) => <i key={i} className={i <= at(c) ? 'on' : ''} />)}</span>
                    <span className="journey-note">{journeyNote(c.journey)}</span>
                    {/* v2.5.11: the songs completed in Muso vs LNV and the versions checked in them */}
                    {c.journey.completed && <span className="journey-done" title={`Muso vs LNV: ${c.journey.completed.songs.toLocaleString('en-IN')} song${c.journey.completed.songs === 1 ? '' : 's'} completed – ${c.journey.completed.versions.toLocaleString('en-IN')} version${c.journey.completed.versions === 1 ? '' : 's'} checked in them`}>
                      <CheckCircle2 size={12} />Completed: <b>{c.journey.completed.songs.toLocaleString('en-IN')} song{c.journey.completed.songs === 1 ? '' : 's'}</b> · <b>{c.journey.completed.versions.toLocaleString('en-IN')} version{c.journey.completed.versions === 1 ? '' : 's'}</b></span>}
                    {/* v3.1.0: what was done today – songs completed, their versions, songs added (the stage the client is at) */}
                    {(() => {
                      const days = c.journey.today ?? {}, own = days[c.journey.step >= 3 ? '2' : '1']
                      const day = own?.date === localDay() ? own : Object.values(days).find((x) => x?.date === localDay())
                      if (!day) return null
                      const stage = day === days['2'] ? 'LNV vs IPRS' : 'Muso vs LNV'
                      return <span className="journey-today" title={`${stage} today: ${dayText(day, day === days['2'] ? 'work' : 'version')}`}>
                        <CalendarCheck size={12} />Today: <b>{day.songs.toLocaleString('en-IN')} song{day.songs === 1 ? '' : 's'}</b> · <b>{day.versions.toLocaleString('en-IN')} {day === days['2'] ? 'work' : 'version'}{day.versions === 1 ? '' : 's'}</b> · <b>{day.added.toLocaleString('en-IN')} added</b></span>
                    })()}
                    {c.last_song && <span className="journey-last" title={`Last updated song: ${c.last_song.title} – ${whenText(c.last_song.at, true)}${c.last_song.by ? ` by ${c.last_song.by}` : ''}`}><Clock size={12} />Last: <b>{c.last_song.title || 'a song'}</b> · {whenText(c.last_song.at)}</span>}</div>
                </div>
              ) },
              { key: 'societies', header: 'Societies', render: (c) => (
                <div className="soc-row">{societyCodes.map((code) => <SocietyCell key={code} code={code} s={c.societies.find((s) => s.code === code)} />)}</div>
              ) },
              { key: 'owner', header: 'Assigned to', sort: (c) => c.assignees?.map((p) => p.name).join(', ') || '~', render: (c) => <AssignedTo people={c.assignees ?? []} before={c.owner} open={() => setAssigning(c)} /> },
              { key: 'due', header: 'Due', sort: (c) => c.due_date ?? '9999', render: (c) => (
                <DuePill value={c.due_date ?? null} done={at(c) >= 3} onSave={(v) => patch(c, { due_date: v })} />
              ) },
              { key: 'report', header: 'Last report', sort: (c) => c.latest_report?.report_date ?? '', render: (c) => (
                <div className="report-cell"><span title={fmtDate(c.latest_report?.report_date)}>{ago(c.latest_report?.report_date)}</span>
                  <span className="muted">{c.report_count} report{c.report_count === 1 ? '' : 's'}</span></div>
              ) },
              { key: 'actions', header: '', render: (c) => (
                <div className="row-actions">
                  <button type="button" className="icon-btn danger" aria-label={`Delete ${c.name}`} title="Delete client"
                    onClick={(e) => { e.stopPropagation(); setAsk(c) }}><Trash2 size={15} /></button>
                  <ChevronRight size={16} className="row-go" aria-hidden />
                </div>
              ) },
            ]} />
        )}
      </section>

      {assigning && <AssignDialog client={assigning} close={() => setAssigning(null)}
        saved={(ps) => setClients((cs) => (cs ?? []).map((x) => x.id === assigning.id ? { ...x, assignees: ps, owner: ps.map((p) => p.name).join(', ') } : x))} />}
      <ConfirmDialog open={!!ask} title={`Delete ${ask?.name}?`} confirmLabel="Delete client" onCancel={() => setAsk(null)}
        onConfirm={async () => {
          await api.deleteClient(ask!.id)
          setClients((cs) => (cs ?? []).filter((x) => x.id !== ask!.id))
          toast(`${ask!.name} deleted`, 'good')
          setAsk(null)
        }}>
        <p>This removes the client, our master, every society's reports and their history. This cannot be undone.</p>
      </ConfirmDialog>
    </AppShell>
  )
}
