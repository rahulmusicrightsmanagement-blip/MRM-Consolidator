import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUpDown, Ban, Check, CheckCheck, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Circle, CircleCheck, CircleDot, Clock, Copy, Ellipsis, Eye, Info, Link2, Pencil, Plus, Search, Trash2, Undo2, X, TriangleAlert } from 'lucide-react'
import { ConfirmDialog, Drawer, Dropdown, Guide, InfoTip, onBackdrop, usePopup } from '../../components/ui'
import type { DropOption } from '../../components/ui'
import { api } from '../../lib/api'
import type { CleanDecisionIn } from '../../lib/api'
import { useClient } from '../../lib/client'
import type { CaseRecord, MatchClass, MovedOut, RemarkChoice, ReviewCase, Step1, TitleMode, TypedData, TypedSong } from '../../types'
import { CLASSES, CLASS_NAME, MATCH_ON, VERSION_KINDS, defaultClass, factsOf, isFactFilter, isOut, mappedClassKeys, matchCount, matchesOn, orderByMatch, sharesField, recClassKey, rowClassKey, savedClass, versionKindOf } from './matchModel'
import type { FactFilter, Facts, MatchOn } from './matchModel'
import { list, n, norm } from './Block'
import { Checks, Links, LnvRowDetails, MapDialog, Part, VersionDetails, differs, hasLink, useKeys, useStored, value } from './CaseParts'
import type { Target } from './CaseParts'
import { PICKABLE, PICK_SHOWN, draftOf, isNewRow, itemsOf, matchOf, pickItem, pickKey, shownOf } from './reviewModel'
import { AddSong } from './AddSong'
import { IsrcMore, SplitContext, useIsrcMore } from './IsrcMore'
import { NewMetadata } from './NewMetadata'
import { movedIsrcs } from './splitModel'
import type { Split, SplitSrc } from './splitModel'
import { CopyDetails } from './CopyDetails'
import type { CopyCol } from './copyModel'
import { NO_ALBUM, albumKey } from './albumModel'
import { homeOf, isInstrumental, linksOf, placeName, typedBy, typedEditable, typedField, typedIn, typedKind, typedLinkKey, typedOpen, typedPatch, typedPatchProblem, typedPlace } from './addSongModel'
import { EditBox, EditLine, MusoContext, MusoField, TypeIn } from './EditParts'
import type { MusoEditing } from './EditParts'
import { ALT_FIELDS, ALT_FILM, autoAltFilm, autoAlternative, NEVER_BLANK, editItem, filmsOf, isLink, labelOf, mustOf, otherFilms, rawOf, typedText } from './editModel'
import { altAt, altSources, fieldChoices, ipiOf, keepText, newRowChoices, variantsOf } from './fieldModel'
import { RemarkPick } from './MapTo'
import { remarkItems, remarkKey, remarkOf } from './remarkModel'
import { titleModel } from './titles'
import { whenText } from './when'
import { addKind, sameKind, useKinds } from './kinds'
import type { Line } from './titles'
import type { AltFrom, Choices, Keep } from './fieldModel'
import { TagPick } from './TagPick'
import { caseLinkKey, linkItems, linkKeyOfRec, linkKeysOfGroup, linkTargets, linkedInto, linkedOf, linkedTitles, linkedTo, originalGroupOf, originalTitle } from './linkModel'
import type { Linked, LinkedIn, LinkTarget } from './linkModel'
import { addSongValue, useSongLists } from './songLists'
import { SONG_TAGS, TAG_WORD, tagKey, tagsDiffer } from '../../lib/songTags'
import type { SongTag } from '../../lib/songTags'
import { Isrcs, WebMark } from './WebSearch'
import { IsrcRecheck } from './IsrcRecheck'
import { keepItems, sharedWith, withNames } from './recheckModel'
import type { RecheckAnswer, RecheckRow, Shared } from './recheckModel'

/** Step 2 by song name: every song one name holds – its original, remixes, lofis, parts – on one screen. On top
 *  the main version (the client's oldest recording with no tag); under it the exact matches side by side (scrolled
 *  across, the main version stays), then the possible matches one below another. A match is ticked when it is right,
 *  its differing values chosen ({source}'s or the LNV's), its title picked – or it is sent out: a new row, or mapped
 *  onto another song. Ticks, values and titles wait in a queue that saves itself a moment later. */

type InLnv = NonNullable<ReviewCase['in_lnv']>[number]

/** One recording beside one LNV row: the song's own row (a case), or a version the LNV already has (v). */
export type Entry = {
  key: string; c: ReviewCase; rec: CaseRecord; row: number; lnv: CaseRecord; match: 'exact' | 'possible'; v?: InLnv
  /** the recording whose title goes on the row: the song's original on its own row, the version on a version's row */
  tr: CaseRecord
}
/** One card (an exact column, a possible card): one LNV row – or LNV rows holding the very same data – with every
 *  recording matched to it. Muso often lists one recording several times (the same ISRC, other spellings or credits):
 *  they share one card, their differing values offered side by side. */
export type Group = {
  key: string; rows: number[]; entries: Entry[]; lnv: CaseRecord; match: 'exact' | 'possible'
  /** the recordings matched to it, each once */
  recs: CaseRecord[]
  /** the recordings whose titles go on its rows */
  trs: CaseRecord[]
  /** its section, put there by the reviewer (then it is checked) – null: to check. def: what the screen suggests. at:
   *  when it was put there (the first one in Original is the song's row) */
  cls: MatchClass | null; def: MatchClass | null; chosen: boolean; at: number
}
/** A recording of the song beside no LNV row (a version the LNV lacks): to check until the reviewer puts it in Original
 *  (no row of its own: the Original row takes its title and ISRC), Other version (a new row) or Deleted. */
export type Solo = { key: string; c: ReviewCase; r: CaseRecord; cls: MatchClass | null; def: MatchClass | null; chosen: boolean; at: number
  /** v2.2.1: the main version itself, beside no LNV row – put in a section by the reviewer like a version */
  main?: boolean }
export type Family = {
  id: string; title: string; cases: ReviewCase[]; main: CaseRecord
  /** every match (an LNV row card), in LNV row order */
  groups: Group[]
  /** v2.0: the ones nobody checked yet (compared with the main version on top), then the sections: Original (one row
   *  in the LNV, the first one put there first), Other version (a row each), Deleted (out of the LNV) */
  todo: Group[]; exact: Group[]; version: Group[]; deleted: Group[]
  /** v3.3.0: Not our client – out of the client's LNV, on the download's "Not our client" sheet */
  notOurs: Group[]
  /** the song's versions beside no LNV row, each in its section (with the main version once it is put in one) */
  solos: Solo[]
  /** v2.2.1: the main version beside no LNV row: its own Original · Other version · Delete (null – it is on an LNV
   *  row: that row's section is its) */
  mainSolo: Solo | null
  /** other recordings beside no LNV row (the main version among them): each gets a row of its own once its song is answered */
  rest: { c: ReviewCase; r: CaseRecord }[]
  /** every recording of the family, the main version first (the version popup's ← →) */
  recs: CaseRecord[]
  /** songs the reviewer typed and added to it: each a new LNV row, checked as it is */
  typed: TypedSong[]
  /** its matches answered "not this one": they stay on screen, answered, beside the ones still to check */
  out: Out[]
}
/** A match the reviewer turned down – this LNV row is not the song, its song got a new row, was deleted, is not the
 *  client's, or was mapped to another song. */
export type Out = {
  key: string; why: 'off' | 'new' | 'deleted' | 'not_ours' | 'mapped'; match: 'exact' | 'possible'; rows: number[]; lnv: CaseRecord; recs: CaseRecord[]
  /** what was decided, in plain words */
  text: string
  /** the song, the version or the recording it belongs to: what "Put back" takes back */
  c?: ReviewCase; version?: string; moved?: number
}

const PLAIN = new Set(['Original', 'Re-release'])
const PEOPLE = new Set(['Lyricist', 'Composer', 'Singer', 'Publisher'])
/** The sheet's own release (a correction never changes the main version): the complete date, else the year. */
const yearOf = (r: CaseRecord) => rawOf(r, 'Release date').join('').split('-').reverse().join('-') || rawOf(r, 'Year').join('') || '9999'
const FIELDS = ['Title', 'Alternate title', 'Film / album', ALT_FILM, 'Lyricist', 'Composer', 'Publisher', 'Singer', 'ISRC', 'Year', 'Release date']
/** The fields a DSP recording has (an alternative work name is the LNV's only). */
const MUSO_SHOWN = FIELDS.filter((f) => !ALT_FIELDS.has(f))
/** What makes two LNV rows one card: the alternative name, release date and link aside. */
const SIG = ['Title', 'Film / album', 'Lyricist', 'Composer', 'Publisher', 'Singer', 'ISRC', 'Year']

/** Out of the LNV match: the reviewer gave it a new row (New row), it is not the client's (Not in the LNV), or the
 *  reviewer deleted it (Deleted songs). */
export const outOfMatch = (c: ReviewCase) => c.answer.choice === 'not_ours' || c.answer.choice === 'deleted' || (c.answer.choice === 'add' && c.answer.by === 'you')
export const inFamilies = (c: ReviewCase) => c.kind !== 'names' && c.kind !== 'twice' && !outOfMatch(c) && ['exact', 'possible'].includes(matchOf(c))

function entriesOf(c: ReviewCase): Entry[] {
  const out: Entry[] = []
  // the rows the reviewer linked; else every row the app found a match in (or proposes)
  const mine = outOfMatch(c) ? [] : c.answer.choice === 'same' && c.answer.by === 'you' ? [...(c.answer.rows ?? []), ...(c.answer.also ?? [])] : null
  const orig = c.muso.find((r) => r.part === 'original') ?? c.muso[0]
  for (const l of c.lnv) {
    if (l.row == null) continue
    if (!(mine ? mine.includes(l.row) : !!l.check?.level || (c.answer.rows ?? []).includes(l.row))) continue
    const via = l.check?.via
    const rec = c.muso.find((r) => via != null && r.sheet_rows?.includes(via)) ?? orig
    out.push({ key: `${c.id}:${l.row}`, c, rec, tr: orig, row: l.row, lnv: l, match: l.check?.level === 'exact' ? 'exact' : 'possible' })
  }
  for (const v of c.in_lnv ?? []) {
    if (v.answer === 'none' || out.some((e) => e.row === v.row)) continue
    out.push({ key: v.key, c, rec: v.muso, tr: v.muso, row: v.row, lnv: v.lnv, v, match: v.isrc ? 'exact' : 'possible' })
  }
  return out
}

const uniq = (rs: CaseRecord[]) => rs.filter((r, i) => rs.findIndex((x) => x.id === r.id) === i)
/** A field's values across recordings, each one once – 'Deep House Mix' and '(Deep House Mix)', or the same writers in
 *  another order, are one value. */
export const variants = (f: string, rs: CaseRecord[]) => {
  const vs = rs.map((r) => list(r.fields[f])).filter((v) => v.length)
  return vs.filter((v, i) => vs.findIndex((x) => !differs(f, x, v)) === i)
}
const sig = (rs: CaseRecord[]) => SIG.map((f) => variants(f, rs).map((v) => f === 'Year' ? v[0].slice(0, 4) : v.map(norm).sort().join(',')).sort().join('/')).join('|')

/** The cards of a song name: the entries of each LNV row together, then rows whose data and recordings are the very
 *  same joined ("LNV rows 468, 475") – each in the section the reviewer put it in (classes), else to check (with the
 *  screen's suggestion: the main version's ISRC – Original; a version the LNV has – Other version). */
function groupsOf(entries: Entry[], mainIsrcs: string[], classes: Record<string, MatchClass>, at: Record<string, number>): Group[] {
  const byRow = new Map<number, Entry[]>()
  entries.forEach((e) => byRow.set(e.row, [...(byRow.get(e.row) ?? []), e]))
  const out: (Omit<Group, 'cls' | 'def' | 'chosen' | 'at'> & { sig: string })[] = []
  for (const [row, es] of byRow) {
    const recs = uniq(es.map((e) => e.rec))
    const s = `${sig([es[0].lnv])}#${sig(recs)}#${es.every((e) => e.v)}`
    const twin = out.find((g) => g.sig === s)
    const match = es.some((e) => e.match === 'exact') ? 'exact' as const : 'possible' as const
    if (twin) {
      twin.rows.push(row); twin.entries.push(...es)
      twin.recs = uniq([...twin.recs, ...recs]); twin.trs = uniq([...twin.trs, ...es.map((e) => e.tr)])
    } else out.push({ key: `g:${row}`, sig: s, rows: [row], entries: es, lnv: es[0].lnv, match, recs, trs: uniq(es.map((e) => e.tr)) })
  }
  return out.map(({ sig: _, ...g }) => {   // eslint-disable-line @typescript-eslint/no-unused-vars
    const rows = [...g.rows].sort((a, b) => a - b)
    const def = defaultClass(list(g.lnv.fields.ISRC), mainIsrcs, g.entries.every((e) => !!e.v))
    const chosen = rows.map((r) => savedClass(classes[rowClassKey(r)])).find(Boolean) ?? null
    const when = Math.min(...rows.map((r) => at[rowClassKey(r)] ?? Number.MAX_SAFE_INTEGER))
    return { ...g, rows, def, cls: chosen, chosen: !!chosen, at: when }
  }).sort((a, b) => a.rows[0] - b.rows[0])
}
/** Original in the order its matches were put there: the first is the song's row in the LNV. */
const byAt = <T extends { at: number },>(xs: T[], first: (x: T) => number) => [...xs].sort((a, b) => a.at - b.at || first(a) - first(b))

/** How plain a recording is, for the main version: 0 – no tag at all, not even in its title ('Maula Mere Maula',
 *  'Maula Mere Maula (From "Anwar")'), 1 – no version tag ('Maula Mere Maula, Pt. 1', '- Stutter'), 2 – a version. */
