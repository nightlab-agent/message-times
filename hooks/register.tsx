import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { OwnIds, Stamps } from '../types'
import { byTime, fileOf, SESSIONS, sessionOfFile, KEEP, isNotes, isSessionNotes, mergeInto, mergeNotes, keyOf, opensDay, parseFile, spansDays, stampFor, textsOf, timeOf, dayLabelOf, trim, fileText } from './notes'

// message-times: the time on each prompt and each reply in the main conversation
// view (anthropics/claude-code#44763). The ctrl+o detail view has times of
// its own; the main view, where a long-running session is watched, has none.
//
// How a row gets its time: when the session keeps a prompt or a reply row
// (`session.append`), its id, the time and the start of its text are noted, in
// the session's state and in a file of the session's own, so a resumed session has them.
// When the conversation draws a message row it reads them and never writes (a
// render hook may not): the row whose id was noted shows that time; otherwise
// the one noted row of that kind with the same text, when exactly one has it.
// A row with no such note (one drawn from before the mod was installed, or one
// of several rows saying the same thing, however close together) shows no
// time: the mod never guesses a time from when a row happened to be drawn.
//
// A plugin seated above this one may continue past its `session.append` hook
// (the built-in cc-plugin-sec-default does on Team accounts: "runs first and
// sent the event on past it"). So a prompt is noted at `prompt.submit` too and
// a reply at `turn.step`, by text alone; notes of one text made within
// SAME_ROW_MS of each other, with at most one note from each source among
// them (one row id, one submit note, one step note), are one row, and the
// earliest is its time.
//
// DESIGN NOTE, deliberately narrow: it changes the drawing only, never the
// stored message or what the model reads; no network; every failure of its own
// is swallowed and the engine's row drawn as it was.

export * from './notes'

// Change the tag when Stamp's fields change: it declines what an earlier version stored.
const stamps = atom({ plugin: 'message-times', key: 'stamps' } as const, {} as Stamps, { shape: 'stamps-1' })

const ownNotes = atom({ plugin: 'message-times', key: 'own' } as const, [] as OwnIds, { shape: 'own-1' })

type Options = Parameters<Register>[1]

/** The folder the notes are kept in: the `dir` option, else `.message-times` under the project. */
const dirOf = (options: Options) => String(options.dir || '.message-times')

/** The folder as an absolute path: a relative one is under the session's project root, which a shell `cd`
 * does not move (a relative path given to the engine would follow the shell into a subfolder). */
const folderOf = async ($: EngineInterface, options: Options, start?: string) => {
  const dir = dirOf(options).replace(/[\\/]+$/, '')
  if (/^([\\/]|[A-Za-z]:)/.test(dir)) return dir
  // at session.start, before the engine has the session, its folder comes with the event; a host with no
  // project root keeps the folder relative, as before
  const root = (start ?? (await $.session.root().catch(() => ''))).replace(/[\\/]+$/, '')
  if (!root) return dir
  return dir === '.' ? root : `${root}/${dir.replace(/^\.[\\/]/, '')}`
}

/** Whether the folder is the mod's own, the folder its .gitignore was last written in, the write in
 * flight (notes are written one after another, so an earlier note's write never lands last), and the
 * activation's writer id and file with the notes it holds. */
type Done = { own: boolean; writer: string; ignoredIn: string | null; last: Promise<void>; file: string | null; mine: Stamps; waiting: Stamps }

/** Read history without ever copying it into another writer's file. Own-session history is read
 * outside the startup cap too, so many newer sessions cannot hide a resumed session's old writers. */
async function history($: EngineInterface, folder: string, sessionId?: string) {
  const files = (await $.fs.list(folder))
    .filter(f => f.kind === 'file' && (sessionId === undefined ? isNotes(f.name) : isSessionNotes(f.name, sessionId)))
    .sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name))
  const sessions = new Set<string>()
  const selected = sessionId === undefined ? files.filter(f => {
    const session = sessionOfFile(f.name)
    // The original file mixes sessions without recording their ids. Read it separately.
    if (session === null || sessions.has(session)) return true
    if (sessions.size === SESSIONS) return false
    sessions.add(session)
    return true
  }) : files
  // One object for every file: a copy per file grew with the square of the files read, past the hook's budget.
  const kept: Stamps = {}
  for (const f of selected) {
    try {
      mergeInto(kept, parseFile(await $.fs.read(`${folder}/${f.name}`)))
    } catch {
      // a file that cannot be read adds nothing; the others still count
    }
  }
  return trim(byTime(kept))
}

