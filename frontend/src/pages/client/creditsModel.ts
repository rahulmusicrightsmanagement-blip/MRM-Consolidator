import type { LnvPerson, TypedData, TypedPerson } from '../../types'

/** v3.1.0 – a typed song's Credits: one list of people, each with a role (Singer, Author, Composer, Publisher), instead
 *  of a box per group. Saved as the groups the server and the LNV know (people.composers …). The shares follow the
 *  standard – Composer 25 · Author 25 · Publisher 50, split among the names of each role – until one is typed; the
 *  Mechanical share follows the Performance share until it is typed otherwise. No React here: unit-tested in Node. */

export type Role = keyof TypedData['people']
export const ROLES: { id: Role; label: string }[] = [
  { id: 'singers', label: 'Singer' }, { id: 'authors', label: 'Author' }, { id: 'composers', label: 'Composer' }, { id: 'publishers', label: 'Publisher' }]
export const ROLE_LABEL: Record<Role, string> = { singers: 'Singer', authors: 'Author', composers: 'Composer', publishers: 'Publisher' }
/** The standard Performance share of each role, split among its names (a singer has none). */
export const STANDARD: Record<Role, number> = { composers: 25, authors: 25, publishers: 50, singers: 0 }
/** The order the groups are saved in (and shown in when a song is opened again). */
const ORDER: Role[] = ['composers', 'authors', 'publishers', 'singers']

/** One line of Credits. auto: its Performance share is the standard one (follows the names); mechSame: its Mechanical
 *  share follows the Performance share. */
export type Credit = { id: number; role: Role; name: string; ipi: string; joshua: string; perf: string; mech: string; auto: boolean; mechSame: boolean }

let seq = 0
const nextId = () => { seq += 1; return seq }
const txt = (x: unknown) => (x == null ? '' : String(x)).trim()
/** 12.5 → "12.5", 33.333… → "33.33". */
export const shareText = (x: number) => String(Math.round(x * 100) / 100)
const num = (s: string) => { const v = Number(s.replace(',', '.')); return s.trim() && Number.isFinite(v) ? v : null }

export const blankCredit = (role: Role = 'composers'): Credit => ({ id: nextId(), role, name: '', ipi: '', joshua: '', perf: '', mech: '', auto: true, mechSame: true })
export const hasShare = (r: Role) => r !== 'singers'

/** The standard Performance share of a role's names: 25 · 25 · 50 split among the names of each (null: a singer, or no name). */
export function standardOf(credits: Credit[], c: Credit): string {
  if (!hasShare(c.role) || !c.name.trim()) return ''
  const many = credits.filter((x) => x.role === c.role && x.name.trim()).length
  return many ? shareText(STANDARD[c.role] / many) : ''
}

/** The shares worked out again: each one still standard follows the names, each Mechanical share still the same follows
 *  its Performance share. A singer has none. */
export function withShares(credits: Credit[]): Credit[] {
  return credits.map((c) => {
    if (!hasShare(c.role)) return { ...c, perf: '', mech: '', auto: true, mechSame: true }
    const perf = c.auto ? standardOf(credits, c) : c.perf
    return { ...c, perf, mech: c.mechSame ? perf : c.mech }
  })
}

/** A line changed – what follows from it: a name, role or person changed keeps the shares standard where they were;
 *  a Performance share typed stops following the standard (and brings the Mechanical one along while that is the
 *  same); a Mechanical share typed stops following the Performance share – the same value again follows it again. */
