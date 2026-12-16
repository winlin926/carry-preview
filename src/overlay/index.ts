import { installCollectors, type Collector } from './collect.js'
import { installPins } from './pins.js'
import { createSheet, PANEL } from './sheet.js'
import { STYLE } from './style.js'
import { diagnosticsOf, rectOf, targetOf } from './target.js'
import { viewport } from './viewport.js'

const HOST_ID = 'mobile-review-root'
const BUTTON = `<button type="button" class="ball" aria-label="批注这个页面" aria-pressed="false">
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <path d="M4 9V6a2 2 0 0 1 2-2h3m6 0h3a2 2 0 0 1 2 2v3M4 15v3a2 2 0 0 0 2 2h3m6 0h3a2 2 0 0 0 2-2v-3"/>
    <circle cx="12" cy="12" r="2.7"/>
  </svg>
</button>
<div class="hint" role="status" hidden>轻点要批注的元素</div>`

function draggable(ball: HTMLButtonElement, toggle: () => void) {
  let drag: { id: number; x: number; y: number; left: number; top: number } | undefined
  let moved = false
  ball.onpointerdown = (event) => {
    if (!event.isPrimary) return
    const box = ball.getBoundingClientRect()
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: box.left, top: box.top }
    ball.setPointerCapture(event.pointerId)
    moved = false
  }
  ball.onpointermove = (event) => {
    if (drag?.id !== event.pointerId) return
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    if (!moved && Math.hypot(dx, dy) < 7) return
    moved = true
    ball.style.left = drag.left + dx + 'px'
    ball.style.setProperty('--y', drag.top + dy + 'px')
  }
  ball.onlostpointercapture = () => {
    drag = undefined
    if (!moved) return
    ball.classList.toggle('left', ball.getBoundingClientRect().left + ball.offsetWidth / 2 < innerWidth / 2)
    ball.style.left = ''
  }
  ball.onclick = (event) => {
    if (!moved || event.detail === 0) toggle()
    moved = false
  }
}

function mount(collector: Collector) {
  if (document.getElementById(HOST_ID) || !document.body) return
  const host = document.createElement('div')
  host.id = HOST_ID
  host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647'
  const root = host.attachShadow({ mode: 'open' })
  root.innerHTML = '<style>' + STYLE + '</style>' + BUTTON + PANEL
  document.body.append(host)
  const ball = root.querySelector<HTMLButtonElement>('.ball')!
  const hint = root.querySelector<HTMLElement>('.hint')!
  const panel = createSheet(root, () => { ball.hidden = false })
  installPins(root, panel.notify)
  let armed = false
  let press: { id: number; x: number; y: number } | undefined

  function arm(value: boolean) {
    armed = value
    press = undefined
    ball.setAttribute('aria-pressed', String(value))
    hint.hidden = !value
  }
  draggable(ball, () => arm(!armed))

  const outside = (event: Event) => armed && event.target !== host
  window.addEventListener('pointerdown', (event) => {
    if (!outside(event)) return
    event.stopImmediatePropagation()
    press = event.isPrimary ? { id: event.pointerId, x: event.clientX, y: event.clientY } : undefined
  }, true)
  window.addEventListener('pointermove', (event) => {
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8) press = undefined
  }, true)
  window.addEventListener('pointercancel', () => { press = undefined }, true)
  window.addEventListener('pointerup', (event) => {
    if (!outside(event)) return
    event.stopImmediatePropagation()
    if (press?.id !== event.pointerId) press = undefined
  }, true)
  for (const type of ['mousedown', 'mouseup', 'touchstart', 'touchend'] as const) {
    window.addEventListener(type, (event) => {
      if (!outside(event)) return
      event.stopImmediatePropagation()
      if (type === 'mousedown') event.preventDefault()
    }, { capture: true, passive: type.startsWith('touch') })
  }
  // Capture the native click so a tap never activates the selected link or form control.
  window.addEventListener('click', (event) => {
    if (!outside(event)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (!press) return
    const element = document.elementFromPoint(event.clientX, event.clientY)
    if (!element || element === host) return
    const bounds = element.getBoundingClientRect()
    const snapshot = {
      target: targetOf(element), rect: rectOf(bounds), viewport: viewport(root),
      diagnostics: diagnosticsOf(element, bounds),
      url: location.href, console: collector.console(), network: collector.network(), ua: navigator.userAgent,
    }
    arm(false)
    ball.hidden = true
    panel.show(snapshot, element)
  }, true)
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && armed) arm(false)
  }, true)
}

if (window.top === window.self) {
  const collector = installCollectors(window)
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(collector))
  else mount(collector)
}
