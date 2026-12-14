import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { startDevServer } from '../../test/fixtures/dev-server.mjs'
import * as plugin from './index.js'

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

async function harness(t, servers = {}, editor) {
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  new SessionDataService(ctx)
  for (const name of ['dsh-session-projection', 'dsh-system-prompt', 'dsh-tools', 'dsh-tool-registry-native',
    'dsh-fs-local', 'dsh-working-directory', 'dsh-working-directory-context', 'dsh-mcp-manager']) {
    const mod = await load(name)
    await ctx.plugin(mod.default ?? mod, name === 'dsh-mcp-manager' ? { servers } : {}).await()
  }
  if (editor) await ctx.plugin({ name: 'test-config-editor', apply(inner) { inner.provide('configEditor', editor) } }).await()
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
    'mcp__mobile-review__start_preview', 'mcp__mobile-review__stop_preview',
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
