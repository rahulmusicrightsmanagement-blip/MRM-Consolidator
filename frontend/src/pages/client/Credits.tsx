import { useEffect, useRef, useState } from 'react'
import { Plus, RotateCcw, Trash2 } from 'lucide-react'
import { Dropdown } from '../../components/ui'
import { api } from '../../lib/api'
import { SONG_TAGS, TAG_WORD } from '../../lib/songTags'
import type { SongTag } from '../../lib/songTags'
import type { IpiHit, LnvPerson } from '../../types'
import { NameHits, useIpiSuggest } from './EditParts'
import { TagPick } from './TagPick'
import { ROLES, ROLE_LABEL, addCredit, changeCredit, hasShare, lnvPersonOf, removeCredit, standardAll, standardOf, totalPerf } from './creditsModel'
import type { Credit, Role } from './creditsModel'
import { addSongValue, useSongLists } from './songLists'

/** v3.1.0 – parts of "Type all details" shared by Muso vs LNV and LNV vs IPRS: the song's Language, Type of Work and
 *  Work type picked from the lists step 2's table uses, and Credits – one list of people, each with a role, the name
 *  suggested from the IPI / CAE list (its CAE / IPI and the LNV's Joshua ID brought along), the shares standard until
 *  typed. */

/** The LNV columns a typed song keeps them in. */
export const TAG_COLUMN: Record<SongTag, string> = { Language: 'LANGUAGE', 'Type of Work': 'TYPEOFWORK', 'Work type': 'WORKTYPE' }

/** The people the client's LNV names (for their Joshua ID): asked once per form. */
export function useLnvPeople(clientId: number, stage: 1 | 2): LnvPerson[] {
  const [people, setPeople] = useState<LnvPerson[]>([])
  useEffect(() => { let live = true; api.lnvPeople(clientId, stage).then((p) => { if (live) setPeople(p) }).catch(() => undefined); return () => { live = false } }, [clientId, stage])
  return people
}

/** Language, Type of Work, Work type – each from its list (a search box on top; one the list lacks is added for every
 *  user). more: the form's other LNV fields, where they are kept. */
export function SongTagFields({ more, put, fromStep, has }: {
  more: Record<string, string>; put: (more: Record<string, string>) => void
  /** the values reviewers added, as the step brought them (else asked here) */
  fromStep?: Partial<Record<string, string[]>>
  /** the LNV has the column (a field it lacks cannot be kept) */
  has: (column: string) => boolean
}) {
  const [asked, setAsked] = useState<Partial<Record<string, string[]>> | undefined>(undefined)
  useEffect(() => {
    if (fromStep) return
    let live = true
    api.songLists().then((l) => { if (live) setAsked(Object.fromEntries(Object.entries(l).map(([k, v]) => [k, v.filter((x) => !x.own).map((x) => x.name)]))) }).catch(() => undefined)
    return () => { live = false }
  }, [fromStep])
  const lists = useSongLists(fromStep ?? asked)
  const shown = SONG_TAGS.filter((fl) => has(TAG_COLUMN[fl]))
  if (!shown.length) return null
  return (
    <div className="as-grid as-tags">
      {shown.map((fl) => {
        const k = TAG_COLUMN[fl], now = more[k] ?? ''
        return (
          <div key={fl} className="as-f"><span>{fl} <i className="as-opt">optional</i></span>
            <TagPick key={`${fl}-${now}`} field={fl} values={lists[fl]} now={now} def="" from="Typed" picked={false} label={fl}
              add={(name) => addSongValue(fl, name, lists[fl])}
              pick={(v) => { const { [k]: _, ...rest } = more; put(v ? { ...rest, [k]: v } : rest) }} />
            <small className="as-tag-note muted">The same list as the {TAG_WORD[fl]} in the table</small>
          </div>)
      })}
    </div>
  )
}