const plainness = (r: CaseRecord) => {
  if (r.version && !PLAIN.has(r.version)) return 2
  const bare = rawOf(r, 'Title').join(', ').replace(/\s*[([](from|original)\b[^)\]]*[)\]]/gi, '').trim()
  return /\s[-–—|:]\s|[([,/]/.test(bare) ? 1 : 0
}
const tagged = (c: ReviewCase) => c.muso.filter((r) => r.in).every((r) => !!r.version && !PLAIN.has(r.version))

/** A song with no match left itself – sent to a new row, or every row of it turned down – whose versions the LNV has:
 *  those matches are still to check, under its song name. */
const versionsLeft = (c: ReviewCase) => c.kind !== 'names' && c.kind !== 'twice' && (isSentNew(c) || (!outOfMatch(c) && !!(c.begun || c.in_lnv?.some((v) => v.answer === 'same'))))
  && !!c.in_lnv?.some((v) => v.answer !== 'none')
const isSentNew = (c: ReviewCase) => c.kind !== 'names' && c.kind !== 'twice' && c.answer.choice === 'add' && c.answer.by === 'you'
const OUT_WHY = { add: 'new', deleted: 'deleted', not_ours: 'not_ours' } as const
/** The matches of a song name answered "not this one". */
function outOf(cs: ReviewCase[], gone: ReviewCase[], moved: MovedOut[]): Out[] {
  const out: Out[] = []
  const level = (r: CaseRecord) => r.check?.level === 'exact' ? 'exact' as const : 'possible' as const
  // (a song with nothing left to match stands under Not in the LNV: the rows turned down for it are shown here all the same)
  for (const c of [...cs, ...gone.filter((x) => !cs.includes(x))]) {
    const orig = c.muso.find((r) => r.part === 'original') ?? c.muso[0]
    for (const l of c.off_lnv ?? []) if (l.row != null) {
      const rec = c.muso.find((r) => l.check?.via != null && r.sheet_rows?.includes(l.check.via)) ?? orig
      out.push({ key: `off:${c.id}:${l.row}`, why: 'off', match: level(l), rows: [l.row], lnv: l, recs: [rec], c,
        text: c.off_then === 'add' && !(c.answer.choice === 'same' && c.answer.by === 'you') ? 'Not a match – a new row, unless another match is ticked' : 'Not a match – this LNV row is not the song' })
    }
    for (const v of c.in_lnv ?? []) if (v.answer === 'none') out.push({ key: `offv:${v.key}`, why: 'off', match: v.isrc && v.album ? 'exact' : 'possible', rows: [v.row], lnv: v.lnv, recs: [v.muso], version: v.key,
      text: 'Not a match – this version gets a row of its own' })
  }
  for (const c of gone) for (const l of [...(c.was ?? []), ...(c.answer.choice === 'add' ? [] : (c.in_lnv ?? []).filter((v) => v.answer !== 'none').map((v) => v.lnv))]) if (l.row != null) {
    const why = c.answer.by === 'you' ? OUT_WHY[c.answer.choice as keyof typeof OUT_WHY] : undefined
    if (why) out.push({ key: `${why}:${c.id}:${l.row}`, why, match: level(l), rows: [l.row], lnv: l, recs: c.muso.slice(0, 1), c,
      text: why === 'new' ? 'Not a match – its song goes into the LNV as a new row' : why === 'deleted' ? 'Song deleted – nothing of it goes into the LNV' : 'Not our client – nothing of it goes into the LNV, it is on the “Not our client” sheet' })
  }
  for (const m of moved) for (const l of m.lnv) if (l.row != null) out.push({ key: `moved:${m.id}:${l.row}`, why: 'mapped', match: m.level ?? 'possible', rows: [l.row], lnv: l, recs: [m.muso], moved: m.id,
    text: `Mapped to “${m.to_title}”${m.row ? ` (LNV row ${m.row})` : ''}` })
  return out.sort((a, b) => a.rows[0] - b.rows[0])
}

/** The songs of the LNV match grouped by song name, each with its main version, its matches to check and its sections.
 *  classes: the sections the reviewer chose (saved, with the ones waiting in the queue) · at: when. */
export function familiesOf(cases: ReviewCase[], typed: TypedSong[] = [], moved: MovedOut[] = [], classes: Record<string, MatchClass> = {}, at: Record<string, number> = {}): Family[] {
  // a song the reviewer added to another never makes or unmakes a name, nor becomes its main version
  const own = (cs: ReviewCase[]) => { const x = cs.filter((c) => !c.joined); return x.length ? x : cs }
  const by = new Map<string, ReviewCase[]>()
  cases.filter((c) => inFamilies(c) || versionsLeft(c)).forEach((c) => { const k = c.family || c.id; by.set(k, [...(by.get(k) ?? []), c]) })
  // a name that only versions carry joins the shorter name it starts with: 'Maula Mere Maula Electronic Lab - Jhankar
  // Beats' is a Jhankar version of 'Maula Mere Maula' (a longer name with a plain recording stays a song of its own)
  const keys = [...by.keys()].filter((k) => !k.includes(':')).sort((a, b) => a.length - b.length)
  const home = new Map<string, string>()   // a name that joined another -> that name
  // the songs of a name sent out of their match count here as before: an answer on one song moves no other one
  const isGone = (c: ReviewCase) => c.kind !== 'names' && c.kind !== 'twice' && !!c.family && !inFamilies(c)
    && !!((c.answer.by === 'you' && outOfMatch(c) && (c.was?.length || c.in_lnv?.length)) || c.off_lnv?.length || c.in_lnv?.some((v) => v.answer === 'none'))
  const sentOf = (k: string) => cases.filter((c) => c.family === k && isGone(c))
  for (const k of [...keys].reverse()) {
    const base = [...keys].reverse().find((x) => x.length >= 8 && x.length < k.length && k.startsWith(x) && by.has(x))   // the closest name
    if (base && own([...by.get(k)!, ...sentOf(k)]).every(tagged)) { by.set(base, [...by.get(base)!, ...by.get(k)!]); by.delete(k); home.set(k, base) }
  }
  // the songs sent out of a name that still has others: shown there, answered, until every match of it is
  const nameOf = (k: string, only = false) => {
    while (home.has(k)) k = home.get(k)!
    // a name whose last song left it: the shorter one it would have joined
    return by.has(k) || !only ? k : [...keys].reverse().find((x) => x.length >= 8 && x.length < k.length && k.startsWith(x) && by.has(x)) ?? k
  }
  const gone = new Map<string, ReviewCase[]>(), left = new Map<string, MovedOut[]>()
  for (const c of cases) if (isGone(c)) {
    const k = nameOf(c.family!, tagged(c))
    gone.set(k, [...(gone.get(k) ?? []), c])
  }
  for (const m of moved) { const k = nameOf(m.family, true); left.set(k, [...(left.get(k) ?? []), m]) }
  const out: Family[] = [...by].map(([k, cs]) => {
    const all = cs.flatMap((c) => c.muso.filter((r) => r.in))
    const mains = own(cs).flatMap((c) => c.muso.filter((r) => r.in))
    const main = [...mains].sort((a, b) => plainness(a) - plainness(b) || yearOf(a).localeCompare(yearOf(b)))[0] ?? cs[0].muso[0]
    const names = new Set(cs.map((c) => c.family).filter(Boolean))
    const entries = cs.flatMap(entriesOf)
    const used = new Set(entries.flatMap((e) => [e.rec.id, e.tr.id]))
    // every section in LNV row order, the lowest row first
    const groups = groupsOf(entries, list(main?.fields.ISRC), classes, at)
    // the main version first on every card it is on
    groups.forEach((g) => { g.recs.sort((a, b) => Number(b.id === main?.id) - Number(a.id === main?.id)) })
    const rest = cs.flatMap((c) => c.muso.filter((r) => r.in && !used.has(r.id)).map((r) => ({ c, r })))
    const solo = (x: { r: CaseRecord }) => x.r !== main && x.r.id != null && x.r.id !== main?.id && x.r.part === 'version' && !x.r.lnv_row
    // v2.2.1: the main version on no LNV row of its own – where it goes is asked like a version's (Original suggested);
    // it is no match to check: it counts once it is put in a section
    const mk = main?.id != null && !main.lnv_row && !groups.some((g) => g.recs.some((r) => r.id === main.id)) ? recClassKey(main.id) : null
    const mainSolo: Solo | null = mk ? { key: mk, c: cs.find((c) => c.muso.some((r) => r.id === main.id)) ?? cs[0], r: main, def: 'exact',
      cls: savedClass(classes[mk]), chosen: !!savedClass(classes[mk]), at: at[mk] ?? Number.MAX_SAFE_INTEGER, main: true } : null
    return {
      id: `f:${k}`, title: value(main?.fields.Title) || cs[0].title, cases: cs, main,
      recs: [main, ...all.filter((r) => r !== main)],
      groups, todo: groups.filter((g) => !g.cls), exact: byAt(groups.filter((g) => g.cls === 'exact'), (g) => g.rows[0]),
      version: groups.filter((g) => g.cls === 'version'), deleted: groups.filter((g) => g.cls === 'deleted'), notOurs: groups.filter((g) => g.cls === 'not_ours'),
      solos: byAt([...rest.filter(solo).map(({ c, r }): Solo => {
        const key = recClassKey(r.id!), chosen = savedClass(classes[key])
        return { key, c, r, def: 'version', cls: chosen, chosen: !!chosen, at: at[key] ?? Number.MAX_SAFE_INTEGER }
      }), ...(mainSolo?.chosen ? [mainSolo] : [])], (x) => x.r.id ?? 0),
      mainSolo,
      rest: rest.filter((x) => !solo(x) && !(mainSolo?.chosen && x.r.id === main.id)),
      typed: typed.filter((t) => t.family && names.has(t.family)),
      out: outOf(cs, gone.get(k) ?? [], left.get(k) ?? []),
    }
  })
  // v2.5.13: a song name whose every match was answered "not this one" – sent to a new row, mapped onto another song –
  // stays in Songs: all checked, its answers on screen (Put back), to preview and save to the LNV. (A song deleted
  // whole, or not the client's, leaves Songs: it is under Deleted songs.)
  for (const k of new Set([...gone.keys(), ...left.keys()])) {
    if (by.has(k)) continue
    const gs = gone.get(k) ?? [], ms = left.get(k) ?? []
    const o = outOf([], gs, ms)
    if (!o.some((x) => x.why === 'new' || x.why === 'mapped')) continue
    const main = gs.length ? gs[0].muso.find((r) => r.part === 'original') ?? gs[0].muso[0] : ms[0].muso
    const names = new Set([k, ...gs.map((c) => c.family), ...ms.map((m) => m.family)].filter(Boolean))
    out.push({ id: `f:${k}`, title: gs[0]?.title || ms[0]?.title || value(main?.fields.Title), cases: [], main, recs: main ? [main] : [],
      groups: [], todo: [], exact: [], version: [], deleted: [], notOurs: [], solos: [], mainSolo: null, rest: [],
      typed: typed.filter((t) => t.family && names.has(t.family)), out: o })
  }
  return out
}

/* ---------- the queue: changes not saved yet ---------- */

/** What the reviewer changed on the song screens and the queue has not saved yet. link: a song's LNV rows (null – the
 *  answer taken back) · picks: "pick:<row>:<field>" -> the DSP value (null – the LNV's) · titles: recording id ->
 *  title (null – as is) · vers: a version the LNV has, checked ("same") or not (null). */
export type Pending = {
  link: Record<string, number[] | null>; picks: Record<string, string | string[] | null>
  titles: Record<string, { mode: TitleMode; value: string } | null>; vers: Record<string, 'same' | null>
  /** the section a match is checked in: "class:<row>" · "class:m<recording id>" -> exact (Original) · version · deleted
   *  (null – to check again) · at: when it was put there (the first one in Original is the song's row) */
  cls: Record<string, MatchClass | null>; at?: Record<string, number>
  /** v2.2: the kind of version of a match in Other version (Lofi, Remix …) – the class key -> kind (null: none) */
  vtype?: Record<string, string | null>
  /** v2.5.6: the Language, Type of Work, Work type of a recording beside no LNV row – "tag:m<recording id>:<field>" ->
   *  its value ('' left blank · null: the Original's). An LNV row's is a pick ("pick:<row>:Language"). */
  tags?: Record<string, string | null>
}
export const NO_PENDING: Pending = { link: {}, picks: {}, titles: {}, vers: {}, cls: {}, at: {}, vtype: {}, tags: {} }
export const pendingCount = (p: Pending) => Object.keys(p.link).length + Object.keys(p.picks).length + Object.keys(p.titles).length + Object.keys(p.vers).length
  + Object.keys(p.cls ?? {}).length + Object.keys(p.vtype ?? {}).length + Object.keys(p.tags ?? {}).length
/** The kind of version a match in Other version is now: the queue's, else the saved one. */
export const kindNow = (d: Step1, p: Pending, key: string): string | null => key in (p.vtype ?? {}) ? p.vtype![key] : d.class_type?.[key] ?? null
/** The sections as they are now: the saved ones with the queue's over them. */
export function classesNow(d: Step1, p: Pending): Record<string, MatchClass> {
  const out: Record<string, MatchClass> = {}
  Object.entries(d.classes ?? {}).forEach(([k, v]) => { const x = savedClass(v); if (x) out[k] = x })
  Object.entries(p.cls ?? {}).forEach(([k, v]) => { if (v) out[k] = v; else delete out[k] })
  return out
}
/** When each match was put in its section: saved, with the queue's over them. */
export function atNow(d: Step1, p: Pending): Record<string, number> {
  const out: Record<string, number> = { ...(d.class_at ?? {}) }
  Object.entries(p.cls ?? {}).forEach(([k, v]) => { if (!v) delete out[k] })
  Object.entries(p.at ?? {}).forEach(([k, v]) => { out[k] = v })
  return out
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
/** A change into the queue – or out of it, when it brings back what is saved. */
function put<T>(m: Record<string, T>, k: string, v: T, saved: T): Record<string, T> {
  const rest = { ...m }
  delete rest[k]
  return same(v, saved) ? rest : { ...rest, [k]: v }
}
/** Drop from the queue what a save took, unless it changed again meanwhile. */
export function stripSaved(p: Pending, done: Pending): Pending {
  const strip = <T,>(m: Record<string, T>, d: Record<string, T>) => Object.fromEntries(Object.entries(m).filter(([k, v]) => !(k in d) || !same(v, d[k])))
  const cls = strip(p.cls ?? {}, done.cls ?? {})
  return { link: strip(p.link, done.link), picks: strip(p.picks, done.picks), titles: strip(p.titles, done.titles), vers: strip(p.vers, done.vers),
    cls, at: Object.fromEntries(Object.entries(p.at ?? {}).filter(([k]) => k in cls)), vtype: strip(p.vtype ?? {}, done.vtype ?? {}), tags: strip(p.tags ?? {}, done.tags ?? {}) }
}

/** The LNV rows a song is linked to as saved: by the reviewer, or by the app when it linked the song by itself. */
const savedLinks = (c: ReviewCase) => (c.done || c.auto) && c.answer.choice === 'same' ? [...(c.answer.rows ?? [])].sort((a, b) => a - b) : []
const linksIn = (p: Pending, c: ReviewCase) => c.id in p.link ? p.link[c.id] ?? [] : savedLinks(c)
const savedVer = (v: InLnv) => v.answer === 'same' ? 'same' as const : null
export const ticked = (p: Pending, e: Entry) => e.v ? (e.v.key in p.vers ? p.vers[e.v.key] : savedVer(e.v)) === 'same' : linksIn(p, e.c).includes(e.row)
/** Linked by the app by itself: sent out with "Not a match", never unticked. */
const locked = (e: Entry) => !e.v && !!e.c.auto && savedLinks(e.c).includes(e.row)
/** A card is ticked (linked: the same song) when every recording on it is; locked when the app linked them all by itself. */
export const gTicked = (p: Pending, g: Group) => g.entries.every((e) => ticked(p, e))
const gLocked = (g: Group) => g.entries.every(locked)
/** Checked (v2.0): put in a section by the reviewer – Original, Other version or Deleted. Nothing is checked by itself:
 *  a match the app linked (the same ISRC) waits in To check too. */
export const gChecked = (_p: Pending, g: Group) => g.chosen
/** Every card of a song name, in LNV row order. */
export const groupsIn = (f: Family) => f.groups
export const toCheck = (p: Pending, f: Family) => groupsIn(f).filter((g) => !gChecked(p, g)).length + (f.solos ?? []).filter((x) => !x.chosen).length + typedOpen(f.typed ?? [])
/** A song name's checked matches – with the songs the reviewer typed into it (the ones turned down are counted apart). */
export const checkedIn = (p: Pending, f: Family) => groupsIn(f).filter((g) => gChecked(p, g)).length + (f.solos ?? []).filter((x) => x.chosen).length + f.typed.length - typedOpen(f.typed)
/** The LNV rows of a song on screen as its own (not its versions'): linking one leaves the others to check. */
const ownRows = (c: ReviewCase) => entriesOf(c).filter((e) => !e.v).map((e) => e.row)
/** How far a song name is: its matches (the ones turned down too), how many are answered, and what is left. */
export type Status = 'todo' | 'part' | 'done' | 'complete'
export const STATUS: Record<Status, string> = { todo: 'Left to check', part: 'Partly checked', done: 'All checked', complete: 'Completed' }
/** The song names marked completed after their preview (complete:<song name key>) – one is completed while every match
 *  of it stays checked. */
export const familyKey = (f: Family) => f.id.slice(2)
export const completeKey = (f: Family) => `complete:${familyKey(f)}`
export function progressOf(p: Pending, f: Family, completed?: ReadonlySet<string> | string[]) {
  const total = groupsIn(f).length + (f.solos ?? []).length + f.out.length + typedOpen(f.typed ?? []), left = toCheck(p, f)
  const done = !!completed && (Array.isArray(completed) ? completed.includes(familyKey(f)) : completed.has(familyKey(f)))
  return { total, left, done: total - left, status: (!left ? (done ? 'complete' : 'done') : left === total ? 'todo' : 'part') as Status }
}
/** A song name's matches by section now: to check, Original, Other version, Deleted. */
export const openOf = (p: Pending, f: Family) => ({ todo: toCheck(p, f), exact: f.exact.length + f.solos.filter((x) => x.cls === 'exact').length + typedIn(f.typed, 'original').length,
  version: f.version.length + f.solos.filter((x) => x.cls === 'version').length + typedIn(f.typed, 'version').length, deleted: f.deleted.length + f.solos.filter((x) => x.cls === 'deleted').length + typedIn(f.typed, 'deleted').length,
  notOurs: (f.notOurs ?? []).length + f.solos.filter((x) => x.cls === 'not_ours').length + typedIn(f.typed, 'not_ours').length })
/** When a match is put in a section – a click: the first one put in Original is the song's row. */
let clock = 0
const now = () => (clock = Math.max(clock + 1, Date.now()))
/** A card or a recording put in a section by the reviewer: checked, and – an LNV row – ticked (the same song: its row is
 *  the song's, an other version of it, or deleted with it). null: to check again (unticked unless the app linked it). */
export function chooseClass(p: Pending, d: Step1, g: Group, to: MatchClass | null): Pending {
  let next: Pending = { ...p, cls: { ...(p.cls ?? {}) }, at: { ...(p.at ?? {}) } }
  const at = now()
  g.rows.forEach((row) => {
    const k = rowClassKey(row)
    next = { ...next, cls: put(next.cls, k, to, savedClass(d.classes?.[k]) ?? null) }
    if (to && to !== g.cls) next.at![k] = at
    else if (!to || !(k in next.cls)) delete next.at![k]
  })
  if (to && !gTicked(next, g)) next = tickGroup(next, g, true, d.picks)
  if (!to && gTicked(next, g) && !gLocked(g)) next = tickGroup(next, g, false, d.picks)
  return next
}
export function chooseSoloClass(p: Pending, d: Step1, x: Solo, to: MatchClass | null): Pending {
  const next: Pending = { ...p, cls: put(p.cls ?? {}, x.key, to, savedClass(d.classes?.[x.key]) ?? null), at: { ...(p.at ?? {}) } }
  if (to && to !== x.cls) next.at![x.key] = now()
  else if (!to || !(x.key in next.cls)) delete next.at![x.key]
  return next
}
/** What a card has in common with its song: the ISRC, a singer, the production – against its own recordings and the main version. */
export const factsOfGroup = (f: Family, g: Group): Facts => factsOf(g.lnv, uniq([...g.recs, f.main]))
/** v3.2.0: what a song name's matches (its LNV rows) have in common with its main version – the "Match on" filter. */
export const familyFacts = (f: Family): Record<MatchOn, boolean> => matchesOn(f.main, groupsIn(f).map((g) => g.lnv))
/** The same for a song outside the families (a name or ISRC question): its main recording against its LNV rows. */
export const caseFacts = (c: ReviewCase): Record<MatchOn, boolean> => matchesOn(c.muso.find((r) => r.part === 'original') ?? c.muso[0], c.lnv)
export { CLASSES, CLASS_NAME }

function tick(p: Pending, e: Entry, on: boolean, saved: Step1['picks']): Pending {
  if (e.v) return { ...p, vers: put(p.vers, e.v.key, on ? 'same' : null, savedVer(e.v)) }
  const now = linksIn(p, e.c)
  const rows = (on ? [...new Set([...now, e.row])] : now.filter((r) => r !== e.row)).sort((a, b) => a - b)
  const was = savedLinks(e.c)
  let next: Pending = { ...p, link: put(p.link, e.c.id, rows.length ? rows : null, was.length ? was : null) }
  // an unticked row takes no values from the DSP
  if (!on) PICKABLE.forEach((f) => { const k = pickKey(e.row, f); next = { ...next, picks: put(next.picks, k, null, saved[k] ?? null) } })
  return next
}

export function tickGroup(p: Pending, g: Group, on: boolean, saved: Step1['picks']): Pending {
  return g.entries.filter((e) => !locked(e) && ticked(p, e) !== on).reduce((acc, e) => tick(acc, e, on, saved), p)
}

/** The matches on screen of the song names these answers concern: the server keeps them there until each is answered,
 *  whatever the answers change in the match. {song: {its own LNV rows: exact | possible, its versions' rows}} */
export type Holds = Record<string, { rows: Record<string, 'exact' | 'possible'>; vers: Record<string, number> }>
export function holdsOf(items: CleanDecisionIn[], families: Family[]): Holds {
  const songs = new Set<string>(), recs = new Set<number>(), vers = new Set<string>(), rows = new Set<number>()
  for (const it of items) {
    const at = it.key.indexOf(':'), kind = it.key.slice(0, at), rest = it.key.slice(at + 1)
    if (['link', 'missing', 'off', 'family'].includes(kind)) songs.add(rest)
    else if (kind === 'version') vers.add(it.key)
    else if (kind === 'map') recs.add(Number(rest))
    else if (kind === 'pick') rows.add(Number(rest.split(':')[0]))
    else if (kind === 'class' && /^\d+$/.test(rest)) rows.add(Number(rest))
  }
  const out: Holds = {}
  for (const f of families) {
    const entries = groupsIn(f).flatMap((g) => g.entries)
    if (!f.cases.some((c) => songs.has(c.answer.song ?? '') || c.muso.some((r) => r.id != null && recs.has(r.id)) || c.in_lnv?.some((v) => vers.has(v.key))) && !entries.some((e) => rows.has(e.row))) continue
    for (const e of entries) {
      const song = e.c.answer.song
      if (!song) continue
      const h = out[song] ??= { rows: {}, vers: {} }
      if (e.v) h.vers[e.v.key] = e.row
      else h.rows[String(e.row)] = e.match
    }
  }
  return out
}
/** A song's other matches on screen: they stay to check when one of them is answered. */
export const restOf = (c: ReviewCase, g: Group) => ownRows(c).filter((r) => !g.rows.includes(r))
/** These rows are not the song: turned down, the song's other rows stay as they are. then: what becomes of the song when
 *  none of them is it either. */
export function turnDownItems(c: ReviewCase, g: Group, then: string | null | undefined, d: Step1): CleanDecisionIn[] {
  const left = savedLinks(c).filter((r) => !g.rows.includes(r)), also = restOf(c, g)
  return [{ key: `off:${c.answer.song}`, choice: 'rows', data: { rows: [...new Set([...(c.off ?? []), ...g.rows])].sort((a, b) => a - b), ...(then ? { then } : {}) } },
    ...(left.length === savedLinks(c).length ? [] : left.length ? itemsOf(c, { ...draftOf(c, d.picks), choice: 'same', rows: left, also }) : itemsOf(c, null))]
}
/** "Not a match – a new row": a version gets a row of its own; a song with other matches to check has this one answered
 *  (waiting: the others), one with none left goes into the LNV as a new row. */
export function newRowItems(g: Group, d: Step1): { items: CleanDecisionIn[]; waiting: number[]; songs: number } {
  const items: CleanDecisionIn[] = [], waiting: number[] = []
  const songs = new Set<string>()
  g.entries.forEach((e) => {
    if (e.v) {
      items.push({ key: e.v.key, choice: 'none', data: { rows: [e.v.row] } },
        ...Object.keys(d.picks).filter((k) => k.startsWith(`pick:${e.row}:`)).map((k) => ({ key: k, choice: null })),
        // v2.5.13: its own row is the answer – checked as an Other version at once, not one more match to check
        ...(e.v.muso.id != null ? [{ key: recClassKey(e.v.muso.id), choice: 'version' as const, data: { at: Date.now(), type: versionKindOf(list(e.v.muso.fields.Title), e.v.muso.version) } }] : []))
    } else if (!songs.has(e.c.id)) {
      songs.add(e.c.id)
      const rest = restOf(e.c, g)
      if (rest.length) { waiting.push(...rest); items.push(...turnDownItems(e.c, g, 'add', d)); return }
      // every LNV row it was matched to is turned down: the app does not ask again
      const rows = [...new Set([...e.c.lnv.filter((r) => r.row != null && (r.check?.level || g.rows.includes(r.row))).map((r) => r.row!), ...(e.c.was ?? []).map((r) => r.row!), ...(e.c.off ?? [])])]
      items.push(...itemsOf(e.c, { ...draftOf(e.c), choice: 'add', rows: [] }).map((x) => x.key === `link:${e.c.answer.song}` ? { ...x, data: { rows } } : x))
    }
  })
  return { items, waiting, songs: songs.size }
}
/** v2.5.13: the new rows a song name's turned-down matches get – each song sent to a new row once (turned down on
 *  several LNV rows it is one new row). A version given a row of its own is in Other version. */
export function outRows(out: Out[]): { key: string; r: CaseRecord; note: string }[] {
  const seen = new Set<string>(), rows: { key: string; r: CaseRecord; note: string }[] = []
  for (const o of out) {
    const r = o.recs[0]
    if (!r) continue
    const id = o.why === 'new' ? `c:${o.c?.id}` : ''
    if (!id || seen.has(id)) continue
    seen.add(id)
    rows.push({ key: `out:${id}`, r: o.why === 'new' && o.c ? o.c.muso.find((x) => x.part === 'original') ?? r : r,
      note: 'Not a match – a new row of its own' })
  }
  return rows
}
/** A match answered "not this one" taken back. */
export function putBackItems(o: Out, d: Step1): CleanDecisionIn[] {
  // (v2.5.13: with the section it was checked in where it went)
  if (o.moved != null) return [{ key: `map:${o.moved}`, choice: null }, ...o.recs.filter((r) => r.id === o.moved).flatMap((r) => mappedClassKeys(r)).map((key) => ({ key, choice: null }))]
  if (o.version) return [{ key: o.version, choice: null }, ...o.recs.filter((r) => r.id != null).map((r) => ({ key: recClassKey(r.id!), choice: null }))]
  const c = o.c!
  if (o.why !== 'off') return itemsOf(c, null)
  const rest = (c.off ?? []).filter((r) => !o.rows.includes(r))
  return [rest.length ? { key: `off:${c.answer.song}`, choice: 'rows', data: { rows: rest, ...(c.off_then ? { then: c.off_then } : {}) } } : { key: `off:${c.answer.song}`, choice: null },
    ...(c.answer.choice === 'same' && c.answer.by === 'you' ? itemsOf(c, { ...draftOf(c, d.picks), choice: 'same', rows: c.answer.rows ?? [], also: [...new Set([...(c.answer.also ?? []), ...o.rows])] }) : [])]
}

/** The decisions the queue saves. A song whose rows or values changed is answered whole (itemsOf: its merge, link, the
 *  blanks it fills, the values taken from the DSP); a version the LNV has, a value on a row no song here owns and each
 *  title on their own. */
export function pendingItems(p: Pending, d: Step1): CleanDecisionIn[] {
  const out: CleanDecisionIn[] = []
  const picks: Record<string, string | string[]> = { ...d.picks }
  Object.entries(p.picks).forEach(([k, v]) => { if (v == null) delete picks[k]; else picks[k] = v })
  const pickRows = new Set(Object.keys(p.picks).map((k) => Number(k.split(':')[1])))
  const handled = new Set<string>()
  for (const c of d.cases) {
    if (c.kind === 'names' || c.kind === 'twice') continue
    const rows = linksIn(p, c)
    if (!(c.id in p.link) && !c.lnv.some((r) => rows.includes(r.row!) && pickRows.has(r.row!))) continue
    c.lnv.forEach((r) => PICKABLE.forEach((f) => handled.add(pickKey(r.row!, f))))
    out.push(...(rows.length ? itemsOf(c, { ...draftOf(c, picks), choice: 'same', rows, also: ownRows(c) }) : itemsOf(c, null)))
  }
  // a value on a row no song here owns (a version the LNV has): the DSP's when one of its recordings holds it, else typed
  const recsOf = (row: number) => d.cases.flatMap((c) => [...(c.lnv.some((r) => r.row === row) ? c.muso : []), ...(c.in_lnv ?? []).filter((v) => v.row === row).map((v) => v.muso)])
  const lnvOf = (row: number) => d.cases.flatMap((c) => [...c.lnv, ...(c.in_lnv ?? []).map((v) => v.lnv)]).find((r) => r.row === row)
  Object.entries(p.picks).forEach(([k, v]) => { if (!handled.has(k)) out.push(v == null ? { key: k, choice: null } : pickItem(k, v, recsOf(Number(k.split(':')[1])), lnvOf(Number(k.split(':')[1])))) })
  const vers = new Map(d.cases.flatMap((c) => c.in_lnv ?? []).map((v) => [v.key, v.row]))
  Object.entries(p.vers).forEach(([k, v]) => out.push(v ? { key: k, choice: 'same', data: { rows: vers.has(k) ? [vers.get(k)!] : [] } } : { key: k, choice: null }))
  // an other version goes with its kind (Lofi, Remix …); a kind changed by itself saves its section again with it
  const kindOf = (k: string) => { const t = kindNow(d, p, k); return t ? { type: t } : {} }
  Object.entries(p.cls ?? {}).forEach(([k, v]) => out.push(v ? { key: k, choice: v, data: { at: p.at?.[k] ?? d.class_at?.[k] ?? Date.now(), ...(v === 'version' ? kindOf(k) : {}) } } : { key: k, choice: null }))
  Object.keys(p.vtype ?? {}).forEach((k) => {
    if (!(k in (p.cls ?? {})) && savedClass(d.classes?.[k]) === 'version') out.push({ key: k, choice: 'version', data: { at: d.class_at?.[k] ?? Date.now(), ...kindOf(k) } })
  })
  Object.entries(p.titles).forEach(([id, t]) => out.push(t ? { key: `title:${id}`, choice: t.mode, data: { value: t.value } } : { key: `title:${id}`, choice: null }))
  // v2.5.6: a recording's Language, Type of Work, Work type (its new row's): picked, or back to the Original's
  Object.entries(p.tags ?? {}).forEach(([k, v]) => out.push(v != null ? { key: k, choice: 'set', data: { value: v } } : { key: k, choice: null }))
  return out
}

/** The save state at the top of the step: what waits in the queue, and the button that saves it at once. */
export function SaveBar({ count, busy, flush }: { count: number; busy: boolean; flush: () => void }) {
  return (
    <div className={`sv ${count ? 'wait' : busy ? 'busy' : 'ok'}`} aria-live="polite">
      {busy ? <><span className="spinner small-dark" />Saving…</>
        : count ? <><span className="sv-dot" />
          <button type="button" className="btn sm primary" onClick={flush} title={`${n(count)} change${count > 1 ? 's' : ''} not saved yet – they save by themselves in a moment, or now with this button`}>Save {n(count)} change{count > 1 ? 's' : ''}</button></>
          : <><Check size={15} />All saved</>}
    </div>
  )
}

/* ---------- one family on screen ---------- */

/** What the downloaded LNV does with a match in each section – said where it is moved. */
const CLASS_EFFECT: Record<MatchClass, string> = {
  exact: 'The first match put in Original is the song’s row in the downloaded LNV; every one put there after it is merged into that row – its title goes into the Alternative work name (a | between titles), its ISRC into the ISRC cell. One row, never two.',
  version: 'It gets a row of its own in the downloaded LNV, right under the Original, with the main version’s title beside it – an LNV row stays a row, a recording beside no LNV row gets a new row.',
  deleted: 'It leaves the downloaded LNV: the LNV row is left out of the file and its recording gets no row. Put back brings it back to check.',
  not_ours: 'Not the client’s song: it leaves the client’s LNV and goes onto the download’s “Not our client” sheet – a row each. Put back brings it back to check.',
}
/** A section's three buttons, said shortly. */
const CLASS_BTN: Record<MatchClass, string> = { exact: 'Original', version: 'Other version', not_ours: 'Not our client', deleted: 'Delete' }

/** One column of a section's table: the main version, the exact match's one row (merged), an LNV row, a recording of
 *  the song (beside its LNV row, or beside none), a match turned down. */
/** v2.5.9: an Original's alternates, worked out from every row and recording merged into it. */
type Alts = { title?: string; film?: string }
type Col =
  | { kind: 'merged'; key: string; g: Group; at: number }
  | { kind: 'lnv'; key: string; g: Group; at: number }
  | { kind: 'muso'; key: string; r: CaseRecord; rows: number[]; solo?: Solo; at: number }
  | { kind: 'out'; key: string; o: Out; at: number }
  /** v2.5.17: a song typed by a reviewer, put in Original or Other version */
  | { kind: 'typed'; key: string; t: TypedSong; at: number }
/** v3.9.0: a song's versions and how details are pasted into them – what the album's Copy details and Bulk edit work with,
 *  so that a value goes in exactly as from the song's own screen. */
export type SongCopy = {
  id: string; title: string; cols: CopyCol[]
  /** why these values cannot go in ('' – they can): asked before anything changes */
  problem: (todo: PasteTodo[]) => string
  /** puts the values into the queue; items: what is saved with it · typed: the songs typed by a reviewer, saved one by one */
  paste: (todo: PasteTodo[], from: string) => { items: CleanDecisionIn[]; typed: (() => Promise<boolean>)[] }
}
export type PasteTodo = { key: string; values: Record<string, string[]> }
/** The tables of the song screen: the matches to check (against the main version), Original, Other version. */
type Kind = 'todo' | 'exact' | 'version'

export function FamilyView({ f, d, p, set, pos, total, prev, next, wideBtn, targets, commit, toast, families, loose, gone = [], act, showUndo, updated, completed = false, leaveGuard, skipped, embed, probe, byAlbum = false }: {
  f: Family; d: Step1; p: Pending; set: (fn: (p: Pending) => Pending) => void
  pos: number; total: number; prev: () => void; next: () => void; wideBtn: ReactNode
  targets: Target[]
  /** save the queue now, with these decisions after it */
  commit: (items: CleanDecisionIn[]) => Promise<boolean>
  toast: (text: string, tone?: 'good' | 'bad') => void
  /** the other song names and the songs not in the LNV: what "Add a song" offers */
  families: Family[]; loose: ReviewCase[]
  /** v2.5.14: the songs sent to a new row and the deleted ones – "Add a song" offers them too */
  gone?: ReviewCase[]
  /** a save of another kind, then the step again */
  act: (work: () => Promise<unknown>) => Promise<boolean>
  showUndo: (song: string) => void
  /** when a change to this song was last saved */
  updated?: string
  /** marked completed after its preview in the LNV */
  completed?: boolean
  /** v2.3.0: asked before another song opens – true: it waits (the preview is open again, to save the song first) */
  leaveGuard?: { current: ((go: () => void) => boolean) | null }
  /** songs left without saving on purpose: not asked again while the page is open */
  skipped?: Set<string>
  /** v3.9.0: one of the songs of an album on one page – its number in front of its name, no position nor arrows */
  embed?: { no: ReactNode; copy?: () => void }
  /** v3.9.0: nothing on screen – only tells how details are pasted into this song */
  probe?: (x: SongCopy) => void
  /** v3.9.0: "Album wise" – the songs to link to are picked album first */
  byAlbum?: boolean
}) {
  const source = d.source
  const root = useRef<HTMLDivElement>(null)
  /** To a section of this very song (an album has the same sections for each of its songs). */
  const jump = (id: string, e?: ReactMouseEvent) => { e?.preventDefault(); root.current?.querySelector(`#${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const [opened, setOpened] = useState<number | null>(null)   // the recording whose details are open (index in f.recs)
  const [openedRow, setOpenedRow] = useState<number | null>(null)
  const [mapping, setMapping] = useState<{ c: ReviewCase; rec: CaseRecord; recs: CaseRecord[]; t?: TypedSong } | null>(null)
  const [busy, setBusy] = useState(false)
  // the main version's details, folded to one line by default: every table has it in its first column
  const [mainOpen, setMainOpen] = useStored('mrm-main-open-v22', false)
  // the sections' explanations: one line each by default – (i) shows them
  const [secHelp, setSecHelp] = useStored('mrm-sec-help', false)
  // v2.2: "What the Original keeps" – asked once the first match is put in Original
  const [keeping, setKeeping] = useState(false)
  const [deleting, setDeleting] = useState<ReviewCase[] | null>(null)   // "Delete" waits for a yes
  const [adding, setAdding] = useState<{ edit?: TypedSong } | null>(null)   // "Add a song" is open
  // a match moved to another section (or unchecked) waits for a yes
  const [moving, setMoving] = useState<{ g?: Group; x?: Solo; to: MatchClass | null } | null>(null)
  // v2.2.1: put in Other version – first what kind of version it is (or its kind changed): the popup
  const [kindAsk, setKindAsk] = useState<{ g?: Group; x?: Solo; t?: TypedSong; auto: string; now: string | null; change?: boolean } | null>(null)
  // v3.6.0: "Create new metadata" – the ISRC picked and the cell it is in; the ISRCs of this song made songs of their own
  const [splitting, setSplitting] = useState<{ src: SplitSrc; isrc: string; edit?: TypedSong } | null>(null)
  const moved = movedIsrcs(f.typed)
  /** The ISRCs of v that left a cell: it was the one they were taken from, or never had them by itself. */
  const leftFrom = (v: string[], own: string[], from: (s: Split) => boolean) => !moved.size ? [] : v.filter((x) =>
    f.typed.some((t) => t.data.split?.isrc === x && (from(t.data.split) || !own.includes(x))))
  const leftRow = (g: Group, v: string[]) => leftFrom(v, list(g.lnv.fields.ISRC), (s) => s.kind === 'lnv' && s.rows.some((r) => g.rows.includes(r)))
  const leftRec = (r: CaseRecord, v: string[]) => leftFrom(v, rawOf(r, 'ISRC'), (s) => s.kind === 'muso' && s.id === r.id)
  /** An ISRC cell's value typed or put back (null), without the ones that left it – said when one was asked for. */
  const without = (given: string[] | null, raw: string[], out: string[]) => {
    if (!out.length) return given
    if (given) toast(`${out.join(', ')}: a song of its own now – remove that song and it is back here`, 'bad')
    return (given ?? raw).filter((x) => !out.includes(x))
  }
  const kinds = useKinds(d.version_kinds)
  // v2.5.14: "Also a version of…" – the match whose linked songs are being picked
  const [linking, setLinking] = useState<{ keys: string[]; what: string; g?: Group; x?: Solo; own: string | null } | null>(null)
  // a Muso value corrected on a recording that stands beside an LNV row: the same change on that row too?
  const [syncing, setSyncing] = useState<{ r: CaseRecord; fl: string; v: string[]; gs: Group[] } | null>(null)
  usePopup(!!syncing, () => setSyncing(null))
  const [previewing, setPreviewing] = useState(false)   // how the song looks in the LNV: the popup
  // v2.3.0: the song another click wants to open, while this one – checked through – waits to be saved to the LNV
  const [leaving, setLeaving] = useState<(() => void) | null>(null)
  const [axis, setAxis] = useAxis()   // the other versions: one table scrolled across (X, the default) or cards one below another (Y)
  // v3.3.0: "Match on" – the order of the matches in every table (and in Copy details): the ones sharing the field with
  // the main version first. Kept for the next song and visit.
  const [orderOn, setOrderOnState] = useState<FactFilter>(() => { try { const x = localStorage.getItem('mrm-match-order'); return isFactFilter(x) ? x : 'all' } catch { return 'all' } })
  const setOrderOn = (x: FactFilter) => { setOrderOnState(x); try { localStorage.setItem('mrm-match-order', x) } catch { /* private mode */ } }
  const acrossT = useAcross(`${f.id}:t`)   // the matches to check, against the main version: drag, ← →, the arrow buttons
  const across = useAcross(f.id)   // Original
  const acrossV = useAcross(`${f.id}:v:${axis}`, '.fx-col', axis === 'x')   // the other versions, Muso and LNV side by side
  useKeys(embed || probe ? {} : { arrowdown: next, j: next, arrowup: prev, k: prev })

  const cards = groupsIn(f)
  const entries = cards.flatMap((g) => g.entries)
  const rows = [...new Set(cards.flatMap((g) => g.rows))].sort((a, b) => a - b)   // the LNV row popup's ← →, in row order
  const openRec = (r: CaseRecord) => { const i = f.recs.findIndex((x) => x.id === r.id); if (i >= 0) setOpened(i) }
  const main = f.main
  const plainMain = plainness(main) < 2
  const rowsLabel = (g: Group) => `LNV row${g.rows.length > 1 ? 's' : ''} ${g.rows.join(', ')}`
  const solos = f.solos ?? []
  const solosIn = (k: MatchClass | null) => solos.filter((x) => x.cls === k)

  // ---- titles: one line per recording that goes into the LNV
  const { lines, mainLine, modeOf, finalOf } = titleModel(f, d, p)
  /** One title for every recording on a card: its rows get the same title. */
  const chooseTitle = (ls: Line[], mode: TitleMode, text?: string) => set((q) => {
    const saved = (id: number) => d.titles?.[String(id)] ?? null
    let titles = q.titles
    ls.forEach((l) => {
      const v = finalOf(l, mode, text)
      titles = put(titles, String(l.id), mode === l.def && mode !== 'custom' ? null : { mode, value: v }, saved(l.id))
      // a new main title goes to every recording that follows the main version
      if (l.id === mainLine.id) lines.forEach((x) => { if (x.id !== l.id && modeOf(x) === 'main') titles = put(titles, String(x.id), { mode: 'main', value: v }, saved(x.id)) })
    })
    return { ...q, titles }
  })
  // v2.3.3: a title is chosen for an LNV row by itself – a recording can stand beside several rows of the song (its own
  // rows), and a title typed for one of them must not become the others' ("pick:<row>:Title"). The Original's row keeps
  // the recording's title (its other versions follow it), a typed one on it set aside.
  const rowPickOf = (g: Group, fl: string) => { const k = pickKey(g.rows[0], fl); const v = k in p.picks ? p.picks[k] : d.picks[k]; return v == null ? null : Array.isArray(v) ? v : [v] }
  /** The title typed (or chosen) for this LNV row alone – null: none, the recording's title stands. */
  const rowTitle = (g: Group) => { const v = rowPickOf(g, 'Title'); return v && v.length ? v.join(', ') : null }
  const rowLine = (g: Group) => g.trs.flatMap((r) => (r.id != null && lines.get(r.id)) || [])[0]
  const titleFinal = (g: Group) => {
    const own = rowTitle(g)
    if (own) return own
    const l = rowLine(g)
    if (!l) return value(g.lnv.fields.Title)
    // "Keep the LNV's title": each row its own – not the first row's
    return modeOf(l) === 'lnv' ? value(g.lnv.fields.Title) || finalOf(l) : finalOf(l)
  }
  /** A title chosen on one LNV row: written for that row only (its own LNV title, the recording's, the main version's,
   *  or typed). sync: the Original's row – the recording's title changes (its versions follow), a typed one on the row
   *  goes. */
  const chooseRowTitle = (g: Group, ls: Line[], m: TitleMode, t?: string, sync = false) => {
    const l = ls[0]
    if (sync) {
      if (rowPickOf(g, 'Title')) set((q) => { let out = q; g.rows.forEach((row) => { const k = pickKey(row, 'Title'); out = { ...out, picks: put(out.picks, k, null, d.picks[k] ?? null) } }); return out })
      chooseTitle(ls, m, t)
      return
    }
    const own = value(g.lnv.fields.Title)
    const v = m === 'custom' ? t : m === 'lnv' ? own : m === 'muso' ? l.muso : m === 'main' ? finalOf(mainLine) : t
    // the LNV's own title, with nothing chosen for the recording: nothing to keep for the row
    choosePick(g, 'Title', m === 'lnv' && modeOf(l) === 'lnv' ? null : v ? [v] : null)
  }
  const titlePick = (ids: (number | undefined)[], map: () => void, others: string[] = [], g?: Group, sync = false) => {
    const ls = ids.flatMap((id) => (id != null && lines.get(id)) || [])
    const l = ls[0]
    if (!l) return null
    if (!g) return <TitlePick key={`${l.id}-${modeOf(l)}`} line={l} mode={modeOf(l)} final={finalOf(l)} isMain={ls.some((x) => x.id === mainLine.id)}
      mainTitle={finalOf(mainLine)} source={source} choose={(m, t) => chooseTitle(ls, m, t)} map={map} others={others} />
    const line = { ...l, lnv: value(g.lnv.fields.Title) || undefined }
    const own = rowTitle(g), final = titleFinal(g)
    const isMain = ls.some((x) => x.id === mainLine.id)
    const mode: TitleMode = own ? (own === line.lnv ? 'lnv' : own === l.muso ? 'muso' : !isMain && own === finalOf(mainLine) ? 'main' : 'custom')
      : modeOf(l) === 'lnv' ? 'lnv' : modeOf(l)
    return <TitlePick key={`${l.id}-${g.key}-${mode}-${final}`} line={line} mode={mode} final={final} isMain={isMain}
      mainTitle={finalOf(mainLine)} source={source} choose={(m, t) => chooseRowTitle(g, ls, m, t, sync)} map={map} others={others} />
  }

  // ---- Original: ONE row in the LNV – the first LNV row put there, the others merged into it
  const keepG = f.exact[0]
  const mergedRows = f.exact.slice(1).map((g) => g.lnv)
  const merged: Group | null = keepG ? { ...keepG, entries: f.exact.flatMap((g) => g.entries),
    recs: uniq([main, ...f.exact.flatMap((g) => g.recs), ...solosIn('exact').map((x) => x.r)]), trs: keepG.trs } : null
  /** The titles the exact match's one row can take besides its own: the other rows' and recordings'. */
  const exactTitles = merged ? [...new Set([...mergedRows.map((r) => value(r.fields.Title)), ...merged.recs.map((r) => value(r.fields.Title))].filter(Boolean))] : []
  // the rows that leave the file for it: every one put in Original after the first
  const goneG = f.exact.slice(1)
  const mergedAlt = keepG ? autoAlternative(titleFinal(keepG), keepG.lnv,
    uniq([...keepG.trs, ...keepG.recs, ...goneG.flatMap((g) => g.recs), ...solosIn('exact').map((x) => x.r)]), goneG.map((g) => g.lnv)) : ''

  // ---- values: where Muso and the LNV row differ, the one the LNV keeps – on every row of the card
  const pickOf = (k: string) => (k in p.picks ? p.picks[k] ?? undefined : d.picks[k])
  /** A field's choices on a card – the alternative work name follows the title chosen, the Alternate Film / album
   *  (v2.5.9) the film / album kept. alt: the Original's, worked out from every row and recording merged into it.
   *  original: the Original's one row (it keeps every link). */
  const choicesOf = (g: Group, fl: string, others: CaseRecord[] = [], alt?: Alts, original = false): Choices => fieldChoices(fl, g, pickOf(pickKey(g.rows[0], fl)), source,
    fl === 'Alternate title' ? alt?.title ?? autoAlternative(titleFinal(g), g.lnv, g.trs, others)
      : fl === ALT_FILM ? alt?.film ?? autoAltFilm(choicesOf(g, 'Film / album').now[0] ?? '', g.lnv, filmsOf(g.lnv, uniq([...g.trs, ...g.recs]))) : undefined, others, original)
  // v2.5.9: the Original's: its LNV row's own and the film / album names of the rows and recordings merged into it
  const mergedAlts: Alts = { title: mergedAlt, film: keepG && merged ? autoAltFilm(choicesOf(merged, 'Film / album', mergedRows, undefined, true).now[0] ?? '', keepG.lnv,
    [...f.exact.flatMap((g) => filmsOf(g.lnv, uniq([...g.trs, ...g.recs]))), ...solosIn('exact').map((x) => value(x.r.fields['Film / album']))]) : '' }
  const choosePick = (g: Group, fl: string, given: string[] | null) => {
    // v3.6.0: an ISRC made a song of its own does not come back to the row ("Put back" and "All ISRCs" too)
    const own = list(g.lnv.fields.ISRC), v = fl === 'ISRC' ? without(given, own, leftRow(g, given ?? own)) : given
    set((q) => {
      let out: Pending = q
      g.rows.forEach((row) => { const k = pickKey(row, fl); out = { ...out, picks: put(out.picks, k, v ? (v.length === 1 ? v[0] : v) : null, d.picks[k] ?? null) } })
      if (v && !gTicked(out, g)) out = tickGroup(out, g, true, d.picks)   // a value kept from it: it is the same song
      return out
    })
  }

  // ---- the DSP's own data corrected: saved at once, with the queue; titles that follow it are carried along
  const saveEdit = async (r: CaseRecord, fl: string, v: string[] | null) => {
    const items: CleanDecisionIn[] = [editItem(r, fl, v)]
    if (fl === 'Title' && r.id === mainLine.id && modeOf(mainLine) === 'muso') {
      const t = (v ?? rawOf(r, fl)).join(', ')
      lines.forEach((x) => { if (x.id !== mainLine.id && modeOf(x) === 'main') items.push({ key: `title:${x.id}`, choice: 'main', data: { value: t } }) })
    }
    setBusy(true)
    const ok = await commit(items)
    setBusy(false)
    if (ok) toast(v == null ? `${labelOf(fl)}: back to the ${source} file’s value` : `${source} ${labelOf(fl).toLowerCase()} corrected`, 'good')
    return ok
  }
  /** The LNV rows a recording stands beside in Other version: a change to it is offered to them too. */
  const pairedOf = (r: CaseRecord) => r.id == null || r.id === main.id ? [] : f.version.filter((g) => g.recs.some((x) => x.id === r.id))
  /** v3.7.0: a name corrected on a recording – the LNV rows it stands beside, in To check and Original too, that would keep
   *  another name (the IPI / CAE list's): what the reviewer typed is offered to them. A row blank there takes it by itself. */
  const namedOf = (r: CaseRecord, fl: string, v: string[]) => r.id == null || !PEOPLE.has(fl) ? []
    : [...f.todo, ...(keepG ? [keepG] : []), ...f.version].filter((g) => {
      const at = g.key === keepG?.key ? merged! : g
      if (!(g.key === keepG?.key && r.id === main.id) && !g.recs.some((x) => x.id === r.id)) return false
      const blank = !list(g.lnv.fields[fl]).length && pickOf(pickKey(g.rows[0], fl)) == null && at.recs[0]?.id === r.id
      return !blank && !same(g.cls ? choicesOf(at, fl).now : lnvNow(g, fl).v, v)
    })
  const editing: MusoEditing = {
    source, busy,
    save: (r, fl, given) => {
      const v = fl === 'ISRC' ? without(given, rawOf(r, fl), leftRec(r, given ?? rawOf(r, fl))) : given   // v3.6.0
      const gs = v == null || fl === 'Link' ? [] : PEOPLE.has(fl) ? namedOf(r, fl, v) : pairedOf(r)
      if (gs.length) setSyncing({ r, fl, v: v!, gs })
      else void saveEdit(r, fl, v)
    },
  }
  /** The correction made on the LNV rows too: each keeps the same value, and is checked – one row in the LNV, never two. */
  const syncBoth = async (s: NonNullable<typeof syncing>) => {
    setSyncing(null)
    set((q) => s.gs.reduce((acc, g) => {
      let out = acc
      if (s.fl === 'Title') {
        const ls = g.trs.flatMap((r) => (r.id != null && lines.get(r.id)) || [])
        const saved = (id: number) => d.titles?.[String(id)] ?? null
        ls.forEach((l) => { out = { ...out, titles: put(out.titles, String(l.id), { mode: 'custom', value: s.v.join(', ') }, saved(l.id)) } })
      } else g.rows.forEach((row) => { const k = pickKey(row, s.fl); out = { ...out, picks: put(out.picks, k, s.v.length === 1 ? s.v[0] : s.v, d.picks[k] ?? null) } })
      if (g.cls !== 'version') return gTicked(out, g) ? out : tickGroup(out, g, true, d.picks)   // (v3.7.0: it stays where it is)
      return kindOnMove(chooseClass(out, d, g, 'version'), kindKeys(g), groupKind(g))
    }, q))
    await new Promise((r) => window.setTimeout(r, 0))   // v3.7.0: (the rows' values are in the queue: saved with the correction, at once)
    const ok = await saveEdit(s.r, s.fl, s.v)
    if (ok) toast(`${labelOf(s.fl)} changed on ${source} and on ${s.gs.map(rowsLabel).join(', ')} – one row in the LNV`, 'good')
  }

  // ---- v2.2: the kind of version of a match in Other version – picked from its title, changed in its dropdown
  const kindAuto = (titles: (string | undefined)[], tag?: string | null) => versionKindOf(titles, tag)
  const groupKind = (g: Group) => kindAuto([value(g.recs[0]?.fields.Title), value(g.lnv.fields.Title)], g.recs[0]?.version)
  const soloKind = (x: Solo) => kindAuto([value(x.r.fields.Title)], x.r.version)
  const kindKeys = (g: Group) => g.rows.map(rowClassKey)
  const kindSaved = (keys: string[], q: Pending = p) => keys.map((k) => kindNow(d, q, k)).find(Boolean) ?? null
  /** A kind into the queue for these matches – null: none (the title's kind is shown). */
  const withKind = (q: Pending, keys: string[], kind: string | null): Pending =>
    ({ ...q, vtype: keys.reduce((m, k) => put(m, k, kind, d.class_type?.[k] ?? null), q.vtype ?? {}) })
  /** Put in Other version: it takes the kind its title says, unless it has one. */
  const kindOnMove = (q: Pending, keys: string[], auto: string) => kindSaved(keys, q) ? q : withKind(q, keys, auto)
  const kindPick = (keys: string[], auto: string, ask: () => void) => {
    const now = kindSaved(keys) ?? auto
    return (
      <div className="vk">
        <span className="vk-label">Version</span>
        <Dropdown className="vk-dd" label="What kind of version" value={now} menuWidth={250} onChange={(v) => { if (v === ADD_KIND) ask(); else set((q) => withKind(q, keys, v)) }}
          title="What kind of version it is – picked from its title; change it when it is another kind. It goes into the LNV’s Track version column (Checked as on its MRM details sheet)"
          shown={<>{now}{!kindSaved(keys) && <small className="vk-auto">from the title</small>}</>}
          options={[...kindsWith(now).map((k) => ({ value: k, label: k, ...(k === auto ? { hint: 'What its title says' } : !(VERSION_KINDS as readonly string[]).includes(k) ? { hint: 'Added by a reviewer' } : {}) })),
            { value: ADD_KIND, label: <span className="vk-add"><Plus size={13} />Add a kind…</span>, hint: 'A kind the list lacks – added for every user', sep: true }]} />
      </div>
    )
  }
  /** The kinds offered, with the one a match has even if the list lost it. */
  const kindsWith = (now: string | null) => (now && !kinds.includes(now) ? [...kinds, now] : kinds)
  const groupKindPick = (g: Group) => kindPick(kindKeys(g), groupKind(g), () => setKindAsk({ g, auto: groupKind(g), now: kindSaved(kindKeys(g)), change: true }))
  const soloKindPick = (x: Solo) => kindPick([x.key], soloKind(x), () => setKindAsk({ x, auto: soloKind(x), now: kindSaved([x.key]), change: true }))

  // ---- v2.5.17: the songs typed by a reviewer – in Original (merged into the song's row) or Other version (a row of
  // their own, of a kind). One song: moved, its kind changed, edited or linked here, or in "Added by you" – both show it
  const { clientId } = useClient()
  const typedSave = async (t: TypedSong, patch: Partial<TypedData>, text: string, also: { key: string; title: string }[] = []) => {
    setBusy(true)
    const ok = await commit([]) && await act(() => api.saveSong(clientId, { ...t.data, ...patch }, { songs: [{ key: f.id, title: f.title }, ...also], text }, t.key, d.rev))
    setBusy(false)
    if (ok) toast(text, 'good')
    return ok
  }
  const typedRemove = async (t: TypedSong) => {
    setBusy(true)
    const ok = await commit([{ key: t.key, choice: null }])
    setBusy(false)
    if (ok) toast(t.data.split ? `“${t.data.title}” is removed – ${t.data.split.isrc} is back where it was` : `“${t.data.title}” is removed – Undo brings it back`, 'good')
  }
  const typedAuto = (t: TypedSong) => versionKindOf([t.data.title])
  /** Its kind of version: the dropdown – saved at once. */
  const typedKindPick = (t: TypedSong) => {
    const now = typedKind(t), auto = typedAuto(t)
    return (
      <div className="vk">
        <span className="vk-label">Version</span>
        <Dropdown className="vk-dd" label="What kind of version" value={now} menuWidth={250}
          onChange={(v) => { if (v === ADD_KIND) setKindAsk({ t, auto, now: t.data.kind || null, change: true }); else if (v !== now || !t.data.kind) void typedSave(t, { place: 'version', kind: v }, `“${t.data.title}”: Version ${v}`) }}
          title="What kind of version it is – its new row’s Track version in the LNV"
          shown={<>{now}{!t.data.kind && <small className="vk-auto">from the title</small>}</>}
          options={[...kindsWith(now).map((k) => ({ value: k, label: k, ...(k === auto ? { hint: 'What its title says' } : !(VERSION_KINDS as readonly string[]).includes(k) ? { hint: 'Added by a reviewer' } : {}) })),
            { value: ADD_KIND, label: <span className="vk-add"><Plus size={13} />Add a kind…</span>, hint: 'A kind the list lacks – added for every user', sep: true }]} />
      </div>
    )
  }
  /** Original · Other version: where it goes (Other version asks its kind first). Remove takes it away. */
  const typedBtns = (t: TypedSong) => {
    const at = typedPlace(t)
    return (
      <div className="cls-btns" role="group" aria-label={`Where “${t.data.title}” goes`}>
        {(['exact', 'version'] as const).map((k) => {
          const on = (k === 'exact' ? 'original' : k) === at
          return (
            <button key={k} type="button" className={`cls-btn ${k} ${on ? 'on' : ''}`} aria-pressed={on} disabled={busy || on}
              title={on ? `In ${CLASS_NAME[k]}` : TYPED_EFFECT[k]}
              onClick={() => k === 'version' ? setKindAsk({ t, auto: typedAuto(t), now: t.data.kind || null })
                : void typedSave(t, { place: 'original', kind: '' }, t.data.split ? `“${t.data.title}” is a song of its own – a new row` : `“${t.data.title}” is in Original – merged into the song’s row`)}>
              {on ? <CircleCheck size={14} /> : <ArrowRight size={14} />}{CLASS_BTN[k]}</button>)
        })}
        {/* v3.6.0: made from one ISRC – it can leave the LNV too */}
        {t.data.split && ([['not_ours', 'Not our client', Ban], ['deleted', 'Delete', Trash2], ['check', 'Check details later', Clock]] as const).map(([k, label, Icon]) => (
          <button key={k} type="button" className={`cls-btn ${k === 'check' ? '' : 'deleted'} ${at === k ? 'on' : ''}`} aria-pressed={at === k} disabled={busy || at === k}
            onClick={() => void typedSave(t, { place: k }, `“${t.data.title}”: ${label}`)}><Icon size={14} />{label}</button>))}
        {/* v3.10.0: as on a match. (One made from an ISRC stays with the row the ISRC was taken from) */}
        {at === 'version' && typedLink(t, 'pill')}
        {!t.data.split && f.cases.length > 0 && mapBtn(() => setMapping({ c: homeOf(f) ?? f.cases[0], rec: t.record, recs: [t.record], t }))}
      </div>
    )
  }
  /** What becomes of it in the LNV, said shortly. */
  const typedNote = (t: TypedSong) => typedPlace(t) === 'check' ? `Made from ISRC ${t.data.split?.isrc ?? ''} – check its details, then say where it goes. Until then: a row in the LNV, not checked`
    : typedPlace(t) === 'not_ours' ? 'No row in the LNV – on the “Not our client” sheet' : typedPlace(t) === 'deleted' ? 'No row in the LNV'
    : t.data.split && typedPlace(t) === 'original' ? 'A song of its own – a new row in the LNV'
    : typedPlace(t) === 'version' ? 'A row of its own in the LNV, under the Original – checked'
    : keepG ? `Merged into LNV row ${keepG.rows[0]} – its title in the Alternative work name, its ISRC in the ISRC cell`
      : leadSolo ? `Merged into the Original’s new row (“${value(leadSolo.r.fields.Title)}”)` : 'The song’s row – a new row in the LNV'
  const typedLink = (t: TypedSong, btn: 'pill' | 'none' = 'none') => linkCtl([typedLinkKey(t)], `“${t.data.title}” (added by ${typedBy(t)})`, {}, mainTitleNow, btn)
  /** v3.10.0: a typed song put under another song instead – an Other version there. */
  const typedMove = (t: TypedSong, to: Target) => {
    const there = families.find((x) => x.cases.some((c) => c.id === to.c.id)), song = to.c.joined?.to ?? to.c.answer.song
    if (!song) { toast(`“${to.title}” cannot take it – pick another song`, 'bad'); return Promise.resolve(false) }
    return typedSave(t, { to: song, to_title: to.title, place: 'version', kind: t.data.kind || typedAuto(t) }, `“${t.data.title}” now belongs to “${to.title}”`, there && there.id !== f.id ? [{ key: there.id, title: there.title }] : [])
  }
  const typedOpenEdit = (t: TypedSong) => t.data.split ? setSplitting({ src: t.data.split, isrc: t.data.split.isrc, edit: t }) : setAdding({ edit: t })
  const typedActs = (t: TypedSong) => (
    <div className="fx-acts ty-acts">
      <button type="button" className="btn sm" disabled={busy} onClick={() => typedOpenEdit(t)} title="Correct what was typed – it changes here and in Added by you"><Pencil size={13} />Edit</button>
      <button type="button" className="btn sm danger" disabled={busy} onClick={() => void typedRemove(t)} title={t.data.split ? `Take it away – ISRC ${t.data.split.isrc} goes back where it was` : 'Take the typed song away – Undo brings it back'}><Trash2 size={13} />Remove</button>
    </div>
  )
  /** One of its fields as typed. */
  const typedValue = (t: TypedSong, fl: string) => typedField(t.data, fl)
  /** Its pencil in the table: one field changed – the song changes here and in Added by you (the form's rules). */
  const typedEdit = (t: TypedSong, fl: string, v: string[]) => {
    const next = typedPatch(t.data, fl, v), wrong = typedPatchProblem(next)
    if (wrong) return toast(wrong, 'bad')
    void typedSave(t, next, `“${next.title}” (added by ${typedBy(t)}): ${labelOf(fl).toLowerCase()} ${v.length ? `is ${typedText(fl, v)}` : 'left blank'}`)
  }
  /** A field and its pencil – in the table and on its card in Added by you. */
  const typedPen = (t: TypedSong, fl: string) => {
    const v = typedValue(t, fl)
    return <TypedValue key={`${t.key}-${fl}-${v.join('|')}`} fl={fl} now={v} busy={busy} save={(x) => typedEdit(t, fl, x)} />
  }
  /** Its Language, Type of Work or Work type – from the list, like an LNV row's. */
  const typedTagPick = (t: TypedSong, fl: SongTag) => {
    const now = typedValue(t, fl)[0] ?? ''
    return <TagPick key={`${t.key}-${fl}-${now}`} field={fl} values={lists[fl]} now={now} def="" from="Typed" picked={false} add={addTag(fl)}
      label={`${fl} of “${t.data.title}”`} pick={(x) => typedEdit(t, fl, x ? [x] : [])} />
  }

  // ---- v2.5.6: the song's details – Language, Type of Work, Work type, each picked from its list (a search box on top;
  // one the list lacks is added for every user). An LNV row has its own unless one is picked ("pick:<row>:<field>"); the
  // Original's – picked when it is put there – is the one every other version is compared with; a recording beside no
  // LNV row takes the Original's unless one is picked for it ("tag:m<recording id>:<field>")
  const lists = useSongLists(d.song_lists)
  const addTag = (fl: SongTag) => (name: string) => addSongValue(fl, name, lists[fl]).then(
    (v) => { toast(`“${v}” is in the ${TAG_WORD[fl]} list – for every user`, 'good'); return v },
    (e: unknown) => { toast((e as Error).message, 'bad'); throw e })
  /** An LNV row's value now: picked for it, else the LNV's own (def). */
  const groupTag = (g: Group, fl: SongTag) => {
    const def = value(g.lnv.fields[fl]), pk = pickOf(pickKey(g.rows[0], fl))
    const v = pk != null ? list(pk)[0] ?? '' : def
    return { v, def, picked: pk != null && tagKey(fl, lists[fl], v) !== tagKey(fl, lists[fl], def) }
  }
  const tagKeyOf = (r: CaseRecord, fl: SongTag) => `tag:m${r.id}:${fl}`
  const soloOwn = (r: CaseRecord, fl: SongTag): string | null => { const k = tagKeyOf(r, fl); return k in (p.tags ?? {}) ? p.tags![k] : d.tags?.[k] ?? null }
  const setSoloTag = (r: CaseRecord, fl: SongTag, v: string | null) => set((q) => ({ ...q, tags: put(q.tags ?? {}, tagKeyOf(r, fl), v, d.tags?.[tagKeyOf(r, fl)] ?? null) }))
  /** The Original's value: its LNV row's (or the one picked on it), or the one picked for the main version put there as a
   *  new row – null: no Original yet. */
  const origTag = (fl: SongTag): string | null => keepG ? groupTag(keepG, fl).v : leadSolo ? soloOwn(leadSolo.r, fl) ?? '' : null
  /** What a recording beside no LNV row gets unless one is picked for it: the Original's (else the main version's LNV row's). */
  const homeTag = (fl: SongTag) => origTag(fl) ?? (mainG ? groupTag(mainG, fl).v : '')
  const soloTag = (x: Solo, fl: SongTag) => {
    const own = soloOwn(x.r, fl)
    if (x.key === leadSolo?.key) return { v: own ?? '', def: '', picked: own != null }
    const def = homeTag(fl)
    return { v: own ?? def, def, picked: own != null && tagKey(fl, lists[fl], own) !== tagKey(fl, lists[fl], def) }
  }
  /** Differs from the Original's (yellow) – not the Original itself, nor a blank. */
  const tagDm = (fl: SongTag, v: string, isOrig = false) => !isOrig && origTag(fl) != null && tagsDiffer(fl, lists[fl], v, origTag(fl))
  const groupTagPick = (g: Group, fl: SongTag) => {
    const t = groupTag(g, fl)
    return <TagPick key={`${g.key}-${fl}-${t.v}`} field={fl} values={lists[fl]} now={t.v} def={t.def} from="LNV" picked={t.picked} add={addTag(fl)}
      label={`${fl} of ${rowsLabel(g)}`} pick={(v) => choosePick(g, fl, v == null ? null : v ? [v] : [])} />
  }
  const soloTagPick = (x: Solo, fl: SongTag) => {
    const t = soloTag(x, fl)
    return <TagPick key={`${x.key}-${fl}-${t.v}`} field={fl} values={lists[fl]} now={t.v} def={t.def} from="Original" picked={t.picked} add={addTag(fl)}
      label={`${fl} of “${value(x.r.fields.Title)}”`} pick={(v) => setSoloTag(x.r, fl, v)} />
  }
  const isTag = (fl: string): fl is SongTag => (SONG_TAGS as readonly string[]).includes(fl)

  // ---- v2.5.9: a new row's Alternate title and Alternate Film / album – a recording beside no LNV row put in Other
  // version, or in Original as the song's new row: what it gets by itself (the song's row: the titles and films of the
  // recordings merged into it), else typed or left blank for it ("tag:m<recording id>:<field>"; '' – blank)
  const altKeyOf = (r: CaseRecord, fl: string) => `tag:m${r.id}:${fl}`
  const altOwn = (r: CaseRecord, fl: string): string | undefined => { const k = altKeyOf(r, fl); const v = k in (p.tags ?? {}) ? p.tags![k] : d.tags?.[k]; return v ?? undefined }
  const setAlt = (r: CaseRecord, fl: string, v: string[] | null) =>
    set((q) => ({ ...q, tags: put(q.tags ?? {}, altKeyOf(r, fl), v == null ? null : v.join(' | '), d.tags?.[altKeyOf(r, fl)] ?? null) }))
  /** It gets a row of its own in the LNV. */
  const hasNewRow = (x: Solo) => x.cls === 'version' || (x.cls === 'exact' && x.key === leadSolo?.key)
  const soloAuto = (x: Solo, fl: string) => {
    if (x.key !== leadSolo?.key) return ''
    const rest = solosIn('exact').slice(1).map((y) => y.r)
    return fl === 'Alternate title' ? rest.map((r) => value(r.fields.Title)).filter(Boolean).join(' | ')
      : otherFilms(value(x.r.fields['Film / album']), ...rest.map((r) => value(r.fields['Film / album']))).join(' | ')
  }
  const soloAlt = (x: Solo, fl: string) => newRowChoices(fl, soloAuto(x, fl), altOwn(x.r, fl), source)
  /** v3.5.2: the names an alternate can take over – the song's own, and the one of what it is compared with (the Original,
   *  or the main version while there is none). g: the LNV row – the Original's own only gets a name it does not keep. */
  const altFrom = (fl: string, recs: CaseRecord[], fc: Choices, g?: Group): AltFrom[] => {
    if (!ALT_FIELDS.has(fl)) return []
    const kept = (k: string) => baseRow?.cells[k]?.v.join(', ') ?? ''
    if (g && g.key === keepG?.key) return altSources(fl, recs, null, fc, source, kept(fl === ALT_FILM ? 'Film / album' : 'Title'))
    const base = baseRow ? { tag: 'Original', title: kept('Title'), film: kept('Film / album') }
      : recs.some((r) => r.id === main.id) ? null : { tag: 'Main version', title: value(main.fields.Title), film: value(main.fields['Film / album']) }
    return altSources(fl, recs, base, fc, source)
  }
  const soloAltPick = (x: Solo, fl: string) => (
    <FieldChoice key={`${x.key}-${fl}-${altOwn(x.r, fl) ?? '-'}`} fl={fl} fc={soloAlt(x, fl)} from={altFrom(fl, [x.r], soloAlt(x, fl))} source={source} pick={(v) => setAlt(x.r, fl, v)} />)
  /** v2.5.14: the Alternate title / Alternate Film / album of any recording that gets (or may get) a row of its own:
   *  one beside no LNV row still to check, a song sent to a new row, a recording waiting for its song – typed or blank. */
  const recAlt = (r: CaseRecord, fl: string) => newRowChoices(fl, '', altOwn(r, fl), source)
  const recAltPick = (r: CaseRecord, fl: string) => (
    <FieldChoice key={`m${r.id}-${fl}-${altOwn(r, fl) ?? '-'}`} fl={fl} fc={recAlt(r, fl)} from={altFrom(fl, [r], recAlt(r, fl))} source={source} pick={(v) => setAlt(r, fl, v)} />)
  /** A recording put in Original after the first one: no row of its own – its title joins the Original's. */
  const mergedNote = <small className="muted fx-alt-merged">Merged into the Original – edit the Original’s</small>

  // ---- v2.5.14: a match that is also an other version of other songs (a medley, a mashup …): linked to each of them.
  // It stays where it is here; it shows as an Other version in each song linked; its Orginal Title names them all
  const vo = d.version_of ?? {}
  const mainTitleNow = keepG ? titleFinal(keepG) : finalOf(mainLine)
  // v2.5.15: the songs Not in the LNV and sent to a new row can be linked to as well (and linked from)
  const linkCases = linkCasesOf(loose, gone)
  const linkAll = linkTargets(families, linkCases)
  const linkedNow = (keys: string[]) => linkedTitles(linkedOf(vo, keys), linkAll)
  /** v3.3.0 btn: the link as one of the match's buttons (Where does it go?) – then only the songs linked are said here. */
  const linkCtl = (keys: string[], what: string, ref: { g?: Group; x?: Solo }, own: string | null, btn: 'text' | 'pill' | 'none' = 'text') => {
    const t = linkedNow(keys)
    if (btn === 'pill') return (
      <button type="button" className={`cls-btn act ${t.length ? 'on' : ''}`} disabled={busy} onClick={() => setLinking({ keys, what, ...ref, own })}
        title="It is a version of other songs as well (a medley, a mashup …): link it to each – it shows as an Other version there, and its Orginal Title names them all with | between">
        <Link2 size={14} />{t.length ? `Also a version of · ${t.length}` : 'Also a version of'}</button>)
    if (btn === 'none' && !t.length) return null
    return (
      <div className="vo">
        {t.length > 0 && <span className="vo-on" title={`Its Orginal Title in the LNV: ${originalTitle(own, t)}`}><Link2 size={12} />Also a version of {t.map((x, i) => <b key={i}>{x}</b>)}</span>}
        {btn === 'text' && <button type="button" className="rv-text-btn vo-btn" disabled={busy} onClick={() => setLinking({ keys, what, ...ref, own })}
          title="It is a version of other songs as well (a medley, a mashup …): link it to each – it shows as an Other version there, and its Orginal Title names them all with | between">
          <Link2 size={13} />{t.length ? 'Linked songs…' : 'Also a version of…'}</button>}
      </div>
    )
  }
  const groupLink = (g: Group, btn: 'text' | 'pill' | 'none' = 'text') => linkCtl(linkKeysOfGroup(g), `${rowsLabel(g)} – “${titleFinal(g)}”`, { g }, g.key === originalGroupOf(f)?.key ? null : mainTitleNow, btn)
  const recLink = (r: CaseRecord, x?: Solo, btn: 'text' | 'pill' | 'none' = 'text') => r.id == null ? null
    : linkCtl([linkKeyOfRec(r)], `“${value(r.fields.Title)}”`, { x }, !originalGroupOf(f) && x && (x.key === solosIn('exact')[0]?.key || x.key === f.mainSolo?.key) ? null : mainTitleNow, btn)
  const saveLinks = async (l: NonNullable<typeof linking>, picked: LinkTarget[]) => {
    setLinking(null)
    const songs = picked.map((x) => ({ key: x.key, title: x.title }))
    const text = songs.length ? `${l.what}: also a version of ${songs.map((x) => `“${x.title}”`).join(', ')}` : `${l.what}: no longer linked to other songs`
    const log = { group: `versionof:${l.keys[0]}`, songs: [{ key: f.id, title: f.title }, ...picked.map((x) => ({ key: x.id ?? x.key, title: x.title }))].slice(0, 6), text }
    // linked, it is an other version: one still to check goes to Other version (its kind from its title) – not the
    // song's own Original (own: null), which stays where the reviewer puts it
    if (songs.length && l.own != null && l.g && !l.g.cls) set((q) => kindOnMove(chooseClass(q, d, l.g!, 'version'), kindKeys(l.g!), groupKind(l.g!)))
    if (songs.length && l.own != null && l.x && !l.x.cls) set((q) => kindOnMove(chooseSoloClass(q, d, l.x!, 'version'), [l.x!.key], soloKind(l.x!)))
    setBusy(true)
    const ok = await commit(linkItems(l.keys, songs).map((x) => ({ ...x, log })))
    setBusy(false)
    if (ok) toast(songs.length ? `${l.what} is also an other version of ${songs.map((x) => `“${x.title}”`).join(', ')} – its Orginal Title names each, with | between` : `${l.what} is no longer linked to other songs`, 'good')
  }
  /** The other songs' matches linked to this one: Other versions of it too. */
  const linkedHere = linkedInto(f, families, vo, linkCases)
  const unlink = async (x: LinkedIn) => {
    const l = linkedOf(vo, x.keys)
    if (!l) return
    const rest = l.songs.map((k, i) => ({ key: k, title: l.titles[i] ?? '' })).filter((y) => y.key !== familyKey(f))
    setBusy(true)
    const ok = await commit(linkItems(x.keys, rest).map((it) => ({ ...it, log: { group: `versionof:${x.keys[0]}`, songs: [{ key: f.id, title: f.title }, { key: x.from.id, title: x.from.title }],
      text: `“${x.title}” (“${x.from.title}”) is no longer a version of “${f.title}”` } })))
    setBusy(false)
    if (ok) toast(`“${x.title}” is no longer linked to “${f.title}”`, 'good')
  }
  /** A linked match's Orginal Title: its own song's Original (unless it is that Original) and each song it is linked to. */
  const linkedOrig = (x: LinkedIn) => originalTitle(x.own ? null : x.from.title, linkedNow(x.keys))

  // ---- the sections: a match put in Original, Other version or Deleted – checked; moved again (after a yes)
  const exactRows = (gs: Group[]) => gs.flatMap((g) => g.rows).sort((a, b) => a - b)
  const where = (cls: MatchClass | null) => cls ? CLASS_NAME[cls] : 'To check'
  const move = (m: NonNullable<typeof moving> & { kind?: string }) => {
    setMoving(null)
    if (m.x) {
      set((q) => { const out = chooseSoloClass(q, d, m.x!, m.to); return m.to === 'version' ? (m.kind ? withKind(out, [m.x!.key], m.kind) : kindOnMove(out, [m.x!.key], soloKind(m.x!))) : out })
      toast(m.to ? `“${value(m.x.r.fields.Title)}” ${m.to === 'deleted' ? 'deleted – it gets no row in the LNV' : m.to === 'not_ours' ? 'is not our client’s – no row in the LNV, on the “Not our client” sheet' : `is in ${CLASS_NAME[m.to]} – checked`}` : `“${value(m.x.r.fields.Title)}” is to check again`, 'good')
      return
    }
    const g = m.g!
    set((q) => {
      let out = chooseClass(q, d, g, m.to)
      // the Original's one row is the first LNV row put there: when another one becomes the first, the values chosen go with it
      const before = keepG?.rows[0]
      const now = m.to === 'exact' ? (keepG ?? g).rows[0] : f.exact.filter((x) => x.key !== g.key)[0]?.rows[0]
      if (before != null && now != null && before !== now) PICKABLE.forEach((fl) => {
        const from = pickKey(before, fl), to = pickKey(now, fl)
        const v = from in out.picks ? out.picks[from] : d.picks[from]
        const has = to in out.picks ? out.picks[to] : d.picks[to]
        if (v != null && has == null) out = { ...out, picks: put(out.picks, to, v, d.picks[to] ?? null) }
      })
      return m.to === 'version' ? (m.kind ? withKind(out, kindKeys(g), m.kind) : kindOnMove(out, kindKeys(g), groupKind(g))) : out
    })
    const first = m.to === 'exact' && !keepG
    // the first one in Original is the song's row: before going on, what it keeps – Muso's or the LNV's, field by field
    if (first) setKeeping(true)
    toast(!m.to ? `${rowsLabel(g)} is to check again` : m.to === 'deleted' ? `${rowsLabel(g)} deleted – it leaves the LNV`
      : m.to === 'not_ours' ? `${rowsLabel(g)} is not our client’s – it leaves the LNV, onto the “Not our client” sheet`
      : m.to === 'exact' ? (first ? `${rowsLabel(g)} is the Original – the song’s row in the LNV` : `${rowsLabel(g)} is in Original – merged into LNV row ${keepG!.rows[0]}, its title in the Alternative work name`)
      : `${rowsLabel(g)} is an other version${m.kind ? ` · ${m.kind}` : ''} – a row of its own`, 'good')
  }
  /** The three buttons under a match – Original · Other version · Delete: its section is lit, the suggested one ringed.
   *  From To check a click puts it there at once (Delete asks first); moving it again, or back to check, asks first.
   *  v3.3.2: Not our client never asks – it goes out of the LNV at once (Put back brings it back). */
  // v3.3.0: Original · Other version · (New row to LNV · Also a version of · Map to another song) · Not our client · Delete –
  // every answer a button of its own, no "Not this song" fold any more
  const classBtns = (what: string, cls: MatchClass | null, def: MatchClass | null, pick: (to: MatchClass | null, ask: boolean) => void, mid?: ReactNode) => (
    <div className="cls-btns" role="group" aria-label={`Where ${what} goes`}>
      {CLASSES.map((k) => (
        <Fragment key={k}>
        {k === 'not_ours' && mid}
        <button type="button" className={`cls-btn ${k} ${cls === k ? 'on' : !cls && def === k ? 'now' : ''}`} aria-pressed={cls === k} disabled={busy}
          title={cls === k ? `In ${CLASS_NAME[k]} – click to check it again (back to To check)` : `${!cls && def === k ? 'Suggested – ' : ''}${CLASS_EFFECT[k]}`}
          onClick={() => (cls === k ? pick(null, true) : pick(k, k !== 'not_ours' && (!!cls || isOut(k))))}>
          {cls === k ? <CircleCheck size={14} /> : k === 'deleted' ? <Trash2 size={14} /> : k === 'not_ours' ? <Ban size={14} /> : !cls && def === k ? <Circle size={14} /> : <ArrowRight size={14} />}{CLASS_BTN[k]}</button>
        </Fragment>
      ))}
    </div>
  )
  // v2.2.1: Other version asks first what kind of version it is – the popup is the yes, also when it moves from elsewhere
  const groupBtns = (g: Group, full = false) => classBtns(rowsLabel(g), g.cls, g.def, (to, ask) => {
    if (to === 'version') setKindAsk({ g, auto: groupKind(g), now: kindSaved(kindKeys(g)) })
    else if (ask) setMoving({ g, to })
    else move({ g, to })
  }, full ? groupMid(g) : undefined)
  const soloBtns = (x: Solo, full = false) => classBtns(x.main ? 'the main version' : `“${value(x.r.fields.Title)}”`, x.cls, x.def, (to, ask) => {
    if (to === 'version') setKindAsk({ x, auto: soloKind(x), now: kindSaved([x.key]) })
    else if (ask) setMoving({ x, to })
    else move({ x, to })
  }, full && !isOut(x.cls) ? <>
    {!(x.cls === 'exact' && !hasNewRow(x)) && recLink(x.r, x, 'pill')}
    {/* v3.10.0: as on an LNV row's match */}
    {x.r.id != null && mapBtn(() => setMapping({ c: x.c, rec: x.r, recs: x.c.muso.filter((r) => r.in) }))}
  </> : undefined)
  const mapBtn = (go: () => void) => <button type="button" className="cls-btn act" disabled={busy} onClick={go} title="It is a version of another song in the LNV – map it there"><Link2 size={14} />Map to another song</button>
  /** v3.3.0: the answers that were behind "Not this song", as buttons of their own beside the sections – New row to LNV,
   *  Also a version of (not on the song's own Original row), Map to another song. */
  const groupMid = (g: Group) => {
    const rest = songsOf(g).some((c) => restOf(c, g).length), vers = g.entries.every((x) => x.v)
    return <>
      <button type="button" className="cls-btn act" disabled={busy} onClick={() => void newRow(g)}
        title={vers ? `A row of its own in the LNV – ${g.recs.length > 1 ? `these ${g.recs.length} recordings leave` : 'this version leaves'} ${rowsLabel(g)}`
          : rest ? 'Not this song – a new row in the LNV if no other match is it (only this match is answered; the others stay to check)'
          : 'Not this song – it goes into the LNV as a new row (listed under “New row”)'}><Plus size={14} />New row to LNV</button>
      {!isOut(g.cls) && g.cls !== 'exact' && groupLink(g, 'pill')}
      {mapBtn(() => mapCard(g))}
    </>
  }

  // ---- not a match: a row of its own, or onto another song – saved at once, with the queue. One answer never takes
  // another match away: a song's other matches stay until each of them is answered
  /** The LNV rows a recording stands beside here – kept with the recording when it is mapped to another song. */
  const wasOf = (id: number) => [...new Set([...entries.filter((e) => e.rec.id === id || e.tr.id === id).map((e) => e.row)])].sort((a, b) => a - b)
  /** A match answered "not this one" taken back: to check again. */
  const putBack = async (o: Out) => {
    setBusy(true)
    const ok = await commit(putBackItems(o, d))
    setBusy(false)
    if (ok) toast(`LNV row ${o.rows.join(', ')} is to check again`, 'good')
  }
  const mapCard = (g: Group) => setMapping({ c: g.entries[0].c, rec: g.recs[0], recs: g.entries.some((e) => !e.v) && g.entries.length === 1 ? g.entries[0].c.muso.filter((r) => r.in) : g.recs })
  const newRow = async (g: Group) => {
    setBusy(true)
    const { items, waiting, songs } = newRowItems(g, d)
    const ok = await commit([...items, ...g.rows.map((row) => ({ key: rowClassKey(row), choice: null }))])
    setBusy(false)
    const title = g.entries[0].c.title
    if (ok) toast(waiting.length ? `${rowsLabel(g)}: not “${title}”. Its other match${new Set(waiting).size > 1 ? 'es stay' : ' stays'} to check – it gets a new row if none of them is it`
      : songs ? `“${title}” is added as a new row – listed in “New row”, and here under “Not a match”` : `“${value(g.recs[0].fields.Title)}” gets a row of its own in the LNV – checked, in Other version`, 'good')
  }
  /** A song with other LNV rows on screen: one row can be turned down by itself, the song stays. */
  const onlyRow = (g: Group) => g.entries.every((e) => !e.v && e.c.answer.song && entries.some((x) => !x.v && x.c.id === e.c.id && !g.rows.includes(x.row)))
  const notRow = async (g: Group) => {
    setBusy(true)
    const cs = songsOf(g)
    const ok = await commit([...cs.flatMap((c) => turnDownItems(c, g, c.off_then, d)), ...g.rows.map((row) => ({ key: rowClassKey(row), choice: null }))])
    setBusy(false)
    if (ok) toast(`${rowsLabel(g)} ${g.rows.length > 1 ? 'are' : 'is'} not “${cs[0].title}” – its other rows stay`, 'good')
  }
  const hasRemark = (recs: CaseRecord[]) => recs.some((r) => d.remarks?.[remarkKey(r)])
  const setRemark = async (recs: CaseRecord[], r: RemarkChoice | null) => { setBusy(true); await commit(remarkItems(recs, r)); setBusy(false) }
  /** Take an added song out again: back under its own name. */
  const takeOut = async (c: ReviewCase) => {
    setBusy(true)
    const ok = await commit([{ key: `family:${c.answer.song}`, choice: null }])
    setBusy(false)
    if (ok) toast(`“${c.title}” is back under its own name`, 'good')
  }
  const joinedOf = (g: Group) => <>{songsOf(g).filter((c) => c.joined).map((c) => (
    <span key={c.id} className="as-joined"><Plus size={12} />Added from “{c.joined!.from}”<button type="button" className="rv-text-btn" disabled={busy} onClick={() => void takeOut(c)}>Take out</button></span>))}
    {/* v2.5.13: a recording mapped here from another song – said on its match */}
    {g.recs.filter((r) => r.moved?.from).map((r) => <span key={`m${r.id}`} className="as-joined" title={`Mapped here from “${r.moved!.from}” – checked as an Other version. Put back is on “${r.moved!.from}”`}><Link2 size={12} />Mapped from “{r.moved!.from}”</span>)}</>
  /** Delete songs: nothing of them goes into the LNV – listed under "Deleted songs", from where they map back. */
  const del = async (cs: ReviewCase[]) => {
    setBusy(true)
    const ok = await commit(cs.flatMap((c) => itemsOf(c, { ...draftOf(c), choice: 'deleted', rows: [] })))
    setBusy(false)
    setDeleting(null)
    if (ok) toast(`“${cs[0].title}”${cs.length > 1 ? ` and ${cs.length - 1} more song${cs.length > 2 ? 's' : ''}` : ''} deleted – under “Deleted songs” now, from where it maps back`, 'good')
  }
  const songsOf = (g: Group) => g.entries.map((e) => e.c).filter((c, i, cs) => cs.findIndex((x) => x.id === c.id) === i)
  /** Every match to check with the main version's ISRC into Original, in LNV row order (the first one is the row). */
  const allOriginal = (gs: Group[]) => {
    set((q) => gs.reduce((acc, g) => chooseClass(acc, d, g, 'exact'), q))
    toast(`${n(gs.length)} matches put in Original – one row in the LNV`, 'good')
    if (!keepG) setKeeping(true)
  }

  const hintOf = (g: Group) => {
    const e = g.entries[0]
    const part = g.entries.length > 1 ? g.entries.filter((x) => ticked(p, x)).length : 0
    const of = part && part < g.entries.length ? ` · ${part} of ${g.entries.length} recordings ticked` : ''
    if (g.chosen) return g.cls === 'exact' ? (keepG?.key === g.key ? 'The song’s row in the LNV – the first one put in Original' : `Merged into LNV row ${keepG?.rows[0]} – its title goes into the Alternative work name`)
      : g.cls === 'deleted' ? 'Deleted – out of the LNV' : g.cls === 'not_ours' ? 'Not our client – out of the LNV, on the “Not our client” sheet' : 'Checked by you – a row of its own'
    if (e.v?.taken) return `LNV row ${e.row} was given to ${e.v.taken} – check it only if it is this one too, else “Not a match”` + of
    const before = (e.v ? e.v.answer === 'same' : savedLinks(e.c).includes(e.row) && e.c.answer.by === 'you') ? ' · ticked before – choose its section' : ''
    if (g.def === 'exact') return 'Suggested: Original – the main version’s ISRC' + before + of
    if (g.def === 'version') return 'Suggested: Other version – a version the LNV has' + before + of
    if (before) return before.slice(3) + of
    if (e.v) return `A version the LNV has – the app matched it${e.v.isrc ? ' by its ISRC' : ''}` + of
    if (e.c.answer.choice === 'same' && (e.c.answer.rows ?? []).includes(e.row)) return 'The app says it is this row – check it with a button' + of
    if (e.c.answer.choice === 'add') return 'The app would add it as a new row – check it if it is this LNV row' + of
    return of.replace(/^ · /, '')
  }
  /** A match's other answer (v3.3.0: New row and Map are buttons beside the sections now): only this row is not it. */
  const actions = (g: Group) => onlyRow(g) ? <div className="fx-acts"><button type="button" className="rv-text-btn nm-open" disabled={busy} onClick={() => void notRow(g)}
    title="The song stays – only this LNV row is not it; its other rows stay to check"><X size={14} />Only {rowsLabel(g)} {g.rows.length > 1 ? 'are' : 'is'} not it</button></div> : null
  /** What a match has in common with the song – the ISRC first, then the singer, then the production (label) – and, for
   *  an LNV row the app matched, its own marks. */
  const factsLine = (g: Group) => {
    const x = factsOfGroup(f, g)
    const mk = (ok: boolean | null, yes: string, no: string, title: string) => ok == null ? <span className="muted" title={title}>– {yes.replace('Same', 'No')} to compare</span>
      : <span className={ok ? 'good' : 'bad'} title={title}>{ok ? <Check size={13} /> : <X size={13} />}{ok ? yes : no}</span>
    return (
      <div className="cv-checks facts">
        {mk(x.isrc, 'Same ISRC', 'Other ISRC', 'The ISRC decides: the main version’s ISRC is an exact match')}
        {mk(x.singer, 'Same singer', 'Other singer', 'The second check – shown, it never moves a match')}
        {mk(x.production, 'Same production', 'Other production', 'The label / production company')}
      </div>
    )
  }
  const checksOf = (g: Group) => {
    // the recording the app matched best to this row speaks for it (an exact one first)
    const e = g.entries.find((x) => x.lnv.check?.level === 'exact' || x.v?.isrc) ?? g.entries[0]
    return <>{factsLine(g)}{e.v ? (
      <div className="cv-checks">
        <b className="cv-level warn">A version the LNV has</b>
        {([['isrc', 'ISRC'], ['album', 'album'], ['year', 'year']] as const).map(([k, label]) => (
          <span key={k} className={e.v![k] ? 'good' : 'bad'}>{e.v![k] ? <Check size={13} /> : <X size={13} />}{e.v![k] ? 'Same' : 'Other'} {label}</span>))}
      </div>
    ) : <Checks r={e.lnv} />}</>
  }
  /** The recordings on a card: the first by name, the others as numbered buttons ("same ISRC, listed 3 times"). */
  const recsLine = (g: Group, cls: string) => (
    <>
      <button type="button" className={cls} onClick={() => openRec(g.recs[0])} title={`Everything ${source} holds for it`}>
        {cls === 'fx-rec' ? `${source}: ` : ''}{value(g.recs[0].fields.Title)}{cls === 'fx-rec' && g.recs[0].version && g.recs[0].version !== 'Original' ? ` · ${g.recs[0].version}` : ''}</button>
      {g.recs.length > 1 && (
        <span className="gr-more" title={`${source} lists ${g.recs.length} recordings for this row – one card for all of them`}>
          {n(g.recs.length)} {source} recordings{g.recs.map((r, i) => <button key={r.id ?? i} type="button" onClick={() => openRec(r)} title={value(r.fields.Title)}>{i + 1}</button>)}
        </span>
      )}
    </>
  )

  // an LNV row already an exact match above: said on its possible card – it is most likely another song
  const exactAt = new Map(f.exact.flatMap((g) => g.rows.map((row) => [row, value(g.recs[0].fields.Title)] as const)))
  const mark = (fl: string, v: string[], from: CaseRecord) => from !== main && v.length > 0 && fl !== 'Link' && !ALT_FIELDS.has(fl)
    && (fl === 'ISRC' ? list(main.fields.ISRC).length > 0 && !v.some((x) => list(main.fields.ISRC).includes(x)) : differs(fl, shownOf(main, fl), v))
  /** v2.2: once the Original has its row, the matches left (To check, Other version) are compared with it – what the LNV
   *  keeps on that row – not with the main version. Original itself stays against the main version. */
  const baseOf = (kind: Kind) => kind !== 'exact' && !!baseRow
  const markBy = (kind: Kind) => (fl: string, v: string[], from: CaseRecord) => {
    if (!baseOf(kind)) return mark(fl, v, from)
    const ref = baseRow!.cells[fl]?.v ?? []
    return from !== keepG!.lnv && v.length > 0 && fl !== 'Link' && !ALT_FIELDS.has(fl)
      && (fl === 'ISRC' ? ref.length > 0 && !v.some((x) => ref.includes(x)) : differs(fl, ref, v))
  }
  /** The base's value in the first column: the Original row as the LNV gets it. */
  const baseCell = (fl: string) => {
    // v2.5.14: the Original's Alternative work name and Alternate Film / album – changed right here too
    if (ALT_FIELDS.has(fl) && keepG && merged) return (
      <FieldChoice key={`base-${fl}-${JSON.stringify(pickOf(pickKey(keepG.rows[0], fl)) ?? null)}`} fl={fl} fc={choicesOf(merged, fl, mergedRows, mergedAlts, true)} from={altFrom(fl, merged.recs, choicesOf(merged, fl, mergedRows, mergedAlts, true), keepG)} source={source} pick={(v) => choosePick(keepG, fl, v)} />)
    const v = baseRow!.cells[fl]?.v ?? []
    return !v.length ? <span className="muted">—</span> : fl === 'Title' ? <b>{v.join(', ')}</b> : ALT_FIELDS.has(fl) ? <>{v.join(' | ')}</>
      : fl === 'Link' ? <Links urls={v} /> : <Values fl={fl} v={v} />
  }
  /** A match's state, on its column or card. */
  const stateOf = (g: Group) => gChecked(p, g) ? <span className="st done"><CircleCheck size={13} />Checked</span> : <span className="st todo"><Circle size={13} />Left to check</span>
  const soloState = (x: Solo) => x.chosen ? <span className="st done"><CircleCheck size={13} />Checked</span> : <span className="st todo"><Circle size={13} />Left to check</span>
  const rowBtn = (row: number) => <button key={row} type="button" className="cv-badge lnv cv-rowbtn" onClick={() => setOpenedRow(row)} title="See this LNV row">LNV row {row}<ChevronRight size={14} /></button>
  // ---- v2.2.1: where the main version goes – its LNV row's section (it stands on one), else its own (beside no LNV
  // row: a new row in Original, a row of its own in Other version, or none)
  const mainG = f.groups.find((g) => g.cls === 'exact' && g.recs.some((r) => r.id === main.id)) ?? f.groups.find((g) => g.recs.some((r) => r.id === main.id))
  /** v2.5.14: the main version's Alternative work name and Alternate Film / album in the first column – its LNV row's
   *  (changed on that row, as in its own column), else the new row it gets (or would get) */
  const mainAlt = (fl: string) => {
    if (mainG) {
      if (mainG.cls === 'exact') return mainG.key === keepG?.key && merged
        ? <FieldChoice key={`main-${fl}-${JSON.stringify(pickOf(pickKey(mainG.rows[0], fl)) ?? null)}`} fl={fl} fc={choicesOf(merged, fl, mergedRows, mergedAlts, true)} from={altFrom(fl, merged.recs, choicesOf(merged, fl, mergedRows, mergedAlts, true), mainG)} source={source} pick={(v) => choosePick(mainG, fl, v)} />
        : <><span className="muted">—</span>{mergedNote}</>
      if (mainG.cls === 'version') return <FieldChoice key={`main-${fl}-${JSON.stringify(pickOf(pickKey(mainG.rows[0], fl)) ?? null)}`} fl={fl} fc={choicesOf(mainG, fl)} from={altFrom(fl, mainG.recs, choicesOf(mainG, fl), mainG)} source={source} pick={(v) => choosePick(mainG, fl, v)} />
      if (isOut(mainG.cls)) return <span className="muted">—</span>
      return lnvEdit(mainG, fl)
    }
    if (f.mainSolo) return f.mainSolo.cls === 'exact' && !hasNewRow(f.mainSolo) ? <><span className="muted">—</span>{mergedNote}</> : soloAltPick(f.mainSolo, fl)
    return main.id != null ? recAltPick(main, fl) : <span className="muted">—</span>
  }
  const mainWhere = (inTable = false) => {
    if (mainG) return inTable ? <small className="muted">Goes with {rowsLabel(mainG)} →</small> : (
      <div className="mw"><span className="mw-l">On {rowsLabel(mainG)} · <b>{where(mainG.cls)}</b></span>{groupBtns(mainG)}{mainG.cls === 'version' && groupKindPick(mainG)}</div>)
    const x = f.mainSolo
    if (!x) return null
    return (
      <div className="mw">{!inTable && <span className="mw-l">Beside no LNV row · <b>{where(x.cls)}</b></span>}{soloBtns(x)}{x.cls === 'version' && soloKindPick(x)}
        {inTable && <small className="fx-hint">{x.chosen ? (x.cls === 'exact' ? (keepG ? `Merged into LNV row ${keepG.rows[0]}` : 'The song’s new row in the LNV') : x.cls === 'version' ? 'A row of its own' : 'No row in the LNV') : 'Suggested: Original – the song itself (a new row unless an LNV row is put there)'}</small>}</div>)
  }
  type Across = ReturnType<typeof useAcross>

  /** A table scrolled across, against the main version on the left: To check – every match not checked yet, each LNV
   *  row with its recording's values under it; Original – the one row the LNV gets (its values chosen), then each LNV
   *  row and recording merged into it, in the order they were put there; Other version – each recording beside the LNV
   *  row it matches (what the LNV keeps chosen on the row), and the recordings beside none. Under each match its three
   *  buttons. */
  // ---- v2.2.1: an LNV row's own values (To check): shown as the LNV has them, changed right there with the pencil –
  // the LNV row's value, not Muso's. A typed value is what the LNV keeps on the row ("pick"), Put back brings the file's.
  const titleLinesOf = (g: Group) => linesOf(g.trs)
  /** A field of an LNV row now: typed (or chosen) for it, else the LNV's own (the IPI / CAE list's name for a person). */
  const lnvNow = (g: Group, fl: string): { v: string[]; typed: boolean } => {
    if (fl === 'Title') {   // the title typed for this row (v2.3.3), else one typed for its recording
      const own = rowTitle(g), l = titleLinesOf(g)[0]
      return own ? { v: [own], typed: true } : l && modeOf(l) === 'custom' ? { v: [finalOf(l)], typed: true } : { v: list(g.lnv.fields.Title), typed: false }
    }
    const pk = pickOf(pickKey(g.rows[0], fl))
    if (pk != null) return { v: Array.isArray(pk) ? pk : [pk], typed: true }
    return { v: ALT_FIELDS.has(fl) || fl === 'Link' ? list(g.lnv.fields[fl]) : shownOf(g.lnv, fl), typed: false }
  }
  const lnvEdit = (g: Group, fl: string) => {
    const now = lnvNow(g, fl)
    const ls = fl === 'Title' ? titleLinesOf(g) : []
    return <LnvValue key={`${g.key}-${fl}-${now.v.join('|')}`} fl={fl} r={g.lnv} now={now.v} typed={now.typed} source={source}
      save={(v) => choosePick(g, fl, v)} src={{ kind: 'lnv', rows: g.rows, had: now.v, title: titleFinal(g) }}
      back={() => { choosePick(g, fl, null); if (fl === 'Title' && ls[0] && modeOf(ls[0]) === 'custom') chooseTitle(ls, ls[0].def === 'custom' ? 'lnv' : ls[0].def) }} />
  }

  // ---- v2.2.1: how much of a match is the same as the main version (or, once there is one, the Original): x / 8
  // fields, the fields themselves – and the ISRC, singer, recording checks – on hover or click
  const baseVals = (kind: Kind, fl: string) => baseOf(kind) ? baseRow!.cells[fl]?.v ?? [] : fl === 'Title' ? list(main.fields.Title) : shownOf(main, fl)
  const baseName = (kind: Kind) => baseOf(kind) ? `the Original (${rowsLabel(keepG!).replace(/, .*/, '')})` : 'the main version'
  // v2.5.6: with an Original, its Language, Type of Work and Work type are scored too
  const scoreOf = (kind: Kind, val: (fl: string) => string[]): ScoreLine[] => [...SCORE_FIELDS, ...SONG_TAGS.filter((fl) => baseOf(kind) && origTag(fl))].map((fl) => {
    const base = isTag(fl) ? list(origTag(fl) ?? '') : baseVals(kind, fl), v = val(fl)
    return { fl, base, v, state: isTag(fl) ? (!v.length || !base.length ? 'none' : tagsDiffer(fl, lists[fl], base[0], v[0]) ? 'diff' : 'same') : compareField(fl, base, v) }
  })
  const groupScore = (kind: Kind, g: Group) => scoreOf(kind, (fl) => isTag(fl) ? list(groupTag(g, fl).v) : kind === 'version' ? (fl === 'Title' ? [titleFinal(g)] : choicesOf(g, fl).now) : lnvNow(g, fl).v)
  const recScore = (kind: Kind, r: CaseRecord, x?: Solo) => scoreOf(kind, (fl) => isTag(fl) ? (x ? list(soloTag(x, fl).v) : []) : fl === 'Title' ? list(r.fields.Title) : shownOf(r, fl))
  /** A Muso recording's value where it is not what the LNV row keeps (Other version: one column for both) – to read. */
  const musoDiff = (g: Group, fl: string, kept: string[]) => {
    const r = g.recs[0]
    if (!r || ALT_FIELDS.has(fl)) return null
    const v = fl === 'Link' ? (r.link ? [r.link] : list(r.fields.Link)) : fl === 'ISRC' ? list(r.fields[fl]).filter((x) => !leftRec(r, [x]).length) : list(r.fields[fl])
    if (!v.length || (kept.length && (fl === 'ISRC' ? v.every((x) => kept.includes(x)) : fl === 'Link' ? v.every((x) => kept.includes(x)) : !differs(fl, kept, v)))) return null
    return <small className="fx-other muso-diff" title={`${source} has another value for this recording – to read; pick it in the dropdown to keep it`}>
      <i className="keep-tag muso">{source}</i>{fl === 'Link' ? <Links urls={v} /> : typedText(fl, v)}</small>
  }

  /** A table scrolled across. To check: against the main version (or the Original) on the left – every match not
   *  checked yet, each LNV row as the LNV has it (its values changed right there). Original: the one row the LNV gets
   *  (its values chosen) – shown once – then each LNV row and recording merged into it (their titles the Alternative
   *  work name). Other version: no main version – each LNV row and its recording as ONE column (what differs on Muso
   *  under it), and the recordings beside none. Under each match its three buttons. */
  const table = (kind: Kind, cols: Col[], sc: Across) => {
    const mark = markBy(kind)
    const based = baseOf(kind)
    // Other version: no main version column; Original whose row is the main version itself: shown once
    const noMain = kind === 'version' || (kind === 'exact' && !keepG && !!solosIn('exact')[0]?.main)
    const lnvCell = (g: Group, fl: string) => {
      if (fl === 'Title') return (
        <td key={g.key} className={`fx-t ${mark(fl, [titleFinal(g)], g.lnv) ? 'fx-dm' : ''}`}>{titlePick(g.trs.map((r) => r.id), () => mapCard(g), [], g)}{musoDiff(g, fl, [titleFinal(g)])}</td>)
      const fc = choicesOf(g, fl)
      return (
        <td key={g.key} className={`${mark(fl, fc.now, g.lnv) ? 'fx-dm' : ''} ${fl === 'ISRC' ? 'mono' : ''}`}>
          <FieldChoice key={`${fl}-${JSON.stringify(pickOf(pickKey(g.rows[0], fl)) ?? null)}`} fl={fl} fc={fc} from={altFrom(fl, g.recs, fc, g)} source={source} pick={(v) => choosePick(g, fl, v)} src={{ rows: g.rows, title: titleFinal(g) }} text={g.lnv.isrc_text} />
          {musoDiff(g, fl, fc.now)}
        </td>
      )
    }
    const mergedCell = (g: Group, fl: string) => {
      if (fl === 'Title') return (
        <td key="merged" className="fx-t fx-merged">{titlePick(g.trs.map((r) => r.id), () => mapCard(g), exactTitles, g, true)}</td>)
      const fc = choicesOf(merged!, fl, mergedRows, mergedAlts, true)
      return (
        <td key="merged" className={`fx-merged ${fl === 'ISRC' ? 'mono' : ''}`}>
          <FieldChoice key={`m-${fl}-${JSON.stringify(pickOf(pickKey(g.rows[0], fl)) ?? null)}`} fl={fl} fc={fc} from={altFrom(fl, merged!.recs, fc, g)} source={source} pick={(v) => choosePick(g, fl, v)} src={{ rows: g.rows, title: titleFinal(g) }} text={g.lnv.isrc_text} />
        </td>
      )
    }
    // To check: the LNV row's own value, its pencil changes the LNV row
    const editCell = (g: Group, fl: string) => (
      <td key={g.key} className={`fx-src ${mark(fl, lnvNow(g, fl).v, g.lnv) ? 'fx-dm' : ''} ${fl === 'ISRC' ? 'mono' : ''} ${fl === 'Title' ? 'fx-t' : ''}`}>{lnvEdit(g, fl)}</td>
    )
    // Original, the rows merged into its one row: what they bring – their title the Alternative work name
    const srcCell = (g: Group, fl: string) => (
      <td key={g.key} className={`fx-src ${mark(fl, shownOf(g.lnv, fl), g.lnv) ? 'fx-dm' : ''} ${fl === 'ISRC' ? 'mono' : ''} ${fl === 'Title' ? 'fx-t' : ''}`}>
        {ALT_FIELDS.has(fl) ? <>{list(g.lnv.fields[fl]).length ? list(g.lnv.fields[fl]).join(' | ') : <span className="muted">—</span>}{mergedNote}</> : <Listed r={g.lnv} fl={fl} source={source} />}
        {fl === 'Title' && <small className="fx-alt-note">→ Alternative work name</small>}
      </td>
    )
    // v2.5.9: a recording that gets a row of its own (Other version, or the song's new row in Original): its
    // Alternate title and Alternate Film / album chosen right here
    const musoCell = (r: CaseRecord, key: string, fl: string, x?: Solo) => (
      <td key={key} className={`fx-mc ${mark(fl, shownOf(r, fl), r) ? 'fx-dm' : ''} ${fl === 'ISRC' ? 'mono' : ''} ${fl === 'Title' ? 'fx-t' : ''}`}>
        {ALT_FIELDS.has(fl) ? (x ? (x.cls === 'exact' && !hasNewRow(x) ? <><span className="muted">—</span>{mergedNote}</> : soloAltPick(x, fl)) : recAltPick(r, fl)) : <Listed r={r} fl={fl} source={source} />}</td>
    )
    // v2.5.17: a song typed by a reviewer – its values as typed (Edit changes them)
    // v2.5.17: a song typed by a reviewer – its values as typed, each with its pencil (like an LNV row's): a change is
    // the song's – here and in Added by you
    const typedCell = (t: TypedSong, fl: string) => {
      const v = typedValue(t, fl)
      return <td key={t.key} className={`fx-ty ${isTag(fl) ? 'fx-tag' : ''} ${mark(fl, v, t.record) ? 'fx-dm' : ''} ${fl === 'ISRC' ? 'mono' : ''} ${fl === 'Title' ? 'fx-t' : ''}`}>
        {isTag(fl) ? typedTagPick(t, fl) : typedEditable(fl) ? typedPen(t, fl) : <Values fl={fl} v={v} />}
        {fl === 'Title' && typedPlace(t) === 'original' && !t.data.split && (keepG || leadSolo) && <small className="fx-alt-note">→ Alternative work name</small>}</td>
    }
    const cell = (c: Col, fl: string) => c.kind === 'merged' ? mergedCell(c.g, fl) : c.kind === 'lnv' ? (kind === 'todo' ? editCell(c.g, fl) : kind === 'exact' ? srcCell(c.g, fl) : lnvCell(c.g, fl))
      : c.kind === 'muso' ? musoCell(c.r, c.key, fl, c.solo) : c.kind === 'typed' ? typedCell(c.t, fl) : <OutCell key={c.key} o={c.o} fl={fl} source={source} />
    const score = (lines: ScoreLine[], g?: Group) => <ScoreChip lines={lines} base={baseName(kind)}>{g ? checksOf(g) : null}</ScoreChip>
    // v2.5.6: Language, Type of Work, Work type – picked on each column (the Original's in its one row); a row merged into
    // the Original only shows its own
    const tagCell = (c: Col, fl: SongTag) => {
      if (c.kind === 'out') return <OutCell key={c.key} o={c.o} fl={fl} source={source} />
      if (c.kind === 'typed') return typedCell(c.t, fl)
      if (c.kind === 'merged') {
        const t = groupTag(c.g, fl)
        return <td key={c.key} className={`fx-merged fx-tag ${t.v || t.picked || fl === 'Language' && isInstrumental(groupTag(c.g, 'Work type').v) ? '' : 'need'}`}>{groupTagPick(c.g, fl)}
          {!t.v && <small className="fx-hint">Pick the Original’s {TAG_WORD[fl]} – every other version is compared with it</small>}</td>
      }
      if (c.kind === 'lnv') {
        const t = groupTag(c.g, fl)
        return kind === 'exact' ? <td key={c.key} className={`fx-src ${tagDm(fl, t.v) ? 'fx-dm' : ''}`}>{t.v || <span className="muted">—</span>}</td>
          : <td key={c.key} className={`fx-src fx-tag ${tagDm(fl, t.v) ? 'fx-dm' : ''}`}>{groupTagPick(c.g, fl)}</td>
      }
      const lead = c.solo?.key === leadSolo?.key
      if (c.solo && (kind !== 'exact' || lead)) return <td key={c.key} className={`fx-tag ${tagDm(fl, soloTag(c.solo, fl).v, lead) ? 'fx-dm' : ''} ${lead && !soloTag(c.solo, fl).v && !soloTag(c.solo, fl).picked && !(fl === 'Language' && isInstrumental(soloTag(c.solo, 'Work type').v)) ? 'need' : ''}`}>{soloTagPick(c.solo, fl)}</td>
      return <td key={c.key} className="fx-out"><span className="muted">—</span></td>
    }
    /** One field's row: the main version (or the Original) first, then every column. */
    const fieldRow = (fl: string) => (
      <tr key={fl} className={fl === 'Duration' ? 'fx-dur' : undefined}>
        <th className="fx-f">{labelOf(fl)}{fl === 'Duration' && <small className="fx-f-unit">mm:ss</small>}</th>
        {noMain ? null : based ? <td className={`fx-main fx-base ${fl === 'ISRC' ? 'mono' : ''} ${fl === 'Title' ? 'fx-t' : ''}`}>{baseCell(fl)}</td>
          : <td className={`fx-main ${fl === 'ISRC' ? 'mono' : ''} ${fl === 'Title' ? 'fx-t' : ''}`}>{ALT_FIELDS.has(fl) ? mainAlt(fl) : <Listed r={main} fl={fl} source={source} />}
          {fl === 'Title' && finalOf(mainLine) !== mainLine.muso && <small className="fx-other lnv">In the LNV: {finalOf(mainLine)}</small>}</td>}
        {cols.map((c) => cell(c, fl))}
      </tr>
    )
    return (
    <div className={`fx-wrap ${sc.end && sc.start ? '' : 'can'}`} ref={sc.ref} onScroll={sc.measure} onPointerDown={sc.down}>
      <table className={`fx ${kind} ${noMain ? 'no-main' : ''}`}>
        <thead>
          <tr>
            <th className="fx-f" />
            {noMain ? null : based ? (
              <th className="fx-main fx-base">
                <span className="cv-badge keep">Original · {rowsLabel(keepG!).replace(/, .*/, '')}</span>
                <small className="muted">What the LNV keeps · compared with it</small>
                <button type="button" className="rv-text-btn fx-base-edit" onClick={() => setKeeping(true)} title="Pick again what the Original keeps – Muso’s or the LNV’s, field by field"><Pencil size={13} />What it keeps</button>
                {kind === 'todo' && <button type="button" className="rv-text-btn fx-base-edit" disabled={busy} onClick={() => setCopying('todo')} title="Copy the Original’s fields onto the matches to check – with a preview first"><Copy size={13} />Copy to the matches</button>}
              </th>
            ) : <th className="fx-main"><span className="cv-badge muso">Main version</span><small className="muted">{source}</small></th>}
            {cols.map((c) => c.kind === 'merged' ? (
              <th key={c.key} className={`fx-col fx-merged ${gChecked(p, c.g) ? 'on' : ''}`}>
                <span className="fx-order first">1st · the song’s row</span>
                <span className="cv-badge keep">Goes into the LNV · one row</span>
                <span className="gr-rows">{rowBtn(c.g.rows[0])}{stateOf(c.g)}{goneG.length > 0 && <small className="muted">+ {exactRows(goneG).join(', ')} merged</small>}</span>
                {recsLine(c.g, 'fx-rec')}
                {joinedOf(c.g)}
                <small className="fx-merged-why">Pick what the Original keeps in each field – the matches put here after it only add their title to its Alternative work name.</small>
              </th>
            ) : c.kind === 'lnv' ? (
              <th key={c.key} className={`fx-col ${gChecked(p, c.g) ? 'on' : ''}`}>
                {kind === 'exact' && <span className="fx-order alt">{ordinal(f.exact.indexOf(c.g) + 1)} · Alternative title</span>}
                <span className="gr-rows">{c.g.rows.map(rowBtn)}{stateOf(c.g)}{orderHit(c.g.lnv)}</span>
                {c.g.rows.length > 1 && <small className="gr-same">The same data in each of these rows</small>}
                {recsLine(c.g, 'fx-rec')}
                {score(groupScore(kind, c.g), c.g)}
                {joinedOf(c.g)}
                {kind === 'version' && c.g.rows.filter((row) => exactAt.has(row)).map((row) => (
                  <p key={row} className="pc-warn">LNV row {row} is already the exact match of “{exactAt.get(row)}” – check it is this song.</p>))}
              </th>
            ) : c.kind === 'muso' ? (
              <th key={c.key} className={`fx-col fx-mcol ${c.solo?.chosen ? 'on' : ''}`}>
                {kind === 'exact' && c.solo && <span className={`fx-order ${keepG || solosIn('exact')[0]?.key !== c.solo.key ? 'alt' : 'first'}`}>{keepG ? 'Alternative title' : solosIn('exact')[0]?.key === c.solo.key ? '1st · a new row, the song’s' : 'Alternative title'}</span>}
                <button type="button" className="cv-badge muso cv-rowbtn" onClick={() => openRec(c.r)} title={`Everything ${source} holds for it`}>{source} · {c.solo?.main ? 'Main version' : c.r.version ?? 'Original'}<ChevronRight size={14} /></button>
                <button type="button" className="fx-rec" onClick={() => openRec(c.r)}>{value(c.r.fields.Title)}</button>
                <span className="muted fx-none">Beside no LNV row{c.solo ? <> · {soloState(c.solo)}</> : null}{orderHit(c.r)}</span>
                {c.r.moved?.from && <span className="as-joined" title={`Mapped here from “${c.r.moved.from}” – checked as an Other version. Put back is on “${c.r.moved.from}”`}><Link2 size={12} />Mapped from “{c.r.moved.from}”</span>}
                {!c.solo?.main && score(recScore(kind, c.r, c.solo))}
              </th>
            ) : c.kind === 'typed' ? (
              <th key={c.key} className={`fx-col fx-tcol ${typedPlace(c.t) === 'check' ? '' : 'on'}`}>
                {kind === 'exact' && <span className={`fx-order ${!c.t.data.split && (keepG || leadSolo) ? 'alt' : 'first'}`}>{c.t.data.split ? 'A song of its own' : keepG || leadSolo ? 'Alternative title' : '1st · a new row, the song’s'}</span>}
                <span className="cv-badge typed" title={`Typed by ${typedBy(c.t)} with “Add a song” – it shows in Added by you too`}>Added by {typedBy(c.t)}</span>
                <b className="fx-rec plain">{c.t.data.title}</b>
                <span className="muted fx-none">{c.t.data.split ? 'From one ISRC' : 'Typed'} · {c.t.data.split || typedPlace(c.t) === 'version' ? 'a new row' : keepG || leadSolo ? 'merged into the Original' : 'the song’s new row'} · {typedPlace(c.t) === 'check'
                  ? <span className="st todo"><Circle size={13} />Left to check</span> : <span className="st done"><CircleCheck size={13} />Checked</span>}</span>
              </th>
            ) : (
              <th key={c.key} className="fx-col out">
                <span className="gr-rows">{c.o.rows.map(rowBtn)}<span className="st out"><X size={13} />Not a match</span></span>
                <span className="fx-rec plain">{source}: {value(c.o.recs[0]?.fields.Title)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {FIELDS.map(fieldRow)}
          {/* the song's link (a Spotify track …) – from the LNV's website or Spotify ID, from the DSP, or typed */}
          <tr className="fx-link">
            <th className="fx-f">Link</th>
            {noMain ? null : based ? <td className="fx-main fx-base">{baseCell('Link')}</td>
              : <td className="fx-main"><MusoField r={main} f="Link">{hasLink([main]) ? <Links urls={[main.link]} /> : <span className="muted">—</span>}</MusoField></td>}
            {cols.map((c) => {
              if (c.kind === 'out') return <OutCell key={c.key} o={c.o} fl="Link" source={source} />
              if (c.kind === 'typed') return <td key={c.key} className="fx-ty">{typedPen(c.t, 'Link')}</td>
              if (c.kind === 'muso') return <td key={c.key}><MusoField r={c.r} f="Link">{hasLink([c.r]) ? <Links urls={[c.r.link]} /> : <span className="muted">—</span>}</MusoField></td>
              if (c.kind === 'lnv' && kind === 'todo') return <td key={c.key} className="fx-src">{lnvEdit(c.g, 'Link')}</td>
              if (c.kind === 'lnv' && kind === 'exact') return <td key={c.key} className="fx-src">{list(c.g.lnv.fields.Link).length ? <Links urls={list(c.g.lnv.fields.Link)} /> : <span className="muted">—</span>}</td>
              const g = c.kind === 'merged' ? merged! : c.g
              const fc = choicesOf(g, 'Link', c.kind === 'merged' ? mergedRows : [], undefined, c.kind === 'merged')
              return <td key={c.key} className={c.kind === 'merged' ? 'fx-merged' : ''}><FieldChoice key={`Link-${JSON.stringify(pickOf(pickKey(c.g.rows[0], 'Link')) ?? null)}`} fl="Link" fc={fc} source={source} pick={(v) => choosePick(c.g, 'Link', v)} />
                {c.kind === 'lnv' && musoDiff(c.g, 'Link', fc.now)}</td>
            })}
          </tr>
          {/* v2.5.6: the song's details, after the link – Muso has none: the Original's are picked, the others compared with it */}
          {SONG_TAGS.map((fl) => (
            <Fragment key={fl}>
            <tr className="fx-tagrow">
              <th className="fx-f">{fl}</th>
              {noMain ? null : based ? <td className="fx-main fx-base">{baseCell(fl)}</td>
                : <td className="fx-main"><span className="muted">—</span><small className="fx-other">{source} has no {TAG_WORD[fl]}</small></td>}
              {cols.map((c) => tagCell(c, fl))}
            </tr>
            {/* v2.5.11: the song's length, right after its language – Muso's where it has one (its pencil corrects it), the
                LNV row's (typed or Muso's picked over it) */}
            {fl === 'Language' && fieldRow('Duration')}
            </Fragment>
          ))}
          {/* why a song was mapped here: shown once one of them has a remark */}
          {cols.some((c) => c.kind === 'lnv' && hasRemark(c.g.recs)) && (
            <tr className="fx-remark">
              <th className="fx-f">Remark</th>
              {!noMain && <td className="fx-main">{(() => { const r = remarkOf(d, [main]); return r && r !== 'mixed' ? r.name : <span className="muted">—</span> })()}</td>}
              {cols.map((c) => c.kind === 'lnv' ? <td key={c.key}><RemarkPick d={d} now={remarkOf(d, c.g.recs)} busy={busy} pick={(r) => void setRemark(c.g.recs, r)} /></td> : <td key={c.key} className="fx-out" />)}
            </tr>
          )}
          {/* the answer, one row each: Original · Other version · Delete, then "not a match" */}
          <tr className="fx-yes">
            <th className="fx-f">{kind === 'todo' ? 'Where does it go?' : 'Section'}</th>
            {!noMain && <td className="fx-main">{kind === 'todo' && !based && mainWhere(true)}</td>}
            {cols.map((c) => c.kind === 'lnv' ? <td key={c.key} className={gChecked(p, c.g) ? 'on' : ''}>{groupBtns(c.g, true)}{c.g.cls === 'version' && groupKindPick(c.g)}{hintOf(c.g) && <small className="fx-hint">{hintOf(c.g)}</small>}{!isOut(c.g.cls) && c.g.cls !== 'exact' && groupLink(c.g, 'none')}</td>
              : c.kind === 'muso' && c.solo ? <td key={c.key} className={c.solo.chosen ? 'on' : ''}>{soloBtns(c.solo, true)}{c.solo.cls === 'version' && soloKindPick(c.solo)}<small className="fx-hint">{c.solo.chosen ? (c.solo.cls === 'exact' ? (keepG ? `Into LNV row ${keepG.rows[0]} – its title in the Alternative work name` : 'In Original – no LNV row there: the first recording put there is the new row') : 'Checked by you – a new row') : 'A version the LNV lacks – suggested: Other version (a new row)'}</small>
                {!(c.solo.cls === 'exact' && !hasNewRow(c.solo)) && !isOut(c.solo.cls) && recLink(c.r, c.solo, 'none')}</td>
              : c.kind === 'muso' ? <td key={c.key} className="fx-out"><small className="muted">Answered under {c.rows.length > 1 ? 'its LNV rows' : `LNV row ${c.rows[0]}`} →</small></td>
              : c.kind === 'merged' ? <td key={c.key} className={`fx-merged ${gChecked(p, c.g) ? 'on' : ''}`}>{groupBtns(c.g, true)}<small className="fx-hint">LNV row {c.g.rows[0]} is the song’s row{goneG.length ? `; row${goneG.length > 1 ? 's' : ''} ${exactRows(goneG).join(', ')} merged into it – out of the file` : ''}.</small>{groupLink(c.g)}</td>
              : c.kind === 'typed' ? <td key={c.key} className={typedPlace(c.t) === 'check' ? '' : 'on'}>{typedBtns(c.t)}{typedPlace(c.t) === 'version' && typedKindPick(c.t)}<small className="fx-hint">{typedNote(c.t)}</small>{typedPlace(c.t) === 'version' && typedLink(c.t)}</td>
              : <td key={c.key} className="fx-out"><b className="fx-out-why">{c.o.text}</b></td>)}
          </tr>
          <tr className="fx-act">
            <th className="fx-f" />
            {!noMain && <td className="fx-main" />}
            {cols.map((c) => c.kind === 'lnv' || c.kind === 'merged' ? <td key={c.key}>{actions(c.g)}</td>
              : c.kind === 'out' ? <td key={c.key} className="fx-out"><button type="button" className="btn sm" disabled={busy} onClick={() => void putBack(c.o)} title="Take this answer back – the match is to check again"><Undo2 size={14} />Put back</button></td>
              : c.kind === 'typed' ? <td key={c.key}>{typedActs(c.t)}</td>
              : <td key={c.key} className="fx-out" />)}
          </tr>
        </tbody>
      </table>
    </div>
    )
  }
  /** The columns of a table. To check: each LNV row, then the recordings beside none. Original: the one row (the first
   *  LNV row put there – shown once), then the rows and recordings merged into it in the order they were put there.
   *  Other version: each LNV row with its recording as one column, then the recordings beside none. */
  const colsOf = (kind: Kind): Col[] => {
    const gs = kind === 'todo' ? f.todo : kind === 'exact' ? f.exact : f.version
    const out: Col[] = []
    if (kind === 'exact' && keepG) out.push({ kind: 'merged', key: 'merged', g: keepG, at: -1 })
    for (const g of gs) if (!(kind === 'exact' && g.key === keepG?.key)) out.push({ kind: 'lnv', key: g.key, g, at: g.rows[0] })
    solosIn(kind === 'todo' ? null : kind).forEach((x) => out.push({ kind: 'muso', key: x.key, r: x.r, rows: [], solo: x, at: Number.MAX_SAFE_INTEGER }))
    // v2.5.17: the songs typed by a reviewer, after the matches
    typedIn(f.typed, kind === 'todo' ? 'check' : kind === 'exact' ? 'original' : 'version').forEach((t) => out.push({ kind: 'typed', key: t.key, t, at: Number.MAX_SAFE_INTEGER }))
    // v3.3.0: in the order "Match on" asks – the Original's one row stays first
    return [...out.filter((c) => c.kind === 'merged'), ...orderByMatch(out.filter((c) => c.kind !== 'merged'), orderOn, main, colRec)]
  }
  /** v3.3.0: the record a column is compared by in "Match on": an LNV row as the LNV has it, a recording beside none. */
  const colRec = (c: Col): CaseRecord | null => c.kind === 'lnv' ? c.g.lnv : c.kind === 'muso' ? c.r : null
  /** v3.3.0: the field the order follows, said on each column that has it in common with the main version. */
  const orderHit = (r: CaseRecord | null | undefined) => {
    const m = MATCH_ON.find((x) => x.key === orderOn)
    return m && r && sharesField(m.field, main, r) ? <span className="fx-order-hit" title={`${m.name}: ${m.hint.replace(/^An LNV row /, 'it ')}`}><Check size={12} />{m.name.replace(/ match$/, '')}</span> : null
  }
  /** v3.3.0: the "Match on" dropdown of a section – Any match keeps the song's own order; the others put the matches
   *  sharing that field with the main version first (with how many do). */
  const orderPick = (kind: Kind) => {
    const recs = colsOf(kind).map(colRec).filter((r): r is CaseRecord => !!r)
    return <Dropdown<FactFilter> className="rv-dd rv-fact fam-order" label="Match on" value={orderOn} onChange={setOrderOn} menuWidth={260}
      title="The order of the matches here and in Copy details: the ones with this field in common with the main version first"
      shown={<>{orderOn === 'all' ? 'Any match' : `${MATCH_ON.find((m) => m.key === orderOn)!.name} ${n(matchCount(orderOn as MatchOn, main, recs))}`}</>}
      options={[{ value: 'all', label: <span className="ls-opt"><span>Any match</span><b>{n(recs.length)}</b></span>, hint: 'The song’s own order (LNV row order)' },
        ...MATCH_ON.map((m) => ({ value: m.key as FactFilter, label: <span className="ls-opt"><span>{m.name}</span><b>{n(matchCount(m.key, main, recs))}</b></span>, hint: `${m.hint} – those first` }))]} />
  }

  /** Other version as cards one below another (Y): each recording beside its LNV row. */
  const cardsOf = () => {
    const gs = orderByMatch(f.version, orderOn, main, (g) => g.lnv), kind = 'version' as const
    const mark = markBy(kind)
    return (
      <div className="pc-list y">
      {gs.map((g) => {
        const on = gChecked(p, g)
        return (
          <article key={g.key} className={`pc ${on ? 'on' : ''}`}>
            <header className="pc-head">
              <div className="pc-pair">
                <button type="button" className="cv-badge muso cv-rowbtn" onClick={() => openRec(g.recs[0])} title={`Everything ${source} holds for it`}>{source} · {g.recs[0].version ?? 'Original'}<ChevronRight size={14} /></button>
                {recsLine(g, 'pc-title')}
                <ArrowRight size={16} className="muted" />
                {g.rows.map(rowBtn)}
                {g.rows.length > 1 && <small className="gr-same">the same data in each row</small>}
                {stateOf(g)}
              </div>
            </header>
            <div className="pc-sub">
              {g.rows.filter((row) => exactAt.has(row)).map((row) => (
                <p key={row} className="pc-warn">LNV row {row} is already the exact match of “{exactAt.get(row)}” above – check it is this song, else use “Not a match”.</p>
              ))}
              {checksOf(g)}{joinedOf(g)}
            </div>
            <table className="pc-t">
              <thead><tr><th /><th className="muso">{source}{g.recs.length > 1 ? ` – ${g.recs.length} recordings` : ''}</th><th className="lnv">{rowsLabel(g)}</th></tr></thead>
              <tbody>
                {FIELDS.map((fl) => {
                  if (fl === 'Title') return (
                    <tr key={fl}><th>{fl}</th><td className={`fx-t ${mark(fl, [value(g.recs[0].fields.Title)], g.recs[0]) ? 'fx-dm' : ''}`}>{g.recs.length === 1 ? <MusoField r={g.recs[0]} f={fl}>{value(g.recs[0].fields.Title)}</MusoField> : variants(fl, g.recs).map((v, i) => <div key={i}>{v.join(', ')}</div>)}</td>
                      <td className={`fx-t ${mark(fl, [titleFinal(g)], g.lnv) ? 'fx-dm' : ''}`}>{titlePick(g.trs.map((r) => r.id), () => mapCard(g), [], g)}</td></tr>)
                  if (ALT_FIELDS.has(fl) || fl === 'ISRC') return (   // written by themselves: the LNV's column says what it gets
                    <tr key={fl}><th>{labelOf(fl)}</th>
                      <td className={fl === 'ISRC' ? 'mono' : ''}>{fl === 'ISRC' ? (g.recs.length === 1 ? <MusoField r={g.recs[0]} f={fl}><Values fl={fl} v={list(g.recs[0].fields[fl])} /></MusoField> : variants(fl, g.recs).map((v, i) => <div key={i}><Values fl={fl} v={v} /></div>)) : <span className="muted">—</span>}</td>
                      <td className={fl === 'ISRC' ? 'mono' : ''}><FieldChoice key={`${fl}-${JSON.stringify(pickOf(pickKey(g.rows[0], fl)) ?? null)}`} fl={fl} fc={choicesOf(g, fl)} from={altFrom(fl, g.recs, choicesOf(g, fl), g)} source={source} pick={(v) => choosePick(g, fl, v)} src={{ rows: g.rows, title: titleFinal(g) }} text={g.lnv.isrc_text} /></td></tr>)
                  const fc = choicesOf(g, fl)
                  return (
                    <tr key={fl}>
                      <th>{labelOf(fl)}{PICK_SHOWN.includes(fl) && <KeepChip keep={fc.keep} source={source} />}</th>
                      <td className={`${mark(fl, shownOf(g.recs[0], fl), g.recs[0]) ? 'fx-dm' : ''}`}>{g.recs.length === 1 ? <Listed r={g.recs[0]} fl={fl} source={source} />
                        : variantsOf(fl, g.recs).map((x, i) => <div key={i}>{x.res.join(', ')}{x.res !== x.v && <small className="ipi-was">{source}: {x.v.join(', ')}</small>}</div>)}</td>
                      <td className={`${mark(fl, fc.now, g.lnv) ? 'fx-dm' : ''}`}>
                        <FieldChoice key={`${fl}-${JSON.stringify(pickOf(pickKey(g.rows[0], fl)) ?? null)}`} fl={fl} fc={fc} from={altFrom(fl, g.recs, fc, g)} source={source} pick={(v) => choosePick(g, fl, v)} /></td>
                    </tr>
                  )
                })}
                {hasRemark(g.recs) && <tr><th>Remark</th><td colSpan={2}><RemarkPick d={d} now={remarkOf(d, g.recs)} busy={busy} pick={(r) => void setRemark(g.recs, r)} /></td></tr>}
                <tr className="pc-link"><th>Link</th><td>{g.recs.length === 1 ? <MusoField r={g.recs[0]} f="Link">{hasLink(g.recs) ? <Links urls={[g.recs[0].link]} /> : <span className="muted">—</span>}</MusoField> : <Links urls={g.recs.map((r) => r.link)} />}</td>
                  <td><FieldChoice key={`Link-${JSON.stringify(pickOf(pickKey(g.rows[0], 'Link')) ?? null)}`} fl="Link" fc={choicesOf(g, 'Link')} source={source} pick={(v) => choosePick(g, 'Link', v)} /></td></tr>
                {SONG_TAGS.map((fl) => <tr key={fl} className="pc-tag"><th>{fl}</th><td><span className="muted">—</span></td>
                  <td className={`fx-tag ${tagDm(fl, groupTag(g, fl).v) ? 'fx-dm' : ''}`}>{groupTagPick(g, fl)}</td></tr>)}
                <tr className="pc-yes"><th>Section</th><td colSpan={2} className={on ? 'on' : ''}>{groupBtns(g, true)}{g.cls === 'version' && groupKindPick(g)}{hintOf(g) && <small className="fx-hint">{hintOf(g)}</small>}{groupLink(g, 'none')}</td></tr>
                {onlyRow(g) && <tr className="pc-act"><th /><td colSpan={2}>{actions(g)}</td></tr>}
              </tbody>
            </table>
          </article>
        )
      })}
      {orderByMatch(solosIn(kind), orderOn, main, (x) => x.r).map((x) => (
        <article key={x.key} className={`pc solo ${x.chosen ? 'on' : ''}`}>
          <header className="pc-head"><div className="pc-pair">
            <button type="button" className="cv-badge muso cv-rowbtn" onClick={() => openRec(x.r)}>{source} · {x.r.version ?? 'Version'}<ChevronRight size={14} /></button>
            <button type="button" className="pc-title" onClick={() => openRec(x.r)}>{value(x.r.fields.Title)}</button>
            <span className="muted">beside no LNV row</span>{soloState(x)}</div></header>
          <dl className="fam-main-fields">{MUSO_SHOWN.slice(1).map((fl) => <div key={fl}><dt>{labelOf(fl)}</dt><dd className={`${fl === 'ISRC' ? 'mono' : ''} ${mark(fl, shownOf(x.r, fl), x.r) ? 'fx-dm' : ''}`}><Listed r={x.r} fl={fl} source={source} /></dd></div>)}
            {hasNewRow(x) && [...ALT_FIELDS].map((fl) => <div key={fl}><dt>{labelOf(fl)}</dt><dd>{soloAltPick(x, fl)}</dd></div>)}
            {SONG_TAGS.map((fl) => <div key={fl}><dt>{fl}</dt><dd className={`fx-tag ${tagDm(fl, soloTag(x, fl).v) ? 'fx-dm' : ''}`}>{soloTagPick(x, fl)}</dd></div>)}</dl>
          <div className="pc-solo-btns">{soloBtns(x, true)}{x.cls === 'version' && soloKindPick(x)}{recLink(x.r, x, 'none')}</div>
        </article>
      ))}
      {/* v2.5.17: the songs typed by a reviewer, put here */}
      {typedIn(f.typed, 'version').map((t) => (
        <TypedCard key={t.key} t={t} busy={busy} edit={() => typedOpenEdit(t)} remove={() => void typedRemove(t)} field={(fl) => typedPen(t, fl)}>
          <div className="pc-solo-btns">{typedBtns(t)}{typedKindPick(t)}{typedLink(t)}</div>
        </TypedCard>))}
      </div>
    )
  }
  /** The matches deleted (out of the LNV) – v3.3.0: or not our client (onto the "Not our client" sheet): each with its button lit. */
  const deletedList = (k: 'deleted' | 'not_ours' = 'deleted') => (
    <div className="pc-list y">
      {(k === 'deleted' ? f.deleted : f.notOurs).map((g) => (
        <article key={g.key} className="pc out del">
          <header className="pc-head"><div className="pc-pair"><span className="cv-badge lnv">LNV</span><b className="pc-title">{value(g.lnv.fields.Title)}</b>{g.rows.map(rowBtn)}
            <span className="muted">{source}: {value(g.recs[0]?.fields.Title)}</span><span className="st out">{k === 'deleted' ? <><Trash2 size={13} />Deleted</> : <><Ban size={13} />Not our client</>}</span></div></header>
          <div className="pc-out"><b className="fx-out-why">{k === 'deleted' ? 'Out of the LNV – the row is left out of the downloaded file' : 'Not our client – out of the LNV, a row on the “Not our client” sheet'}</b><span className="muted">{[value(g.lnv.fields['Film / album']), value(g.lnv.fields.Year), list(g.lnv.fields.ISRC).join(' | ')].filter(Boolean).join(' · ')}</span>
            {groupBtns(g)}</div>
        </article>))}
      {solosIn(k).map((x) => (
        <article key={x.key} className="pc out del">
          <header className="pc-head"><div className="pc-pair"><span className="cv-badge muso">{source} · {x.r.version ?? 'Version'}</span><button type="button" className="pc-title" onClick={() => openRec(x.r)}>{value(x.r.fields.Title)}</button>
            <span className="muted">beside no LNV row</span><span className="st out">{k === 'deleted' ? <><Trash2 size={13} />Deleted</> : <><Ban size={13} />Not our client</>}</span></div></header>
          <div className="pc-out"><b className="fx-out-why">{k === 'deleted' ? 'Gets no row in the LNV' : 'Not our client – no row in the LNV, a row on the “Not our client” sheet'}</b><span className="muted">{[value(x.r.fields['Film / album']), value(x.r.fields.Year), list(x.r.fields.ISRC).join(' | ')].filter(Boolean).join(' · ')}</span>
            {soloBtns(x)}</div>
        </article>))}
      {/* v3.6.0: the songs made from one ISRC, put here */}
      {typedIn(f.typed, k).map((t) => (
        <article key={t.key} className="pc out del">
          <header className="pc-head"><div className="pc-pair"><span className="cv-badge typed">From one ISRC</span><b className="pc-title">{t.data.title}</b><span className="mono muted">{t.data.isrc}</span></div></header>
          <div className="pc-out"><b className="fx-out-why">{typedNote(t)}</b>{typedBtns(t)}{typedActs(t)}</div>
        </article>))}
    </div>
  )
  const outList = () => (
    <div className="pc-list y">
      {f.out.map((o) => (
        <article key={o.key} className="pc out">
          <header className="pc-head"><div className="pc-pair"><span className="cv-badge muso">{source}</span><b className="pc-title">{value(o.recs[0]?.fields.Title)}</b><ArrowRight size={16} className="muted" />
            {o.rows.map(rowBtn)}<span className="st out"><X size={13} />Not a match</span></div></header>
          <div className="pc-out"><b className="fx-out-why">{o.text}</b><span className="muted">{[value(o.lnv.fields.Title), value(o.lnv.fields['Film / album']), value(o.lnv.fields.Year)].filter(Boolean).join(' · ')}</span>
            <button type="button" className="btn sm" disabled={busy} onClick={() => void putBack(o)} title="Take this answer back – the match is to check again"><Undo2 size={14} />Put back</button></div>
          {/* v2.5.14: its new row's Alternative work name and Alternate Film / album */}
          {o.why === 'new' && o.c && (() => { const r = o.c.muso.find((x) => x.part === 'original') ?? o.recs[0]; return r?.id != null && (
            <dl className="fam-main-fields pc-alts">{[...ALT_FIELDS].map((fl) => <div key={fl}><dt>{labelOf(fl)} <small className="muted">· its new row</small></dt><dd>{recAltPick(r, fl)}</dd></div>)}</dl>) })()}
        </article>))}
    </div>
  )

  // ---- how the song looks in the LNV: its rows as the download writes them, each value editable there
  const linesOf = (rs: CaseRecord[]) => rs.flatMap((r) => (r.id != null && lines.get(r.id)) || [])
  /** v2.5.14: a row linked to other songs – its Orginal Title names them (and its own song's Original unless it is
   *  it), its Track version is never Original. */
  const linkedRow = (keys: string[], kind: string, title: string, isOrig = kind === 'Original') => {
    const t = linkedNow(keys)
    return t.length ? { orig: originalTitle(isOrig ? null : mainTitleNow, t), kind: kind === 'Original' ? versionKindOf([title]) : kind } : { kind }
  }
  const rowPreview = (g: Group, label: string, tone: PreviewRow['tone'], note: string): PreviewRow => {
    const one = g.key === keepG?.key
    return { key: g.key, label, tone, note, ...linkedRow(linkKeysOfGroup(g), tone === 'keep' ? 'Original' : kindSaved(kindKeys(g)) ?? groupKind(g), titleFinal(g), tone === 'keep' || g.key === originalGroupOf(f)?.key), cells: Object.fromEntries(PREVIEW_FIELDS.map((fl) => {
      if (isTag(fl)) return [fl, { v: list(groupTag(g, fl).v), node: groupTagPick(g, fl) }]
      if (fl === 'Title') return [fl, { v: [titleFinal(g)], edit: (v: string[]) => chooseRowTitle(g, linesOf(g.trs), 'custom', v.join(', '), one) }]
      const fc = one ? choicesOf(merged!, fl, mergedRows, mergedAlts, true) : choicesOf(g, fl)
      // the Original's one row: the ISRCs of the rows and recordings merged into it join its ISRC cell (unless chosen)
      const v = one && fl === 'ISRC' && pickOf(pickKey(g.rows[0], fl)) == null && !g.lnv.isrc_text
        ? [...new Set([...fc.now, ...goneG.flatMap((x) => list(x.lnv.fields.ISRC)), ...solosIn('exact').flatMap((x) => list(x.r.fields.ISRC))])].filter((x) => !leftRow(g, [x]).length) : fc.now
      return [fl, { v, edit: (x: string[]) => choosePick(g, fl, x), blank: true }]
    })) }
  }
  const recPreview = (r: CaseRecord, label: string, tone: PreviewRow['tone'], note: string, alt = '', kind = 'Original', x?: Solo): PreviewRow => {
    const l = r.id != null ? lines.get(r.id) : undefined
    return { key: `r:${r.id}`, rec: r, label, tone, note, ...(r.id != null ? linkedRow([linkKeyOfRec(r)], kind, l ? finalOf(l) : value(r.fields.Title)) : { kind }), cells: Object.fromEntries(PREVIEW_FIELDS.map((fl) => isTag(fl)
      ? [fl, x ? { v: list(soloTag(x, fl).v), node: soloTagPick(x, fl) } : { v: [] }]
      : fl === 'Title'
      ? [fl, { v: [l ? finalOf(l) : value(r.fields.Title)], edit: l ? (v: string[]) => chooseTitle([l], 'custom', v.join(', ')) : undefined }]
      : ALT_FIELDS.has(fl) ? [fl, x && hasNewRow(x) ? { v: soloAlt(x, fl).now, edit: (v: string[]) => setAlt(x.r, fl, v), blank: true }
        : !x && tone === 'new' ? { v: recAlt(r, fl).now, edit: (v: string[]) => setAlt(r, fl, v), blank: true } : { v: fl === 'Alternate title' && alt ? [alt] : [] }]
        : [fl, { v: fl === 'Link' ? (r.link ? [r.link] : []) : shownOf(r, fl), edit: (v: string[]) => editing.save(r, fl, v) }])) }
  }
  const leadSolo = keepG ? undefined : solosIn('exact')[0]
  const merges = [...goneG.map(rowsLabel), ...solosIn('exact').filter((x) => x !== leadSolo).map((x) => `“${value(x.r.fields.Title)}”`)]
  const previewRows: PreviewRow[] = [
    ...(keepG ? [rowPreview(keepG, rowsLabel(keepG).replace(/, .*/, ''), 'keep', merges.length ? `Original · ${merges.join(', ')} merged into it` : 'Original')]
      : leadSolo ? [recPreview(leadSolo.r, 'New row', 'keep', merges.length ? `Original · ${merges.join(', ')} merged into it` : 'Original',
        solosIn('exact').slice(1).map((x) => value(x.r.fields.Title)).join(' | '), 'Original', leadSolo)] : []),
    ...f.version.map((g) => rowPreview(g, rowsLabel(g), 'version', `Other version · ${kindSaved(kindKeys(g)) ?? groupKind(g)}`)),
    ...solosIn('version').map((x) => recPreview(x.r, 'New row', 'new', `Other version · ${kindSaved([x.key]) ?? soloKind(x)}`, '', kindSaved([x.key]) ?? soloKind(x), x)),
    // v2.5.13: the matches sent to a new row – each song (or version) once, as the LNV gets it
    ...outRows(f.out).map(({ key, r, note }) => ({ ...recPreview(r, 'New row', 'new', note, '', r.version && !PLAIN.has(r.version) ? versionKindOf(list(r.fields.Title), r.version) : 'Original'), key })),
  ]
  /** v2.2: the Original's one row as the LNV gets it – the base the matches left are compared with. */
  const baseRow = keepG ? rowPreview(keepG, '', 'keep', '') : null

  // ---- v3.1.0: Copy details – the song's rows as the LNV gets them (the Original, its versions, the songs typed): the
  // fields ticked copied from one onto the versions ticked. An LNV row takes them as values picked for it (saved with
  // the Save bar), a recording beside no LNV row as its data corrected, a typed song as its form changed
  // v3.1.1: opened from To check – the Original to copy from, every match still to check ticked to paste into, first
  const [copying, setCopying] = useState<null | 'all' | 'todo'>(null)
  const groupOfKey = new Map([...(keepG ? [keepG] : []), ...f.version, ...f.todo].map((g) => [g.key, g]))
  const soloOfKey = new Map(solos.map((x) => [`r:${x.r.id}`, x]))
  /** v3.6.0: "Create new metadata". The Original's one row also gets the ISRCs of the rows and recordings merged into it
   *  (while its cell is not chosen): they stay when one of its own leaves. */
  const openSplit = (src: SplitSrc, isrc: string) => {
    const row = src.kind === 'lnv' && src.rows[0] === keepG?.rows[0] ? previewRows.find((r) => r.key === keepG.key) : undefined
    setSplitting({ src: { ...src, had: [...new Set([...src.had, ...(row?.cells.ISRC?.v ?? [])])] }, isrc })
  }
  /** The songs typed, or made from one ISRC (v3.6.0), that get a row of their own – in the preview too. */
  const typedRows: PreviewRow[] = [...typedIn(f.typed, 'original').filter((t) => t.data.split), ...typedIn(f.typed, 'version'), ...typedIn(f.typed, 'check')].map((t) => {
    const own = typedPlace(t) === 'original', links = own ? [] : linkedNow([typedLinkKey(t)])
    return { key: `t:${t.key}`, label: 'New row', tone: 'new', note: `Added by ${typedBy(t)} · ${own ? 'a song of its own' : typedPlace(t) === 'check' ? 'still to check' : 'under the song'}`,
      kind: own ? 'Original' : typedKind(t), orig: own ? t.data.title : originalTitle(mainTitleNow, links),
      cells: Object.fromEntries(PREVIEW_FIELDS.map((fl) => [fl, isTag(fl) ? { v: typedField(t.data, fl), node: typedTagPick(t, fl) } : { v: typedField(t.data, fl), edit: (v: string[]) => typedEdit(t, fl, v), blank: true }])) }
  })
  const typedCols = (): CopyCol[] => [...typedIn(f.typed, 'original'), ...typedIn(f.typed, 'version'), ...typedIn(f.typed, 'check')].map((t) => ({
    key: `t:${t.key}`, label: `Added by ${typedBy(t)}`, note: `${typedPlace(t) === 'original' && !t.data.split ? 'Original · merged into its row' : placeName(t)} – “${t.data.title}”`, tone: 'typed' as const, kind: typedPlace(t) === 'original' ? 'Original' : typedKind(t), orig: typedPlace(t) === 'original',
    values: Object.fromEntries(PREVIEW_FIELDS.map((fl) => [fl, typedField(t.data, fl)])), can: (fl: string) => typedEditable(fl) || isTag(fl) }))
  // v3.1.1: the matches still to check too – an LNV row as the LNV has it (a value pasted is what the row keeps, like its
  // pencil), a recording beside no LNV row as Muso has it (its data corrected)
  const todoRows = (): PreviewRow[] => [
    ...f.todo.map((g): PreviewRow => ({ key: g.key, label: `To check · ${rowsLabel(g).replace(/, .*/, '')}`, tone: 'version', kind: groupKind(g),
      note: `Still to check – “${value(g.lnv.fields.Title)}”`, cells: Object.fromEntries(PREVIEW_FIELDS.map((fl) => [fl, isTag(fl)
        ? { v: list(groupTag(g, fl).v) } : { v: lnvNow(g, fl).v, edit: (v: string[]) => choosePick(g, fl, v), blank: true }])) })),
    ...solosIn(null).map((x) => ({ ...recPreview(x.r, `To check · ${source} · ${x.r.version ?? 'Version'}`, 'version', `Still to check · beside no LNV row – “${value(x.r.fields.Title)}”`, '', soloKind(x), x), key: `r:${x.r.id}` })),
  ]
  const copyCols = (): CopyCol[] => [...previewRows.map((row): CopyCol => ({
    key: row.key, label: row.label, note: row.note, tone: row.tone === 'keep' ? 'keep' : row.tone === 'new' ? 'new' : 'version', kind: row.kind, orig: row.tone === 'keep',
    values: Object.fromEntries(PREVIEW_FIELDS.map((fl) => [fl, row.cells[fl]?.v ?? []])),
    can: (fl: string) => isTag(fl) ? groupOfKey.has(row.key) || soloOfKey.has(row.key) : !!row.cells[fl]?.edit,
  })), ...todoRows().map((row): CopyCol => ({
    key: row.key, label: row.label, note: row.note, tone: 'check', kind: row.kind,
    values: Object.fromEntries(PREVIEW_FIELDS.map((fl) => [fl, row.cells[fl]?.v ?? []])),
    can: (fl: string) => isTag(fl) ? groupOfKey.has(row.key) || soloOfKey.has(row.key) : !!row.cells[fl]?.edit,
  })), ...typedCols()]
  /** A typed song's form with these values – and why it cannot be saved so. */
  const typedNext = (c: PasteTodo) => {
    const t = c.key.startsWith('t:') ? f.typed.find((y) => `t:${y.key}` === c.key) : undefined
    if (!t) return null
    const next = Object.entries(c.values).reduce((data, [fl, v]) => typedPatch(data, fl, v), t.data)
    return { t, next, wrong: typedPatchProblem(next) }
  }
  const pasteProblem = (todo: PasteTodo[]) => todo.map(typedNext).flatMap((x) => x?.wrong ? [`“${x.t.data.title}”: ${x.wrong}`] : [])[0] ?? ''
  /** Values pasted into this song's versions (one song's Copy details, and – v3.9.0 – the album's): an LNV row's into the
   *  queue, a recording's data as items to save, a typed song's form as a save of its own. */
  const pasteInto: SongCopy['paste'] = (all, from) => {
    const items: CleanDecisionIn[] = [], typed: (() => Promise<boolean>)[] = []
    const rows = [...previewRows, ...todoRows()]
    for (const c of all) {
      const form = typedNext(c)
      if (form) {
        const { t, next } = form
        typed.push(async () => await commit([]) && await act(() => api.saveSong(clientId, next, { songs: [{ key: f.id, title: f.title }],
          text: `“${t.data.title}” (added by ${typedBy(t)}): ${Object.keys(c.values).map((fl) => labelOf(fl).toLowerCase()).join(', ')} ${from}` }, t.key, d.rev)))
        continue
      }
      const row = rows.find((r) => r.key === c.key), g = groupOfKey.get(c.key), x = soloOfKey.get(c.key), rec = x?.r ?? row?.rec
      for (const [fl, v] of Object.entries(c.values)) {
        if (isTag(fl)) { if (g) choosePick(g, fl, v.slice(0, 1)); else if (x) setSoloTag(x.r, fl, v[0] ?? ''); continue }
        // a recording's own data: corrected in one request with the others
        if (!g && rec?.id != null && fl !== 'Title' && !ALT_FIELDS.has(fl)) { items.push(editItem(rec, fl, v)); continue }
        row?.cells[fl]?.edit?.(v)
      }
    }
    return { items, typed }
  }
  const pasteCopy = async (from: CopyCol, to: CopyCol[], fields: string[], only: (col: string) => string[]) => {
    // v3.1.2: without the cells unticked
    const all = to.map((c): PasteTodo => ({ key: c.key, values: Object.fromEntries(only(c.key).map((fl) => [fl, from.values[fl] ?? []])) })).filter((c) => Object.keys(c.values).length)
    const wrong = pasteProblem(all)
    if (wrong) { toast(wrong, 'bad'); return false }
    const { items, typed } = pasteInto(all, `copied from ${from.label}`)
    setBusy(true)
    let ok = !items.length || await commit(items)
    for (const save of typed) if (ok) ok = await save()
    setBusy(false)
    if (!ok) return false
    toast(`${fields.map((fl) => labelOf(fl)).join(', ')} copied from ${from.label} into ${to.length} version${to.length === 1 ? '' : 's'}`, 'good')
    return true
  }
  // v3.9.0: for the album's Copy details and Bulk edit. A song whose Original is not chosen yet: the match the app suggests
  // as Original (else the main version's LNV row) stands for it
  const songCopy = (): SongCopy => {
    const cols = copyCols(), has = cols.some((c) => c.orig)
    const lead = has ? undefined : (f.todo.find((g) => g.def === 'exact') ?? (mainG && !mainG.cls ? mainG : undefined))?.key
    return { id: f.id, title: f.title, cols: cols.map((c) => c.key === lead ? { ...c, orig: true, kind: 'Original' } : c), problem: pasteProblem, paste: pasteInto }
  }
  useLayoutEffect(() => { probe?.(songCopy()) })

  // ---- v2.2: what the Original keeps – Muso's main version or the LNV row, field by field: asked once the first
  // match is put in Original, and from "What it keeps" any time. The choices are the values chosen in Goes into the LNV.
  // v2.5.0: a value typed or picked on the Original's LNV row before it went there (in To check) is that row's value –
  // offered (and kept) as the LNV's, also after Muso's is picked; the file's own value is offered beside it
  const edits = useRef(new Map<string, string[]>())
  const keepRows = (): { rows: KeepRow[]; same: string[] } => {
    const rows: KeepRow[] = [], same: string[] = []
    if (!keepG || !merged) return { rows, same }
    const ls = linesOf(keepG.trs), l = ls[0]
    if (l) {
      const fin = titleFinal(keepG), tk = `${keepG.key}|Title`
      if (fin && fin !== l.muso && fin !== l.lnv) edits.current.set(tk, [fin])
      const ed = edits.current.get(tk)?.[0]
      const lt = ed ?? l.lnv
      if (lt && norm(lt) !== norm(l.muso)) {
        const opts: KeepOption[] = [{ side: 'muso', text: l.muso, on: fin === l.muso, pick: () => chooseRowTitle(keepG, ls, 'muso', undefined, true) }]
        if (ed) {
          opts.push({ side: 'lnv', text: ed, edited: true, on: fin === ed, pick: () => chooseRowTitle(keepG, ls, 'custom', ed, true) })
          if (l.lnv && norm(l.lnv) !== norm(ed) && norm(l.lnv) !== norm(l.muso)) opts.push({ side: 'file', text: l.lnv, on: fin === l.lnv, pick: () => chooseRowTitle(keepG, ls, 'lnv', undefined, true) })
        } else opts.push({ side: 'lnv', text: l.lnv!, on: fin === l.lnv && fin !== l.muso, pick: () => chooseRowTitle(keepG, ls, 'lnv', undefined, true) })
        rows.push({ fl: 'Title', opts, other: opts.some((o) => o.on) ? null : fin })
      } else same.push('Title')
    }
    for (const fl of KEEP_FIELDS) {
      const fc = choicesOf(merged, fl, mergedRows, mergedAlts, true)
      const raw = list(main.fields[fl])
      const mv = fl === 'Link' && !raw.length && main.link ? [main.link] : raw
      const lv = fc.lv
      const own = fc.def.startsWith('i') && fc.ipis[Number(fc.def.slice(1))]?.from === 'the LNV'
      const lnvMode = lv.length ? (own ? fc.def : 'lnv') : 'blank'
      const mi = mv.length ? fc.opts.findIndex((v) => v.length > 0 && !differs(fl, v, mv)) : -1
      const ii = mv.length ? fc.ipis.findIndex((x) => x.from !== 'the LNV' && !differs(fl, x.raw, mv)) : -1
      // Muso's value the LNV's too: picking it keeps the LNV's
      const musoMode = mi >= 0 ? `m${mi}` : ii >= 0 ? `i${ii}` : mv.length && lv.length && !differs(fl, mv, lv) ? lnvMode : null
      const both = (fl === 'ISRC' || fl === 'Link') && fc.all.length > 0
      const ek = `${keepG.key}|${fl}`
      if (fc.now.length && ![musoMode, lnvMode, 'blank', ...(both ? ['all'] : [])].includes(fc.mode)) edits.current.set(ek, fc.now)
      const ed = edits.current.get(ek)
      const side = ed ?? lv
      if (!mv.length || !musoMode || (side.length && !differs(fl, mv, side))) { if (mv.length || side.length) same.push(labelOf(fl)); continue }
      const opt = (s: KeepOption['side'], mode: string, text: string): KeepOption => ({ side: s, text, on: fc.mode === mode, pick: () => choosePick(keepG, fl, fc.pickOf(mode)) })
      const opts = [opt('muso', musoMode, typedText(fl, mi >= 0 ? mv : ii >= 0 ? fc.ipis[ii].v : lv))]
      if (ed) {
        const edOn = !opts[0].on && fc.mode !== lnvMode && fc.mode !== 'blank' && fc.mode !== 'all' && !differs(fl, fc.now, ed)
        opts.push({ side: 'lnv', text: typedText(fl, ed), edited: true, on: edOn, pick: () => choosePick(keepG, fl, ed) })
        if (lv.length && lnvMode !== musoMode && differs(fl, lv, ed)) opts.push(opt('file', lnvMode, typedText(fl, fc.lvShown)))
      } else opts.push(opt('lnv', lnvMode, lv.length ? typedText(fl, fc.lvShown) : ''))
      if (both) opts.push(opt('all', 'all', typedText(fl, fc.all)))
      if ((lv.length || ed) && !NEVER_BLANK.has(fl)) opts.push(opt('blank', 'blank', ''))   // v2.3.2: neither – the cell left empty
      rows.push({ fl, opts, other: opts.some((o) => o.on) ? null : `${keepText(fc.keep, source)}: ${typedText(fl, fc.now) || '—'}` })
    }
    return { rows, same }
  }
  /** The rows the song's answers leave out of the LNV. */
  const leftOut = [...goneG.map((g) => `${rowsLabel(g)} – merged into LNV row ${keepG!.rows[0]}`), ...f.deleted.map((g) => `${rowsLabel(g)} – deleted`),
    ...solosIn('deleted').map((x) => `“${value(x.r.fields.Title)}” – deleted, no row`),
    ...typedIn(f.typed, 'deleted').map((t) => `“${t.data.title}” (${t.data.isrc}) – deleted, no row`),
    ...typedIn(f.typed, 'not_ours').map((t) => `“${t.data.title}” (${t.data.isrc}) – not our client, no row`),
    ...f.notOurs.map((g) => `${rowsLabel(g)} – not our client (the “Not our client” sheet)`),
    ...solosIn('not_ours').map((x) => `“${value(x.r.fields.Title)}” – not our client, no row (the “Not our client” sheet)`),
    // v2.5.13: the matches answered "not this one" that give this song no row
    ...[...new Map(f.out.filter((o) => o.why === 'mapped' || o.why === 'deleted' || o.why === 'not_ours').map((o) => [o.moved ?? o.c?.id ?? o.key, o])).values()]
      .map((o) => `“${value(o.recs[0]?.fields.Title)}” – ${o.why === 'mapped' ? o.text.replace(/^Mapped/, 'mapped') : o.why === 'deleted' ? 'deleted, no row' : 'not the client’s, no row'}`)]

  // what "Delete" takes out: every LNV row the songs are matched to – not only the match it was pressed on
  const delRows = deleting ? [...new Set(cards.filter((g) => g.entries.some((e) => deleting.some((c) => c.id === e.c.id))).flatMap((g) => g.rows))].sort((a, b) => a - b) : []
  const suggested = f.todo.filter((g) => g.def === 'exact')
  const prog = progressOf(p, f, completed ? [familyKey(f)] : [])
  const todo = prog.left
  // the last match checked: said once – and the song's preview in the LNV opens, to save it to the LNV
  const before = useRef(todo)
  useEffect(() => {
    if (!probe && before.current > 0 && !todo && prog.total > 0) {
      toast(`All ${prog.total} matches of “${f.title}” are checked – see how it looks in the LNV, then save it`, 'good')
      if (!completed) setPreviewing(true)
    }
    before.current = todo
  }, [todo])   // eslint-disable-line react-hooks/exhaustive-deps
  const open = openOf(p, f)
  const counts: [Kind | 'deleted' | 'notours', string, number][] = [['todo', 'To check', open.todo], ['exact', 'Original', open.exact], ['version', 'Other version', open.version],
    ...(open.notOurs ? [['notours', 'Not our client', open.notOurs] as [ 'notours', string, number]] : []), ['deleted', 'Deleted', open.deleted]]
  const none = (k: Kind) => !colsOf(k).length
  /** Saved to the LNV: the song is marked completed (its preview seen) – or taken back. Asked on the way to another
   *  song: it opens once saved. */
  const markComplete = async (on: boolean) => {
    setBusy(true)
    const ok = await commit([{ key: completeKey(f), choice: on ? 'yes' : null,
      log: { group: completeKey(f), songs: [{ key: f.id, title: f.title }], text: on ? `“${f.title}” saved to the LNV – completed` : `“${f.title}”: completed taken back` } }])
    setBusy(false)
    if (!ok) return
    toast(on ? `“${f.title}” is saved to the LNV – completed. Preview in LNV shows it again any time` : `“${f.title}” is not completed any more`, 'good')
    if (on) {
      setPreviewing(false)
      const go = leaving
      setLeaving(null)
      go?.()
    }
  }
  // ---- v3.7.0: the Other versions with the Original's ISRC – checked again before the song is saved
  const [rechecking, setRechecking] = useState(false)
  const keepRow = previewRows.find((r) => r.tone === 'keep')
  const versionRows = (): RecheckRow[] => [...f.version.map((g) => g.key), ...solosIn('version').map((x) => `r:${x.r.id}`), ...typedIn(f.typed, 'version').map((t) => `t:${t.key}`)].flatMap((k) => {
    const r = [...previewRows, ...typedRows].find((x) => x.key === k), v = (fl: string) => r?.cells[fl]?.v ?? []
    return r ? [{ key: k, keys: k.startsWith('r:') ? [`m${k.slice(2)}`] : k.startsWith('t:') ? [typedLinkKey(f.typed.find((t) => `t:${t.key}` === k)!)] : (groupOfKey.get(k)?.rows ?? []).map(String), label: r.label, kind: r.kind, title: v('Title').join(', '), film: v('Film / album').join(', '), singers: v('Singer').join(', '), isrcs: v('ISRC'),
      canMove: !f.typed.some((t) => `t:${t.key}` === k && t.data.split) }] : []
  })
  const originalIsrcs = keepRow ? [...(keepRow.cells.ISRC?.v ?? []), ...(keepG ? [] : solosIn('exact').flatMap((x) => list(x.r.fields.ISRC))),
    ...typedIn(f.typed, 'original').filter((t) => !t.data.split).flatMap((t) => typedField(t.data, 'ISRC'))] : []
  const sharedNow = sharedWith(originalIsrcs, versionRows(), d.same_isrc)
  /** The answers of the recheck: the ones moved are merged into the Original (their titles in its Alternative work name),
   *  the others keep it (never asked again for this ISRC) – then the song can be saved to the LNV. */
  const saveRechecked = async (answers: Record<string, RecheckAnswer>) => {
    const moved = sharedNow.filter((r) => answers[r.key] === 'original'), kept = sharedNow.filter((r) => answers[r.key] !== 'original')
    for (const r of moved) {
      const t = f.typed.find((x) => `t:${x.key}` === r.key)
      if (t && !await typedSave(t, { place: 'original', kind: '' }, `“${t.data.title}” is in Original – merged into the song’s row`)) return
    }
    const gs = f.version.filter((g) => moved.some((r) => r.key === g.key)), xs = solosIn('version').filter((x) => moved.some((r) => r.key === `r:${x.r.id}`))
    if (gs.length || xs.length) set((q) => {
      let out = gs.reduce((acc, g) => chooseClass(acc, d, g, 'exact'), q)
      out = xs.reduce((acc, x) => chooseSoloClass(acc, d, x, 'exact'), out)
      const final = keepRow!.cells.Title?.v.join(', ') ?? '', home = keepG ?? gs[0]
      // the Original was a recording's row: the LNV row moved in is the song's row now – the Original's title stays on it
      if (!keepG && home) home.rows.forEach((row) => { const k = pickKey(row, 'Title'); out = { ...out, picks: put(out.picks, k, final, d.picks[k] ?? null) } })
      // an ISRC corrected on a row moved in: the Original gets the corrected one, not the file's
      if (home && gs.some((g) => pickOf(pickKey(g.rows[0], 'ISRC')) != null)) {
        const all = [...new Set([...originalIsrcs, ...moved.flatMap((r) => r.isrcs)])]
        home.rows.forEach((row) => { const k = pickKey(row, 'ISRC'); out = { ...out, picks: put(out.picks, k, all.length === 1 ? all[0] : all, d.picks[k] ?? null) } })
      }
      // the Alternative work name fills itself with the files' titles; one chosen by hand – or a title typed – is added to it
      const altKey = keepG ? pickKey(keepG.rows[0], 'Alternate title') : null
      const chosen = keepG ? pickOf(altKey!) : leadSolo ? altOwn(leadSolo.r, 'Alternate title') : undefined
      const typed = gs.filter((g) => rowTitle(g) && ![value(g.lnv.fields.Title), ...g.recs.map((r) => value(r.fields.Title))].includes(titleFinal(g)))
      const names = moved.filter((r) => gs.some((g) => g.key === r.key) || xs.some((x) => `r:${x.r.id}` === r.key)).map((r) => r.title)
      if (chosen != null || (keepG && typed.length)) {
        const alt = withNames(chosen != null ? list(chosen).join(' | ') : (keepRow!.cells['Alternate title']?.v ?? []).join(' | '), final, names)
        if (keepG) keepG.rows.forEach((row) => { const k = pickKey(row, 'Alternate title'); out = { ...out, picks: put(out.picks, k, alt, d.picks[k] ?? null) } })
        else if (home) home.rows.forEach((row) => { const k = pickKey(row, 'Alternate title'); out = { ...out, picks: put(out.picks, k, alt, d.picks[k] ?? null) } })
        else { const k = altKeyOf(leadSolo!.r, 'Alternate title'); out = { ...out, tags: put(out.tags ?? {}, k, alt, d.tags?.[k] ?? null) } }
      }
      return out
    })
    await new Promise((r) => window.setTimeout(r, 0))   // (the queue has them: they are saved with the song)
    setBusy(true)
    const ok = await commit(keepItems(kept, { key: f.id, title: f.title }, d.same_isrc))
    setBusy(false)
    if (!ok) return
    setRechecking(false)
    toast([moved.length && `${n(moved.length)} moved to Original as an alternate title`, kept.length && `${n(kept.length)} kept in Other version with the same ISRC`].filter(Boolean).join(' · ') + ' – the song can be saved to the LNV', 'good')
  }
  const recheckSongs = () => {
    setRechecking(false); setPreviewing(false); setLeaving(null)
    window.setTimeout(() => jump('fam-version'), 60)
  }
  // every match checked, not saved to the LNV yet: before another song opens, the preview again (v2.3.0)
  const ready = todo === 0 && prog.total > 0 && !completed
  useEffect(() => {
    if (!leaveGuard) return
    leaveGuard.current = (go) => {
      if (!ready || skipped?.has(f.id)) return false
      setLeaving(() => go)
      setPreviewing(true)
      return true
    }
    return () => { leaveGuard.current = null }
  })
  const closePreview = () => { setPreviewing(false); setLeaving(null) }
  const goOn = () => { const go = leaving; skipped?.add(f.id); setPreviewing(false); setLeaving(null); go?.() }
  /** The section's head: its name and count, what it means, and the X / Y choice for the two that scroll either way. */
  const axisBtns = (
    <span className="axis" role="group" aria-label="How the possible matches and other versions scroll">
      <button type="button" className={axis === 'x' ? 'on' : ''} aria-pressed={axis === 'x'} onClick={() => setAxis('x')} title="Muso and LNV side by side in one table – scroll across (X)"><ArrowLeftRight size={14} />X scroll</button>
      <button type="button" className={axis === 'y' ? 'on' : ''} aria-pressed={axis === 'y'} onClick={() => setAxis('y')} title="One card per match, Muso beside the LNV row – scroll down (Y)"><ArrowUpDown size={14} />Y scroll</button>
    </span>
  )

  if (probe) return null
  return (
    <MusoContext.Provider value={editing}>
    <SplitContext.Provider value={{ open: openSplit, busy }}>
    <div ref={root} className={`sm-detail rv-case fam ${secHelp ? '' : 'terse'} ${embed ? 'embed' : ''}`}>
      {/* two lines: the song, where it is and what to do with it – then its counts; Undo and Delete in its ⋯ */}
      <div className="sm-detail-top fam-top">
        <div className="sm-detail-nav">
          {embed?.no}
          <h3 title={f.title}>{f.title}</h3>
          <StatusChip status={prog.status} done={prog.done} total={prog.total} />
          {updated && <span className="muted fam-upd" title={`Last updated ${whenText(updated, true)}`}><Clock size={13} />{whenText(updated)}</span>}
          <span className="grow" />
          {!embed && <><span className="muted rv-pos">{n(pos)} of {n(total)}</span>
          <button type="button" className="sm-nav" disabled={pos <= 1} onClick={prev} title="Previous song (↑)"><ArrowLeft size={15} /></button>
          <button type="button" className="sm-nav" disabled={pos >= total} onClick={next} title="Next song (↓)"><ArrowRight size={15} /></button></>}
          {wideBtn}
          <button type="button" className={`btn sm ${!todo && !completed ? 'primary' : ''}`} onClick={() => setPreviewing(true)} title="How this song looks in the downloaded LNV – change a value there, then save it to the LNV"><Eye size={14} />Preview in LNV</button>
          <button type="button" className="btn sm fam-add" disabled={busy} onClick={() => setAdding({})} title="Add a song to this one – from the sheets, or typed"><Plus size={14} /><span className="lbl">Add a song</span></button>
          <SongMenu items={[
            ...(embed?.copy ? [{ icon: <Copy size={15} />, label: 'Copy details to other songs', note: 'From this song into the other songs of the album – with a preview first', onClick: embed.copy }] : []),
            { icon: <Undo2 size={15} />, label: 'Undo a change', note: 'The changes made to this song – undo any of them', onClick: () => showUndo(f.id) },
            { icon: <Trash2 size={15} />, label: 'Delete this song', note: 'Nothing of it goes into the LNV – it is listed under Deleted songs, from where it maps back', danger: true, disabled: busy, onClick: () => setDeleting(f.cases) },
          ]} />
        </div>
        <div className="fam-counts">
          {counts.map(([k, label, x]) => <a key={k} href={`#fam-${k}`} onClick={(e) => jump(`fam-${k}`, e)} className={`fam-count ${k === 'todo' ? (x ? 'todo' : 'checked') : k}`}>{label} <b>{n(x)}</b></a>)}
          <span className="fam-count checked">Checked <b>{n(checkedIn(p, f))}</b></span>
          {linkedHere.length > 0 && <a href="#fam-linked" onClick={(e) => jump('fam-linked', e)} className="fam-count version" title="Other songs’ matches that are versions of this one too">Linked <b>{n(linkedHere.length)}</b></a>}
          {f.out.length > 0 && <a href="#fam-out" onClick={(e) => jump('fam-out', e)} className="fam-count gone" title="Matches you said are not this song">Not a match <b>{n(f.out.length)}</b></a>}
          {f.cases.length > 1 && <span className="muted fam-songs" title={`${n(f.cases.length)} ${source} songs under this name`}>{n(f.cases.length)} {source} songs</span>}
          <WebMark />
          <span className="grow" />
          {!embed && <button type="button" className={`rv-text-btn sec-help ${secHelp ? 'on' : ''}`} onClick={() => setSecHelp(!secHelp)} aria-pressed={secHelp}
            title={secHelp ? 'Hide the guide – how to check a song' : 'Show the guide – how to check a song. What each section means is behind its “i”'}><Info size={14} />{secHelp ? 'Hide guide' : 'Guide'}</button>}
        </div>
      </div>

      <div className="rv-scroll">
        {/* the main version: on top, everything below is compared with it */}
        <section className="fam-main">
          <div className="fam-main-head">
            <span className="cv-badge muso">{source} · Main version</span>
            <button type="button" className="fam-main-title" onClick={() => openRec(main)} title="Everything the sheet holds for it">{value(main.fields.Title)}<ChevronRight size={15} /></button>
            {main.version && <span className="cv-tag main">{main.version}</span>}
            <small className="muted fam-main-why" title={plainMain ? 'The oldest recording with no remix, lofi or other tag' : 'No plain recording – the oldest version stands as the main one'}>{plainMain ? 'the oldest recording with no remix, lofi or other tag' : 'no plain recording – the oldest version stands as the main one'}</small>
            <span className="grow" />
            {mainWhere()}
            <button type="button" className="rv-text-btn fam-main-fold" onClick={() => setMainOpen(!mainOpen)} aria-expanded={mainOpen}>
              {mainOpen ? <><ChevronUp size={14} />Hide details</> : <><ChevronDown size={14} />Show details</>}</button>
          </div>
          {mainOpen && <dl className="fam-main-fields">
            {MUSO_SHOWN.slice(1).map((fl) => (
              <div key={fl}><dt>{labelOf(fl)}</dt><dd className={fl === 'ISRC' ? 'mono' : ''} title={value(main.fields[fl])}><Listed r={main} fl={fl} source={source} /></dd></div>
            ))}
            <div><dt>Link</dt><dd><MusoField r={main} f="Link">{hasLink([main]) ? <Links urls={[main.link]} /> : <span className="muted">—</span>}</MusoField></dd></div>
          </dl>}
        </section>

        {/* how the screen works: with Help on, like the sections' explanations – off, the tables get the room */}
        {secHelp && !embed && <Guide id="family-v20" title="How to check a song" steps={[
          <>On top: the song's <b>main version</b> – the oldest {source} recording with no remix, lofi or other tag. Every match is compared with it in <b>To check</b>; what differs is yellow.</>,
          <>Under each match: <b>Original</b> (it is the song itself) · <b>Other version</b> (a remix, lofi …) · <b>New row to LNV</b> · <b>Also a version of</b> · <b>Map to another song</b> · <b>Not our client</b> (out of the LNV, on its own sheet) · <b>Delete</b> (out of the LNV). The ringed button is the app's suggestion – the main version's ISRC is Original. <b>Match on</b> beside Copy details orders the matches.</>,
          <><b>Original</b> starts empty. The first match put there is the song's <b>one row</b> in the LNV: pick what it keeps – {source}'s value or the LNV's – and the matches left are compared with it. The titles of the ones put there after it go into its Alternative work name, their ISRCs into its ISRC cell.</>,
          <><b>Other version</b>: a row of its own each, right under the Original – the LNV row stays a row, a {source} recording beside no LNV row gets a new row. It first asks what kind of <b>Version</b> it is (Lofi, Remix, Male version … – the title's kind ringed); a kind the list lacks can be added there, for every user.</>,
          <>Each match checked adds to <b>Checked</b>. When none is left to check, <b>Preview in LNV</b> opens: change what needs changing, then <b>Save to LNV</b> – the song is completed. The preview opens again any time.</>,
        ]} />}

        <section className="fam-sec todo" id="fam-todo">
          <header className="fam-sec-head">
            <div className="grow">
              <h4>To check : {n(open.todo)}<InfoTip wide label="What “To check” means"><>Every match of the song not checked yet, against {baseRow ? <>the <b>Original</b> on the left – the values the LNV keeps on {rowsLabel(keepG!).replace(/, .*/, '')}</> : 'the main version on the left'} – each LNV row as the LNV has it (its pencil changes the LNV row), with how many of its fields match. Put each in <b>Original</b>, <b>Other version</b> or <b>Delete</b> it.<span className="fam-legend"><span><i className="fam-sw dm" />differs from {baseRow ? 'the Original' : 'the main version'}</span>
                {d.ipi && <span><i className="fam-sw ipi" /><b>IPI List</b> – the member’s real name (PA) in the IPI / CAE list, which goes into the LNV</span>}</span></></InfoTip></h4>
            </div>
            {!none('todo') && orderPick('todo')}
            {!none('todo') && <button type="button" className="btn sm fam-copy-btn" disabled={busy || copyCols().length < 2} onClick={() => setCopying('todo')}
              title={copyCols().length < 2 ? 'Copy details needs two rows of this song' : keepG ? 'Copy fields from the Original onto the matches to check – many fields, many matches at once, with a preview first' : 'Copy fields from one match onto the others – with a preview first'}><Copy size={14} />Copy details{keepG ? ' from the Original' : ''}</button>}
            {!none('todo') && <Nav sc={acrossT} what="matches to check" />}
            {suggested.length > 1 && !f.exact.length && <button type="button" className="btn sm" disabled={busy} onClick={() => allOriginal(suggested)} title="Each match with the main version’s ISRC into Original – the first one (lowest LNV row) is the song’s row"><CheckCheck size={14} />All {n(suggested.length)} with the main version’s ISRC → Original</button>}
          </header>
          {none('todo') ? <p className="cv-none">{prog.total ? <><CircleCheck size={15} /> Every match is checked{completed ? ' – the song is completed' : <> – <button type="button" className="rv-text-btn" onClick={() => setPreviewing(true)}>see it in the LNV and save it</button></>}.</> : 'No match for this song name.'}</p>
            : table('todo', colsOf('todo'), acrossT)}
        </section>

        <section className="fam-sec exact" id="fam-exact">
          <header className="fam-sec-head">
            <div className="grow">
              <h4>Original : {n(open.exact)}<InfoTip wide label="What “Original” means"><>The song itself – one row in the LNV, shown once: pick what it keeps in <b>Goes into the LNV</b>. The ones put here after it are marked <b>Alternative title</b> – their titles go into its Alternative work name, their ISRCs into its ISRC cell.</></InfoTip></h4>
            </div>
            {!none('exact') && <Nav sc={across} what="Original" />}
          </header>
          {none('exact') ? <p className="cv-none">Nothing here yet – press <b>Original</b> under a match above. The first one put here is the song’s row in the LNV.</p> : table('exact', colsOf('exact'), across)}
        </section>

        <section className="fam-sec version" id="fam-version">
          <header className="fam-sec-head">
            <div className="grow">
              <h4>Other version : {n(open.version)}<InfoTip wide label="What “Other version” means"><>The song’s other versions – remix, lofi, unplugged … – each a row of its own right under the Original, the main version’s title beside it. An LNV row and its {source} recording are one column: pick what the LNV keeps – where {source} has another value it is shown under it. A recording beside no LNV row gets a new row.</></InfoTip></h4>
            </div>
            {!none('version') && orderPick('version')}
            {!none('version') && <button type="button" className="btn sm fam-copy-btn" disabled={busy || copyCols().length < 2} onClick={() => setCopying('all')}
              title="Copy fields from the Original or a version onto other versions of this song – with a preview first"><Copy size={14} />Copy details</button>}
            {!none('version') && axis === 'x' && <Nav sc={acrossV} what="other versions" />}
            {!none('version') && axisBtns}
          </header>
          {none('version') ? <p className="cv-none">Nothing here yet – press <b>Other version</b> under a match above.</p>
            : axis === 'x' ? table('version', colsOf('version'), acrossV) : cardsOf()}
        </section>

        {/* v2.5.14: the other songs' matches linked to this one – Other versions of it too */}
        {linkedHere.length > 0 && (
          <section className="fam-sec version vo-sec" id="fam-linked">
            <header className="fam-sec-head"><div className="grow"><h4>Other version · linked from other songs : {n(linkedHere.length)}<InfoTip wide label="What “Other version · linked from other songs” means"><>Matches of other songs that are versions of this one too (a medley, a mashup …). Each keeps its row under its own song; its Orginal Title names this song as well, with | between.</></InfoTip></h4></div></header>
            <div className="pc-list y">{linkedHere.map((x) => (
              <article key={x.key} className="pc on vo-card">
                <header className="pc-head"><div className="pc-pair">
                  <span className="cv-badge keep">Other version · linked</span><b className="pc-title">{x.title}</b>
                  {x.rows.length ? x.rows.map(rowBtn) : x.g || x.x ? <span className="muted">beside no LNV row</span> : null}
                  <span className="muted">{norm(x.from.title) === norm(x.title) ? x.where : `In “${x.from.title}” · ${x.where}`}</span></div></header>
                <div className="pc-out"><span className="muted">{[x.film, x.isrc && `ISRC ${x.isrc}`].filter(Boolean).join(' · ')}</span>
                  <span>Orginal Title: <b>{linkedOrig(x)}</b></span>
                  <button type="button" className="btn sm" disabled={busy} onClick={() => void unlink(x)} title={`“${x.title}” stays in “${x.from.title}” – only its link to this song goes`}><X size={14} />Unlink</button></div>
              </article>))}</div>
          </section>
        )}

        {open.notOurs > 0 && (
          <section className="fam-sec deleted notours" id="fam-notours">
            <header className="fam-sec-head"><div className="grow"><h4>Not our client : {n(open.notOurs)}<InfoTip wide label="What “Not our client” means"><>Not the client’s song: out of the client’s LNV – each one is a row of the <b>Not our client</b> sheet in the downloaded LNV, and listed under <b>Not our client</b> at the top. Press the lit <b>Not our client</b> to check it again.</></InfoTip></h4></div></header>
            {deletedList('not_ours')}
          </section>
        )}

        {open.deleted > 0 && (
          <section className="fam-sec deleted" id="fam-deleted">
            <header className="fam-sec-head"><div className="grow"><h4>Deleted : {n(open.deleted)}<InfoTip wide label="What “Deleted” means"><>Out of the LNV: the LNV row is left out of the downloaded file, a recording gets no row. Press the lit <b>Delete</b> to check it again.</></InfoTip></h4></div></header>
            {deletedList()}
          </section>
        )}

        {f.out.length > 0 && (
          <section className="fam-sec gone" id="fam-out">
            <header className="fam-sec-head"><div className="grow"><h4>Not a match : {n(f.out.length)}<InfoTip wide label="What “Not a match” means"><>Matches you said are not this song – a new row, mapped onto another song, or the row is another song’s.</></InfoTip></h4></div></header>
            {outList()}
          </section>
        )}

        {f.typed.length > 0 && (
          <section className="fam-sec" id="fam-typed">
            <header className="fam-sec-head"><div className="grow"><h4>Added by you : {n(f.typed.length)}<InfoTip wide label="What “Added by you” means"><>Songs typed with <b>Add a song</b>. Songs made with <b>Create new metadata</b> are here too. Each typed song shows in <b>Original</b> (merged into the song’s row) or <b>Other version</b> (a new row of its own) too – a change made here shows there, and the other way round.</></InfoTip></h4></div></header>
            <div className="ty">{f.typed.map((t) => (
              <TypedCard key={t.key} t={t} busy={busy} edit={() => typedOpenEdit(t)} remove={() => void typedRemove(t)} field={(fl) => typedPen(t, fl)}>
                {typedBtns(t)}{typedPlace(t) === 'version' && typedKindPick(t)}<small className="fx-hint">{typedNote(t)}</small>{typedPlace(t) === 'version' && typedLink(t)}
              </TypedCard>))}</div>
          </section>
        )}

        {f.rest.length > 0 && (
          <Part id="fam-rest" initial={false} title={`Other ${source} recordings – beside no LNV row (${n(f.rest.length)})`}
            note="Each gets a row of its own naming the original, once its song is linked or added">
            <div className="fr">
              {f.rest.map(({ c, r }) => (
                <div key={r.id} className="fr-row">
                  <div className="fr-rec">
                    <button type="button" className="rv-ver-open" onClick={() => openRec(r)}>{value(r.fields.Title)}</button>
                    <span className={`cv-tag ${r === main ? 'main' : ''}`}>{r === main ? 'Main version' : r.version ?? 'Version'}</span>
                    <small className="muted">{[value(r.fields['Film / album']), value(r.fields.Year).slice(0, 4), list(r.fields.ISRC)[0]].filter(Boolean).join(' · ')}</small>
                  </div>
                  <div className="fr-set">
                    {titlePick([r.id], () => setMapping({ c, rec: r, recs: c.muso.filter((x) => x.in) }))}
                    {recLink(r)}
                    {/* v2.5.14: its row's Alternative work name and Alternate Film / album */}
                    <div className="fr-alts">{[...ALT_FIELDS].map((fl) => <div key={fl} className="fr-alt"><span className="muted">{labelOf(fl)}</span>{recAltPick(r, fl)}</div>)}</div>
                    {(r.moved || hasRemark([r])) && <div className="fr-remark"><span className="muted">{r.moved ? <>Mapped from “{r.moved.from}” · Remark</> : 'Remark'}</span><RemarkPick d={d} now={remarkOf(d, [r])} busy={busy} pick={(x) => void setRemark([r], x)} /></div>}
                  </div>
                </div>
              ))}
            </div>
          </Part>
        )}
      </div>

      {mapping && <MapDialog c={mapping.c} rec={mapping.rec} recs={mapping.recs} targets={targets} source={source} save={commit} family={f.id.slice(2)} wasOf={wasOf} levelOf={(x) => entries.find((e) => e.rec.id === x || e.tr.id === x)?.match}
        move={mapping.t && ((to) => typedMove(mapping.t!, to))}
        close={() => setMapping(null)} done={(all, t) => { if (mapping.t) return; toast(`${all ? 'Every version' : 'The version'} now belongs to “${t.title}” (LNV row ${t.row})`, 'good') }} />}
      {keeping && keepG && merged && (() => { const k = keepRows(); return <KeepDialog rows={k.rows} same={k.same} source={source} row={rowsLabel(keepG).replace(/, .*/, '')} close={() => setKeeping(false)}
        tags={SONG_TAGS.map((fl) => <div key={fl} className="keep-tag-r"><b>{fl}</b>{groupTagPick(keepG, fl)}</div>)} /> })()}
      {opened !== null && f.recs[opened] && <VersionDetails r={f.recs[opened]} main={main} at={opened} total={f.recs.length} source={source} go={setOpened} close={() => setOpened(null)} />}
      {openedRow !== null && <LnvRowDetails row={openedRow} rows={rows} go={setOpenedRow} close={() => setOpenedRow(null)} />}
      {linking && <LinkSongs what={linking.what} ownName={f.title} targets={linkAll.filter((x) => x.key !== familyKey(f))} now={linkedOf(vo, linking.keys)} ownTitle={linking.own} busy={busy} byAlbum={byAlbum}
        close={() => setLinking(null)} save={(picked) => void saveLinks(linking, picked)} />}
      {copying && (() => {
        // v3.3.0: in the order "Match on" asks (the Original first)
        const raw = copyCols(), recOfCopy = (c: CopyCol) => groupOfKey.get(c.key)?.lnv ?? soloOfKey.get(c.key)?.r ?? null
        const all = [...raw.filter((c) => c.tone === 'keep'), ...orderByMatch(raw.filter((c) => c.tone !== 'keep'), orderOn, main, recOfCopy)]
        const todoKeys = new Set(todoRows().map((r) => r.key))
        const cols = copying === 'todo' ? [...all.filter((c) => c.tone === 'keep'), ...all.filter((c) => todoKeys.has(c.key)), ...all.filter((c) => c.tone !== 'keep' && !todoKeys.has(c.key))] : all
        const from = copying === 'todo' ? all.find((c) => c.tone === 'keep')?.key : undefined
        return <CopyDetails song={f.title} cols={cols} fields={PREVIEW_FIELDS.map((fl) => ({ id: fl, label: labelOf(fl), mono: fl === 'ISRC' }))} apply={pasteCopy} close={() => setCopying(null)}
          start={from} startTo={copying === 'todo' ? cols.filter((c) => todoKeys.has(c.key) && c.key !== from).map((c) => c.key) : undefined} />
      })()}
      {splitting && (() => {
        const { src, isrc, edit } = splitting, home = homeOf(f)?.answer.song
        const g = src.kind === 'lnv' ? f.groups.find((x) => x.rows[0] === src.rows[0]) : undefined
        const r = src.kind === 'muso' ? f.recs.find((x) => x.id === src.id) ?? main : g?.lnv
        const base = g ?? keepG ?? originalGroupOf(f)
        // what is on screen for it: the row as the LNV gets it – a recording as Muso has it
        const shown = { ...Object.fromEntries([...FIELDS, 'Duration'].map((fl) => [fl, r ? shownOf(r, fl) : []])),
          ...(copyCols().find((c) => c.key === (g?.key ?? `r:${r?.id}`))?.values ?? {}) }
        return <NewMetadata stage={1} clientId={clientId} src={src} isrc={isrc} base={base?.rows[0] ?? null} shown={shown} edit={edit?.data} to={edit?.data.to ?? home ?? ''} toTitle={f.title} lists={d.song_lists} close={() => setSplitting(null)}
          songs={linkAll.filter((x) => x.key !== familyKey(f)).map((x) => ({ key: x.key, title: x.title, note: [x.film, x.where !== 'Songs' && x.where].filter(Boolean).join(' · ') }))}
          save={async (data, also) => {
            const ok = await commit([]) && await act(() => api.saveSong(clientId, data, { songs: [{ key: f.id, title: f.title }],
              text: edit ? `“${data.title}” (from ISRC ${isrc}) corrected – ${placeName({ data })}` : `New metadata from ISRC ${isrc}: “${data.title}” – ${placeName({ data })}` }, edit?.key, d.rev, also))
            if (ok) toast(`“${data.title}” (${isrc}): ${placeName({ data })}${edit ? '' : ` – the ISRC left “${src.title || f.title}”`}`, 'good')
            return ok
          }} />
      })()}
      {adding && <AddSong f={f} families={families} loose={loose} gone={gone} d={d} p={p} edit={adding.edit} commit={commit} act={act} close={() => setAdding(null)} done={(t) => toast(t, 'good')} />}
      <ConfirmDialog open={!!deleting} title={deleting && deleting.length > 1 ? `Delete the ${n(deleting.length)} songs of “${f.title}”?` : `Delete “${deleting?.[0]?.title ?? ''}”?`}
        confirmLabel="Delete" onCancel={() => setDeleting(null)} onConfirm={() => del(deleting ?? [])}>
        <p>Nothing of {deleting && deleting.length > 1 ? 'these songs' : 'this song'} – {deleting?.reduce((t, c) => t + c.muso.length, 0) ?? 0} {source} recording{(deleting?.reduce((t, c) => t + c.muso.length, 0) ?? 0) === 1 ? '' : 's'} – goes into the LNV: no link, no new row.
          {' '}It is listed under <b>Deleted songs</b>, from where you can put it back to its exact or possible match, or map it to another song.</p>
        {delRows.length > 0 && <p>{delRows.length > 1 ? <>All its matches leave: <b>LNV rows {delRows.join(', ')}</b>.</> : <>Its match leaves: <b>LNV row {delRows[0]}</b>.</>} The LNV rows themselves stay in the LNV.</p>}
      </ConfirmDialog>
      {/* v2.2.1: put in Other version – what kind of version it is first (or its kind changed) */}
      {kindAsk && <KindDialog kinds={kinds} auto={kindAsk.auto} now={kindAsk.now} change={!!kindAsk.change}
        what={kindAsk.g ? `${rowsLabel(kindAsk.g)} – “${titleFinal(kindAsk.g)}”` : kindAsk.x ? `“${value(kindAsk.x.r.fields.Title)}”${kindAsk.x.main ? ' (the main version)' : ''}`
          : kindAsk.t ? `“${kindAsk.t.data.title}” (added by ${typedBy(kindAsk.t)})` : ''}
        from={kindAsk.change ? null : kindAsk.t ? ({ original: 'exact', not_ours: 'not_ours', deleted: 'deleted' } as Record<string, MatchClass>)[typedPlace(kindAsk.t)] ?? null : (kindAsk.g ?? kindAsk.x)?.cls ?? null}
        add={(name) => addKind(name, kinds)} fail={(e) => toast(e, 'bad')} close={() => setKindAsk(null)}
        pick={(kind) => {
          const k = kindAsk
          setKindAsk(null)
          if (k.t) { void typedSave(k.t, { place: 'version', kind }, `“${k.t.data.title}” is an Other version · ${kind} – a row of its own`); return }
          if (k.change) { set((q) => withKind(q, k.g ? kindKeys(k.g) : [k.x!.key], kind)); toast(`Version: ${kind}`, 'good'); return }
          move({ g: k.g, x: k.x, to: 'version', kind })
        }} />}
      {/* the second confirmation: a match moved to another section (or unchecked) */}
      <ConfirmDialog open={!!moving} tone={isOut(moving?.to) ? 'danger' : 'primary'} onCancel={() => setMoving(null)} onConfirm={() => { if (moving) move(moving) }}
        confirmLabel={moving?.to === 'deleted' ? 'Delete' : moving?.to ? `Move to ${CLASS_NAME[moving.to]}` : 'Check it again'}
        title={moving?.to === 'deleted' ? `Delete ${moving.g ? rowsLabel(moving.g) : `“${value(moving.x?.r.fields.Title)}”`}?`
          : moving?.to ? `Move ${moving.g ? rowsLabel(moving.g) : `“${value(moving.x?.r.fields.Title)}”`} to ${CLASS_NAME[moving.to]}?` : 'Check it again?'}>
        {moving?.to ? <>
          <p>{moving.g ? <>“{value(moving.g.lnv.fields.Title)}” ({rowsLabel(moving.g)})</> : <>The {source} recording “{value(moving.x?.r.fields.Title)}”</>}
            {(moving.g ?? moving.x)!.cls ? <> moves from <b>{where((moving.g ?? moving.x)!.cls)}</b> to <b>{CLASS_NAME[moving.to]}</b></> : <> goes to <b>{CLASS_NAME[moving.to]}</b></>} and is marked <b>checked</b>. It can be put back any time.</p>
          <p className="muted">{CLASS_EFFECT[moving.to]}</p>
          {moving.to === 'exact' && moving.g && keepG && keepG.key !== moving.g.key && <p>LNV row {keepG.rows[0]} stays the song’s row: this one is merged into it, its title in the Alternative work name.</p>}
          {moving.to !== 'exact' && moving.g && keepG?.key === moving.g.key && f.exact.length > 1 && <p>It is the song’s row now: LNV row {f.exact[1].rows[0]} becomes the song’s row instead.</p>}
        </> : <p>It goes back to <b>To check</b>{moving?.g && !gLocked(moving.g) ? ' – the values chosen for it go back to the LNV’s' : ''}.</p>}
      </ConfirmDialog>
      {previewing && <LnvPreview f={f} d={d} source={source} busy={busy} todo={todo} completed={completed} close={closePreview} mark={(on) => void markComplete(on)} shared={sharedNow} recheck={() => setRechecking(true)}
        leaving={!!leaving} goOn={goOn}
        rows={[...previewRows, ...typedRows]} mainTitle={keepG ? titleFinal(keepG) : finalOf(mainLine)} left={leftOut} prog={prog} />}
      {rechecking && sharedNow.length > 0 && <IsrcRecheck title={keepRow?.cells.Title?.v.join(', ') || f.title} rows={sharedNow} busy={busy} close={() => setRechecking(false)} recheck={recheckSongs} save={(a) => void saveRechecked(a)} />}
      {/* the same correction on the LNV row the recording matches: one row in the LNV, never two */}
      {syncing && createPortal(
        <div className="modal-backdrop" onClick={onBackdrop(() => setSyncing(null))}>
          <div className="modal" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="modal-icon primary"><Link2 size={20} /></div>
            <h2>Change {syncing.gs.map(rowsLabel).join(', ')} too?</h2>
            <div className="modal-body">
              <p>The {source} recording “{value(syncing.r.fields.Title)}” matches {syncing.gs.map(rowsLabel).join(', ')}. Its {labelOf(syncing.fl).toLowerCase()}{syncing.v.length ? <> becomes <b>{typedText(syncing.fl, syncing.v)}</b></> : <> is <b>left blank</b></>}.</p>
              <p>Make the same change in the LNV row{syncing.gs.length > 1 || syncing.gs[0].rows.length > 1 ? 's' : ''}? Both are then saved alike – it stays one row in the LNV, never added twice.{PEOPLE.has(syncing.fl) && <> With “Only {source}” the row keeps its own name.</>}</p>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn ghost" onClick={() => setSyncing(null)}>Cancel</button>
              <button type="button" className="btn" onClick={() => { const s = syncing; setSyncing(null); void saveEdit(s.r, s.fl, s.v) }}>Only {source}</button>
              <button type="button" className="btn primary" autoFocus onClick={() => void syncBoth(syncing)}><Check size={15} />Change both</button>
            </div>
          </div>
        </div>, document.body)}
    </div>
    </SplitContext.Provider>
    </MusoContext.Provider>
  )
}

/** A song's ⋯ menu: what is used less often (Undo, Delete), out of the way of the comparison. */
export type MenuItem = { icon: ReactNode; label: string; note?: string; onClick: () => void; danger?: boolean; disabled?: boolean }
/** v2.5.15: the songs a match can be linked to, besides the song names of Songs: the songs Not in the LNV and the ones
 *  sent to a new row (a deleted one gets no row – nothing to name). */
export const linkCasesOf = (loose: ReviewCase[], gone: ReviewCase[] = []) => [
  ...loose.map((c) => ({ c, where: 'Not in the LNV' })), ...gone.filter(isNewRow).map((c) => ({ c, where: 'New row' }))]

/** v2.5.14: link a match to other songs it is a version of too (a medley, a mashup …): tick each; it shows as an Other
 *  version in each, and its Orginal Title names them all, | between. v2.5.15: a song Not in the LNV (or sent to a new
 *  row) can be ticked as well. */
export function LinkSongs({ what, ownName, targets, now, ownTitle, busy, close, save, byAlbum = false }: {
  what: string; ownName: string; targets: LinkTarget[]; now: Linked | null; ownTitle: string | null; busy: boolean; close: () => void; save: (picked: LinkTarget[]) => void
  /** v3.9.0: "Album wise" – the album first, then its songs */
  byAlbum?: boolean
}) {
  const [album, setAlbum] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [where, setWhere] = useState('all')
  const byKey = new Map(targets.map((x) => [x.key, x]))
  // a song linked before that is no longer offered (added to another song since) stays, with the title saved with it
  const before = (now?.songs ?? []).map((k, i): LinkTarget => byKey.get(k) ?? { key: k, title: now?.titles[i] || k, where: 'Linked before', film: '', rows: [], isrc: '' })
  const [picked, setPicked] = useState<string[]>(() => before.map((x) => x.key))
  const all = new Map([...before, ...targets].map((x) => [x.key, x]))
  const chosen = picked.map((k) => all.get(k)).filter((x): x is LinkTarget => !!x)
  const nq = norm(q)
  const wheres = ['all', ...new Set(targets.map((x) => x.where))]
  const inAlbum = (x: LinkTarget) => albumKey(x.album ?? '')
  const hits = targets.filter((x) => (where === 'all' || x.where === where) && (!nq || norm([x.title, x.film, x.album ?? '', x.isrc, ...x.rows.map(String)].join(' ')).includes(nq)))
  const albums = byAlbum && album == null ? [...hits.reduce((m, x) => m.set(inAlbum(x), [...(m.get(inAlbum(x)) ?? []), x]), new Map<string, LinkTarget[]>())]
    .map(([k, xs]) => ({ k, name: xs[0].album || NO_ALBUM, xs })).sort((a, b) => Number(!a.k) - Number(!b.k) || a.name.localeCompare(b.name)) : null
  const shown = (album == null ? hits : hits.filter((x) => inAlbum(x) === album)).slice(0, 80)
  const openName = album == null ? '' : targets.find((x) => inAlbum(x) === album)?.album || NO_ALBUM
  const flip = (k: string) => setPicked((p) => p.includes(k) ? p.filter((x) => x !== k) : [...p, k])
  const same = picked.length === before.length && picked.every((k) => before.some((x) => x.key === k))
  return (
    <Drawer open onClose={close} title={<>Also a version of…</>} subtitle={<>{what} stays in “{ownName}”. Tick each other song it is a version of too – a song of Songs, Not in the LNV or New row – it shows there as an Other version.</>}>
      <div className="vo-pick">
        <label className="cs-search mp-search"><Search size={17} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a song, film, ISRC or LNV row…" aria-label="Search songs" /></label>
        {album != null && <p className="al-crumb"><button type="button" className="rv-text-btn" onClick={() => setAlbum(null)}><ArrowLeft size={14} />All albums</button><b>{openName}</b></p>}
        <div className="as-kinds" role="group" aria-label="From where">{wheres.map((w) => (
          <button key={w} type="button" className={where === w ? 'on' : ''} aria-pressed={where === w} onClick={() => setWhere(w)}>{w === 'all' ? 'All' : w}<b>{n(w === 'all' ? targets.length : targets.filter((x) => x.where === w).length)}</b></button>))}</div>
        {chosen.length > 0 && <div className="vo-chips">{chosen.map((x) => (
          <button key={x.key} type="button" className="vo-chip" onClick={() => flip(x.key)} title="Take it away"><b>{x.title}</b>{x.where !== 'Songs' && <small>{x.where}</small>}<X size={13} /></button>))}</div>}
        <p className="vo-orig">Orginal Title in the LNV: <b>{originalTitle(ownTitle, chosen.map((x) => x.title)) || '—'}</b></p>
        {albums ? <ul className="vo-list">{albums.slice(0, 200).map((a) => {
          const on = a.xs.filter((x) => picked.includes(x.key)).length
          return <li key={a.k}><button type="button" className={`vo-item al-pick ${on ? 'on' : ''}`} onClick={() => setAlbum(a.k)}>
            <b>{a.name}</b><span className="muted">{n(a.xs.length)} song{a.xs.length === 1 ? '' : 's'}{on ? ` · ${n(on)} ticked` : ''}</span><ChevronRight size={15} /></button></li>
        })}{!albums.length && <li className="muted">No album{q ? ` with “${q}”` : ''} here</li>}</ul> : <ul className="vo-list">{shown.map((x) => {
          const on = picked.includes(x.key)
          return (
            <li key={x.key}><label className={`vo-item ${on ? 'on' : ''}`}>
              <input type="checkbox" checked={on} onChange={() => flip(x.key)} />
              <span className={`vo-where ${x.where === 'Songs' ? 'songs' : x.where === 'New row' ? 'newrow' : 'new'}`}>{x.where}</span>
              <b>{x.title}</b>{x.film && <span className="muted">{x.film}</span>}
              {x.rows.length > 0 && <span className="muted">LNV row{x.rows.length > 1 ? 's' : ''} {x.rows.slice(0, 4).join(', ')}{x.rows.length > 4 ? '…' : ''}</span>}
              {!x.rows.length && x.isrc && <span className="muted mono">ISRC {x.isrc}</span>}
            </label></li>)
        })}{!shown.length && <li className="muted">No song{q ? ` with “${q}”` : ''} here</li>}</ul>}
        <div className="as-foot">
          <button type="button" className="btn" onClick={close}>Cancel</button>
          <button type="button" className="btn primary" disabled={busy || same} onClick={() => save(chosen)}><Check size={15} />{chosen.length ? `Link to ${n(chosen.length)} song${chosen.length > 1 ? 's' : ''}` : 'Take the links away'}</button>
        </div>
      </div>
    </Drawer>
  )
}

/** v2.5.15: a song Not in the LNV (or sent to a new row) – its own row in the LNV: linked to other songs it is a version
 *  of too (its Orginal Title names them, | between), and the other songs' matches linked to it. */
export function CaseLinks({ c, d, families, cases, save, inLnv, addRow }: {
  c: ReviewCase; d: Step1; families: Family[]; cases: { c: ReviewCase; where: string }[]; save: (items: CleanDecisionIn[]) => Promise<boolean>
  /** it gets a row in the LNV (added, sent to a new row) – else its Orginal Title waits for it; addRow: add it */
  inLnv: boolean; addRow?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const r = c.muso[0]
  if (!r || r.id == null) return null
  const vo = d.version_of ?? {}
  const keys = [linkKeyOfRec(r)]
  const me = caseLinkKey(c)
  const targets = linkTargets(families, cases)
  const now = linkedOf(vo, keys)
  const titles = linkedTitles(now, targets)
  const here = linkedTo(me, me, families, vo, cases)
  const send = async (items: CleanDecisionIn[], text: string, songs: { key: string; title: string }[]) => {
    setBusy(true)
    const ok = await save(items.map((x) => ({ ...x, log: { group: `versionof:${keys[0]}`, songs: [{ key: c.id, title: c.title }, ...songs].slice(0, 6), text } })))
    setBusy(false)
    return ok
  }
  const link = async (picked: LinkTarget[]) => {
    setOpen(false)
    const songs = picked.map((x) => ({ key: x.key, title: x.title }))
    await send(linkItems(keys, songs), songs.length ? `“${c.title}”: also a version of ${songs.map((x) => `“${x.title}”`).join(', ')}` : `“${c.title}”: no longer linked to other songs`,
      picked.map((x) => ({ key: x.id ?? x.key, title: x.title })))
  }
  const unlink = async (x: LinkedIn) => {
    const l = linkedOf(vo, x.keys)
    if (!l) return
    const rest = l.songs.map((k, i) => ({ key: k, title: l.titles[i] ?? '' })).filter((y) => y.key !== me)
    await send(linkItems(x.keys, rest), `“${x.title}” (“${x.from.title}”) is no longer a version of “${c.title}”`, [{ key: x.from.id, title: x.from.title }])
  }
  return (
    <section className="rm-box vo-box" aria-label="Also a version of other songs">
      <div className="rm-head"><h4>Also a version of<InfoTip wide label="What “Also a version of” means"><>This song is a version of other songs too (a medley, a mashup …)? Link it to each – a song of Songs, Not in the LNV or New row. It shows there as an Other version, and its Orginal Title in the LNV names them, with | between.</></InfoTip></h4></div>
      <div className="vo">
        {titles.length > 0 && <span className="vo-on"><Link2 size={12} />Also a version of {titles.map((t, i) => <b key={i}>{t}</b>)}</span>}
        <button type="button" className="btn sm" disabled={busy} onClick={() => setOpen(true)}><Link2 size={14} />{titles.length ? 'Linked songs…' : 'Also a version of…'}</button>
        {titles.length > 0 && <span className="muted">Orginal Title: <b>{originalTitle(null, titles)}</b></span>}
      </div>
      {titles.length > 0 && !inLnv && <p className="vo-note"><Info size={14} />Not in the LNV file yet – its row (and this Orginal Title) comes once it is added.
        {addRow && <button type="button" className="btn sm primary" onClick={addRow}><Plus size={14} />Add to the LNV</button>}</p>}
      {here.length > 0 && (
        <div className="vo-here">
          <h5>Linked from other songs : {n(here.length)}</h5>
          <ul>{here.map((x) => (
            <li key={x.key}><span className="cv-badge keep">Other version · linked</span><b>{x.title}</b>
              {x.rows.length ? <span className="muted">LNV row {x.rows.join(', ')}</span> : null}
              <span className="muted">{norm(x.from.title) === norm(x.title) ? x.where : `In “${x.from.title}” · ${x.where}`}</span>
              <button type="button" className="btn sm" disabled={busy} onClick={() => void unlink(x)}><X size={14} />Unlink</button></li>))}</ul>
        </div>
      )}
      {open && <LinkSongs what={`“${c.title}”`} ownName={c.title} targets={targets.filter((x) => x.key !== me)} now={now} ownTitle={null} busy={busy}
        close={() => setOpen(false)} save={(picked) => void link(picked)} />}
    </section>
  )
}

export function SongMenu({ items }: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('pointerdown', away, true); window.removeEventListener('keydown', onKey) }
  }, [open])
  return (
    <div className="fam-more" ref={ref}>
      <button type="button" className={`btn sm fam-more-btn ${open ? 'on' : ''}`} onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}
        aria-label="More for this song" title="More for this song: Undo a change, Delete this song"><Ellipsis size={16} /></button>
      {open && (
        <div className="menu fam-menu" role="menu">
          {items.map((x) => (
            <button key={x.label} type="button" role="menuitem" className={`fam-menu-item ${x.danger ? 'danger' : ''}`} disabled={x.disabled}
              onClick={() => { setOpen(false); x.onClick() }}>
              {x.icon}<span><b>{x.label}</b>{x.note && <small>{x.note}</small>}</span></button>
          ))}
        </div>
      )}
    </div>
  )
}

/** v2.2: the fields "What the Original keeps" asks about (after the title), in the order of the tables. */
const KEEP_FIELDS = ['Film / album', 'Lyricist', 'Composer', 'Publisher', 'Singer', 'ISRC', 'Year', 'Release date', 'Link', 'Duration']
/** side 'lnv' with edited: the value typed or picked on the LNV row before it went into Original; 'file': then the LNV
 *  file's own value. */
type KeepOption = { side: 'muso' | 'lnv' | 'file' | 'all' | 'blank'; text: string; on: boolean; pick: () => void; edited?: boolean }
type KeepRow = { fl: string; opts: KeepOption[]; other: string | null }

/** What the Original keeps: for each field where the main version and the Original's LNV row differ, Muso's value or
 *  the LNV's – one click each, or all of one side. The choices are the Original row's values (Goes into the LNV);
 *  the matches left are compared with them. */
function KeepDialog({ rows, same, source, row, close, tags }: { rows: KeepRow[]; same: string[]; source: string; row: string; close: () => void
  /** v2.5.6: the Original's Language, Type of Work, Work type – each picked from its list */
  tags?: ReactNode }) {
  usePopup(true, close)
  const all = (side: KeepOption['side']) => rows.forEach((r) => { const o = r.opts.find((x) => x.side === side); if (o && !o.on) o.pick() })
  const opt = (o: KeepOption | undefined) => !o ? <span className="keep-o none muted">—</span> : (
    <button type="button" className={`keep-o ${o.side} ${o.on ? 'on' : ''}`} aria-pressed={o.on} onClick={o.pick}>
      <i className="keep-radio" aria-hidden /><span>{o.edited && <i className="keep-tag custom keep-ed" title="Typed or picked on this LNV row before it went into Original">Edited</i>}
        {o.text || <span className="muted">— leave it blank</span>}</span></button>
  )
  const edited = rows.some((r) => r.opts.some((o) => o.edited))
  return createPortal(
    <div className="modal-backdrop" onClick={onBackdrop(close)}>
      <div className="modal keep-dlg" role="dialog" aria-modal="true" aria-label="What the Original keeps" onClick={(e) => e.stopPropagation()}>
        <div className="keep-head">
          <div className="modal-icon primary"><CircleCheck size={20} /></div>
          <div>
            <h2>What does the Original keep?
              <InfoTip label="How to pick">{row} is the song’s row in the LNV. Where {source}’s main version and it differ, pick the value to keep. The matches
                left to check are then compared with this Original – not with {source}.</InfoTip></h2>
          </div>
          <button type="button" className="sm-nav keep-x" onClick={close} aria-label="Close" title="Close (Esc) – what is picked stays"><X size={16} /></button>
        </div>
        {rows.length ? (
          <div className="keep-grid" role="table" aria-label="Values to keep">
            <div className="keep-r keep-h" role="row"><span role="columnheader" /><span role="columnheader"><i className="keep-tag muso">{source}</i>Main version</span>
              <span role="columnheader"><i className="keep-tag lnv">LNV</i>{row}</span></div>
            {rows.map((r) => {
              const both = r.opts.find((o) => o.side === 'all'), none = r.opts.find((o) => o.side === 'blank'), file = r.opts.find((o) => o.side === 'file')
              return (
                <div key={r.fl} className="keep-r" role="row">
                  <b role="rowheader">{labelOf(r.fl)}</b>
                  {opt(r.opts.find((o) => o.side === 'muso'))}
                  {opt(r.opts.find((o) => o.side === 'lnv'))}
                  {file && <div className="keep-more"><button type="button" className={`keep-o file ${file.on ? 'on' : ''}`} aria-pressed={file.on} onClick={file.pick}>
                    <i className="keep-radio" aria-hidden /><span><b>The LNV file’s own</b> – before the edit: {file.text}</span></button></div>}
                  {both && <div className="keep-more"><button type="button" className={`keep-o all ${both.on ? 'on' : ''}`} aria-pressed={both.on} onClick={both.pick}>
                    <i className="keep-radio" aria-hidden /><span><b>{r.fl === 'Link' ? 'All links' : 'Both'}</b> – every {r.fl === 'Link' ? 'link' : 'ISRC'}, each once: {both.text}</span></button></div>}
                  {none && <div className="keep-more"><button type="button" className={`keep-o blank ${none.on ? 'on' : ''}`} aria-pressed={none.on} onClick={none.pick}>
                    <i className="keep-radio" aria-hidden /><span><b>Leave it blank</b> – neither, nothing in this cell</span></button></div>}
                  {r.other && <small className="keep-more keep-other">Now: {r.other} – or pick one</small>}
                </div>
              )
            })}
          </div>
        ) : <p className="cv-none"><CircleCheck size={15} /> {source}’s main version and {row} agree on every value – nothing to pick.</p>}
        {edited && <p className="keep-same muted"><i className="keep-tag custom keep-ed">Edited</i> what you typed or picked on {row} before it went into Original – it stays unless you pick another value.</p>}
        {same.length > 0 && <p className="keep-same muted">The same in both (or in one only): {same.join(', ')}.</p>}
        {tags && <div className="keep-tags">
          <h3>Language · Type of Work · Work type
            <InfoTip label="The Original’s details">{source} has none of them: {row}’s own are picked – change any from its list (type to search; one the list
              lacks is added for every user). Every other version is compared with these, and a version beside no LNV row gets them in its new row.</InfoTip></h3>
          <div className="keep-tags-grid">{tags}</div>
        </div>}
        <div className="modal-actions">
          {rows.length > 0 && <>
            <button type="button" className="btn sm" onClick={() => all('muso')} title={`Every value above from ${source}’s main version`}>All from {source}</button>
            <button type="button" className="btn sm" onClick={() => all('lnv')} title={`Every value above from ${row}${edited ? ' – your edits on it included' : ''}`}>All from the LNV</button>
            <span className="grow" /></>}
          <button type="button" className="btn primary" autoFocus onClick={close}><Check size={15} />Done – compare the rest with it</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** 2nd, 3rd, 4th … */
const ordinal = (k: number) => `${k}${k % 100 >= 11 && k % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][k % 10] ?? 'th'}`

/** v2.2.1: the fields a match is scored on against the main version or the Original – x of 8 the same. */
const SCORE_FIELDS = ['Title', 'Film / album', 'Lyricist', 'Composer', 'Publisher', 'Singer', 'ISRC', 'Year']
export type ScoreLine = { fl: string; base: string[]; v: string[]; state: 'same' | 'diff' | 'none' }
/** One field of a match against the base: the same, different, or nothing to compare (one side blank). */
function compareField(fl: string, base: string[], v: string[]): ScoreLine['state'] {
  if (!base.length || !v.length) return 'none'
  if (fl === 'ISRC') return v.some((x) => base.includes(x)) ? 'same' : 'diff'
  if (fl === 'Year') return base[0].slice(0, 4) === v[0].slice(0, 4) ? 'same' : 'diff'
  return differs(fl, base, v) ? 'diff' : 'same'
}
/** The dropdown's "Add a kind…" choice. */
const ADD_KIND = '\u0000add'
/** v2.5.17: a typed song moved to Original or Other version – what it becomes in the LNV. */
const TYPED_EFFECT: Record<'exact' | 'version', string> = {
  exact: 'The song itself: merged into the Original’s one row – its title goes into the Alternative work name, its ISRC into the ISRC cell. With no Original row yet it is the song’s row.',
  version: 'A version of the song (remix, lofi …): a row of its own under the Original – asks what kind of version first.',
}

/** "3/8 match": how many fields of a match are the same as the base. Pointing at it (or a click, which keeps it open)
 *  shows each field – the same, different (both values) or not to compare – and the ISRC, singer and recording checks. */
function ScoreChip({ lines, base, children }: { lines: ScoreLine[]; base: string; children?: ReactNode }) {
  const [open, setOpen] = useState<'hover' | 'pin' | null>(null)
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const same = lines.filter((x) => x.state === 'same').length
  const diff = lines.filter((x) => x.state === 'diff').length
  const tone = !diff ? 'good' : same >= lines.length / 2 ? 'mid' : 'low'
  const place = () => {
    const b = btn.current?.getBoundingClientRect()
    if (!b) return
    const left = Math.max(8, Math.min(b.left, window.innerWidth - 388))
    setPos(window.innerHeight - b.bottom > 380 || window.innerHeight - b.bottom > b.top ? { left, top: b.bottom + 6 } : { left, bottom: window.innerHeight - b.top + 6 })
  }
  const show = (how: 'hover' | 'pin') => { window.clearTimeout(timer.current); place(); setOpen((o) => (o === 'pin' ? o : how)) }
  const leave = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen((o) => (o === 'hover' ? null : o)), 180) }
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => { const t = e.target as Node; if (!pop.current?.contains(t) && !btn.current?.contains(t)) setOpen(null) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null) }
    const moved = () => setOpen(null)
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', key)
    window.addEventListener('scroll', moved, true)
    return () => { window.removeEventListener('pointerdown', away, true); window.removeEventListener('keydown', key); window.removeEventListener('scroll', moved, true) }
  }, [open])
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const val = (fl: string, v: string[]) => (v.length ? typedText(fl, v) : '—')
  return (
    <>
      <button ref={btn} type="button" className={`sc-chip ${tone}`} aria-expanded={!!open} aria-haspopup="dialog"
        onMouseEnter={() => show('hover')} onMouseLeave={leave} onFocus={() => show('hover')} onBlur={leave}
        onClick={() => (open === 'pin' ? setOpen(null) : show('pin'))}>
        <b>{n(same)}/{n(lines.length)}</b> match{diff > 0 && <span className="sc-diff">{n(diff)} differ</span>}<ChevronDown size={13} />
      </button>
      {open && pos && createPortal(
        <div ref={pop} className="sc-pop" role="dialog" aria-label="What matches" style={{ left: pos.left, top: pos.top, bottom: pos.bottom }}
          onMouseEnter={() => window.clearTimeout(timer.current)} onMouseLeave={leave}>
          <p className="sc-head"><b>{n(same)} of {n(lines.length)}</b> fields are the same as {base}</p>
          <ul className="sc-list">
            {lines.map((x) => (
              <li key={x.fl} className={x.state}>
                {x.state === 'same' ? <Check size={14} /> : x.state === 'diff' ? <X size={14} /> : <span className="sc-none">–</span>}
                <b>{labelOf(x.fl)}</b>
                {x.state === 'same' ? <span className="sc-v">{val(x.fl, x.v)}</span>
                  : x.state === 'diff' ? <span className="sc-v"><span>{val(x.fl, x.v)}</span><small>{base}: {val(x.fl, x.base)}</small></span>
                    : <span className="sc-v muted">{!x.v.length && !x.base.length ? 'blank on both' : !x.v.length ? 'blank here' : `blank in ${base}`}</span>}
              </li>
            ))}
          </ul>
          {children && <div className="sc-more">{children}</div>}
        </div>, document.body)}
    </>
  )
}

