import { ALT_FILM, durationOf, isrcsOf, pipe } from './editModel'
import type { CleanDecisionIn } from '../../lib/api'
import type { CaseRecord, ReviewCase, Step1, TypedData, TypedPerson, TypedPlace } from '../../types'
import { list, norm } from './Block'
import { value, writersOf } from './CaseParts'
import { CLASS_NAME, NO_PENDING, chooseClass, chooseSoloClass, gTicked, pendingItems, putBackItems, tickGroup } from './Families'
import type { Family, Group, Out, Pending, Solo } from './Families'
import { mapClassItems, rowClassKey, versionKindOf } from './matchModel'
import { draftOf, itemsOf } from './reviewModel'

/** "Add a song": the songs of the sheets a song can take – another song name's exact and possible matches, the songs
 *  not in the LNV – what adding one saves, and the check of a song typed by hand. No React here: unit-tested in Node. */

/** Where a song of the sheets stands: another song name's exact or possible match, a song not in the LNV, one of this
 *  song's own matches (v2.5.14 – said where it is: To check, Original …), a song sent to a new row, a deleted song. */
export type PickKind = 'exact' | 'possible' | 'new' | 'here' | 'newrow' | 'deleted'
export type Pick = {
  key: string; kind: PickKind; c: ReviewCase; g?: Group; title: string; from: string
  film: string; writers: string; isrcs: string[]; rows: number[]; checked: boolean
  /** v2.5.14, one of this song's own: its card, its recording beside no LNV row, or its answer "not this song" – and
   *  where it is now */
  x?: Solo; o?: Out; r?: CaseRecord; where?: string
}

const isrcsOf2 = (...rs: (CaseRecord | undefined)[]) => [...new Set(rs.flatMap((r) => (r ? list(r.fields.ISRC) : [])))]

/** Every song the sheets have that a song can take, and – v2.5.14 – the ones it has already: the other song names'
 *  matches, the songs not in the LNV, the songs sent to a new row or deleted (gone), and this song's own matches,
 *  recordings and answers – so that what the ISRC check names can always be found. */
export function picksFor(f: Family, families: Family[], loose: ReviewCase[], p: Pending, gone: ReviewCase[] = []): Pick[] {
  const out: Pick[] = []
  for (const x of families) {
    if (x.id === f.id) continue
    for (const g of x.groups) {
      const e = g.entries.find((y) => !y.v) ?? g.entries[0]
      if (!e.c.answer.song) continue
      out.push({ key: `${x.id}|${g.key}`, kind: g.match, c: e.c, g, title: value(g.lnv.fields.Title) || value(g.recs[0].fields.Title), from: x.title,
        film: value(g.lnv.fields['Film / album']), writers: writersOf(g.lnv).join(', '),
        isrcs: isrcsOf2(g.lnv, ...g.recs), rows: g.rows, checked: gTicked(p, g) })
    }
  }
  // this song's own: each card, each recording beside no LNV row, each answer "not this song"
  for (const g of f.groups) {
    out.push({ key: `here|${g.key}`, kind: 'here', c: g.entries[0].c, g, title: value(g.lnv.fields.Title) || value(g.recs[0]?.fields.Title), from: f.title,
      film: value(g.lnv.fields['Film / album']), writers: writersOf(g.lnv).join(', '), isrcs: isrcsOf2(g.lnv, ...g.recs), rows: g.rows,
      checked: g.chosen, where: g.cls ? CLASS_NAME[g.cls] : 'To check' })
  }
  const solos = [...(f.solos ?? []), ...(f.mainSolo && !f.mainSolo.chosen ? [f.mainSolo] : [])]
  for (const x of solos) {
    out.push({ key: `here|${x.key}`, kind: 'here', c: x.c, x, r: x.r, title: value(x.r.fields.Title), from: f.title, film: value(x.r.fields['Film / album']),
      writers: writersOf(x.r).join(', '), isrcs: isrcsOf2(x.r), rows: [], checked: x.chosen, where: x.cls ? CLASS_NAME[x.cls] : 'To check' })
  }
  for (const { c, r } of f.rest ?? []) {
    if (solos.some((x) => x.r.id === r.id)) continue
    out.push({ key: `here|r${r.id}`, kind: 'here', c, r, title: value(r.fields.Title), from: f.title, film: value(r.fields['Film / album']),
      writers: writersOf(r).join(', '), isrcs: isrcsOf2(r), rows: [], checked: false, where: 'Beside no LNV row' })
  }
  for (const o of f.out ?? []) {
    const r = o.recs[0]
    if (!r) continue
    out.push({ key: `here|${o.key}`, kind: 'here', c: o.c ?? f.cases[0], o, r, title: value(r.fields.Title) || value(o.lnv.fields.Title), from: f.title,
      film: value(o.lnv.fields['Film / album']) || value(r.fields['Film / album']), writers: writersOf(o.lnv).join(', ') || writersOf(r).join(', '),
      isrcs: isrcsOf2(o.lnv, ...o.recs), rows: o.rows, checked: true, where: 'Not a match' })
  }
  for (const c of loose) {
    const r = c.muso[0]
    if (!r || r.id == null || !c.answer.song) continue
    out.push({ key: `n|${c.id}`, kind: 'new', c, title: c.title, from: c.title, film: value(r.fields['Film / album']), writers: writersOf(r).join(', '),
      isrcs: list(r.fields.ISRC), rows: [], checked: false })
  }
  // the songs sent to a new row or deleted (the ones of this song are among its own answers above)
  const mine = new Set((f.out ?? []).map((o) => o.c?.id).filter(Boolean))
  for (const c of gone) {
    const r = c.muso[0]
    if (!r || r.id == null || mine.has(c.id)) continue
    out.push({ key: `g|${c.id}`, kind: c.answer.choice === 'deleted' ? 'deleted' : 'newrow', c, title: c.title, from: c.title,
      film: value(r.fields['Film / album']), writers: writersOf(r).join(', '), isrcs: isrcsOf2(...c.muso), rows: (c.was ?? []).map((x) => x.row!).filter((x) => x != null), checked: true })
  }
  return out.sort((a, b) => a.title.localeCompare(b.title) || (a.rows[0] ?? 0) - (b.rows[0] ?? 0))
}

