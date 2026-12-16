import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { cookieHeader, isDirect, presentedToken, stripPreviewHeaders } from './auth.js'
import { CAPTURE_PATH, OVERLAY_PATH, RESERVED_PREFIX } from './inject.js'
import { forward } from './proxy.js'
import { upgrade } from './ws.js'
import { watchEvents, type Store } from './store.js'
import { feedbackFrom, requestIdOf } from './feedback.js'
import { QR_PATH } from './qr.js'
import type { RectInfo } from './types.js'

const BODY_LIMIT = 256 * 1024
const FEEDBACK_PATH = '/_mobile_review_/feedback'
const EVENTS_PATH = '/_mobile_review_/events'
const KEEPALIVE_MS = 20_000

export interface ServerOptions {
  upstreamPort: number
  upstreamHost?: string
  startedAt?: number
  qrPage?: (lanOnly: boolean) => Promise<string>
  token: string
  store: Store
  overlayScript: string
  captureScript: string
  version: string
  localHosts: Set<string>
  log: (message: string) => void
}

interface CompactFeedback {
  id: string
  path: string
  at: number
  note: string
  selector: string
  rect: RectInfo
  resolved: boolean
  resolvedAt?: number
  summary?: string
}

/** Phone-safe projection: no screenshots or full HTML, just what pins and status need. */
function compactFeedback(store: Store): CompactFeedback[] {
  const { items, acks } = store.snapshot()
  return items.map((item) => {
    let path = ''
    try {
      path = new URL(item.url, 'http://mobile-review.local').pathname
    } catch {}
    const ack = acks.get(item.id)
    return {
      id: item.id,
      path,
      at: item.at,
      note: item.note,
      selector: item.target.selector,
      rect: item.rect,
      resolved: !!ack,
      ...(ack ? { resolvedAt: ack.at } : {}),
      ...(ack?.summary ? { summary: ack.summary } : {}),
    }
  })
}

function json(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}

async function receiveFeedback(
  req: IncomingMessage,
  res: ServerResponse,
  options: ServerOptions,
  receipts: Map<string, string>,
): Promise<void> {
  const origin = req.headers.origin
  if (origin !== undefined) {
    const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0]?.trim().toLowerCase() === 'https' ? 'https' : 'http'
    if (origin !== proto + '://' + (req.headers.host ?? '')) return json(res, 403, { error: 'cross-origin request' })
  }
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > BODY_LIMIT) {
      req.resume()
      return json(res, 413, { error: 'too large' })
    }
    chunks.push(chunk)
  }
  let raw: unknown
  try {
    raw = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return json(res, 400, { error: 'invalid json' })
  }
  const key = requestIdOf(raw)
  if (key && receipts.has(key)) return json(res, 200, { id: receipts.get(key) })
  const record = feedbackFrom(raw)
  if (!record) return json(res, 400, { error: 'missing target selector' })
  options.store.append(record)
  // A mobile connection can drop after the append but before the response arrives.
  if (key) {
    receipts.set(key, record.id)
    if (receipts.size > 256) receipts.delete(receipts.keys().next().value!)
  }
  options.log('收到手机批注 ' + record.id + ' · ' + record.target.selector)
  json(res, 200, { id: record.id })
}

