import type { RectInfo } from '../types.js'

type Capture = (rect: RectInfo) => Promise<string | undefined>

const PATH = '/_mobile_review_/capture.js'
const TIMEOUT = 800
let loading: Promise<Capture | undefined> | undefined

function load(): Promise<Capture | undefined> {
  const existing = (window as unknown as { __mobileReviewCapture?: Capture }).__mobileReviewCapture
  if (existing) return Promise.resolve(existing)
  return loading ??= new Promise((resolve) => {
    const script = document.createElement('script')
    script.src = PATH
    script.onload = () => {
      const fn = (window as unknown as { __mobileReviewCapture?: Capture }).__mobileReviewCapture
      resolve(typeof fn === 'function' ? fn : undefined)
    }
    script.onerror = () => {
      script.remove()
      loading = undefined
      resolve(undefined)
    }
    document.head.append(script)
  })
}

/** Fetch capture.js while the user writes the note, so send only pays for the capture itself. */
export function preloadCapture(): void {
  void load()
}

/** Lazy, time-boxed screenshot; any failure or slowness degrades to a text-only note. */
export async function captureShot(element: Element | undefined, fallback: RectInfo): Promise<string | undefined> {
  try {
    let rect = fallback
    if (element?.isConnected) {
      const bounds = element.getBoundingClientRect()
      rect = { x: bounds.x, y: bounds.y, w: bounds.width, h: bounds.height }
    }
    const task = load().then((capture) => capture ? capture(rect) : undefined).catch(() => undefined)
    const timeout = new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), TIMEOUT))
    const result = await Promise.race([task, timeout])
    return typeof result === 'string' && result.length <= 90_000 ? result : undefined
  } catch {
    return undefined
  }
}
