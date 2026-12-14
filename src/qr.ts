import { ACCENT, PRIMARY_BUTTON } from './theme.js'
import type { TunnelChoice } from './tunnel/index.js'
import type { StateFile } from './types.js'

export const QR_PATH = '/_mobile_review_/qr'

export function connection(state: Pick<StateFile, 'port' | 'urls' | 'warning'>, tunnel?: TunnelChoice) {
  const publicUrl = tunnel === 'off' ? undefined : state.urls.public
  const url = publicUrl ?? state.urls.lan[0]
  const mode = publicUrl ? '公网 HTTPS' : url ? '局域网' : '仅本机'
  const hint = publicUrl ? '可跨网访问，请妥善保管预览链接。'
    : url ? '手机和电脑需在同一局域网。' : '未检测到可用的局域网地址。连接 Wi-Fi 或网线后重新启动预览。'
  const lanOnly = tunnel === 'off' && !!state.urls.public
  const qrPage = 'http://127.0.0.1:' + state.port + QR_PATH + (lanOnly ? '?lan=1' : '')
  const warning = lanOnly ? '原预览的公网通道仍在运行，本次只提供同网入口。'
    : tunnel && tunnel !== 'off' && !publicUrl ? state.warning ?? '已复用同网预览。切换公网前请先停止原预览。'
    : undefined
  return { url, mode, hint, qrPage, warning }
}

export async function png(url: string): Promise<string> {
  const { default: qr } = await import('qrcode')
  const data = await qr.toBuffer(url, { width: 420, margin: 4 })
  return data.toString('base64')
}

export async function terminalQr(url: string): Promise<string> {
  const { default: qr } = await import('qrcode')
  return qr.toString(url, { type: 'terminal', small: true })
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

export async function renderQrPage(project: string, state: StateFile, lanOnly = false): Promise<string> {
  const { url, mode, hint } = connection(state, lanOnly ? 'off' : undefined)
  const preview = url ? `<img src="data:image/png;base64,${await png(url)}" width="236" height="236" alt="手机预览二维码">
    <a href="${escapeHtml(url)}">${escapeHtml(url)}</a>
    <button class="primary">复制链接</button>` : ''
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>手机预览 · ${escapeHtml(project)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f5f5f7;color:#1d1d1f;font:15px/1.5 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;display:grid;place-items:center;min-height:100dvh;padding:24px 16px}
main{background:#fff;border-radius:30px;box-shadow:0 12px 48px #0b193512;text-align:center;width:min(388px,100%);padding:32px;min-width:0}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:14px;font-weight:600;letter-spacing:-.25px}
span{font-size:12px;color:#067041;background:#e5f8ed;border-radius:20px;padding:4px 11px}
h1{font-size:26px;letter-spacing:-.7px;margin:28px 0 6px;overflow-wrap:anywhere}p,a{font-size:14px;color:#65656d;margin:0}
img{display:block;margin:16px auto;max-width:100%;height:auto;border-radius:18px;box-shadow:0 0 0 1px #80808026}
a{display:block;overflow-wrap:anywhere;text-decoration:none;font-size:13px}a:hover{text-decoration:underline}
button{border:0;border-radius:15px;width:100%;margin-top:24px;font:inherit;padding:11px;cursor:pointer}
a:focus-visible,button:focus-visible{outline:2px solid ${ACCENT};outline-offset:3px}
${PRIMARY_BUTTON}
@media(prefers-color-scheme:dark){body{background:#101012;color:#f5f5f7}main{background:#1c1c1e}p,a{color:#b4b4bf}span{background:#143a2c;color:#73e8a9}}
</style></head><body><main><header>mobile-review <span>${mode}</span></header>
<h1>${escapeHtml(project)}</h1><p>${url ? '扫码预览。' : ''}${hint}</p>${preview}
</main><script>
const copy = document.querySelector('button')
if (copy) copy.onclick = async () => {
  const link = document.querySelector('a')
  try {
    await navigator.clipboard.writeText(link.href)
    copy.textContent = '已复制'
  } catch {
    getSelection().selectAllChildren(link)
    copy.textContent = '链接已选中，请手动复制'
  }
  setTimeout(() => copy.textContent = '复制链接', 2200)
}
</script></body></html>`
}
