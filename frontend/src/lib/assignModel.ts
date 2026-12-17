import type { PersonT } from '../types'

/** v2.6.0: who a client can be assigned to – the rules, without React (unit-tested in Node). The server checks them too. */

/** People on one client at most (the server's team.MAX_ASSIGNEES). */
export const MAX_ASSIGNEES = 3

/** The users to pick from: those assigned now first, then members, then admins (they see every client anyway), each by
 *  name. A disabled one is listed only while assigned – to be taken off. */
export function peopleToAssign(users: PersonT[], now: PersonT[]): PersonT[] {
  const has = new Set(now.map((p) => p.id))
  const rank = (p: PersonT) => has.has(p.id) ? 0 : p.role === 'member' ? 1 : 2
  return [...users, ...now.filter((p) => !users.some((u) => u.id === p.id))].filter((p) => p.is_active || has.has(p.id))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}

/** The names in one line: one in full, several by their first names ("Asha, Bela, Chirag") – an email by what is before
 *  its @. Two with the same first name stay in full. */
export function shortNames(names: string[]): string {
  if (names.length < 2) return names.join('')
  const first = names.map((x) => x.split('@')[0].split(/\s+/)[0])
  return (new Set(first).size === first.length ? first : names).join(', ')
}
