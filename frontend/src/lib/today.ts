/** v2.5.4 – done today: a time (ISO) on this computer's date, whenever in the day (local time, not UTC). */
export function isToday(iso: string | null | undefined, now: Date = new Date()): boolean {
  if (!iso) return false
  const t = new Date(iso)
  return !Number.isNaN(t.getTime()) && t.getFullYear() === now.getFullYear() && t.getMonth() === now.getMonth() && t.getDate() === now.getDate()
}

/** The keys done today: {key: when (ISO)} -> the ones on today's date. */
export const doneToday = (at: Record<string, string> | undefined, now: Date = new Date()) =>
  new Set(Object.entries(at ?? {}).filter(([, when]) => isToday(when, now)).map(([k]) => k))

/** v3.1.0 – this computer's date as YYYY-MM-DD (local time, not UTC). */
export const localDay = (now: Date = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

/** v3.1.0 – one day's work as the client list shows it: "Today: 3 songs · 9 versions completed · 2 songs added". */
export function dayText(x: { songs: number; versions: number; added: number }, versions = 'version'): string {
  const n = (k: number) => k.toLocaleString('en-IN')
  const parts = [`${n(x.songs)} song${x.songs === 1 ? '' : 's'} · ${n(x.versions)} ${versions}${x.versions === 1 ? '' : 's'} completed`]
  parts.push(`${n(x.added)} song${x.added === 1 ? '' : 's'} added`)
  return parts.join(' · ')
}
