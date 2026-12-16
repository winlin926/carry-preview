import { appendFileSync, existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, isAbsolute, join, relative, sep } from 'node:path'
import { Service, Remote, bindTypertRemote } from './deps.js'
import { configValue, promptText, skillContent, skillVisible } from './rules.js'

const SERVER = 'mobile-review'
const STATE_DIR = '.mobile-review'
const SKIP_DIRS = new Set(['node_modules', 'dist', 'target', 'build', 'out', 'coverage', 'vendor'])
const FEEDBACK_LIMIT = 50

const errorText = error => error instanceof Error ? error.message : String(error)
const num = value => typeof value === 'number' && Number.isFinite(value) ? value : 0

function normalizeDir(input) {
  if (typeof input !== 'string' || !input.trim() || !isAbsolute(input.trim())) return undefined
  try {
    const real = realpathSync.native(input.trim())
    return statSync(real).isDirectory() ? real : undefined
  } catch {
    return undefined
  }
}

function within(root, target) {
  const rel = relative(root, target)
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep))
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return undefined
  }
}

function readEvents(path) {
  if (!existsSync(path)) return []
  let text
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    return []
  }
  const records = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const record = JSON.parse(line)
      if (record && typeof record === 'object') records.push(record)
    } catch {}
  }
  return records
}

async function healthy(state) {
  if (!state || state.stoppedAt || typeof state.port !== 'number' || typeof state.startedAt !== 'number') return false
  try {
    const response = await fetch('http://127.0.0.1:' + state.port + '/_mobile_review_/health', {
      redirect: 'error',
      signal: AbortSignal.timeout(500),
    })
    if (!response.ok) return false
    const info = await response.json()
    return Boolean(info) && info.ok === true && info.startedAt === state.startedAt
  } catch {
    return false
  }
}

function unwrapToolValue(value) {
  if (!value || typeof value !== 'object') return value
  if (value.structuredContent && typeof value.structuredContent === 'object') return value.structuredContent
  if (Array.isArray(value.content)) {
    const block = value.content.find(item => item && item.type === 'text' && typeof item.text === 'string')
    if (block) {
      try {
        return JSON.parse(block.text)
      } catch {
        return block.text
      }
    }
  }
  return value
}

function scanRoots(roots) {
  const found = new Map()
  const visit = (dir, depth) => {
    const statePath = join(dir, STATE_DIR, 'state.json')
    const eventsPath = join(dir, STATE_DIR, 'events.jsonl')
    if (existsSync(statePath) || existsSync(eventsPath)) found.set(dir, { projectDir: dir, statePath, eventsPath })
    if (depth >= 2) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue
      visit(join(dir, entry.name), depth + 1)
    }
  }
  for (const root of roots) {
    const real = normalizeDir(root)
    if (real) visit(real, 0)
  }
  return [...found.values()]
}

function feedbackView(record, resolved, projectDir, projectName) {
  const target = record.target && typeof record.target === 'object' ? record.target : {}
  const rect = record.rect && typeof record.rect === 'object' ? record.rect : {}
  const viewport = record.viewport && typeof record.viewport === 'object' ? record.viewport : {}
  const safe = viewport.safeArea && typeof viewport.safeArea === 'object' ? viewport.safeArea : {}
  const visual = viewport.visual && typeof viewport.visual === 'object' ? viewport.visual : undefined
  return {
    projectDir,
    projectName,
    id: String(record.id),
    at: num(record.at),
    url: typeof record.url === 'string' ? record.url : '',
    note: typeof record.note === 'string' ? record.note : '',
    resolved,
    target: {
      selector: typeof target.selector === 'string' ? target.selector : '',
      tag: typeof target.tag === 'string' ? target.tag : '',
      ...(typeof target.id === 'string' && target.id ? { id: target.id } : {}),
      classes: Array.isArray(target.classes) ? target.classes.filter(item => typeof item === 'string') : [],
      text: typeof target.text === 'string' ? target.text : '',
      outerHTML: typeof target.outerHTML === 'string' ? target.outerHTML : '',
    },
    rect: { x: num(rect.x), y: num(rect.y), w: num(rect.w), h: num(rect.h) },
    viewport: {
      w: num(viewport.w),
      h: num(viewport.h),
      dpr: num(viewport.dpr),
      safeArea: { t: num(safe.t), r: num(safe.r), b: num(safe.b), l: num(safe.l) },
      viewportFit: viewport.viewportFit === true,
      ...(visual ? {
        visual: { w: num(visual.w), h: num(visual.h), offsetTop: num(visual.offsetTop), scale: num(visual.scale) || 1 },
      } : {}),
    },
    console: Array.isArray(record.console)
      ? record.console.filter(item => item && typeof item === 'object').map(item => ({
        level: typeof item.level === 'string' ? item.level : '',
        text: typeof item.text === 'string' ? item.text : '',
        at: num(item.at),
      }))
      : [],
    network: Array.isArray(record.network)
      ? record.network.filter(item => item && typeof item === 'object').map(item => ({
        method: typeof item.method === 'string' ? item.method : '',
        url: typeof item.url === 'string' ? item.url : '',
        status: num(item.status),
        ok: item.ok === true,
        ms: num(item.ms),
      }))
      : [],
    ua: typeof record.ua === 'string' ? record.ua : '',
  }
}

