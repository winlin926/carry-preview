import type { NetworkInterfaceInfo } from 'node:os'
import { expect, it } from 'vitest'
import { lanAddresses } from '../src/tunnel/lan.js'
import { connection, renderQrPage } from '../src/qr.js'
import { availablePort } from '../src/tunnel/tailscale.js'
import type { StateFile } from '../src/types.js'

function ipv4(address: string): NetworkInterfaceInfo {
  return { address, netmask: '255.255.255.0', family: 'IPv4', mac: '00:00:00:00:00:00', internal: false, cidr: null }
}

it('filters virtual and link-local interfaces and prioritizes Wi-Fi and Ethernet', () => {
  const interfaces = {
    'Adapter 3': [ipv4('192.168.2.30')],
    'Wi-Fi': [ipv4('192.168.1.10')],
    'VMware Network Adapter VMnet8': [ipv4('192.168.56.1')],
    'vEthernet (WSL)': [ipv4('172.29.0.1')],
    'vEthernet (Default Switch)': [ipv4('172.28.0.1')],
    'Docker Desktop': [ipv4('192.168.65.1')],
    Tailscale: [ipv4('100.80.0.2')],
    'Ethernet 2': [ipv4('169.254.2.10'), ipv4('192.168.1.20')],
    'VPN Adapter': [ipv4('192.168.1.90')],
  }

  expect(lanAddresses(interfaces)).toEqual(['192.168.1.10', '192.168.1.20', '192.168.2.30'])
})

it('excludes the full CGNAT range even on renamed interfaces', () => {
  expect(lanAddresses({
    Ethernet: [ipv4('100.63.255.254'), ipv4('100.64.0.1'), ipv4('100.127.255.254'), ipv4('100.128.0.1')],
  })).toEqual(['100.63.255.254', '100.128.0.1'])
})

it('prefers verified public addresses and never offers a loopback QR', () => {
  const state: Pick<StateFile, 'port' | 'urls'> = { port: 5180, urls: { local: 'http://127.0.0.1:5180', lan: [] } }
  expect(connection(state).url).toBeUndefined()
  state.urls.lan.push('http://192.168.1.2:5180')
  expect(connection(state).url).toBe(state.urls.lan[0])
  state.urls.public = 'https://preview.trycloudflare.com'
  expect(connection(state).url).toBe(state.urls.public)
})

it('leaves existing foreground and persistent Funnel ports alone', () => {
  const config = { TCP: { 443: {} }, Foreground: { a: { TCP: { 8443: {} } } } }
  expect(availablePort(config)).toBe(10000)
  expect(() => availablePort({ ...config, TCP: { 443: {}, 10000: {} } })).toThrow('使用中')
})

it('keeps a same-network request on LAN when reusing a running public preview', async () => {
  const state: StateFile = {
    v: 1, port: 5180, upstream: 5173, token: 'test', startedAt: 1, pid: 1,
    urls: { local: 'http://127.0.0.1:5180/', lan: ['http://192.168.1.2:5180/'], public: 'https://preview.example/' },
  }
  const result = connection(state, 'off')
  expect(result.url).toBe(state.urls.lan[0])
  expect(result.warning).toContain('公网通道仍在运行')
  const page = await renderQrPage('同网示例', state, new URL(result.qrPage).searchParams.get('lan') === '1')
  expect(page).toContain(state.urls.lan[0])
  expect(page).not.toContain(state.urls.public)
  state.urls.lan = []
  expect(connection(state, 'off').url).toBeUndefined()
  expect(connection(state, 'auto').url).toBe(state.urls.public)
})
