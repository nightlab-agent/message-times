import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { SESSIONS, isSessionNotes, parseFile, timeOf } from './register'

// Each activation writes a notes file of its own; these tests hold the project's folder in memory, shared
// by every session a test runs in turn, so two sessions, a resume, a /clear and the SESSIONS cap are seen
// on the files themselves.

type On = Parameters<TestBody>[1]
type $T = Parameters<TestBody>[0]

const start = ($: $T) => $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })

const prompt = ($: $T, uuid: string, text: string) =>
  $.session.append({ message: { type: 'user', role: 'user', content: [{ type: 'text', text }] }, door: 'prompt', origin: { kind: 'composer' }, uuid })

const drawUser = ($: $T, requestId: string, text: string) =>
  $.ui.render({ surface: 'terminal', component: 'UserMessage', requestId, props: { text, origin: { kind: 'composer' }, isExpanded: false } as never })

const ownFile = (files: Map<string, string>, sessionId: string) =>
  [...files.keys()].find(p => p.includes(`/stamps-${sessionId}--`))!
const saved = (files: Map<string, string>, sessionId: string) =>
  Object.assign({}, ...[...files].filter(([p]) => isSessionNotes(p.split('/').at(-1)!, sessionId)).map(([, text]) => parseFile(text)))

const STAMP = /^\[\d\d:\d\d:\d\d\] /

// A folder held in memory, shared by every session the test runs in turn.
const disk = (on: On, files: Map<string, string>, session: { id: string }, afterRead?: (path: string) => void, mtimeMs?: number) => {
  // a file already there counts as written in the order the map holds it, oldest first
  let tick = 0
  const mtimes = new Map<string, number>([...files.keys()].map(f => [f, ++tick]))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: '/work' }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('session.id', () => ({ value: session.id }))
  on('fs.list', (_, e) => {
    const dir = String((e as { path?: unknown }).path ?? '')
    const names = [...files.keys()].filter(f => f.startsWith(`${dir}/`)).map(f => f.slice(dir.length + 1)).filter(n => !n.includes('/'))
    return { value: names.map(name => ({ name, kind: 'file', size: 1, mtimeMs: mtimeMs ?? mtimes.get(`${dir}/${name}`) ?? 0, isLink: false })) }
  })
  on('fs.read', (_, e) => {
    const text = files.get(e.path)
    if (text === undefined) throw Object.assign(new Error('no such file'), { code: 'ENOENT' })
    afterRead?.(e.path)
    return { value: text }
  })
  on('fs.exists', (_, e) => ({ value: files.has(e.path) }))
  on('fs.write', (_, e) => {
    files.set(e.path, e.text)
    mtimes.set(e.path, ++tick)
    return { value: undefined }
  })
  const drawn: string[] = []
  on('ui.render', ($, e) => {
    const text = String((e.props as { text?: unknown }).text)
    drawn.push(text)
    const { Text } = $.ui.resolve(e)
    return <Text>{text}</Text>
  })
  return drawn
}

test('two sessions in one project, B writes between A\'s read and write: neither loses a note, and the next start has both', async ($, on) => {
  const files = new Map<string, string>()
  const session = { id: 's-a' }
  const drawn = disk(on, files, session)
  await start($)
  await prompt($, 'u-a1', 'from A')
  // session B writes while A is between notes, the moment that lost notes before
  files.set('/work/.message-times/stamps-s-b.tsv', 'u-b1\t2026-10-29T10:01:00.000Z\tuser:from B\n')
  await prompt($, 'u-a2', 'from A again')
  expect(Object.keys(saved(files, 's-b'))).toEqual(['u-b1'])
  expect(Object.keys(saved(files, 's-a'))).toEqual(['u-a1', 'u-a2'])
  // a third session starts and draws all three with their times
  session.id = 's-c'
  await start($)
  await drawUser($, 'u-b1', 'from B')
  await drawUser($, 'u-a2', 'from A again')
  expect(drawn[0]).toBe(`[${timeOf('2026-10-29T10:01:00.000Z', new Date())}] from B`)
  expect(drawn[1]).toMatch(STAMP)
})

test('comparison: a stamps.tsv left by an earlier version is read at start and never written again', async ($, on) => {
  const files = new Map<string, string>([['/work/.message-times/stamps.tsv', 'u-9\t2026-10-27T13:15:32.000Z\tuser:deploy the fix\n']])
  const drawn = disk(on, files, { id: 's-1' })
  await start($)
  await prompt($, 'u-1', 'new')
  await drawUser($, 'u-9', 'deploy the fix')
  expect(drawn[0]).toBe(`[${timeOf('2026-10-27T13:15:32.000Z', new Date())}] deploy the fix`)
  expect(files.get('/work/.message-times/stamps.tsv')).toBe('u-9\t2026-10-27T13:15:32.000Z\tuser:deploy the fix\n')
  expect(ownFile(files, 's-1')).toBeDefined()
})

