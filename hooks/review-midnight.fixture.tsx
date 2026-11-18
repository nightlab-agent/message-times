import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

// Run with sh hooks/review-midnight.sh. The temporary copy routes the
// render-time wall-clock read through the kit's controllable engine clock.
// No invalidation, state, or rendering logic is changed by that instrumentation.
type On = Parameters<TestBody>[1]
type $T = Parameters<TestBody>[0]

async function setup($: $T, on: On) {
  // Local dates deliberately avoid assuming the host's time zone.
  const at = new Date('2026-10-27T23:58:00').toISOString()
  const clock = mock.clock(on, { now: new Date('2026-10-27T23:59:00').getTime() })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's-1' }))
  on('fs.list', () => ({ value: [{ name: 'stamps-s-1.tsv', kind: 'file', size: 1, mtimeMs: 1, isLink: false }] }))
  on('fs.read', () => ({ value: `u-1\t${at}\tuser:last night\n` }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{String((e.props as { text?: string }).text ?? '')}</Text>
  })
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({
    plugin: 'message-times', surface: 'terminal', component: 'UserMessage', requestId: 'u-1',
    props: { text: 'last night', origin: { kind: 'composer' }, isExpanded: false },
  })
  expect(JSON.stringify(await ui.drawn())).not.toContain('──')
  return { clock, ui }
}

test('comparison-idle: midnight alone leaves the cached row unchanged, as the fork documents', async ($, on) => {
  const { clock, ui } = await setup($, on)
  await clock.advance(120_000)
  expect(JSON.stringify(await ui.drawn())).not.toContain('──')
})

test('comparison-midnight: a fresh render after midnight gains its day', async ($, on) => {
  const { clock, ui } = await setup($, on)
  await clock.advance(120_000)
  await ui.redraw()
  expect(JSON.stringify(await ui.drawn())).toContain('──')
})
