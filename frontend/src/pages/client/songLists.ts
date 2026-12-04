import { useEffect, useReducer } from 'react'
import { api } from '../../lib/api'
import { SONG_TAGS, tagName, tagValues } from '../../lib/songTags'
import type { SongTag, TagValue } from '../../lib/songTags'

/** v2.5.6: the lists step 2's song details are picked from – Language, Type of Work, Work type: the app's own and the
 *  values reviewers added, one list each for every user. The step brings the added ones; one added here shows at once,
 *  on every song. */
let added: Partial<Record<SongTag, string[]>> = {}
const subs = new Set<() => void>()

export type SongLists = Record<SongTag, TagValue[]>
export function useSongLists(fromStep?: Partial<Record<string, string[]>>): SongLists {
  const [, redraw] = useReducer((x: number) => x + 1, 0)
  useEffect(() => { subs.add(redraw); return () => { subs.delete(redraw) } }, [])
  return Object.fromEntries(SONG_TAGS.map((f) => [f, tagValues(f, [...(fromStep?.[f] ?? []), ...(added[f] ?? [])])])) as SongLists
}

/** Add a value to a list for everyone – one the list has (any spelling) is used as it is. Returns it as the list has it. */
export async function addSongValue(field: SongTag, name: string, now: TagValue[]): Promise<string> {
  const clean = name.split(/\s+/).filter(Boolean).join(' ')
  const have = tagName(now, clean)
  if (have) return have
  const lists = await api.addSongValue(field, clean)
  added = Object.fromEntries(SONG_TAGS.map((f) => [f, (lists[f] ?? []).filter((v) => !v.own).map((v) => v.name)]))
  subs.forEach((f) => f())
  return (lists[field] ?? []).map((v) => v.name).find((x) => x.toLowerCase() === clean.toLowerCase()) ?? clean
}