/** v2.5.14: the songs of the sheets that have one of these ISRCs (typed: "INH100510220 | INH100510221") – the one whose
 *  ISRC it is first (its recording's, its LNV row's own ISRC cell), then the rows that hold it in their other columns. */
export function picksWithIsrc(isrcText: string, picks: Pick[]): Pick[] {
  const want = isrcsOf(isrcText).isrcs.map(norm).filter((x) => x.length === 12)
  if (!want.length) return []
  const hit = (xs: string[]) => xs.some((i) => want.includes(norm(i)))
  const own = (x: Pick) => hit([...(x.g ? x.g.recs.flatMap((r) => list(r.fields.ISRC)) : []), ...(x.r ? list(x.r.fields.ISRC) : []),
    ...(x.kind === 'new' || x.kind === 'newrow' || x.kind === 'deleted' ? x.isrcs : []), ...(x.g ? list(x.g.lnv.fields.ISRC).slice(0, 1) : [])])
  // its own ISRC first; then the row holding fewest ISRCs (a remix's own row before the Original whose society columns
  // hold the remix's ISRC too)
  const many = (x: Pick) => (x.g ? list(x.g.lnv.fields.ISRC).length : x.isrcs.length)
  return picks.filter((x) => hit(x.isrcs)).sort((a, b) => Number(own(b)) - Number(own(a)) || many(a) - many(b))
}

/** The song of a song name others are added to: its own (not one added to it), in its own place in the LNV. */
export const homeOf = (f: Family): ReviewCase | null => f.cases.find((c) => !c.joined && c.answer.song && c.muso[0]?.id != null && !c.muso[0].moved) ?? null

/** v2.5.14: what a pick of this song's own does – checks it as an Other version (to check, deleted, beside no LNV row),
 *  puts back an answer "not this song" (it is to check again), or nothing: it is checked here already. */
export function hereItems(pick: Pick, d: Step1): CleanDecisionIn[] {
  if (pick.o) return putBackItems(pick.o, d)
  const kindOf = (titles: string[], tag?: string | null) => versionKindOf(titles, tag)
  if (pick.g && pick.g.cls !== 'exact' && pick.g.cls !== 'version') {
    const q = chooseClass(NO_PENDING, d, pick.g, 'version')
    const kind = kindOf([value(pick.g.recs[0]?.fields.Title), value(pick.g.lnv.fields.Title)], pick.g.recs[0]?.version)
    return pendingItems({ ...q, vtype: Object.fromEntries(pick.g.rows.map((row) => [rowClassKey(row), kind])) }, d)
  }
  if (pick.x && pick.x.cls !== 'exact' && pick.x.cls !== 'version') {
    const q = chooseSoloClass(NO_PENDING, d, pick.x, 'version')
    return pendingItems({ ...q, vtype: { [pick.x.key]: kindOf([value(pick.x.r.fields.Title)], pick.x.r.version) } }, d)
  }
  return []
}

