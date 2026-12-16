import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const DEFAULTS = Object.freeze({
  defaultTunnel: 'off',
  skillMode: 'all',
  customInstructions: '',
  mcpMode: 'connector',
})

const TUNNEL_LABELS = { auto: '自动公网', tailscale: 'Tailscale', cloudflare: 'Cloudflare' }

export function configValue(config, key) {
  const field = config?.[key]
  let value = field
  if (field && typeof field.get === 'function') {
    try {
      value = field.get()
    } catch {
      value = undefined
    }
  }
  const fallback = DEFAULTS[key]
  if (value === undefined || value === null) return fallback
  if (key === 'customInstructions') return typeof value === 'string' ? value.slice(0, 2000) : fallback
  return value
}

function parseSkill(text) {
  let description = ''
  let body = text
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  if (match) {
    const line = /^description:\s*(.*)$/m.exec(match[1])
    if (line) {
      description = line[1].trim()
      if ((description.startsWith('"') && description.endsWith('"')) ||
          (description.startsWith("'") && description.endsWith("'"))) {
        description = description.slice(1, -1)
      }
    }
    body = text.slice(match[0].length)
  }
  if (!description) description = "Preview a local Web / H5 frontend project on the user's phone, read element notes, and mark them resolved after fixing. Not for native app binaries or mini-programs."
  return { description, body: body.trim() }
}

let cachedSkill
function readSkill() {
  if (cachedSkill) return cachedSkill
  for (const url of [new URL('./SKILL.md', import.meta.url), new URL('../../../SKILL.md', import.meta.url)]) {
    try {
      const text = readFileSync(fileURLToPath(url), 'utf8')
      if (text.trim()) {
        cachedSkill = parseSkill(text)
        return cachedSkill
      }
    } catch {}
  }
  cachedSkill = parseSkill('')
  return cachedSkill
}

export function appendedRules(config) {
  const sections = []
  const tunnel = configValue(config, 'defaultTunnel')
  if (tunnel !== 'off') {
    sections.push('## 默认连接方式\n启动预览时默认传入 tunnel="' + tunnel + '"（' + (TUNNEL_LABELS[tunnel] ?? tunnel) +
      '）。如果该通道不可用，提示用户并回退到同一 Wi-Fi。')
  }
  const custom = configValue(config, 'customInstructions').trim()
  if (custom) sections.push('## 项目补充要求\n' + custom)
  return sections.length ? '\n\n' + sections.join('\n\n') : ''
}

export function promptText(config, projectDirExpression) {
  if (configValue(config, 'mcpMode') === 'paused') return ''
  return '手机预览时，所有 mcp__mobile-review__ 工具调用都带上 projectDir=' + projectDirExpression +
    '。指定子应用时统一用其绝对路径。先确认开发服务就绪，再展示返回的二维码或电脑扫码页。' +
    'mobile-review 只预览本地 HTTP 开发服务提供的 Web / H5 页面；如果当前项目是只构建原生 App 的 iOS/Android 工程、没有 Web 开发服务的 React Native / Flutter 应用或小程序，不要调用预览工具或启动无关服务，先说明限制并给出对应平台的真机运行方式。' +
    appendedRules(config)
}

export function skillVisible(config) {
  return configValue(config, 'mcpMode') !== 'paused' && configValue(config, 'skillMode') !== 'off'
}

export function skillInvocation(config) {
  return configValue(config, 'skillMode') === 'manual'
    ? { modelInvocable: false, userInvocable: true }
    : { modelInvocable: true, userInvocable: true }
}

export function skillContent(config) {
  if (!skillVisible(config)) return ''
  return readSkill().body + appendedRules(config)
}

export function skillCandidate(config) {
  if (!skillVisible(config)) return undefined
  const skill = readSkill()
  return {
    name: 'mobile-review',
    description: skill.description,
    invocation: skillInvocation(config),
    source: 'custom',
    provider: 'mobile-review',
    rank: 500,
    locator: {},
  }
}

export function skillDefinition(config) {
  if (!skillVisible(config)) return undefined
  const skill = readSkill()
  return {
    name: 'mobile-review',
    description: skill.description,
    invocation: skillInvocation(config),
    source: 'custom',
    provider: 'mobile-review',
    content: skill.body + appendedRules(config),
  }
}
