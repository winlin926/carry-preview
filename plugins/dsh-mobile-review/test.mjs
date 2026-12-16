import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'
import { startDevServer } from '../../test/fixtures/dev-server.mjs'
import * as plugin from './dist/index.js'
import { guidePrompt, notesView, statusLabel, statusOf } from './src/client/panel-model.js'

// Resolve every service from the same installed DSH so Cordis sees one runtime.
const prefix = process.env.npm_config_global_prefix
assert.ok(prefix, '请在插件目录运行 npm test。')
const globalRoot = process.platform === 'win32' ? prefix : join(prefix, 'lib')
const manifest = join(globalRoot, 'node_modules/@deepseek-ai/dsh/package.json')
assert.ok(existsSync(manifest), '测试需要 npm 全局安装的 @deepseek-ai/dsh。请在插件目录直接运行 npm test。')
const host = createRequire(manifest)
const load = name => import(pathToFileURL(host.resolve('@deepseek-ai/' + name)))
const { Context } = await load('cordis')
const { SessionDataService, ReadonlyArraySessionData } = await load('dsh-session-data')

async function harness(t, servers = {}, editor, extras = {}) {
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  new SessionDataService(ctx)
  for (const name of ['dsh-session-projection', 'dsh-system-prompt', 'dsh-tools', 'dsh-tool-registry-native',
    'dsh-fs-local', 'dsh-working-directory', 'dsh-working-directory-context', 'dsh-mcp-manager']) {
    const mod = await load(name)
    await ctx.plugin(mod.default ?? mod, name === 'dsh-mcp-manager' ? { servers } : {}).await()
  }
  if (editor) await ctx.plugin({ name: 'test-config-editor', apply(inner) { inner.provide('configEditor', editor) } }).await()
  if (extras.skills) {
    const mod = await load('dsh-skill')
    await ctx.plugin(mod.default ?? mod, {}).await()
  }
  return ctx
}

async function until(check, timeout = 4000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (check()) return
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  assert.ok(check())
}

async function untilAsync(check, timeout = 6000) {
  const end = Date.now() + timeout
  for (;;) {
    try {
      if (await check()) return
    } catch {}
    if (Date.now() >= end) break
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  assert.ok(await check())
}

const VOLATILE_WRITE = Symbol.for('cosmokit.volatile.write')

function setConfig(fiber, field, value) {
  const ref = fiber.effectiveConfig && fiber.effectiveConfig[field]
  assert.ok(ref && typeof ref.get === 'function', 'config field ' + field + ' must be a volatile ref')
  ref[VOLATILE_WRITE](value)
  fiber.ctx.emit('loader/volatile-update', [[field]])
}

function project(ctx, cwd) {
  const events = []
  const session = new ReadonlyArraySessionData({ header: { cwd }, inheritedEventCount: 0, events }, ctx.sessionData)
  const agent = { ctx, session }
  return {
    move: (cwd, host) => events.push({ type: 'workspace-root/change', seq: events.length, data: { cwd, host } }),
    async prompt() {
      const { contexts } = await ctx.systemPrompt.assemble({ agent, scope: agent, session })
      return contexts.find(item => item.name === 'mobile-review:project')?.text
    },
    async call(tool, args = {}) {
      const { results } = await ctx.tools.execute({
        agent, signal: AbortSignal.timeout(10_000),
        calls: [{ type: 'tool-call', id: 'test', name: 'mcp__mobile-review__' + tool, arguments: JSON.stringify(args) }],
      })
      const { result } = results[0]
      if (result.isError) throw new Error(result.error.message)
      return result.value.structuredContent ?? JSON.parse(result.value.content[0].text)
    },
  }
}

test('DSH keeps previews and feedback scoped to the active project', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mobile-review DSH '))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  const a = join(dir, '项目 A')
  const b = join(dir, '项目 B')
  const app = join(b, 'web')
  mkdirSync(a)
  mkdirSync(app, { recursive: true })
  const link = join(a, 'other')
  symlinkSync(b, link, 'junction')
  const dev = startDevServer()
  t.after(() => dev.close())
  const url = 'http://127.0.0.1:' + (await dev.ready).port
  const ctx = await harness(t)
  const owner = ctx.plugin(plugin)
  await owner.await()
  await ctx.mcpManager.whenSettled(AbortSignal.timeout(10_000))
  assert.equal(ctx.mcpManager.list()[0].status.state, 'connected')
  const duplicate = ctx.plugin(plugin)
  await duplicate.await()
  await duplicate.dispose()
  assert.equal(ctx.mcpManager.list().length, 1)
  assert.deepEqual(ctx.tools.getAll().map(tool => tool.name).sort(), [
    'mcp__mobile-review__get_mobile_feedback', 'mcp__mobile-review__resolve_feedback',
    'mcp__mobile-review__start_preview', 'mcp__mobile-review__stop_preview', 'mcp__mobile-review__wait_for_feedback',
  ])
  const left = project(ctx, a)
  const right = project(ctx, b)
  assert.ok((await left.prompt()).includes(JSON.stringify(a)))
  assert.ok((await right.prompt()).includes(JSON.stringify(b)))
  for (const projectDir of [undefined, '.', b, link]) {
    await assert.rejects(left.call('start_preview', { projectDir, url }), /projectDir/)
  }
  const [first, second] = await Promise.all([
    left.call('start_preview', { projectDir: a, url }), right.call('start_preview', { projectDir: app, url }),
  ])
  assert.notEqual(first.port, second.port)
  assert.match(await (await fetch(first.qrPage)).text(), /项目 A/)
  assert.match(await (await fetch(first.local)).text(), /data-mobile-review/)
  const response = await fetch(new URL('/_mobile_review_/feedback', first.local), {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ target: { selector: '#submit' }, note: '移动提交按钮' }),
  })
  assert.ok(response.ok)
  const { items } = await left.call('get_mobile_feedback', { projectDir: a })
  assert.equal(items[0].note, '移动提交按钮')
  assert.equal((await right.call('get_mobile_feedback', { projectDir: app })).total, 0)
  assert.deepEqual(await left.call('resolve_feedback', { projectDir: a, ids: [items[0].id] }), { resolved: 1 })
  assert.deepEqual(await left.call('stop_preview', { projectDir: a }), { stopped: true })
  left.move(b)
  assert.ok((await left.prompt()).includes(JSON.stringify(b)))
  await assert.rejects(left.call('get_mobile_feedback', { projectDir: a }), /projectDir/)
  assert.equal((await left.call('start_preview', { projectDir: app, url })).port, second.port)
  right.move(b, { id: 'remote', cwd: '/workspace' })
  assert.ok(!(await right.prompt()))
  await assert.rejects(right.call('stop_preview', { projectDir: app }), /本机/)
  await owner.dispose()
  assert.deepEqual(ctx.mcpManager.list(), [])
  assert.deepEqual(ctx.tools.getAll(), [])
  assert.equal(await left.prompt(), undefined)
  assert.ok(JSON.parse(readFileSync(join(app, '.mobile-review/state.json'), 'utf8')).stoppedAt)
  await assert.rejects(fetch(second.local, { signal: AbortSignal.timeout(1500) }))
  assert.ok((await fetch(url)).ok)
})