function markRemote(prototype, methods) {
  for (const method of methods) {
    const instance = Object.create(prototype)
    Remote(prototype[method], {
      private: false,
      static: false,
      name: method,
      addInitializer(initializer) {
        initializer.call(instance)
      },
    })
  }
}

export class MobileReviewService extends Service {
  constructor(ctx, deps) {
    super(ctx, 'mobileReview')
    this.deps = deps
    this.typertRemote = bindTypertRemote(this, 'mobileReview', { namespace: 'mobileReview' })
  }

  async allRoots() {
    const roots = new Set(this.deps.roots)
    const registry = this.deps.ctx.get('workspaceRegistry')
    if (registry && typeof registry.list === 'function') {
      try {
        for (const workspace of registry.list()) {
          if (workspace && typeof workspace.path === 'string') roots.add(workspace.path)
        }
      } catch {}
    }
    return roots
  }

  async knownProjectDir(input) {
    if (typeof input !== 'string' || !input.trim()) return undefined
    const target = normalizeDir(input)
    if (!target) return undefined
    for (const root of await this.allRoots()) {
      const realRoot = normalizeDir(root)
      if (realRoot && within(realRoot, target)) return target
    }
    return undefined
  }

  mcpStatus() {
    let view
    try {
      view = this.deps.ctx.mcpManager.list().find(server => server.name === SERVER)
    } catch {}
    return {
      name: SERVER,
      state: view?.status && typeof view.status.state === 'string' ? view.status.state : 'missing',
      configured: view?.configured === true,
    }
  }

  async dashboard(signal) {
    signal?.throwIfAborted?.()
    const config = this.deps.config
    const mcp = this.mcpStatus()
    const paused = configValue(config, 'mcpMode') === 'paused'
    const candidates = scanRoots(await this.allRoots())
    const checked = await Promise.all(candidates.map(async candidate => {
      const state = readJson(candidate.statePath)
      return { candidate, state, online: await healthy(state) }
    }))
    signal?.throwIfAborted?.()
    const previews = []
    for (const { candidate, state, online } of checked) {
      if (!online || !state) continue
      const urls = state.urls && typeof state.urls === 'object' ? state.urls : {}
      const lan = Array.isArray(urls.lan) ? urls.lan.filter(item => typeof item === 'string') : []
      const publicUrl = typeof urls.public === 'string' ? urls.public : undefined
      const url = publicUrl ?? lan[0]
      const mode = publicUrl ? 'public' : lan.length > 0 ? 'lan' : 'local'
      const mcpUnavailable = mcp.state !== 'connected' && mcp.state !== 'connecting' && mcp.state !== 'reconnecting'
      const external = this.deps.externalProjects.has(candidate.projectDir) || mcpUnavailable
      previews.push({
        projectDir: candidate.projectDir,
        name: basename(candidate.projectDir),
        port: state.port,
        ...(url ? { url } : {}),
        qrPage: 'http://127.0.0.1:' + state.port + '/_mobile_review_/qr',
        mode,
        ...(typeof state.warning === 'string' && state.warning ? { warning: state.warning } : {}),
        external,
        startedAt: num(state.startedAt),
      })
    }
    previews.sort((left, right) => left.name.localeCompare(right.name) || left.port - right.port)

    const feedback = []
    const projects = []
    for (const candidate of candidates) {
      const records = readEvents(candidate.eventsPath)
      const items = records.filter(record => record && record.type === 'feedback' && typeof record.id === 'string')
      if (items.length === 0) continue
      const acked = new Set(records
        .filter(record => record && record.type === 'ack' && typeof record.id === 'string')
        .map(record => record.id))
      const name = basename(candidate.projectDir)
      let pending = 0
      for (const item of items) {
        const resolved = acked.has(item.id)
        if (!resolved) pending += 1
        feedback.push(feedbackView(item, resolved, candidate.projectDir, name))
      }
      projects.push({ projectDir: candidate.projectDir, name, pending, total: items.length })
    }
    feedback.sort((left, right) => right.at - left.at)
    const pendingFeedback = feedback.filter(item => !item.resolved)
    const resolvedFeedback = feedback.filter(item => item.resolved)
    const keptPending = pendingFeedback.slice(0, FEEDBACK_LIMIT)
    const keptResolved = resolvedFeedback.slice(0, Math.max(0, FEEDBACK_LIMIT - keptPending.length))
    const recentFeedback = [...keptPending, ...keptResolved].sort((left, right) => right.at - left.at)
    projects.sort((left, right) => left.name.localeCompare(right.name))

    return {
      mcp,
      paused,
      previews,
      feedback: recentFeedback,
      projects,
      config: {
        defaultTunnel: configValue(config, 'defaultTunnel'),
        skillMode: configValue(config, 'skillMode'),
        customInstructions: configValue(config, 'customInstructions'),
        mcpMode: configValue(config, 'mcpMode'),
      },
      prompt: promptText(config, '<当前项目的绝对路径>'),
      skillContent: skillContent(config),
      skillActive: skillVisible(config),
    }
  }

