import type { NetworkInterfaceInfo } from 'node:os'
import { expect, it } from 'vitest'
import { lanAddresses, qrAddress } from '../src/tunnel.js'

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

it('uses the public URL for the QR code when a tunnel is available', () => {
  expect(qrAddress('https://preview.trycloudflare.com/?k=token', ['http://192.168.1.2:5180/?k=token'], 'http://127.0.0.1'))
    .toBe('https://preview.trycloudflare.com/?k=token')
})

it('falls back to the first LAN URL and then localhost', () => {
  expect(qrAddress(undefined, ['http://192.168.1.2:5180/?k=token'], 'http://127.0.0.1')).toBe(
    'http://192.168.1.2:5180/?k=token',
  )
  expect(qrAddress(undefined, [], 'http://127.0.0.1')).toBe('http://127.0.0.1')
})