test('an existing disabled server keeps its settings and ownership', async t => {
  const ctx = await harness(t, { 'mobile-review': { transport: 'stdio', command: 'node', enabled: false } })
  const original = ctx.mcpManager.list()
  const owner = ctx.plugin(plugin)
  await owner.await()
  assert.deepEqual(ctx.mcpManager.list(), original)
  assert.ok((await project(ctx, process.cwd()).prompt()).includes(JSON.stringify(process.cwd())))
  await owner.dispose()
  assert.deepEqual(ctx.mcpManager.list(), original)
})

test('a configured mobile-review server keeps the project prompt and guard', async t => {
  const entry = fileURLToPath(new URL('../../dist/mcp.js', import.meta.url))
  const ctx = await harness(t, { 'mobile-review': { transport: 'stdio', command: process.execPath, args: [entry], toolCallTimeoutMs: 120000 } })
  await ctx.mcpManager.whenSettled(AbortSignal.timeout(10_000))
  const owner = ctx.plugin(plugin)
  await owner.await()
  const left = project(ctx, process.cwd())
  assert.ok((await left.prompt()).includes(JSON.stringify(process.cwd())))
  await assert.rejects(left.call('start_preview', { url: 'http://127.0.0.1:5173' }), /projectDir/)
  assert.equal(ctx.mcpManager.list().filter(server => server.name === 'mobile-review').length, 1)
  await owner.dispose()
})

test('registers a managed connector row and removes it on dispose', async t => {
  const calls = []
  let rows = []
  const editor = {
    configuration: () => rows,
    async insert(row) {
      calls.push(row)
      rows = [{ entry: { options: { id: row.id, config: row.config } } }]
    },
    async remove(entry) {
      calls.push({ removed: entry.options.id })
      rows = []
    },
  }
  const ctx = await harness(t, {}, editor)
  const owner = ctx.plugin(plugin)
  await owner.await()
  await until(() => calls.length === 1)
  const row = calls[0]
  assert.equal(row.id, 'mcp-server-mobile-review')
  assert.equal(row.name, '@deepseek-ai/dsh-mcp-manager/server')
  assert.equal(row.config.serverName, 'mobile-review')
  assert.equal(row.config.transport, 'stdio')
  assert.equal(row.config.command, process.execPath)
  assert.ok(existsSync(row.config.args[0]) && row.config.args[0].endsWith('mcp.js'))
  assert.deepEqual(row.config.env, process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {})
  assert.equal(row.config.toolCallTimeoutMs, 120000)
  assert.ok((await project(ctx, process.cwd()).prompt()).includes(JSON.stringify(process.cwd())))
  await owner.dispose()
  await until(() => calls.length === 2)
  assert.deepEqual(calls[1], { removed: 'mcp-server-mobile-review' })
})

