import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { connectMcp } from './fixtures/client.js'
import { tempProject } from './helpers.js'

function writeState(dir: string, port = 5199): void {
  const stateDir = join(dir, '.mobile-review')
  mkdirSync(stateDir, { recursive: true })
  writeFileSync(
    join(stateDir, 'state.json'),
    JSON.stringify({ v: 1, port, upstream: 5173, token: 't', startedAt: Date.now(), pid: 1, urls: { local: '', lan: [] } }),
  )
}

function writeFeedback(dir: string): void {
  writeFileSync(
    join(dir, '.mobile-review', 'events.jsonl'),
    JSON.stringify({
      type: 'feedback',
      id: 'abc',
      at: 1,
      url: 'http://phone/checkout',
      note: '提交按钮被底部小黑条挡住',
      target: { selector: 'form > button.primary', tag: 'button', classes: ['primary'], text: '提交', outerHTML: '<button class="primary">提交</button>' },
      rect: { x: 10, y: 700, w: 340, h: 44 },
      viewport: {
        w: 390,
        h: 844,
        dpr: 3,
        safeArea: { t: 0, r: 0, b: 34, l: 0 },
        viewportFit: true,
        visual: { w: 390, h: 500, offsetTop: 0, scale: 1 },
      },
      console: [{ level: 'error', text: 'TypeError: x is undefined', at: 1 }],
      network: [{ method: 'POST', url: '/api/checkout', status: 500, ok: false, ms: 120 }],
      ua: 'iPhone',
    }) + '\n',
  )
}

it('serves both MCP entry points, reads legacy state late and resolves only real IDs', async ({ onTestFinished }) => {
  const dir = tempProject()
  const { client, call, close } = await connectMcp(dir, { stateDir: join(dir, '.mobile-review'), standalone: true })
  onTestFinished(close)
  expect(client.getServerVersion()?.name).toBe('mobile-review')
  expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual([
    'get_mobile_feedback', 'resolve_feedback', 'start_preview', 'stop_preview', 'wait_for_feedback',
  ])
  const empty = await call('get_mobile_feedback')
  expect(empty.text).toContain('mobile-review <port>')
  expect(empty.text).toContain('MOBILE_REVIEW_DIR')
  writeState(dir)
  writeFeedback(dir)
  const payload = (await call('get_mobile_feedback')).json()
  expect(payload.unresolved).toBe(1)
  expect(payload.port).toBe(5199)
  expect(payload.items[0].target.selector).toBe('form > button.primary')
  expect(payload.items[0].viewport.safeArea.b).toBe(34)
  expect(payload.items[0].viewport.visual.h).toBe(500)
  const other = tempProject()
  expect((await call('get_mobile_feedback', { projectDir: other })).text).toContain('start_preview')
  const ids = ['abc', 'abc', 'unknown']
  expect((await call('resolve_feedback', { ids, summary: '已补底部安全区' })).json().resolved).toBe(1)
  expect((await call('resolve_feedback', { ids })).json().resolved).toBe(0)
  expect((await call('get_mobile_feedback', { includeResolved: true })).json()).toMatchObject({ unresolved: 0, total: 1 })
  const ack = readFileSync(join(dir, '.mobile-review', 'events.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line))
    .find((record) => record.type === 'ack')
  expect(ack).toMatchObject({ id: 'abc', by: 'mcp', summary: '已补底部安全区' })
})
