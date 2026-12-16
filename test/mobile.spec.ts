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

test('captures at selection, retries once and hands off to MCP', async ({ page, browserName }) => {
  const captureRequests: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/_mobile_review_/capture.js')) captureRequests.push(request.url())
  })
  await page.goto(mobile ?? local)
  await expect(page.locator('#status')).toHaveText('已连接')
  expect(captureRequests).toHaveLength(0)
  const original = page.url()
  expect(new URL(original).searchParams.has('k')).toBe(false)
  await page.locator('.ball').tap()
  await expect(page.locator('.hint')).toBeVisible()
  await page.locator('#submit').tap()
  await expect(page.locator('#count')).toHaveText('已提交 0 次')
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect.poll(() => captureRequests.length).toBe(1)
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
  expect(captureRequests).toHaveLength(1)
  // The note was captured on "/" before replaceState moved the SPA to "/later".
  await expect(page.locator('.pin')).toHaveCount(0)
  await page.evaluate((path) => history.replaceState(null, '', path), new URL(original).pathname)
  await expect(page.locator('.pin')).toHaveText('1')
  const feedback = await mcp.call('get_mobile_feedback', { projectDir: root })
  const { items } = feedback.json()
  expect(items).toHaveLength(1)
  expect(items[0]).toMatchObject({ note: '按钮有点窄', url: original, target: { selector: '#submit', text: '提交' } })
  if (browserName === 'chromium') {
    expect(items[0].screenshot).toMatchObject({ mime: 'image/jpeg', imageIndex: 1 })
    expect(items[0].screenshot.bytes).toBeLessThanOrEqual(60 * 1024)
    expect(feedback.content.some((block: { type: string }) => block.type === 'image')).toBe(true)
  } else if (items[0].screenshot) {
    expect(items[0].screenshot.bytes).toBeLessThanOrEqual(60 * 1024)
  }
  expect(items[0].console).toEqual(expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining('验收示例') })]))
  expect(JSON.stringify(items[0])).not.toContain('later error')
  expect(items[0].network[0].url).toBe('/api/missing')
  const resolved = await mcp.call('resolve_feedback', { projectDir: root, ids: [items[0].id], summary: '已补底部安全区' })
  expect(resolved.json().resolved).toBe(1)
  await expect(page.locator('.pin')).toHaveClass(/resolved/)
  await expect(page.locator('.toast')).toContainText('已补底部安全区')
  expect((await mcp.call('get_mobile_feedback', { projectDir: root })).json().unresolved).toBe(0)
  await page.goto(original)
  await expect(page.locator('.pin')).toHaveClass(/resolved/)
})

test('extracts framework context, styles and mobile diagnostics', async ({ page }) => {
  await page.goto(new URL('/checkout', local).href)
  await expect(page.locator('#status')).toHaveText('已连接')
  await page.evaluate(() => {
    const button = document.querySelector<HTMLButtonElement>('#submit')!
    ;(button as unknown as Record<string, unknown>).__vueParentComponent = {
      type: { __name: 'SubmitButton', __file: '/src/components/SubmitButton.vue' },
      parent: {
        type: { __name: 'CheckoutSheet', __file: '/src/views/CheckoutSheet.vue' },
        parent: { type: { __name: 'App', __file: '/src/App.vue' }, parent: null },
      },
    }
    const tiny = document.createElement('button')
    tiny.id = 'tiny'
    tiny.textContent = 'x'
    tiny.className = Array.from({ length: 30 }, (_, index) => 'c' + index).join(' ')
    tiny.style.cssText = 'position:fixed;left:' + (innerWidth - 50) + 'px;top:420px;width:60px;height:24px;padding:0;min-width:0;z-index:9999'
    document.body.append(tiny)
    Object.defineProperty(document.documentElement, 'scrollWidth', { configurable: true, value: innerWidth + 200 })
  })
  await page.locator('.ball').tap()
  await page.locator('#submit').tap()
  await page.getByLabel('备注').fill('按钮文案不对')
  await page.locator('.send').tap()
  await expect(page.locator('.pin')).toHaveCount(1)
  await page.locator('.ball').tap()
  await page.locator('#tiny').tap()
  await page.getByLabel('备注').fill('点不到')
  await page.locator('.send').tap()
  await expect(page.locator('.pin')).toHaveCount(2)
  const { items } = (await mcp.call('get_mobile_feedback', { projectDir: root, limit: 10 })).json()
  const submit = items.find((item: { target: { selector: string } }) => item.target.selector === '#submit')
  const tiny = items.find((item: { target: { selector: string } }) => item.target.selector === '#tiny')
  expect(submit.target.framework).toEqual({
    name: 'vue',
    components: ['App', 'CheckoutSheet', 'SubmitButton'],
    source: { file: '/src/components/SubmitButton.vue' },
  })
  expect(submit.target.styles).toMatchObject({ fontSize: '19px' })
  expect(submit.target.styles.display).toBeTruthy()
  expect(submit.diagnostics).toMatchObject({ interactive: true, smallTouchTarget: false })
  expect(tiny.target.classes).toHaveLength(24)
  expect(tiny.target.styles.position).toBe('fixed')
  expect(tiny.diagnostics).toEqual({
    pageOverflowX: true, elementOffscreenRight: true, interactive: true, smallTouchTarget: true,
  })
})

test('keeps sending when the screenshot script fails', async ({ page }) => {
  await page.route('**/_mobile_review_/capture.js', (route) => route.abort())
  await page.goto(new URL('/fallback', local).href)
  await expect(page.locator('#status')).toHaveText('已连接')
  await page.locator('.ball').tap()
  await page.locator('#submit').tap()
  await page.getByLabel('备注').fill('没有截图也要能发')
  await page.locator('.send').tap()
  await expect(page.locator('.toast')).toContainText('批注已发到电脑')
  await expect(page.locator('.pin')).toHaveCount(1)
  const { items } = (await mcp.call('get_mobile_feedback', { projectDir: root, limit: 1 })).json()
  expect(items[0]).toMatchObject({ note: '没有截图也要能发', url: expect.stringContaining('/fallback') })
  expect(items[0].screenshot).toBeUndefined()
})

test('keeps pins in sync with SPA route changes', async ({ page }) => {
  await page.goto(new URL('/spa-start', local).href)
  await expect(page.locator('#status')).toHaveText('已连接')
  await page.locator('.ball').tap()
  await page.locator('#submit').tap()
  await page.getByLabel('备注').fill('第一页')
  await page.locator('.send').tap()
  await expect(page.locator('.pin')).toHaveCount(1)
  await page.evaluate(() => history.pushState(null, '', '/spa-next'))
  await expect(page.locator('.pin')).toHaveCount(0)
  await page.locator('.ball').tap()
  await page.locator('#bottom').tap()
  await page.getByLabel('备注').fill('第二页')
  await page.locator('.send').tap()
  await expect(page.locator('.pin')).toHaveCount(1)
  const { items } = (await mcp.call('get_mobile_feedback', { projectDir: root, limit: 10 })).json()
  const second = items.find((item: { note: string }) => item.note === '第二页')
  expect(second.url).toContain('/spa-next')
  await mcp.call('resolve_feedback', { projectDir: root, ids: [second.id], summary: '第二页已修' })
  await expect(page.locator('.pin')).toHaveClass(/resolved/)
  await page.evaluate(() => history.back())
  await expect(page.locator('.pin')).toHaveCount(1)
  await expect(page.locator('.pin')).not.toHaveClass(/resolved/)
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
