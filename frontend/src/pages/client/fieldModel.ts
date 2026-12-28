import type { CaseRecord } from '../../types'
import { list } from './Block'
import { differs } from './CaseParts'
import type { Group } from './Families'
import { NAME_FIELDS, ipiOf, valueKey } from './reviewModel'
import { ALT_FIELDS } from './editModel'

export { ipiOf }

/** What one field of an LNV row keeps when step 2 is saved – the LNV's own value, Muso's, the IPI / CAE list's name
 *  for it, or a typed one – and which choices the screen offers. No React here: the screens (Families) use it, and
 *  the unit tests run it in Node. */

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** A field's values across recordings as variants does, each with its names as the IPI / CAE list has them (res) and
 *  their IPIs – the same value from two recordings once. */
export type Variant = { v: string[]; res: string[]; ids?: string[] }
export const variantsOf = (f: string, rs: CaseRecord[]): Variant[] => {
  const out: Variant[] = []
  for (const r of rs) {
    const v = list(r.fields[f])
    if (!v.length || out.some((x) => !differs(f, x.v, v))) continue
    const ip = ipiOf(r, f)
    out.push({ v, res: ip?.names ?? v, ids: ip?.ids })
  }
  return out
}
/** The IPI / CAE list's names for a field of a card, each set once and none that is the LNV's own value: from the
 *  LNV's names (found by their CAE numbers first), then from each DSP value. */
export type IpiChoice = { v: string[]; ids: string[]; from: string; raw: string[] }
export function ipiChoices(f: string, lnv: CaseRecord, recs: CaseRecord[], source: string): IpiChoice[] {
  const lv = list(lnv.fields[f])
  const out: IpiChoice[] = []
  const add = (v: string[] | undefined, ids: string[] | undefined, from: string, raw: string[]) => {
    if (!v?.length || same(v, lv) || out.some((x) => valueKey(x.v) === valueKey(v))) return
    out.push({ v, ids: ids ?? [], from, raw })
  }
  const own = ipiOf(lnv, f)
  add(own?.names, own?.ids, 'the LNV', lv)
  variantsOf(f, recs).forEach((x) => { if (x.res !== x.v) add(x.res, x.ids, source, x.v) })
  return out
}
/** Which value a field keeps in the LNV: the LNV's own, the DSP's (picked, or filling a blank), the IPI / CAE list's
 *  name, typed, blank – every ISRC of both (all) – or the work name that was not kept (auto: Alternative work name). */
export type Keep = 'lnv' | 'muso' | 'ipi' | 'custom' | 'blank' | 'all' | 'auto'
export const keepText = (k: Keep, source: string) => k === 'lnv' ? 'LNV' : k === 'muso' ? source : k === 'ipi' ? 'IPI List' : k === 'custom' ? 'Customised'
  : k === 'all' ? 'All ISRCs' : k === 'auto' ? 'Automatic' : 'Blank'

/** The choices one field of a card offers, and which one holds: the LNV's own value ('lnv'), each DSP value that
 *  differs ('m0' …), each name the IPI / CAE list has for it ('i0' …), every ISRC ('all'), the alternative work name
 *  by itself ('auto'), typed ('custom'), blank. With no answer the LNV keeps its own names as the list has them – the
 *  member's PA name – else its own value; a blank LNV field takes the DSP's (as the list has it). An ISRC cell gets
 *  every ISRC of the song, each once. pickOf: the value an answer saves – null for the one the LNV gets anyway,
 *  nothing ([]) to leave it blank. */
