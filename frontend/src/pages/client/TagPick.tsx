import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Dropdown } from '../../components/ui'
import type { DropOption } from '../../components/ui'
import { TAG_WORD, tagKey, tagName, tagSearch } from '../../lib/songTags'
import type { SongTag, TagValue } from '../../lib/songTags'

/** The list's "Leave it blank" (nothing in the cell) and "Add …" (a value typed in the search box). */
const BLANK = '\u0000blank'
const ADD = '\u0000add:'

/** v2.5.6: a song's Language, Type of Work or Work type – its list with a search box ("ben" finds Bengali, "oriya"
 *  Odia). now: its value now; def: the one it has unless another is picked – an LNV row's own, or the Original's (from:
 *  'LNV' | 'Original'); picked: another one stands. pick(v): a value ('' – left blank) · null – back to def. A value the list
 *  lacks is typed in the search box and added – for every user (add). */
export function TagPick({ field, values, now, def, from, picked, pick, add, label, blank }: {
  field: SongTag; values: TagValue[]; now: string; def: string; from: string; picked: boolean
  pick: (v: string | null) => void
  /** adds a value to the list for everyone; resolves to it as the list has it */
  add: (name: string) => Promise<string>
  label: string
  /** v3.11.1: "Leave it blank" is an answer of its own, also while it is empty (Bulk edit) */
  blank?: boolean
}) {
  const [adding, setAdding] = useState(false)
  const word = TAG_WORD[field]
  const defName = def ? tagName(values, def) : null
  const nowName = now ? tagName(values, now) : null
  const opts: DropOption[] = []
  // the LNV's own spelling the list lacks ('HINDI / HARYANVI', 'POP'): offered as it is
  if (def && !defName) opts.push({ value: def, label: def, search: def, hint: `The ${from}’s – as written` })
  if (now && !nowName && now !== def) opts.push({ value: now, label: now, search: now, hint: 'Picked before – not in the list' })
  values.forEach((v, i) => opts.push({ value: v.name, label: v.name, search: tagSearch(v),
    hint: v.name === defName ? (def === v.name ? `The ${from}’s` : `The ${from}’s – written ${def}`) : v.added ? 'Added by a reviewer' : v.also?.length ? `Also ${v.also.join(', ')}` : undefined,
    sep: i > 0 && values[i - 1].group !== v.group }))
  if (now || def || blank) opts.push({ value: BLANK, label: 'Leave it blank', hint: `No ${word} in this cell`, sep: true })
  const value = now ? nowName ?? now : picked ? BLANK : ''
  const choose = async (v: string) => {
    if (v === BLANK) return pick(def || blank ? '' : null)
    if (v.startsWith(ADD)) {
      setAdding(true)
      try { v = await add(v.slice(ADD.length)) } catch { return } finally { setAdding(false) }
    }
    pick(def && tagKey(field, values, v) === tagKey(field, values, def) ? null : v)
  }
  return (
    <span className={`tg ${picked ? 'picked' : ''}`}>
      <Dropdown className="tg-dd" tone={picked ? 'custom' : now ? 'lnv' : ''} label={label} value={value} menuWidth={260} onChange={(v) => void choose(v)}
        title={`${label} – pick it from the list, or type to search; one the list lacks can be added for every user${picked ? ` · the ${from}’s: ${def || 'blank'}` : ''}`}
        shown={adding ? <span className="muted">Adding…</span> : now ? <><span className="dd-dot" />{nowName ?? now}{picked ? <small className="vk-auto">changed</small> : def ? <small className="vk-auto">{from === 'LNV' ? 'LNV' : `${from}’s`}</small> : null}</>
          : <span className="muted">{picked ? 'Left blank' : `Pick the ${word}`}</span>}
        search={{ placeholder: `Search or add a ${word}…`, empty: `No ${word} with that name`,
          extra: (q) => q && !tagName(values, q) ? { value: `${ADD}${q}`, label: <span className="vk-add"><Plus size={13} />Add “{q}”</span>, hint: `A ${word} the list lacks – added for every user` } : null }}
        options={opts} />
    </span>
  )
}
