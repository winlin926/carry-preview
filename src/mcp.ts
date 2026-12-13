import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { handleExit, localService, Previews } from './preview.js'
import { connection, png } from './qr.js'
import { stateDirectory, Store } from './store.js'
import { VERSION } from './version.js'

const server = new McpServer({ name: 'carry-preview', version: VERSION })
const previews = new Previews()
const projectDir = z.string().trim().min(1).optional().describe('项目根目录，建议传绝对路径。省略时使用单项目配置。')
const log = (message: string) => console.error(message)
const text = (value: unknown) => ({ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value) })

function open(project?: string) {
  const dir = stateDirectory(project)
  if (!existsSync(join(dir, 'state.json'))) {
    return '请先调用 start_preview 或运行 carry-preview <port>。也可以用 CARRY_PREVIEW_DIR 指定状态目录。'
  }
  const store = new Store(dir)
  const state = store.readState()
  if (!state) return '无法读取 ' + store.statePath + '，请重新启动预览。'
  return { store, state }
}

server.registerTool('start_preview', {
  title: '在手机上预览项目',
  description: '先按项目现有脚本启动或复用开发服务，确认 HTTP 地址就绪后调用。展示返回的二维码或电脑扫码页。默认同网，只有用户明确要求跨网时才选择公网。',
  inputSchema: {
    projectDir,
    url: z.string().describe('已启动的本机开发服务地址，例如 http://localhost:5173/'),
    tunnel: z.enum(['off', 'auto', 'tailscale', 'cloudflare']).default('off'),
  },
}, async ({ projectDir, url, tunnel }, { signal }) => {
  const dir = stateDirectory(projectDir)
  const upstream = localService(url)
  const state = await previews.start({ dir, upstream, tunnel, log }, signal)
  const info = connection(state, tunnel)
  const data = { port: state.port, local: state.urls.local, ...info, owned: state.pid === process.pid }
  const summary = [info.warning, info.hint, info.url && '[手机预览](' + info.url + ')',
    info.url && '[在电脑上查看二维码](' + info.qrPage + ')'].filter(Boolean).join('\n\n')
  const image = info.url ? [{ type: 'image' as const, mimeType: 'image/png', data: await png(info.url) }] : []
  return { content: [text(summary), ...image], structuredContent: data }
})

server.registerTool('stop_preview', {
  title: '停止手机预览',
  description: '只关闭当前 MCP 实例为该项目启动的预览，保留开发服务和独立 CLI。',
  inputSchema: { projectDir },
}, async ({ projectDir }) => {
  const stopped = await previews.stop(stateDirectory(projectDir))
  return { content: [text({ stopped })] }
})

server.registerTool('get_mobile_feedback', {
  title: '读取手机批注',
  description: '读取手机点选时的元素、位置、视口、安全区、控制台和失败请求。默认返回最新未处理批注。',
  inputSchema: { projectDir, limit: z.number().int().min(1).max(50).optional(), includeResolved: z.boolean().optional() },
}, async ({ projectDir, limit, includeResolved }) => {
  const session = open(projectDir)
  if (typeof session === 'string') return { content: [text(session)] }
  const { store, state } = session
  const { items, resolved } = store.feedback()
  const pending = items.filter((item) => !resolved.has(item.id))
  const picked = (includeResolved ? items : pending).slice(-(limit ?? 10)).reverse()
  return { content: [text({
    port: state.port, upstream: state.upstream, unresolved: pending.length, total: items.length, items: picked,
  })] }
})

server.registerTool('resolve_feedback', {
  title: '标记批注已处理',
  description: '修复后标记指定项目中的批注，仅统计本次实际处理的 ID。',
  inputSchema: { projectDir, ids: z.array(z.string()).min(1) },
}, async ({ projectDir, ids }) => {
  const session = open(projectDir)
  if (typeof session === 'string') return { content: [text(session)] }
  return { content: [text({ resolved: session.store.resolveFeedback(ids) })] }
})

handleExit(previews, true)
await server.connect(new StdioServerTransport())
