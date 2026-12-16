import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import {
  DEFAULT_BATCH_WINDOW_SECONDS, DEFAULT_FEEDBACK_LIMIT, DEFAULT_WAIT_SECONDS,
  MAX_BATCH_WINDOW_SECONDS, MAX_FEEDBACK_LIMIT, MAX_SUMMARY_LENGTH, MAX_WAIT_SECONDS,
  MIN_BATCH_WINDOW_SECONDS, MIN_FEEDBACK_LIMIT, MIN_WAIT_SECONDS,
} from './limits.js'
import { handleExit, localService, Previews } from './preview.js'
import { connection, png } from './qr.js'
import { stateDirectory, Store, watchEvents } from './store.js'
import type { FeedbackRecord } from './types.js'
import { VERSION } from './version.js'

const server = new McpServer({ name: 'mobile-review', version: VERSION })
const previews = new Previews()
const delivered = new Map<string, Set<string>>()
const projectDir = z.string().trim().min(1).optional().describe('项目根目录，建议传绝对路径。省略时使用单项目配置。')
const log = (message: string) => console.error(message)
const text = (value: unknown) => ({ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value) })

/** Text-safe view; imageIndex is the index of the screenshot in the returned content array. */
function present(items: FeedbackRecord[]) {
  let imageIndex = 0
  return items.map((item) => {
    const { screenshot, ...rest } = item
    if (!screenshot) return rest
    imageIndex += 1
    return {
      ...rest,
      screenshot: { mime: screenshot.mime, bytes: Buffer.byteLength(screenshot.data, 'base64'), imageIndex },
    }
  })
}

function payload(value: unknown, items: FeedbackRecord[] = []) {
  const images = items.flatMap((item) => item.screenshot
    ? [{ type: 'image' as const, mimeType: item.screenshot.mime, data: item.screenshot.data }]
    : [])
  return { content: [text(value), ...images] }
}

function open(project?: string) {
  const dir = stateDirectory(project)
  if (!existsSync(join(dir, 'state.json'))) {
    return '请先调用 start_preview 或运行 mobile-review <port>。也可以用 MOBILE_REVIEW_DIR 指定状态目录。'
  }
  const store = new Store(dir)
  const state = store.readState()
  if (!state) return '无法读取 ' + store.statePath + '，请重新启动预览。'
  return { store, state }
}

interface WaitResult {
  items: FeedbackRecord[]
  timedOut: boolean
}

function waitForFeedback(
  store: Store,
  seen: Set<string>,
  timeoutSeconds: number,
  batchWindowSeconds: number,
  signal: AbortSignal,
): Promise<WaitResult> {
  const pending = () => {
    const { items, acks } = store.snapshot()
    return items.filter((item) => !acks.has(item.id) && !seen.has(item.id))
  }
  const existing = pending()
  if (existing.length > 0) return Promise.resolve({ items: existing, timedOut: false })
  return new Promise((resolve, reject) => {
    let settled = false
    let batchTimer: NodeJS.Timeout | undefined
    let stopWatch: (() => void) | undefined
    const cleanup = () => {
      if (batchTimer) clearTimeout(batchTimer)
      clearTimeout(timeoutTimer)
      stopWatch?.()
      signal.removeEventListener('abort', onAbort)
    }
    const finish = (items: FeedbackRecord[], timedOut: boolean) => {
      if (settled) return
      settled = true
      cleanup()
      resolve({ items, timedOut })
    }
    const check = () => {
      if (settled || batchTimer) return
      if (pending().length === 0) return
      batchTimer = setTimeout(() => {
        batchTimer = undefined
        if (settled) return
        const fresh = pending()
        if (fresh.length > 0) finish(fresh, false)
      }, Math.max(0, batchWindowSeconds) * 1000)
    }
    const onAbort = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(signal.reason ?? new Error('等待批注已取消。'))
    }
    const timeoutTimer = setTimeout(() => {
      const fresh = pending()
      finish(fresh, fresh.length === 0)
    }, timeoutSeconds * 1000)
    if (signal.aborted) {
      onAbort()
      return
    }
    signal.addEventListener('abort', onAbort, { once: true })
    stopWatch = watchEvents(store.dir, check)
    check()
  })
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
  description: '读取手机点选时的元素、组件链、位置、视口、安全区、诊断信号、控制台、失败请求和可选的标注截图（以图片返回，imageIndex 对应 content 下标）。默认返回最新未处理批注。',
  inputSchema: {
    projectDir,
    limit: z.number().int().min(MIN_FEEDBACK_LIMIT).max(MAX_FEEDBACK_LIMIT).optional(),
    includeResolved: z.boolean().optional(),
  },
}, async ({ projectDir, limit, includeResolved }) => {
  const session = open(projectDir)
  if (typeof session === 'string') return { content: [text(session)] }
  const { store, state } = session
  const { items, acks } = store.snapshot()
  const pending = items.filter((item) => !acks.has(item.id))
  const picked = (includeResolved ? items : pending).slice(-(limit ?? DEFAULT_FEEDBACK_LIMIT)).reverse()
  return payload({
    port: state.port, upstream: state.upstream, unresolved: pending.length, total: items.length,
    items: present(picked),
  }, picked)
})

