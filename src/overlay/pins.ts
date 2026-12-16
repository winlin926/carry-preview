import type { RectInfo } from '../types.js'

export interface PinItem {
  id: string
  path: string
  at: number
  note: string
  selector: string
  rect: RectInfo
  resolved: boolean
  summary?: string
}

const PATH = '/_mobile_review_/feedback'
const EVENTS = '/_mobile_review_/events'

/** Numbered pins for feedback on this pathname; updates arrive over SSE and survive reloads. */
export function installPins(root: ShadowRoot, notify: (text: string) => void): void {
  const layer = root.querySelector<HTMLElement>('.pins')!
  let page = location.pathname
  let items: PinItem[] = []
  let ready = false
  const known = new Map<string, boolean>()

  function visible(list: PinItem[]): PinItem[] {
    return list.filter((item) => item.path === page)
  }

  function position(): void {
    for (const pin of Array.from(layer.children) as HTMLElement[]) {
      const item = items.find((entry) => entry.id === pin.dataset.id)
      if (!item) continue
      let box: RectInfo = item.rect
      try {
        const element = document.querySelector(item.selector)
        if (element) {
          const bounds = element.getBoundingClientRect()
          if (bounds.width > 0 || bounds.height > 0) box = { x: bounds.x, y: bounds.y, w: bounds.width, h: bounds.height }
        }
      } catch {}
      pin.style.left = box.x + box.w / 2 + 'px'
      pin.style.top = box.y + 'px'
    }
  }

  let scheduled = false
  const schedule = () => {
    if (location.pathname !== page) syncPage()
    if (scheduled) return
    scheduled = true
    requestAnimationFrame(() => {
      scheduled = false
      position()
    })
  }

  function label(item: PinItem, index: number): string {
    const number = '#' + (index + 1)
    if (item.resolved) return number + ' 已修复' + (item.summary ? '：' + item.summary : '')
    return number + ' 待处理' + (item.note ? '：' + item.note : '')
  }

  function render(): void {
    const list = visible(items)
    layer.textContent = ''
    for (const [index, item] of list.entries()) {
      const pin = document.createElement('button')
      pin.type = 'button'
      pin.className = 'pin' + (item.resolved ? ' resolved' : '')
      pin.textContent = String(index + 1)
      pin.dataset.id = item.id
      pin.setAttribute('aria-label', '批注 ' + label(item, index).slice(1))
      pin.onclick = () => notify(label(item, index))
      layer.append(pin)
    }
    position()
  }

  function apply(next: PinItem[]): void {
    page = location.pathname
    if (ready) {
      const list = visible(next)
      for (const [index, item] of list.entries()) {
        if (item.resolved && known.get(item.id) === false) notify(label(item, index))
      }
    }
    for (const item of next) known.set(item.id, item.resolved)
    items = next
    ready = true
    render()
  }

  async function refresh(): Promise<void> {
    const requested = page
    try {
      const response = await fetch(PATH + '?path=' + encodeURIComponent(requested), { headers: { accept: 'application/json' } })
      if (response.ok && requested === page) apply(((await response.json()) as { items?: PinItem[] }).items ?? [])
    } catch {}
  }

  function syncPage(): void {
    if (location.pathname === page) return
    page = location.pathname
    render()
    void refresh()
  }

  window.addEventListener('scroll', schedule, true)
  window.addEventListener('resize', schedule)
  window.addEventListener('popstate', syncPage)
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = history[method] as (...args: unknown[]) => unknown
    ;(history as unknown as Record<string, (...args: unknown[]) => unknown>)[method] = function (this: History, ...args: unknown[]) {
      const result = original.apply(this, args)
      syncPage()
      return result
    }
  }
  void refresh()
  if (typeof EventSource !== 'undefined') {
    const source = new EventSource(EVENTS)
    source.addEventListener('update', (event) => {
      try {
        apply((JSON.parse((event as MessageEvent).data) as { items?: PinItem[] }).items ?? [])
      } catch {}
    })
  }
}
