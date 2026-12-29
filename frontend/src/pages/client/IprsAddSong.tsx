import { useEffect, useState } from 'react'
import { Check, Plus, Trash2 } from 'lucide-react'
import { ConfirmDialog, Drawer } from '../../components/ui'
import { api } from '../../lib/api'
import type { IprsFamily, IprsItem } from '../../lib/api'
import type { SongForm, TypedData } from '../../types'
import { n } from './Block'
import { Credits, SongTagFields, TAG_COLUMN, useLnvPeople } from './Credits'
import { creditsOf, creditsProblem, peopleOf } from './creditsModel'
import type { Credit } from './creditsModel'
import { isInstrumental, GROUPS, blankSong, isrcOf, problems } from './addSongModel'
import { addKind, useKinds } from './kinds'
import { versionKindOf } from './matchModel'

/** v3.1.0 – "Add a song" in LNV vs IPRS: a song typed with all its details, the Muso vs LNV form's way – title, album,
 *  ISRC, where it goes (the song's Original: merged into its row – or an Other version: a row of its own under the
 *  song), links, Language / Type of Work / Work type from the lists, Credits, every other field of the stage 2 LNV.
 *  Saved as the answer add:<id> (engine/iprs_review.py). edit: one typed before, to correct. */
export type IprsTyped = { key: string; data: TypedData }
export const newTypedKey = () => `add:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

export function IprsAddSong({ f, clientId, edit, save, close }: {
  f: IprsFamily; clientId: number; edit?: IprsTyped
  save: (items: IprsItem[], said?: string) => Promise<boolean>; close: () => void
}) {
  const [form, setForm] = useState<SongForm | null>(null)
  const [failed, setFailed] = useState('')
  const [start] = useState<TypedData>(() => {
    const b = blankSong(f.key, f.title)
    if (!edit) return b
    return { ...b, ...edit.data, links: edit.data.links?.length ? edit.data.links : [''], more: edit.data.more ?? {},
      people: Object.fromEntries(GROUPS.map((g) => [g.id, edit.data.people?.[g.id] ?? []])) as TypedData['people'] }
  })
  const [t, setT] = useState<TypedData>(start)
  const [credits, setCredits] = useState<Credit[]>(() => creditsOf(start.people))
  const setCr = (fn: (c: Credit[]) => Credit[]) => setCredits((xs) => { const next = fn(xs); setT((x) => ({ ...x, people: peopleOf(next) })); return next })
  const people = useLnvPeople(clientId, 2)
  const kinds = useKinds()
  const [newKind, setNewKind] = useState('')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  useEffect(() => { api.iprsSongForm(clientId).then(setForm).catch((e) => setFailed((e as Error).message)) }, [clientId])
  const dirty = JSON.stringify(t) !== JSON.stringify(start)
  const crProblem = form ? creditsProblem(credits, form.slots) : ''
  const wrong: Record<string, string> = tried ? { ...problems(t), ...(crProblem ? { credits: crProblem } : {}) } : {}
  const crWrong = wrong.credits || GROUPS.map((g) => wrong[g.id]).find(Boolean)
  const put = (patch: Partial<TypedData>) => setT((x) => ({ ...x, ...patch }))
  const autoKind = versionKindOf([t.title])
  const tryClose = () => { if (dirty) setAsking(true); else close() }
  const submit = async () => {
    setTried(true)
    if (Object.keys(problems(t)).length || crProblem) { window.setTimeout(() => document.querySelector('.ir-add .bad')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 0); return }
    setBusy(true)
    const data = { ...t, to: f.key, to_title: f.title, people: peopleOf(credits), isrc: isrcOf(t.isrc), kind: t.place === 'version' ? t.kind || autoKind : '' }
    const where = data.place === 'original' ? 'Original (merged into its row)' : `Other version · ${data.kind}`
    const ok = await save([{ key: edit?.key ?? newTypedKey(), data: data as unknown as Record<string, unknown>, song: f.key, title: f.title,
      log: { text: edit ? `Typed song “${data.title}” corrected` : `Song typed and added: “${data.title}” – ${where}` } }],
    edit ? `“${data.title}” is corrected – ${where}` : `“${data.title}” is added to “${f.title}” – ${where}`)
    setBusy(false)
    if (ok) close()
  }
  const field = (k: 'title' | 'album' | 'isrc' | 'alt_title' | 'alt_movie', label: string, ph: string, must = true) => (
    <label className={`as-f ${wrong[k] ? 'bad' : ''}`}><span>{label} {must ? <i className="as-req">required</i> : <i className="as-opt">optional</i>}</span>
      <input value={t[k] ?? ''} onChange={(e) => put({ [k]: e.target.value })} placeholder={ph} aria-label={label} aria-invalid={!!wrong[k]} />{wrong[k] && <small>{wrong[k]}</small>}</label>
  )
  const head = f.rows[0]
  const tagCols = new Set(Object.values(TAG_COLUMN))
  const otherMore = (form?.more ?? []).filter((m) => !tagCols.has(m.key))
  return (
    <Drawer open onClose={tryClose} title={edit ? <>Edit “{edit.data.title}”</> : <>Add a song to “{f.title}”</>}
      subtitle={<span className="muted">{edit ? `Added by ${edit.data.by || 'you'}. A change shows in the song and in Preview in LNV.` : 'Type all its details – it goes into the stage 2 LNV with this song: merged into its Original row, or a row of its own under it.'}</span>}>
      {failed ? <div className="alert bad">{failed}</div> : !form ? <div className="loading"><span className="spinner" />Reading the stage 2 LNV’s fields…</div> : (
        <form className="as-form ir-add" onSubmit={(e) => { e.preventDefault(); void submit() }} noValidate>
          <div className="as-grid">{field('title', 'Title', 'Song title')}{field('album', 'Album', 'Film / album')}{field('isrc', 'ISRC', 'INH100510220 | INH100510221')}
            {field('alt_title', 'Alternative work name', 'Another name of the song (A | B for several)', false)}{field('alt_movie', 'Alternate Film / album', 'Another film / album name', false)}</div>
          <fieldset className={`as-set as-place ${wrong.place ? 'bad' : ''}`}>
            <legend>Where does it go? <i className="as-req">required</i></legend>
            <div className="as-place-opts" role="radiogroup" aria-label="Where the song goes">
              <button type="button" role="radio" aria-checked={t.place === 'original'} className={`as-place-o ${t.place === 'original' ? 'on' : ''}`} onClick={() => put({ place: 'original', kind: '' })}>
                <i className="keep-radio" aria-hidden /><span><b>Original</b><small>The song itself – merged into the Original, LNV row {head.row}: its title goes into the Alternate Work, its ISRC into the ISRC cell.</small></span></button>
              <button type="button" role="radio" aria-checked={t.place === 'version'} className={`as-place-o ${t.place === 'version' ? 'on' : ''}`} onClick={() => put({ place: 'version', kind: t.kind || autoKind })}>
                <i className="keep-radio" aria-hidden /><span><b>Other version</b><small>A remix, lofi, unplugged … – a row of its own in the LNV, under the song’s last row.</small></span></button>
            </div>
            {t.place === 'version' && (
              <div className="as-kind">
                <span className="as-kind-q">What kind of version is it?</span>
                <div className="kind-grid" role="radiogroup" aria-label="Kinds of version">
                  {(t.kind && !kinds.includes(t.kind) ? [...kinds, t.kind] : kinds).map((k) => (
                    <button key={k} type="button" role="radio" aria-checked={(t.kind || autoKind) === k} className={`kind-o ${(t.kind || autoKind) === k ? 'on' : ''}`} onClick={() => put({ kind: k })}>
                      <i className="keep-radio" aria-hidden /><span>{k}{k === autoKind && <small>from the title</small>}</span></button>))}
                </div>
                <div className="kind-add">
                  <input value={newKind} maxLength={60} onChange={(e) => setNewKind(e.target.value)} placeholder="Another kind – type it (for every user)" aria-label="A new kind of version"
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addKind(newKind, kinds).then((k) => { put({ kind: k }); setNewKind('') }) } }} />
                  <button type="button" className="btn sm" disabled={!newKind.trim()} onClick={() => void addKind(newKind, kinds).then((k) => { put({ kind: k }); setNewKind('') })}><Plus size={14} />Add</button>
                </div>
              </div>
            )}
            {wrong.place && <small>{wrong.place}</small>}
          </fieldset>
          <fieldset className={`as-set ${wrong.links ? 'bad' : ''}`}>
            <legend>Song links <i className="as-req">required</i></legend>
            {t.links.map((u, i) => (
              <div key={i} className="as-line"><input value={u} onChange={(e) => put({ links: t.links.map((x, j) => (j === i ? e.target.value : x)) })} placeholder="https://open.spotify.com/… or any other platform" aria-label={`Song link ${i + 1}`} />
                {t.links.length > 1 && <button type="button" className="icon-btn" onClick={() => put({ links: t.links.filter((_, j) => j !== i) })} aria-label={`Remove link ${i + 1}`}><Trash2 size={15} /></button>}</div>
            ))}
            {wrong.links && <small>{wrong.links}</small>}
            <button type="button" className="rv-text-btn" onClick={() => put({ links: [...t.links, ''] })}><Plus size={14} />Add another link</button>
          </fieldset>
          <SongTagFields more={t.more} put={(more) => put({ more })} has={(k) => form.more.some((m) => m.key === k)} />
          <Credits credits={credits} set={setCr} people={people} error={crWrong} slots={form.slots} free={isInstrumental(t.more?.WORKTYPE)} />
          <details className="as-more"><summary>Every other LNV field ({n(otherMore.length)})</summary>
            <div className="as-grid">{otherMore.map((m) => (
              <label key={m.key} className="as-f"><span>{m.label}</span><input value={t.more[m.key] ?? ''} onChange={(e) => put({ more: { ...t.more, [m.key]: e.target.value } })} aria-label={m.label} /></label>))}</div>
          </details>
          {Object.keys(wrong).length > 0 && <p className="as-wrong" role="alert">{n(Object.keys(wrong).length)} field{Object.keys(wrong).length > 1 ? 's need' : ' needs'} a look: {Object.values(wrong).join(' · ')}</p>}
          <div className="as-foot"><button type="submit" className="btn primary" disabled={busy}>{busy ? <span className="spinner small" /> : <Check size={15} />}{edit ? 'Save' : 'Add to this song'}</button>
            <button type="button" className="btn ghost" onClick={tryClose}>Cancel</button></div>
        </form>
      )}
      <ConfirmDialog open={asking} title="Leave without saving?" confirmLabel="Leave it" onCancel={() => setAsking(false)} onConfirm={() => { setAsking(false); close() }}>
        <p>What is typed here is not saved yet.</p>
      </ConfirmDialog>
    </Drawer>
  )
}
