# mobile-review

[English](README.md) · **简体中文**

把电脑上的 `localhost` 页面直接扫到手机上看。哪里样式不对、交互有问题，直接在手机上点那个元素写一句批注——Claude Code、Cursor、Codex、DeepSeek Harness（DSH）等 AI 编程工具通过 MCP 读取后，就能连同元素选择器、位置、视口、安全区，以及当时的控制台报错和失败请求一起拿到，直接定位代码修改。

业务项目零侵入，不需要装任何 SDK 或组件。`mobile-review` 只是在本地 dev server 前面套一层轻量代理，自动往 HTML 里注入一个小悬浮球；热更新（HMR）照常生效，AI 改完保存，手机页面秒刷新。

> [!NOTE]
 > 已发布到 npm：`npm install -g mobile-review`。在 DeepSeek Harness 里直接安装 `dsh-mobile-review` 插件即可（插件市场收录后可搜索「手机真机预览调试」）；其他 AI 编程工具按下方的 MCP 配置接入。

## 怎么用起来（4 步闭环）

1. 你对 AI 说一声“把当前项目打开到手机上预览”，AI 启动或复用本地 dev server，调用 `start_preview`。
2. 手机扫码打开页面（默认同局域网，支持切内网穿透走公网）。
3. 点页面上的悬浮球，选中要改的元素，写下批注并发送。
4. AI 调用 `get_mobile_feedback` 读取批注，改完代码后标记为已处理，你在手机上直接看热更新效果。

## 2 分钟跑个 Demo 试试

环境需要 Node.js 22.18+（或 24.11+）和 npm，手机和电脑连同一个 Wi-Fi：

```bash
git clone https://github.com/winlin926/mobile-review.git
cd mobile-review
npm ci
npm run build
npm run demo
```

跑起来后会启动一个 Vite 示例页并在终端打出二维码。手机扫码进去后，点悬浮球 → 选「提交」按钮 → 写一句批注发出去。批注会存到 `test/fixtures/mobile/.mobile-review/`，按 `Ctrl+C` 退出。

## 接入 AI 编程工具（MCP）

 先全局安装，确认命令能正常跑：

```bash
npm install -g mobile-review
mobile-review --version
```

然后在你的 AI 客户端（Claude Code、Cursor、DSH 等）里加一个 stdio 类型的 MCP 服务：

```json
{
  "mcpServers": {
    "mobile-review": { "command": "mobile-review", "args": ["mcp"] }
  }
}
```

 如果客户端找不到全局命令（Windows 桌面端很常见），或者你不想全局安装，直接看 [安装与真机验收指南](INSTALL.zh-CN.md) 里的绝对路径配置。支持 Skill 的工具可以直接加载仓库根目录的 [SKILL.md](SKILL.md)，让 AI 更稳地走完“起服务 → 扫码 → 读批注 → 关预览”整套流程。

配好后，在前端项目里直接跟 AI 说：

> 帮我把当前项目打开到手机上预览。

如果 dev server 还没起，AI 会先帮你起起来，再调用 `start_preview` 把二维码发给你。如果当前聊天窗口显示不了图片，直接点它返回的电脑扫码页链接就行。

### 提供的 MCP 工具

| 工具名 | 干什么用 |
| --- | --- |
| `start_preview` | 传入本地 dev server 地址 `url` 和可选的 `tunnel`（默认 `off` 走局域网），返回二维码、手机链接和电脑扫码页。同一项目、同一服务重复调用会直接复用，不重复起进程。 |
| `get_mobile_feedback` | 读取最近 10 条待处理批注。可通过 `limit`（1–50）调整条数，传 `includeResolved` 可一并拉出已处理记录。 |
| `resolve_feedback` | 把指定的批注 `ids` 标成已处理，返回本次新处理的数量。 |
| `stop_preview` | 关闭当前 MCP 启动的预览代理和内网穿透，不会停掉你原本的 dev server。 |

四个工具都支持传入 `projectDir`（项目根目录的绝对路径），用来防串项目。你可以同时预览多个项目，各自的端口和批注队列完全隔离。

