/** v2.5.6: step 2's song details – Language, Type of Work, Work type: the app's own values (each with the other
 *  spellings LNVs write: BENGALI(BANGLA), ORIYA, Flim Song, Vocal …, so the search finds them and 'HINDI', 'Hindi'
 *  and 'hindi ' are one value when versions are compared) and the ones reviewers added – one list each for every
 *  user (backend/catalogue/songlists.py keeps the same names). */
export const SONG_TAGS = ['Language', 'Type of Work', 'Work type'] as const
export type SongTag = (typeof SONG_TAGS)[number]
export type TagValue = { name: string; also?: string[]; group?: string; added?: boolean }

const L = (group: string, names: (string | [string, ...string[]])[]): TagValue[] =>
  names.map((x) => (Array.isArray(x) ? { name: x[0], also: x.slice(1), group } : { name: x, group }))

export const OWN_TAGS: Record<SongTag, TagValue[]> = {
  Language: [
    ...L('Scheduled', ['Hindi', ['Bengali', 'Bangla', 'Bengali(Bangla)'], 'Telugu', 'Marathi', 'Tamil', 'Urdu', 'Gujarati', 'Kannada',
      ['Odia', 'Oriya'], 'Malayalam', ['Punjabi', 'Panjabi'], ['Assamese', 'Asamiya'], 'Maithili', ['Santali', 'Santhali'], 'Kashmiri',
      'Nepali', 'Sindhi', 'Dogri', 'Konkani', ['Manipuri', 'Meitei', 'Meiteilon'], 'Bodo', 'Sanskrit']),
    ...L('Regional', ['Bhojpuri', 'Haryanvi', 'Rajasthani', 'Marwari', 'Awadhi', ['Braj', 'Braj Bhasha'], 'Bundeli', 'Chhattisgarhi',
      'Garhwali', 'Kumaoni', ['Pahari', 'Himachali'], 'Magahi', 'Angika', 'Bajjika', ['Nagpuri', 'Sadri'], 'Sambalpuri', 'Kutchi',
      'Tulu', 'Kodava', 'Beary', 'Saurashtra', ['Banjara', 'Lambadi'], 'Gondi', 'Kurukh', 'Mundari', 'Ho', 'Bhili', 'Khasi', 'Garo',
      'Mizo', 'Kokborok', 'Nagamese', 'Lepcha', 'Sikkimese']),
    ...L('Other', ['English', 'Instrumental', 'Arabic', 'Persian', 'Sinhala', 'Malay', 'Spanish', 'French']),
  ],
  'Type of Work': L('', [['Film Song', 'Flim Song', 'Film Songs'], ['Album Song', 'Album Songs'], ['Film BGM', 'Flim BGM'], 'TV BGM', 'TV Title',
    ['TV Songs', 'TV Song'], 'WEB Series BGM', ['WEB Series Songs', 'Web Series Song'], ['AD Jingle', 'Jingle', 'Ad Jingles'], 'Channel ID']),
  'Work type': L('', [['Vocals', 'Vocal'], 'Instrumental']),
}

/** What the screens call each: "the language" … */
export const TAG_WORD: Record<SongTag, string> = { Language: 'language', 'Type of Work': 'type of work', 'Work type': 'work type' }

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
/** Every value of a list: the app's own, then the added ones (a name once, its spelling aside). */
export function tagValues(field: SongTag, added: string[] = []): TagValue[] {
  const out = [...OWN_TAGS[field]]
  const seen = new Set(out.flatMap((v) => [v.name, ...(v.also ?? [])].map(squash)))
  for (const a of added) if (a && !seen.has(squash(a))) { seen.add(squash(a)); out.push({ name: a, added: true, group: 'Added' }) }
  return out
}

/** The list's name for a value as an LNV writes it ('HINDI' → 'Hindi', 'ORIYA' → 'Odia', 'Flim Song ' → 'Film Song') –
 *  null when the list lacks it. */
export function tagName(values: TagValue[], v: string | null | undefined): string | null {
  const k = squash(v ?? '')
  if (!k) return null
  return values.find((x) => [x.name, ...(x.also ?? [])].some((y) => squash(y) === k))?.name ?? null
}

/** A value as a key to compare – a language can be several ('HINDI / HARYANVI'): the same key, the same value. */
export function tagKey(field: SongTag, values: TagValue[], v: string | null | undefined): string {
  const parts = field === 'Language' ? (v ?? '').split(/\s*(?:\/|,|&|\+|\band\b)\s*/i) : [v ?? '']
  return parts.map((x) => (tagName(values, x) ?? x).trim()).map(squash).filter(Boolean).sort().join('+')
}

/** Two values differ – a blank on either side is nothing to compare. */
export function tagsDiffer(field: SongTag, values: TagValue[], a: string | null | undefined, b: string | null | undefined) {
  const x = tagKey(field, values, a), y = tagKey(field, values, b)
  return !!x && !!y && x !== y
}

/** The words a search looks in: the name and its other spellings. */
export const tagSearch = (v: TagValue) => [v.name, ...(v.also ?? [])].join(' ')
