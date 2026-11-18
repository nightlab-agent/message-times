import { expect, test } from 'claude-code/testing'

import { byText, dayLabelOf, keyOf, opensDay, spansDays, stampFor, timeOf } from './register'
import { drawReply, drawUser, engine, prompt, STAMP, start, step, submit, world } from './world.fixture'

// Days and look-alike rows: which row opens a day, and which of two rows saying the same thing gets a
// time. The engine beneath is world.fixture.tsx.

test('a conversation held within today draws no day separator and keeps the plain time', async ($, on) => {
  const { drawn } = world(on)
  await start($)
  await prompt($, 'u-1', 'check worker status')
  const tree = await drawUser($, 'u-1', 'check worker status')
  expect(drawn[0]).toMatch(STAMP)
  expect(JSON.stringify(tree)).not.toContain('──')
})

test('a resumed conversation from another day: its first row of each day opens a separator, the rest do not', async ($, on) => {
  const file = [
    'u-1\t2026-10-27T09:00:00.000Z\tuser:first of the day',
    'a-1\t2026-10-27T09:00:20.000Z\tassistant:answer to it',
    'u-2\t2026-10-28T09:00:00.000Z\tuser:next day',
  ].join('\n') + '\n'
  world(on, { file })
  await start($)
  const first = await drawUser($, 'u-1', 'first of the day')
  const answer = await drawReply($, 'a-1', 'answer to it')
  const next = await drawUser($, 'u-2', 'next day')
  expect(JSON.stringify(first)).toContain(`── ${dayLabelOf('2026-10-27T09:00:00.000Z', new Date())} ──`)
  expect(JSON.stringify(answer)).not.toContain('──')
  expect(JSON.stringify(next)).toContain(`── ${dayLabelOf('2026-10-28T09:00:00.000Z', new Date())} ──`)
})

test('helpers: days are opened among this conversation\'s notes only, a row\'s own earlier note aside', () => {
  const all = {
    'other-session': { at: '2026-10-27T08:00:00.000Z', key: 'user:elsewhere' },
    'prompt:x': { at: '2026-10-27T09:00:00.000Z', key: 'user:hello' },
    'u-1': { at: '2026-10-27T09:00:00.300Z', key: 'user:hello' },
    'u-2': { at: '2026-10-27T10:00:00.000Z', key: 'user:later' },
  }
  const ownIds = ['prompt:x', 'u-1', 'u-2']
  expect(opensDay(all, ownIds, '2026-10-27T09:00:00.300Z', 'user:hello', 'u-1')).toBe(true)
  expect(opensDay(all, ownIds, '2026-10-27T10:00:00.000Z', 'user:later', 'u-2')).toBe(false)
  expect(opensDay(all, [...ownIds, 'other-session'], '2026-10-27T09:00:00.300Z', 'user:hello', 'u-1')).toBe(false)
  const submits = { 'prompt:x': all['prompt:x'], 'prompt:y': { at: '2026-10-27T09:00:08.000Z', key: 'user:hello' } }
  expect(opensDay(submits, Object.keys(submits), all['prompt:x'].at, 'user:hello', 'prompt:x')).toBe(true)
  expect(opensDay(submits, Object.keys(submits), submits['prompt:y'].at, 'user:hello', 'prompt:y')).toBe(false)
  const blocks = { 'a-1': { at: all['u-1'].at, key: 'assistant:hello' }, 'a-1:1': { at: all['u-1'].at, key: 'assistant:hello' } }
  expect(opensDay(blocks, Object.keys(blocks), blocks['a-1'].at, 'assistant:hello', 'a-1')).toBe(true)
  expect(opensDay(blocks, Object.keys(blocks), blocks['a-1'].at, 'assistant:hello', 'r-unknown')).toBe(true)
  expect(spansDays(all, ownIds, new Date('2026-10-27T12:00:00.000Z'))).toBe(false)
  expect(spansDays(all, ownIds, new Date('2026-10-29T12:00:00.000Z'))).toBe(true)
  expect(spansDays(all, [], new Date('2026-10-29T12:00:00.000Z'))).toBe(false)
})

test('helpers: the day label follows the locale and names the year only when it is not this year\'s', () => {
  const now = new Date('2026-11-11T12:00:00')
  expect(dayLabelOf('2026-11-10T12:00:00', now, 'es-ES')).toBe('martes, 10 de noviembre')
  expect(dayLabelOf('2025-11-10T12:00:00', now, 'es-ES')).toContain('2025')
  expect(dayLabelOf('2026-11-10T12:00:00', now, 'en-GB')).toBe('Tuesday 10 November')
})