/** Adds notes to the session's and writes the file. Before the first write in a folder it writes
 * `<dir>/.gitignore` holding `*` (and again whenever it is gone), so git ignores the folder in every project with no step from the user:
 * the file holds the start of what was typed and answered, and must never ride along in a commit. */
function note($: EngineInterface, options: Options, notes: Stamps, done: Done) {
  const run = done.last.catch(() => {}).then(() => write($, options, notes, done))
  done.last = run
  return run
}

async function write($: EngineInterface, options: Options, notes: Stamps, done: Done) {
  await update($, stamps, xs => trim(byTime(mergeNotes(xs, notes))))
  // Notes not yet on disk wait here, so a refused read or write leaves them for the next write.
  done.waiting = mergeNotes(done.waiting, notes)
  const folder = await folderOf($, options)
  // Written again whenever it is gone (git clean -fdX, or the user deleting the folder while a session
  // runs); a check that fails counts as gone, since writing it again costs one write.
  if (done.own && (done.ignoredIn !== folder || !(await $.fs.exists(`${folder}/.gitignore`).catch(() => false)))) {
    await $.fs.write(`${folder}/.gitignore`, '*\n')
    done.ignoredIn = folder
  }
  // Each activation owns its write target, including when two windows resume the same session.
  const sessionId = await $.session.id()
  const name = fileOf(sessionId, done.writer)
  const file = `${folder}/${name}`
  // Keep the read/refusal guard even for our own file: failure is not evidence of an empty file.
  let disk: Stamps = {}
  try {
    disk = parseFile(await $.fs.read(file))
  } catch (err) {
    // A file that could not be read is left alone unless it is missing. If the existence check fails
    // too, keep the file: we have not established that there is no history to erase.
    const code = (err as { code?: unknown } | null)?.code
    if (code !== 'ENOENT' && (await $.fs.exists(file).catch(() => true))) throw err
  }
  if (done.file !== file) {
    done.file = file
    done.mine = {}
    const past = await history($, folder, sessionId).catch(() => ({} as Stamps))
    await update($, stamps, xs => trim(byTime(mergeNotes(past, xs))))
    await update($, ownNotes, () => Object.keys(past))
  }
  done.mine = trim(byTime(mergeNotes(mergeNotes(disk, done.mine), done.waiting)))
  await update($, ownNotes, xs => [...new Set([...xs, ...Object.keys(done.mine)])].slice(-KEEP))
  await $.fs.write(`${folder}/${name}`, fileText(done.mine))
  done.waiting = {}
}

/** What a drawn row shows: its time, and the day it opens when it is the first of a day in a
 * conversation that reaches past today. Null when the row has no note or the notes cannot be read. */
async function stampOf($: EngineInterface, options: Options, kind: 'user' | 'assistant', id: string, text: string) {
  try {
    const all = await read($, stamps)
    const key = keyOf(kind, text)
    const at = stampFor(all, id, key)
    if (!at) return null
    const ids = await read($, ownNotes)
    const now = new Date()
    const day = spansDays(all, ids, now) && opensDay(all, ids, at, key, id)
    return { clock: timeOf(at, now), day: day ? dayLabelOf(at, now, String(options.locale || '')) : null }
  } catch {
    return null
  }
}

