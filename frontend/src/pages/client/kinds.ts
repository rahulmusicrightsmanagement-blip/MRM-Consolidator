import { useEffect, useReducer } from 'react'
import { api } from '../../lib/api'
import { VERSION_KINDS } from './matchModel'

/** v2.2.1: the kinds of version Other version offers – the app's own (Lofi, Remix …) and the ones reviewers added, one
 *  list for every user. The step brings the added ones; one added here shows at once, on every song. */
let added: string[] | null = null
const subs = new Set<() => void>()
const key = (k: string) => k.split(/\s+/).filter(Boolean).join(' ').toLowerCase()

/** Every kind, each once (case and spaces aside): the app's first, then the added ones in their order. */
export function kindsOf(fromStep: string[] = [], more: string[] = []): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const k of [...VERSION_KINDS, ...fromStep, ...more]) if (k && !seen.has(key(k))) { seen.add(key(k)); out.push(k) }
  return out
}
/** The kind already in the list under another spelling ("lofi" → "Lofi"), else null. */
export const sameKind = (name: string, list: string[]) => list.find((k) => key(k) === key(name)) ?? null

export function useKinds(fromStep?: string[]): string[] {
  const [, redraw] = useReducer((x: number) => x + 1, 0)
  useEffect(() => { subs.add(redraw); return () => { subs.delete(redraw) } }, [])
  return kindsOf(fromStep, added ?? [])
}

/** Add a kind for everyone: refused when the list has it (any spelling). Returns the kind as it is in the list. */
export async function addKind(name: string, now: string[]): Promise<string> {
  const clean = name.split(/\s+/).filter(Boolean).join(' ')
  const have = sameKind(clean, now)
  if (have) return have
  const list = await api.addVersionKind(clean)
  added = list.filter((k) => !k.own).map((k) => k.name)
  subs.forEach((f) => f())
  return sameKind(clean, list.map((k) => k.name)) ?? clean
}
