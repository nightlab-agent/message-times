import { expect, test } from 'claude-code/testing'

import { dayLabelOf, fileText, KEEP, keyOf, parseFile, stampFor, timeOf, trim } from './register'
import { drawReply, drawUser, engine, prompt, reply, STAMP, start, step, submit, world } from './world.fixture'

// the test runtime has timers; the declarations the mod builds against do not name them
declare const setTimeout: (f: () => void, ms: number) => unknown

// Each test stands for the engine beneath the plugin (world.fixture.tsx).


test('a prompt and a reply the session kept are drawn with the time, by id or by their text', async ($, on) => {
  const { writes, drawn } = world(on)
  await start($)
  await prompt($, 'u-1', 'check worker status')
  await reply($, 'a-1', 'Both workers are active.')
  await drawUser($, 'u-1', 'check worker status')
  await drawReply($, 'msg_other_id', 'Both workers are active.')
  expect(drawn[0]).toMatch(STAMP)
  expect(drawn[0]).toEndWith('] check worker status')
  expect(drawn[1]).toMatch(STAMP)
  expect(drawn[1]).toEndWith('] Both workers are active.')
  expect(writes.at(-1)!.path.endsWith('/.message-times/stamps-s-1.tsv')).toBe(true)
  expect(Object.keys(parseFile(writes.at(-1)!.text))).toEqual(['u-1', 'a-1'])
})

test('with session.append passed by, a prompt and a reply are noted at prompt.submit and turn.step and drawn with the time', async ($, on) => {
  const { writes, drawn } = world(on)
  engine(on, 'All four workers are up.')
  await start($)
  await submit($, 'check worker status')
  await step($, 't-1', 0)
  await drawUser($, 'r-1', 'check worker status')
  await drawReply($, 'r-2', 'All four workers are up.')
  expect(drawn[0]).toMatch(STAMP)
  expect(drawn[1]).toMatch(STAMP)
  expect(writes.at(-1)!.text).toContain('step:t-1:0\t')
})

test('a row noted by both doors draws one time; a subagent step, a meta prompt and a tool-only step are not noted', async ($, on) => {
  const { writes, drawn } = world(on)
  engine(on, '')
  await start($)
  await submit($, 'check worker status')
  await prompt($, 'u-1', 'check worker status')
  await drawUser($, 'r-9', 'check worker status')
  expect(drawn[0]).toMatch(STAMP)
  const before = writes.length
  await step($, 't-1', 0)
  await step($, 't-2', 0, { agentId: 'a-1' })
  await submit($, 'hidden', { isMeta: true })
  expect(writes.length).toBe(before)
})

test('a resumed session reads the times from the file', async ($, on) => {
  const file = 'u-9\t2026-10-27T13:15:32.000Z\tuser:deploy the fix\n'
  const { drawn } = world(on, { file })
  await start($)
  const tree = await drawUser($, 'u-9', 'deploy the fix')
  expect(drawn[0]).toBe(`[${timeOf('2026-10-27T13:15:32.000Z', new Date())}] deploy the fix`)
  expect(JSON.stringify(tree)).toContain(`── ${dayLabelOf('2026-10-27T13:15:32.000Z', new Date())} ──`)
})

test('a row with no note, or one of two rows with the same text and other ids, is drawn without a time', async ($, on) => {
  const old = new Date(Date.now() - 2 * 3600_000).toISOString()
  const { drawn } = world(on, { file: `u-1\t${old}\t${keyOf('user', 'check worker status')}\n` })
  await start($)
  await prompt($, 'u-2', 'check worker status')
  await drawUser($, 'r-1', 'check worker status')
  await drawUser($, 'r-0', 'something typed before the mod was installed')
  await drawUser($, 'u-2', 'check worker status')
  expect(drawn[0]).toBe('check worker status')
  expect(drawn[1]).toBe('something typed before the mod was installed')
  expect(drawn[2]).toMatch(STAMP)
})

test('the expanded view, a message from another sender, a reply block after the first and a summary are left alone', async ($, on) => {
  const { drawn } = world(on)
  await start($)
  await prompt($, 'u-1', 'hello')
  await reply($, 'a-1', 'one', 'two')
  await drawUser($, 'u-1', 'hello', { isExpanded: true })
  await drawUser($, 'u-1', 'hello', { origin: { kind: 'unclassified' } })
  await drawReply($, 'a-1:1', 'two', { isFirstOfReply: false })
  await drawReply($, 'a-1', 'one', { isSummary: true })
  expect(drawn).toEqual(['hello', 'hello', 'two', 'one'])
})