/** v2.2.1: an LNV row's own value (To check), with its pencil – the LNV row's value is changed, not Muso's. A changed one
 *  says what the file has, with Put back. */
function LnvValue({ fl, r, now, typed, source, save, back, src }: {
  src: SplitSrc
  fl: string; r: CaseRecord; now: string[]; typed: boolean; source: string; save: (v: string[]) => void; back: () => void
}) {
  const more = useIsrcMore(fl, now)   // v3.6.0
  const [typing, setTyping] = useState<string | null>(null)
  if (typing != null) return fl === 'Title'
    ? <EditBox initial={typing} label="Title of the LNV row" placeholder="Type the LNV row's title" must="The title cannot be empty" done={(t) => { setTyping(null); if (t && t !== now.join(', ')) save([t]) }} />
    : <TypeIn fl={fl} initial={typing} now={now} done={(v) => { setTyping(null); if (v) save(v) }} />
  const raw = list(r.fields[fl])
  const shown = typed ? (!now.length ? <span className="muted">—</span> : fl === 'Link' ? <Links urls={now} /> : fl === 'Title' ? <b>{now.join(', ')}</b> : <Values fl={fl} v={now} />)
    : ALT_FIELDS.has(fl) ? (raw.length ? <>{raw.join(' | ')}</> : <span className="muted">—</span>)
      : fl === 'Link' ? (raw.length ? <Links urls={raw} /> : <span className="muted">—</span>)
        : fl === 'Title' ? (raw.length ? <b>{raw.join(', ')}</b> : <span className="muted">—</span>) : <Listed r={r} fl={fl} source={source} />
  return (
    <div className={`lv ${typed ? 'typed' : ''}`}>
      {more ? <IsrcMore v={now} src={src} save={save} />
        : <EditLine label={`LNV ${labelOf(fl).toLowerCase()}`} what="change the LNV row’s value" edit={() => setTyping(typedText(fl, now))}>{shown}</EditLine>}
      {typed && <small className="lv-was">{now.length ? 'Changed' : 'Left blank'} – the LNV file: {raw.length ? typedText(fl, raw) : 'blank'}
        <button type="button" className="rv-text-btn" onClick={back} title="Back to the LNV file’s value"><Undo2 size={12} />Put back</button></small>}
    </div>
  )
}

