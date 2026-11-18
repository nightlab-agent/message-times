import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { dayLabelOf } from './register'

type On = Parameters<TestBody>[1]
type $T = Parameters<TestBody>[0]

const world = (on: On, file: string) => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's-1' }))
  on('fs.list', () => ({ value: [{ name: 'stamps-s-1.tsv', kind: 'file', size: 1, mtimeMs: 1, isLink: false }] }))
  let text = file
  on('fs.read', () => ({ value: text }))
  on('fs.write', (_, e) => { if (e.path.endsWith('.tsv')) text = e.text; return { value: undefined } })
  on('fs.exists', () => ({ value: true }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{String((e.props as { text?: unknown }).text)}</Text>
  })
}
const start = ($: $T) => $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
const submit = ($: $T, text: string) => $.prompt.submit({ text } as never)
const append = ($: $T, uuid: string, text: string) =>
  $.session.append({ message: { type: 'user', role: 'user', content: [{ type: 'text', text }] }, door: 'prompt', origin: { kind: 'composer' }, uuid })
const draw = ($: $T, requestId: string, text: string) =>
  $.ui.render({ surface: 'terminal', component: 'UserMessage', requestId, props: { text, origin: { kind: 'composer' }, isExpanded: false } as never })
const yesterday = new Date(Date.now() - 86_400_000).toISOString()

async function today($: $T, on: On, yesterdayText: string) {
  world(on, `u-0\t${yesterday}\tuser:${yesterdayText}\n`)
  await start($)
  await submit($, 'yes')
  await append($, 'u-1', 'yes')
  return JSON.stringify(await draw($, 'u-1', 'yes'))
}

test('review-ts-repeat-first: today\'s first prompt, a text typed on an earlier day too, opens today', async ($, on) => {
  expect(await today($, on, 'yes')).toContain(`── ${dayLabelOf(new Date().toISOString(), new Date())} ──`)
})

test('comparison-ts-repeat-first: today\'s first prompt with a new text opens today', async ($, on) => {
  expect(await today($, on, 'no')).toContain(`── ${dayLabelOf(new Date().toISOString(), new Date())} ──`)
})

test('review-ts-repeat-later: no later row of today opens it instead', async ($, on) => {
  await today($, on, 'yes')
  await submit($, 'deploy')
  await append($, 'u-2', 'deploy')
  expect(JSON.stringify(await draw($, 'u-2', 'deploy'))).not.toContain('──')
})
