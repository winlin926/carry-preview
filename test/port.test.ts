import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { cli, startCli, tempProject } from './helpers.js'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { startDevServer } from './fixtures/dev-server.mjs'

const fixture = startDevServer(0)
const blocker = createServer((_req, res) => res.end('busy'))

afterAll(async () => {
  await fixture.close()
  if (blocker.listening) await new Promise((resolve) => blocker.close(() => resolve(undefined)))
})

/** Occupy 5180 when it is free; an existing listener already provides the conflict. */
beforeAll(async () => {
  await new Promise<void>((resolve, reject) => {
    blocker.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') resolve()
      else reject(error)
    })
    blocker.listen(5180, '0.0.0.0', resolve)
  })
})

it('falls back to a system port when the default 5180 is busy', async () => {
  const { port: upstreamPort } = await fixture.ready
  const dir = tempProject()
  startCli(dir, upstreamPort)
  const statePath = join(dir, 'state.json')
  await vi.waitFor(() => expect(existsSync(statePath)).toBe(true), { timeout: 10_000 })
  const state = JSON.parse(readFileSync(statePath, 'utf8')) as { port: number }
  expect(state.port).not.toBe(5180)
  const health = await fetch('http://127.0.0.1:' + state.port + '/_mobile_review_/health')
  expect(health.ok).toBe(true)
  expect((await health.json()).port).toBe(state.port)
})

async function expectFailure(args: readonly string[], message: string) {
  const cwd = tempProject()
  await expect(promisify(execFile)(process.execPath, [cli, ...args], {
    cwd, timeout: 5000, windowsHide: true,
  })).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining(message) })
  expect(existsSync(join(cwd, '.mobile-review', 'state.json'))).toBe(false)
}

it('fails clearly when an explicit port is busy', async () => {
  const { port } = await fixture.ready
  await expectFailure([String(port), '--listen', '5180', '--tunnel', 'off'], '已被占用')
})

it.each([
  [['5173', '--listen', '70000'], '监听端口必须在 0 到 65535 之间'],
  [['5173', '--dir'], '--dir'],
  [['5173', '--upstream'], '--upstream'],
  [['5173', '5174'], '需要一个上游端口'],
  [['5173', '--upstream', 'http://localhost'], '--upstream'],
] as const)('rejects invalid arguments %j', (args, message) => expectFailure(args, message))

it('checks the upstream before starting a manual preview', async () => {
  const offline = startDevServer()
  const { port } = await offline.ready
  await offline.close()
  await expectFailure([String(port), '--tunnel', 'off'], '请先启动本地开发服务')
})
