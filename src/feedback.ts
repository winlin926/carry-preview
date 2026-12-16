import { randomUUID } from 'node:crypto'
import {
  COLLECT_LIMIT, MAX_CLASSES, MAX_OUTER_HTML, MAX_SCREENSHOT_BYTES,
} from './limits.js'
import type {
  ConsoleEntry, Diagnostics, FeedbackRecord, FrameworkInfo, NetworkEntry, Screenshot, SourceLocation, TargetInfo,
} from './types.js'

const STYLE_KEYS = [
  'display', 'position', 'fontSize', 'lineHeight', 'color', 'backgroundColor', 'padding', 'margin', 'overflow', 'zIndex',
] as const
const FRAMEWORKS = new Set(['react', 'vue', 'svelte', 'astro'])

function text(value: unknown, limit: number): string {
  return typeof value === 'string' ? value.slice(0, limit) : ''
}

function round(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0
}

function positive(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : undefined
}

function sourceFrom(value: unknown): SourceLocation | undefined {
  if (!value || typeof value !== 'object') return
  const raw = value as Record<string, unknown>
  const file = text(raw.file, 300).trim()
  if (!file) return
  const line = positive(raw.line)
  const column = positive(raw.column)
  return { file, ...(line ? { line } : {}), ...(column ? { column } : {}) }
}

function frameworkFrom(value: unknown): FrameworkInfo | undefined {
  if (!value || typeof value !== 'object') return
  const raw = value as Record<string, unknown>
  if (typeof raw.name !== 'string' || !FRAMEWORKS.has(raw.name)) return
  const components = Array.isArray(raw.components)
    ? raw.components.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
      .slice(0, 12).map((item) => item.slice(0, 80))
    : []
  const source = sourceFrom(raw.source)
  if (components.length === 0 && !source) return
  return {
    name: raw.name as FrameworkInfo['name'], components, ...(source ? { source } : {}),
  }
}

function stylesFrom(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object') return
  const raw = value as Record<string, unknown>
  const styles: Record<string, string> = {}
  for (const key of STYLE_KEYS) {
    const entry = raw[key]
    if (typeof entry === 'string' && entry.trim()) styles[key] = entry.trim().slice(0, 120)
  }
  return Object.keys(styles).length > 0 ? styles : undefined
}

function diagnosticsFrom(value: unknown): Diagnostics | undefined {
  if (!value || typeof value !== 'object') return
  const raw = value as Record<string, unknown>
  return {
    pageOverflowX: raw.pageOverflowX === true,
    elementOffscreenRight: raw.elementOffscreenRight === true,
    interactive: raw.interactive === true,
    smallTouchTarget: raw.smallTouchTarget === true,
  }
}

function screenshotFrom(value: unknown): Screenshot | undefined {
  if (typeof value !== 'string') return
  const match = /^data:(image\/(?:jpeg|jpg|webp|png));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value)
  if (!match) return
  const mime = match[1] === 'image/jpg' ? 'image/jpeg' : match[1]!
  const data = match[2]!
  if (Buffer.byteLength(data, 'base64') > MAX_SCREENSHOT_BYTES) return
  return { mime, data }
}

function targetFrom(value: unknown): TargetInfo {
  const raw = (value ?? {}) as Record<string, unknown>
  const classes = Array.isArray(raw.classes)
    ? raw.classes.filter((item): item is string => typeof item === 'string').slice(0, MAX_CLASSES)
      .map((item) => text(item, 160))
    : []
  const styles = stylesFrom(raw.styles)
  const framework = frameworkFrom(raw.framework)
  return {
    selector: text(raw.selector, 300),
    tag: text(raw.tag, 40),
    id: text(raw.id, 80) || undefined,
    classes,
    text: text(raw.text, 200),
    outerHTML: text(raw.outerHTML, MAX_OUTER_HTML),
    ...(styles ? { styles } : {}),
    ...(framework ? { framework } : {}),
  }
}

function consoleFrom(value: unknown): ConsoleEntry[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, COLLECT_LIMIT).map((item) => {
    const raw = (item ?? {}) as Record<string, unknown>
    return { level: text(raw.level, 20), text: text(raw.text, 500), at: round(raw.at) }
  })
}

function networkFrom(value: unknown): NetworkEntry[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, COLLECT_LIMIT).map((item) => {
    const raw = (item ?? {}) as Record<string, unknown>
    return {
      method: text(raw.method, 10),
      url: text(raw.url, 400),
      status: round(raw.status),
      ok: raw.ok === true,
      ms: round(raw.ms),
    }
  })
}

function visualFrom(value: unknown): { visual?: { w: number; h: number; offsetTop: number; scale: number } } {
  if (!value || typeof value !== 'object') return {}
  const raw = value as Record<string, unknown>
  const scale = typeof raw.scale === 'number' && Number.isFinite(raw.scale) && raw.scale > 0 ? raw.scale : 1
  return { visual: { w: round(raw.w), h: round(raw.h), offsetTop: round(raw.offsetTop), scale } }
}

export function requestIdOf(value: unknown): string | undefined {
  if (!value || typeof value !== 'object' || !('requestId' in value)) return
  const key = value.requestId
  return typeof key === 'string' && /^\d{1,10}(-\d{1,10}){3}$/.test(key) ? key : undefined
}

export function feedbackFrom(value: unknown): FeedbackRecord | undefined {
  if (!value || typeof value !== 'object') return
  const raw = value as Record<string, unknown>
  const target = targetFrom(raw.target)
  if (!target.selector.trim()) return
  const viewport = (raw.viewport ?? {}) as Record<string, unknown>
  const safe = (viewport.safeArea ?? {}) as Record<string, unknown>
  const rect = (raw.rect ?? {}) as Record<string, unknown>
  const diagnostics = diagnosticsFrom(raw.diagnostics)
  const screenshot = screenshotFrom(raw.screenshot)
  return {
    type: 'feedback',
    id: randomUUID(),
    at: Date.now(),
    url: text(raw.url, 600),
    note: text(raw.note, 2000),
    target,
    rect: { x: round(rect.x), y: round(rect.y), w: round(rect.w), h: round(rect.h) },
    viewport: {
      w: round(viewport.w),
      h: round(viewport.h),
      dpr: typeof viewport.dpr === 'number' && Number.isFinite(viewport.dpr) ? viewport.dpr : 0,
      safeArea: { t: round(safe.t), r: round(safe.r), b: round(safe.b), l: round(safe.l) },
      viewportFit: viewport.viewportFit === true,
      ...visualFrom(viewport.visual),
    },
    console: consoleFrom(raw.console),
    network: networkFrom(raw.network),
    ua: text(raw.ua, 300),
    ...(diagnostics ? { diagnostics } : {}),
    ...(screenshot ? { screenshot } : {}),
  }
}