test('retries a row insert rejected by a reload transaction', async t => {
  let attempts = 0
  let rows = []
  const editor = {
    configuration: () => rows,
    async insert(row) {
      attempts += 1
      if (attempts === 1) throw new Error('HMR transactions cannot be nested')
      rows = [{ entry: { options: { id: row.id, config: row.config } } }]
    },
    async remove() {
      rows = []
    },
  }
  const ctx = await harness(t, {}, editor)
  const owner = ctx.plugin(plugin)
  await owner.await()
  await until(() => attempts === 2)
  assert.equal(attempts, 2)
  assert.equal(rows.length, 1)
  await owner.dispose()
})

test('falls back to a runtime registration when the row cannot be written', async t => {
  let attempts = 0
  const editor = {
    configuration: () => [],
    async insert() {
      attempts += 1
      throw new Error('boom')
    },
    async remove() {},
  }
  const ctx = await harness(t, {}, editor)
  const owner = ctx.plugin(plugin)
  await owner.await()
  await until(() => attempts === 1)
  assert.ok(ctx.mcpManager.list().some(server => server.name === 'mobile-review' && server.configured))
  await owner.dispose()
  await until(() => !ctx.mcpManager.list().some(server => server.name === 'mobile-review'))
})

test('keeps an existing mobile-review config row untouched', async t => {
  let inserted = 0
  const rows = [{ entry: { options: { id: 'existing', config: { serverName: 'mobile-review' } } } }]
  const editor = { configuration: () => rows, async insert() { inserted += 1 }, async remove() {} }
  const ctx = await harness(t, {}, editor)
  const owner = ctx.plugin(plugin)
  await owner.await()
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.equal(inserted, 0)
  assert.equal(ctx.mcpManager.list().some(server => server.name === 'mobile-review'), false)
  await owner.dispose()
})

function managedEditor(initialRows = []) {
  const calls = []
  let rows = [...initialRows]
  return {
    calls,
    get rows() { return rows },
    configuration: () => rows,
    async insert(row) {
      calls.push({ type: 'insert', id: row.id })
      rows = [{ entry: { options: { id: row.id, config: row.config } } }]
    },
    async remove(entry) {
      calls.push({ type: 'remove', id: entry.options.id })
      rows = rows.filter(item => item.entry.options.id !== entry.options.id)
    },
  }
}

test('mcpMode switches connector row, runtime MCP registration and prompt silence', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mobile-review mode '))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  const editor = managedEditor()
  const ctx = await harness(t, {}, editor)
  const owner = ctx.plugin(plugin)
  await owner.await()
  const view = project(ctx, dir)
  await until(() => editor.rows.length === 1)
  assert.equal(editor.rows[0].entry.options.id, 'mcp-server-mobile-review')
  assert.ok((await view.prompt()).includes(JSON.stringify(dir)))

  setConfig(owner, 'mcpMode', 'silent')
  await until(() => editor.rows.length === 0)
  await untilAsync(async () => ctx.mcpManager.list().some(server => server.name === 'mobile-review' && server.configured))
  await ctx.mcpManager.whenSettled(AbortSignal.timeout(10_000))
  assert.equal(ctx.mcpManager.list().filter(server => server.name === 'mobile-review').length, 1)
  assert.ok((await view.prompt()).includes(JSON.stringify(dir)))
  const service = ctx.get('mobileReview')
  assert.deepEqual(await service.reconnectMcp(), { ok: true })
  await ctx.mcpManager.whenSettled(AbortSignal.timeout(10_000))

  setConfig(owner, 'mcpMode', 'paused')
  await untilAsync(async () => !ctx.mcpManager.list().some(server => server.name === 'mobile-review' && server.configured))
  await until(() => ctx.tools.getAll().length === 0)
  assert.ok(!(await view.prompt()))
  assert.deepEqual(await service.reconnectMcp(), { ok: false })
  assert.deepEqual(editor.calls.map(call => call.type), ['insert', 'remove'])

  setConfig(owner, 'mcpMode', 'connector')
  await until(() => editor.rows.length === 1)
  assert.ok((await view.prompt()).includes(JSON.stringify(dir)))
  await untilAsync(async () => !ctx.mcpManager.list().some(server => server.name === 'mobile-review' && server.configured))
  await owner.dispose()
  await until(() => editor.rows.length === 0)
})

