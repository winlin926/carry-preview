import { beforeEach, expect, it, vi } from 'vitest'
import { request } from 'undici'
import { cloudflare } from '../src/tunnel/cloudflare.js'
import { openPublic } from '../src/tunnel/index.js'
import { foreground } from '../src/tunnel/process.js'

const { destroy, stop } = vi.hoisted(() => ({ destroy: vi.fn(), stop: vi.fn() }))
vi.mock('undici', () => ({ EnvHttpProxyAgent: class { destroy = destroy }, request: vi.fn() }))
vi.mock('../src/tunnel/cloudflare.js', () => ({ cloudflare: vi.fn() }))

const options = { port: 5181, token: 'session-token', choice: 'cloudflare' as const, log() {} }
const url = 'https://preview.trycloudflare.com'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(cloudflare).mockResolvedValue({ url, stop, exited: new AbortController().signal })
})

it('only returns a verified public URL', async () => {
  vi.mocked(request).mockResolvedValue({ statusCode: 200, body: { json: async () => ({ ok: true, port: 5181 }) } } as never)
  expect((await openPublic({ ...options, signal: new AbortController().signal })).url).toBe(url)
  expect(request).toHaveBeenCalledWith(url + '/_mobile_review_/health', expect.objectContaining({
    headers: { 'x-mobile-review-token': 'session-token' },
  }))
  expect(destroy).toHaveBeenCalledOnce()
  expect(stop).not.toHaveBeenCalled()
})

it('rejects another listener and reaps the process when verification is cancelled', async () => {
  const controller = new AbortController()
  vi.mocked(request).mockResolvedValue({ statusCode: 200, body: { json: async () => ({ ok: true, port: 5180 }) } } as never)
  const opening = openPublic({ ...options, signal: controller.signal })
  await vi.waitFor(() => expect(request).toHaveBeenCalled())
  controller.abort()
  await expect(opening).rejects.toThrow()
  expect(stop).toHaveBeenCalledOnce()
  expect(destroy).toHaveBeenCalledOnce()
})

it('stops only the foreground process, even during startup', async () => {
  const controller = new AbortController()
  const args = ['-e', 'console.log("ready");setInterval(()=>{}, 10000)']
  const running = await foreground(process.execPath, args, /ready/, controller.signal)
  const starting = foreground(process.execPath, args, /missing/, controller.signal)
  controller.abort()
  await expect(starting).rejects.toThrow()
  expect(running.exited.aborted).toBe(false)
  await Promise.all([running.stop(), running.stop()])
  expect(running.exited.aborted).toBe(true)
})