test('"yes" kept twice under two ids 30 seconds apart: a row not under either id gets no time; each own row keeps its own', async ($, on) => {
  const earlier = new Date(Date.now() - 30_000).toISOString()
  const { drawn } = world(on, { file: `u-1\t${earlier}\t${keyOf('user', 'yes')}\n` })
  await start($)
  await prompt($, 'u-2', 'yes')
  await drawUser($, 'r-unknown', 'yes')
  await drawUser($, 'u-1', 'yes')
  await drawUser($, 'u-2', 'yes')
  expect(drawn[0]).toBe('yes')
  expect(drawn[1]).toBe(`[${timeOf(earlier, new Date())}] yes`)
  expect(drawn[2]).toMatch(STAMP)
})

test('control: one row noted by its text at submit and under its id a second later is one row, and a row drawn under another id gets its time', async ($, on) => {
  const earlier = new Date(Date.now() - 1_000).toISOString()
  const { drawn } = world(on, { file: `prompt:${earlier}\t${earlier}\t${keyOf('user', 'yes')}\n` })
  await start($)
  await prompt($, 'u-1', 'yes')
  await drawUser($, 'r-unknown', 'yes')
  expect(drawn[0]).toBe(`[${timeOf(earlier, new Date())}] yes`)
})

test('"yes" noted by text alone 30 seconds ago (its keep passed by) and "yes" kept now under an id are two rows: an unrecognized row gets no time', async ($, on) => {
  const earlier = new Date(Date.now() - 30_000).toISOString()
  const { drawn } = world(on, { file: `prompt:${earlier}\t${earlier}\t${keyOf('user', 'yes')}\n` })
  engine(on, '')
  await start($)
  await submit($, 'yes')
  await prompt($, 'u-2', 'yes')
  await drawUser($, 'r-unknown', 'yes')
  await drawUser($, 'u-2', 'yes')
  expect(drawn[0]).toBe('yes')
  expect(drawn[1]).toMatch(STAMP)
})

test('stampFor: two row ids or two submit notes refuse, however close; one row id with text notes answers; text notes alone answer; byText names the text-only ids', () => {
  const at = (s: number) => new Date(Date.UTC(2026, 9, 29, 9, 0, s)).toISOString()
  const key = 'user:yes'
  expect(stampFor({ 'u-1': { at: at(0), key }, 'u-2': { at: at(30), key } }, 'r', key)).toBe('')
  expect(stampFor({ 'u-1': { at: at(0), key }, 'u-2': { at: at(1), key } }, 'r', key)).toBe('')
  expect(stampFor({ 'u-1': { at: at(0), key }, 'prompt:x': { at: at(1), key }, 'u-2': { at: at(30), key } }, 'r', key)).toBe('')
  expect(stampFor({ 'prompt:x': { at: at(0), key }, 'u-1': { at: at(3), key } }, 'r', key)).toBe(at(0))
  expect(stampFor({ 'prompt:x': { at: at(0), key }, 'u-1': { at: at(30), key } }, 'r', key)).toBe('')
  expect(stampFor({ 'prompt:x': { at: at(0), key }, 'step:t:0': { at: at(5), key } }, 'r', key)).toBe(at(0))
  expect(stampFor({ 'prompt:x': { at: at(0), key }, 'prompt:y': { at: at(30), key } }, 'r', key)).toBe('')
  expect(stampFor({ 'prompt:x': { at: at(0), key }, 'prompt:y': { at: at(8), key } }, 'r', key)).toBe('')
  expect(stampFor({ 'step:t:0': { at: at(0), key: 'assistant:Done.' }, 'step:u:0': { at: at(4), key: 'assistant:Done.' } }, 'r', 'assistant:Done.')).toBe('')
  expect(stampFor({ 'step:t:0': { at: at(0), key: 'assistant:Done.' }, 'a-1': { at: at(1), key: 'assistant:Done.' } }, 'r', 'assistant:Done.')).toBe(at(0))
  expect(stampFor({ 'a-1': { at: at(0), key: 'assistant:same' }, 'a-1:1': { at: at(0), key: 'assistant:same' } }, 'r', 'assistant:same')).toBe(at(0))
  expect(byText('prompt:2026')).toBe(true)
  expect(byText('step:t-1:0')).toBe(true)
  expect(byText('u-1')).toBe(false)
})

test('"yes" sent twice 8 seconds apart with both keeps passed by: two rows noted by text alone, and an unrecognized row gets no time', async ($, on) => {
  const earlier = new Date(Date.now() - 8_000).toISOString()
  const { drawn } = world(on, { file: `prompt:${earlier}\t${earlier}\t${keyOf('user', 'yes')}\n` })
  engine(on, '')
  await start($)
  await submit($, 'yes')
  await drawUser($, 'r-unknown', 'yes')
  expect(drawn[0]).toBe('yes')
})
