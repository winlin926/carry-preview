import type { ViewportInfo } from '../types.js'

export function viewport(root: ShadowRoot): ViewportInfo {
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'
  root.append(probe)
  const style = getComputedStyle(probe)
  const px = (value: string) => Math.round(parseFloat(value) || 0)
  const safeArea = {
    t: px(style.paddingTop), r: px(style.paddingRight), b: px(style.paddingBottom), l: px(style.paddingLeft),
  }
  probe.remove()
  const view = window.visualViewport
  const meta = document.querySelector('meta[name="viewport"]')
  return {
    w: innerWidth, h: innerHeight, dpr: devicePixelRatio, safeArea,
    viewportFit: /viewport-fit\s*=\s*cover/i.test(meta?.getAttribute('content') ?? ''),
    visual: view ? {
      w: Math.round(view.width), h: Math.round(view.height), offsetTop: Math.round(view.offsetTop), scale: view.scale,
    } : undefined,
  }
}

export function highlightTarget(rect: HTMLElement, element: Element): () => void {
  const highlight = () => {
    const bounds = element.getBoundingClientRect()
    rect.hidden = !element.isConnected
    rect.style.left = bounds.left + 'px'
    rect.style.top = bounds.top + 'px'
    rect.style.width = bounds.width + 'px'
    rect.style.height = bounds.height + 'px'
  }
  highlight()
  window.addEventListener('resize', highlight)
  window.addEventListener('scroll', highlight, true)
  return () => {
    window.removeEventListener('resize', highlight)
    window.removeEventListener('scroll', highlight, true)
  }
}

export function fitSheet(sheet: HTMLElement): () => void {
  const view = window.visualViewport
  function fit() {
    const height = view?.height ?? innerHeight
    const width = view?.width ?? innerWidth
    sheet.style.bottom = Math.max(0, innerHeight - height - (view?.offsetTop ?? 0)) + 'px'
    sheet.style.left = (view?.offsetLeft ?? 0) + width / 2 + 'px'
    sheet.style.width = width + 'px'
    sheet.style.maxHeight = Math.max(0, height - 8) + 'px'
    sheet.classList.toggle('compact', height < 340)
  }
  fit()
  window.addEventListener('resize', fit)
  view?.addEventListener('resize', fit)
  view?.addEventListener('scroll', fit)
  return () => {
    window.removeEventListener('resize', fit)
    view?.removeEventListener('resize', fit)
    view?.removeEventListener('scroll', fit)
  }
}
