import { useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Check, ChevronRight, ListChecks, Library, Lock, Trash2, Wrench } from 'lucide-react'
import type { CSSProperties } from 'react'
import { AppShell } from '../../components/AppShell'
import { Button, ConfirmDialog, Empty, Mono } from '../../components/ui'
import { api } from '../../lib/api'
import { ClientProvider, fmtDate, today, useClient } from '../../lib/client'
import { useToast } from '../../lib/toast'
import { useFlag } from '../../lib/peek'
import { useStage2, useStage2AdminsOnly } from '../../lib/auth'
import { AssignDialog, AssignedTo } from '../../components/Assign'
import { hue, initials } from '../../lib/people'
import { WorkingProvider } from '../../lib/working'
import { STAGES, journeyNote } from '../Tracker'
import type { ClientMetrics } from '../../types'

export default function ClientLayout() {
  const { clientId } = useParams()
  return (
    <ClientProvider clientId={Number(clientId)}>
      <WorkingProvider key={clientId} clientId={Number(clientId)}>
        <ClientFrame />
      </WorkingProvider>
    </ClientProvider>
  )
}

function ClientFrame() {
  const { detail, error, refresh, saveClient, setAssignees, clientId } = useClient()
  const navigate = useNavigate()
  const toast = useToast()
  const [confirm, setConfirm] = useState(false)
  const [assigning, setAssigning] = useState(false)   // v2.6.0: the list of users is open
  if (error?.gone) return <AppShell><Empty title="Client not found">{error.text}</Empty></AppShell>
  if (error && !detail) return <AppShell><Empty title="The client could not be loaded" action={<Button onClick={() => void refresh()}>Try again</Button>}>{error.text}</Empty></AppShell>
  if (!detail) return <AppShell><div className="loading"><span className="spinner" />Loading…</div></AppShell>
  const c = detail.client
  const overdue = !!c.due_date && c.due_date < today() && detail.journey.step < 4
  const base = `/clients/${clientId}`
  return (
    <AppShell trail={<span className="trail-name">{c.name}</span>} side={<ClientNav base={base} name={c.name} journey={detail.journey} />}>
      <header className="client-top">
        <span className="client-avatar xl" style={{ '--h': hue(c.name) } as CSSProperties}>{initials(c.name)}</span>
        <div className="grow">
          <h1>{c.name}</h1>
          <dl className="client-props">
            <div><dt>IPI</dt><dd><Mono>{c.ipi || '—'}</Mono></dd></div>
            <div><dt>Catalogue</dt><dd>{detail.works.toLocaleString('en-IN')} works</dd></div>
            <div><dt>Assigned to</dt><dd><AssignedTo people={c.assignees ?? []} before={c.owner} open={() => setAssigning(true)} /></dd></div>
            <div><dt>Due</dt><dd><input type="date" className={`inline-input date ${overdue ? 'overdue' : ''}`} value={c.due_date ?? ''}
              onChange={(e) => saveClient({ due_date: e.target.value || null })} /></dd></div>
            <div><dt>Status</dt><dd><span className={`status-pill p${detail.journey.step - 1}`}>Step {detail.journey.step} · {STAGES[detail.journey.step - 1]}</span>
              <span className="muted">{journeyNote(detail.journey)}</span></dd></div>
          </dl>
        </div>
        <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => setConfirm(true)} aria-label="Delete client" title="Delete client" />
      </header>

      <Outlet />

      {assigning && <AssignDialog client={c} close={() => setAssigning(false)} saved={setAssignees} />}
      <ConfirmDialog open={confirm} title={`Delete ${c.name}?`} confirmLabel="Delete client" onCancel={() => setConfirm(false)}
        onConfirm={async () => { await api.deleteClient(c.id); toast(`${c.name} deleted`, 'good'); navigate('/') }}>
        <p>This removes the client, our master, every society's reports and their history. This cannot be undone.</p>
      </ConfirmDialog>
    </AppShell>
  )
}

/** The open client in the sidebar: its two stages, each with its own steps (done, current, to come), and its other
 *  pages. v2.5.11: each stage folds open and shut with its name (shut at first, remembered in this browser) – shut, it
 *  still shows how many need you, or a tick once all its steps are done. Stage 1, Muso vs LNV: the files, then the check – marked completed. Stage 2, LNV vs IPRS: the stage 2 LNV
 *  (extracted from stage 1, or uploaded), the check against the IPRS report, the final LNV. */
