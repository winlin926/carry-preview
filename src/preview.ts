import { request } from 'node:http'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createToken } from './auth.js'
import { renderQrPage } from './qr.js'
import { createMobileReviewServer, listen } from './server.js'
import { Store } from './store.js'
import { lanAddresses } from './tunnel/lan.js'
import type { TunnelChoice } from './tunnel/index.js'
import type { Tunnel } from './tunnel/process.js'
import type { StateFile } from './types.js'
import { VERSION } from './version.js'

interface Options {
  dir: string
  upstream: URL
  tunnel: TunnelChoice
  listenPort?: number
  log: (message: string) => void
}

interface Preview {
  state: StateFile
  close?: () => Promise<void>
}

export function localService(input: string): URL {
  const url = new URL(input)
  if (url.protocol !== 'http:' || url.username || url.password || url.port === '0' ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.searchParams.has('k')) {
    throw new Error('请传入本机 HTTP 开发服务地址，例如 http://127.0.0.1:5173/ 。参数 k 用于预览连接。')
  }
  return url
}

function checkUpstream(url: URL, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const probe = request(url, {
      method: 'HEAD', signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
    }, (response) => {
      response.resume()
      resolve()
    })
    probe.on('error', () => reject(signal.reason ?? new Error('无法连接 ' + url.origin + '，请先启动本地开发服务并检查地址。')))
    probe.end()
  })
}

function service(state: StateFile): URL {
  return new URL('http://' + (state.upstreamHost ?? '127.0.0.1') + ':' + state.upstream + (state.path ?? '/'))
}

async function healthy(state: StateFile, signal: AbortSignal): Promise<boolean> {
  if (state.stoppedAt) return false
  try {
    const response = await fetch('http://127.0.0.1:' + state.port + '/_mobile_review_/health', {
      redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(800)]),
    })
    const info = await response.json()
    return info.ok === true && info.port === state.port && info.upstream === state.upstream &&
      (!info.startedAt || info.startedAt === state.startedAt)
  } catch {
    signal.throwIfAborted()
    return false
  }
}