/** What adding a pick to a song saves: a match joins its song name with its LNV row, checked; a song not in the LNV
 *  becomes versions of it – as does (v2.5.14) a song sent to a new row or deleted, checked as Other versions. */
export function addItems(pick: Pick, f: Family, d: Step1): CleanDecisionIn[] {
  if (pick.kind === 'here') return hereItems(pick, d)
  const home = homeOf(f)
  if (!home) return []
  if (pick.kind === 'new' || pick.kind === 'newrow' || pick.kind === 'deleted' || !pick.g) {
    const row = home.answer.rows?.[0] ?? f.exact[0]?.rows[0] ?? f.groups[0]?.rows[0]
    const recs = pick.c.muso.filter((r) => r.in && r.id != null && r.id !== home.muso[0].id)
    return [...recs.map((r) => ({ key: `map:${r.id}`, choice: 'join' as const, data: { to: home.muso[0].id!, row, title: f.title, from: pick.c.title } })),
      ...(pick.kind === 'new' ? [] : mapClassItems(recs))]
  }
  const songs = [...new Map(pick.g.entries.filter((e) => e.c.answer.song && !f.cases.some((c) => c.id === e.c.id)).map((e) => [e.c.answer.song!, e.c])).values()]
  return [...songs.map((c) => ({ key: `family:${c.answer.song}`, choice: 'join' as const, data: { to: home.answer.song, title: f.title, from: c.title } })),
    ...pendingItems(tickGroup(NO_PENDING, pick.g, true, d.picks), d)]
}

/* ---------- v2.5.16: several songs ticked at once – added to this song, or each a new row ---------- */

/** One ticked song "Add to <song>" can take: not one of this song's own still in it (an answer "not this song" is). */
export const canAddToSong = (x: Pick) => x.kind !== 'here' || !!x.o
/** One ticked song "Create new row" can take: a song Not in the LNV, or a deleted one – it becomes a song of its own in
 *  the LNV (New row). A match keeps its LNV row; a song sent to a new row has one already. */
export const canNewRow = (x: Pick) => x.kind === 'new' || x.kind === 'deleted'
/** "Add to <song>": each ticked song goes to this song's To check list – there the reviewer puts it in Original (its
 *  title the Alternative work name), Other version or Not a match → New row. A song Not in the LNV becomes versions of
 *  it, another song's match joins it with its LNV row, this song's own answer "not this song" is put back. */
export function addToSongItems(picks: Pick[], f: Family, d: Step1): CleanDecisionIn[] {
  return picks.filter(canAddToSong).flatMap((x) => x.kind === 'here' ? putBackItems(x.o!, d) : addItems(x, f, d))
}
/** "Create new row": each ticked song Not in the LNV (or deleted) is answered New row – a row of its own in the LNV. */
export function newRowPickItems(picks: Pick[], d: Step1): CleanDecisionIn[] {
  const seen = new Set<string>()
  return picks.filter(canNewRow).filter((x) => !seen.has(x.c.id) && !!seen.add(x.c.id))
    .flatMap((x) => itemsOf(x.c, { ...draftOf(x.c, d.picks), choice: 'add', rows: [] }))
}

/* ---------- a song typed by hand ---------- */

/** must: one composer or lyricist (a name) is needed – v2.5.17: a CAE / IPI number never is (when typed: 8 to 11 digits). */
export const GROUPS: { id: keyof TypedData['people']; label: string; must: boolean }[] = [
  { id: 'composers', label: 'Composer', must: true }, { id: 'authors', label: 'Lyricist', must: true },
  { id: 'singers', label: 'Singer', must: false }, { id: 'publishers', label: 'Publisher', must: false }]
export const blankPerson = (): TypedPerson => ({ name: '', ipi: '', joshua: '', perf: '', mech: '' })
export const blankSong = (to: string, toTitle: string): TypedData => ({ title: '', album: '', alt_title: '', alt_movie: '', isrc: '', links: [''], to, to_title: toTitle,
  people: { composers: [blankPerson()], authors: [blankPerson()], singers: [blankPerson()], publishers: [blankPerson()] }, more: {}, place: '', kind: '' })

/* ---------- v2.5.17: where a typed song goes – Original or Other version – and who added it ---------- */

/** Where a typed song is: the song's Original (merged into its row) or an Other version (a row of its own). A song
 *  typed before v2.5.17 has none: an Other version, as it was written. */
