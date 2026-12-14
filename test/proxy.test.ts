import { request } from 'node:http'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createMobileReviewServer, listen } from '../src/server.js'
import { Store } from '../src/store.js'
import { startDevServer } from './fixtures/dev-server.mjs'
import { tempProject } from './helpers.js'

interface Reply {
  status: number
  headers: Record<string, string | string[] | undefined>
  body: Buffer
}

function call(port: number, path: string, options: {
  host?: string; method?: string; cookie?: string; headers?: Record<string, string>; body?: string
} = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1', port, path, method: options.method ?? 'GET',
        headers: {
          host: options.host ?? '127.0.0.1:' + port,
          ...(options.cookie ? { cookie: options.cookie } : {}),
          ...options.headers,
          ...(options.body === undefined ? {} : { 'content-length': String(Buffer.byteLength(options.body)) }),
        },
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }))
      },
    )
    req.on('error', reject)
    req.end(options.body)
  })
}

const dev = startDevServer(0)
const logs: string[] = []
let upstreamPort = 0
let port = 0
let server: ReturnType<typeof createMobileReviewServer>

beforeAll(async () => {
  const ready = (await dev.ready) as { port: number }
  upstreamPort = ready.port
  server = createMobileReviewServer({
    upstreamPort,
    token: 'test-token',
    store: new Store(tempProject()),
    overlayScript: 'window.__mobileReviewTest = 1',
    version: '0.0.0-test',
    localHosts: new Set(['127.0.0.1', 'localhost']),
    log: (message: string) => logs.push(message),
  })
  port = await listen(server, 0)
})

afterAll(async () => {
  await server.shutdown()
  await dev.close()
})

it('injects the annotation script and a cover viewport into an HTML document', async () => {
  const reply = await call(port, '/')
  const body = reply.body.toString('utf8')
  expect(reply.status).toBe(200)
  expect(body).toContain('/_mobile_review_/overlay.js')
  expect(body).toContain('viewport-fit=cover')
  expect(reply.headers['content-encoding']).toBeUndefined()
})

it('rewrites Host to the upstream authority', async () => {
  await call(port, '/')
  const last = dev.requests.filter((item: { url: string }) => item.url === '/').at(-1) as { host: string }
  expect(last.host).toBe('127.0.0.1:' + upstreamPort)
})

it('injects after decompressing a gzip document', async () => {
  const reply = await call(port, '/gzip')
  const body = reply.body.toString('utf8')
  expect(reply.headers['content-encoding']).toBeUndefined()
  expect(body).toContain('/_mobile_review_/overlay.js')
})

it('passes binary bodies through untouched', async () => {
  const reply = await call(port, '/binary')
  expect([...reply.body]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02, 0x03])
})

it('passes upstream errors through', async () => {
  const reply = await call(port, '/api/missing')
  expect(reply.status).toBe(500)
  expect(reply.body.toString('utf8')).toContain('fixture failure')
})

it('serves the overlay script', async () => {
  const reply = await call(port, '/_mobile_review_/overlay.js')
  expect(reply.status).toBe(200)
  expect(reply.body.toString('utf8')).toContain('__mobileReviewTest')
})

it('refuses a tunnel host without the token', async () => {
  const reply = await call(port, '/', { host: 'demo.trycloudflare.com' })
  expect(reply.status).toBe(401)
})

it('accepts a tunnel host once the token is presented, then sets the cookie', async () => {
  const reply = await call(port, '/?k=test-token', { host: 'demo.trycloudflare.com' })
  expect(reply.status).toBe(302)
  expect(String(reply.headers['set-cookie'])).toContain('mobile_review_' + port + '=test-token')
})

it('replaces an expired browser cookie when a new QR link is scanned', async () => {
  const reply = await call(port, '/?k=test-token', { host: 'demo.trycloudflare.com', cookie: 'mobile_review_' + port + '=previous-session' })
  expect(reply.status).toBe(302)
  expect(String(reply.headers['set-cookie'])).toContain('mobile_review_' + port + '=test-token')
})

it('proxies a WebSocket upgrade', async () => {
  const socket = new WebSocket('ws://127.0.0.1:' + port + '/hmr')
  const message = await new Promise<string>((resolve, reject) => {
    socket.onopen = () => socket.send('ping')
    socket.onmessage = (event) => resolve(String(event.data))
    socket.onerror = () => reject(new Error('ws failed'))
    setTimeout(() => reject(new Error('ws timeout')), 5000)
  })
  socket.close()
  expect(message).toBe('echo:ping')
})

it('only asks upstream for encodings it can decode', async () => {
  await call(port, '/')
  const last = dev.requests.filter((item) => item.url === '/').at(-1)
  expect(last?.encoding).toBe('gzip, deflate, br')
  expect(String(last?.encoding)).not.toContain('zstd')
})

it('strips a strict CSP from the injected document and says so', async () => {
  logs.length = 0
  const reply = await call(port, '/csp')
  expect(reply.status).toBe(200)
  expect(reply.headers['content-security-policy']).toBeUndefined()
  expect(reply.body.toString('utf8')).toContain('/_mobile_review_/overlay.js')
  expect(logs.some((line) => line.includes('CSP'))).toBe(true)
})

it('rewrites a loopback redirect into a relative location', async () => {
  const reply = await call(port, '/redirect')
  expect(reply.status).toBe(302)
  expect(reply.headers.location).toBe('/next?x=1')
})

it('keeps browser credentials separate across ports and strips them upstream', async () => {
  const host = 'demo.trycloudflare.com'
  const other = 'mobile_review_9999=test-token'
  expect((await call(port, '/', { host, cookie: other })).status).toBe(401)
  const cookie = other + '; user=demo; mobile_review_' + port + '=test-token'
  expect((await call(port, '/', { host, cookie })).status).toBe(200)
  expect(dev.requests.at(-1)?.cookie).toBe('user=demo')
  expect((await call(port, '/_mobile_review_/qr', { host, cookie })).status).toBe(401)
})

it('rejects cross-origin feedback and accepts the page own origin', async () => {
  const body = JSON.stringify({ target: { selector: '#submit' }, note: 'x' })
  const post = (headers: Record<string, string>, host?: string, cookie?: string) => call(port, '/_mobile_review_/feedback', {
    method: 'POST', host, cookie, body, headers: { 'content-type': 'application/json', ...headers },
  })
  expect((await post({ origin: 'https://evil.example' })).status).toBe(403)
  expect((await post({ origin: 'http://127.0.0.1:' + port })).status).toBe(200)
  const tunnel = await post(
    { origin: 'https://demo.trycloudflare.com', 'x-forwarded-proto': 'https' },
    'demo.trycloudflare.com', 'mobile_review_' + port + '=test-token',
  )
  expect(tunnel.status).toBe(200)
})

it('keeps the https scheme upstream when the request arrived through an https tunnel', async () => {
  const reply = await call(port, '/', {
    host: 'demo.trycloudflare.com', cookie: 'mobile_review_' + port + '=test-token',
    headers: { 'x-forwarded-proto': 'https' },
  })
  expect(reply.status).toBe(200)
  const last = dev.requests.filter((item: { url: string }) => item.url === '/').at(-1) as { forwardedProto?: string; host?: string }
  expect(last.forwardedProto).toBe('https')
  expect(last.host).toBe('127.0.0.1:' + upstreamPort)
})