// The CLI and multiple editors can start against the same project at the same time.
async function lockStartup(dir: string, signal: AbortSignal): Promise<() => void> {
  const lock = join(dir, 'starting')
  const deadline = Date.now() + 100_000
  for (;;) {
    signal.throwIfAborted()
    try {
      writeFileSync(lock, String(process.pid), { flag: 'wx' })
      return () => rmSync(lock, { force: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    try {
      const owner = Number(readFileSync(lock, 'utf8'))
      if (owner > 0) process.kill(owner, 0)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') rmSync(lock, { force: true })
    }
    if (Date.now() >= deadline) throw new Error('另一个进程仍在启动此项目，请稍后重试。')
    await sleep(80, undefined, { signal })
  }
}

function checkService(existing: URL, requested: URL): void {
  if (existing.href !== requested.href) {
    throw new Error('项目已绑定 ' + existing.href + '，请先停止原预览再切换开发服务。')
  }
}

async function openPreview(options: Options, signal: AbortSignal): Promise<Preview> {
  signal.throwIfAborted()
  await checkUpstream(options.upstream, signal)
  const store = new Store(options.dir)
  const unlock = await lockStartup(options.dir, signal)
  try {
    signal.throwIfAborted()
    const prior = store.readState()
    if (prior && await healthy(prior, signal)) {
      checkService(service(prior), options.upstream)
      return { state: prior }
    }
    return await launch(options, store, signal)
  } finally {
    unlock()
  }
}

async function launch(options: Options, store: Store, signal: AbortSignal): Promise<Preview> {
  const { upstream, log } = options
  const token = createToken()
  const startedAt = Date.now()
  const lan = lanAddresses()
  const project = dirname(store.dir)
  const upstreamPort = Number(upstream.port || 80)
  let state: StateFile | undefined
  let tunnel: Tunnel | undefined
  const server = createMobileReviewServer({
    upstreamPort, upstreamHost: upstream.hostname.replace(/^\[|\]$/g, ''), token, store, log, startedAt,
    overlayScript: readFileSync(new URL('../dist/overlay.js', import.meta.url), 'utf8'),
    captureScript: readFileSync(new URL('../dist/capture.js', import.meta.url), 'utf8'),
    version: VERSION, localHosts: new Set(['localhost', '127.0.0.1', '::1', ...lan]),
    qrPage: async (lanOnly) => state ? renderQrPage(basename(project), state, lanOnly) : '正在启动预览…',
  })
  let closing: Promise<void> | undefined
  function close(): Promise<void> {
    return closing ??= shutdown()
  }
  async function shutdown(): Promise<void> {
    const closed = Promise.all([server.shutdown(), tunnel?.stop()])
    try {
      if (state && store.readState()?.token === token) store.writeState({ ...state, stoppedAt: Date.now() })
    } finally {
      await closed
    }
  }
  try {
    signal.throwIfAborted()
    let port: number
    try {
      port = await listen(server, options.listenPort ?? 5180)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
      if (options.listenPort !== undefined) throw new Error('端口 ' + options.listenPort + ' 已被占用，请更换 --listen。')
      log('端口 5180 已被占用，改用系统分配的端口。')
      port = await listen(server, 0)
    }
    if (port === upstreamPort && ['localhost', '127.0.0.1'].includes(upstream.hostname)) {
      throw new Error('预览端口与上游端口相同，请先启动开发服务。')
    }
    let warning: string | undefined
    if (options.tunnel !== 'off') {
      const { openPublic } = await import('./tunnel/index.js')
      try {
        tunnel = await openPublic({ port, token, choice: options.tunnel, signal, log })
      } catch (error) {
        signal.throwIfAborted()
        warning = '公网未开启，' + (error as Error).message
      }
    }
    signal.throwIfAborted()
    const path = upstream.pathname + upstream.search + upstream.hash
    const link = (origin: string) => {
      const url = new URL(origin + path)
      url.searchParams.set('k', token)
      return url.href
    }
    state = {
      v: 1, port, upstream: upstreamPort, upstreamHost: upstream.hostname, path, token, startedAt, pid: process.pid, warning,
      urls: {
        local: link('http://127.0.0.1:' + port), lan: lan.map((ip) => link('http://' + ip + ':' + port)),
        public: tunnel && link(tunnel.url),
      },
    }
    store.writeState(state)
    store.session({ cwd: project, upstream: upstreamPort, cmd: process.argv.slice(2).join(' ') })
    tunnel?.exited.addEventListener('abort', () => {
      if (closing || !state) return
      delete state.urls.public
      state.warning = '公网通道已退出，请使用局域网或重新启动预览。'
      log(state.warning)
      if (store.readState()?.token === token) store.writeState(state)
    }, { once: true })
    return { state, close }
  } catch (error) {
    await close()
    throw error
  }
}

interface Entry {
  upstream: URL
  controller: AbortController
  ready: Promise<Preview>
  waiting: number
  running?: StateFile
  closing?: Promise<void>
}

export class Previews {
  private readonly entries = new Map<string, Entry>()
  private closed = false

  async start(options: Options, signal = new AbortController().signal): Promise<StateFile> {
    const { dir, upstream } = options
    signal.throwIfAborted()
    if (this.closed) throw new Error('预览服务正在关闭。')
    let entry = this.entries.get(dir)
    if (entry?.closing) {
      await entry.closing
      return this.start(options, signal)
    }
    if (entry) {
      checkService(entry.upstream, upstream)
      if (entry.running) {
        const checking = AbortSignal.any([signal, entry.controller.signal])
        const alive = await healthy(entry.running, checking)
        checking.throwIfAborted()
        if (alive) {
          await checkUpstream(upstream, checking)
          checking.throwIfAborted()
          return entry.running
        }
        await this.stop(dir)
        return this.start(options, signal)
      }
    } else {
      const controller = new AbortController()
      const ready = openPreview(options, controller.signal)
      const created: Entry = { upstream, controller, ready, waiting: 0 }
      this.entries.set(dir, created)
      const release = () => {
        if (!created.closing) this.entries.delete(dir)
      }
      ready.then((preview) => {
        if (preview.close) created.running = preview.state
        else release()
      }, release)
      entry = created
    }
    // Cancelling one caller must not tear down a shared startup for other callers.
    entry.waiting++
    let stopping: Promise<boolean> | undefined
    const cancel = () => {
      if (--entry.waiting === 0) stopping = this.stop(dir)
    }
    signal.addEventListener('abort', cancel, { once: true })
    try {
      const preview = await entry.ready
      signal.throwIfAborted()
      entry.controller.signal.throwIfAborted()
      return preview.state
    } finally {
      signal.removeEventListener('abort', cancel)
      if (stopping) await stopping
    }
  }

  async stop(dir: string): Promise<boolean> {
    const entry = this.entries.get(dir)
    if (!entry) return false
    if (entry.closing) {
      await entry.closing
      return false
    }
    entry.controller.abort()
    entry.closing = entry.ready.then((preview) => preview.close?.(), () => {}).finally(() => {
      this.entries.delete(dir)
    })
    await entry.closing
    return true
  }

  async close(): Promise<void> {
    this.closed = true
    await Promise.all([...this.entries.keys()].map((dir) => this.stop(dir)))
  }
}

export function handleExit(previews: Previews, stdio = false): void {
  let exiting = false
  const exit = async (error?: unknown) => {
    if (exiting) return
    exiting = true
    if (error) console.error(error)
    try {
      await previews.close()
    } catch (failure) {
      console.error(failure)
      process.exitCode = 1
    }
    process.exit(error ? 1 : process.exitCode ?? 0)
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => void exit())
  process.once('uncaughtException', exit)
  process.once('unhandledRejection', exit)
  if (stdio) {
    process.stdin.once('end', () => void exit())
    process.stdin.once('close', () => void exit())
    process.stdout.once('error', exit)
  }
}
