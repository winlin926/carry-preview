import type { FrameworkInfo, SourceLocation } from '../types.js'

const MAX_COMPONENTS = 8
const MAX_NAME = 60
const MAX_FILE = 300
const IGNORE_FRAME = /(?:node_modules|\/react-dom(?:\.|[/@])|jsx-dev-runtime|react_stack_bottom_frame|react-stack-bottom-frame|react-stack-top-frame|\/@vite\/|\/@react-refresh|\(native\))/i

function text(value: unknown, limit: number): string | undefined {
  if (typeof value !== 'string') return
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, limit) : undefined
}

function positive(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : undefined
}

function normalizeFile(value: unknown): string | undefined {
  const raw = text(value, 600)
  if (!raw) return
  let file = raw
  if (/^https?:\/\//i.test(file)) {
    try {
      file = new URL(file).pathname
    } catch {}
  } else if (file.startsWith('webpack-internal:///')) {
    file = file.slice('webpack-internal:///'.length)
  }
  file = file.replace(/[?#].*$/, '')
  if (file.startsWith('./')) file = file.slice(2)
  return text(file, MAX_FILE)
}

function baseName(file: string): string {
  return (file.split(/[\\/]/).pop() ?? file).replace(/\.(?:vue|svelte|astro|[cm]?[jt]sx?)$/i, '')
}

/** First user-space frame in a V8/WebKit/Firefox stack string, React internals skipped. */
export function parseStackLocation(stack: string): SourceLocation | undefined {
  if (typeof stack !== 'string' || !stack) return
  for (const line of stack.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('Error')) continue
    if (IGNORE_FRAME.test(trimmed)) continue
    let location = trimmed.startsWith('at ') ? trimmed.slice(3).trim() : trimmed
    const paren = /^.*\s+\((.*)\)$/.exec(location)
    if (paren) {
      location = paren[1]!
    } else {
      const at = location.lastIndexOf('@')
      if (at !== -1) location = location.slice(at + 1)
    }
    const match = /^(.+):(\d+):(\d+)$/.exec(location)
    if (!match) continue
    const file = normalizeFile(match[1])
    if (!file) continue
    const lineNumber = Number(match[2])
    const columnNumber = Number(match[3])
    return {
      file,
      ...(lineNumber > 0 ? { line: lineNumber } : {}),
      ...(columnNumber > 0 ? { column: columnNumber } : {}),
    }
  }
  return undefined
}

function componentName(type: unknown, depth = 0): string | undefined {
  if (!type || depth > 3) return
  if (typeof type === 'function') {
    const fn = type as { displayName?: unknown; name?: unknown }
    return text(fn.displayName, MAX_NAME) ?? text(fn.name, MAX_NAME)
  }
  if (typeof type === 'object') {
    const value = type as Record<string, unknown>
    return text(value.displayName, MAX_NAME) ?? componentName(value.render, depth + 1) ?? componentName(value.type, depth + 1)
  }
  return undefined
}

interface FiberLike {
  tag?: unknown
  type?: unknown
  return?: FiberLike | null
  _debugOwner?: FiberLike | null
  _debugSource?: { fileName?: unknown; lineNumber?: unknown; columnNumber?: unknown } | null
  _debugStack?: { stack?: unknown } | null
  alternate?: FiberLike | null
}

function sourceOfFiber(fiber: FiberLike): SourceLocation | undefined {
  const debug = fiber._debugSource
  if (debug && typeof debug === 'object') {
    const file = normalizeFile(debug.fileName)
    if (file) {
      const line = positive(Number(debug.lineNumber))
      const column = positive(Number(debug.columnNumber))
      return { file, ...(line ? { line } : {}), ...(column ? { column } : {}) }
    }
  }
  const stack = fiber._debugStack
  if (stack && typeof stack === 'object' && typeof stack.stack === 'string') {
    return parseStackLocation(stack.stack)
  }
  return undefined
}

function reactComponents(fiber: FiberLike): string[] {
  const names: string[] = []
  let owner = fiber._debugOwner
  while (owner && typeof owner === 'object' && names.length < MAX_COMPONENTS) {
    const name = componentName(owner.type)
    if (name && names[names.length - 1] !== name) names.push(name)
    owner = owner._debugOwner
  }
  if (names.length === 0) {
    let current = fiber.return
    while (current && typeof current === 'object' && names.length < MAX_COMPONENTS) {
      const name = componentName(current.type)
      if (name && names[names.length - 1] !== name) names.push(name)
      current = current.return
    }
  }
  return names.reverse()
}

function reactSource(fiber: FiberLike): SourceLocation | undefined {
  const own = sourceOfFiber(fiber)
  if (own) return own
  let owner = fiber._debugOwner
  for (let depth = 0; owner && typeof owner === 'object' && depth < MAX_COMPONENTS; depth++) {
    const found = sourceOfFiber(owner)
    if (found) return found
    owner = owner._debugOwner
  }
  return undefined
}

/** Pure helper so React 18/19 fiber extraction can be unit tested without a DOM. */
export function reactInfoFromFiber(value: unknown): FrameworkInfo | undefined {
  if (!value || typeof value !== 'object') return
  const fiber = value as FiberLike
  const components = reactComponents(fiber)
  const source = reactSource(fiber)
  if (components.length === 0 && !source) return
  return { name: 'react', components, ...(source ? { source } : {}) }
}

function reactFiberOf(element: Element): FiberLike | undefined {
  for (const key of Object.keys(element)) {
    if (!/^__(?:reactFiber|reactInternalInstance|reactContainer)\$/.test(key)) continue
    const value = (element as unknown as Record<string, unknown>)[key]
    if (value && typeof value === 'object' && ('tag' in value || 'return' in value)) return value as FiberLike
  }
  return undefined
}

interface VueInstance {
  type?: unknown
  parent?: VueInstance | null
}

/** Pure helper for Vue 3 component instances (`element.__vueParentComponent`). */
export function vueInfoFromInstance(value: unknown): FrameworkInfo | undefined {
  if (!value || typeof value !== 'object') return
  const components: string[] = []
  let source: SourceLocation | undefined
  let current: VueInstance | null | undefined = value as VueInstance
  for (let depth = 0; current && typeof current === 'object' && depth < MAX_COMPONENTS; depth++) {
    const type = current.type && typeof current.type === 'object' ? current.type as Record<string, unknown> : undefined
    const file = normalizeFile(type?.__file)
    const name = text(type?.__name, MAX_NAME) ?? text(type?.name, MAX_NAME) ?? (file ? baseName(file) : undefined)
    if (name && components[components.length - 1] !== name) components.push(name)
    if (!source && file) source = { file }
    current = current.parent && typeof current.parent === 'object' ? current.parent : undefined
  }
  components.reverse()
  if (components.length === 0 && !source) return
  return { name: 'vue', components, ...(source ? { source } : {}) }
}

function vueInfo(element: Element): FrameworkInfo | undefined {
  const record = element as unknown as Record<string, unknown>
  return vueInfoFromInstance(record.__vueParentComponent ?? record.__vueComponent)
}

function svelteInfo(element: Element): FrameworkInfo | undefined {
  const meta = (element as unknown as Record<string, unknown>).__svelte_meta
  if (!meta || typeof meta !== 'object') return
  const loc = (meta as Record<string, unknown>).loc
  if (!loc || typeof loc !== 'object') return
  const raw = loc as Record<string, unknown>
  const file = normalizeFile(raw.file)
  if (!file) return
  const line = positive(raw.line)
  const column = positive(raw.column)
  return { name: 'svelte', components: [], source: { file, ...(line ? { line } : {}), ...(column ? { column } : {}) } }
}

function astroInfo(element: Element): FrameworkInfo | undefined {
  const host = element.closest('[data-astro-source-file]')
  if (!host) return
  const file = normalizeFile(host.getAttribute('data-astro-source-file'))
  if (!file) return
  const match = /^(\d+)(?::(\d+))?/.exec((host.getAttribute('data-astro-source-loc') ?? '').trim())
  const line = match ? Number(match[1]) : 0
  const column = match?.[2] ? Number(match[2]) : 0
  return { name: 'astro', components: [], source: { file, ...(line > 0 ? { line } : {}), ...(column > 0 ? { column } : {}) } }
}

/** Best-effort dev-only framework context; never throws into the selection flow. */
export function frameworkOf(element: Element): FrameworkInfo | undefined {
  const attempts = [
    () => { const fiber = reactFiberOf(element); return fiber ? reactInfoFromFiber(fiber) : undefined },
    () => vueInfo(element),
    () => svelteInfo(element),
    () => astroInfo(element),
  ]
  for (const attempt of attempts) {
    try {
      const info = attempt()
      if (info) return info
    } catch {}
  }
  return undefined
}
