import type { FeedbackRecord } from '../types.js'
import { captureShot, preloadCapture } from './shot.js'
import { fitSheet, highlightTarget } from './viewport.js'

type Snapshot = Omit<FeedbackRecord, 'note' | 'id' | 'type' | 'at'>

export const PANEL = `<div class="pins"></div>
<div class="shade" hidden></div>
<div class="rect" hidden></div>
<section class="sheet" role="dialog" aria-modal="true" aria-label="添加批注" hidden>
  <div class="body">
    <h2></h2>
    <details><summary></summary><pre></pre></details>
    <textarea aria-label="备注" rows="3" maxlength="2000" placeholder="哪里需要调整？"></textarea>
  </div>
  <div class="actions">
    <button class="cancel" type="button">取消</button>
    <button class="send primary" type="button">发送给 AI</button>
  </div>
</section>
<div class="toast" role="status" hidden></div>`

export function createSheet(root: ShadowRoot, onClose: () => void) {
  const sheet = root.querySelector<HTMLElement>('.sheet')!
  const rect = root.querySelector<HTMLElement>('.rect')!
  const shade = root.querySelector<HTMLElement>('.shade')!
  const note = root.querySelector('textarea')!
  const send = root.querySelector<HTMLButtonElement>('.send')!
  const cancel = root.querySelector<HTMLButtonElement>('.cancel')!
  const toast = root.querySelector<HTMLElement>('.toast')!
  const details = root.querySelector('details')!
  let picked: Snapshot | undefined
  let pickedElement: Element | undefined
  let detach: (() => void) | undefined
  let requestId: string
  let timer = 0

  function notify(message: string) {
    clearTimeout(timer)
    toast.textContent = message
    toast.hidden = false
    timer = window.setTimeout(() => { toast.hidden = true }, 3200)
  }

  function close() {
    if (!picked || send.disabled) return
    note.blur()
    detach?.()
    sheet.hidden = shade.hidden = rect.hidden = true
    picked = undefined
    pickedElement = undefined
    onClose()
  }

  function show(snapshot: Snapshot, element: Element) {
    picked = snapshot
    pickedElement = element
    preloadCapture()
    clearTimeout(timer)
    const { target, rect: box, viewport, console: logs, network } = picked
    requestId = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
    sheet.querySelector('h2')!.textContent = target.text || target.selector
    details.open = false
    details.querySelector('summary')!.textContent = [
      target.tag, logs.length && logs.length + ' 条日志', network.length && network.length + ' 个失败请求', '详情',
    ].filter(Boolean).join(' · ')
    details.querySelector('pre')!.textContent = [
      target.selector, '元素 ' + box.w + ' × ' + box.h + '    视口 ' + viewport.w + ' × ' + viewport.h,
      ...logs.map((log) => log.text), ...network.map((req) => req.method + ' ' + req.status + ' ' + req.url),
    ].join('\n')
    toast.hidden = true
    note.value = ''
    send.textContent = '发送给 AI'
    sheet.hidden = shade.hidden = rect.hidden = false
    const release = fitSheet(sheet)
    const unhighlight = highlightTarget(rect, element)
    detach = () => {
      release()
      unhighlight()
    }
    note.focus({ preventScroll: true })
  }

  send.onclick = async () => {
    if (!picked || send.disabled) return
    send.disabled = cancel.disabled = note.readOnly = true
    send.textContent = '发送中…'
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 12_000)
    const screenshot = await captureShot(pickedElement, picked.rect)
    let sent = false
    try {
      const response = await fetch('/_mobile_review_/feedback', {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ ...picked, requestId, note: note.value.trim(), ...(screenshot ? { screenshot } : {}) }),
      })
      sent = response.ok && !!(await response.json()).id
    } catch {
      sent = false
    } finally {
      clearTimeout(timeout)
      send.disabled = cancel.disabled = note.readOnly = false
    }
    if (!sent) {
      send.textContent = '发送失败，重试'
      return
    }
    close()
    notify('批注已发到电脑')
  }
  cancel.onclick = close
  sheet.onkeydown = (event) => {
    event.stopPropagation()
    if (event.key === 'Escape') close()
  }
  return { show, notify }
}
