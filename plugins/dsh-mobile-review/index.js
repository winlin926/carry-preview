import { existsSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'mobile-review'
export const inject = ['mcpManager', 'workingDirectory', 'systemPrompt', 'tools']
const prefix = 'mcp__' + name + '__'
const SERVER = 'mobile-review'
const ROW_ID = 'mcp-server-mobile-review'
const ROW_MODULE = '@deepseek-ai/dsh-mcp-manager/server'
const ROW_RETRY_MS = 150
const ROW_ATTEMPTS = 60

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
  roots.push(fileURLToPath(new URL('../../', import.meta.url)))
  for (const root of roots) {
    const entry = join(root, 'dist', 'mcp.js')
    if (existsSync(entry) && existsSync(join(root, 'dist', 'overlay.js'))) return entry
  }
  throw new Error('找不到 mobile-review 内核的构建产物。从源码使用：在仓库根目录运行 npm ci 和 npm run build；从 npm 安装：请确认依赖 mobile-review 已安装。')
}

function serverConfig(entry) {
  return {
    transport: 'stdio', command: process.execPath, args: [entry],
    env: process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {},
    toolCallTimeoutMs: 120_000,
  }
}

function serverNameOf(row) {
  return row?.entry?.options?.config?.serverName ?? row?.inherited?.serverName ?? row?.override?.serverName
}

function hasServer(ctx, editor) {
  if (ctx.mcpManager.list().some(server => server.name === SERVER && server.configured)) return true
  if (!editor) return false
  try {
    return editor.configuration().some(row => serverNameOf(row) === SERVER)
  } catch {
    return false
  }
}

const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms))
const errorText = (error) => error instanceof Error ? error.message : String(error)

export function apply(ctx) {
  const entry = mcpEntry()
  try {
    ctx.systemPrompt.context({
      name: 'mobile-review:project', order: ctx.systemPrompt.getContextOrder('WORKING_DIRECTORY') + 1,
      required: true, interpolate: false,
      text: ({ agent }) => {
        if (!agent || ctx.workingDirectory.host(agent.session)) return ''
        const path = JSON.stringify(ctx.workingDirectory.get(agent.session))
        return '手机预览时，所有 ' + prefix + ' 工具调用都带上 projectDir=' + path +
          '。指定子应用时统一用其绝对路径。先确认开发服务就绪，再展示返回的二维码或电脑扫码页。'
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
    if (!inWorkspace(root, args?.projectDir)) {
      return '请传入当前项目或其子应用的绝对路径 projectDir，当前目录为 ' + JSON.stringify(root)
    }
  })

  const editor = ctx.get('configEditor')
  function registerRuntime() {
    try {
      ctx.mcpManager.register(SERVER, serverConfig(entry))
    } catch (error) {
      ctx.logger.warn('无法注册 mobile-review MCP 服务：' + errorText(error))
    }
  }
  if (!editor) {
    if (!hasServer(ctx)) registerRuntime()
    return
  }

  let disposed = false
  let inserted = false

  // A profile row is what makes mobile-review show under Connectors → Custom MCP servers.
  // configEditor refuses writes inside a reload transaction, so wait for the current one to settle.
  async function ensureRow() {
    for (let attempt = 0; attempt < ROW_ATTEMPTS && !disposed; attempt += 1) {
      if (hasServer(ctx, editor)) return
      try {
        await editor.insert({ id: ROW_ID, name: ROW_MODULE, config: { serverName: SERVER, ...serverConfig(entry) } })
        inserted = true
        if (disposed) await removeRow()
        return
      } catch (error) {
        const message = errorText(error)
        if (/already exists/i.test(message)) {
          ctx.logger.warn('mobile-review 的 MCP 配置行已存在，保留原配置。')
          return
        }
        if (!/nested/i.test(message)) {
          ctx.logger.warn('写入连接器配置行失败，回退运行时注册；连接器页不会显示 mobile-review 行：' + message)
          if (!disposed && !hasServer(ctx, editor)) registerRuntime()
          return
        }
        await wait(ROW_RETRY_MS)
      }
    }
    if (!disposed && !hasServer(ctx, editor)) {
      ctx.logger.warn('等待 DSH 重载事务超时，已回退运行时注册；连接器页不会显示 mobile-review 行。')
      registerRuntime()
    }
  }

  async function removeRow() {
    for (let attempt = 0; attempt < ROW_ATTEMPTS; attempt += 1) {
      let rows = []
      try {
        rows = editor.configuration()
      } catch {
        rows = []
      }
      const row = rows.find(item => item?.entry?.options?.id === ROW_ID)
      if (!row) return
      try {
        await editor.remove(row.entry)
        return
      } catch (error) {
        const message = errorText(error)
        if (!/nested/i.test(message)) {
          ctx.logger.warn('未能自动移除连接器里的 mobile-review 行，请在连接器 → 自定义 MCP 服务器中手动删除：' + message)
          return
        }
        await wait(ROW_RETRY_MS)
      }
    }
  }

  ctx.effect(() => {
    void ensureRow()
    return () => {
      disposed = true
      if (inserted) void removeRow()
    }
  }, 'mobile-review connector row')
}
