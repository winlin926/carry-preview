import { beforeEach, expect, it, vi } from 'vitest'
import { openPublic } from '../src/tunnel.js'
import { openQuickPublic, waitForPublicEntry } from '../src/tunnel/quick-public.js'
import { request } from 'undici'

const { close, stop } = vi.hoisted(() => ({ close: vi.fn(), stop: vi.fn() }))

vi.mock('undici', () => ({
  EnvHttpProxyAgent: class { close = close },
  request: vi.fn(),
}))
vi.mock('../src/tunnel/quick-public.js', () => ({
  openQuickPublic: vi.fn(),
  waitForPublicEntry: vi.fn(),
}))

beforeEach(() => {
  vi.clearAllMocks()
  stop.mockResolvedValue(undefined)
  close.mockResolvedValue(undefined)
  vi.mocked(openQuickPublic).mockResolvedValue({
    provider: 'cloudflared', tunnel: { url: 'https://preview.trycloudflare.com', stop },
  })
  vi.mocked(waitForPublicEntry).mockImplementation(async ({ probe }) => probe())
})

it('offers a public URL only after its authenticated health check matches the listener', async () => {
  vi.mocked(request).mockResolvedValue({ statusCode: 200, body: { json: async () => ({ ok: true, port: 5181 }) } } as never)
  const result = await openPublic({ port: 5181, token: 'session-token', choice: 'auto', log() {} })

  expect(result?.url).toBe('https://preview.trycloudflare.com')
  expect(request).toHaveBeenCalledWith('https://preview.trycloudflare.com/_carry_/health', expect.objectContaining({
    headers: { 'x-carry-token': 'session-token' },
  }))
  expect(close).toHaveBeenCalledOnce()
  expect(stop).not.toHaveBeenCalled()
})

it('closes an unreachable or incorrect public entry so the CLI can fall back to LAN', async () => {
  vi.mocked(request).mockResolvedValue({ statusCode: 200, body: { json: async () => ({ ok: true, port: 5180 }) } } as never)
  const result = await openPublic({ port: 5181, token: 'session-token', choice: 'auto', log() {} })

  expect(result).toBeUndefined()
  expect(stop).toHaveBeenCalledOnce()
  expect(close).toHaveBeenCalledOnce()
})

it('skips tunnel setup when public access is disabled', async () => {
  expect(await openPublic({ port: 5181, token: 'token', choice: 'off', log() {} })).toBeUndefined()
  expect(openQuickPublic).not.toHaveBeenCalled()
})
