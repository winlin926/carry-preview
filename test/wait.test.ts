import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { FeedbackRecord } from '../src/types.js'
import { connectMcp } from './fixtures/client.js'
import { tempProject } from './helpers.js'

function setup() {
  const dir = tempProject()
  const stateDir = join(dir, '.mobile-review')
  mkdirSync(stateDir, { recursive: true })
  writeFileSync(
    join(stateDir, 'state.json'),
    JSON.stringify({ v: 1, port: 5199, upstream: 5173, token: 't', startedAt: Date.now(), pid: 1, urls: { local: '', lan: [] } }),
  )
  return { dir, stateDir }
}

function record(id: string, extra: Partial<FeedbackRecord> = {}): FeedbackRecord {
  return {
    type: 'feedback',
    id,
    at: Date.now(),
    url: 'http://phone/checkout',
    note: 'note ' + id,
    target: { selector: '#submit', tag: 'button', classes: ['primary'], text: '提交', outerHTML: '<button>提交</button>' },
    rect: { x: 10, y: 700, w: 340, h: 44 },
    viewport: { w: 390, h: 844, dpr: 3, safeArea: { t: 0, r: 0, b: 34, l: 0 }, viewportFit: true },
    console: [],
    network: [],
    ua: 'iPhone',
    ...extra,
  }
}

function append(stateDir: string, item: FeedbackRecord): void {
  appendFileSync(join(stateDir, 'events.jsonl'), JSON.stringify(item) + '\n')
}

it('returns pending notes first, then waits for new ones, batches and attaches screenshots', async ({ onTestFinished }) => {
  const { dir, stateDir } = setup()
  const image = Buffer.alloc(64, 3).toString('base64')
  const image2 = Buffer.alloc(32, 5).toString('base64')
  append(stateDir, record('a', { screenshot: { mime: 'image/jpeg', data: image } }))
  const { call, close } = await connectMcp(dir, { stateDir, standalone: true })
  onTestFinished(close)

  const first = await call('wait_for_feedback', { timeoutSeconds: 2, batchWindowSeconds: 0.1 })
  const firstJson = first.json()
  expect(firstJson).toMatchObject({ timedOut: false, unresolved: 1, total: 1 })
  expect(firstJson.items[0]).toMatchObject({ id: 'a', note: 'note a' })
  expect(firstJson.items[0].screenshot).toEqual({ mime: 'image/jpeg', bytes: 64, imageIndex: 1 })
  expect(first.content[1]).toMatchObject({ type: 'image', mimeType: 'image/jpeg', data: image })
  expect(JSON.stringify(firstJson)).not.toContain(image)

  const timeout = Date.now()
  const second = await call('wait_for_feedback', { timeoutSeconds: 1, batchWindowSeconds: 0.1 })
  expect(Date.now() - timeout).toBeGreaterThanOrEqual(900)
  expect(second.json()).toMatchObject({ timedOut: true, items: [] })

  const waiting = call('wait_for_feedback', { timeoutSeconds: 5, batchWindowSeconds: 0.3 })
  await new Promise((resolve) => setTimeout(resolve, 150))
  append(stateDir, record('b'))
  const third = await waiting
  expect(third.json()).toMatchObject({ timedOut: false, unresolved: 2, total: 2 })
  expect(third.json().items.map((item: { id: string }) => item.id)).toEqual(['b'])

  const merged = call('wait_for_feedback', { timeoutSeconds: 5, batchWindowSeconds: 0.5 })
  await new Promise((resolve) => setTimeout(resolve, 150))
  append(stateDir, record('c'))
  await new Promise((resolve) => setTimeout(resolve, 150))
  append(stateDir, record('d', { screenshot: { mime: 'image/png', data: image2 } }))
  const fourth = await merged
  expect(fourth.json().items.map((item: { id: string }) => item.id).sort()).toEqual(['c', 'd'])
  const batchD = fourth.json().items.find((item: { id: string }) => item.id === 'd')
  expect(batchD.screenshot).toEqual({ mime: 'image/png', bytes: 32, imageIndex: 1 })
  expect(fourth.content[1]).toMatchObject({ type: 'image', mimeType: 'image/png', data: image2 })

  expect((await call('resolve_feedback', { ids: ['c'], summary: '已补底部安全区' })).json().resolved).toBe(1)
  const all = await call('get_mobile_feedback', { includeResolved: true, limit: 50 })
  expect(all.json()).toMatchObject({ unresolved: 3, total: 4 })
  const allItems = all.json().items as Array<{ id: string; screenshot?: { imageIndex: number } }>
  expect(allItems.find((item) => item.id === 'd')?.screenshot?.imageIndex).toBe(1)
  expect(allItems.find((item) => item.id === 'a')?.screenshot?.imageIndex).toBe(2)
  expect(allItems.find((item) => item.id === 'b')?.screenshot).toBeUndefined()
  expect(allItems.find((item) => item.id === 'c')?.screenshot).toBeUndefined()
  const images = all.content.filter((block: { type: string }) => block.type === 'image')
  expect(images).toHaveLength(2)
  expect(images[0]).toMatchObject({ mimeType: 'image/png', data: image2 })
  expect(images[1]).toMatchObject({ mimeType: 'image/jpeg', data: image })
  const afterResolve = await call('wait_for_feedback', { timeoutSeconds: 1, batchWindowSeconds: 0.1 })
  expect(afterResolve.json()).toMatchObject({ timedOut: true, items: [] })
})
