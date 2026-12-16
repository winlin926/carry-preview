import type { Diagnostics, RectInfo, TargetInfo } from '../types.js'
import { MAX_CLASSES, MAX_OUTER_HTML, MIN_TOUCH_TARGET } from '../limits.js'
import { frameworkOf } from './framework.js'

const ID_PATTERN = /^[A-Za-z][\w-]*$/
const MAX_SELECTOR = 200
const MAX_ID = 80
const MAX_TESTID = 60
const MAX_STYLE = 120
const INTERACTIVE = [
  'a[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea', 'summary', 'label',
  '[role="button"]', '[role="link"]', '[role="tab"]', '[role="menuitem"]', '[role="checkbox"]',
  '[role="switch"]', '[role="radio"]', '[role="option"]', '[contenteditable=""]', '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(',')
const STYLE_PROPS: ReadonlyArray<readonly [string, string]> = [
  ['display', 'display'], ['position', 'position'], ['fontSize', 'font-size'], ['lineHeight', 'line-height'],
  ['color', 'color'], ['backgroundColor', 'background-color'], ['padding', 'padding'], ['margin', 'margin'],
  ['overflow', 'overflow'], ['zIndex', 'z-index'],
]

function nthOfType(element: Element): string {
  const tag = element.tagName.toLowerCase()
  const parent = element.parentElement
  if (!parent) return tag
  const siblings = Array.from(parent.children).filter((child) => child.tagName === element.tagName)
  if (siblings.length <= 1) return tag
  return tag + ':nth-of-type(' + (siblings.indexOf(element) + 1) + ')'
}

function idOf(element: Element): string | undefined {
  return element.id && element.id.length <= MAX_ID && ID_PATTERN.test(element.id) ? '#' + element.id : undefined
}

/** Join selector parts root to leaf, dropping whole ancestors that would push the result over the limit. */
export function joinSelector(parts: readonly string[], limit = MAX_SELECTOR): string {
  let selector = ''
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const part = parts[index]!
    const next = selector ? part + ' > ' + selector : part
    if (selector && next.length > limit) break
    selector = next
  }
  return selector
}

/** A CSS path a coding agent can paste straight into a file search. */
export function selectorFor(element: Element): string {
  const id = idOf(element)
  if (id) return id
  const testId = element.getAttribute('data-testid')
  if (testId && testId.length <= MAX_TESTID) return '[data-testid="' + CSS.escape(testId) + '"]'
  const parts: string[] = []
  let current: Element | null = element
  for (let depth = 0; current && depth < 5; depth++) {
    const ancestorId = idOf(current)
    if (ancestorId) {
      parts.unshift(ancestorId)
      break
    }
    parts.unshift(nthOfType(current))
    const parent: Element | null = current.parentElement
    if (!parent || parent.tagName === 'BODY' || parent.tagName === 'HTML') break
    current = parent
  }
  return joinSelector(parts)
}

/** Markup with form values removed: a bug report should not carry a typed password. */
export function sanitize(html: string, limit = MAX_OUTER_HTML): string {
  return html.replace(/\svalue=("[^"]*"|'[^']*')/gi, ' value=""').replace(/\s+/g, ' ').trim().slice(0, limit)
}

export function rectOf(rect: DOMRect): RectInfo {
  return { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) }
}

function shorthand(style: CSSStyleDeclaration, name: 'padding' | 'margin'): string {
  const value = style.getPropertyValue(name).trim()
  if (value) return value
  return ['top', 'right', 'bottom', 'left'].map((side) => style.getPropertyValue(name + '-' + side).trim()).join(' ')
}

/** Ten high-signal computed styles; verbose values are clipped to keep reports small. */
export function stylesOf(element: Element): Record<string, string> {
  const style = getComputedStyle(element)
  const styles: Record<string, string> = {}
  for (const [key, prop] of STYLE_PROPS) {
    const value = (prop === 'padding' || prop === 'margin' ? shorthand(style, prop) : style.getPropertyValue(prop)).trim()
    if (value) styles[key] = value.slice(0, MAX_STYLE)
  }
  return styles
}

function interactiveOf(element: Element): boolean {
  try {
    return element.matches(INTERACTIVE)
  } catch {
    return false
  }
}

/** Mobile-specific signals that are easy to miss in a text report. */
export function diagnosticsOf(element: Element, bounds: DOMRect): Diagnostics {
  const interactive = interactiveOf(element)
  return {
    pageOverflowX: document.documentElement.scrollWidth > innerWidth + 1,
    elementOffscreenRight: bounds.right > innerWidth + 1,
    interactive,
    smallTouchTarget: interactive && (bounds.width < MIN_TOUCH_TARGET || bounds.height < MIN_TOUCH_TARGET),
  }
}

export function targetOf(element: Element): TargetInfo {
  const classes = Array.from(element.classList).slice(0, MAX_CLASSES)
  const framework = frameworkOf(element)
  const info: TargetInfo = {
    selector: selectorFor(element),
    tag: element.tagName.toLowerCase(),
    classes,
    text: (element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 200),
    outerHTML: sanitize(element.outerHTML),
    styles: stylesOf(element),
    ...(framework ? { framework } : {}),
  }
  if (element.id) info.id = element.id.slice(0, 80)
  return info
}
