/** Records appended to .mobile-review/events.jsonl, one JSON per line. */

export interface SourceLocation {
  file: string
  line?: number
  column?: number
}

export interface FrameworkInfo {
  name: 'react' | 'vue' | 'svelte' | 'astro'
  /** Component chain from root to the component that rendered the element. */
  components: string[]
  source?: SourceLocation
}

export interface TargetInfo {
  selector: string
  tag: string
  id?: string
  classes: string[]
  text: string
  /** Element markup with input values stripped, capped at 400 chars. */
  outerHTML: string
  /** High-signal computed styles (display, position, typography, box, overflow, z-index). */
  styles?: Record<string, string>
  /** Best-effort framework component chain and source location, dev builds only. */
  framework?: FrameworkInfo
}

export interface RectInfo {
  x: number
  y: number
  w: number
  h: number
}

export interface ViewportInfo {
  w: number
  h: number
  dpr: number
  /** env(safe-area-inset-*) in CSS px; all zero unless the page opts into viewport-fit=cover. */
  safeArea: { t: number; r: number; b: number; l: number }
  viewportFit: boolean
  /** window.visualViewport, so an AI can tell when the soft keyboard shrinks the visible area. */
  visual?: { w: number; h: number; offsetTop: number; scale: number }
}

export interface ConsoleEntry {
  level: string
  text: string
  at: number
}

export interface NetworkEntry {
  method: string
  url: string
  status: number
  ok: boolean
  ms: number
}

export interface Diagnostics {
  /** documentElement.scrollWidth exceeds the viewport width. */
  pageOverflowX: boolean
  /** The annotated element extends past the right edge of the viewport. */
  elementOffscreenRight: boolean
  /** The element looks like a tap target (button, link, form control, role, tabindex). */
  interactive: boolean
  /** Interactive element smaller than 44 × 44 CSS px. */
  smallTouchTarget: boolean
}

export interface Screenshot {
  mime: string
  /** Base64 image data without the data URL prefix. */
  data: string
}

export interface FeedbackRecord {
  type: 'feedback'
  id: string
  at: number
  url: string
  note: string
  target: TargetInfo
  rect: RectInfo
  viewport: ViewportInfo
  console: ConsoleEntry[]
  network: NetworkEntry[]
  ua: string
  diagnostics?: Diagnostics
  screenshot?: Screenshot
}

export interface AckRecord {
  type: 'ack'
  id: string
  at: number
  by: 'mcp'
  summary?: string
}

export interface SessionRecord {
  type: 'session'
  at: number
  cwd: string
  upstream: number
  cmd: string
}

export type EventRecord = FeedbackRecord | AckRecord | SessionRecord

export interface StateFile {
  v: 1
  port: number
  upstream: number
  upstreamHost?: string
  path?: string
  warning?: string
  token: string
  startedAt: number
  stoppedAt?: number
  pid: number
  urls: { local: string; lan: string[]; public?: string }
}