test('meta rows, tool results and empty replies are not noted', async ($, on) => {
  const { writes } = world(on)
  await start($)
  await $.session.append({ message: { type: 'user', role: 'user', isMeta: true, content: [{ type: 'text', text: 'reminder' }] }, door: 'prompt', origin: { kind: 'composer' }, uuid: 'm-1' })
  await reply($, 'a-1')
  expect(writes.length).toBe(0)
})

test('a file that cannot be read or written costs the file alone: rows are kept and still drawn with the time', async ($, on) => {
  const { writes, drawn } = world(on, { readFails: true, writeFails: true })
  await start($)
  const r = await prompt($, 'u-1', 'still works')
  expect(r.uuid).toBe('u-1')
  await drawUser($, 'u-1', 'still works')
  expect(writes.length).toBe(0)
  expect(drawn[0]).toMatch(STAMP)
})

test('the dir option moves the file', { options: { dir: '/var/notes' } }, async ($, on) => {
  const { writes } = world(on)
  await start($)
  await prompt($, 'u-1', 'a')
  expect(writes.map(w => w.path)).toEqual(['/var/notes/stamps-s-1.tsv'])
})

test('with dir set to the project itself, the project\'s own .gitignore is left alone', { options: { dir: '.' } }, async ($, on) => {
  const { writes } = world(on)
  await start($)
  await prompt($, 'u-1', 'a')
  expect(writes.filter(w => w.path.endsWith('.gitignore')).length).toBe(0)
  expect(writes.filter(w => w.path.endsWith('stamps-s-1.tsv')).length).toBe(1)
})

test('comparison: an absolute folder named .message-times gets its .gitignore', { options: { dir: '/var/notes/.message-times/' } }, async ($, on) => {
  const { writes } = world(on)
  await start($)
  await prompt($, 'u-1', 'a')
  expect(writes[0]!.path.endsWith('/.message-times/.gitignore')).toBe(true)
})

test('helpers: time on another day shows the date; the file keeps the newest KEEP; bad lines are skipped', () => {
  const now = new Date(2026, 9, 28, 12, 0, 0)
  expect(timeOf(new Date(2026, 9, 28, 9, 5, 7).toISOString(), now)).toBe('09:05:07')
  expect(timeOf(new Date(2026, 9, 27, 23, 59, 0).toISOString(), now)).toBe('10-27 23:59')
  expect(timeOf('not a time', now)).toBe('')
  const many = Object.fromEntries(Array.from({ length: KEEP + 3 }, (_, i) => [`id-${i}`, { at: '2026-10-28T00:00:00.000Z', key: `user:${i}` }]))
  const kept = trim(many)
  expect(Object.keys(kept).length).toBe(KEEP)
  expect(Object.keys(kept)[0]).toBe('id-3')
  expect(parseFile('x\t2026-10-28T00:00:00Z\tuser:a\nbroken line\ny\tnot-a-date\tuser:b\n')).toEqual({ x: { at: '2026-10-28T00:00:00Z', key: 'user:a' } })
  expect(parseFile(fileText({ a: { at: '2026-10-28T00:00:00Z', key: 'user:tab\there' } }))).toEqual({ a: { at: '2026-10-28T00:00:00Z', key: 'user:tab here' } })
  expect(keyOf('user', '  check\n worker   status ')).toBe('user:check worker status')
  expect(stampFor({}, 'x', 'user:a')).toBe('')
})

test('before its first write the mod writes <dir>/.gitignore holding one line, *, once, so git never sees the folder', async ($, on) => {
  const { writes } = world(on)
  await start($)
  await prompt($, 'u-1', 'first')
  await prompt($, 'u-2', 'second')
  expect(writes[0]!.path.endsWith('/.message-times/.gitignore')).toBe(true)
  expect(writes[0]!.text).toBe('*\n')
  expect(writes.filter(w => w.path.endsWith('/.gitignore')).length).toBe(1)
  expect(writes.filter(w => w.path.endsWith('/stamps-s-1.tsv')).length).toBe(2)
})

