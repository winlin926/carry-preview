import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

export interface Tunnel {
  url: string
  exited: AbortSignal
  stop(): Promise<void>
}

export function binary(name: string): string {
  const { ProgramFiles, LOCALAPPDATA } = process.env
  const candidates = process.platform === 'win32' ? [
    join(ProgramFiles ?? 'C:/Program Files', name, name + '.exe'),
    join(process.env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)', name, name + '.exe'),
    ...(LOCALAPPDATA ? [join(LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', name + '.exe')] : []),
  ] : [
    '/opt/homebrew/bin/' + name, '/usr/local/bin/' + name,
    ...(name === 'tailscale' ? ['/Applications/Tailscale.app/Contents/MacOS/Tailscale'] : []),
  ]
  return candidates.find((path) => existsSync(path)) ?? name
}

export async function foreground(file: string, args: string[], pattern: RegExp, signal: AbortSignal): Promise<Tunnel> {
  signal.throwIfAborted()
  const child = spawn(file, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  const exit = new AbortController()
  let output = ''
  const closed = new Promise<void>((resolve) => {
    child.once('error', (error) => exit.abort(error))
    child.once('close', (code) => {
      exit.abort(new Error(file + ' 已退出 (' + code + ') ' + output.trim().slice(-180)))
      resolve()
    })
  })
  let stopping = false
  async function stop(): Promise<void> {
    if (!stopping && child.pid && child.exitCode === null && child.signalCode === null) {
      stopping = true
      child.kill()
      const timer = setTimeout(() => child.kill('SIGKILL'), 1500)
      await closed
      clearTimeout(timer)
    }
    return closed
  }
  const opening = AbortSignal.any([signal, exit.signal, AbortSignal.timeout(30_000)])
  try {
    const url = await new Promise<string>((resolve, reject) => {
      const read = (chunk: Buffer) => {
        output = (output + chunk.toString()).slice(-3000)
        const match = pattern.exec(output)
        if (match) resolve(match[0].toLowerCase())
      }
      child.stdout.on('data', read)
      child.stderr.on('data', read)
      opening.addEventListener('abort', () => reject(opening.reason), { once: true })
    })
    return { url, stop, exited: exit.signal }
  } catch (error) {
    await stop()
    throw error
  }
}
