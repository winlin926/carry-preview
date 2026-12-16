import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { connectMcp } from '../test/fixtures/client.ts'
import { startDevServer } from '../test/fixtures/dev-server.mjs'

function npm(cwd, ...args) {
  return execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
  }).trim()
}

function install(dir) {
  const [pack] = JSON.parse(npm(process.cwd(), 'pack', '--foreground-scripts=false', '--json', '--pack-destination', dir))
  const files = pack.files.map(file => file.path)
  for (const name of ['README.md', 'README.zh-CN.md', 'INSTALL.md', 'INSTALL.zh-CN.md', 'SKILL.md', 'llms.txt', 'LICENSE', 'dist/overlay.js', 'dist/capture.js']) {
    assert.ok(files.includes(name), '安装包缺少 ' + name)
  }
  for (const file of files) {
    assert.match(file, /^(?:(?:bin|dist)\/[\w/-]+\.js|package\.json|(?:README|INSTALL)(?:\.zh-CN)?\.md|llms\.txt|SKILL\.md|LICENSE)$/)
  }
  writeFileSync(join(dir, 'package.json'), '{"private":true}')
  npm(dir, 'install', './' + pack.filename, '--omit=dev', '--no-audit', '--no-fund', '--prefer-offline')
  const root = join(dir, 'node_modules', pack.name)
  const size = gzipSync(readFileSync(join(root, 'dist', 'overlay.js'))).length
  assert.ok(size <= 10 * 1024, '批注脚本 gzip 超过 10 KiB')
  for (const bin of ['mobile-review', 'mobile-review-mcp']) {
    const command = process.platform === 'win32' ? bin + '.cmd' : bin
    assert.ok(existsSync(join(dir, 'node_modules', '.bin', command)), '安装后缺少命令 ' + command)
  }
  assert.equal(npm(dir, 'exec', '--offline', '--', 'mobile-review', '--version'), pack.version)
  console.log(pack.filename, files.length + ' 个文件，包大小 ' + pack.size + ' B，批注脚本 gzip ' + size + ' B')
  return { root, version: pack.version }
}

async function checkMcp(version) {
  const projectDir = mkdtempSync(join(process.cwd(), '.mobile-review-test-首次 使用 '))
  const dev = startDevServer()
  try {
    const url = 'http://127.0.0.1:' + (await dev.ready).port
    for (const standalone of [false, true]) {
      const mcp = await connectMcp(projectDir, { standalone })
      try {
        assert.equal(mcp.client.getServerVersion().version, version)
        assert.deepEqual((await mcp.client.listTools()).tools.map(tool => tool.name).sort(), [
          'get_mobile_feedback', 'resolve_feedback', 'start_preview', 'stop_preview', 'wait_for_feedback',
        ])
        const start = await mcp.call('start_preview', { projectDir, url })
        assert.ok(!start.isError, start.text)
        const page = await fetch(start.structuredContent.local)
        assert.match(await page.text(), /data-mobile-review/)
        assert.equal((await mcp.call('get_mobile_feedback', { projectDir })).json().unresolved, 0)
        if (!standalone) assert.equal((await mcp.call('stop_preview', { projectDir })).json().stopped, true)
      } finally {
        await mcp.close()
      }
      const state = JSON.parse(readFileSync(join(projectDir, '.mobile-review', 'state.json'), 'utf8'))
      assert.ok(state.stoppedAt, '预览未在停止或关闭 MCP 后回收')
    }
  } finally {
    await dev.close()
    rmSync(projectDir, { recursive: true, force: true, maxRetries: 4 })
  }
}

// Install outside the checkout so undeclared dependencies cannot resolve from its node_modules.
const dir = mkdtempSync(join(tmpdir(), 'mobile-review 验收 '))
try {
  const { root, version } = install(dir)
  process.env.MOBILE_REVIEW_TEST_BIN = join(root, 'bin')
  const run = (...args) => execFileSync(process.env.MOBILE_REVIEW_TEST_NODE ?? process.execPath, args, {
    cwd: root, encoding: 'utf8', windowsHide: true,
  }).trim()
  console.log('运行时', run('--version'))
  assert.equal(run('bin/mobile-review.js', '--version'), version)
  assert.match(run('bin/mobile-review.js', '--help'), /--tunnel off/)
  run('dist/tunnel/index.js')
  await checkMcp(version)
  if (process.argv.includes('--browser')) {
    execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'test:browser'], { stdio: 'inherit' })
  }
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 4 })
}
