/** v2.5.4 – done today: a time (ISO) on this computer's date, whenever in the day (local time, not UTC). */
export function isToday(iso: string | null | undefined, now: Date = new Date()): boolean {
  if (!iso) return false
  const t = new Date(iso)
  return !Number.isNaN(t.getTime()) && t.getFullYear() === now.getFullYear() && t.getMonth() === now.getMonth() && t.getDate() === now.getDate()
}

/** The keys done today: {key: when (ISO)} -> the ones on today's date. */
export const doneToday = (at: Record<string, string> | undefined, now: Date = new Date()) =>
  new Set(Object.entries(at ?? {}).filter(([, when]) => isToday(when, now)).map(([k]) => k))