## 不用 AI，当独立 CLI 用

先按平时习惯起好前端项目，然后在项目目录里带上 dev server 端口运行：

```bash
mobile-review 5173 --tunnel off
```

| 参数 | 说明 |
| --- | --- |
| `--tunnel off` | 仅限同一局域网访问（MCP 模式默认就是这个）。 |
| `--tunnel auto` | CLI 默认模式。依次尝试 Tailscale Funnel 和 Cloudflare 临时穿透，都不可用时自动退回局域网。 |
| `--tunnel tailscale` / `--tunnel cloudflare` | 强制走指定的内网穿透方案。需要本机已装好对应工具（Funnel 需先在 tailnet 里开启）。 |
| `--listen <port>` | 预览监听端口，默认 `5180`，被占了自动换空闲端口；填 `0` 表示随机端口。 |
| `--upstream <host>` | 本地 dev server 的主机地址，默认 `127.0.0.1`。 |
| `--dir <path>` | 批注和运行状态的存放目录，默认 `.mobile-review/`。 |
| `--quiet` | 不在终端打印二维码。 |

内网穿透链路必须先通过健康检查，确认真能通才会生成公网二维码。用 CLI 跑预览时收到的批注，MCP 这边也能直接读到。

## 每次批注会附带哪些信息

| 维度 | 具体抓什么 |
| --- | --- |
| 元素信息 | CSS 选择器、标签名、id、class、文案，以及最多 400 字符的 HTML 片段（表单的 `value` 会自动清空，避免敏感信息带出） |
| 元素位置 | 元素的坐标与宽高（CSS 像素） |
| 视口与适配 | 屏幕尺寸、DPR、安全区（Safe Area）、是否声明 `viewport-fit=cover`，以及软键盘弹出时的可见区域 |
| 报错现场 | 点选当下最近 20 条控制台 `error` / `warn`，以及最近 20 个失败的 `fetch` / XHR 请求 |
| 页面环境 | 当前页面 URL 和浏览器 User-Agent |

## 安全与隐私提醒

- **只用于本地开发调试**：预览链接和二维码里带着访问 Token，谁拿到链接就能访问你的本地页面，别发给外人。
- **切勿套在生产环境上**：局域网走明文 HTTP（电脑扫码页仅限本机访问）；为了注入悬浮球脚本，代理会改写 `Host` / `Origin` 并移除 HTML 响应里的 `Content-Security-Policy` 头。
- **尽量用测试数据**：页面文案、URL 和控制台日志都会随批注一起交给 AI，建议用测试账号调试。
- **批注文件默认不进 Git**：所有批注和状态都存在项目的 `.mobile-review/` 下，已自动写入忽略规则，请勿手动提交或分享。

## 环境要求

- **源码构建**：Node.js `^22.18.0`、`^24.11.0` 或 `>=26.0.0`，搭配 npm。
- **运行已构建产物**：Node.js `20.18.1` 及以上。
- **前端框架**：任意输出 HTML 的 HTTP 开发服务（Vite、Next.js、webpack 等都行），WebSocket 热更新会自动转发。
- **内网穿透（可选）**：需要手机切 4G/5G 流量跨网看时，装好 [Tailscale](https://tailscale.com/kb/1223/funnel) 或 [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/) 即可。

## 本地开发与测试

```bash
npm run typecheck
npm run build
npm test
npm run test:package
npx playwright install --only-shell chromium webkit
npm run test:browser
npm pack --dry-run
```

`npm run test:package` 会把打包产物装进一个空目录，验证 CLI、MCP 服务和注入脚本体积是否正常；加上 `-- --browser` 可以对安装包跑一遍移动端浏览器自动化测试。不过浏览器模拟测不出真机的触摸手感、软键盘顶起和刘海/底部安全区，发版前请按 [真机验收清单](INSTALL.zh-CN.md#真机验收清单) 过一遍实机。

## 相关工具

[dsh-carry](https://github.com/winlin926/dsh-carry)：DeepSeek Harness 远程控制插件，手机扫码续聊、审批工具调用与预览工作区文件。

## 许可证

[MIT](LICENSE)
