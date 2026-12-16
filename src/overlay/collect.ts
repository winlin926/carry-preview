import type { ConsoleEntry, NetworkEntry } from '../types.js'
import { COLLECT_LIMIT } from '../limits.js'

/** Our own endpoints; watching them would report our own upload failures as page errors. */
const RESERVED_PATH = '/_mobile_review_/'

export interface Collector {
  console: () => ConsoleEntry[]
  network: () => NetworkEntry[]
}

function push<T>(list: T[], item: T): void {
  list.push(item)
  if (list.length > COLLECT_LIMIT) list.shift()
}

function describe(value: unknown): string {
  if (value instanceof Error) return value.stack ?? value.message
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

interface XhrMeta {
  method: string
  url: string
  started: number
}

export function installCollectors(win: Window & typeof globalThis): Collector {
  const consoleEntries: ConsoleEntry[] = []
  const networkEntries: NetworkEntry[] = []
  const record = (level: string, values: unknown[]): void => {
    push(consoleEntries, { level, text: values.map(describe).join(' ').slice(0, 500), at: Date.now() })
  }

  const native = win.console
  for (const level of ['error', 'warn'] as const) {
    const original = native[level].bind(native)
    native[level] = (...values: unknown[]) => {
      record(level, values)
      original(...values)
    }
  }
  win.addEventListener('error', (event) => record('error', [(event as ErrorEvent).message]))
  win.addEventListener('unhandledrejection', (event) =>
    record('error', ['unhandled', (event as PromiseRejectionEvent).reason]),
  )

  const nativeFetch = win.fetch.bind(win)
  win.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const started = Date.now()
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.includes(RESERVED_PATH)) return nativeFetch(input, init)
    try {
      const response = await nativeFetch(input, init)
      if (!response.ok) {
        push(networkEntries, {
          method,
          url: url.slice(0, 400),
          status: response.status,
          ok: false,
          ms: Date.now() - started,
        })
      }
      return response
    } catch (error) {
      push(networkEntries, { method, url: url.slice(0, 400), status: 0, ok: false, ms: Date.now() - started })
      throw error
    }
  }

  const Xhr = win.XMLHttpRequest
  if (Xhr) {
    const meta = new WeakMap<XMLHttpRequest, XhrMeta>()
    const { open, send } = Xhr.prototype
    Xhr.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...args: unknown[]) {
      Reflect.apply(open, this, [method, url, ...args])
      if (!meta.has(this)) {
        this.addEventListener('loadend', () => {
          const entry = meta.get(this)!
          if (entry.url.includes(RESERVED_PATH) || (this.status > 0 && this.status < 400)) return
          push(networkEntries, {
            method: entry.method, url: entry.url.slice(0, 400), status: this.status,
            ok: false, ms: Date.now() - entry.started,
          })
        })
      }
      meta.set(this, { method, url: String(url), started: 0 })
    }
    Xhr.prototype.send = function (body) {
      const entry = meta.get(this)
      if (entry) entry.started = Date.now()
      send.call(this, body)
    }
  }

  return { console: () => [...consoleEntries], network: () => [...networkEntries] }
}
