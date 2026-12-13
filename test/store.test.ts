import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { Store } from '../src/store.js'
import type { FeedbackRecord, StateFile } from '../src/types.js'

function record(id: string): FeedbackRecord {
  return {
    type: 'feedback',
    id,
    at: Date.now(),
    url: '/',
    note: 'note ' + id,
    target: { selector: '#a', tag: 'div', classes: [], text: '', outerHTML: '' },
    rect: { x: 0, y: 0, w: 10, h: 10 },
    viewport: { w: 390, h: 844, dpr: 3, safeArea: { t: 0, r: 0, b: 34, l: 0 }, viewportFit: true },
    console: [],
    network: [],
    ua: 'test',
  }
}

it('round-trips feedback and acks', () => {
  const dir = mkdtempSync(join(tmpdir(), 'carry-store-'))
  const store = new Store(dir)
  store.append(record('a'))
  store.append(record('b'))
  expect(store.feedback().items.map((item) => item.id)).toEqual(['a', 'b'])
  store.ack('a')
  const { items, resolved } = store.feedback()
  expect(items.length).toBe(2)
  expect(resolved.has('a')).toBe(true)
  expect(readFileSync(store.eventsPath, 'utf8').trim().split('\n').length).toBe(3)
})

it('skips a torn line instead of failing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'carry-store-'))
  const store = new Store(dir)
  writeFileSync(store.eventsPath, JSON.stringify(record('a')) + '\n{ broken\n')
  expect(store.readAll().map((item) => (item as FeedbackRecord).id)).toEqual(['a'])
})

it('keeps the gitignore marker with the log', () => {
  const dir = mkdtempSync(join(tmpdir(), 'carry-store-'))
  const store = new Store(dir)
  store.append(record('a'))
  expect(readFileSync(join(dir, '.gitignore'), 'utf8').trim()).toBe('*')
})

it('preserves feedback beyond the former rotation limit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'carry-store-unbounded-'))
  const store = new Store(dir)
  for (let index = 0; index < 2000; index += 1) store.append(record(String(index).padStart(4, '0')))

  expect(readFileSync(store.eventsPath, 'utf8').length).toBeGreaterThan(512 * 1024)
  expect(store.feedback().items).toHaveLength(2000)
  expect(store.feedback().items[0]?.id).toBe('0000')
  expect(store.feedback().items.at(-1)?.id).toBe('1999')
})

it('replaces run state atomically without leaving temporary files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'carry-store-state-'))
  const store = new Store(dir)
  const state: StateFile = {
    v: 1,
    port: 5181,
    upstream: 5173,
    token: 'next',
    startedAt: Date.now(),
    pid: process.pid,
    urls: { local: 'http://127.0.0.1:5181/', lan: [] },
  }

  store.writeState({ ...state, port: 5180 })
  store.writeState(state)

  expect(store.readState()).toEqual(state)
  expect(readdirSync(dir).sort()).toEqual(['.gitignore', 'state.json'])
})