/** v2.5.17: a field of a song typed by a reviewer, and its pencil – the box to type it (the form's rules: a title,
 *  album, ISRC and link are needed; names with a comma between them; links with a space). */
function TypedValue({ fl, now, busy, save }: { fl: string; now: string[]; busy: boolean; save: (v: string[]) => void }) {
  const [typing, setTyping] = useState<string | null>(null)
  const what = labelOf(fl).toLowerCase()
  const text = fl === 'Link' ? now.join(' ') : ALT_FIELDS.has(fl) ? now.join(' | ') : typedText(fl, now)
  if (typing != null) {
    if (fl === 'Link' || ALT_FIELDS.has(fl) || fl === 'Title' || fl === 'Film / album') {
      const parse = (t: string) => fl === 'Link' ? linksOf(t) : t.trim() ? [t.trim()] : []
      return <EditBox initial={typing} label={`${labelOf(fl)} of the song typed`} must={mustOf(fl)}
        placeholder={fl === 'Link' ? 'https://… – a space between two links' : ALT_FIELDS.has(fl) ? `The ${what} – | between two` : `Type the ${what}`}
        check={(t) => fl === 'Link' ? linksOf(t).filter((x) => !isLink(x)).map((x) => `Not a link: ${x.slice(0, 60)}`)[0] : undefined}
        done={(t) => { setTyping(null); if (t != null && parse(t).join('|') !== now.join('|')) save(parse(t)) }} />
    }
    return <TypeIn fl={fl} initial={typing} now={now} where="this song" done={(v) => { setTyping(null); if (v) save(v) }} />
  }
  const shown = !now.length ? <span className="muted">—</span> : fl === 'Link' ? <Links urls={now} /> : fl === 'Title' ? <b>{now[0]}</b>
    : ALT_FIELDS.has(fl) ? <>{now.join(' | ')}</> : <Values fl={fl} v={now} />
  return (
    <div className={`lv ty-lv ${busy ? 'busy' : ''}`}>
      <EditLine label={`${what} of the song typed`} what="change the song – here and in Added by you" edit={() => { if (!busy) setTyping(text) }}>{shown}</EditLine>
    </div>
  )
}

