import { setTimeout as sleep } from 'node:timers/promises'
import { EnvHttpProxyAgent, request } from 'undici'
import { TOKEN_HEADER } from '../auth.js'
import { cloudflare } from './cloudflare.js'
import { tailscale } from './tailscale.js'
import type { Tunnel } from './process.js'

export type TunnelChoice = 'off' | 'auto' | 'tailscale' | 'cloudflare'

interface Options {
  port: number
  token: string
  choice: Exclude<TunnelChoice, 'off'>
  signal: AbortSignal
  log: (message: string) => void
}

export async function verifyPublic(url: string, port: number, token: string, signal: AbortSignal): Promise<void> {
  const dispatcher = new EnvHttpProxyAgent()
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(12_000)])
  try {
    // DNS for a new tunnel can take a few seconds to propagate.
    while (!deadline.aborted) {
      try {
        const response = await request(url + '/_mobile_review_/health', {
          dispatcher, headers: { [TOKEN_HEADER]: token },
          signal: AbortSignal.any([deadline, AbortSignal.timeout(2500)]),
        })
        const health = await response.body.json() as { ok?: boolean; port?: number }
        if (response.statusCode === 200 && health.ok && health.port === port) return
      } catch {
        signal.throwIfAborted()
      }
      await sleep(750, undefined, { signal: deadline }).catch(() => {})
    }
    signal.throwIfAborted()
    throw new Error('公网入口在 12 秒内未能连到本机预览。')
  } finally {
    await dispatcher.destroy()
  }
}

export async function openPublic({ port, token, choice, log, signal }: Options): Promise<Tunnel> {
  const providers = { tailscale, cloudflare }
  const choices = choice === 'auto' ? (['tailscale', 'cloudflare'] as const) : [choice]
  const failures: string[] = []
  for (const name of choices) {
    signal.throwIfAborted()
    let tunnel: Tunnel | undefined
    try {
      log('正在启动 ' + name + ' 并验证公网入口…')
      tunnel = await providers[name](port, signal)
      const active = AbortSignal.any([signal, tunnel.exited])
      await verifyPublic(tunnel.url, port, token, active)
      active.throwIfAborted()
      return tunnel
    } catch (error) {
      await tunnel?.stop()
      signal.throwIfAborted()
      const reason = (error as NodeJS.ErrnoException).code === 'ENOENT' ? '未安装' : (error as Error).message
      failures.push(name + ' ' + reason)
    }
  }
  throw new Error(failures.join('。'))
}
