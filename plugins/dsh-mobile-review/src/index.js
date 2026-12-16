import { existsSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Schema } from './deps.js'
import { configValue, promptText, skillCandidate, skillDefinition } from './rules.js'
import { MobileReviewService } from './service.js'

export const name = 'mobile-review'
export const inject = ['mcpManager', 'workingDirectory', 'systemPrompt', 'tools']

const prefix = 'mcp__' + name + '__'
const SERVER = 'mobile-review'
const ROW_ID = 'mcp-server-mobile-review'
const ROW_MODULE = '@deepseek-ai/dsh-mcp-manager/server'
const ROW_RETRY_MS = 150
const ROW_ATTEMPTS = 60
const RUNTIME_SETTLE_ATTEMPTS = 60

export const Config = Schema.object({
  defaultTunnel: Schema.union(['off', 'auto', 'tailscale', 'cloudflare']).default('off').volatile(),
  skillMode: Schema.union(['all', 'manual', 'off']).default('all').volatile(),
  customInstructions: Schema.string().default('').volatile(),
  mcpMode: Schema.union(['connector', 'silent', 'paused']).default('connector').volatile(),
})

function inWorkspace(root, project) {
  if (typeof project !== 'string' || !isAbsolute(project.trim())) return false
  try {
    const path = relative(realpathSync.native(root), realpathSync.native(project.trim()))
    return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)
  } catch {
    return false
  }
}

function mcpEntry() {
  const roots = []
  try {
    roots.push(dirname(createRequire(import.meta.url).resolve('mobile-review/package.json')))
  } catch {}
  roots.push(fileURLToPath(new URL('../../../', import.meta.url)))
  for (const root of roots) {
    const entry = join(root, 'dist', 'mcp.js')
    if (existsSync(entry) && existsSync(join(root, 'dist', 'overlay.js'))) return entry
  }
  throw new Error('找不到 mobile-review 内核的构建产物。从源码使用：在仓库根目录运行 npm ci 和 npm run build；从 npm 安装：请确认依赖 mobile-review 已安装。')
}

function serverConfig(entry) {
  return {
    transport: 'stdio',
    command: process.execPath,
    args: [entry],
    env: process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {},
    toolCallTimeoutMs: 120_000,
  }
}

