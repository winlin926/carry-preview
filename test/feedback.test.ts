import { expect, it } from 'vitest'
import { feedbackFrom } from '../src/feedback.js'

it('rejects empty targets and bounds the data included in a report', () => {
  for (const invalid of [null, false, '', {}, { target: { selector: ' ' } }]) {
    expect(feedbackFrom(invalid)).toBeUndefined()
  }
  const long = 'a'.repeat(3000)
  const item = feedbackFrom({
    target: { selector: '#ok', classes: Array(16).fill(long), outerHTML: long }, note: long,
    rect: { x: 1.7, w: 'bad' }, console: Array(40).fill({ text: long }),
    network: [{ url: long, status: 500 }], viewport: { dpr: Infinity, visual: { scale: -1 } },
  })!
  expect(item.note).toHaveLength(2000)
  expect(item.target.classes).toHaveLength(8)
  expect(item.target.classes[0]).toHaveLength(100)
  expect(item.target.outerHTML).toHaveLength(400)
  expect(item.rect).toMatchObject({ x: 2, w: 0 })
  expect(item.console).toHaveLength(20)
  expect(item.console[0]?.text).toHaveLength(500)
  expect(item.network[0]?.url).toHaveLength(400)
  expect(item.viewport).toMatchObject({ dpr: 0, visual: { scale: 1 } })
})
