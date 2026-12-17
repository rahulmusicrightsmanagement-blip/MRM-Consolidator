import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Search, UserPlus } from 'lucide-react'
import { Button, onBackdrop, usePopup } from './ui'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useToast } from '../lib/toast'
import { Face } from '../lib/working'
import { MAX_ASSIGNEES, peopleToAssign, shortNames } from '../lib/assignModel'
import type { PersonT } from '../types'

/** v2.6.0: who a client is assigned to. An admin picks from the list of users (three at most); only they and the admins
 *  see the client. */

/** The users an admin can pick from, with those assigned now (one disabled since stays until taken off). */
export function usePeople(on: boolean, now: PersonT[] = []) {
  const [users, setUsers] = useState<PersonT[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!on) return
    let live = true
    api.users().then((us) => { if (live) setUsers(us.map((u) => ({ id: u.id, name: u.name || u.email, email: u.email, role: u.role, is_active: u.is_active }))) })
      .catch((e) => { if (live) setError((e as Error).message) })
    return () => { live = false }
  }, [on])
  const people = useMemo(() => users && peopleToAssign(users, now), [users, now])
  return { people, error }
}

/** The list of users to tick, three at most. */
export function PeoplePicker({ people, value, set, autoFocus }: { people: PersonT[]; value: number[]; set: (ids: number[]) => void; autoFocus?: boolean }) {
  const [q, setQ] = useState('')
  const s = q.trim().toLowerCase()
  const shown = people.filter((p) => !s || `${p.name} ${p.email}`.toLowerCase().includes(s))
  const full = value.length >= MAX_ASSIGNEES
  return (
    <div className="asg">
      <div className="asg-top">
        <label className="cs-search"><Search size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a name or email…" aria-label="Search the users" autoFocus={autoFocus}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} /></label>
        <span className={`asg-n ${full ? 'full' : ''}`} role="status">{value.length} of {MAX_ASSIGNEES}</span>
      </div>
      <ul className="asg-list" aria-label="Users">
        {shown.map((p) => {
          const on = value.includes(p.id), off = !on && full
          return (
            <li key={p.id}>
              <label className={`asg-user ${on ? 'on' : ''} ${off ? 'off' : ''}`} title={off ? `A client can be assigned to ${MAX_ASSIGNEES} people at most – untick one first` : undefined}>
                <input type="checkbox" checked={on} disabled={off} onChange={() => set(on ? value.filter((x) => x !== p.id) : [...value, p.id])} />
                <Face name={p.name} />
                <span className="grow"><b>{p.name}</b>{p.email !== p.name && <small>{p.email}</small>}</span>
                <small className="asg-role">{!p.is_active ? 'Disabled' : p.role === 'member' ? 'Member' : 'Admin – sees every client'}</small>
              </label>
            </li>
          )
        })}
        {!shown.length && <li className="muted asg-none">{people.length ? 'No user matches.' : 'No user yet – add them on the Users page.'}</li>}
      </ul>
    </div>
  )
}

/** Assign a client: the users to tick, then Save. */
export function AssignDialog({ client, close, saved }: {
  client: { id: number; name: string }; close: () => void; saved: (people: PersonT[]) => void
}) {
  const toast = useToast()
  // asked again when it opens: another admin may have changed it since the page was loaded
  const [now, setNow] = useState<PersonT[] | null>(null)
  const [failed, setFailed] = useState('')
  const [value, setValue] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    api.assignees(client.id).then((ps) => { if (live) { setNow(ps); setValue(ps.map((p) => p.id)) } }).catch((e) => { if (live) setFailed((e as Error).message) })
    return () => { live = false }
  }, [client.id])
  const { people, error } = usePeople(true, now ?? undefined)
  usePopup(true, () => { if (!busy) close() })
  const changed = !!now && (now.length !== value.length || now.some((p) => !value.includes(p.id)))
  const save = async () => {
    setBusy(true); setFailed('')
    try {
      const ps = await api.assign(client.id, value)
      saved(ps)
      toast(ps.length ? `${client.name} is assigned to ${ps.map((p) => p.name).join(', ')}` : `${client.name} is assigned to nobody – only admins see it`, 'good')
      close()
    } catch (e) { setFailed((e as Error).message); setBusy(false) }
  }
  return createPortal(
    <div className="modal-backdrop" onClick={onBackdrop(() => { if (!busy) close() })}>
      <div className="modal asg-dlg" role="dialog" aria-modal="true" aria-label={`Assign ${client.name}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-icon primary"><UserPlus size={20} /></div>
        <h2>Assign {client.name}</h2>
        <p className="muted asg-say">Tick up to {MAX_ASSIGNEES} people. Only they and the admins see this client.</p>
        {failed || error ? <div className="alert bad small">{failed || error}</div> : null}
        {now && people ? <PeoplePicker people={people} value={value} set={setValue} autoFocus />
          : !(failed || error) && <div className="loading"><span className="spinner" />Loading the users…</div>}
        <div className="modal-actions">
          <Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={!changed || busy} icon={busy ? <span className="spinner small" /> : <Check size={15} />} onClick={() => void save()}>Save</Button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** The people a client is assigned to. For an admin a button that opens the list of users (open); for a member the
 *  names. before: the owner typed in before v2.6.0, when that is no user's name. */
export function AssignedTo({ people, before, open }: { people: PersonT[]; before?: string; open: () => void }) {
  const { user } = useAuth()
  const names = people.map((p) => p.name)
  const faces = people.length ? <><span className="asg-faces">{people.map((p) => <Face key={p.id} name={p.name} title={p.is_active ? p.email : `${p.email} – disabled`} />)}</span>
    <span className="asg-names">{shortNames(names)}</span></> : null
  if (!user?.is_admin) return <span className="asg-chip read" title={names.join(', ')}>{faces ?? <span className="muted">Nobody</span>}</span>
  return (
    <button type="button" className={`asg-chip ${people.length ? '' : 'unset'}`} onClick={(e) => { e.stopPropagation(); open() }}
      title={people.length ? `Assigned to ${names.join(', ')} – click to change` : `Assign it to up to ${MAX_ASSIGNEES} people${before ? ` (owner before: ${before})` : ''}`}>
      {faces ?? <><span className="asg-plus"><UserPlus size={13} /></span><span>Assign{before && <small>was: {before}</small>}</span></>}
    </button>
  )
}
