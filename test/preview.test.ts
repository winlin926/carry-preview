import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { localService, Previews } from '../src/preview.js'
import { tempProject } from './helpers.js'
import { startDevServer } from './fixtures/dev-server.mjs'

const dev = startDevServer(0)
afterAll(() => dev.close())

async function options() {
  return {
    dir: join(tempProject(), '.mobile-review'), upstream: localService('http://127.0.0.1:' + (await dev.ready).port),
    tunnel: 'off' as const, listenPort: 0, log() {},
  }
}

it('releases a cancelled startup and allows an immediate restart', async ({ onTestFinished }) => {
  const previews = new Previews()
  onTestFinished(() => previews.close())
  const controller = new AbortController()
  const project = await options()
  const starting = previews.start(project, controller.signal)
  controller.abort()
  const retry = previews.start(project)
  await expect(starting).rejects.toThrow()
  const state = await retry
  expect(existsSync(join(project.dir, 'starting'))).toBe(false)
  expect(state.port).toBeGreaterThan(0)
  await Promise.all([previews.close(), previews.close()])
  await expect(fetch(state.urls.local)).rejects.toThrow()
})

it('cancels a pending reuse check when stopping a running preview', async ({ onTestFinished }) => {
  const previews = new Previews()
  onTestFinished(() => previews.close())
  const project = await options()
  await previews.start(project)
  const reusing = previews.start(project)
  const closed = previews.stop(project.dir)
  await expect(reusing).rejects.toMatchObject({ name: 'AbortError' })
  expect(await closed).toBe(true)
  expect((await previews.start(project)).port).toBeGreaterThan(0)
})

it('keeps a concurrent caller alive when another cancels', async ({ onTestFinished }) => {
  const previews = new Previews()
  onTestFinished(() => previews.close())
  const controller = new AbortController()
  const project = await options()
  const cancelled = previews.start(project, controller.signal)
  const started = previews.start(project)
  controller.abort()
  await expect(cancelled).rejects.toThrow()
  const state = await started
  expect((await previews.start(project)).port).toBe(state.port)
  expect(readFileSync(join(project.dir, 'events.jsonl'), 'utf8').trim().split('\n')).toHaveLength(1)
  expect(await previews.stop(project.dir)).toBe(true)
})

it('accepts only local HTTP development addresses through MCP', () => {
  for (const input of ['http://example.org/', 'http://user@localhost/', 'https://localhost/', 'file:///tmp/', 'http://localhost:0']) {
    expect(() => localService(input)).toThrow()
  }
  expect(localService('http://[::1]:3000/app/').pathname).toBe('/app/')
})
