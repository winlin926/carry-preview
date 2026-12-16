# 安装与真机验收指南

[English](INSTALL.md) · **简体中文**

## 安装方式

免安装直接试用（需要 Node.js `20.18.1+`）：

```bash
npx mobile-review 5173
```

或者全局安装：

```bash
npm install -g mobile-review
mobile-review --version
```

如果只是想先在手机上体验仓库自带示例，在仓库根目录跑 `npm run build && npm run demo` 就行，不用配 MCP。

### 从源码构建（开发或离线使用）

需要 Node.js `^22.18.0`、`^24.11.0` 或 `>=26.0.0`，在仓库根目录：

```bash
npm ci
npm run build
```

要用源码构建在其他项目里跑，从下面三种方式里任选一种：

| 方式 | 操作步骤 | 适用说明 |
| --- | --- | --- |
| 全局 `npm link` | 在仓库根目录运行 `npm link`，再到任意目录跑 `mobile-review --help` 确认生效。 | 卸载用 `npm unlink -g mobile-review`。 |
| 直接指绝对路径 | 在仓库里跑 `node bin/mobile-review.js --version` 确认能跑，然后在 MCP 配置里直接填脚本绝对路径。 | 仓库目录和 `node_modules` 不能删；改完源码重新 `npm run build` 并重启 MCP 即可。 |
| 打包成 `.tgz` 本地安装 | 在仓库里跑 `npm pack`，把生成的 `.tgz` 拷到目标目录按下面命令安装。 | 运行需要 Node.js `20.18.1+`，文件名以 `npm pack` 实际输出为准。 |

```bash
npm init -y
npm install ./mobile-review-1.1.1.tgz
npm exec --offline -- mobile-review --version
```

## 接入 AI 编程工具（MCP 配置）

`mobile-review` 走标准 stdio 协议。包已发布到 npm，不想全局安装可以直接用 `npx`：

```json
{
  "mcpServers": {
    "mobile-review": { "command": "npx", "args": ["-y", "mobile-review", "mcp"] }
  }
}
```

全局命令可用时，在客户端的 MCP 配置里填命令 `mobile-review`、参数 `["mcp"]` 即可。

**Windows 桌面端避坑**：很多桌面版 AI 客户端读不到 npm 的全局 PATH。遇到这种情况，先在终端跑 `node -p "process.execPath"` 拿到 `node.exe` 的完整路径，把 `command` 和脚本路径全写成绝对路径（JSON 里用正斜杠 `/` 就行，不用双反斜杠转义）：

```json
{
  "mcpServers": {
    "mobile-review": {
      "command": "C:/Program Files/nodejs/node.exe",
      "args": ["F:/projects/mobile-review/bin/mobile-review.js", "mcp"]
    }
  }
}
```

如果是通过 `.tgz` 本地装的，把上面的脚本路径换成安装目录下的 `node_modules/mobile-review/bin/mobile-review.js`。也可以直接传 `[".../bin/mobile-review-mcp.js"]` 代替 `[".../bin/mobile-review.js", "mcp"]`。

保存重启后，确认工具列表里出现了 `start_preview`、`get_mobile_feedback`、`wait_for_feedback`、`resolve_feedback` 和 `stop_preview` 五个工具。如果客户端支持 Skill，顺手把 [SKILL.md](SKILL.md) 加载进去，AI 走流程会更稳。

接着打开任意前端项目，直接跟 AI 说“帮我把当前项目打开到手机上预览”；想让它盯着批注连续改，就说“盯着我的批注来一条改一条”，AI 会循环调用 `wait_for_feedback`，每修完一条调用 `resolve_feedback` 并附一句简短 `summary`。

### 局域网与内网穿透的区别

- **CLI 和 MCP 默认都只走局域网**（`--tunnel off` / `tunnel: "off"`）。只有明确需要跨网访问时，才加 `--tunnel auto` 或 `tunnel: "auto"`。
- 内置隧道只作临时应急，已冻结不再扩展；需要跨网访问、HTTPS 或更强的公网鉴权时，建议把 mobile-review 的监听端口交给 pocketport 一类的隧道/网关来暴露。
- 如果某个项目已经开了内网穿透预览，后续又发起了一次局域网预览请求，它会复用同一个预览实例——新返回的二维码和链接只给局域网地址，但原来的公网穿透不会自动断开。想彻底关掉公网，先由原来的启动方停掉预览，再按局域网模式重开。

## 真机验收清单

示例项目在 `test/fixtures/mobile/`（用 AI 验收时，`projectDir` 也传这个目录）。先跑 `npm run build` 和 `npm run demo`，示例默认只走局域网，终端会打出电脑扫码页地址，按 `Ctrl+C` 结束。

建议先在 Android Chrome 跑通一遍，再用 iPhone Safari 复测一遍，顺手记下机型、浏览器、网络模式、横竖屏和结果（桌面浏览器模拟测不出软键盘顶起、手势冲突和底部安全区）：

