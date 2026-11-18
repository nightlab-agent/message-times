import type { OwnIds, Stamps } from '../types'

// message-times: the notes themselves, with no engine in them: how a row's text is matched, how a
// note's time and day are written, the notes file, and which note a drawn row takes. register.tsx
// keeps them and draws them.

/** Notes kept in the session and the file, newest last. */
export const KEEP = 5000

/** Notes of one row made by two hooks sit this close together; a note further off is another row. */
export const SAME_ROW_MS = 10_000

/** What a row's text is matched by: its kind and its first 160 characters, spaces folded. */
export const keyOf = (kind: 'user' | 'assistant', text: string) => `${kind}:${text.replace(/\s+/g, ' ').trim().slice(0, 160)}`

const pad = (n: number) => String(n).padStart(2, '0')

/** `09:15:32` on the day it is drawn; `10-27 09:15` on another day. Local to the machine. */
export const timeOf = (iso: string, now: Date) => {
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return ''
  const sameDay = t.getFullYear() === now.getFullYear() && t.getMonth() === now.getMonth() && t.getDate() === now.getDate()
  return sameDay
    ? `${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`
    : `${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}`
}

const dayOf = (t: Date) => `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`

/** What a day separator names: weekday, day and month in `locale` (the runtime's when empty), the year
 * too when it is not this year's; `YYYY-MM-DD` where the runtime cannot format dates. */
export const dayLabelOf = (iso: string, now: Date, locale?: string) => {
  const t = new Date(iso)
  try {
    const year = t.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' as const }
    return new Intl.DateTimeFormat(locale || undefined, { weekday: 'long', day: 'numeric', month: 'long', ...year }).format(t)
  } catch {
    return dayOf(t)
  }
}

/** Whether the conversation reaches past today. Only then are days separated, so a conversation held
 * within today looks as it did. Each row keeps its own dated or same-day prefix. */
export const spansDays = (all: Stamps, ownIds: OwnIds, now: Date) => {
  const today = dayOf(now)
  return ownIds.some(id => {
    const s = all[id]
    return s !== undefined && !Number.isNaN(new Date(s.at).getTime()) && dayOf(new Date(s.at)) !== today
  })
}

/** Whether this row owns the day's earliest note in this conversation. Row ids (including a reply's
 * later blocks) identify one row; text notes belong together only when stampFor's text match is unique.
 * Other sessions' notes do not open this conversation's days; file order breaks equal-time ties. */
export const opensDay = (all: Stamps, ownIds: OwnIds, at: string, key: string, id: string) => {
  const t = new Date(at).getTime()
  if (Number.isNaN(t)) return false
  const day = dayOf(new Date(t))
  let first: string | undefined
  let earliest = Infinity
  for (const nid of ownIds) {
    const s = all[nid]
    if (s === undefined) continue
    const n = new Date(s.at).getTime()
    if (Number.isNaN(n) || n >= earliest || dayOf(new Date(n)) !== day) continue
    first = nid
    earliest = n
  }
  if (first === undefined) return false
  if (first === id || (all[id] !== undefined && !byText(first) && !byText(id) && sourceOf(first) === sourceOf(id))) return true
  // the text must name one row among this conversation's notes that open the day, not among every kept
  // note: yesterday's "yes" must not stop today's "yes" from opening today
  const near = Object.fromEntries(
    ownIds.filter(n => all[n] !== undefined && Math.abs(new Date(all[n]!.at).getTime() - earliest) <= SAME_ROW_MS).map(n => [n, all[n]!]),
  )
  return all[first]!.key === key && (all[id] === undefined || all[id]!.key === key) && textStampFor(near, key) !== ''
}

/** The newest KEEP notes, oldest first. */
export const trim = (all: Stamps): Stamps => Object.fromEntries(Object.entries(all).slice(-KEEP))

/** The file's text: one `id<TAB>iso<TAB>key` line per note. */
export const fileText = (all: Stamps) =>
  Object.entries(all)
    .map(([id, s]) => `${id}\t${s.at}\t${s.key.replace(/[\t\n]/g, ' ')}`)
    .join('\n') + '\n'

/** The notes a file holds; a line that is not `id<TAB>iso<TAB>key` is skipped. */
export const parseFile = (text: string): Stamps => {
  const out: Stamps = {}
  for (const line of text.split('\n')) {
    const [id, at, key, extra] = line.split('\t')
    if (id && at && key && extra === undefined && !Number.isNaN(new Date(at).getTime())) out[id] = { at, key }
  }
  return out
}