export function changeCredit(credits: Credit[], id: number, patch: Partial<Credit>): Credit[] {
  const next = credits.map((c) => {
    if (c.id !== id) return c
    const x = { ...c, ...patch }
    if ('perf' in patch) { x.auto = false; if (c.mechSame) x.mech = x.perf }
    if ('mech' in patch) x.mechSame = x.mech.trim() === '' ? true : x.mech.trim() === x.perf.trim()
    return x
  })
  return withShares(next)
}
export const addCredit = (credits: Credit[], role?: Role) => withShares([...credits, blankCredit(role ?? credits[credits.length - 1]?.role ?? 'composers')])
export const removeCredit = (credits: Credit[], id: number) => { const left = credits.filter((c) => c.id !== id); return withShares(left.length ? left : [blankCredit()]) }
/** Every share back to the standard (and every Mechanical share to its Performance share). */
export const standardAll = (credits: Credit[]) => withShares(credits.map((c) => ({ ...c, auto: true, mechSame: true })))

/** The lines of a typed song as saved: a share that is the standard one follows the names again; the Mechanical share
 *  the same as the Performance share follows it. One blank Composer line when there is none. */
export function creditsOf(people: Partial<TypedData['people']> | undefined): Credit[] {
  const raw: Credit[] = ORDER.flatMap((role) => (people?.[role] ?? []).filter((p) => txt(p.name) || txt(p.ipi)).map((p) => ({
    id: nextId(), role, name: txt(p.name), ipi: txt(p.ipi), joshua: txt(p.joshua), perf: txt(p.perf), mech: txt(p.mech), auto: false, mechSame: false })))
  if (!raw.length) return [blankCredit()]
  return withShares(raw.map((c) => {
    const std = standardOf(raw, c)
    const auto = !c.perf || num(c.perf) === num(std)
    return { ...c, auto, mechSame: !c.mech || c.mech === (auto ? std : c.perf) || num(c.mech) === num(c.perf) }
  }))
}

/** The Credits as the server saves them: the people of each role, in the order they are listed. */
export function peopleOf(credits: Credit[]): TypedData['people'] {
  const out = { composers: [], authors: [], singers: [], publishers: [] } as Record<Role, TypedPerson[]>
  credits.forEach((c) => {
    if (!c.name.trim() && !c.ipi.trim()) return
    out[c.role].push({ name: c.name.trim(), ipi: c.ipi.trim(), joshua: c.joshua.trim(), perf: hasShare(c.role) ? c.perf.trim() : '', mech: hasShare(c.role) ? c.mech.trim() : '' })
  })
  return out
}

/** What is wrong with the Credits ('' – nothing): a role with more people than the LNV has room for, the shares of a
 *  role not adding up to 0–100, a share that is no number. */
export function creditsProblem(credits: Credit[], slots: Partial<Record<Role, number>>): string {
  for (const r of ROLES) {
    const many = credits.filter((c) => c.role === r.id && (c.name.trim() || c.ipi.trim())).length
    const room = slots[r.id]
    if (room != null && many > room) return `The LNV has room for ${room} ${r.label.toLowerCase()}${room === 1 ? '' : 's'} – ${many} are listed`
  }
  const bad = credits.find((c) => hasShare(c.role) && [c.perf, c.mech].some((s) => s.trim() && (num(s) == null || num(s)! < 0 || num(s)! > 100)))
  if (bad) return `${ROLE_LABEL[bad.role]} ${bad.name || ''}: a share must be a number from 0 to 100`.replace('  ', ' ')
  return ''
}

/** The total Performance share of the names (shown under the list). */
export const totalPerf = (credits: Credit[]) => Math.round(credits.reduce((t, c) => t + (hasShare(c.role) && c.name.trim() ? num(c.perf) ?? 0 : 0), 0) * 100) / 100

/** A name the LNV knows: its CAE / IPI and Joshua ID (by name, any case and spacing – or by its IPI). */
export function lnvPersonOf(people: LnvPerson[], name: string, ipi = ''): LnvPerson | null {
  const k = name.toLowerCase().split(/\s+/).filter(Boolean).join(' ')
  const digits = ipi.replace(/\D/g, '').replace(/^0+/, '')
  return people.find((p) => k && p.name.toLowerCase().split(/\s+/).filter(Boolean).join(' ') === k)
    ?? (digits ? people.find((p) => p.ipi.replace(/^0+/, '') === digits) ?? null : null)
}