/** v2.2.1: what kind of version it is – asked when a match is put in Other version (the popup is the yes), or to change
 *  it. The kinds are one list for every user: one added here is offered to everyone, never twice. */
function KindDialog({ kinds, auto, now, change, what, from, add, fail, close, pick }: {
  kinds: string[]; auto: string; now: string | null; change: boolean; what: string; from: MatchClass | null
  add: (name: string) => Promise<string>; fail: (text: string) => void; close: () => void; pick: (kind: string) => void
}) {
  const [chosen, setChosen] = useState(now ?? auto)
  const [typing, setTyping] = useState('')
  const [adding, setAdding] = useState(false)
  usePopup(true, close)   // Esc closes it – only it, when another popup is under it (useKeys keeps still while a popup is open)
  const have = typing.trim() ? sameKind(typing, kinds) : null
  const create = async () => {
    const name = typing.trim()
    if (!name) return
    if (have) { setChosen(have); setTyping(''); return }
    setAdding(true)
    try { setChosen(await add(name)); setTyping('') } catch (e) { fail((e as Error).message) } finally { setAdding(false) }
  }
  return createPortal(
    <div className="modal-backdrop" onClick={onBackdrop(close)}>
      <div className="modal kind-dlg" role="dialog" aria-modal="true" aria-label="What kind of version" onClick={(e) => e.stopPropagation()}>
        <div className="keep-head">
          <div className="modal-icon primary"><ArrowRight size={20} /></div>
          <div className="grow">
            <h2>{change ? 'Change the kind of version' : 'What kind of version is it?'}</h2>
            <p className="muted">{what}{!change && <> {from ? <>moves from <b>{CLASS_NAME[from]}</b> to <b>Other version</b></> : <>goes to <b>Other version</b></>} – a row of its own in the LNV, checked.</>}</p>
          </div>
          <button type="button" className="sm-nav keep-x" onClick={close} aria-label="Close" title="Close (Esc)"><X size={16} /></button>
        </div>
        <div className="kind-grid" role="radiogroup" aria-label="Kinds of version">
          {kinds.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={chosen === k} className={`kind-o ${chosen === k ? 'on' : ''}`} onClick={() => setChosen(k)} onDoubleClick={() => pick(k)}>
              <i className="keep-radio" aria-hidden /><span>{k}{k === auto && <small>from the title</small>}</span></button>
          ))}
        </div>
        <form className="kind-add" onSubmit={(e) => { e.preventDefault(); void create() }}>
          <input value={typing} maxLength={60} onChange={(e) => setTyping(e.target.value)} placeholder="Another kind – type it (for every user)" aria-label="A new kind of version" />
          <button type="submit" className="btn sm" disabled={adding || !typing.trim()} title={have ? `“${have}” is in the list already – it is chosen` : 'Add it to the list for every user'}>
            <Plus size={14} />{have ? `Use “${have}”` : adding ? 'Adding…' : 'Add'}</button>
        </form>
        {have && <small className="kind-have muted">“{have}” is in the list already – no second one is added.</small>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={close}>Cancel</button>
          <button type="button" className="btn primary" autoFocus onClick={() => pick(chosen)}><Check size={15} />{change ? `Version: ${chosen}` : `Other version · ${chosen}`}</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** One row the song gets in the LNV (the preview): where it comes from, and each field's value – editable where it can be. */
type PreviewRow = { key: string; label: string; tone: 'keep' | 'version' | 'new'; note: string
  /** the recording it is, when it is no LNV row's */
  rec?: CaseRecord
  /* (cells: blank – an emptied value leaves an LNV row's field blank) */
  /** v2.2.1: Original, or the kind of version (Lofi, Remix …) – the preview's last column */
  kind: string
  /** v2.5.14: its Orginal Title when it is linked to other songs (else the song's Original) */
  orig?: string
  /** node (v2.5.6): the cell's own picker (Language, Type of Work, Work type) instead of typing */
  cells: Record<string, { v: string[]; edit?: (v: string[]) => void; blank?: boolean; node?: ReactNode }> }
export const PREVIEW_FIELDS = ['Title', 'Alternate title', 'Film / album', ALT_FILM, 'Lyricist', 'Composer', 'Publisher', 'Singer', 'ISRC', 'Year', 'Release date', 'Link',
  // v2.5.11: Duration right after the Language
  ...SONG_TAGS.flatMap((t) => t === 'Language' ? [t, 'Duration'] : [t])]

/** How a song looks in the downloaded LNV once checked: its Original row, a row for each other version, what is left
 *  out – each value changed in place (it is saved like any other choice) – and "Save to LNV", which marks the song
 *  completed. It opens by itself once every match is checked, and again from "Preview in LNV" any time. */
function LnvPreview({ f, source, busy, todo, completed, close, mark, rows, mainTitle, left, prog, leaving, goOn, shared, recheck }: {
  f: Family; d: Step1; source: string; busy: boolean; todo: number; completed: boolean; close: () => void; mark: (on: boolean) => void
  rows: PreviewRow[]; mainTitle: string; left: string[]; prog: { status: Status; done: number; total: number }
  /** v2.3.0: opened on the way to another song – save this one first, or go on without saving */
  leaving?: boolean; goOn?: () => void
  /** v3.8.0: the Other versions with the Original's ISRC, not confirmed yet – the song cannot be saved before */
  shared: Shared[]; recheck: () => void
}) {
  usePopup(true, close)
  const bad = new Set(shared.flatMap((x) => x.shared))
  return (
    <div className="modal-backdrop" onClick={onBackdrop(close)}>
      <div className="modal lp" role="dialog" aria-modal="true" aria-label={`“${f.title}” in the LNV`} onClick={(e) => e.stopPropagation()}>
        <header className="lp-head">
          <div className="modal-icon primary"><Eye size={20} /></div>
          <div className="grow"><h2>“{f.title}” in the LNV
            <InfoTip label="What this shows">The rows this song gets in the downloaded LNV. A value that needs a change: click it, type, Enter – it is saved like any other choice.</InfoTip></h2></div>
          <StatusChip status={prog.status} done={prog.done} total={prog.total} />
          <button type="button" className="sm-nav" onClick={close} aria-label="Close"><X size={16} /></button>
        </header>
        {todo > 0 && <p className="pc-warn">{n(todo)} match{todo > 1 ? 'es are' : ' is'} still to check – the rows below may change. Check {todo > 1 ? 'them' : 'it'} first, then save the song to the LNV.</p>}
        {shared.length > 0 && <div className="lp-same" role="alert"><TriangleAlert size={17} />
          <span><b>Not ready to save to the LNV – same ISRC as the Original.</b> {shared.map((x) => `“${x.title}” (${x.shared.join(', ')})`).join(' · ')}. Check {shared.length > 1 ? 'them' : 'it'} and confirm first.</span>
          <button type="button" className="btn sm" disabled={busy} onClick={recheck}>Check and confirm</button></div>}
        {leaving && !shared.length && <p className="lp-leave"><CircleCheck size={16} /><span>Every match of “{f.title}” is checked, but it is not saved to the LNV yet. <b>Save to LNV · completed</b> moves it to Completed and opens the next song.</span></p>}
        {rows.length ? (
          <div className="lp-wrap">
            <table className="lp-t">
              <thead><tr><th className="lp-row">Row</th>{PREVIEW_FIELDS.map((fl) => <th key={fl}>{labelOf(fl)}</th>)}<th title="The LNV Final Format's Orginal Title: the song's Original – its own title on the Original row">Orginal Title</th><th className="lp-kind" title="The LNV Final Format's Track version: Original, or the kind of version">Track version</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.key} className={`lp-${r.tone}`}>
                  <th className="lp-row"><b>{r.label}</b><small>{r.note}</small></th>
                  {PREVIEW_FIELDS.map((fl) => <td key={fl} className={fl === 'ISRC' ? `mono ${(r.tone === 'keep' || shared.some((x) => x.key === r.key)) && r.cells.ISRC?.v.some((x) => bad.has(x)) ? 'lp-dup' : ''}` : fl === 'Title' ? 'lp-title' : r.cells[fl]?.node ? 'lp-tag' : ''}>{r.cells[fl]?.node ?? <PreviewCell fl={fl} {...r.cells[fl]} source={source} />}</td>)}
                  <td className={r.orig ? 'lp-orig-linked' : 'muted'}>{r.orig ?? (r.tone === 'keep' ? (r.cells.Title?.v ?? []).join(', ') || mainTitle : mainTitle)}</td>
                  <td className="lp-kind"><span className={`lp-kind-chip ${r.tone === 'keep' ? 'orig' : 'ver'}`}>{r.kind}</span></td>
                </tr>))}</tbody>
            </table>
          </div>
        ) : <p className="cv-none">No row yet – put a match in Original or Other version.</p>}
        {left.length > 0 && <p className="lp-left"><b>Left out of the LNV:</b> {left.join(' · ')}</p>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={close} title={leaving ? 'Stay on this song – the next one does not open' : undefined}>{leaving ? 'Stay here' : 'Close'}</button>
          {completed ? <>
            <span className="st complete"><CircleCheck size={14} />Completed</span>
            <button type="button" className="btn" disabled={busy} onClick={() => mark(false)}>Not completed</button>
          </> : <>
            {leaving && <button type="button" className="btn" disabled={busy} onClick={goOn} title="Open the next song – this one stays All checked, not completed">Go on without saving</button>}
            <button type="button" className="btn primary" autoFocus disabled={busy || todo > 0 || shared.length > 0 || (!rows.length && !left.length)} onClick={() => mark(true)}
              title={todo > 0 ? 'Check every match first' : shared.length ? 'Confirm the same ISRC first' : 'Save the song to the LNV as shown, and mark it completed'}><Check size={15} />Save to LNV · completed</button>
          </>}
        </div>
      </div>
    </div>
  )
}