function ClientNav({ base, name, journey }: { base: string; name: string; journey: ClientMetrics['journey'] }) {
  const { pathname } = useLocation()
  const [params] = useSearchParams()
  const onFlow = pathname === base || pathname === `${base}/consolidate`
  const shown = Number(params.get('step')) || journey.step
  const filesShown = params.get('files') === '1'
  const f = journey.files, st1 = journey.stage1, l2 = journey.lnv2
  const n2 = journey.needs['2'], n3 = journey.needs['3']
  const lnv3 = !!(l2 || st1)   // the LNV stage 2 checks: extracted, uploaded – or, from before stages, the one uploaded
  const fmt = (x: number) => x.toLocaleString('en-IN')
  type Item = { key: string; n: number; title: string; note: string; to: string; on: boolean; done: boolean; now: boolean; count?: number | null }
  const [open1, setOpen1] = useFlag('mrm-stage-1-open', false)
  const [open2, setOpen2] = useFlag('mrm-stage-2-open', false)
  // v3.1.3: Stage 2 – the admins only while it is being built: shut and locked for the members, marked for the admins
  const stage2 = useStage2(), admins2 = useStage2AdminsOnly()
  const stages: { label: string; open: boolean; toggle: () => void; items: Item[]; locked?: boolean; admins?: boolean }[] = [
    { label: 'Stage 1 · Muso vs LNV', open: open1, toggle: () => setOpen1(!open1), items: [
      { key: 'files', n: 1, title: 'Files', note: f.lnv && f.dsp ? 'LNV and Muso export in' : 'Add the LNV and the Muso export',
        to: `${base}?step=1`, on: shown === 1, done: f.lnv && f.dsp, now: journey.step === 1 },
      { key: 'muso', n: 2, title: 'Muso vs LNV', note: st1 ? `Completed ${fmtDate(st1.done_at)}` : n2 == null ? 'Not opened yet' : n2 ? `${fmt(n2)} need you` : 'Ready to mark completed',
        to: `${base}?step=2`, on: shown === 2, done: !!st1, now: journey.step === 2, count: !st1 && n2 ? n2 : null },
    ] },
    { label: 'Stage 2 · LNV vs IPRS', open: open2 && stage2, toggle: () => { if (stage2) setOpen2(!open2) }, locked: !stage2, admins: admins2, items: [
      { key: 'lnv2', n: 1, title: 'Stage 2 LNV', note: l2 ? (l2.origin === 'stage1' ? 'Extracted from stage 1' : `Uploaded ${fmtDate(l2.uploaded_at)}`)
        : st1 ? 'The LNV as uploaded' : 'After stage 1 – or upload one',
        to: `${base}?step=3&files=1`, on: shown === 3 && (filesShown || !f.iprs), done: lnv3, now: journey.step === 3 && !lnv3 },
      { key: 'iprs', n: 2, title: 'LNV vs IPRS', note: !f.iprs ? 'Needs the IPRS report' : n3 == null ? 'Not opened yet' : n3 ? `${fmt(n3)} need you` : 'Every song checked',
        to: `${base}?step=3`, on: shown === 3 && !filesShown && !!f.iprs, done: journey.step >= 4, now: journey.step === 3 && lnv3, count: f.iprs && n3 ? n3 : null },
      { key: 'final', n: 3, title: 'Final LNV', note: journey.step >= 4 ? 'Ready to download' : 'With the IPRS answers',
        to: `${base}?step=4`, on: shown === 4, done: false, now: journey.step === 4 },
    ] },
  ]
  return (
    <div className="side-client">
      <div className="side-label">Client</div>
      <Link to={base} className="side-client-name" title={name}><span className="client-avatar" style={{ '--h': hue(name) } as CSSProperties}>{initials(name)}</span><b>{name}</b></Link>
      {stages.map((st) => {
        const count = st.items.reduce((t, x) => t + (x.count ?? 0), 0)
        const allDone = st.items.every((x) => x.done)
        return (
        <div key={st.label} className={`side-stage ${st.open ? 'open' : 'shut'} ${st.locked ? 'locked' : ''}`}>
          {st.locked ? (
            <div className="side-stage-label side-stage-toggle lbl side-stage-locked" aria-disabled="true" title={`${st.label} is being worked on – open to the admins only for now`}>
              <Lock size={13} className="side-stage-chev" aria-hidden /><span className="grow">{st.label}</span><span className="side-admin">Soon</span>
            </div>
          ) : <button type="button" className="side-stage-label side-stage-toggle lbl" onClick={st.toggle} aria-expanded={st.open}
            title={`${st.open ? 'Hide' : 'Show'} the steps of ${st.label}${st.admins ? ' – open to the admins only while it is being built: the members do not see it' : ''}`}>
            <ChevronRight size={13} className="side-stage-chev" aria-hidden /><span className="grow">{st.label}</span>
            {st.admins && <span className="side-admin">Admins</span>}
            {!st.open && (count ? <span className="side-count">{fmt(count)}</span> : allDone ? <Check size={13} strokeWidth={3} className="side-stage-done" aria-label="Done" /> : null)}
          </button>}
          {st.open && <ol className="side-steps">
            {st.items.map((x) => (
              <li key={x.key}>
                <Link to={x.to} title={`${st.label} – ${x.title}: ${x.note}`} className={`${onFlow && x.on ? 'active' : ''} ${x.done ? 'done' : ''} ${x.now ? 'now' : ''}`}>
                  <span className="side-step-n">{x.done ? <Check size={11} strokeWidth={3} /> : x.n}</span>
                  <span className="grow lbl side-step-text"><span>{x.title}</span><small>{x.note}</small></span>
                  {x.count ? <span className="side-count">{fmt(x.count)}</span> : null}
                </Link>
              </li>
            ))}
          </ol>}
        </div>
        )
      })}
      <nav className="side-nav">
        <NavLink to={`${base}/tasks`} title="Follow-up tasks"><ListChecks size={16} /><span className="lbl">Follow-up tasks</span></NavLink>
        <NavLink to={`${base}/catalogue`} title="Catalogue"><Library size={16} /><span className="lbl">Catalogue</span></NavLink>
        <NavLink to={`${base}/tools`} title="The society workspaces and other tools." className={({ isActive }) => isActive || pathname.includes('/societies/') ? 'active' : ''}><Wrench size={16} /><span className="lbl">More tools</span></NavLink>
      </nav>
    </div>
  )
}