test('a subagent\'s kept rows are not noted, so a main reply with the same text keeps its own time', async ($, on) => {
  const { writes, drawn } = world(on)
  await start($)
  await reply($, 'a-1', 'Done.')
  await $.session.append({
    message: { type: 'assistant', role: 'assistant', content: [{ type: 'text', text: 'Done.' }] },
    door: 'response',
    origin: { kind: 'model', model: 'claude-test' },
    uuid: 's-1',
    agentId: 'agent-1',
  } as never)
  expect(Object.keys(parseFile(writes.at(-1)!.text))).toEqual(['a-1'])
  await drawReply($, 'r-unknown', 'Done.')
  expect(drawn[0]).toMatch(STAMP)
})

test('a notes file that is there but whose read is refused (EBUSY) is left alone, not rewritten with this session\'s notes', async ($, on) => {
  const writes: { path: string; text: string }[] = []
  let refuse = false
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's-1' }))
  on('fs.list', () => ({ value: [{ name: 'stamps-s-1.tsv', kind: 'file', size: 1, mtimeMs: 1, isLink: false }] }))
  on('fs.read', () => {
    if (refuse) throw Object.assign(new Error('resource busy or locked'), { code: 'EBUSY' })
    return { value: 'u-1\t2026-10-29T10:00:00.000Z\tuser:first\n' }
  })
  on('fs.exists', () => ({ value: true }))
  on('fs.write', (_, e) => {
    writes.push({ path: e.path, text: e.text })
    return { value: undefined }
  })
  await start($)
  refuse = true
  await prompt($, 'u-3', 'today')
  expect(writes.filter(w => w.path.endsWith('stamps-s-1.tsv')).length).toBe(0)
})

test('comparison: with no file yet, the first note writes the file', async ($, on) => {
  const writes: { path: string; text: string }[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's-1' }))
  on('fs.list', () => ({ value: [] }))
  on('fs.read', () => {
    throw Object.assign(new Error('no such file'), { code: 'ENOENT' })
  })
  on('fs.exists', () => ({ value: false }))
  on('fs.write', (_, e) => {
    writes.push({ path: e.path, text: e.text })
    return { value: undefined }
  })
  await start($)
  await prompt($, 'u-3', 'today')
  expect(writes.filter(w => w.path.endsWith('stamps-s-1.tsv')).at(-1)!.text).toContain('u-3\t')
})

test('one session, two notes at once, the first one\'s write answered late: the file still ends with both', async ($, on) => {
  const writes: { path: string; text: string }[] = []
  let first = true
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's-1' }))
  on('fs.list', () => ({ value: [] }))
  on('fs.read', () => {
    throw Object.assign(new Error('no such file'), { code: 'ENOENT' })
  })
  // The kit does not preserve the thrown hook's errno; confirm this fixture's missing-file read.
  on('fs.exists', () => ({ value: false }))
  on('fs.write', async (_, e) => {
    if (e.path.endsWith('stamps-s-1.tsv') && first) {
      first = false
      await new Promise<void>(r => setTimeout(() => r(), 50))
    }
    writes.push({ path: e.path, text: e.text })
    return { value: undefined }
  })
  await start($)
  await Promise.all([prompt($, 'u-1', 'first'), prompt($, 'u-2', 'second')])
  const last = writes.filter(w => w.path.endsWith('stamps-s-1.tsv')).at(-1)!.text
  expect(last).toContain('u-1\t')
  expect(last).toContain('u-2\t')
})

// Out of order: the submit note's time is taken before the prompt goes on, but it can be written
// after the row's own note. A row found by its text shows the earliest time either way.
test('out of order: a submit note written after the row\'s own note still gives the earlier time', () => {
  const key = keyOf('user', 'fix the build')
  const late = { u1: { at: '2026-10-31T22:00:03.000Z', key }, 'prompt:2026-10-31T22:00:00.000Z': { at: '2026-10-31T22:00:00.000Z', key } }
  expect(stampFor(late, 'other-id', key)).toBe('2026-10-31T22:00:00.000Z')
  expect(stampFor(late, 'u1', key)).toBe('2026-10-31T22:00:03.000Z')
})