export const typedPlace = (t: { data: TypedData }): TypedPlace => t.data.place || 'version'
/** Its place in words. */
export const placeName = (t: { data: TypedData }) => ({ original: 'Original', version: `Other version · ${typedKind(t)}`, not_ours: 'Not our client', deleted: 'Deleted', check: 'To check' })[typedPlace(t)]
/** v3.6.0: made from one ISRC, its details still to check. */
export const typedOpen = (typed: { data: TypedData }[]) => typed.filter((t) => typedPlace(t) === 'check').length
/** Its kind of version: the one picked, else what its title says. */
export const typedKind = (t: { data: TypedData }) => t.data.kind?.trim() || versionKindOf([t.data.title])
/** The key its links to other songs are saved under ("versionof:t<its key>"). */
export const typedLinkKey = (t: { key: string }) => `t${t.key.replace(/^song:/, '')}`
/** "Added by …": who typed it (a song typed before v2.5.17: you). */
export const typedBy = (t: { data: TypedData }) => t.data.by?.trim() || 'you'
/** The typed songs of a song name in Original or Other version. */
export const typedIn = <T extends { data: TypedData }>(typed: T[], place: TypedPlace) => typed.filter((t) => typedPlace(t) === place)

/* ---------- v2.5.17: a typed song's fields in step 2's tables – each with its pencil, like an LNV row's ---------- */

/** The LNV column (the form's "more") a typed song keeps a step 2 field in. */
export const TYPED_MORE: Record<string, string> = {
  Year: 'RELEASEYEARYYYY', 'Release date': 'DATEOFRELEASEDDMMYYYY', Duration: 'DURATIONHHMMSS',
  Language: 'LANGUAGE', 'Type of Work': 'TYPEOFWORK', 'Work type': 'WORKTYPE',
}
const PEOPLE: Record<string, keyof TypedData['people']> = { Composer: 'composers', Lyricist: 'authors', Singer: 'singers', Publisher: 'publishers' }
/** The fields of a typed song step 2 shows with a pencil. */
export const typedEditable = (fl: string) => ['Title', 'Film / album', 'ISRC', 'Alternate title', ALT_FILM, 'Link'].includes(fl) || fl in PEOPLE || fl in TYPED_MORE
/** Its links as one box shows them, and back: a space, comma or | between two. */
export const linksOf = (text: string) => [...new Set(text.split(/[\s,|]+/).map((x) => x.trim()).filter(Boolean))]

/** A field of a typed song as step 2 shows it: one entry per value (names, ISRCs, links); the Alternative work name and
 *  Alternate Film / album as typed ("A | B"). */
export function typedField(t: TypedData, fl: string): string[] {
  const one = (x?: string) => (x?.trim() ? [x.trim()] : [])
  if (fl === 'Title') return one(t.title)
  if (fl === 'Film / album') return one(t.album)
  if (fl === 'ISRC') return isrcsOf(t.isrc).isrcs
  if (fl === 'Alternate title') return one(t.alt_title || t.more?.ALTERNATEWORK)
  if (fl === ALT_FILM) return one(t.alt_movie)
  if (fl === 'Link') return t.links.map((x) => x.trim()).filter(Boolean)
  if (fl in PEOPLE) return t.people[PEOPLE[fl]].map((p) => p.name.trim()).filter(Boolean)
  if (fl in TYPED_MORE) { const v = t.more?.[TYPED_MORE[fl]]?.trim() ?? ''; return fl === 'Duration' ? one(durationOf(v) || v) : one(v) }
  return []
}

/** HH:MM:SS – how the LNV keeps a length – from step 2's minutes:seconds. */
const hms = (mmss: string) => {
  const m = mmss.match(/^(\d+):(\d{2})$/)
  if (!m) return mmss
  const s = +m[1] * 60 + +m[2]
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((x) => String(x).padStart(2, '0')).join(':')
}

/** A typed song with one field changed in step 2 (its pencil; v: the field's values, [] – left blank) – what the form
 *  saves. People keep their CAE / IPI, Joshua ID and shares by name; one name corrected for one keeps them too. */