server.registerTool('wait_for_feedback', {
  title: '等待新的手机批注',
  description: '阻塞等待新批注，适合“来一条改一条”的盯屏模式，可循环调用。首次调用会先返回已有未处理批注；之后只返回尚未交给本进程的新批注。收到首条后等待 batchWindowSeconds 合并连续点选，超时返回 timedOut: true。截图以图片返回，imageIndex 对应 content 下标。',
  inputSchema: {
    projectDir,
    timeoutSeconds: z.number().min(MIN_WAIT_SECONDS).max(MAX_WAIT_SECONDS).default(DEFAULT_WAIT_SECONDS)
      .describe(`最长等待秒数，默认 ${DEFAULT_WAIT_SECONDS}，最大 ${MAX_WAIT_SECONDS}。`),
    batchWindowSeconds: z.number().min(MIN_BATCH_WINDOW_SECONDS).max(MAX_BATCH_WINDOW_SECONDS)
      .default(DEFAULT_BATCH_WINDOW_SECONDS)
      .describe(`收到首条批注后继续收集的秒数，默认 ${DEFAULT_BATCH_WINDOW_SECONDS}，0 表示立即返回。`),
  },
}, async ({ projectDir, timeoutSeconds, batchWindowSeconds }, { signal }) => {
  const session = open(projectDir)
  if (typeof session === 'string') return { content: [text(session)] }
  const { store, state } = session
  let seen = delivered.get(store.dir)
  if (!seen) {
    seen = new Set()
    delivered.set(store.dir, seen)
  }
  const result = await waitForFeedback(store, seen, timeoutSeconds, batchWindowSeconds, signal)
  for (const item of result.items) seen.add(item.id)
  const { items, acks } = store.snapshot()
  const unresolved = items.filter((item) => !acks.has(item.id)).length
  const ordered = [...result.items].reverse()
  return payload({
    port: state.port, upstream: state.upstream, unresolved, total: items.length,
    timedOut: result.timedOut, items: present(ordered),
  }, ordered)
})

server.registerTool('resolve_feedback', {
  title: '标记批注已处理',
  description: '修复后标记指定项目中的批注，可附带简短修复说明推回手机图钉；仅统计本次实际处理的 ID。',
  inputSchema: {
    projectDir,
    ids: z.array(z.string()).min(1),
    summary: z.string().trim().max(MAX_SUMMARY_LENGTH).optional()
      .describe('可选：给手机的简短修复说明，例如“已给底部栏补上安全区留白”。'),
  },
}, async ({ projectDir, ids, summary }) => {
  const session = open(projectDir)
  if (typeof session === 'string') return { content: [text(session)] }
  return { content: [text({ resolved: session.store.resolveFeedback(ids, summary) })] }
})

handleExit(previews, true)
await server.connect(new StdioServerTransport())