test('comparison: the same two notes written in time order give the same answers', () => {
  const key = keyOf('user', 'fix the build')
  const inOrder = { 'prompt:2026-10-31T22:00:00.000Z': { at: '2026-10-31T22:00:00.000Z', key }, u1: { at: '2026-10-31T22:00:03.000Z', key } }
  expect(stampFor(inOrder, 'other-id', key)).toBe('2026-10-31T22:00:00.000Z')
  expect(stampFor(inOrder, 'u1', key)).toBe('2026-10-31T22:00:03.000Z')
})

test('a failed read with an inconclusive existence check never replaces the notes; the hook and timestamp still work', async ($, on) => {
  const writes: string[] = []
  const drawn: string[] = []
  on('session.id', () => ({ value: 's-1' }))
  on('fs.read', () => { throw Object.assign(new Error('read refused'), { code: 'EIO' }) })
  on('fs.exists', () => { throw new Error('existence check refused') })
  on('fs.write', (_, e) => { writes.push(e.path); return { value: undefined } })
  on('ui.render', ($, e) => {
    const text = String((e.props as { text?: unknown }).text)
    drawn.push(text)
    const { Text } = $.ui.resolve(e)
    return <Text>{text}</Text>
  })
  const r = await prompt($, 'u-io', 'still works')
  expect(r.uuid).toBe('u-io')
  await drawUser($, 'u-io', 'still works')
  expect(drawn[0]).toMatch(STAMP)
  expect(writes.filter(path => path.endsWith('.tsv'))).toEqual([])
})

test('malformed notes are skipped on the write path; valid history and the new timestamp survive', async ($, on) => {
  const at = '2026-10-29T10:00:00.000Z'
  const old = `u-old\t${at}\tuser:old\n`
  let file = old + 'broken line\nu-bad\tnot-a-date\tuser:bad\nu-extra\t' + at + '\tuser:extra\tfield\nu-cut\t2026-'
  on('session.id', () => ({ value: 's-1' }))
  on('fs.read', () => ({ value: file }))
  on('fs.exists', () => ({ value: true }))
  on('fs.write', (_, e) => { if (e.path.endsWith('.tsv')) file = e.text; return { value: undefined } })
  expect((await prompt($, 'u-new', 'new')).uuid).toBe('u-new')
  const kept = parseFile(file)
  expect(Object.keys(kept)).toEqual(['u-old', 'u-new'])
  expect(kept['u-old']).toEqual({ at, key: 'user:old' })
  expect(kept['u-new']!.key).toBe('user:new')
  expect(Number.isNaN(new Date(kept['u-new']!.at).getTime())).toBe(false)
})

test('a refused write is retried by the next note without changing the earlier note\'s timestamp', async ($, on) => {
  let file = 'u-old\t2026-10-29T10:00:00.000Z\tuser:old\n'
  let refused = ''
  on('session.id', () => ({ value: 's-1' }))
  on('fs.read', () => ({ value: file }))
  on('fs.exists', () => ({ value: true }))
  on('fs.write', (_, e) => {
    if (!e.path.endsWith('.tsv')) return { value: undefined }
    if (refused === '') {
      refused = e.text
      throw Object.assign(new Error('disk full'), { code: 'ENOSPC' })
    }
    file = e.text
    return { value: undefined }
  })
  expect((await prompt($, 'u-first', 'first')).uuid).toBe('u-first')
  expect(Object.keys(parseFile(file))).toEqual(['u-old'])
  await prompt($, 'u-second', 'second')
  const kept = parseFile(file)
  expect(Object.keys(kept)).toEqual(['u-old', 'u-first', 'u-second'])
  expect(kept['u-first']).toEqual(parseFile(refused)['u-first'])
})

test('a note whose read was refused is kept and written by the next note once the read works', async ($, on) => {
  let file = 'u-old\t2026-10-29T10:00:00.000Z\tuser:old\n'
  let reads = 0
  on('session.id', () => ({ value: 's-1' }))
  on('fs.read', () => {
    if (reads++ === 0) throw Object.assign(new Error('read refused'), { code: 'EIO' })
    return { value: file }
  })
  on('fs.exists', () => ({ value: true }))
  on('fs.write', (_, e) => { if (e.path.endsWith('.tsv')) file = e.text; return { value: undefined } })
  await prompt($, 'u-first', 'first')
  expect(Object.keys(parseFile(file))).toEqual(['u-old'])
  await prompt($, 'u-second', 'second')
  expect(Object.keys(parseFile(file))).toEqual(['u-old', 'u-first', 'u-second'])
})
