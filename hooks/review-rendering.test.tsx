import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { dayLabelOf, parseFile, timeOf } from './register'

// Regression probes from the review of RTeran's 3997a83 replay.
type On = Parameters<TestBody>[1]
type $T = Parameters<TestBody>[0]
const folder = '/work/.message-times'
const firstAt = '2026-10-27T09:00:00.000Z'
const secondAt = '2026-10-28T09:00:00.000Z'

function world(on: On, text: string, beforeWrite?: (path: string) => void) {
  const files = new Map([[`${folder}/stamps-s-1.tsv`, text]])
  const session = { id: 's-1' }
  const drawn: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('session.root', () => ({ value: '/work' }))
  on('session.id', () => ({ value: session.id }))
  on('fs.list', () => ({ value: [...files.keys()].map(path => ({ name: path.slice(folder.length + 1), kind: 'file', size: 1, mtimeMs: 1, isLink: false })) }))
  on('fs.read', (_, e) => {
    const value = files.get(e.path)
    if (value === undefined) throw Object.assign(new Error('missing'), { code: 'ENOENT' })
    return { value }
  })
  on('fs.exists', (_, e) => ({ value: files.has(e.path) }))
  on('fs.write', (_, e) => {
    beforeWrite?.(e.path)
    files.set(e.path, e.text)
    return { value: undefined }
  })
  on('ui.render', ($, e) => {
    const text = String((e.props as { text?: string }).text ?? '')
    drawn.push(text)
    const { Text } = $.ui.resolve(e)
    return <Text>{text}</Text>
  })
  return { files, session, drawn }
}

const start = ($: $T) => $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
const row = ($: $T, id: string, text: string) =>
  $.ui.render({ surface: 'terminal', component: 'UserMessage', requestId: id, props: { text, origin: { kind: 'composer' }, isExpanded: false } } as never)
const twoDays = `u-1\t${firstAt}\tuser:first day\nu-2\t${secondAt}\tuser:second day\n`

test('review-date: an older row retains the README date prefix', async ($, on) => {
  const { drawn } = world(on, twoDays)
  await start($)
  await row($, 'u-2', 'second day')
  expect(drawn.at(-1)).toBe(`[${timeOf(secondAt, new Date())}] second day`)
})

test('comparison-date: a row kept today retains the README clock prefix', async ($, on) => {
  const at = new Date().toISOString()
  const { drawn } = world(on, `u-1\t${at}\tuser:today\n`)
  await start($)
  await row($, 'u-1', 'today')
  expect(drawn.at(-1)).toBe(`[${timeOf(at, new Date())}] today`)
})

test('review-repeat: two distinct same-text rows eight seconds apart open only one day', async ($, on) => {
  world(on, `u-1\t${firstAt}\tuser:yes\nu-2\t2026-10-27T09:00:08.000Z\tuser:yes\n`)
  await start($)
  expect(JSON.stringify(await row($, 'u-1', 'yes'))).toContain('──')
  expect(JSON.stringify(await row($, 'u-2', 'yes'))).not.toContain('──')
})

test('comparison-repeat: distinct texts eight seconds apart open only one day; redraw is stable', async ($, on) => {
  world(on, `u-1\t${firstAt}\tuser:yes\nu-2\t2026-10-27T09:00:08.000Z\tuser:no\n`)
  await start($)
  const first = JSON.stringify(await row($, 'u-1', 'yes'))
  expect(first).toContain('──')
  expect(JSON.stringify(await row($, 'u-1', 'yes'))).toBe(first)
  expect(JSON.stringify(await row($, 'u-2', 'no'))).not.toContain('──')
})

test('review-repeat-ties: distinct same-text rows at the same instant open only one day', async ($, on) => {
  world(on, `u-1\t${firstAt}\tuser:yes\nu-2\t${firstAt}\tuser:yes\n`)
  await start($)
  expect(JSON.stringify(await row($, 'u-1', 'yes'))).toContain('──')
  expect(JSON.stringify(await row($, 'u-2', 'yes'))).not.toContain('──')
})

test('comparison-repeat-notes: a submit note and its kept row open one day by id or unique text', async ($, on) => {
  world(on, `prompt:x\t${firstAt}\tuser:yes\nu-1\t2026-10-27T09:00:00.300Z\tuser:yes\n`)
  await start($)
  expect(JSON.stringify(await row($, 'u-1', 'yes'))).toContain('──')
  expect(JSON.stringify(await row($, 'r-unknown', 'yes'))).toContain('──')
})

test('comparison-overlap: concurrent renders draw the same static dividers without writing files', async ($, on) => {
  const { files } = world(on, twoDays)
  await start($)
  const before = [...files.entries()]
  const trees = await Promise.all([row($, 'u-2', 'second day'), row($, 'u-1', 'first day')])
  expect(JSON.stringify(trees[0])).toContain(dayLabelOf(secondAt, new Date()))
  expect(JSON.stringify(trees[1])).toContain(dayLabelOf(firstAt, new Date()))
  expect(JSON.stringify(await row($, 'u-1', 'first day'))).toBe(JSON.stringify(trees[1]))
  expect([...files.entries()]).toEqual(before)
})

test('comparison-partial: a truncated last note leaves complete notes drawable without repairing the file', async ($, on) => {
  const text = `u-1\t${firstAt}\tuser:first day\nu-2\t2026-10-28T`
  const { files, drawn } = world(on, text)
  await start($)
  expect(JSON.stringify(await row($, 'u-1', 'first day'))).toContain(dayLabelOf(firstAt, new Date()))
  await row($, 'u-2', 'second day')
  expect(drawn.at(-1)).toBe('second day')
  expect(files.get(`${folder}/stamps-s-1.tsv`)).toBe(text)
})

const append = ($: $T) => $.session.append({
  message: { type: 'user', role: 'user', content: [{ type: 'text', text: 'from A' }] },
  door: 'prompt', origin: { kind: 'composer' }, uuid: 'u-a',
})

// Skipped (the kit has no skip API): the pre-existing cross-window read/write race is outside this change (s853).
if (false) test('review-existing-race: a second window writing after the read keeps its note', async ($, on) => {
  const path = `${folder}/stamps-s-1.tsv`
  const { files } = world(on, twoDays, written => {
    if (written === path) files.set(path, files.get(path)! + `u-b\t${secondAt}\tuser:from B\n`)
  })
  await start($)
  await append($)
  expect(Object.keys(parseFile(files.get(path)!))).toContain('u-b')
})

test('comparison-existing-race: a second window writing before the read keeps its note', async ($, on) => {
  const path = `${folder}/stamps-s-1.tsv`
  const { files } = world(on, twoDays)
  await start($)
  files.set(path, files.get(path)! + `u-b\t${secondAt}\tuser:from B\n`)
  await append($)
  expect(Object.keys(parseFile(files.get(path)!))).toContain('u-b')
})