test('mcpMode keeps a user-owned mobile-review row untouched', async t => {
  const calls = []
  const rows = [{ entry: { options: { id: 'my-mobile-review', config: { serverName: 'mobile-review', transport: 'stdio', command: 'node' } } } }]
  const editor = {
    configuration: () => rows,
    async insert(row) { calls.push({ type: 'insert', id: row.id }) },
    async remove(entry) { calls.push({ type: 'remove', id: entry.options.id }) },
  }
  const ctx = await harness(t, { 'mobile-review': { transport: 'stdio', command: 'node', enabled: false } }, editor)
  const owner = ctx.plugin(plugin)
  await owner.await()
  await new Promise(resolve => setTimeout(resolve, 200))
  assert.equal(calls.length, 0)
  setConfig(owner, 'mcpMode', 'silent')
  await new Promise(resolve => setTimeout(resolve, 300))
  setConfig(owner, 'mcpMode', 'paused')
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.deepEqual(calls, [])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].entry.options.id, 'my-mobile-review')
  assert.deepEqual(ctx.mcpManager.list().map(server => server.name), ['mobile-review'])
  await owner.dispose()
  assert.equal(rows.length, 1)
})

test('a restarted instance claims an existing managed row and removes it on dispose', async t => {
  const editor = managedEditor([
    {
      entry: {
        options: {
          id: 'mcp-server-mobile-review',
          config: { serverName: 'mobile-review', transport: 'stdio', command: 'node' },
        },
      },
    },
  ])
  const ctx = await harness(t, {}, editor)
  const owner = ctx.plugin(plugin)
  await owner.await()
  await new Promise(resolve => setTimeout(resolve, 150))
  assert.equal(editor.calls.filter(call => call.type === 'insert').length, 0)
  assert.equal(editor.rows.length, 1)
  const duplicate = ctx.plugin(plugin)
  await duplicate.await()
  await duplicate.dispose()
  assert.ok(editor.rows.some(row => row.entry.options.id === 'mcp-server-mobile-review'))
  assert.equal(editor.calls.filter(call => call.type === 'remove').length, 0)
  await owner.dispose()
  await until(() => editor.rows.length === 0)
  assert.deepEqual(editor.calls.filter(call => call.type === 'remove').map(call => call.id), [
    'mcp-server-mobile-review',
  ])
})

test('dashboard caps feedback at 50 with pending first while project totals stay complete', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mobile-review cap '))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 4 }))
  const meta = join(dir, '.mobile-review')
  mkdirSync(meta, { recursive: true })
  const eventsPath = join(meta, 'events.jsonl')
  const feedbackLine = (id, at) => JSON.stringify({
    type: 'feedback',
    id,
    at,
    url: 'http://127.0.0.1:1/',
    note: 'note ' + id,
    target: { selector: '#' + id, tag: 'button', classes: [], text: '', outerHTML: '' },
    rect: { x: 0, y: 0, w: 10, h: 10 },
    viewport: { w: 390, h: 844, dpr: 2, safeArea: { t: 0, r: 0, b: 0, l: 0 }, viewportFit: false },
    console: [],
    network: [],
    ua: '',
  })
  const pendingLines = []
  for (let index = 0; index < 55; index += 1) pendingLines.push(feedbackLine('p' + index, 1000 + index))
  writeFileSync(eventsPath, pendingLines.join('\n') + '\n')
  const ctx = await harness(t, {}, managedEditor([{
    entry: { options: { id: 'mcp-server-mobile-review', config: { serverName: 'mobile-review' } } },
  }]))
  const owner = ctx.plugin(plugin)
  await owner.await()
  const view = project(ctx, dir)
  await view.prompt()
  const service = ctx.get('mobileReview')
  let board = await service.dashboard()
  assert.equal(board.projects[0].pending, 55)
  assert.equal(board.projects[0].total, 55)
  assert.equal(board.feedback.length, 50)
  assert.ok(board.feedback.every(item => !item.resolved))

  const lines = []
  for (let index = 0; index < 45; index += 1) {
    lines.push(feedbackLine('r' + index, 1000 + index))
    lines.push(JSON.stringify({ type: 'ack', id: 'r' + index, at: 2000 + index, by: 'mcp' }))
  }
  for (let index = 0; index < 10; index += 1) lines.push(feedbackLine('p' + index, 5000 + index))
  writeFileSync(eventsPath, lines.join('\n') + '\n')
  board = await service.dashboard()
  assert.equal(board.projects[0].pending, 10)
  assert.equal(board.projects[0].total, 55)
  assert.equal(board.feedback.length, 50)
  assert.equal(board.feedback.filter(item => !item.resolved).length, 10)
  const resolved = board.feedback.filter(item => item.resolved)
  assert.equal(resolved.length, 40)
  assert.ok(resolved.some(item => item.id === 'r44'))
  assert.equal(resolved.some(item => item.id === 'r4'), false)
  assert.equal(resolved.some(item => item.id === 'r5'), true)
  await owner.dispose()
})