1. **扫码打开**：手机连同一 Wi-Fi 后扫码，页面应正常显示「已连接」、输入框、列表、底部按钮和悬浮球（示例页会故意触发一次失败请求和一条控制台报错，用来测抓错能力）。
2. **悬浮球与滚动**：在输入框打字确认输入正常；把悬浮球拖到屏幕另一侧，松手应自动吸边；切到点选模式后滑动列表，点选态不能丢。
3. **点选批注**：点选「提交」按钮，页面上的提交计数不应增加；展开详情应能看到 `#submit` 和 `/api/missing`；写批注时确认软键盘弹起后「发送」按钮依然点得到，并在横屏、深色模式和底部安全区下复查。
4. **图钉与截图**：发完批注后，元素位置应出现编号橙色图钉并提示已发送；让 AI 读取，核对备注、选择器、视口、失败请求、计算样式和诊断信号是否齐全，并确认收到了截图图片块。弱网重试：页面打开后断掉手机网络再点发送，重新连上网后刚才写的备注内容应还在；拦截 `/_mobile_review_/capture.js` 时应降级为纯文本照常发送。
5. **修复回推**：让 AI 调用 `resolve_feedback` 并附带一句简短 `summary`，手机图钉应实时变绿并弹出修复说明；刷新页面后绿色图钉和编号仍在。
6. **盯屏模式**：对 AI 说“盯着我的批注来一条改一条”，连续快速发两条批注，AI 应通过 `wait_for_feedback` 合并成一批收到，修完后逐条变绿；说停后再结束循环。
7. **热更新（HMR）**：修改 `test/fixtures/mobile/style.css` 里的 `--accent` 颜色并保存，手机上的按钮颜色应实时变化，且输入框里打的字不能丢（测完还原样式）。让 AI 调 `resolve_feedback` 后再读一次，确认已处理的批注不会重复出现。
8. **内网穿透（可选，4G/5G 跨网）**：先关掉 demo，单独起 `npx vite test/fixtures/mobile --host 127.0.0.1`，让 AI 带上实际地址和 `tunnel: "auto"` 启动预览。拿到公网 HTTPS 链接后，手机关 Wi-Fi 切流量重新扫码，复测批注和热更新；测完调用 `stop_preview`，再手动停掉 Vite。

## 常见问题排查

| 遇到的问题 | 排查思路 |
| --- | --- |
| 报错找不到 `dist` 里的文件 | 在仓库根目录跑一遍 `npm ci && npm run build`，再核对 MCP 配置里的脚本路径有没有写错。 |
| 终端直接跑 `mobile-review mcp` 没反应 | 这是正常现象，stdio 模式在等 AI 客户端发消息。请直接去客户端的工具列表里确认，或者在终端跑 `mobile-review --version` 测命令是否可用。 |
| 没生成手机二维码 | 检查电脑有没有正常的 Wi-Fi 或有线局域网 IPv4 地址（如果只剩 `127.0.0.1` 或代理/虚拟机网卡，重新联网后再试）。 |
| 手机扫码后打不开页面 | 确认手机和电脑在同一网段、路由器没开“AP 隔离 / 访客隔离”，顺便核对终端打印的实际端口有没有被防火墙拦住。 |
| 页面提示链接已失效 | 预览服务重启过，旧 Token 失效了，扫新的二维码即可。 |
| 页面报 502 | 电脑上的前端 dev server 可能停了或换端口了，先在电脑浏览器里确认原地址还能打开。 |
| 打开页面后看不到悬浮球 | 确认访问的是顶层 HTML 页面（不是 iframe）且包含 `<head>`，同时检查页面里的 CSP `<meta>` 标签有没有把同源脚本拦掉。 |
| AI 读不到刚发的批注 | 确认五个工具传入的 `projectDir` 完全一致。如果还在用旧版单项目环境变量，检查 `MOBILE_REVIEW_DIR` 是否指向 `.mobile-review` 目录。 |
| `wait_for_feedback` 返回 `timedOut: true` | 等待期间没有新批注。用户还需要继续盯屏时再调用一次即可。 |
| 页面上没有图钉 | 图钉只显示 URL pathname 与当前页面一致的批注；其他路由的批注要切到对应页面才会出现。 |
| 批注没有截图 | 截图是尽力而为：跨域复杂页面、渲染超过 800ms 或 `capture.js` 被拦截时会自动降级为纯文本批注，不影响发送。 |
| 批注没有组件链 | 组件链和源码位置只在开发构建可用；生产构建或未暴露调试信息的框架会自动省略，选择器等其他字段不受影响。 |
| 页面能打开但改代码不热更新 | 先确认电脑浏览器直连 dev server 时热更新正不正常，再检查前端配置有没有把 WebSocket 的 host 或 port 写死。 |
