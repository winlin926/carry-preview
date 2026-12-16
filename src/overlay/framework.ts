import type { FrameworkInfo, SourceLocation } from '../types.js'

const MAX_COMPONENTS = 8
const MAX_NAME = 60
const MAX_FILE = 300
const IGNORE_FRAME = /(?:node_modules|\/react-dom(?:\.|[/@])|jsx-dev-runtime|react_stack_bottom_frame|react-stack-bottom-frame|react-stack-top-frame|\/@vite\/|\/@react-refresh|\(native\)|\/_next\/static\/chunks\/|\/static\/js\/bundle\.js(?:[?#:]|$)|\/assets\/index-[\w-]+\.js(?:[?#:]|$))/i
const EXTENSION_OR_ANONYMOUS = /^(?:(?:chrome|moz|safari|safari-web)-extension:|<anonymous>)/i

function text(value: unknown, limit: number): string | undefined {
  if (typeof value !== 'string') return
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, limit) : undefined
}

function positive(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : undefined
}

function read<T = unknown>(target: unknown, key: string): T | undefined {
  if (!target || (typeof target !== 'object' && typeof target !== 'function')) return
  try {
    return (target as Record<string, unknown>)[key] as T | undefined
  } catch {
    return undefined
  }
}

function normalizeFile(value: unknown): string | undefined {
  const raw = text(value, 600)
  if (!raw || EXTENSION_OR_ANONYMOUS.test(raw)) return
  let file = raw
  if (/^file:\/\//i.test(file)) {
    file = file.slice('file://'.length)
  } else if (/^https?:\/\//i.test(file)) {
    try {
      file = new URL(file).pathname
    } catch {}
  } else if (file.startsWith('webpack-internal:///')) {
    file = file.slice('webpack-internal:///'.length)
    file = file.replace(/^\([^)]*\)\//, '')
  }
  file = file.replace(/[?#].*$/, '')
  file = file.replace(/^\/@fs\//, '')
  if (/^\/[A-Za-z]:[\\/]/.test(file)) file = file.slice(1)
  if (file.startsWith('./')) file = file.slice(2)
  return text(file, MAX_FILE)
}

function baseName(file: string): string {
  return (file.split(/[\\/]/).pop() ?? file).replace(/\.(?:vue|svelte|astro|[cm]?[jt]sx?)$/i, '')
}

/**
 * First user-space source file in a V8/WebKit/Firefox stack string, React internals and compiled
 * bundles skipped. Only the file is returned: React 19's `_debugStack` points at compiled output,
 * so its line and column would often send an agent to the wrong source line.
 */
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
    return { file }
  }
  return undefined
}

function componentName(type: unknown, depth = 0): string | undefined {
  if (!type || depth > 3) return
  if (typeof type === 'function') {
    return text(read(type, 'displayName'), MAX_NAME) ?? text(read(type, 'name'), MAX_NAME)
  }
  if (typeof type === 'object') {
    return text(read(type, 'displayName'), MAX_NAME) ?? componentName(read(type, 'render'), depth + 1)
      ?? componentName(read(type, 'type'), depth + 1)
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
  const debug = read<FiberLike['_debugSource']>(fiber, '_debugSource')
  if (debug && typeof debug === 'object') {
    const file = normalizeFile(read(debug, 'fileName'))
    if (file) {
      const line = positive(Number(read(debug, 'lineNumber')))
      const column = positive(Number(read(debug, 'columnNumber')))
      return { file, ...(line ? { line } : {}), ...(column ? { column } : {}) }
    }
  }
  const stack = read<FiberLike['_debugStack']>(fiber, '_debugStack')
  const raw = read(stack, 'stack')
  if (typeof raw === 'string') {
    return parseStackLocation(raw)
  }
  return undefined
}

function reactComponents(fiber: FiberLike): string[] {
  const names: string[] = []
  const seen = new Set<FiberLike>()
  let owner = read<FiberLike>(fiber, '_debugOwner')
  while (owner && typeof owner === 'object' && !seen.has(owner) && names.length < MAX_COMPONENTS) {
    seen.add(owner)
    const name = componentName(read(owner, 'type'))
    if (name && names[names.length - 1] !== name) names.push(name)
    owner = read<FiberLike>(owner, '_debugOwner')
  }
  if (names.length === 0) {
    const visited = new Set<FiberLike>()
    let current = read<FiberLike>(fiber, 'return')
    while (current && typeof current === 'object' && !visited.has(current) && names.length < MAX_COMPONENTS) {
      visited.add(current)
      const name = componentName(read(current, 'type'))
      if (name && names[names.length - 1] !== name) names.push(name)
      current = read<FiberLike>(current, 'return')
    }
  }
  return names.reverse()
}

function reactSource(fiber: FiberLike): SourceLocation | undefined {
  const own = sourceOfFiber(fiber)
  if (own) return own
  const seen = new Set<FiberLike>()
  let owner = read<FiberLike>(fiber, '_debugOwner')
  for (let depth = 0; owner && typeof owner === 'object' && !seen.has(owner) && depth < MAX_COMPONENTS; depth++) {
    seen.add(owner)
    const found = sourceOfFiber(owner)
    if (found) return found
    owner = read<FiberLike>(owner, '_debugOwner')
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
  let keys: string[]
  try {
    keys = Object.keys(element)
  } catch {
    return undefined
  }
  for (const key of keys) {
    if (!/^__(?:reactFiber|reactInternalInstance|reactContainer)\$/.test(key)) continue
    const value = read(element, key)
    if (value && typeof value === 'object' && (read(value, 'tag') !== undefined || read(value, 'return') !== undefined)) {
      return value as FiberLike
    }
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
