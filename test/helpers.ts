import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, onTestFinished } from 'vitest'

const dirs: string[] = []

export function tempProject(): string {
  const dir = mkdtempSync(join(process.cwd(), '.mobile-review-test-'))
  dirs.push(dir)
  return dir
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true, maxRetries: 4 })
})

export const cli = join(process.cwd(), 'bin', 'mobile-review.js')

export function startCli(dir: string, port: number, ...args: string[]) {
  const child = spawn(process.execPath, [cli, String(port), '--tunnel', 'off', '--quiet', '--dir', dir, ...args], {
    cwd: dir, stdio: 'ignore', windowsHide: true,
  })
  const closed = once(child, 'close')
  onTestFinished(async () => {
    child.kill()
    await closed
  })
}