test('dashboard workspace scan skips build output directories at every root', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mobile-review scan '))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 4 }))
  const feedbackLine = id => JSON.stringify({
    type: 'feedback',
    id,
    at: 1000,
    url: '',
    note: 'note ' + id,
    target: { selector: '#' + id, tag: 'button', classes: [], text: '', outerHTML: '' },
    rect: { x: 0, y: 0, w: 10, h: 10 },
    viewport: { w: 390, h: 844, dpr: 2, safeArea: { t: 0, r: 0, b: 0, l: 0 }, viewportFit: false },
    console: [],
    network: [],
    ua: '',
  })
  for (const skipped of ['target', 'build', 'out', 'coverage', 'vendor', 'node_modules', 'dist', '.hidden']) {
    mkdirSync(join(dir, skipped, 'child', '.mobile-review'), { recursive: true })
    writeFileSync(join(dir, skipped, 'child', '.mobile-review', 'events.jsonl'), feedbackLine('skip-' + skipped) + '\n')
  }
  const web = join(dir, 'apps', 'web')
  mkdirSync(join(web, '.mobile-review'), { recursive: true })
  writeFileSync(join(web, '.mobile-review', 'events.jsonl'), feedbackLine('web') + '\n')
  const ctx = await harness(t, {}, managedEditor([{
    entry: { options: { id: 'mcp-server-mobile-review', config: { serverName: 'mobile-review' } } },
  }]))
  const owner = ctx.plugin(plugin)
  await owner.await()
  const view = project(ctx, dir)
  await view.prompt()
  const board = await ctx.get('mobileReview').dashboard()
  assert.deepEqual(board.projects.map(item => item.projectDir), [realpathSync.native(web)])
  assert.deepEqual(board.feedback.map(item => item.id), ['web'])
  await owner.dispose()
})

test('skillMode and mcpMode drive the embedded mobile-review skill', async t => {
  const editor = {
    configuration: () => [{ entry: { options: { id: 'mcp-server-mobile-review', config: { serverName: 'mobile-review' } } } }],
    async insert() {},
    async remove() {},
  }
  const ctx = await harness(t, {}, editor, { skills: true })
  const owner = ctx.plugin(plugin)
  await owner.await()
  const find = async () => (await ctx.skills.list()).find(item => item.name === 'mobile-review')
  const initial = await find()
  assert.ok(initial)
  assert.deepEqual(initial.invocation, { modelInvocable: true, userInvocable: true })
  assert.match(initial.description, /phone/i)
  assert.match(initial.description, /Web \/ H5/)
  assert.match(initial.description, /Not for native|Do not use for native|mini-program/)
  assert.equal(initial.provider, 'mobile-review')
  assert.equal(initial.source, 'custom')
  const loaded = await ctx.skills.get('mobile-review')
  assert.ok(loaded)
  assert.ok(loaded.content.includes('Phone preview'))
  assert.ok(loaded.content.includes('start_preview'))
  assert.ok(loaded.content.includes('Web / H5'))
  assert.ok(loaded.content.includes('mini-program'))
  assert.ok(loaded.content.includes('do **not** call `start_preview`'))

  setConfig(owner, 'skillMode', 'manual')
  await untilAsync(async () => {
    const item = await find()
    return Boolean(item) && item.invocation.modelInvocable === false && item.invocation.userInvocable === true
  })
  const manualDefinition = await ctx.skills.get('mobile-review')
  assert.ok(manualDefinition)
  assert.equal(manualDefinition.invocation.modelInvocable, false)
  assert.equal(manualDefinition.invocation.userInvocable, true)
  setConfig(owner, 'skillMode', 'off')
  await untilAsync(async () => (await find()) === undefined)
  assert.equal(await ctx.skills.get('mobile-review'), undefined)
  setConfig(owner, 'skillMode', 'all')
  setConfig(owner, 'mcpMode', 'paused')
  await untilAsync(async () => (await find()) === undefined)
  assert.equal(await ctx.skills.get('mobile-review'), undefined)
  setConfig(owner, 'mcpMode', 'connector')
  await untilAsync(async () => (await find()) !== undefined)
  await owner.dispose()
})

