import { binary, foreground, type Tunnel } from './process.js'

export function cloudflare(port: number, signal: AbortSignal): Promise<Tunnel> {
  const args = ['tunnel', '--no-autoupdate', '--protocol', 'http2', '--url', 'http://127.0.0.1:' + port]
  return foreground(binary('cloudflared'), args, /https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i, signal)
}
