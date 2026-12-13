import { networkInterfaces } from 'node:os'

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
