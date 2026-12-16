import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { handleExit, Previews } from './preview.js'
import { connection, terminalQr } from './qr.js'
import { STATE_DIR_NAME } from './store.js'
import { VERSION } from './version.js'

const USAGE = `mobile-review <upstream-port> [options]
mobile-review mcp                            启动 MCP stdio 服务

  同网预览示例    mobile-review 5173 --tunnel off

  --listen <port>                            监听端口（默认 5180，占用则随机）
  --tunnel off|auto|tailscale|cloudflare     公网通道（默认 off，仅局域网）
  --upstream <host>                          上游主机（默认 127.0.0.1）
  --dir <path>                               状态目录（默认 <cwd>/.mobile-review）
  --quiet                                    省略终端二维码
  -v, --version                              显示版本号
  -h, --help                                 显示帮助`

function parse() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      quiet: { type: 'boolean' },
      listen: { type: 'string' },
      port: { type: 'string' },
      tunnel: { type: 'string', default: 'off' },
      upstream: { type: 'string', default: '127.0.0.1' },
      dir: { type: 'string', default: STATE_DIR_NAME },
    },
  })
  if (values.help || values.version) {
    console.log(values.help ? USAGE : VERSION)
    return
  }
  const port = positionals[0]
  if (positionals.length !== 1 || !port || !/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error('需要一个上游端口，例如 mobile-review 5173 --tunnel off')
  }
  const listen = values.listen ?? values.port
  if (listen !== undefined && (!/^\d+$/.test(listen) || Number(listen) > 65535)) {
    throw new Error('监听端口必须在 0 到 65535 之间。')
  }
  const { tunnel, upstream, dir } = values
  if (tunnel !== 'auto' && tunnel !== 'tailscale' && tunnel !== 'cloudflare' && tunnel !== 'off') {
    throw new Error('未知的 --tunnel 值 ' + tunnel)
  }
  if (!dir.trim()) throw new Error('--dir 需要一个状态目录。')
  if (!upstream || /[\s\\/?#@]/.test(upstream)) throw new Error('--upstream 只接受主机名或 IP 地址。')
  const host = upstream.includes(':') && !upstream.startsWith('[') ? '[' + upstream + ']' : upstream
  return {
    dir: resolve(dir), upstream: new URL('http://' + host + ':' + port),
    listenPort: listen === undefined ? undefined : Number(listen), tunnel, quiet: values.quiet,
  } as const
}

async function main() {
  const options = parse()
  if (!options) return
  const { dir, upstream, quiet, ...settings } = options
  const log = (message: string) => console.log('  ' + message)
  const previews = new Previews()
  handleExit(previews)
  try {
    const state = await previews.start({ dir, upstream, ...settings, log })
    const { url, hint, qrPage, warning } = connection(state, settings.tunnel)
    log('mobile-review ' + VERSION + (state.pid === process.pid ? ' · 真机预览已启动' : ' · 复用已有预览'))
    log('上游    ' + upstream.origin)
    for (const address of state.urls.lan) log('局域网  ' + address)
    log('本机    ' + state.urls.local)
    if (state.urls.public && settings.tunnel !== 'off') log('公网    ' + state.urls.public)
    if (url) log('扫码页  ' + qrPage)
    log('批注    ' + join(dir, 'events.jsonl'))
    log('MCP     mobile-review mcp')
    if (warning) log(warning)
    log(hint)
    if (url && !quiet) process.stdout.write(await terminalQr(url) + '\n')
  } catch (error) {
    await previews.close()
    throw error
  }
}

main().catch((error: Error) => {
  console.error(error.message)
  process.exitCode = 1
})
