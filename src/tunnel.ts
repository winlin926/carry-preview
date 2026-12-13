import { networkInterfaces } from 'node:os'
import { EnvHttpProxyAgent, request } from 'undici'
import { openQuickPublic, waitForPublicEntry } from './tunnel/quick-public.js'

const VIRTUAL_INTERFACE = /(?:tailscale|vmware|vmnet|wsl|hyper[ -]?v|docker|vethernet|default switch|veth|vbox|virtual|vpn|tap\d*|tun\d*|loopback|bridge|isatap|teredo|bluetooth|br-[a-f0-9]{6,})/i
const PREFERRED_INTERFACE = /(?:wi-?fi|wireless|wlan|ethernet|以太网|eth\d+|en\d+|local area connection)/i

function isExcludedAddress(address: string): boolean {
  const octets = address.split('.').map(Number)
  return (octets[0] === 100 && octets[1] !== undefined && octets[1] >= 64 && octets[1] <= 127) ||
    (octets[0] === 169 && octets[1] === 254)
}

/** Reachable IPv4 addresses from physical interfaces, with Wi-Fi and Ethernet listed first. */
export function lanAddresses(interfaces = networkInterfaces()): string[] {
  const found: Array<{ address: string; preferred: boolean }> = []
  for (const [name, list] of Object.entries(interfaces)) {
    if (VIRTUAL_INTERFACE.test(name)) continue
    for (const info of list ?? []) {
      if (info.family === 'IPv4' && !info.internal && !isExcludedAddress(info.address)) {
        found.push({ address: info.address, preferred: PREFERRED_INTERFACE.test(name) })
      }
    }
  }
  return found.sort((left, right) => Number(right.preferred) - Number(left.preferred)).map(({ address }) => address)
}

export function qrAddress(publicUrl: string | undefined, lanUrls: string[], localUrl: string): string {
  return publicUrl ?? lanUrls[0] ?? localUrl
}

export type TunnelChoice = 'auto' | 'tailscale' | 'cloudflare' | 'off'

export interface PublicTunnel {
  url: string
  provider: 'tailscale' | 'cloudflared'
  stop: () => Promise<void>
}

export interface PublicTunnelOptions {
  port: number
  token: string
  choice: TunnelChoice
  log: (message: string) => void
}

/** One-click public access through whichever tunnel this computer already has; never a hard failure. */
export async function openPublic(options: PublicTunnelOptions): Promise<PublicTunnel | undefined> {
  if (options.choice === 'off') return undefined
  const preferredProvider =
    options.choice === 'tailscale'
      ? ('tailscale' as const)
      : options.choice === 'cloudflare'
        ? ('cloudflared' as const)
        : undefined
  let tunnel: PublicTunnel | undefined
  try {
    const opening = await openQuickPublic({
      port: options.port,
      log: options.log,
      ...(preferredProvider ? { preferredProvider } : {}),
    })
    if (opening.reason) options.log('公网连接降级：' + opening.reason)
    tunnel = { url: opening.tunnel.url, provider: opening.provider, stop: opening.tunnel.stop }
    options.log('正在确认公网入口已连到本机…')
    const dispatcher = new EnvHttpProxyAgent()
    let ready: boolean
    try {
      ready = await waitForPublicEntry({
        timeoutMs: 12_000,
        intervalMs: 1000,
        probe: async () => {
          const response = await request(opening.tunnel.url + '/_carry_/health', {
            dispatcher,
            headers: { 'x-carry-token': options.token },
            signal: AbortSignal.timeout(2500),
            headersTimeout: 2500,
            bodyTimeout: 2500,
          })
          const health = (await response.body.json().catch(() => undefined)) as { ok?: unknown; port?: unknown } | undefined
          return response.statusCode === 200 && health?.ok === true && health.port === options.port
        },
      })
    } finally {
      await dispatcher.close()
    }
    if (!ready) throw new Error('公网入口在 12 秒内未能连接到本机服务。')
    return tunnel
  } catch (error) {
    await tunnel?.stop().catch((failure: unknown) => {
      options.log('公网通道清理失败：' + (failure instanceof Error ? failure.message : String(failure)))
    })
    const reason = error instanceof Error ? error.message : String(error)
    options.log('公网通道未开启：' + reason)
    return undefined
  }
}