/** Links, each once: a Spotify track by its ID, any other link by its address (case, "www." and a trailing / aside). */
export function allLinks(urls: (string | undefined | null)[]): string[] {
  const key = (u: string) => { const t = /spotify\.com\/(?:[\w-]+\/)?track\/([A-Za-z0-9]{22})/.exec(u); return t ? `spotify:${t[1]}` : u.split(/[?#]/)[0].replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '').toLowerCase() }
  const out: string[] = [], seen = new Set<string>()
  for (const u of urls) if (u && /^https?:\/\//i.test(u) && !seen.has(key(u))) { seen.add(key(u)); out.push(u) }
  return out
}

export type Choices = {
  lv: string[]; lvShown: string[]; vs: Variant[]; opts: string[][]; ipis: IpiChoice[]
  /** an exact match's other LNV rows (merged into this one): their values ('l0' …) */
  rows: { row: number; v: string[] }[]
  /** every ISRC of the row: the LNV's and the DSP's · the alternative work name by itself */
  all: string[]; auto: string[]
  def: string; mode: string; now: string[]; keep: Keep; pickOf: (m: string) => string[] | null
}
/** original (v2.4.0): the Original's one row – it keeps every link (its rows', its recordings'), each once. */
export function fieldChoices(fl: string, g: Group, taken: string | string[] | undefined, source: string, alternative?: string, others: CaseRecord[] = [], original = false): Choices {
  const lv = list(g.lnv.fields[fl])
  const vs = ALT_FIELDS.has(fl) ? [] : variantsOf(fl, g.recs)
  const mvs = vs.map((x) => x.v)
  const ipis = NAME_FIELDS.has(fl) ? ipiChoices(fl, g.lnv, [...g.recs, ...others], source) : []
  // a name the IPI / CAE list knows goes into the LNV as the member's real name (PA): the DSP's stage name (PP) is offered
  // as the list's name, never as written
  const listed = (v: string[]) => NAME_FIELDS.has(fl) && vs.some((x) => same(x.v, v) && x.res !== x.v && (ipis.some((y) => valueKey(y.v) === valueKey(x.res)) || valueKey(x.res) === valueKey(lv)))
  const opts = (lv.length ? mvs.filter((v) => differs(fl, v, lv)) : mvs).filter((v) => !listed(v))
  // the other rows of an exact match: each value of theirs not offered already
  const rows: { row: number; v: string[] }[] = []
  if (!ALT_FIELDS.has(fl)) for (const r of others) {
    const v = list(r.fields[fl])
    if (v.length && r.row != null && (!lv.length || differs(fl, v, lv)) && !opts.some((x) => !differs(fl, x, v)) && !rows.some((x) => !differs(fl, x.v, v))) rows.push({ row: r.row, v })
  }
  const own = ipiOf(g.lnv, fl)
  const ipiAt = (v?: string[] | null) => v ? ipis.findIndex((x) => same(x.v, v)) : -1
  // what the LNV row gets besides its own: worked out by the server, one rule for the screen and the file
  const adds = fl === 'ISRC' ? [...new Set([g.lnv, ...(g.entries ?? []).map((e) => e.lnv)].flatMap((r) => r.isrc_add ?? []))].filter((x) => !lv.includes(x)) : []
  const told = fl === 'ISRC' ? g.lnv.isrc_add : undefined
  const links = fl === 'Link' && original ? allLinks([...(g.lnv.links ?? lv), ...others.flatMap((r) => r.links ?? list(r.fields.Link)),
    ...(g.trs ?? []).map((r) => r.link), ...g.recs.map((r) => r.link)]) : []
  const all = fl === 'Link' ? (links.length > Math.max(1, (g.lnv.links ?? lv).length) ? links : []) : adds.length && !g.lnv.isrc_text ? [...lv, ...adds] : []
  const auto = ALT_FIELDS.has(fl) && alternative && alternative !== lv.join('; ') && alternative !== lv.join(' | ') ? [alternative] : []
  const fill = fl === 'Release date' ? g.lnv.date_add : fl === 'Link' ? g.lnv.link_add : undefined
  const fillAt = fill ? opts.findIndex((v) => v[0] === fill) : -1
  const def = fl === 'Link' && all.length ? 'all'
    : fl === 'ISRC' && told ? (all.length ? (!lv.length && opts.length && valueKey(opts[0]) === valueKey(all) ? 'm0' : 'all') : lv.length ? 'lnv' : 'blank')
    : auto.length ? 'auto'
    : lv.length ? (ipiAt(own?.names) >= 0 ? `i${ipiAt(own?.names)}` : 'lnv')
    : fill !== undefined ? (fillAt >= 0 ? `m${fillAt}` : 'blank')
    : vs.length ? (vs[0].res !== vs[0].v && ipiAt(vs[0].res) >= 0 ? `i${ipiAt(vs[0].res)}` : 'm0') : 'blank'
  const valueOf = (m: string): string[] => m === 'lnv' ? lv : m === 'all' ? all : m === 'auto' ? auto
    : m.startsWith('m') ? opts[Number(m.slice(1))] ?? [] : m.startsWith('i') ? ipis[Number(m.slice(1))]?.v ?? [] : /^l\d+$/.test(m) ? rows[Number(m.slice(1))]?.v ?? [] : []
  let mode = def
  if (taken !== undefined) {
    const t = list(taken)
    // a year kept from the DSP before it was shown as a year only ('2013-05-08')
    const key = (v: string[]) => fl === 'Year' ? (v[0] ?? '').slice(0, 4) : fl === 'Link' ? v.join(' ') : valueKey(v)
    // v3.7.0: names typed in other letters or another order are the reviewer's own – shown and kept as typed
    const is = (v: string[]) => NAME_FIELDS.has(fl) ? same(v, t) : key(v) === key(t)
    const m = opts.findIndex(is)
    const l = rows.findIndex((x) => is(x.v))
    mode = !t.length ? 'blank' : lv.length && same(t, lv) ? 'lnv' : all.length && key(t) === key(all) ? 'all' : auto.length && key(t) === key(auto) ? 'auto'
      : ipiAt(t) >= 0 ? `i${ipiAt(t)}` : m >= 0 ? `m${m}` : l >= 0 ? `l${l}` : 'custom'
  }
  const now = taken !== undefined ? (mode.startsWith('m') || /^l\d+$/.test(mode) ? valueOf(mode) : list(taken)) : valueOf(def)
  const keep: Keep = mode === 'lnv' || mode === 'custom' || mode === 'blank' || mode === 'all' || mode === 'auto' ? mode : mode.startsWith('i') ? 'ipi'
    : /^l\d+$/.test(mode) ? 'lnv' : 'muso'
  return { lv, lvShown: own?.names ?? lv, vs, opts, ipis, rows, all, auto, def, mode, now, keep, pickOf: (m) => m === def ? null : m === 'blank' ? [] : valueOf(m) }
}

/** v2.5.9: the Alternate title / Alternate Film / album of a new row – a recording beside no LNV row put in Original
 *  (the song's new row) or Other version: no LNV value, nothing from the DSP – what it gets by itself (auto: the names of
 *  the recordings merged into it), typed, or blank. taken: the value chosen ('' – blank; undefined – none). */
export function newRowChoices(fl: string, auto: string, taken: string | undefined, source: string): Choices {
  const none = { fields: {} } as CaseRecord
  return fieldChoices(fl, { lnv: none, recs: [], trs: [], entries: [], rows: [] } as unknown as Group, taken === undefined ? undefined : taken ? [taken] : [], source, auto)
}

/** v3.5.2: a name the Alternative work name / Alternate Film / album can take over: the {source} song's own, or the one of
 *  what it is compared with (the Original – or the main version while there is no Original). */
export type AltFrom = { side: 'muso' | 'base'; tag: string; text: string; v: string[] }
/** recs: the recordings of this column. base: what it is compared with – null for the Original itself. now: the name the
 *  row keeps (base null): the same name is no alternative to it. Two alike are offered once; one the choices already hold
 *  (automatic, the LNV's own) is not offered again. */
export function altSources(fl: string, recs: CaseRecord[], base: { tag: string; title: string; film: string } | null, fc: Choices, source: string, now = ''): AltFrom[] {
  const f = fl === 'Alternate title' ? 'Title' : 'Film / album', what = f === 'Title' ? 'title' : 'film / album'
  const held = [fc.auto, fc.lv].filter((v) => v.length).map((v) => v.join(' | '))
  const out: AltFrom[] = []
  for (const r of recs) {
    const t = list(r.fields[f]).join(', ')
    if (t && t !== now && !held.includes(t) && !out.some((x) => x.v[0] === t)) out.push({ side: 'muso', tag: source, text: `From the ${source} song – its ${what}`, v: [t] })
  }
  const b = base ? (f === 'Title' ? base.title : base.film) : ''
  const alike = out.find((x) => x.v[0] === b)
  if (alike) alike.text = `From the ${source} song and the ${base!.tag} – the same ${what}`
  else if (b && !held.includes(b)) out.push({ side: 'base', tag: base!.tag, text: `From the ${base!.tag} – its ${what}`, v: [b] })
  return out
}
/** Which of them the field keeps now (-1: none – typed, blank …). */
export const altAt = (from: AltFrom[], fc: Choices) => fc.mode === 'custom' ? from.findIndex((x) => x.v.join(' | ') === fc.now.join(' | ')) : -1
