import type { IncomingMessage } from 'node:http'
import { expect, it } from 'vitest'
import { hostnameOf } from '../src/auth.js'

function host(value: string): IncomingMessage {
  return { headers: { host: value } } as unknown as IncomingMessage
}

it('parses IPv4, IPv6 and bare IPv6 Host headers', () => {
  expect(hostnameOf(host('localhost:3000'))).toBe('localhost')
  expect(hostnameOf(host('127.0.0.1'))).toBe('127.0.0.1')
  expect(hostnameOf(host('[::1]:5180'))).toBe('::1')
  expect(hostnameOf(host('[::1]'))).toBe('::1')
  expect(hostnameOf(host('Example.COM:80'))).toBe('example.com')
})