test('comparison: with one shard per session, startup reads the newest 50 of 51 sessions', async ($, on) => {
  // the first session's file is the oldest of SESSIONS + 1
  const files = new Map<string, string>(
    Array.from({ length: SESSIONS + 1 }, (_, i) => [`/work/.message-times/stamps-s${i}.tsv`, `u-${i}\t2026-10-29T10:00:00.000Z\tuser:row ${i}\n`] as [string, string]),
  )
  const drawn = disk(on, files, { id: 's-new' })
  await start($)
  await drawUser($, 'u-0', 'row 0')
  await drawUser($, 'u-1', 'row 1')
  expect(drawn[0]).toBe('row 0')
  expect(drawn[1]).toBe(`[${timeOf('2026-10-29T10:00:00.000Z', new Date())}] row 1`)
})

test('repeated reload shards of one session do not crowd a different session out of startup history', async ($, on) => {
  const folder = '/work/.message-times'
  const files = new Map<string, string>([
    [`${folder}/stamps-other.tsv`, 'u-other\t2026-10-29T10:00:00.000Z\tuser:other\n'],
    ...Array.from({ length: SESSIONS + 1 }, (_, i) => [
      `${folder}/stamps-reloaded--00000000-0000-4000-8000-${String(i).padStart(12, '0')}.tsv`,
      `u-${i}\t2026-10-29T10:00:00.000Z\tuser:reload ${i}\n`,
    ] as [string, string]),
  ])
  let reads = 0
  const drawn = disk(on, files, { id: 's-new' }, () => { reads++ })
  await start($)
  await drawUser($, 'u-other', 'other')
  await drawUser($, 'u-0', 'reload 0')
  await drawUser($, `u-${SESSIONS}`, `reload ${SESSIONS}`)
  expect(drawn[0]).toBe(`[${timeOf('2026-10-29T10:00:00.000Z', new Date())}] other`)
  expect(drawn[1]).toBe(`[${timeOf('2026-10-29T10:00:00.000Z', new Date())}] reload 0`)
  expect(drawn[2]).toBe(`[${timeOf('2026-10-29T10:00:00.000Z', new Date())}] reload ${SESSIONS}`)
  expect(reads).toBe(SESSIONS + 2)
})

test('startup with 20 writer files of 100 notes in each of 60 sessions stays far inside the hook budget', async ($, on) => {
  // A copy of the merged notes per file made this about 21 s outside the engine; the budget is 10 s.
  const folder = '/work/.message-times'
  const files = new Map<string, string>()
  for (let s = 0; s < 60; s++) for (let k = 0; k < 20; k++) {
    const w = `00000000-0000-4000-8000-${String(s * 1000 + k).padStart(12, '0')}`
    files.set(`${folder}/stamps-s${s}--${w}.tsv`, Array.from({ length: 100 }, (_, i) => `${w}-${i}\t2026-10-29T10:00:00.000Z\tuser:row ${i}\n`).join(''))
  }
  disk(on, files, { id: 's-new' })
  const t0 = performance.now()
  await start($)
  expect(performance.now() - t0).toBeLessThan(3000)
})

test('startup includes all 50 distinct sessions at the allowance boundary', async ($, on) => {
  const files = new Map<string, string>(Array.from({ length: SESSIONS }, (_, i) => [
    `/work/.message-times/stamps-s${i}.tsv`, `u-${i}\t2026-10-29T10:00:00.000Z\tuser:row ${i}\n`,
  ]))
  let reads = 0
  const drawn = disk(on, files, { id: 's-new' }, () => { reads++ })
  await start($)
  await drawUser($, 'u-0', 'row 0')
  await drawUser($, 'u-49', 'row 49')
  expect(drawn[0]).toBe(`[${timeOf('2026-10-29T10:00:00.000Z', new Date())}] row 0`)
  expect(drawn[1]).toBe(`[${timeOf('2026-10-29T10:00:00.000Z', new Date())}] row 49`)
  expect(reads).toBe(50)
})

