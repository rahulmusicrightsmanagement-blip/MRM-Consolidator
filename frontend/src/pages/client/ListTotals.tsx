import { n } from './Block'

/** v3.12.0 – the numbers of a client's songs, the same song wise and album wise. */
export type Totals = { checked: number; songs: number; done: number; total: number; added: number; notOurs: number }

export function ListTotals({ t, what }: { t: Totals; what: string }) {
  return (
    <p className="li-tot" role="group" aria-label="Counts of the songs">
      <span title="Songs with everything checked – All checked or Completed">Songs checked <b>{n(t.checked)}</b> of {n(t.songs)}</span>
      <span title={`${what} answered, in all songs`}>{what} checked <b>{n(t.done)}</b> of {n(t.total)}</span>
      <span title="Songs added with Add a song or Create new metadata">Added songs <b>{n(t.added)}</b></span>
      <span title="Marked Not our client – the list is under “Not our client” on top">Not our client <b>{n(t.notOurs)}</b></span>
    </p>
  )
}
