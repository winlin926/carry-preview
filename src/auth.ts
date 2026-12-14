import { randomBytes } from 'node:crypto'
import type { IncomingMessage } from 'node:http'

function cookieName(port: number): string {
  return 'mobile_review_' + port
}

export const TOKEN_HEADER = 'x-mobile-review-token'

export function createToken(): string {
  return randomBytes(18).toString('base64url')
}

export function isLoopback(address: string | undefined): boolean {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

export function hostnameOf(req: IncomingMessage): string {
  const host = String(req.headers.host ?? '').trim().toLowerCase()
  if (host.startsWith('[')) {
    const end = host.indexOf(']')
    return end > 0 ? host.slice(1, end) : host
  }
  const at = host.lastIndexOf(':')
  return at > 0 ? host.slice(0, at) : host
}

// Both tunnel clients can connect from loopback. Check the destination host as well.
export function isDirect(req: IncomingMessage, localHosts: Set<string>): boolean {
  return isLoopback(req.socket.remoteAddress) && localHosts.has(hostnameOf(req)) &&
    !['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'cf-ray'].some((key) => key in req.headers)
}

export function presentedToken(req: IncomingMessage): string | undefined {
  const header = req.headers[TOKEN_HEADER]
  if (typeof header === 'string' && header) return header
  const name = cookieName(req.socket.localPort!)
  const cookie = String(req.headers.cookie ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(name + '='))
  if (cookie) return cookie.slice(name.length + 1)
  return undefined
}

export function cookieHeader(port: number, token: string, secure: boolean): string {
  return cookieName(port) + '=' + token + '; Path=/; HttpOnly; SameSite=Lax' + (secure ? '; Secure' : '')
}

export function stripPreviewHeaders(req: IncomingMessage): void {
  delete req.headers[TOKEN_HEADER]
  const cookies = req.headers.cookie?.split(';').map((part) => part.trim())
    .filter((part) => !/^mobile_review_\d+=/.test(part)).join('; ')
  if (cookies) req.headers.cookie = cookies
  else delete req.headers.cookie
}
