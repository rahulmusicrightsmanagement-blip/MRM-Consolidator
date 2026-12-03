/** v2.5.1: how many cells of the stage 1 LNV preview have each colour – in all, in how many rows, and column by column
 *  (most first). No React here: unit-tested in Node. */

export type ColourCount = { cells: number; rows: number; cols: { col: string; n: number }[] }

/** A cell's mark → its colour key: 'own:FFFF00' and 'own' are both the LNV's own colours. */
export const markKey = (m?: string) => (m ? m.split(':')[0] : '')

export function colourCounts(rows: { marks?: Record<string, string> }[], columns: string[]): Record<string, ColourCount> {
  const per: Record<string, { cells: number; rows: number; by: Map<string, number> }> = {}
  for (const r of rows) {
    const inRow = new Set<string>()
    for (const c of columns) {
      const k = markKey(r.marks?.[c])
      if (!k) continue
      const x = (per[k] ??= { cells: 0, rows: 0, by: new Map() })
      x.cells += 1
      x.by.set(c, (x.by.get(c) ?? 0) + 1)
      inRow.add(k)
    }
    for (const k of inRow) per[k].rows += 1
  }
  const order = new Map(columns.map((c, i) => [c, i]))
  const out: Record<string, ColourCount> = {}
  for (const [k, x] of Object.entries(per)) {
    out[k] = { cells: x.cells, rows: x.rows,
      cols: [...x.by].map(([col, n]) => ({ col, n })).sort((a, b) => b.n - a.n || order.get(a.col)! - order.get(b.col)!) }
  }
  return out
}
