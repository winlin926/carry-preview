import { randomUUID } from 'node:crypto'
import type { ConsoleEntry, FeedbackRecord, NetworkEntry, TargetInfo } from './types.js'

function text(value: unknown, limit: number): string {
  return typeof value === 'string' ? value.slice(0, limit) : ''
}

function round(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0
}

function targetFrom(value: unknown): TargetInfo {
  const raw = (value ?? {}) as Record<string, unknown>
  const classes = Array.isArray(raw.classes) ? raw.classes.filter((item) => typeof item === 'string').slice(0, 8) : []
  return {
    selector: text(raw.selector, 300),
    tag: text(raw.tag, 40),
    id: text(raw.id, 80) || undefined,
    classes: classes.map((item) => text(item, 100)),
    text: text(raw.text, 200),
    outerHTML: text(raw.outerHTML, 400),
  }
}

function consoleFrom(value: unknown): ConsoleEntry[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, 20).map((item) => {
    const raw = (item ?? {}) as Record<string, unknown>
    return { level: text(raw.level, 20), text: text(raw.text, 500), at: round(raw.at) }
  })
}

function networkFrom(value: unknown): NetworkEntry[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, 20).map((item) => {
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
  }
}