export const register: Register = (on, options) => {
  // whether this session has written the folder's .gitignore yet
  // Only a folder named .message-times is the mod's own; any other may hold the user's files (even be the
  // project itself, `.`), so no .gitignore is written there.
  const own = dirOf(options).replace(/[\\/]+$/, '').split(/[\\/]/).at(-1) === '.message-times'
  // Created at activation, never module load: two activations can share a loaded module.
  const done: Done = { own, writer: crypto.randomUUID(), ignoredIn: null, last: Promise.resolve(), file: null, mine: {}, waiting: {} }

  on('session.start', async ($, e, next) => {
    try {
      const folder = await folderOf($, options, e.cwd)
      const kept = await history($, folder)
      await update($, stamps, xs => trim(byTime(mergeNotes(kept, xs))))
    } catch {
      // no folder yet, or none readable: the notes start empty
    }
    const r = await next(e)
    // The session id is available after next; all its activations contribute day-opening notes.
    try {
      const folder = await folderOf($, options, e.cwd)
      const mine = await history($, folder, await $.session.id())
      await update($, stamps, xs => trim(byTime(mergeNotes(mine, xs))))
      await update($, ownNotes, () => Object.keys(mine))
    } catch {
      // a new session has no file yet; its first note fills the list
    }
    return r
  })

  // A /clear ends the conversation but not the process, and no session.start follows (the new session's
  // id comes with its first note): the old rows are gone from the screen, so their notes go too, or a
  // new row saying the same thing ("yes") could be drawn with an old one's time.
  on('session.end', async ($, e, next) => {
    const r = await next(e)
    if (e.reason === 'clear') {
      try {
        await done.last.catch(() => {})
        await update($, stamps, () => ({}))
        await update($, ownNotes, () => [])
        done.file = null
        done.mine = {}
        done.waiting = {}
      } catch {
        // the notes stay; a row drawn later may still find an old note
      }
    }
    return r
  })

  // A prompt or reply row is being kept: note its id, time and text.
  on('session.append', async ($, e, next) => {
    const r = await next(e)
    try {
      const m = e.message
      // a subagent's rows are not drawn in the main view, and their text must not stand for a main row's
      if (e.agentId !== undefined) return r
      const kind = e.door === 'prompt' && m.type === 'user' && !m.isMeta ? 'user' : e.door === 'response' && m.type === 'assistant' ? 'assistant' : null
      if (!kind || r.uuid === undefined) return r
      const texts = textsOf(r.message.content)
      if (texts.length === 0) return r
      const at = new Date().toISOString()
      const uuid = r.uuid
      // A prompt is one row; a reply's text blocks are each drawn as a row of their own.
      const keys = kind === 'user' ? [keyOf(kind, texts.join('\n'))] : texts.map(t => keyOf(kind, t))
      await note($, options, Object.fromEntries(keys.map((key, i) => [i === 0 ? uuid : `${uuid}:${i}`, { at, key }])), done)
    } catch {
      // this row goes unnoted; the row is kept as the engine kept it
    }
    return r
  })

  // The same prompt by its text, for when the hook above is passed by.
  on('prompt.submit', async ($, e, next) => {
    const at = new Date().toISOString()
    const r = await next(e)
    try {
      if (!e.isMeta && !e.command && 'text' in r && typeof r.text === 'string' && r.text.trim() !== '') {
        await note($, options, { [`prompt:${at}`]: { at, key: keyOf('user', r.text) } }, done)
      }
    } catch {
      // unnoted here; the prompt goes on as the engine had it
    }
    return r
  })

  // The same reply by its text, once the model's response is in (main loop only: a subagent's is not drawn there).
  on('turn.step', async function* ($, e, next) {
    const r = yield* next(e)
    try {
      if (!e.agentId && r.answer.trim() !== '') {
        const at = new Date().toISOString()
        await note($, options, { [`step:${e.turnId}:${e.index}`]: { at, key: keyOf('assistant', r.answer) } }, done)
      }
    } catch {
      // unnoted here; the response is the engine's as streamed
    }
    return r
  })

  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    // expanded (ctrl+o) the engine draws its own times; other senders' rows are left alone
    if (e.props.isExpanded || e.props.origin.kind !== 'composer') return next(e)
    const s = await stampOf($, options, 'user', e.requestId, e.props.text)
    if (!s) return next(e)
    const row = await next({ ...e, props: { ...e.props, text: `[${s.clock}] ${e.props.text}` } })
    if (!s.day) return row
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        <Box justifyContent="center">
          <Text dimColor>{`── ${s.day} ──`}</Text>
        </Box>
        {row}
      </Box>
    )
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    // the time goes on the block that opens a reply; a summary block is left alone
    if (e.props.isSummary || !e.props.isFirstOfReply) return next(e)
    const s = await stampOf($, options, 'assistant', e.requestId, e.props.text)
    if (!s) return next(e)
    const row = await next({ ...e, props: { ...e.props, text: `[${s.clock}] ${e.props.text}` } })
    if (!s.day) return row
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        <Box justifyContent="center">
          <Text dimColor>{`── ${s.day} ──`}</Text>
        </Box>
        {row}
      </Box>
    )
  })
}
