import { expect, test } from 'claude-code/testing'

import { opensDay, spansDays, stampFor, timeOf } from './register'

// Local dates keep the midnight boundary independent of the host's time zone. These are the notes
// left by submit and append, so the pure rules need neither an engine clock nor a wall-clock read.
const key = 'user:yes'
const now = new Date('2026-11-11T12:00:00')
const first = new Date('2026-11-10T23:59:50').toISOString()
const second = new Date('2026-11-11T00:00:20').toISOString()

test('midnight text: two yes rows under their own ids keep their times and only the second opens day 2', () => {
  const all = {
    [`prompt:${first}`]: { at: first, key },
    'u-1': { at: first, key },
    [`prompt:${second}`]: { at: second, key },
    'u-2': { at: second, key },
  }
  const ids = Object.keys(all)
  expect(stampFor(all, 'u-1', key)).toBe(first)
  expect(stampFor(all, 'u-2', key)).toBe(second)
  expect(timeOf(stampFor(all, 'u-1', key), now)).toBe('11-10 23:59')
  expect(timeOf(stampFor(all, 'u-2', key), now)).toBe('00:00:20')
  expect(spansDays(all, ids, now)).toBe(true)
  expect(opensDay(all, ids, first, key, 'u-1')).toBe(true)
  expect(opensDay(all, ids, second, key, 'u-2')).toBe(true)
  expect(stampFor(all, 'unknown', key)).toBe('')
})

test('comparison midnight text: two yes rows on today keep their times and neither draws a day separator', () => {
  const earlier = new Date('2026-11-11T00:00:50').toISOString()
  const later = new Date('2026-11-11T00:01:20').toISOString()
  const all = {
    [`prompt:${earlier}`]: { at: earlier, key },
    'u-1': { at: earlier, key },
    [`prompt:${later}`]: { at: later, key },
    'u-2': { at: later, key },
  }
  const ids = Object.keys(all)
  expect(stampFor(all, 'u-1', key)).toBe(earlier)
  expect(stampFor(all, 'u-2', key)).toBe(later)
  expect(timeOf(stampFor(all, 'u-1', key), now)).toBe('00:00:50')
  expect(timeOf(stampFor(all, 'u-2', key), now)).toBe('00:01:20')
  expect(spansDays(all, ids, now)).toBe(false)
  for (const [id, at] of [['u-1', earlier], ['u-2', later]] as const) {
    expect(spansDays(all, ids, now) && opensDay(all, ids, at, key, id)).toBe(false)
  }
})