function serverNameOf(row) {
  return row?.entry?.options?.config?.serverName ?? row?.inherited?.serverName ?? row?.override?.serverName
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const errorText = error => error instanceof Error ? error.message : String(error)

export function apply(ctx, config) {
  const entry = mcpEntry()
  const roots = new Set()
  const externalProjects = new Set()
  let disposed = false
  let runtimeDispose
  let isMain = false
  let ownsManagedRow = false
  let skillControl
  let draining = false
  let reconcileRequested = false
  let waiters = []

  const rememberRoot = dir => {
    if (typeof dir === 'string' && dir.trim()) roots.add(dir)
  }

  ctx.inject(['settings'], child => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber))
  })

  ctx.inject(['skills'], child => {
    child.effect(() => child.skills.registerProvider(control => {
      skillControl = control
      control.signal.addEventListener('abort', () => {
        if (skillControl === control) skillControl = undefined
      }, { once: true })
      return {
        name: 'mobile-review',
        list: async () => {
          const candidate = skillCandidate(config)
          return candidate ? [candidate] : []
        },
        get: async () => skillDefinition(config),
      }
    }), 'mobile-review skill provider')
  })

  try {
    ctx.systemPrompt.context({
      name: 'mobile-review:project',
      order: ctx.systemPrompt.getContextOrder('WORKING_DIRECTORY') + 1,
      required: true,
      interpolate: false,
      text: ({ agent }) => {
        if (!agent || ctx.workingDirectory.host(agent.session)) return ''
        const dir = ctx.workingDirectory.get(agent.session)
        rememberRoot(dir)
        return promptText(config, JSON.stringify(dir))
      },
    })
  } catch (error) {
    // A second instance of the plugin shares the same context name; the first one keeps providing it.
    if (!/already registered/i.test(errorText(error))) throw error
  }

  ctx.tools.guard(({ name: tool, agent, arguments: args }) => {
    if (!tool.startsWith(prefix)) return
    if (!agent || ctx.workingDirectory.host(agent.session)) return '请在本机项目会话中使用手机预览。'
    const root = ctx.workingDirectory.get(agent.session)
    rememberRoot(root)
    if (!inWorkspace(root, args?.projectDir)) {
      return '请传入当前项目或其子应用的绝对路径 projectDir，当前目录为 ' + JSON.stringify(root)
    }
  })

  const editor = ctx.get('configEditor')
  const safeRows = () => {
    if (!editor) return []
    try {
      return editor.configuration() ?? []
    } catch {
      return []
    }
  }
  const configuredServer = () => {
    try {
      return ctx.mcpManager.list().some(server => server.name === SERVER && server.configured)
    } catch {
      return false
    }
  }

  function registerRuntime() {
    if (disposed || runtimeDispose || configuredServer()) return
    try {
      runtimeDispose = ctx.mcpManager.register(SERVER, serverConfig(entry))
    } catch (error) {
      runtimeDispose = undefined
      ctx.logger.warn('无法注册 mobile-review MCP 服务：' + errorText(error))
    }
  }

  function disposeRuntime() {
    const dispose = runtimeDispose
    runtimeDispose = undefined
    if (!dispose) return
    try {
      dispose()
    } catch (error) {
      ctx.logger.warn('无法撤销 mobile-review MCP 服务：' + errorText(error))
    }
  }

  async function removeManagedRow(force = false) {
    if (!editor) return true
    for (let attempt = 0; attempt < ROW_ATTEMPTS; attempt += 1) {
      if (disposed && !force) return false
      if (!force && configValue(config, 'mcpMode') === 'connector') return false
      const row = safeRows().find(item => item?.entry?.options?.id === ROW_ID)
      if (!row) {
        ownsManagedRow = false
        return true
      }
      try {
        await editor.remove(row.entry)
        ownsManagedRow = false
        return true
      } catch (error) {
        const message = errorText(error)
        if (!/nested/i.test(message)) {
          ctx.logger.warn('未能自动移除连接器里的 mobile-review 行，请在连接器 → 自定义 MCP 服务器中手动删除：' + message)
          return false
        }
        await wait(ROW_RETRY_MS)
      }
    }
    return false
  }

  async function ensureManagedRow() {
    for (let attempt = 0; attempt < ROW_ATTEMPTS && !disposed; attempt += 1) {
      if (configValue(config, 'mcpMode') !== 'connector') return 'cancelled'
      const rows = safeRows()
      if (rows.some(item => item?.entry?.options?.id === ROW_ID)) {
        ownsManagedRow = true
        return 'present'
      }
      if (rows.some(item => serverNameOf(item) === SERVER)) return 'foreign'
      if (configuredServer() && runtimeDispose === undefined) return 'existing'
      try {
        await editor.insert({
          id: ROW_ID,
          name: ROW_MODULE,
          config: { serverName: SERVER, ...serverConfig(entry) },
        })
        ownsManagedRow = true
        if (disposed) void removeManagedRow(true)
        return 'inserted'
      } catch (error) {
        const message = errorText(error)
        if (/already exists/i.test(message)) {
          ctx.logger.warn('mobile-review 的 MCP 配置行已存在，保留原配置。')
          return 'existing'
        }
        if (!/nested/i.test(message)) {
          ctx.logger.warn('写入连接器配置行失败，回退运行时注册；连接器页不会显示 mobile-review 行：' + message)
          return 'failed'
        }
        await wait(ROW_RETRY_MS)
      }
    }
    return 'timeout'
  }

  async function ensureRuntimeForSilent() {
    // The removed managed row can take a few reload ticks to unmount its configured server.
    for (let attempt = 0; attempt < RUNTIME_SETTLE_ATTEMPTS && !disposed; attempt += 1) {
      if (configValue(config, 'mcpMode') !== 'silent') return
      if (runtimeDispose) return
      if (!configuredServer()) {
        registerRuntime()
        return
      }
      await wait(ROW_RETRY_MS)
    }
  }

  async function reconcileOnce(mode) {
    if (disposed || !isMain) return
    if (mode === 'paused') {
      if (editor) await removeManagedRow()
      disposeRuntime()
      return
    }
    if (mode === 'silent') {
      if (editor) await removeManagedRow()
      if (!editor) {
        registerRuntime()
        return
      }
      await ensureRuntimeForSilent()
      return
    }
    if (!editor) {
      registerRuntime()
      return
    }
    const rows = safeRows()
    const hasManaged = rows.some(item => item?.entry?.options?.id === ROW_ID)
    const hasForeign = rows.some(item => item?.entry?.options?.id !== ROW_ID && serverNameOf(item) === SERVER)
    if (hasManaged) {
      ownsManagedRow = true
      disposeRuntime()
      return
    }
    if (hasForeign) {
      disposeRuntime()
      return
    }
    if (configuredServer() && runtimeDispose === undefined) return
    disposeRuntime()
    const outcome = await ensureManagedRow()
    if (outcome === 'failed' || outcome === 'timeout') registerRuntime()
  }

  async function drain() {
    try {
      while (reconcileRequested && !disposed) {
        reconcileRequested = false
        await reconcileOnce(configValue(config, 'mcpMode'))
      }
    } catch (error) {
      ctx.logger.warn('mobile-review 同步连接器配置失败：' + errorText(error))
    } finally {
      draining = false
      const pending = waiters
      waiters = []
      for (const resolve of pending) resolve()
    }
  }

  function scheduleReconcile() {
    reconcileRequested = true
    const promise = new Promise(resolve => waiters.push(resolve))
    if (!draining) {
      draining = true
      void drain()
    }
    return promise
  }

  ctx.on('loader/volatile-update', () => {
    if (skillControl) skillControl.invalidate()
    void scheduleReconcile()
  })

  try {
    if (ctx.get('mobileReview') === undefined) {
      new MobileReviewService(ctx, {
        ctx,
        config,
        roots,
        externalProjects,
        reconcile: () => scheduleReconcile(),
      })
      isMain = true
    }
  } catch (error) {
    if (!/already registered/i.test(errorText(error))) throw error
  }

  ctx.effect(() => {
    void scheduleReconcile()
    return () => {
      disposed = true
      if (ownsManagedRow) void removeManagedRow(true)
      disposeRuntime()
      const pending = waiters
      waiters = []
      for (const resolve of pending) resolve()
    }
  }, 'mobile-review connector row')
}