  async resolveFeedback(input, signal) {
    signal?.throwIfAborted?.()
    const projectDir = await this.knownProjectDir(input?.projectDir)
    if (!projectDir) throw new Error('projectDir 不在已知的本机项目工作区内。')
    const ids = Array.isArray(input?.ids) ? input.ids.filter(item => typeof item === 'string' && item.length > 0) : []
    if (ids.length === 0) throw new Error('ids 不能为空。')
    const eventsPath = join(projectDir, STATE_DIR, 'events.jsonl')
    if (!existsSync(eventsPath)) return { resolved: 0 }
    const records = readEvents(eventsPath)
    const known = new Set(records.filter(record => record && record.type === 'feedback' && typeof record.id === 'string')
      .map(record => record.id))
    const acked = new Set(records.filter(record => record && record.type === 'ack' && typeof record.id === 'string')
      .map(record => record.id))
    let resolved = 0
    for (const id of new Set(ids)) {
      if (!known.has(id) || acked.has(id)) continue
      appendFileSync(eventsPath, JSON.stringify({ type: 'ack', id, at: Date.now(), by: 'mcp' }) + '\n')
      acked.add(id)
      resolved += 1
    }
    return { resolved }
  }

  async stopPreview(input, signal) {
    signal?.throwIfAborted?.()
    const projectDir = await this.knownProjectDir(input?.projectDir)
    if (!projectDir) throw new Error('projectDir 不在已知的本机项目工作区内。')
    const statePath = join(projectDir, STATE_DIR, 'state.json')
    if (!existsSync(statePath)) return { stopped: false, external: false }
    const tool = this.deps.ctx.tools.get('mcp__mobile-review__stop_preview')
    let stopped = false
    if (tool) {
      try {
        const value = await tool.execute({ projectDir }, {
          callId: 'panel-stop',
          rootCallId: 'panel-stop',
          name: tool.name,
          arguments: { projectDir },
          signal: signal ?? new AbortController().signal,
          token: Symbol('panel'),
          deferContext() {},
          concludeTurn() {},
        })
        const parsed = unwrapToolValue(value)
        stopped = Boolean(parsed) && parsed.stopped === true
      } catch (error) {
        this.deps.ctx.logger?.warn?.('mobile-review: 面板停止预览失败：' + errorText(error))
      }
    }
    if (stopped) {
      this.deps.externalProjects.delete(projectDir)
      return { stopped: true, external: false }
    }
    const state = readJson(statePath)
    const online = state ? await healthy(state) : false
    if (online) this.deps.externalProjects.add(projectDir)
    return { stopped: false, external: online }
  }

  async reconnectMcp(signal) {
    signal?.throwIfAborted?.()
    if (configValue(this.deps.config, 'mcpMode') === 'paused') return { ok: false }
    try {
      let exists = false
      try {
        exists = this.deps.ctx.mcpManager.list().some(server => server.name === SERVER && server.configured)
      } catch {}
      if (exists) await this.deps.ctx.mcpManager.restart(SERVER)
      else await this.deps.reconcile()
      return { ok: true }
    } catch (error) {
      try {
        this.deps.ctx.logger?.warn?.('mobile-review: 重连 MCP 失败：' + errorText(error))
      } catch {}
      return { ok: false }
    }
  }
}

markRemote(MobileReviewService.prototype, ['dashboard', 'resolveFeedback', 'stopPreview', 'reconnectMcp'])
