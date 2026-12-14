import { cpSync, mkdtempSync, rmSync, appendFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { expect, test } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'
import { connectMcp } from './fixtures/client.js'

const terracotta = 'rgb(217, 119, 87)'

let dev: ViteDevServer
let mcp: Awaited<ReturnType<typeof connectMcp>>
let root: string
let local: string
let qrPage: string
let mobile: string | undefined

test.beforeAll(async () => {
  root = mkdtempSync(join(process.cwd(), '.mobile-review-test-mobile-'))
  for (const file of ['index.html', 'style.css']) cpSync(join('test/fixtures/mobile', file), join(root, file))
  dev = await createServer({ root, configFile: false, server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  await dev.listen()
  mcp = await connectMcp(root)
  const result = await mcp.call('start_preview', { projectDir: root, url: dev.resolvedUrls!.local[0] })
  expect(result.isError, result.text).toBeFalsy()
  local = String(result.structuredContent?.local)
  mobile = result.structuredContent?.url as string | undefined
  qrPage = String(result.structuredContent?.qrPage)
  if (mobile) expect(result.content[1]).toMatchObject({ type: 'image', mimeType: 'image/png' })
})

test.afterAll(async () => {
  await mcp?.close()
  await dev?.close()
  if (root) rmSync(root, { recursive: true, force: true, maxRetries: 4 })
})

test('computer QR page and link', async ({ page }) => {
  await page.goto(qrPage)
  await expect(page.getByRole('heading')).toHaveText(basename(root))
  if (mobile) {
    await expect(page.getByRole('link')).toHaveAttribute('href', mobile)
    await expect(page.getByRole('img')).toHaveJSProperty('naturalWidth', 420)
    await expect(page.getByRole('button')).toHaveCSS('background-color', terracotta)
    await page.getByRole('button').tap()
    await expect(page.getByRole('button')).toHaveText(/已复制|手动复制/)
  } else {
    await expect(page.getByRole('img')).toHaveCount(0)
  }
})

test('captures at selection, retries once and hands off to MCP', async ({ page }) => {
  await page.goto(mobile ?? local)
  await expect(page.locator('#status')).toHaveText('已连接')
  const original = page.url()
  expect(new URL(original).searchParams.has('k')).toBe(false)
  await page.locator('.ball').tap()
  await expect(page.locator('.hint')).toBeVisible()
  await page.locator('#submit').tap()
  await expect(page.locator('#count')).toHaveText('已提交 0 次')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.locator('summary').tap()
  await expect(page.locator('pre')).toContainText('/api/missing')
  await page.locator('summary').tap()
  await page.evaluate(() => {
    document.querySelector('#submit')!.textContent = '更新后'
    history.replaceState(null, '', '/later')
    console.error('later error')
  })
  const note = page.getByLabel('备注')
  await note.fill('按钮有点窄')
  await page.route('**/_mobile_review_/feedback', async (route) => {
    const response = await route.fetch()
    expect(response.ok()).toBe(true)
    await route.abort()
  }, { times: 1 })
  const send = page.locator('.send')
  await send.tap()
  await expect(send).toContainText('重试')
  await expect(note).toHaveValue('按钮有点窄')
  await send.tap()
  await expect(page.locator('.toast')).toBeVisible()
  const { items } = (await mcp.call('get_mobile_feedback', { projectDir: root })).json()
  expect(items).toHaveLength(1)
  expect(items[0]).toMatchObject({ note: '按钮有点窄', url: original, target: { selector: '#submit', text: '提交' } })
  expect(items[0].console).toEqual(expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining('验收示例') })]))
  expect(JSON.stringify(items[0])).not.toContain('later error')
  expect(items[0].network[0].url).toBe('/api/missing')
  const resolved = await mcp.call('resolve_feedback', { projectDir: root, ids: [items[0].id] })
  expect(resolved.json().resolved).toBe(1)
  expect((await mcp.call('get_mobile_feedback', { projectDir: root })).json().unresolved).toBe(0)
})

test('Vite CSS hot update preserves input and annotation mode', async ({ page }) => {
  await page.goto(local)
  await expect(page.locator('#status')).toHaveText('已连接')
  await page.locator('#message').fill('保留输入')
  await page.locator('.ball').tap()
  appendFileSync(join(root, 'style.css'), '\n#submit { background: rgb(31, 68, 150) }\n')
  await expect(page.locator('#submit')).toHaveCSS('background-color', 'rgb(31, 68, 150)')
  await expect(page.locator('#message')).toHaveValue('保留输入')
  await expect(page.locator('.hint')).toBeVisible()
})

test('dragging docks without selecting, scrolling does not submit', async ({ page }) => {
  await page.goto(local)
  const ball = page.locator('.ball')
  const box = (await ball.boundingBox())!
  await page.mouse.move(box.x + 24, box.y + 24)
  await page.mouse.down()
  await page.mouse.move(45, 100, { steps: 8 })
  await page.mouse.up()
  await expect.poll(async () => (await ball.boundingBox())!.x).toBeLessThan(30)
  await expect(ball).toHaveAttribute('aria-pressed', 'false')
  await ball.tap()
  await page.mouse.move(140, 300)
  await page.mouse.down()
  await page.mouse.move(140, 180, { steps: 4 })
  await page.mouse.up()
  await page.evaluate(() => window.scrollTo(0, 380))
  await expect(page.locator('.hint')).toBeVisible()
  await page.locator('#bottom').tap()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0)
  await page.locator('.cancel').tap()
  await expect(ball).toBeVisible()
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(colorScheme + ' sheet fits narrow, landscape and reduced visual viewport', async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto(local)
    const ball = page.locator('.ball')
    const icon = ball.locator('path')
    await expect(icon).toHaveCSS('stroke', terracotta)
    await ball.tap()
    await expect(ball).toHaveCSS('background-color', terracotta)
    await expect(icon).toHaveCSS('stroke', 'rgb(255, 255, 255)')
    await page.locator('#submit').tap()
    const send = page.locator('.send')
    await expect(send).toHaveCSS('background-color', terracotta)
    await expect(page.locator('.rect')).toHaveCSS('outline-color', terracotta)
    await expect(page.getByLabel('备注')).toHaveCSS('border-top-color', terracotta)
    await expect(send).toBeInViewport({ ratio: 1 })
    await page.setViewportSize({ width: 640, height: 320 })
    await expect(page.getByRole('dialog')).toHaveCSS('width', '500px')
    await expect(send).toBeInViewport({ ratio: 1 })
    await page.evaluate(() => {
      const view = window.visualViewport!
      Object.defineProperty(view, 'height', { value: 180 })
      Object.defineProperty(view, 'offsetTop', { value: 12 })
      view.dispatchEvent(new Event('resize'))
    })
    const box = (await send.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(192)
    expect(box.y).toBeGreaterThan(12)
    await page.locator('.cancel').tap()
    await expect(page.locator('.ball')).toBeVisible()
  })
}
