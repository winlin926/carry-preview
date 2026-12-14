import { expect, it } from 'vitest'
import { joinSelector } from '../src/overlay/target.js'

it('drops whole ancestor parts instead of cutting a selector mid-token', () => {
  const parts = ['#root', 'section:nth-of-type(2)', 'div:nth-of-type(1)', 'button:nth-of-type(3)']
  const full = parts.join(' > ')
  expect(joinSelector(parts)).toBe(full)
  expect(joinSelector(parts, full.length - 1)).toBe(parts.slice(1).join(' > '))
  for (let limit = parts.at(-1)!.length; limit <= full.length; limit += 5) {
    const selector = joinSelector(parts, limit)
    expect(selector.length).toBeLessThanOrEqual(limit)
    expect(full.endsWith(selector)).toBe(true)
    expect(selector.startsWith(' > ')).toBe(false)
  }
})
