import { expect, it } from 'vitest'
import { feedbackFrom } from '../src/feedback.js'

it('rejects empty targets and bounds the data included in a report', () => {
  for (const invalid of [null, false, '', {}, { target: { selector: ' ' } }]) {
    expect(feedbackFrom(invalid)).toBeUndefined()
  }
  const long = 'a'.repeat(3000)
  const item = feedbackFrom({
    target: {
      selector: '#ok', classes: Array(30).fill(long), outerHTML: long,
      styles: { display: 'flex', fontSize: '16px', bogus: 'ignored' },
      framework: {
        name: 'react', components: Array(20).fill(long),
        source: { file: long, line: 12, column: 3 },
      },
    },
    note: long,
    rect: { x: 1.7, w: 'bad' }, console: Array(40).fill({ text: long }),
    network: [{ url: long, status: 500 }], viewport: { dpr: Infinity, visual: { scale: -1 } },
    diagnostics: { pageOverflowX: true, elementOffscreenRight: true, interactive: true, smallTouchTarget: true },
  })!
  expect(item.note).toHaveLength(2000)
  expect(item.target.classes).toHaveLength(24)
  expect(item.target.classes[0]).toHaveLength(160)
  expect(item.target.outerHTML).toHaveLength(400)
  expect(item.target.styles).toEqual({ display: 'flex', fontSize: '16px' })
  expect(item.target.framework?.name).toBe('react')
  expect(item.target.framework?.components).toHaveLength(12)
  expect(item.target.framework?.components[0]).toHaveLength(80)
  expect(item.target.framework?.source?.file).toHaveLength(300)
  expect(item.diagnostics).toEqual({
    pageOverflowX: true, elementOffscreenRight: true, interactive: true, smallTouchTarget: true,
  })
  expect(item.rect).toMatchObject({ x: 2, w: 0 })
  expect(item.console).toHaveLength(20)
  expect(item.console[0]?.text).toHaveLength(500)
  expect(item.network[0]?.url).toHaveLength(400)
  expect(item.viewport).toMatchObject({ dpr: 0, visual: { scale: 1 } })
})

it('accepts a small image screenshot and drops oversized or malformed ones', () => {
  const target = { selector: '#ok' }
  const small = Buffer.alloc(128, 7).toString('base64')
  const kept = feedbackFrom({ target, screenshot: 'data:image/jpg;base64,' + small })!
  expect(kept.screenshot).toEqual({ mime: 'image/jpeg', data: small })
  const big = Buffer.alloc(60 * 1024 + 1, 7).toString('base64')
  expect(feedbackFrom({ target, screenshot: 'data:image/jpeg;base64,' + big })?.screenshot).toBeUndefined()
  expect(feedbackFrom({ target, screenshot: 'data:text/html;base64,' + small })?.screenshot).toBeUndefined()
  expect(feedbackFrom({ target, screenshot: 'not-a-data-url' })?.screenshot).toBeUndefined()
  expect(feedbackFrom({ target, target2: 1, framework: undefined })?.target.framework).toBeUndefined()
})