/** A value of the preview: shown as the LNV gets it, typed over in place. */
function PreviewCell({ fl, v, edit, source }: { fl: string; v: string[]; edit?: (v: string[]) => void; source: string }) {
  const [typing, setTyping] = useState<string | null>(null)
  if (typing != null) return fl === 'Title'
    ? <EditBox initial={typing} label="Title for the LNV" placeholder="Type the title for the LNV" must="The title cannot be empty" done={(t) => { setTyping(null); if (t && t !== v.join(', ')) edit?.([t]) }} />
    : <TypeIn fl={fl} initial={typing} now={v} done={(x) => { setTyping(null); if (x) edit?.(x) }} />
  const shown = !v.length ? <span className="muted">—</span> : fl === 'Link' ? <Links urls={v} /> : <Values fl={fl} v={v} />
  return edit ? <EditLine label={`${labelOf(fl).toLowerCase()}${source ? '' : ''}`} edit={() => setTyping(typedText(fl, v))}>{shown}</EditLine> : shown
}

/** How far a song name is: Left to check · Partly checked 4 of 6 · All checked · Completed. */
export function StatusChip({ status, done, total, small }: { status: Status; done: number; total: number; small?: boolean }) {
  const Icon = status === 'done' || status === 'complete' ? CircleCheck : status === 'part' ? CircleDot : Circle
  return <span className={`st ${status} ${small ? 'sm' : ''}`} title={`${STATUS[status]} – ${n(done)} of ${n(total)} match${total === 1 ? '' : 'es'} answered`}>
    <Icon size={13} />{STATUS[status]}{total > 0 && <b>{n(done)}/{n(total)}</b>}</span>
}

