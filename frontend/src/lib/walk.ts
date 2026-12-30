import { useEffect, useRef } from 'react'

/** v3.12.0 – completed songs stand at the end of the list. */

/** The same items, the done ones after the others – each part in its own order. */
export const doneLast = <T>(items: T[], done: (x: T) => boolean): T[] => [...items.filter((x) => !done(x)), ...items.filter(done)]

/** What ↑ ↓ walk through. The song on screen moves to the end once it is completed: the next one is still the one that
 *  stood after it, until another song is opened. list: what the list shows now (section, filter, order, search).
 *  moved: the song on screen just went to the end – the list does not scroll after it. */
export function useWalk<T extends { id: string }>(shown: T[], id: string | undefined, done: boolean, list: string): { walk: T[]; moved: boolean } {
  const before = useRef<string[]>([])
  const now = useRef<{ id: string | undefined; list: string; done: boolean; old: string[] | null }>({ id, list, done, old: null })
  const x = now.current
  if (x.id !== id || x.list !== list || (x.done && !done)) now.current = { id, list, done, old: null }
  else if (done && !x.done) now.current = { id, list, done, old: before.current }
  useEffect(() => { before.current = shown.map((y) => y.id) }, [shown])
  return { walk: walkOf(shown, now.current.old), moved: !!now.current.old }
}
/** The list in the order it had (old) – what left it since is not in it. */
export function walkOf<T extends { id: string }>(shown: T[], old: string[] | null): T[] {
  if (!old) return shown
  const by = new Map(shown.map((x) => [x.id, x]))
  return old.flatMap((id) => by.get(id) ?? [])
}