function deny(res: ServerResponse): void {
  res.writeHead(401, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
  res.end(
    '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<body style="font:16px/1.6 -apple-system,system-ui,sans-serif;padding:32px">' +
      '<h1 style="font-size:18px">链接已失效</h1><p>请回到电脑终端，用最新的二维码重新打开。</p></body>',
  )
}

function requestUrl(req: IncomingMessage): URL | undefined {
  try {
    return new URL(req.url ?? '/', 'http://mobile-review.local')
  } catch {
    return undefined
  }
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1'])

export function createMobileReviewServer(options: ServerOptions) {
  const sockets = new Set<Socket>()
  const receipts = new Map<string, string>()
  const streams = new Set<ServerResponse>()
  const snapshot = () => 'event: update\ndata: ' + JSON.stringify({ items: compactFeedback(options.store) }) + '\n\n'
  const broadcast = () => {
    if (streams.size === 0) return
    const payload = snapshot()
    for (const stream of streams) {
      try {
        stream.write(payload)
      } catch {}
    }
  }
  const stopWatching = watchEvents(options.store.dir, broadcast)
  const keepAlive = setInterval(() => {
    for (const stream of streams) {
      try {
        stream.write(': ping\n\n')
      } catch {}
    }
  }, KEEPALIVE_MS)
  keepAlive.unref?.()
  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      options.log(String(error))
      if (!res.headersSent) json(res, 500, { error: 'preview unavailable' })
      else res.destroy()
    })
  })

  function openEvents(req: IncomingMessage, res: ServerResponse): void {
    req.socket.setNoDelay(true)
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    })
    res.write(snapshot())
    streams.add(res)
    const cleanup = () => {
      streams.delete(res)
    }
    res.on('close', cleanup)
    req.on('close', cleanup)
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = requestUrl(req)
    if (!url) return json(res, 400, { error: 'invalid URL' })
    if (url.pathname === QR_PATH) {
      if (!isDirect(req, LOOPBACK) || !options.qrPage) return deny(res)
      const html = await options.qrPage(url.searchParams.get('lan') === '1')
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
        'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
      })
      res.end(html)
      return
    }
    const port = req.socket.localPort!
    if (url.searchParams.get('k') === options.token) {
      url.searchParams.delete('k')
      res.writeHead(302, {
        location: url.pathname.replace(/^\/+/, '/') + url.search,
        'set-cookie': cookieHeader(port, options.token, req.headers['x-forwarded-proto'] === 'https'),
        'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
      })
      res.end()
      return
    }
    if (!isDirect(req, options.localHosts) && presentedToken(req) !== options.token) return deny(res)
    if (url.pathname === OVERLAY_PATH) {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
      res.end(options.overlayScript)
      return
    }
    if (url.pathname === CAPTURE_PATH) {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
      res.end(options.captureScript)
      return
    }
    if (url.pathname === '/_mobile_review_/health') {
      return json(res, 200, { ok: true, version: options.version, startedAt: options.startedAt, upstream: options.upstreamPort, port })
    }
    if (url.pathname === FEEDBACK_PATH) {
      if (req.method === 'POST') return receiveFeedback(req, res, options, receipts)
      if (req.method === 'GET') {
        const path = url.searchParams.get('path')
        const items = compactFeedback(options.store)
        return json(res, 200, { items: path === null ? items : items.filter((item) => item.path === path) })
      }
    }
    if (url.pathname === EVENTS_PATH && req.method === 'GET') {
      openEvents(req, res)
      return
    }
    if (url.pathname.startsWith(RESERVED_PREFIX)) return json(res, 404, { error: 'not found' })
    stripPreviewHeaders(req)
    forward(req, res, options)
  }

  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
  })
  server.on('upgrade', (req, socket, head) => {
    const url = requestUrl(req)
    if (!url || url.pathname.startsWith(RESERVED_PREFIX) ||
        (!isDirect(req, options.localHosts) && presentedToken(req) !== options.token)) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
      return
    }
    stripPreviewHeaders(req)
    upgrade(req, socket, head, options)
  })

  // server.closeAllConnections() excludes upgraded WebSocket connections.
  function shutdown(): Promise<void> {
    return new Promise((resolve) => {
      stopWatching()
      clearInterval(keepAlive)
      for (const stream of streams) {
        try {
          stream.end()
        } catch {}
      }
      streams.clear()
      server.close(() => resolve())
      for (const socket of sockets) socket.destroy()
    })
  }
  return Object.assign(server, { shutdown })
}

export function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error): void => {
      server.removeListener('listening', onListening)
      reject(error)
    }
    const onListening = (): void => {
      server.removeListener('error', onError)
      const address = server.address()
      resolve(typeof address === 'object' && address ? address.port : port)
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(port, '0.0.0.0')
  })
}
