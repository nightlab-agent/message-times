import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { access, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// A shared module instance, separate activation closures and stores, real files.
// This adapter does not model engine timeouts, denied hooks or the real reload lifecycle.
globalThis.crypto ??= webcrypto
const root = process.argv[2]
const { register, parseFile } = await import(pathToFileURL(join(root, 'hooks/register.js')))
const folder = join(root, '.message-times')
await mkdir(folder)
const legacy = join(folder, 'stamps-same.tsv')
const old = 'old\t2026-10-28T10:00:00.000Z\tuser:old\n'
await writeFile(legacy, old)

function activation() {
  const hooks = new Map()
  let afterRead = async () => {}
  let cut = false
  const state = new Map()
  const engine = {
    state,
    session: { id: async () => 'same', root: async () => root },
    fs: {
      list: async path => Promise.all((await readdir(path)).map(async name => {
        const info = await stat(join(path, name))
        return { name, kind: 'file', mtimeMs: info.mtimeMs }
      })),
      exists: async path => { try { await access(path); return true } catch { return false } },
      read: async path => {
        const text = await readFile(path, 'utf8')
        await afterRead(path)
        return text
      },
      write: async (path, text) => {
        if (cut && path.endsWith('.tsv')) {
          await writeFile(path, 'cut\t2026-')
          throw new Error('simulated interrupted write')
        }
        await writeFile(path, text)
      },
    },
  }
  register((event, ...args) => { hooks.set(event, args.at(-1)) }, {})
  return {
    state,
    afterRead: f => { afterRead = f },
    cut: value => { cut = value },
    start: () => hooks.get('session.start')(engine, { cwd: root }, async e => ({ cwd: e.cwd })),
    save: id => {
      const e = { uuid: id, door: 'prompt', origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text: id }] } }
      return hooks.get('session.append')(engine, e, async () => ({ uuid: id, message: e.message }))
    },
  }
}
const shards = async () => (await readdir(folder)).filter(n => n.includes('--'))
const notes = async name => parseFile(await readFile(join(folder, name), 'utf8'))
const a = activation()
const b = activation()
await a.start()
await b.start()
await a.save('a1')
assert.equal((await shards()).length, 1)
const [aFile] = await shards()
let interleaved = false
a.afterRead(async path => {
  if (path !== join(folder, aFile) || interleaved) return
  interleaved = true
  await b.save('b1')
})
await a.save('a2')
assert.equal(interleaved, true)
assert.equal((await shards()).length, 2)
assert.deepEqual(Object.keys(await notes(aFile)), ['a1', 'a2'])
const bFile = (await shards()).find(n => n !== aFile)
assert.deepEqual(Object.keys(await notes(bFile)), ['b1'])
await Promise.all([a.save('a3'), a.save('a4'), b.save('b2')])
assert.deepEqual(Object.keys(await notes(aFile)), ['a1', 'a2', 'a3', 'a4'])
assert.deepEqual(Object.keys(await notes(bFile)), ['b1', 'b2'])
const once = await readFile(join(folder, aFile), 'utf8')
await a.save('a1')
assert.equal(await readFile(join(folder, aFile), 'utf8'), once)
const before = await Promise.all([aFile, bFile].map(n => readFile(join(folder, n), 'utf8')))
const c = activation()
await c.start()
assert.deepEqual(Object.keys(c.state.get('stamps')).sort(), ['a1', 'a2', 'a3', 'a4', 'b1', 'b2', 'old'])
await c.save('c1')
assert.equal((await shards()).length, 3)
assert.deepEqual(await Promise.all([aFile, bFile].map(n => readFile(join(folder, n), 'utf8'))), before)
a.cut(true)
await a.save('a5')
assert.deepEqual(await notes(aFile), {})
assert.equal(await readFile(join(folder, bFile), 'utf8'), before[1])
a.cut(false)
await a.save('a6')
assert.deepEqual(Object.keys(await notes(aFile)), ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'])
assert.equal(await readFile(legacy, 'utf8'), old)
console.log('writers probe: PASS; separate activations, after-read interleaving, overlapping saves, history, partial-write recovery')