/** Notes ordered by their time, oldest first. */
export const byTime = (all: Stamps): Stamps =>
  Object.fromEntries(Object.entries(all).sort(([, a], [, b]) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)))

/** How many distinct sessions supply startup history, most recently written first. */
export const SESSIONS = 50

/** A writer's file; without a writer id, the older per-session file (read only). */
export const fileOf = (sessionId: string, writer?: string) => `stamps-${sessionId.replace(/[^A-Za-z0-9_-]/g, '_')}${writer === undefined ? '' : `--${writer}`}.tsv`

/** Session part of a notes filename; the original shared file has no session identity.
 * Only an exact writer UUID suffix is removed; older session names can contain double hyphens. */
export const sessionOfFile = (name: string) => name === 'stamps.tsv' ? null :
  name.slice(7, -4).replace(/--[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, '')

/** This session's older file or a file belonging to one of its activations. */
export const isSessionNotes = (name: string, sessionId: string) => {
  const old = fileOf(sessionId)
  const prefix = `${old.slice(0, -4)}--`
  return name === old || (name.startsWith(prefix) && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tsv$/.test(name.slice(prefix.length)))
}

/** Duplicate row ids keep the earliest observation, with the key breaking exact-time ties.
 * Reading the same files in another order must give the same timestamps and text matches. */
export const mergeNotes = (all: Stamps, incoming: Stamps): Stamps => mergeInto({ ...all }, incoming)

/** mergeNotes into `out` itself, with no copy: reading many files at start stays linear in their notes. */
export const mergeInto = (out: Stamps, incoming: Stamps): Stamps => {
  for (const [id, s] of Object.entries(incoming)) {
    const old = out[id]
    if (old === undefined || s.at < old.at || (s.at === old.at && s.key < old.key)) out[id] = s
  }
  return out
}

/** A writer's or older session file, or the `stamps.tsv` versions before 0.3.5 shared. */
export const isNotes = (name: string) => name === 'stamps.tsv' || /^stamps-[A-Za-z0-9_-]+\.tsv$/.test(name)

/** A note made by text alone (at `prompt.submit` or `turn.step`), not under the row's own id. */
export const byText = (id: string) => id.startsWith('prompt:') || id.startsWith('step:')

/** Where a note came from: one row gets at most one note from each source. A row id's notes share
 * their uuid (a reply's later blocks are `uuid:1`, `uuid:2`); a prompt is noted once at submit; a reply
 * once at the step that produced it. */
const sourceOf = (id: string) => (id.startsWith('prompt:') ? 'prompt' : id.startsWith('step:') ? 'step' : `row:${id.split(':')[0]!}`)

/** The time a drawn row shows: its own id's note, else the time of the one row with its text; '' when
 * there is none, or more than one. The notes of one row all sit within SAME_ROW_MS of its first and
 * come one from each source at most: one row id, one submit note, one step note. A note further off, a
 * second row id however close ("yes" typed twice, 30 seconds apart), or a second submit note, is a
 * second row, and which of the two an unrecognized row is cannot be known. */
export const stampFor = (all: Stamps, id: string, key: string) => {
  const own = all[id]
  if (own) return own.at
  return textStampFor(all, key)
}

/** The unique row's earliest time by text alone; shared by timestamp and day-opening lookup. */
function textStampFor(all: Stamps, key: string) {
  const notes = Object.entries(all)
    .filter(([, s]) => s.key === key)
    .map(([nid, s]) => ({ id: nid, t: new Date(s.at).getTime() }))
    .filter(n => !Number.isNaN(n.t))
    .sort((a, b) => a.t - b.t)
  if (notes.length === 0) return ''
  const first = notes[0]!.t
  const sources = new Set<string>()
  for (const n of notes) {
    if (n.t - first > SAME_ROW_MS) return ''
    const source = sourceOf(n.id)
    // a second note from the same source is a second row, except a reply's own later blocks
    if (sources.has(source) ? !source.startsWith('row:') : source.startsWith('row:') && [...sources].some(x => x.startsWith('row:'))) return ''
    sources.add(source)
  }
  return new Date(first).toISOString()
}

type Block = { type: string; text?: unknown }
/** The non-empty text blocks of a row, in order. */
export const textsOf = (content: unknown): string[] =>
  Array.isArray(content)
    ? (content as Block[]).filter(b => b && b.type === 'text' && typeof b.text === 'string' && b.text.trim() !== '').map(b => b.text as string)
    : []
