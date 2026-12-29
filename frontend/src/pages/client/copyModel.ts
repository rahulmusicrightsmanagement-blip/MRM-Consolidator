/** v3.1.0 – "Copy details" within one song: the fields picked are copied from one of its rows (the Original or any
 *  version) onto the versions picked. No React here: unit-tested in Node. */

/** A row of the song as Copy details shows it: its values field by field, and whether a field can be pasted into it. */
export type CopyCol = {
  key: string; label: string; note?: string; tone: 'keep' | 'version' | 'new' | 'typed' | 'check'
  values: Record<string, string[]>
  /** the fields it takes a value in (absent: none – it can only be copied from) */
  can?: (field: string) => boolean
  /** v3.9.0 (across an album): what it is – Original, Remix … – and whether it stands for its song's Original */
  kind?: string; orig?: boolean
}
/** skip (v3.1.2): the cell unticked – this version keeps its own value in this field */
export type CopyChange = { field: string; before: string[]; after: string[]; same: boolean; can: boolean; skip: boolean }
export type CopyPlanRow = { col: CopyCol; changes: CopyChange[] }

const squash = (v: string[]) => v.map((x) => x.trim().toLowerCase()).filter(Boolean).join('|')
export const sameValues = (a: string[], b: string[]) => squash(a) === squash(b)
/** v3.1.2: one cell of the table – a version's field – unticked so that nothing is pasted there. */
import { NEVER_BLANK } from './editModel'
export const cellKey = (col: string, field: string) => `${col}\u0000${field}`

/** What each version picked gets: field by field, its value now and the copied one – the same already, or a field it
 *  cannot take. */
export function copyPlan(from: CopyCol, to: CopyCol[], fields: string[], skipped: ReadonlySet<string> = new Set()): CopyPlanRow[] {
  return to.filter((c) => c.key !== from.key).map((col) => ({
    col,
    changes: fields.map((field) => {
      const before = col.values[field] ?? [], after = from.values[field] ?? []
      return { field, before, after, same: sameValues(before, after), can: !!col.can?.(field) && (after.length > 0 || !NEVER_BLANK.has(field)), skip: skipped.has(cellKey(col.key, field)) }
    }),
  }))
}

/** The changes that will really be made (a value the version has already, a field it cannot take, or a cell unticked
 *  is left). */
export const realChanges = (plan: CopyPlanRow[]) => plan.flatMap((r) => r.changes.filter((c) => c.can && !c.same && !c.skip).map((c) => ({ col: r.col, ...c })))
/** v3.1.2: the version's fields to paste – what the plan really changes on it. */
export const fieldsFor = (plan: CopyPlanRow[], col: string) => plan.find((r) => r.col.key === col)?.changes.filter((c) => c.can && !c.same && !c.skip).map((c) => c.field) ?? []

/** Why Copy details cannot go on yet ('' – it can): a row to copy from, at least one field, at least one version. */
export function copyBlocker(from: CopyCol | null, fields: string[], to: CopyCol[]): string {
  if (!from) return 'Pick the row to copy from'
  if (!fields.length) return 'Tick at least one field to copy'
  if (!to.filter((c) => c.key !== from.key).length) return 'Tick at least one version to paste into'
  return ''
}