test('a selected session loads older writer and legacy shards beyond the boundary, preserving merge precedence', async ($, on) => {
  const folder = '/work/.message-times'
  const files = new Map<string, string>([
    [`${folder}/stamps-selected.tsv`, 'u-legacy\t2026-10-28T10:00:00.000Z\tuser:legacy\n'],
    [`${folder}/stamps-selected--00000000-0000-4000-8000-000000000001.tsv`, 'u-same\t2026-10-28T10:00:00.000Z\tuser:early\n'],
    [`${folder}/stamps-excluded.tsv`, 'u-out\t2026-10-28T10:00:00.000Z\tuser:excluded\n'],
    ...Array.from({ length: SESSIONS - 1 }, (_, i) => [
      `${folder}/stamps-other-${i}.tsv`, `u-${i}\t2026-10-29T10:00:00.000Z\tuser:other ${i}\n`,
    ] as [string, string]),
    [`${folder}/stamps-selected--00000000-0000-4000-8000-000000000002.tsv`, 'u-same\t2026-10-29T10:00:00.000Z\tuser:late\n'],
  ])
  let reads = 0
  const drawn = disk(on, files, { id: 's-new' }, () => { reads++ })
  await start($)
  await drawUser($, 'u-legacy', 'legacy')
  await drawUser($, 'u-same', 'early')
  await drawUser($, 'u-out', 'excluded')
  expect(drawn[0]).toBe(`[${timeOf('2026-10-28T10:00:00.000Z', new Date())}] legacy`)
  expect(drawn[1]).toBe(`[${timeOf('2026-10-28T10:00:00.000Z', new Date())}] early`)
  expect(drawn[2]).toBe('excluded')
  expect(reads).toBe(52)
})

test('equal modification times still choose sessions in filename order', async ($, on) => {
  const files = new Map<string, string>(Array.from({ length: SESSIONS + 1 }, (_, i) => [
    `/work/.message-times/stamps-s${String(i).padStart(2, '0')}.tsv`, `u-${i}\t2026-10-29T10:00:00.000Z\tuser:row ${i}\n`,
  ]).reverse() as [string, string][])
  const drawn = disk(on, files, { id: 's-new' }, undefined, 1)
  await start($)
  await drawUser($, 'u-0', 'row 0')
  await drawUser($, 'u-49', 'row 49')
  await drawUser($, 'u-50', 'row 50')
  expect(drawn[0]).toBe(`[${timeOf('2026-10-29T10:00:00.000Z', new Date())}] row 0`)
  expect(drawn[1]).toBe(`[${timeOf('2026-10-29T10:00:00.000Z', new Date())}] row 49`)
  expect(drawn[2]).toBe('row 50')
})

test('shared legacy history has no session identity and is read separately from 50 selected sessions', async ($, on) => {
  const files = new Map<string, string>([
    ['/work/.message-times/stamps.tsv', 'old-a\t2026-10-27T10:00:00.000Z\tuser:old A\nold-b\t2026-10-28T10:00:00.000Z\tuser:old B\n'],
    ...Array.from({ length: SESSIONS + 1 }, (_, i) => [
      `/work/.message-times/stamps-s${i}.tsv`, `u-${i}\t2026-10-29T10:00:00.000Z\tuser:row ${i}\n`,
    ] as [string, string]),
  ])
  let reads = 0
  disk(on, files, { id: 's-new' }, () => { reads++ })
  await start($)
  expect(JSON.stringify(await drawUser($, 'old-a', 'old A'))).toContain(`[${timeOf('2026-10-27T10:00:00.000Z', new Date())}] old A`)
  const shared = JSON.stringify(await drawUser($, 'old-b', 'old B'))
  expect(shared).toContain(`[${timeOf('2026-10-28T10:00:00.000Z', new Date())}] old B`)
  expect(shared).not.toContain('──')
  expect(reads).toBe(51)
})

test('one session resumed in two windows: the other window writes the shared file between this one\'s notes, and its note stays', async ($, on) => {
  const files = new Map<string, string>()
  disk(on, files, { id: 's-a' })
  await start($)
  await prompt($, 'u-1', 'here')
  files.set('/work/.message-times/stamps-s-a.tsv', 'u-x\t2026-10-30T00:00:00.000Z\tuser:there\n')
  await prompt($, 'u-2', 'here again')
  expect(Object.keys(saved(files, 's-a')).sort()).toEqual(['u-1', 'u-2', 'u-x'])
})

// Retained after-read reproduction: the racing writer now owns a different file. Assert the
// interleaving actually fired and check the union, then resume to prove both files are readable.
test('one session resumed in two windows: the other window writes between this one\'s read and its write, and its note stays', async ($, on) => {
  const files = new Map<string, string>()
  const session = { id: 's-a' }
  let shared = ''
  let race = false
  const other = '/work/.message-times/stamps-s-a--00000000-0000-4000-8000-000000000001.tsv'
  const drawn = disk(on, files, session, path => {
    if (!race || path !== shared) return
    race = false
    files.set(other, 'u-x\t2026-10-30T00:00:00.000Z\tuser:there\n')
  })
  await start($)
  await prompt($, 'u-1', 'here')
  shared = ownFile(files, 's-a')
  race = true
  await prompt($, 'u-2', 'here again')
  expect(race).toBe(false)
  expect(Object.keys(saved(files, 's-a')).sort()).toEqual(['u-1', 'u-2', 'u-x'])
  expect(Object.keys(parseFile(files.get(shared)!)).sort()).toEqual(['u-1', 'u-2'])
  await start($)
  await drawUser($, 'u-x', 'there')
  expect(drawn.at(-1)).toContain(`[${timeOf('2026-10-30T00:00:00.000Z', new Date())}] there`)
})

