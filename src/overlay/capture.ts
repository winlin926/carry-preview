import { snapdom } from '@zumer/snapdom'
import { CAPTURE_TIMEOUT_MS, MAX_SCREENSHOT_BYTES } from '../limits.js'

interface Box { x: number; y: number; w: number; h: number }

const PAD = 28
const QUALITIES = [0.8, 0.68, 0.56, 0.44, 0.34]

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

function encode(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
}

function scaled(canvas: HTMLCanvasElement, factor: number): HTMLCanvasElement {
  const copy = document.createElement('canvas')
  copy.width = Math.max(1, Math.round(canvas.width * factor))
  copy.height = Math.max(1, Math.round(canvas.height * factor))
  const ctx = copy.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, copy.width, copy.height)
    ctx.drawImage(canvas, 0, 0, copy.width, copy.height)
  }
  return copy
}

/** Capture the target's neighborhood with a red box; JPEG under 60 KiB or undefined. */
async function shot(rect: Box): Promise<string | undefined> {
  const started = Date.now()
  const x = Number.isFinite(rect.x) ? rect.x : 0
  const y = Number.isFinite(rect.y) ? rect.y : 0
  const w = Number.isFinite(rect.w) ? rect.w : 0
  const h = Number.isFinite(rect.h) ? rect.h : 0
  if (w <= 0 || h <= 0) return
  const left = Math.max(0, Math.floor(x - PAD))
  const top = Math.max(0, Math.floor(y - PAD))
  const right = Math.min(innerWidth, Math.ceil(x + w + PAD))
  const bottom = Math.min(innerHeight, Math.ceil(y + h + PAD))
  const width = right - left
  const height = bottom - top
  if (width <= 0 || height <= 0) return
  const dpr = Math.min(2, Math.max(1, Math.round(devicePixelRatio || 1)))
  const capture = await snapdom(document.documentElement, {
    clip: { x: scrollX + left, y: scrollY + top, width, height },
    dpr,
    backgroundColor: '#ffffff',
    exclude: ['#mobile-review-root'],
    excludeMode: 'remove',
  })
  if (Date.now() - started > CAPTURE_TIMEOUT_MS) return
  const source = await capture.toCanvas()
  if (!source.width || !source.height) return
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(source, 0, 0)
  const kx = canvas.width / width
  const ky = canvas.height / height
  const bx = (x - left) * kx
  const by = (y - top) * ky
  const bw = w * kx
  const bh = h * ky
  ctx.fillStyle = 'rgba(229, 72, 77, .08)'
  ctx.fillRect(bx, by, bw, bh)
  ctx.strokeStyle = '#e5484d'
  ctx.lineWidth = Math.max(2, Math.round(2 * kx))
  ctx.strokeRect(bx, by, bw, bh)

  let current = canvas
  for (let round = 0; round < 4; round++) {
    for (const quality of QUALITIES) {
      if (Date.now() - started > CAPTURE_TIMEOUT_MS) return
      const blob = await encode(current, quality)
      if (blob && blob.size <= MAX_SCREENSHOT_BYTES) return dataUrl(blob)
    }
    current = scaled(current, 0.75)
  }
  return undefined
}

;(window as unknown as { __mobileReviewCapture?: (rect: Box) => Promise<string | undefined> }).__mobileReviewCapture = shot
