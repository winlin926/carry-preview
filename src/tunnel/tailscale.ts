import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { binary, foreground, type Tunnel } from './process.js'

interface ServeConfig {
  TCP?: Record<string, unknown>
  Foreground?: Record<string, ServeConfig>
}

// Funnel only supports these HTTPS ports. Foreground sessions are nested in the status document.
const reserved = new Set<number>()

export function availablePort(config: ServeConfig): number {
  const sessions = [config, ...Object.values(config.Foreground ?? {})]
  const port = [443, 8443, 10000].find((p) => !reserved.has(p) && sessions.every((s) => !s.TCP?.[p]))
  if (!port) throw new Error('Tailscale Funnel 的 HTTPS 端口均在使用中。')
  return port
}

export async function tailscale(port: number, signal: AbortSignal): Promise<Tunnel> {
  const file = binary('tailscale')
  const { stdout } = await promisify(execFile)(file, ['funnel', 'status', '--json'], {
    timeout: 5000, windowsHide: true, signal,
  })
  const https = availablePort(JSON.parse(stdout) ?? {})
  reserved.add(https)
  try {
    const tunnel = await foreground(file, ['funnel', '--https=' + https, 'http://127.0.0.1:' + port],
      /https:\/\/[a-z0-9.-]+\.ts\.net(?::\d+)?(?=[/\s])/i, signal)
    tunnel.exited.addEventListener('abort', () => reserved.delete(https), { once: true })
    return tunnel
  } catch (error) {
    reserved.delete(https)
    throw error
  }
}
