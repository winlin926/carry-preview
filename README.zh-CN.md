# mobile-review

[English](README.md) · **简体中文**

> 把电脑上的 Web / H5 开发项目扫到实体手机上，从首页一路浏览整个产品；哪里不对直接点元素写句批注，AI 自动改代码、手机热更新，橙色图钉实时变绿。

支持 **Claude Code、Cursor、Codex、DeepSeek Harness（DSH）** 等任意支持 MCP 的 AI 编程工具。业务代码零侵入，手机免装 App，完整代理多页与 SPA 路由。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/workflow-zh-dark.svg">
  <img src="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/workflow-zh-light.svg" alt="mobile-review 四步真机闭环：手机扫码打开本机 localhost 页面；点选元素写批注；AI 通过 MCP 读取源码上下文、截图和批注并修改代码；手机上的图钉变绿并显示修复说明。" width="1200">
</picture>

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/demo-poster.webp">
  <img src="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/demo.gif" alt="在 React 19 示例上的批注闭环演示（手机视口录制）：点选元素写批注，AI 修复后图钉变绿并显示摘要" width="300">
</picture>

> [!NOTE]
> 免安装试用：`npx mobile-review 5173`。已发布到 npm：`npm install -g mobile-review`。在 DeepSeek Harness 里直接安装 `dsh-mobile-review` 插件即可；其他 AI 编程工具按下方的 MCP 配置接入。

## 快速开始

不需要克隆仓库。先把你的前端 dev server 跑起来（例如 Vite 在 `5173`），然后：

```bash
npx mobile-review 5173
```

手机和电脑连同一个 Wi-Fi，扫终端里的二维码即可。默认只走局域网；如果聊天窗口显示不了二维码，打开终端打印的电脑扫码页链接。

想让 AI 盯着批注“来一条改一条”，在 AI 客户端里加一段 MCP 配置：

```json
{
  "mcpServers": {
    "mobile-review": { "command": "npx", "args": ["-y", "mobile-review", "mcp"] }
  }
}
```

然后直接说：

> 帮我把当前项目打开到手机上预览，盯着我的批注来一条改一条。

首次调用 `npx` 会临时下载包；Windows 桌面端找不到命令、想固定版本或离线使用，见 [安装与真机验收指南](INSTALL.zh-CN.md)。

## DeepSeek Harness 插件

在 DeepSeek Harness 的插件市场搜索 `mobile-review` 或「真机预览」安装 `dsh-mobile-review`。插件详情页不用先研究配置：还没开启预览时，首屏给出三步引导和可复制的聊天指令；预览运行时，直接显示手机入口与待处理批注。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/onboarding-dark.png">
  <img src="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/onboarding-light.png" alt="插件详情页首次打开：三步预览引导与可复制的聊天指令，高级设置默认收起" width="860">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/active-dark.png">
  <img src="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/active-light.png" alt="插件详情页预览运行中：显示预览状态、手机入口和待处理批注" width="860">
</picture>

## 真机改 UI 的完整闭环

1. AI 启动或复用本地 dev server，调用 `start_preview`，把二维码发给你。
2. 手机扫码打开页面，点悬浮球选中元素，写下批注发送。选中元素弹出批注框时就在后台预加载截屏脚本，发送时附带一张带红框的局部截图（JPEG ≤ 60KB；失败或超过 800ms 自动降级为纯文本，不阻塞发送）。
3. AI 用 `get_mobile_feedback` 读批注；盯屏模式下循环调用 `wait_for_feedback` 阻塞等待新批注，连续点选会在几秒窗口内合并成一批。
4. AI 改完代码后调用 `resolve_feedback` 并附带简短 `summary`；手机页面通过 SSE 实时收到状态，橙色图钉变绿并弹出修复说明。整页刷新后，图钉和修复状态仍然保留。

### MCP 工具

| 工具名 | 干什么用 |
| --- | --- |
| `start_preview` | 传入本地 dev server 地址 `url` 和可选 `tunnel`（默认 `off` 走局域网），返回二维码、手机链接和电脑扫码页。同一项目、同一服务重复调用会复用，不重复起进程。 |
| `get_mobile_feedback` | 读取最近 10 条待处理批注。`limit`（1–50）调整条数，`includeResolved` 一并拉出已处理记录；有截图时以 MCP 图片块一并返回。 |
| `wait_for_feedback` | 阻塞等待新批注，适合盯屏循环。`timeoutSeconds` 默认 30、最大 90；`batchWindowSeconds` 默认 4、最大 10。首次调用先返回已有未处理批注，之后只返回尚未交付的新批注；超时返回 `timedOut: true`。 |
| `resolve_feedback` | 把指定的批注 `ids` 标成已处理，可附带 `summary`（≤500 字）推回手机图钉，返回本次新处理的数量。 |
| `stop_preview` | 关闭当前 MCP 启动的预览代理和内网穿透，不会停掉你原本的 dev server。 |

五个工具都支持传入 `projectDir`（项目根目录的绝对路径）用来防串项目。你可以同时预览多个项目，各自的端口和批注队列完全隔离。带截图的批注会以 MCP 图片块附在返回结果里，`items[].screenshot.imageIndex` 对应 `content` 数组下标。

## 每次批注会附带哪些信息