/** Credits: + adds a line; each line a role, a name (the IPI / CAE list suggests – its CAE / IPI and the LNV's Joshua
 *  ID come along), CAE / IPI, Joshua ID, Performance and Mechanical share – every one editable. */
export function Credits({ credits, set, people, error, slots, free }: {
  credits: Credit[]; set: (fn: (c: Credit[]) => Credit[]) => void; people: LnvPerson[]; error?: string
  /** how many of each role the LNV has room for */
  slots: Partial<Record<Role, number>>
  /** v3.11.1: an instrumental – no name is needed */
  free?: boolean
}) {
  const total = totalPerf(credits)
  const withShare = credits.some((c) => hasShare(c.role) && c.name.trim())
  const typed = credits.some((c) => hasShare(c.role) && (!c.auto || !c.mechSame))
  return (
    <fieldset className={`as-set cr ${error ? 'bad' : ''}`}>
      <legend>Credits <i className="as-opt">{free ? 'optional – an instrumental' : 'a composer or author needed'} · CAE / IPI optional</i></legend>
      <div className="cr-table" role="table" aria-label="Credits">
        <div className="cr-row cr-head" role="row">
          <span role="columnheader">Role</span><span role="columnheader">Name</span><span role="columnheader">CAE / IPI</span><span role="columnheader">Joshua ID</span>
          <span role="columnheader" title="Performance share – Composer 25 · Author 25 · Publisher 50, split among the names, until one is typed">Perf. %</span>
          <span role="columnheader" title="Mechanical share – the same as the Performance share until it is typed otherwise">Mech. %</span><span />
        </div>
        {credits.map((c, i) => <CreditLine key={c.id} c={c} n={i + 1} all={credits} set={set} people={people} slots={slots} />)}
      </div>
      {error && <small>{error}</small>}
      <div className="cr-foot">
        <button type="button" className="rv-text-btn" onClick={() => set((xs) => addCredit(xs))}><Plus size={14} />Add a credit</button>
        <span className="grow" />
        {withShare && <span className={`cr-total ${Math.abs(total - 100) < 0.05 ? 'ok' : ''}`} title="The Performance shares of every name together">Performance shares together: <b>{total}%</b></span>}
        {typed && <button type="button" className="rv-text-btn" onClick={() => set(standardAll)} title="Every share back to Composer 25 · Author 25 · Publisher 50, split among the names – and each Mechanical share the same as its Performance share">
          <RotateCcw size={13} />Standard 25 · 25 · 50</button>}
      </div>
    </fieldset>
  )
}

