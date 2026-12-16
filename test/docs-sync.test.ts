import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  CAPTURE_TIMEOUT_MS, COLLECT_LIMIT, DEFAULT_BATCH_WINDOW_SECONDS, DEFAULT_FEEDBACK_LIMIT,
  DEFAULT_WAIT_SECONDS, MAX_BATCH_WINDOW_SECONDS, MAX_CLASSES, MAX_FEEDBACK_LIMIT, MAX_OUTER_HTML,
  MAX_SCREENSHOT_BYTES, MAX_SUMMARY_LENGTH, MAX_WAIT_SECONDS, MIN_FEEDBACK_LIMIT, MIN_TOUCH_TARGET,
} from '../src/limits.js'
import { connectMcp } from './fixtures/client.js'
import { tempProject } from './helpers.js'

const root = process.cwd()
const read = (name: string) => readFileSync(join(root, name), 'utf8')
const json = (name: string) => JSON.parse(read(name)) as Record<string, any>

interface ArgMeta {
  type: string
  items?: string
  required: boolean
  default?: string | number | boolean
  enum?: string[]
  min?: number
  max?: number
  minItems?: number
  maxLength?: number
  minLength?: number
}
type ToolArgs = Record<string, ArgMeta>

interface SchemaProp {
  type?: string
  items?: { type?: string }
  enum?: unknown[]
  default?: unknown
  minimum?: number
  maximum?: number
  minItems?: number
  maxLength?: number
  minLength?: number
}

function between(text: string, start: string, end: string): string {
  const at = text.indexOf(start)
  if (at < 0) throw new Error(`missing section: ${start}`)
  const rest = text.slice(at + start.length)
  const stop = rest.indexOf(end)
  return stop < 0 ? rest : rest.slice(0, stop)
}

function schemaArgs(properties: Record<string, SchemaProp>, required: readonly string[]): ToolArgs {
  const args: ToolArgs = {}
  for (const [name, prop] of Object.entries(properties)) {
    const meta: ArgMeta = { type: prop.type ?? 'unknown', required: required.includes(name) }
    if (prop.items?.type) meta.items = prop.items.type
    if (prop.enum) meta.enum = prop.enum.map(String)
    if ('default' in prop) meta.default = prop.default as ArgMeta['default']
    if (prop.minimum !== undefined) meta.min = prop.minimum
    if (prop.maximum !== undefined) meta.max = prop.maximum
    if (prop.minItems !== undefined) meta.minItems = prop.minItems
    if (prop.maxLength !== undefined) meta.maxLength = prop.maxLength
    if (prop.minLength !== undefined) meta.minLength = prop.minLength
    args[name] = meta
  }
  return args
}

function llmsArgs(line: string): ToolArgs {
  const args: ToolArgs = {}
  for (const match of line.matchAll(/`(\w+)` \(([^)]*)\)/g)) {
    const parts = match[2]!.split(', ')
    const type = parts.shift()!
    const meta: ArgMeta = { type, required: false }
    for (const part of parts) {
      if (part === 'required') meta.required = true
      else if (part === 'optional') meta.required = false
      else if (part.startsWith('default ')) {
        const raw = part.slice('default '.length)
        meta.default = raw === 'true' || raw === 'false' ? raw === 'true' : /^-?\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : raw
      } else if (part.startsWith('enum ')) meta.enum = part.slice('enum '.length).split('|')
      else if (part.startsWith('items ')) meta.items = part.slice('items '.length)
      else {
        const [key, value] = part.split(' ')
        if (!['min', 'max', 'minItems', 'maxLength', 'minLength'].includes(key!)) throw new Error(`unknown llms.txt constraint: ${part}`)
        meta[key as 'min' | 'max' | 'minItems' | 'maxLength' | 'minLength'] = Number(value)
      }
    }
    args[match[1]!] = meta
  }
  return args
}

it('keeps package, plugin and lockfile versions in sync', () => {
  const pkg = json('package.json')
  const plugin = json('plugins/dsh-mobile-review/package.json')
  const lock = json('package-lock.json')
  expect(plugin.version).toBe(pkg.version)
  expect(lock.version).toBe(pkg.version)
  expect(lock.packages[''].version).toBe(pkg.version)
  expect(plugin.dependencies['mobile-review']).toBe('^' + pkg.version)
})

