import { expect, it } from 'vitest'
import { installCollectors } from '../src/overlay/collect.js'

it('records the method from a Request when fetch has no init options', async () => {
  const win = {
    console: { error() {}, warn() {} },
    addEventListener() {},
    fetch: async () => new Response(null, { status: 500 }),
    XMLHttpRequest: undefined,
  } as unknown as Window & typeof globalThis
  const collector = installCollectors(win)

  await win.fetch(new Request('https://example.test/api/checkout', { method: 'POST' }))

  expect(collector.network()[0]?.method).toBe('POST')
})

it('records one failure per reuse of an XMLHttpRequest and ignores feedback', () => {
  class Xhr extends EventTarget {
    status = 500
    open(_method: string, _url: string) {}
    send() { this.dispatchEvent(new Event('loadend')) }
  }
  const collector = installCollectors({
    console: { error() {}, warn() {} }, addEventListener() {}, fetch, XMLHttpRequest: Xhr,
  } as unknown as Window & typeof globalThis)
  const xhr = new Xhr()
  for (const url of ['/one', '/two', '/_mobile_review_/feedback']) {
    xhr.open('GET', url)
    xhr.send()
  }
  expect(collector.network().map((request) => request.url)).toEqual(['/one', '/two'])
})
