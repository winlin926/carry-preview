import { resolve } from 'node:path'
import { createServer } from 'vite'
import { Previews, handleExit } from '../dist/preview.js'
import { connection, terminalQr } from '../dist/qr.js'

const root = resolve('test/fixtures/mobile')
const dev = await createServer({ root, server: { host: '127.0.0.1' } })
const previews = new Previews()
handleExit(previews)
await dev.listen()
const upstream = new URL(dev.resolvedUrls.local[0])
const state = await previews.start({ dir: resolve(root, '.carry-preview'), upstream, tunnel: 'off', log: console.log })
const { url, qrPage, hint } = connection(state)
console.log('开发服务', upstream.href)
console.log('扫码页', qrPage)
console.log(hint)
if (url) console.log(await terminalQr(url))