it('documents exactly the MCP tools and argument schemas that the server exposes', async () => {
  const connection = await connectMcp(tempProject(), { standalone: true })
  const actual: Record<string, ToolArgs> = {}
  try {
    for (const tool of (await connection.client.listTools()).tools) {
      const schema = tool.inputSchema as unknown as { properties?: Record<string, SchemaProp>; required?: string[] }
      actual[tool.name] = schemaArgs(schema.properties ?? {}, schema.required ?? [])
    }
  } finally {
    await connection.close()
  }
  const names = Object.keys(actual).sort()
  expect(names).toHaveLength(5)

  const llms = read('llms.txt')
  const documented: Record<string, ToolArgs> = {}
  for (const line of between(llms, '## MCP tools\n', '\n## ').split('\n')) {
    const match = /^- `([a-z_]+)`: (.*)$/.exec(line)
    if (!match) continue
    documented[match[1]!] = llmsArgs(match[2]!.split(' — ')[0]!)
  }
  expect(Object.keys(documented).sort()).toEqual(names)
  for (const name of names) expect(documented[name], `llms.txt ${name}`).toEqual(actual[name])

  const tables = {
    'README.md': between(read('README.md'), '### MCP tools\n', '\n## '),
    'README.zh-CN.md': between(read('README.zh-CN.md'), '### MCP 工具\n', '\n## '),
  }
  for (const [file, table] of Object.entries(tables)) {
    const listed = [...table.matchAll(/^\| `([a-z_]+)` \|/gm)].map(match => match[1]).sort()
    expect(listed, `${file} tool table`).toEqual(names)
  }
  for (const file of ['INSTALL.md', 'INSTALL.zh-CN.md', 'SKILL.md']) {
    const text = read(file)
    for (const name of names) expect(text, `${file} should mention ${name}`).toContain('`' + name + '`')
  }
})

it('keeps documented limits in sync with runtime constants and MCP schemas', async () => {
  const connection = await connectMcp(tempProject(), { standalone: true })
  let feedback: ToolArgs
  let wait: ToolArgs
  try {
    const tools = (await connection.client.listTools()).tools
    const argsOf = (name: string) => {
      const tool = tools.find(item => item.name === name)
      if (!tool) throw new Error(`missing tool ${name}`)
      const schema = tool.inputSchema as unknown as { properties?: Record<string, SchemaProp>; required?: string[] }
      return schemaArgs(schema.properties ?? {}, schema.required ?? [])
    }
    feedback = argsOf('get_mobile_feedback')
    wait = argsOf('wait_for_feedback')
  } finally {
    await connection.close()
  }
  expect(feedback.limit).toMatchObject({ min: MIN_FEEDBACK_LIMIT, max: MAX_FEEDBACK_LIMIT })
  expect(wait.timeoutSeconds).toMatchObject({ default: DEFAULT_WAIT_SECONDS, max: MAX_WAIT_SECONDS })
  expect(wait.batchWindowSeconds).toMatchObject({ default: DEFAULT_BATCH_WINDOW_SECONDS, max: MAX_BATCH_WINDOW_SECONDS })

  const en = read('README.md')
  const zh = read('README.zh-CN.md')
  const llms = read('llms.txt')
  const kb = MAX_SCREENSHOT_BYTES / 1024
  const touch = `${MIN_TOUCH_TARGET}×${MIN_TOUCH_TARGET}`
  for (const text of [en, zh, llms]) {
    expect(text).toContain(`JPEG ≤ ${kb}KB`)
    expect(text).toContain(`${CAPTURE_TIMEOUT_MS}ms`)
    expect(text).toContain(`${MAX_CLASSES}`)
    expect(text).toContain(`${MAX_OUTER_HTML}`)
    expect(text).toContain(`${COLLECT_LIMIT}`)
    expect(text).toMatch(new RegExp(touch.replace('×', '\\s*×\\s*')))
  }
  expect(en).toContain('up to ' + MAX_CLASSES + ' classes')
  expect(en).toContain('up to ' + MAX_OUTER_HTML + ' characters of markup')
  expect(en).toContain('last ' + COLLECT_LIMIT + ' console errors')
  expect(en).toContain('last ' + COLLECT_LIMIT + ' failed')
  expect(en).toContain(`touch target smaller than ${MIN_TOUCH_TARGET} × ${MIN_TOUCH_TARGET}px`)
  expect(zh).toContain('最多 ' + MAX_CLASSES + ' 个 class')
  expect(zh).toContain('最多 ' + MAX_OUTER_HTML + ' 字符')
  expect(zh).toContain('最近 ' + COLLECT_LIMIT + ' 条控制台')
  expect(zh).toContain('最近 ' + COLLECT_LIMIT + ' 个失败')
  expect(zh).toContain(`小于 ${touch}px`)
  expect(llms).toContain('up to ' + MAX_CLASSES + ' classes')
  expect(llms).toContain('up to ' + MAX_OUTER_HTML + ' characters')
  expect(llms).toContain('last ' + COLLECT_LIMIT + ' console errors')
  expect(llms).toContain('last ' + COLLECT_LIMIT + ' failed')
  expect(llms).toContain(`smaller than ${touch} px`)

  expect(en).toContain(`Returns the ${DEFAULT_FEEDBACK_LIMIT} most recent open notes`)
  expect(en).toContain(`\`limit\` accepts ${MIN_FEEDBACK_LIMIT} to ${MAX_FEEDBACK_LIMIT}`)
  expect(en).toContain(`\`timeoutSeconds\` defaults to ${DEFAULT_WAIT_SECONDS} (max ${MAX_WAIT_SECONDS})`)
  expect(en).toContain(`\`batchWindowSeconds\` defaults to ${DEFAULT_BATCH_WINDOW_SECONDS} (max ${MAX_BATCH_WINDOW_SECONDS})`)
  expect(en).toContain(`(≤ ${MAX_SUMMARY_LENGTH} chars)`)
  expect(zh).toContain(`读取最近 ${DEFAULT_FEEDBACK_LIMIT} 条待处理批注`)
  expect(zh).toContain(`\`limit\`（${MIN_FEEDBACK_LIMIT}–${MAX_FEEDBACK_LIMIT}）`)
  expect(zh).toContain(`\`timeoutSeconds\` 默认 ${DEFAULT_WAIT_SECONDS}、最大 ${MAX_WAIT_SECONDS}`)
  expect(zh).toContain(`\`batchWindowSeconds\` 默认 ${DEFAULT_BATCH_WINDOW_SECONDS}、最大 ${MAX_BATCH_WINDOW_SECONDS}`)
  expect(zh).toContain(`（≤${MAX_SUMMARY_LENGTH} 字）`)
  expect(llms).toContain(`Return the ${DEFAULT_FEEDBACK_LIMIT} most recent open notes`)
  for (const file of ['INSTALL.md', 'INSTALL.zh-CN.md']) expect(read(file)).toContain(`${CAPTURE_TIMEOUT_MS}ms`)
})