/** A field's values as text: several ISRCs with a pipe between them. */
const Values = ({ fl, v }: { fl: string; v: string[] }) => v.length ? fl === 'ISRC' ? <Isrcs v={v} /> : <>{typedText(fl, v)}</> : <span className="muted">—</span>

/** A field of a match that was turned down: what each side has, only to read. */
function OutCell({ o, fl, source }: { o: Out; fl: string; source: string }) {
  const lv = list(o.lnv.fields[fl]), mv = ALT_FIELDS.has(fl) ? [] : list(o.recs[0]?.fields[fl])
  return (
    <td className={`fx-out ${fl === 'ISRC' ? 'mono' : ''} ${fl === 'Title' ? 'fx-t' : ''}`}>
      {fl === 'Link' ? (lv.length ? <Links urls={lv} /> : <span className="muted">—</span>) : <Values fl={fl} v={lv} />}
      {mv.length > 0 && fl !== 'Link' && <small className="fx-other">{source}: {typedText(fl, mv)}</small>}
    </td>
  )
}

/** v2.5.14: the Alternative work name and Alternate Film / album of the new rows a song gets (Not in the LNV, sent to a
 *  new row): one line per recording – typed, or left blank ("tag:m<recording id>:<field>"), saved at once. */
export function NewRowAlts({ recs, d, source, save }: { recs: CaseRecord[]; d: Step1; source: string; save: (items: CleanDecisionIn[]) => Promise<boolean> }) {
  const key = (r: CaseRecord, fl: string) => `tag:m${r.id}:${fl}`
  return (
    <div className="nra-wrap"><table className="nra">
      <thead><tr><th>{source} recording</th>{[...ALT_FIELDS].map((fl) => <th key={fl}>{labelOf(fl)}</th>)}</tr></thead>
      <tbody>{recs.map((r) => (
        <tr key={r.id}><td><b>{value(r.fields.Title)}</b>{r.version && r.version !== 'Original' && <small className="muted"> · {r.version}</small>}</td>
          {[...ALT_FIELDS].map((fl) => {
            const now = d.tags?.[key(r, fl)], fc = newRowChoices(fl, '', now, source)
            return <td key={fl}><FieldChoice key={`${r.id}-${fl}-${now ?? '-'}`} fl={fl} fc={fc} from={altSources(fl, [r], null, fc, source)} source={source}
              pick={(v) => void save([v == null ? { key: key(r, fl), choice: null } : { key: key(r, fl), choice: 'set', data: { value: v.join(' | ') } }])} /></td>
          })}</tr>))}</tbody>
    </table></div>
  )
}