test('defaultTunnel and customInstructions are appended to prompt and skill, guard stays strict', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mobile-review rules '))
  const outside = mkdtempSync(join(tmpdir(), 'mobile-review outside '))
  t.after(() => {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
    rmSync(outside, { recursive: true, force: true, maxRetries: 3 })
  })
  const ctx = await harness(t, {}, undefined, { skills: true })
  const owner = ctx.plugin(plugin)
  await owner.await()
  await ctx.mcpManager.whenSettled(AbortSignal.timeout(10_000))
  const instruction = '用 pnpm dev 启动 5173 端口；按钮最小点击区域 44px'
  setConfig(owner, 'defaultTunnel', 'tailscale')
  setConfig(owner, 'customInstructions', instruction)
  const view = project(ctx, dir)
  const prompt = await view.prompt()
  assert.ok(prompt.includes('tunnel="tailscale"'))
  assert.ok(prompt.includes('## 项目补充要求'))
  assert.ok(prompt.includes(instruction))
  assert.ok(prompt.includes(JSON.stringify(dir)))
  assert.ok(prompt.includes('只预览本地 HTTP 开发服务提供的 Web / H5 页面'))
  const skill = await ctx.skills.get('mobile-review')
  assert.ok(skill)
  assert.ok(skill.content.includes('## 默认连接方式'))
  assert.ok(skill.content.includes('tunnel="tailscale"'))
  assert.ok(skill.content.includes('## 项目补充要求'))
  assert.ok(skill.content.includes(instruction))
  assert.ok(skill.content.includes('**Stop.**'))
  await assert.rejects(view.call('get_mobile_feedback', { projectDir: outside }), /projectDir/)
  await assert.rejects(view.call('get_mobile_feedback', { projectDir: join(dir, '..') }), /projectDir/)
  await owner.dispose()
})

test('host service dashboard, resolveFeedback and stopPreview work end to end', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mobile-review panel '))
  const outsideDir = mkdtempSync(join(tmpdir(), 'mobile-review external '))
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const cli = join(root, 'bin', 'mobile-review.js')
  const dev = startDevServer()
  let external
  t.after(async () => {
    if (external && external.exitCode === null) external.kill()
    await dev.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 4 })
    rmSync(outsideDir, { recursive: true, force: true, maxRetries: 4 })
  })
  const url = 'http://127.0.0.1:' + (await dev.ready).port
  const ctx = await harness(t)
  const owner = ctx.plugin(plugin)
  await owner.await()
  await ctx.mcpManager.whenSettled(AbortSignal.timeout(10_000))
  const view = project(ctx, dir)
  await view.prompt()
  const started = await view.call('start_preview', { projectDir: dir, url })
  assert.ok(started.local)
  const post = note => fetch(new URL('/_mobile_review_/feedback', started.local), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      target: { selector: '#submit', tag: 'button', text: '提交' },
      note,
      viewport: { w: 390, h: 844, safeArea: { b: 34 } },
      rect: { x: 10, y: 700, w: 120, h: 44 },
      console: [{ level: 'error', text: 'boom', at: 1 }],
      network: [{ method: 'GET', url: '/api', status: 500, ok: false, ms: 12 }],
    }),
  })
  assert.ok((await post('按钮有点窄')).ok)
  const service = ctx.get('mobileReview')
  assert.ok(service)
  const { remoteMethods } = await load('dsh-typert-protocol')
  assert.equal(service.typertRemote.serviceKey, 'mobileReview')
  assert.equal(service.typertRemote.namespace, 'mobileReview')
  assert.deepEqual(remoteMethods(service).map(marker => marker.method).sort(), [
    'dashboard', 'reconnectMcp', 'resolveFeedback', 'stopPreview',
  ])
  let board = await service.dashboard()
  assert.equal(board.mcp.state, 'connected')
  assert.equal(board.previews.length, 1)
  assert.equal(board.previews[0].projectDir, realpathSync.native(dir))
  assert.equal(board.previews[0].mode, 'lan')
  assert.ok(board.previews[0].url.startsWith('http://'))
  assert.ok(board.previews[0].qrPage.includes('/_mobile_review_/qr'))
  assert.equal(board.previews[0].external, false)
  assert.equal(board.feedback.length, 1)
  assert.equal(board.feedback[0].note, '按钮有点窄')
  assert.equal(board.feedback[0].resolved, false)
  assert.equal(board.feedback[0].viewport.safeArea.b, 34)
  assert.equal(board.feedback[0].console[0].text, 'boom')
  assert.equal(board.feedback[0].network[0].status, 500)
  assert.ok(board.prompt.includes('mcp__mobile-review__'))
  assert.ok(board.skillContent.includes('Phone preview'))
  assert.equal(board.projects[0].pending, 1)

  const first = board.feedback.find(item => item.note === '按钮有点窄').id
  const eventsPath = join(dir, '.mobile-review', 'events.jsonl')
  const beforeSingle = readFileSync(eventsPath, 'utf8')
  assert.deepEqual(await service.resolveFeedback({ projectDir: dir, ids: [first] }), { resolved: 1 })
  const afterSingle = readFileSync(eventsPath, 'utf8')
  assert.ok(afterSingle.startsWith(beforeSingle))
  assert.equal(afterSingle.split('\n').filter(Boolean).length, beforeSingle.split('\n').filter(Boolean).length + 1)
  assert.deepEqual(await service.resolveFeedback({ projectDir: dir, ids: [first] }), { resolved: 0 })
  board = await service.dashboard()
  const resolvedDemo = board.feedback.find(item => item.id === first)
  assert.equal(resolvedDemo.resolved, true)
  assert.equal(board.projects[0].pending, 0)

  assert.ok((await post('第二个问题')).ok)
  assert.ok((await post('第三个问题')).ok)
  board = await service.dashboard()
  const pendingIds = board.feedback.filter(item => !item.resolved).map(item => item.id)
  assert.equal(pendingIds.length, 2)
  const beforeBatch = readFileSync(eventsPath, 'utf8')
  assert.deepEqual(await service.resolveFeedback({ projectDir: dir, ids: pendingIds }), { resolved: 2 })
  const afterBatch = readFileSync(eventsPath, 'utf8')
  assert.ok(afterBatch.startsWith(beforeBatch))
  board = await service.dashboard()
  assert.equal(board.feedback.filter(item => !item.resolved).length, 0)

  await assert.rejects(service.resolveFeedback({ projectDir: join(dir, '..'), ids: [first] }), /projectDir/)
  await assert.rejects(service.stopPreview({ projectDir: join(dir, '..') }), /projectDir/)

  assert.deepEqual(await service.stopPreview({ projectDir: dir }), { stopped: true, external: false })
  board = await service.dashboard()
  assert.equal(board.previews.length, 0)

  const outsideView = project(ctx, outsideDir)
  await outsideView.prompt()
  external = spawn(process.execPath, [
    cli, new URL(url).port, '--tunnel', 'off', '--dir', '.mobile-review', '--listen', '0', '--quiet',
  ], { cwd: outsideDir, stdio: 'ignore', windowsHide: true })
  await untilAsync(() => {
    const state = JSON.parse(readFileSync(join(outsideDir, '.mobile-review', 'state.json'), 'utf8'))
    return typeof state.port === 'number' && !state.stoppedAt
  })
  const externalState = JSON.parse(readFileSync(join(outsideDir, '.mobile-review', 'state.json'), 'utf8'))
  await untilAsync(async () => {
    const response = await fetch('http://127.0.0.1:' + externalState.port + '/_mobile_review_/health')
    return (await response.json()).ok === true
  })
  assert.deepEqual(await service.stopPreview({ projectDir: outsideDir }), { stopped: false, external: true })
  const health = await (await fetch('http://127.0.0.1:' + externalState.port + '/_mobile_review_/health')).json()
  assert.equal(health.ok, true)
  board = await service.dashboard()
  const externalPreview = board.previews.find(item => item.projectDir === realpathSync.native(outsideDir))
  assert.ok(externalPreview)
  assert.equal(externalPreview.external, true)
  external.kill()
  await new Promise(resolve => {
    if (external.exitCode !== null) resolve()
    else external.once('exit', resolve)
  })
  external = undefined
  await owner.dispose()
})