it('references existing workflow diagrams and a reduced-motion poster from both READMEs', () => {
  for (const file of ['README.md', 'README.zh-CN.md']) {
    const text = read(file)
    const svgs = [...text.matchAll(/docs\/(workflow-[\w-]+\.svg)/g)].map(match => match[1]!)
    expect(new Set(svgs).size, `${file} should reference a light and dark diagram`).toBe(2)
    for (const svg of new Set(svgs)) expect(read('docs/' + svg).length, svg).toBeGreaterThan(500)
    expect(text, `${file} should honor reduced motion`).toContain('prefers-reduced-motion: reduce')
    expect(text).toContain('docs/demo-poster.webp')
    expect(text).toContain('docs/demo.gif')
  }
  expect(statSync(join(root, 'docs', 'demo-poster.webp')).size).toBeGreaterThan(500)
})

it('keeps panel preview screenshots in sync with root and plugin READMEs', () => {
  const shared = ['onboarding-light.png', 'onboarding-dark.png', 'active-light.png', 'active-dark.png']
  for (const file of ['README.md', 'README.zh-CN.md', 'plugins/dsh-mobile-review/README.md', 'plugins/dsh-mobile-review/README.zh-CN.md']) {
    const text = read(file)
    for (const name of shared) expect(text, `${file} should reference ${name}`).toContain(`docs/panel-preview/${name}`)
  }
  for (const file of ['plugins/dsh-mobile-review/README.md', 'plugins/dsh-mobile-review/README.zh-CN.md']) {
    const text = read(file)
    for (const name of ['ai-off-light.png', 'ai-off-dark.png']) expect(text, `${file} should reference ${name}`).toContain(`docs/panel-preview/${name}`)
  }
  for (const name of [...shared, 'ai-off-light.png', 'ai-off-dark.png']) {
    expect(statSync(join(root, 'docs', 'panel-preview', name)).size, name).toBeGreaterThan(50_000)
  }
})