| 维度 | 具体抓什么 |
| --- | --- |
| 精准定位 | CSS 选择器、标签名、id、最多 24 个 class、文案，以及最多 400 字符的 HTML 片段（表单的 `value` 会自动清空）。开发态下额外提取组件链与源码位置：React 18（`_debugSource`，含行号列号）、React 19（`_debugOwner` 组件链；`_debugStack` 只提供源码文件，不返回编译后的行号）、Vue 3（`__vueParentComponent` 链 + `__file`）、Svelte（`__svelte_meta.loc`）、Astro（`data-astro-source-file` / `data-astro-source-loc`） |
| 视觉图 | 带红框高亮的局部视口截图，JPEG ≤ 60KB，打开批注框时后台预加载、发送时截取；失败或超时自动降级，不影响批注发送 |
| 计算样式 | `display`、`position`、`fontSize`、`lineHeight`、`color`、`backgroundColor`、`padding`、`margin`、`overflow`、`zIndex` |
| 移动端诊断 | 页面是否横向溢出、元素是否超出视口右边缘、是否可交互元素、触控热区是否小于 44×44px |
| 视口与适配 | 屏幕尺寸、DPR、安全区（Safe Area）、是否声明 `viewport-fit=cover`，以及软键盘弹出时的可见区域 |
| 报错现场 | 点选当下最近 20 条控制台 `error` / `warn`，以及最近 20 个失败的 `fetch` / XHR 请求 |
| 页面环境 | 当前页面 URL 和浏览器 User-Agent |

> 组件链与源码位置只在开发构建可用；生产构建或框架未暴露调试信息时会自动省略，不影响其他上下文。

## 不用 AI，当独立 CLI 用

先按平时习惯起好前端项目，然后在项目目录里带上 dev server 端口运行：

```bash
npx mobile-review 5173
```

| 参数 | 说明 |
| --- | --- |
| `--tunnel off` | 默认值，仅限同一局域网访问（MCP 默认也是 `off`）。 |
| `--tunnel auto` | 依次尝试 Tailscale Funnel 和 Cloudflare 临时穿透，都不可用时自动退回局域网。 |
| `--tunnel tailscale` / `--tunnel cloudflare` | 强制走指定的内网穿透方案。需要本机已装好对应工具（Funnel 需先在 tailnet 里开启）。 |
| `--listen <port>` | 预览监听端口，默认 `5180`，被占了自动换空闲端口；填 `0` 表示随机端口。 |
| `--upstream <host>` | 本地 dev server 的主机地址，默认 `127.0.0.1`。 |
| `--dir <path>` | 批注和运行状态的存放目录，默认 `.mobile-review/`。 |
| `--quiet` | 不在终端打印二维码。 |

内网穿透链路必须先通过健康检查，确认真能通才会生成公网二维码。用 CLI 跑预览时收到的批注，MCP 这边也能直接读到。

内置隧道只作临时应急，已冻结不再扩展。需要跨网访问、HTTPS 或更强的公网鉴权时，建议把 mobile-review 的监听端口交给 pocketport 一类的隧道/网关来暴露。

## 安全与隐私提醒

- **只用于本地开发调试**：预览链接和二维码里带着访问 Token，谁拿到链接就能访问你的本地页面，别发给外人。
- **切勿套在生产环境上**：局域网走明文 HTTP（电脑扫码页仅限本机访问）；为了注入悬浮球脚本，代理会改写 `Host` / `Origin` 并移除 HTML 响应里的 `Content-Security-Policy` 头。
- **尽量用测试数据**：页面文案、URL、截图和控制台日志都会随批注一起交给 AI，建议用测试账号调试。
- **批注文件默认不进 Git**：所有批注和状态都存在项目的 `.mobile-review/` 下，已自动写入忽略规则，请勿手动提交或分享。

## 环境要求

- **源码构建**：Node.js `^22.18.0`、`^24.11.0` 或 `>=26.0.0`，搭配 npm。
- **运行已构建产物**：Node.js `20.18.1` 及以上。
- **前端框架**：任意输出 HTML 的 HTTP 开发服务（Vite、Next.js、webpack 等都行），WebSocket 热更新会自动转发。
- **适用范围**：只预览本地 HTTP 开发服务提供的 Web / H5 页面。原生 iOS / Android App（Swift、Kotlin 等）、没有 Web 开发服务的 React Native / Flutter 应用、小程序都不能用本工具直接预览，请走各自平台的真机运行方式（Xcode / Android Studio、`adb`、Expo、`flutter run` 或小程序开发者工具）。uni-app、Taro、Capacitor、Ionic 等混合应用只预览其 H5 页面，原生能力仍需真机安装包验证。
- **内网穿透（可选）**：需要手机切 4G/5G 流量跨网看时，装好 [Tailscale](https://tailscale.com/kb/1223/funnel) 或 [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/) 即可。

给 AI 工具的紧凑说明见 [llms.txt](llms.txt)，包含 MCP 工具、参数与批注字段清单。

<details>
<summary>本地开发与测试</summary>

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

想直接用仓库里的示例页体验，在仓库根目录跑 `npm run build && npm run demo`。`npm run test:package` 会把打包产物装进一个空目录，验证 CLI、MCP 服务和注入脚本体积；加上 `-- --browser` 可以对安装包跑一遍移动端浏览器自动化测试。浏览器模拟测不出真机的触摸手感、软键盘顶起和刘海/底部安全区，发版前请按 [真机验收清单](INSTALL.zh-CN.md#真机验收清单) 过一遍实机。

</details>

## 相关工具

- [dsh-carry](https://github.com/winlin926/dsh-carry)：DeepSeek Harness 远程控制插件，手机扫码续聊、审批工具调用与预览工作区文件。
- pocketport：需要把本地端口安全暴露到公网时，可与 mobile-review 组合使用。

## 许可证

[MIT](LICENSE)
