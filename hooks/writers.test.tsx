import { expect, test } from 'claude-code/testing'

import { fileOf, isSessionNotes, mergeNotes, parseFile, sessionOfFile } from './register'
import { prompt, start } from './world.fixture'

test('writer filenames separate sanitized session names and writer identity', () => {
  expect(fileOf('s/a', 'writer-a')).toBe('stamps-s_a--writer-a.tsv')
  expect(fileOf('s/a', 'writer-b')).not.toBe(fileOf('s/a', 'writer-a'))
  expect(fileOf('s/a')).toBe('stamps-s_a.tsv')
})

test('session history includes its old file and its writers, excluding similar session names', () => {
  const id = '00000000-0000-4000-8000-000000000001'
  expect(isSessionNotes(fileOf('s-a', id), 's-a')).toBe(true)
  expect(isSessionNotes(fileOf('s-a'), 's-a')).toBe(true)
  expect(isSessionNotes(fileOf('s-a-extra', id), 's-a')).toBe(false)
  expect(isSessionNotes(fileOf('s-a', id), 's')).toBe(false)
  expect(isSessionNotes('stamps.tsv', 's-a')).toBe(false)
})

test('startup session identity strips only writer UUIDs and leaves shared legacy history unassigned', () => {
  const id = '00000000-0000-4000-8000-000000000001'
  expect(sessionOfFile(fileOf('s-a', id))).toBe('s-a')
  expect(sessionOfFile(fileOf('s-a'))).toBe('s-a')
  expect(sessionOfFile(fileOf('s-a--old'))).toBe('s-a--old')
  expect(sessionOfFile(fileOf('s-a--old', id))).toBe('s-a--old')
  expect(sessionOfFile('stamps.tsv')).toBe(null)
})

test('duplicate ids keep the earliest observation in either file order; equal times use the key', () => {
  const early = { row: { at: '2026-10-28T10:00:00.000Z', key: 'user:early' } }
  const late = { row: { at: '2026-10-28T10:00:03.000Z', key: 'user:late' } }
  expect(mergeNotes(early, late)).toEqual(early)
  expect(mergeNotes(late, early)).toEqual(early)
  expect(mergeNotes(early, early)).toEqual(early)
  const tied = { row: { at: early.row.at, key: 'user:aaa' } }
  expect(mergeNotes(early, tied)).toEqual(tied)
  expect(mergeNotes(tied, early)).toEqual(tied)
})

test('a cut-short writer file leaves other history alone and the next note repairs it while memory survives', async ($, on) => {
  const other = '/work/.message-times/stamps-s-1--00000000-0000-4000-8000-000000000001.tsv'
  const old = 'u-other\t2026-10-28T10:00:00.000Z\tuser:other\n'
  const files = new Map([[other, old]])
  let cuts = false
  let mine = ''
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: '/work' }))
  on('session.id', () => ({ value: 's-1' }))
  on('fs.list', () => ({ value: [{ name: other.split('/').at(-1)!, kind: 'file', size: 1, mtimeMs: 1, isLink: false }] }))
  on('fs.read', (_, e) => {
    const text = files.get(e.path)
    if (text === undefined) throw new Error('missing')
    return { value: text }
  })
  on('fs.exists', (_, e) => ({ value: files.has(e.path) }))
  on('fs.write', (_, e) => {
    if (e.path.endsWith('.tsv')) {
      mine = e.path
      if (cuts) {
        files.set(e.path, 'u-first\t2026-')
        throw new Error('interrupted write')
      }
    }
    files.set(e.path, e.text)
    return { value: undefined }
  })
  await start($)
  await prompt($, 'u-first', 'first')
  const first = parseFile(files.get(mine)!)['u-first']
  cuts = true
  await prompt($, 'u-second', 'second')
  // If the process dies now, its earlier saved row is gone; there is no atomic replacement API.
  expect(parseFile(files.get(mine)!)).toEqual({})
  expect(files.get(other)).toBe(old)
  cuts = false
  await prompt($, 'u-third', 'third')
  expect(Object.keys(parseFile(files.get(mine)!))).toEqual(['u-first', 'u-second', 'u-third'])
  expect(parseFile(files.get(mine)!)['u-first']).toEqual(first)
  expect(files.get(other)).toBe(old)
})