test('/clear: a row of the new conversation saying what an old one said is drawn without the old time', async ($, on) => {
  const files = new Map<string, string>()
  const session = { id: 's-a' }
  const drawn = disk(on, files, session)
  await start($)
  await prompt($, 'u-old', 'yes')
  await $.session.end({ reason: 'clear', sessionId: 's-a', resume: {} as never })
  session.id = 's-b'
  await prompt($, 'u-new', 'something new')
  await drawUser($, 'u-other', 'yes')
  await drawUser($, 'u-new', 'something new')
  expect(drawn[0]).toBe('yes')
  expect(drawn[1]).toMatch(STAMP)
  expect(Object.keys(saved(files, 's-b'))).toEqual(['u-new'])
  expect(Object.keys(saved(files, 's-a'))).toEqual(['u-old'])
})

test('comparison: a session that ends any other way keeps its notes', async ($, on) => {
  const drawn = disk(on, new Map(), { id: 's-a' })
  await start($)
  await prompt($, 'u-old', 'yes')
  await $.session.end({ reason: 'prompt_input_exit', sessionId: 's-a', resume: {} as never })
  await drawUser($, 'u-other', 'yes')
  expect(drawn[0]).toMatch(STAMP)
})

test('the folder deleted under a running session (git clean -fdX): the next note writes its .gitignore again', async ($, on) => {
  const files = new Map<string, string>()
  disk(on, files, { id: 's-a' })
  await start($)
  await prompt($, 'u-1', 'first')
  for (const f of [...files.keys()]) files.delete(f)
  await prompt($, 'u-2', 'second')
  expect(files.get('/work/.message-times/.gitignore')).toBe('*\n')
  expect([...files.keys()].filter(f => f.endsWith('.tsv')).length).toBe(1)
})

test('comparison: with the folder left as it is, the .gitignore is still there after the second note', async ($, on) => {
  const files = new Map<string, string>()
  disk(on, files, { id: 's-a' })
  await start($)
  await prompt($, 'u-1', 'first')
  await prompt($, 'u-2', 'second')
  expect(files.get('/work/.message-times/.gitignore')).toBe('*\n')
})

test('a resumed session reads all its writers beyond the startup cap, keeps their day boundaries and never copies their history', async ($, on) => {
  const folder = '/work/.message-times'
  const legacy = `${folder}/stamps-s-a.tsv`
  const writer = `${folder}/stamps-s-a--00000000-0000-4000-8000-000000000001.tsv`
  const before = 'u-old\t2026-10-27T10:00:00.000Z\tuser:old\n'
  const beforeWriter = 'u-yesterday\t2026-10-28T10:00:00.000Z\tuser:yesterday\n'
  const files = new Map<string, string>([
    [legacy, before], [writer, beforeWriter],
    ...Array.from({ length: SESSIONS }, (_, i) => [`${folder}/stamps-other-${i}.tsv`, `other-${i}\t2026-10-29T10:00:00.000Z\tuser:other ${i}\n`] as [string, string]),
  ])
  disk(on, files, { id: 's-a' })
  await start($)
  expect(JSON.stringify(await drawUser($, 'u-old', 'old'))).toContain('──')
  expect(JSON.stringify(await drawUser($, 'u-yesterday', 'yesterday'))).toContain('──')
  await prompt($, 'u-now', 'now')
  const mine = [...files.keys()].find(p => p !== writer && p.includes('/stamps-s-a--'))!
  expect(Object.keys(parseFile(files.get(mine)!))).toEqual(['u-now'])
  expect(files.get(legacy)).toBe(before)
  expect(files.get(writer)).toBe(beforeWriter)
  expect(JSON.stringify(await drawUser($, 'u-now', 'now'))).toContain('──')
})

test('/clear discards refused notes instead of saving them into the next conversation', async ($, on) => {
  const files = new Map<string, string>()
  const session = { id: 's-a' }
  let refuse = false
  disk(on, files, session, () => {
    if (refuse) throw new Error('read refused')
  })
  await start($)
  await prompt($, 'u-saved', 'saved')
  refuse = true
  await prompt($, 'u-pending', 'pending')
  expect(Object.keys(saved(files, 's-a'))).toEqual(['u-saved'])
  await $.session.end({ reason: 'clear', sessionId: 's-a', resume: {} as never })
  refuse = false
  session.id = 's-b'
  await prompt($, 'u-new', 'new')
  expect(Object.keys(saved(files, 's-b'))).toEqual(['u-new'])
})