test('panel view model uses user-facing status, single-record list, empty states and guide prompt', () => {
  const t = (key, params = {}) => key + (params.n === undefined ? '' : ':' + params.n)
  const connected = previews => ({ mcp: { state: 'connected' }, previews })
  assert.deepEqual(statusOf({ mcpMode: 'connector' }, connected([]), ''), { dot: 'idle', key: 'status.notStarted', reconnect: false })
  assert.deepEqual(statusOf({ mcpMode: 'connector' }, connected([{}]), ''), {
    dot: 'done', key: 'status.runningOne', params: { n: 1 }, reconnect: false,
  })
  const many = statusOf({ mcpMode: 'connector' }, connected([{}, {}]), '')
  assert.deepEqual(many, { dot: 'done', key: 'status.runningMany', params: { n: 2 }, reconnect: false })
  assert.equal(statusLabel(t, many), 'status.runningMany:2')
  assert.equal(statusLabel(t, statusOf({ mcpMode: 'connector' }, connected([]), '')), 'status.notStarted')
  assert.equal(statusOf({ mcpMode: 'paused' }, connected([{}]), '').key, 'status.paused')
  assert.equal(statusOf({ mcpMode: 'connector' }, { mcp: { state: 'error' }, previews: [] }, '').reconnect, true)

  const note = (id, resolved, projectDir = 'p1') => ({ id, resolved, projectDir })
  const singlePending = notesView([note('a', false)], 'all', 'pending')
  assert.deepEqual(singlePending.visible.map(item => item.id), ['a'])
  assert.equal(singlePending.showFilters, false)
  const singleResolved = notesView([note('a', true)], 'all', 'pending')
  assert.deepEqual(singleResolved.visible.map(item => item.id), ['a'])
  assert.equal(singleResolved.showEmpty, false)

  const allResolved = notesView([1, 2, 3, 4, 5].map(index => note(String(index), true)), 'all', 'pending')
  assert.equal(allResolved.pending.length, 0)
  assert.equal(allResolved.visible.length, 0)
  assert.equal(allResolved.showFilters, true)
  assert.equal(allResolved.showProjectFilter, false)
  assert.equal(allResolved.showEmptyPending, true)
  assert.equal(allResolved.showEmpty, false)
  const allTab = notesView([1, 2, 3, 4, 5].map(index => note(String(index), true)), 'all', 'all')
  assert.equal(allTab.visible.length, 5)
  assert.equal(allTab.showEmptyPending, false)

  const twoProjects = notesView([note('a', false, 'p1'), note('b', false, 'p2')], 'all', 'pending')
  assert.equal(twoProjects.showProjectFilter, true)
  assert.equal(twoProjects.visible.length, 2)
  assert.deepEqual(notesView([note('a', false, 'p1'), note('b', true, 'p2')], 'p2', 'pending').visible, [])
  assert.equal(notesView([note('a', false, 'p1'), note('b', true, 'p2')], 'p2', 'pending').showEmptyPending, true)

  assert.equal(guidePrompt(t, 'all'), 'guide.prompt')
  assert.equal(guidePrompt(t, 'manual'), 'guide.promptManual')
  assert.equal(guidePrompt(t, 'off'), 'guide.prompt')
})