export function typedPatch(t: TypedData, fl: string, v: string[]): TypedData {
  // v3.11.1: a field the form asks for, emptied by hand: left blank on purpose
  const k = BLANK_OF[fl], next = patched(t, fl, v)
  if (!k) return next
  const { blank: was = [], ...rest } = next
  const empty = k === 'people' ? ![...next.people.composers, ...next.people.authors].some((p) => p.name.trim()) : !v.length
  const blank = [...was.filter((x) => x !== k), ...(empty ? [k] : [])]
  return blank.length ? { ...rest, blank } : rest
}
const BLANK_OF: Record<string, string> = { 'Film / album': 'album', Link: 'links', Composer: 'people', Lyricist: 'people' }
/** v3.11.1: an instrumental needs no composer or lyricist, nor a language. */
export const isInstrumental = (workType: string | undefined) => /^\s*instrumental/i.test(workType ?? '')
function patched(t: TypedData, fl: string, v: string[]): TypedData {
  const one = v.join(' | ').trim()
  if (fl === 'Title') return { ...t, title: v[0]?.trim() ?? '' }
  if (fl === 'Film / album') return { ...t, album: v[0]?.trim() ?? '' }
  if (fl === 'ISRC') return { ...t, isrc: one }
  if (fl === 'Alternate title') { const { ALTERNATEWORK: _, ...more } = t.more ?? {}; return { ...t, alt_title: one, more } }
  if (fl === ALT_FILM) return { ...t, alt_movie: one }
  if (fl === 'Link') return { ...t, links: v.length ? v : [''] }
  if (fl in PEOPLE) {
    const g = PEOPLE[fl], was = t.people[g].filter((p) => p.name.trim() || p.ipi.trim())
    const left = was.filter((p) => !v.some((x) => norm(x) === norm(p.name)))
    const fresh = v.filter((x) => !was.some((p) => norm(x) === norm(p.name)))
    const people = v.map((name) => {
      const own = was.find((p) => norm(p.name) === norm(name))
      if (own) return { ...own, name }
      return left.length === 1 && fresh.length === 1 ? { ...left[0], name } : { ...blankPerson(), name }
    })
    return { ...t, people: { ...t.people, [g]: people.length ? people : [blankPerson()] } }
  }
  if (fl in TYPED_MORE) {
    const k = TYPED_MORE[fl], { [k]: _, ...more } = t.more ?? {}
    return { ...t, more: one ? { ...more, [k]: fl === 'Duration' ? hms(one) : one } : more }
  }
  return t
}

/** What stops a typed song changed in step 2 from being saved (where it goes aside – a song typed before v2.5.17 has
 *  none, and stays an Other version); '' – nothing. */
export const typedPatchProblem = (t: TypedData) => { const { place: _, ...rest } = problems(t); return Object.values(rest)[0] ?? '' }

/** The ISRC of a typed song – or several, with a pipe between them. */
export const isrcOf = (t: string) => pipe(isrcsOf(t).isrcs)
const digits = (t: string) => t.replace(/[\s.]/g, '')

/** What is missing or wrong, per field – the same rules as the server's (engine/typed.py); where it goes is asked here
 *  (the server takes a song without it as an Other version). */
export function problems(t: TypedData): Record<string, string> {
  const out: Record<string, string> = {}, blank = new Set(t.blank)
  if (!t.title.trim()) out.title = 'Title is required'
  if (!t.album.trim() && !t.split && !blank.has('album')) out.album = 'Album is required'
  if (!t.isrc.trim()) out.isrc = 'ISRC is required'
  else if (!isrcOf(t.isrc) || isrcsOf(t.isrc).wrong.length) out.isrc = 'ISRC must be 12 characters, e.g. INH100510220'
  const links = t.links.map((x) => x.trim()).filter(Boolean)
  const badLink = links.find((x) => !/^https?:\/\/[^\s/]+\.[^\s/]+/i.test(x))
  if (badLink) out.links = `Not a link: ${badLink.slice(0, 60)}`
  else if (!links.length && !t.split && !blank.has('links')) out.links = 'At least one song link is required'
  for (const g of GROUPS) {
    for (const p of t.people[g.id]) {
      const name = p.name.trim(), ipi = digits(p.ipi)
      if (!name && !ipi) continue
      if (!name) out[g.id] = `${g.label}: a CAE / IPI number has no name`
      else if (ipi && !/^\d{8,11}$/.test(ipi)) out[g.id] = `${g.label} ${name}: the CAE / IPI number must be 8 to 11 digits`
      for (const s of [p.perf, p.mech]) if (String(s ?? '').trim() && !(Number(s) >= 0 && Number(s) <= 100)) out[g.id] = `${g.label} ${name}: a share must be a number from 0 to 100`
    }
  }
  if (!t.split && !blank.has('people') && !isInstrumental(t.more?.WORKTYPE) && ![...t.people.composers, ...t.people.authors].some((p) => p.name.trim() || p.ipi.trim())) out.composers ??= 'At least one composer or lyricist is required'
  // v2.5.17: asked – Original or Other version
  if (!t.split && t.place !== 'original' && t.place !== 'version') out.place = 'Choose where it goes: Original or Other version'
  return out
}
