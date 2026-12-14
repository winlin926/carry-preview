import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'
import { startDevServer } from './fixtures/dev-server.mjs'
import { startCli, tempProject } from './helpers.js'
import { connectMcp } from './fixtures/client.js'

const fixture = startDevServer(0)
afterAll(() => fixture.close())

it('runs the CLI, serves an injected page, stores a phone annotation and hands it to MCP', async ({ onTestFinished }) => {
  const { port: upstreamPort } = await fixture.ready
  const dir = tempProject()
  startCli(dir, upstreamPort, '--listen', '0')
  const statePath = join(dir, 'state.json')
  await vi.waitFor(() => expect(existsSync(statePath)).toBe(true), { timeout: 10_000 })
  const state = JSON.parse(readFileSync(statePath, 'utf8')) as { port: number; token: string }

  const health = await fetch('http://127.0.0.1:' + state.port + '/_mobile_review_/health')
  expect((await health.json()).port).toBe(state.port)

  const page = await fetch('http://127.0.0.1:' + state.port + '/')
  const html = await page.text()
  expect(html).toContain('/_mobile_review_/overlay.js')
  expect(html).toContain('viewport-fit=cover')

  const posted = await fetch('http://127.0.0.1:' + state.port + '/_mobile_review_/feedback', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      url: 'http://phone/checkout',
      note: '提交按钮被底部小黑条挡住',
      target: { selector: 'form > button.primary', tag: 'button', classes: ['primary'], text: '提交' },
      rect: { x: 10, y: 700, w: 340, h: 44 },
      viewport: { w: 390, h: 844, dpr: 3, safeArea: { t: 0, r: 0, b: 34, l: 0 }, viewportFit: true },
      console: [{ level: 'error', text: 'boom', at: 1 }],
      network: [{ method: 'POST', url: '/api/checkout', status: 500, ok: false, ms: 12 }],
      ua: 'iPhone',
    }),
  })
  expect(posted.ok).toBe(true)

  const log = readFileSync(join(dir, 'events.jsonl'), 'utf8')
  const record = JSON.parse(log.trim().split('\n').pop() ?? '{}') as { note: string; target: { selector: string } }
  expect(record.note).toBe('提交按钮被底部小黑条挡住')
  expect(record.target.selector).toBe('form > button.primary')

  const { call, close } = await connectMcp(dir, { stateDir: dir })
  onTestFinished(close)
  const payload = (await call('get_mobile_feedback')).json()
  expect(payload.unresolved).toBe(1)
  expect(payload.items[0].note).toBe('提交按钮被底部小黑条挡住')
  const reused = await call('start_preview', { url: 'http://127.0.0.1:' + upstreamPort })
  expect(reused.structuredContent).toMatchObject({ owned: false, port: state.port })
  expect((await call('stop_preview')).json().stopped).toBe(false)
  expect((await fetch(health.url)).ok).toBe(true)
})

it('merges concurrent starts, isolates projects, closes WebSockets and stops on EOF', async ({ onTestFinished }) => {
  const one = tempProject()
  const two = tempProject()
  const url = 'http://127.0.0.1:' + (await fixture.ready).port
  const { client, call, close } = await connectMcp(one)
  onTestFinished(close)
  expect(client.getServerVersion()?.name).toBe('mobile-review')
  const start = (projectDir: string) => call('start_preview', { projectDir, url })
  const [a, b, c] = await Promise.all([start(one), start(one), start(two)])
  expect(a.structuredContent).toMatchObject({ owned: true })
  expect(b.structuredContent).toEqual(a.structuredContent)
  expect(c.structuredContent?.port).not.toBe(a.structuredContent?.port)
  const local = String(a.structuredContent?.local)
  const second = String(c.structuredContent?.local)
  expect((await fetch(local)).ok).toBe(true)
  const conflict = await call('start_preview', { projectDir: one, url: url + '/other' })
  expect(conflict.isError).toBe(true)
  expect(conflict.text).toContain('已绑定')
  const ws = new WebSocket(new URL('/hmr', local.replace('http:', 'ws:')))
  await new Promise<void>((resolve, reject) => { ws.onopen = () => resolve(); ws.onerror = reject })
  const closed = new Promise<void>((resolve) => { ws.onclose = () => resolve() })
  const stop = async () => (await call('stop_preview', { projectDir: one })).json().stopped
  expect(await stop()).toBe(true)
  await closed
  expect(await stop()).toBe(false)
  expect((await fetch(second)).ok).toBe(true)
  await close()
  await expect(fetch(second)).rejects.toThrow()
  expect((await fetch(url)).ok).toBe(true)
})

it('returns an actionable error for an offline project and does not create a session', async ({ onTestFinished }) => {
  const projectDir = tempProject()
  const offline = startDevServer(0)
  const { port } = await offline.ready
  await offline.close()
  const { call, close } = await connectMcp(projectDir)
  onTestFinished(close)
  const result = await call('start_preview', { projectDir, url: 'http://127.0.0.1:' + port })
  expect(result.isError).toBe(true)
  expect(result.text).toContain('无法连接')
  expect(existsSync(join(projectDir, '.mobile-review'))).toBe(false)
})

it('shares a single running preview across two MCP processes without transferring ownership', async ({ onTestFinished }) => {
  const projectDir = tempProject()
  const args = { projectDir, url: 'http://127.0.0.1:' + (await fixture.ready).port }
  const clients = await Promise.all([connectMcp(projectDir), connectMcp(projectDir)])
  for (const client of clients) onTestFinished(client.close)
  const results = await Promise.all(clients.map((client) => client.call('start_preview', args)))
  const [a, b] = results
  expect(a?.structuredContent?.port).toBe(b?.structuredContent?.port)
  expect(results.map((result) => result.structuredContent?.owned).sort()).toEqual([false, true])
  const guest = clients[results.findIndex((r) => !r.structuredContent?.owned)]!
  expect((await guest.call('stop_preview', { projectDir })).json()).toEqual({ stopped: false })
  expect((await fetch(String(a?.structuredContent?.local))).ok).toBe(true)
})