function CreditLine({ c, n, all, set, people, slots }: { c: Credit; n: number; all: Credit[]; set: (fn: (c: Credit[]) => Credit[]) => void; people: LnvPerson[]; slots: Partial<Record<Role, number>> }) {
  const input = useRef<HTMLInputElement>(null)
  const [focus, setFocus] = useState(false)
  const [touched, setTouched] = useState(false)   // the name typed here (not as it came): the list is asked
  const [shut, setShut] = useState<string | null>(null)
  const [at, setAt] = useState(-1)
  const sug = useIpiSuggest(focus && touched ? c.name : '')
  const hits = sug && shut !== c.name ? [...sug.exact, ...sug.similar] : []
  const open = focus && hits.length > 0 && !(sug!.exact.length === 1 && sug!.exact[0].name.toLowerCase() === c.name.trim().toLowerCase())
  const change = (patch: Partial<Credit>) => set((xs) => changeCredit(xs, c.id, patch))
  /** a name the LNV knows brings its CAE / IPI and Joshua ID – a number typed already is kept */
  const fromLnv = (name: string, ipi: string): Partial<Credit> => {
    const p = lnvPersonOf(people, name, ipi)
    return p ? { ...(!ipi && p.ipi ? { ipi: p.ipi } : {}), ...(!c.joshua && p.joshua ? { joshua: p.joshua } : {}) } : {}
  }
  const take = (h: IpiHit) => {
    const ipi = c.ipi.trim() || h.ipi
    change({ name: h.name, ipi, ...fromLnv(h.name, ipi) })
    setShut(h.name)
    setTouched(false)   // (the name picked: nothing more to suggest until it is typed again)
    setAt(-1)
  }
  const leave = async () => {
    setFocus(false)
    const name = c.name.trim()
    if (!name || (c.ipi.trim() && c.joshua.trim())) return
    const own = fromLnv(name, c.ipi.trim())
    if (Object.keys(own).length) return change(own)
    if (c.ipi.trim()) return
    const hit = await api.ipiLookup(name).catch(() => null)
    if (hit?.ipi) set((xs) => xs.map((x) => x.id === c.id && !x.ipi.trim() && x.name.trim() === name ? { ...x, ipi: hit.ipi } : x))
  }
  const room = (r: Role) => slots[r] ?? 99
  const used = (r: Role) => all.filter((x) => x.role === r && x.id !== c.id && (x.name.trim() || x.ipi.trim())).length
  const std = standardOf(all, c)
  return (
    <div className="cr-row" role="row">
      <Dropdown<Role> className="cr-role" label={`Role of credit ${n}`} value={c.role} onChange={(role) => change({ role })} menuWidth={180}
        options={ROLES.map((r) => ({ value: r.id, label: r.label, disabled: used(r.id) >= room(r.id) && r.id !== c.role,
          hint: used(r.id) >= room(r.id) && r.id !== c.role ? `The LNV has room for ${room(r.id)}` : r.id === 'singers' ? 'No share' : `Standard ${r.id === 'publishers' ? 50 : 25}%` }))} />
      <span className="cr-name">
        <input ref={input} value={c.name} placeholder={`${ROLE_LABEL[c.role]} name`} aria-label={`Credit ${n} name`} autoComplete="off"
          aria-autocomplete="list" aria-expanded={open}
          onChange={(e) => { setTouched(true); setAt(-1); change({ name: e.target.value }) }}
          onFocus={() => setFocus(true)} onBlur={() => void leave()}
          onKeyDown={(e) => {
            if (!open) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : hits.length - 1) + 1) % (hits.length + 1) - 1) }
            else if (e.key === 'Enter') { e.preventDefault(); if (at >= 0) take(hits[at]); else setShut(c.name) }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setShut(c.name) }
          }} />
        {open && <NameHits anchor={input} typed={c.name} exact={sug!.exact} similar={sug!.similar} at={at} take={take} />}
      </span>
      <input className="mono" value={c.ipi} placeholder="CAE / IPI" aria-label={`Credit ${n} CAE / IPI`} onChange={(e) => change({ ipi: e.target.value })} inputMode="numeric" />
      <input value={c.joshua} placeholder="Joshua ID" aria-label={`Credit ${n} Joshua ID`} onChange={(e) => change({ joshua: e.target.value })} />
      {hasShare(c.role) ? <>
        <span className="cr-share"><input value={c.perf} placeholder={std || 'Perf.'} aria-label={`Credit ${n} performance share`} inputMode="decimal" onChange={(e) => change({ perf: e.target.value })} />
          {c.auto && c.perf && <small className="cr-auto" title="Standard share – type to change it">std</small>}</span>
        <span className="cr-share"><input value={c.mech} placeholder="Mech." aria-label={`Credit ${n} mechanical share`} inputMode="decimal" onChange={(e) => change({ mech: e.target.value })} />
          {c.mechSame && c.mech && <small className="cr-auto" title="The same as the Performance share – type to change it">= perf</small>}</span>
      </> : <><span className="cr-none muted">—</span><span className="cr-none muted">—</span></>}
      <button type="button" className="icon-btn" onClick={() => set((xs) => removeCredit(xs, c.id))} aria-label={`Remove credit ${n}`} title="Remove this credit"><Trash2 size={15} /></button>
    </div>
  )
}