test('build artifacts carry the ModuleLoader client bundle and a valid typert manifest', async () => {
  const distUrl = new URL('./dist/', import.meta.url)
  for (const file of ['index.js', 'typert.js', 'client.js', 'SKILL.md']) {
    assert.ok(existsSync(new URL(file, distUrl)), 'missing dist/' + file)
  }
  const source = readFileSync(new URL('client.js', distUrl), 'utf8')
  assert.ok(source.includes('window.__ModuleLoader__.load({id:"dsh-mobile-review"'))
  assert.ok(source.includes('data-mobile-review-guide'))
  assert.ok(source.includes('data-mobile-review-ai-off'))
  assert.doesNotThrow(() => new vm.Script(source, { filename: 'client.js' }))
  let registered
  vm.runInNewContext(source, { window: { __ModuleLoader__: { load: value => { registered = value } } } })
  assert.ok(registered)
  assert.equal(registered.id, 'dsh-mobile-review')
  assert.equal(typeof registered.factory, 'function')
  const stub = () => null
  const clientExports = registered.factory(() => stub)
  assert.ok(Array.isArray(clientExports.inject))
  assert.ok(clientExports.inject.includes('remote'))
  assert.equal(typeof clientExports.apply, 'function')
  const stylesheets = registered.meta().stylesheets
  const css = Object.values(stylesheets)[0].text(() => '')
  assert.ok(css.includes('--dsw-'))
  assert.ok(css.includes('.mr-guide'))
  assert.ok(css.includes('.mr-alert'))
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/)

  const { TYPERT } = await import('./dist/typert.js')
  const { validateTypertManifest } = await load('dsh-typert-loader')
  const manifest = validateTypertManifest('dsh-mobile-review', TYPERT)
  assert.equal(manifest.package, 'dsh-mobile-review')
  assert.equal(manifest.face, 'host')
  assert.equal(manifest.model.services[0].key, 'mobileReview')
  const endpoints = manifest.invocations.map(item => item.namespace + '/' + item.method).sort()
  assert.deepEqual(endpoints, [
    'mobileReview/dashboard', 'mobileReview/reconnectMcp', 'mobileReview/resolveFeedback', 'mobileReview/stopPreview',
  ])

  const { createClientContribution } = await import('./src/client/remote.js')
  const contribution = createClientContribution()
  assert.equal(contribution.package, 'dsh-mobile-review')
  assert.equal(contribution.descriptors.length, manifest.invocations.length)
  for (const descriptor of contribution.descriptors) {
    assert.equal(descriptor.invocation.kind, 'direct')
    assert.equal(descriptor.result.mode, 'strict')
    assert.ok(descriptor.parameters.every(parameter => parameter.codec.mode === 'strict'))
  }

  const { default: TypertRegistry } = await load('dsh-typert-registry')
  const registryCtx = new Context()
  try {
    await registryCtx.plugin(TypertRegistry, {}).await()
    const disposeManifest = registryCtx.typert.register(manifest)
    assert.equal(registryCtx.typert.local.get('mobileReview/dashboard').service, 'mobileReview')
    assert.equal(registryCtx.typert.local.get('mobileReview/stopPreview').method, 'stopPreview')
    await disposeManifest()
    assert.equal(registryCtx.typert.local.get('mobileReview/dashboard'), undefined)
  } finally {
    await registryCtx.fiber.dispose()
  }
})
