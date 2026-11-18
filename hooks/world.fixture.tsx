import type { TestBody } from 'claude-code/testing'

// The engine beneath the plugin, for the tests: it answers `session.start`, `$.fs.read` and
// `$.fs.write`, keeps the rows the session appends, and draws a message row by handing back the text
// the plugin passed down. Nothing touches the real file system.

export type On = Parameters<TestBody>[1]
// the test runtime has timers; the declarations the mod builds against do not name them
declare const setTimeout: (f: () => void, ms: number) => unknown
export type $T = Parameters<TestBody>[0]

export const world = (on: On, opts: { file?: string; readFails?: boolean; writeFails?: boolean} = {}) => {
  const writes: { path: string; text: string }[] = []
  const drawn: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's-1' }))
  on('fs.list', () => ({ value: opts.file === undefined ? [] : [{ name: 'stamps-s-1.tsv', kind: 'file', size: 1, mtimeMs: 1, isLink: false }] }))
  on('fs.read', (_, e) => {
    if (opts.readFails || opts.file === undefined || !e.path.endsWith('/stamps-s-1.tsv')) throw Object.assign(new Error('no such file'), { code: 'ENOENT' })
    return { value: opts.file }
  })
  on('fs.write', (_, e) => {
    if (opts.writeFails) throw new Error('read-only file system')
    writes.push({ path: e.path, text: e.text })
    return { value: undefined }
  })
  // the notes file reads as missing here (fs.read above), so only a written .gitignore is there
  on('fs.exists', (_, e) => ({ value: e.path.endsWith('/.gitignore') && writes.some(w => w.path === e.path) }))
  on('ui.render', ($, e) => {
    const text = String((e.props as { text?: unknown }).text)
    drawn.push(text)
    const { Text } = $.ui.resolve(e)
    return <Text>{text}</Text>
  })
  return { writes, drawn }
}

export const start = ($: $T) => $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })

export const prompt = ($: $T, uuid: string, text: string) =>
  $.session.append({ message: { type: 'user', role: 'user', content: [{ type: 'text', text }] }, door: 'prompt', origin: { kind: 'composer' }, uuid })

export const reply = ($: $T, uuid: string, ...texts: string[]) =>
  $.session.append({
    message: { type: 'assistant', role: 'assistant', content: texts.map(text => ({ type: 'text' as const, text })) },
    door: 'response',
    origin: { kind: 'model', model: 'claude-test' },
    uuid,
  })

export const drawUser = ($: $T, requestId: string, text: string, extra: Record<string, unknown> = {}) =>
  $.ui.render({ surface: 'terminal', component: 'UserMessage', requestId, props: { text, origin: { kind: 'composer' }, isExpanded: false, ...extra } as never })

export const drawReply = ($: $T, requestId: string, text: string, extra: Record<string, unknown> = {}) =>
  $.ui.render({ surface: 'terminal', component: 'AssistantMessage', requestId, props: { text, isFirstOfReply: true, ...extra } as never })

export const STAMP = /^\[\d\d:\d\d:\d\d\] /

export const submit = ($: $T, text: string, extra: Record<string, unknown> = {}) => $.prompt.submit({ text, ...extra } as never)

export const step = async ($: $T, turnId: string, index: number, extra: Record<string, unknown> = {}) => {
  const s = $.turn.step({ turnId, index, model: 'claude-test', messageCount: 1, ...extra } as never)
  for await (const _ of s) {
    // the chunks are the engine's; only the result is read
  }
  return s.result
}

// What the engine beneath answers when asked: the prompt as typed, and a response with one text.
export const engine = (on: On, answer: string) => {
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer, toolUses: [], stopReason: 'end_turn', usage: null } as never
  })
}