/** A song the reviewer typed: what goes into its new LNV row. */
export function TypedCard({ t, busy, edit, remove, head, field, children }: { t: TypedSong; busy: boolean; edit: () => void; remove: () => void
  /** beside its title (an "Open the song" button) */
  head?: ReactNode
  /** v2.5.17: a field with its pencil (the song's page) – every field shown, a blank one to fill */
  field?: (fl: string) => ReactNode
  /** v2.5.17: under it – where it goes (Original · Other version), its kind, its links to other songs */
  children?: ReactNode }) {
  const r = t.record.fields
  const at = typedPlace(t)
  return (
    <article className={`ty-card ${at}`}>
      <header><span className="cv-badge typed" title={`Typed by ${typedBy(t)} with “Add a song”`}>Added by {typedBy(t)}</span><b>{t.data.title}</b>
        <span className={`ty-place ${at}`} >{placeName(t)}{t.data.split && ' · from one ISRC'}</span>
        <span className="grow" />{head}
        <button type="button" className="btn sm" disabled={busy} onClick={edit}><Pencil size={13} />Edit</button>
        <button type="button" className="btn sm danger" disabled={busy} onClick={remove}><Trash2 size={13} />Remove</button></header>
      {field ? <dl className="ty-edit">{[...FIELDS.slice(1), 'Link'].map((fl) => <div key={fl}><dt>{labelOf(fl)}</dt><dd className={fl === 'ISRC' ? 'mono' : ''}>{field(fl)}</dd></div>)}</dl>
        : <dl>{FIELDS.slice(1).map((fl) => value(r[fl]) && <div key={fl}><dt>{labelOf(fl)}</dt><dd className={fl === 'ISRC' ? 'mono' : ''}>{value(r[fl])}</dd></div>)}
          <div><dt>Link</dt><dd><Links urls={t.data.links} /></dd></div></dl>}
      {children && <div className="ty-foot">{children}</div>}
    </article>
  )
}

/** How the possible matches show – two tables scrolled across (x, the default) or cards one below another (y) – kept
 *  for the next song. */
function useAxis(): ['x' | 'y', (a: 'x' | 'y') => void] {
  const [axis, set] = useState<'x' | 'y'>(() => { try { return localStorage.getItem('mrm-possible-view') === 'y' ? 'y' : 'x' } catch { return 'x' } })
  return [axis, (a) => { set(a); try { localStorage.setItem('mrm-possible-view', a) } catch { /* private mode */ } }]
}

/** A table's ← → buttons: one column at a time. */
function Nav({ sc, what }: { sc: { start: boolean; end: boolean; go: (dir: number) => void }; what: string }) {
  if (sc.start && sc.end) return null
  return (
    <span className="fx-nav">
      <button type="button" className="sm-nav" disabled={sc.start} onClick={() => sc.go(-1)} title="Scroll left (←)" aria-label={`Scroll the ${what} left`}><ChevronLeft size={18} /></button>
      <button type="button" className="sm-nav" disabled={sc.end} onClick={() => sc.go(1)} title="Scroll right (→)" aria-label={`Scroll the ${what} right`}><ChevronRight size={18} /></button>
    </span>
  )
}

/** The exact matches scrolled across: hold the mouse on the table and drag, the ← → keys (while not typing and no
 *  popup is open, with the table on screen), or the arrow buttons – one column at a time. */
function useAcross(reset: string, item = '.fx-col', enabled = true) {
  const ref = useRef<HTMLDivElement>(null)
  const [edge, setEdge] = useState({ start: true, end: true })
  const measure = () => {
    const w = ref.current
    if (w) setEdge({ start: w.scrollLeft <= 1, end: w.scrollLeft + w.clientWidth >= w.scrollWidth - 1 })
  }
  const go = (dir: number) => {
    const w = ref.current
    if (!w) return
    const col = (w.querySelector<HTMLElement>(item)?.offsetWidth ?? 280) + (item === '.fx-col' ? 0 : 16)
    w.scrollBy({ left: dir * col, behavior: 'smooth' })
  }
  useEffect(() => {
    if (ref.current) ref.current.scrollLeft = 0
    measure()
    const w = ref.current
    const ro = w ? new ResizeObserver(measure) : null
    if (w && ro) { ro.observe(w); const t = w.querySelector('table'); if (t) ro.observe(t) }
    return () => ro?.disconnect()
  }, [reset])   // eslint-disable-line react-hooks/exhaustive-deps
  const goRef = useRef(go)
  goRef.current = go
  const on = useRef(enabled)
  on.current = enabled
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.drawer, .modal')) return
      const t = e.target as HTMLElement
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable) return
      const w = ref.current
      if (!on.current || !w || w.scrollWidth <= w.clientWidth) return
      const r = w.getBoundingClientRect()
      if (r.bottom < 0 || r.top > window.innerHeight) return   // the table is not on screen
      // two rows scrolled across on screen (exact and possible matches): the one across the middle of the screen
      const others = [...document.querySelectorAll<HTMLElement>('.fx-wrap')].filter((x) => x !== w && x.scrollWidth > x.clientWidth)
        .filter((x) => { const b = x.getBoundingClientRect(); return b.bottom > 0 && b.top < window.innerHeight })
      const mid = window.innerHeight / 2
      if (others.length && !(r.top <= mid && r.bottom >= mid)) return
      e.preventDefault()
      goRef.current(e.key === 'ArrowLeft' ? -1 : 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // hold and drag: a press on a button, a tick, a choice or a text field stays a click
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    const w = ref.current
    if (!enabled || !w || e.button !== 0 || e.pointerType === 'touch' || w.scrollWidth <= w.clientWidth) return
    if ((e.target as HTMLElement).closest('button, a, input, select, textarea, label')) return
    const x0 = e.clientX, left0 = w.scrollLeft
    let moved = false
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0
      if (!moved && Math.abs(dx) < 4) return
      if (!moved) { moved = true; w.classList.add('dragging'); window.getSelection()?.removeAllRanges() }
      w.scrollLeft = left0 - dx
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      w.classList.remove('dragging')
      // a drag is no click on what it ends over
      if (!moved) return
      const eat = (ev: MouseEvent) => { ev.stopPropagation(); ev.preventDefault() }
      window.addEventListener('click', eat, { capture: true, once: true })
      window.setTimeout(() => window.removeEventListener('click', eat, { capture: true }), 0)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  return { ref, go, down, measure, start: edge.start, end: edge.end }
}

/** The title one recording gets in the LNV – same as the main version, the DSP's, the LNV's, typed – chosen and typed
 *  right in the Title row, like every other field; or the recording mapped to another song. */
function TitlePick({ line, mode, final, isMain, mainTitle, source, choose, map, others = [] }: {
  line: Line; mode: TitleMode; final: string; isMain: boolean; mainTitle: string; source: string
  choose: (mode: TitleMode, text?: string) => void; map: () => void
  /** an exact match's one row: the titles of the rows and recordings merged into it, to take instead */
  others?: string[]
}) {
  const [typing, setTyping] = useState<string | null>(null)
  const keep: Keep = mode === 'muso' ? 'muso' : mode === 'lnv' ? 'lnv' : mode === 'custom' ? 'custom' : 'blank'
  const extra = others.filter((t) => t !== line.muso && t !== line.lnv)
  const options: DropOption<string>[] = [
    ...(line.lnv ? [{ value: 'lnv' as const, label: <KeepOption keep="lnv" tag="LNV" text={`Keep the LNV's title${line.def === 'lnv' ? ' (as is)' : ''}`} />, hint: line.lnv }] : []),
    { value: 'muso', label: <KeepOption keep="muso" tag={source} text={`Keep ${source}'s title${line.def === 'muso' ? ' (as is)' : ''}`} />, hint: line.muso },
    ...(!isMain ? [{ value: 'main' as const, label: <KeepOption keep="blank" tag="Main" text="Same as the main version" />, hint: mainTitle }] : []),
    ...extra.map((t, i) => ({ value: `o${i}`, label: <KeepOption keep="lnv" tag="Exact" text="Keep this title of the exact match" />, hint: t })),
    { value: 'custom', label: <KeepOption keep="custom" tag="Custom" text="Customise – type it" />, hint: mode === 'custom' ? final : 'Type the title for the LNV', sep: true },
    { value: 'map', label: 'Map to another song…', hint: 'It is a version of another song in the LNV' },
  ]
  const at = mode === 'custom' ? extra.indexOf(final) : -1
  return (
    <div className={`fc tp ${mode === 'custom' && at < 0 ? 'typed' : ''}`}>
      <Dropdown className="fc-dd tp-dd" tone={keep === 'blank' ? '' : at >= 0 ? 'lnv' : keep} value={at >= 0 ? `o${at}` : mode} options={options} label="What the LNV keeps for Title" menuWidth={310}
        shown={<><i className="dd-dot" />Keep: {mode === 'main' ? 'Main version' : at >= 0 ? 'Exact match title' : keepText(keep, source)}</>}
        onChange={(m) => { if (m === 'map') map(); else if (m === 'custom') setTyping(final); else if (m.startsWith('o')) choose('custom', extra[Number(m.slice(1))]); else choose(m as TitleMode) }} />
      {typing != null
        ? <EditBox initial={typing} label="Title for the LNV" placeholder="Type the title for the LNV" must="The title cannot be empty"
          done={(t) => { setTyping(null); if (t && t !== final) choose('custom', t) }} />
        : <EditLine label="title" edit={() => setTyping(final)}><b>{final}</b></EditLine>}
      {line.lnv && line.lnv !== final && <small className="fx-other lnv">LNV: {line.lnv}</small>}
    </div>
  )
}

/** A small chip: "Keeps LNV" · "Keeps Muso" · "Keeps IPI List" · "Keeps Customised". */
function KeepChip({ keep, source }: { keep: Keep; source: string }) {
  return <span className={`keep-chip ${keep}`} title={`The LNV keeps ${keep === 'custom' ? 'the value typed by you' : keep === 'blank' ? 'nothing – blank'
    : keep === 'ipi' ? 'the member’s name in the IPI / CAE list' : keep === 'all' ? 'every ISRC of the song' : keep === 'auto' ? 'the name that is not kept' : `${keepText(keep, source)}'s value`}`}>
    <i aria-hidden />Keeps {keepText(keep, source)}</span>
}

/** An option of the "keep" dropdown: its source as a coloured tag, then what it does. */
const KeepOption = ({ keep, tag, text }: { keep: Keep; tag: string; text: string }) =>
  <span className="keep-opt"><i className={`keep-tag ${keep}`}>{tag}</i>{text}</span>

/** A field's value with its pencil (see EditLine). */
const EditValue = ({ fl, value: v, note, edit }: { fl: string; value: string[]; note?: string | null; edit: () => void }) => (
  <EditLine label={labelOf(fl).toLowerCase()} edit={edit}>{!v.length ? <span className="muted">—</span> : fl === 'Link' ? <Links urls={v} /> : <Values fl={fl} v={v} />}{note && <small className="fx-fill-note">{note}</small>}</EditLine>
)

/** A name as the IPI / CAE list has it ("Ram Krishna"), with what the file wrote under it ("Muso: RK"). */
function Listed({ r, fl, source }: { r: CaseRecord; fl: string; source: string }) {
  const ip = ipiOf(r, fl)
  const raw = typedText(fl, list(r.fields[fl]))
  return (
    <MusoField r={r} f={fl}>{!ip ? (raw ? fl === 'ISRC' ? <Isrcs v={list(r.fields[fl])} /> : <>{raw}</> : <span className="muted">—</span>)
      : <>{ip.names.join(', ')}<small className="ipi-was" title="The IPI / CAE list has this member under the name above">{r.src === 'LNV' ? 'LNV' : source}: {raw}</small></>}</MusoField>
  )
}

/** One field of an exact match as it goes into the LNV: the value – edited in place with its pencil – and under it a
 *  dropdown saying what the LNV keeps: the LNV's own value, the DSP's, the IPI / CAE list's name, or a customised
 *  (typed) one. */
function FieldChoice({ fl, fc, from = [], source, pick, text, src }: { fl: string; fc: Choices; source: string; pick: (v: string[] | null) => void
  /** v3.6.0: the LNV rows it is for – ⋯ on several ISRCs */
  src?: { rows: number[]; title: string }
  /** v3.5.2: the names an alternate can take over – the song's own, the Original's */
  from?: AltFrom[]
  /** an ISRC cell that holds other text: the app never writes over it by itself */
  text?: string
}) {
  const [typing, setTyping] = useState<string | null>(null)
  const { lv, opts, ipis, mode, now, keep, def, all, auto } = fc
  const more = useIsrcMore(fl, now) && !!src
  const others = fc.rows ?? []
  const name = labelOf(fl), at = altAt(from, fc)
  const options: DropOption[] = [
    ...(all.length ? [{ value: 'all', label: <KeepOption keep="all" tag="All" text={fl === 'Link' ? 'Every link of the song – its rows’ and Muso’s, each once' : 'Every ISRC of the song, each once'} />,
      hint: fl === 'Link' ? `${all.length} links` : typedText(fl, all) }] : []),
    ...(auto.length ? [{ value: 'auto', label: <KeepOption keep="auto" tag="Auto" text={fl === ALT_FILM ? 'The film / album name that is not kept' : 'The work name that is not kept'} />, hint: auto.join('; ') }] : []),
    ...(lv.length ? [{ value: 'lnv', label: <KeepOption keep="lnv" tag="LNV" text={def === 'lnv' ? "Keep the LNV's value" : "Keep the LNV's value as written"} />, hint: typedText(fl, lv) }] : []),
    ...opts.map((v, i) => ({ value: `m${i}`, label: <KeepOption keep="muso" tag={source}
      text={!lv.length && `m${i}` === def ? `Keep ${source}'s – fills the blank` : !lv.length && i === 0 && def.startsWith('i') ? `Keep ${source}'s – fills the blank as written` : `Keep ${source}'s value`} />, hint: typedText(fl, v) })),
    ...others.map((x, j) => ({ value: `l${j}`, label: <KeepOption keep="lnv" tag={`Row ${x.row}`} text={`Keep LNV row ${x.row}'s value`} />, hint: typedText(fl, x.v) })),
    ...ipis.map((x, j) => ({ value: `i${j}`, label: <KeepOption keep="ipi" tag="IPI" text={`Keep the IPI List's real name (PA)${ipis.length > 1 ? ` – for ${x.from}'s` : ''}`} />,
      hint: `${x.v.join(', ')} – ${x.from} wrote ${x.raw.join(', ')}` })),
    ...from.map((x, i) => ({ value: `f${i}`, label: <KeepOption keep={x.side === 'muso' ? 'muso' : 'lnv'} tag={x.tag} text={x.text} />, hint: x.v[0] })),
    // v2.3.2: always – the LNV's value, Muso's and a typed one all left out
    // v3.11.1: not for an ISRC cell that has one
    ...(NEVER_BLANK.has(fl) && mode !== 'blank' ? [] : [{ value: 'blank', label: <KeepOption keep="blank" tag="—" text={lv.length ? 'Leave it blank – the LNV’s value goes' : 'Leave it blank'} />,
      hint: lv.length ? `Nothing in this cell – not “${typedText(fl, lv)}”` : opts.length ? `Nothing in this cell – not ${source}’s` : 'Nothing in this cell' }]),
    { value: 'custom', label: <KeepOption keep="custom" tag="Custom" text={fl === 'Link' ? 'Another link – type it' : 'Customise – type it'} />, hint: mode === 'custom' && at < 0 ? typedText(fl, now) : `Type the ${name.toLowerCase()} yourself`, sep: true },
  ]
  const edit = () => setTyping(typedText(fl, now))
  const choose = (m: string) => { if (m === 'custom') edit(); else if (/^f\d+$/.test(m)) pick(from[Number(m.slice(1))].v); else pick(fc.pickOf(m)) }
  const fills = !lv.length && mode === def && mode !== 'blank'
  const ip = mode.startsWith('i') ? ipis[Number(mode.slice(1))] : null
  const note = fl === 'ISRC' && text ? `The LNV's cell holds “${text}” – left as it is unless you choose` : fl === 'ISRC' && mode === 'all' ? `${all.length} ISRC${all.length > 1 ? 's' : ''}, the LNV's and ${source}'s, each once`
    : fl === 'Link' && mode === 'all' ? `${all.length} links – the Original keeps every link: Spotify, YouTube, the others in Website1 / Website2`
    : ALT_FIELDS.has(fl) ? (mode === 'auto' ? `filled by itself: the ${fl === ALT_FILM ? 'film / album' : 'work'} name that is not kept` : null) : fills ? `blank in the LNV – ${source}'s fills it` : null
  return (
    <div className={`fc ${mode === 'custom' && at < 0 ? 'typed' : ''}`}>
      <Dropdown className="fc-dd" tone={at >= 0 ? (from[at].side === 'muso' ? 'muso' : 'lnv') : keep === 'blank' ? '' : keep === 'all' ? 'ipi' : keep === 'auto' ? 'ipi' : keep} value={at >= 0 ? `f${at}` : mode} options={options} label={`What the LNV keeps for ${name}`} menuWidth={310}
        shown={<><i className="dd-dot" />Keep: {at >= 0 ? from[at].tag : /^l\d+$/.test(mode) ? `LNV row ${others[Number(mode.slice(1))]?.row}` : keep === 'all' && fl === 'Link' ? 'All links' : keepText(keep, source)}</>} onChange={choose} />
      {typing != null ? <TypeIn fl={fl} initial={typing} now={now} done={(v) => { setTyping(null); if (v) pick(v) }} />
        : more ? <IsrcMore v={now} src={{ kind: 'lnv', rows: src!.rows, had: now, title: src!.title }} save={pick}>{note && <small className="fx-fill-note">{note}</small>}</IsrcMore>
        : <EditValue fl={fl} value={now} note={note} edit={edit} />}
      {ip && <small className="fx-other ipi">IPI List – {ip.from} wrote: {ip.raw.join(', ')}</small>}
      {lv.length > 0 && fl !== 'Link' && (mode === 'custom' || mode.startsWith('m')) && <small className="fx-other lnv">LNV: {typedText(fl, lv)}</small>}
      {lv.length > 0 && mode === 'blank' && <small className="fx-other lnv">Left blank – the LNV had: {fl === 'Link' ? lv.join(' ') : typedText(fl, lv)}</small>}
      {fl === 'Link' && lv.length > 0 && mode !== 'lnv' && mode !== 'all' && <small className="fx-other lnv">LNV’s link: <Links urls={lv} /></small>}
    </div>
  )
}

