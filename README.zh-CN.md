# carry-preview

[English](README.md) · **简体中文**

在真机上打开本地开发页面。看到哪里不对，直接点选那个元素并写下批注。编码 Agent 通过 MCP 读取批注，同时拿到元素的选择器、位置、视口和安全区，以及点选那一刻的控制台错误和失败请求。

业务项目无需安装任何组件。carry-preview 在开发服务前加一层反向代理，向返回的 HTML 注入一个轻量的批注脚本。热更新照常工作，Agent 保存文件后，手机上立刻能看到修改结果。

> [!NOTE]
> 当前为源码预览版，尚未发布到 npm。请按下文从本仓库构建。

## 工作方式

1. Agent 启动或复用开发服务，调用 `start_preview`。
2. 你用手机扫码，通过代理打开页面。
3. 轻点悬浮球，点选有问题的元素，写下批注并发送。
4. Agent 调用 `get_mobile_feedback`，定位并修改代码，再把批注标记为已处理。

## 两分钟试用

需要 Node.js 22.18+ 或 24.11+ 以及 npm。手机和电脑需连接同一网络。

```bash
git clone https://github.com/winlin926/carry-preview.git
cd carry-preview
npm ci
npm run build
npm run demo
```

示例会启动一个 Vite 测试页面并打印二维码。扫码后轻点悬浮球，点选「提交」，写下批注并发送。批注保存在 `test/fixtures/mobile/.carry-preview/`。按 Ctrl+C 结束。

## 配合编码 Agent 使用

在仓库目录链接命令，并确认可以运行：

```bash
npm link
carry-preview --version
```

然后在 Agent 中添加 stdio MCP 服务。使用 `mcpServers` 配置的宿主可以这样写：

```json
{
  "mcpServers": {
    "carry-preview": { "command": "carry-preview", "args": ["mcp"] }
  }
}
```

宿主找不到全局命令，或者不想全局链接时，参考 [安装与真机验收](INSTALL.zh-CN.md) 中的绝对路径和 Windows 示例。支持技能的宿主可以加载 [SKILL.md](SKILL.md)，其中说明了 Agent 应如何使用这些工具。

在项目中对 Agent 说：

> 帮我把当前项目打开到手机上预览。

Agent 会在开发服务未运行时先启动它，把实际地址交给 `start_preview`，再给你展示二维码。宿主无法显示图片时，在电脑上打开返回的扫码页链接即可。

### MCP 工具

| 工具 | 作用 |
| --- | --- |
| `start_preview` | 传入本机开发服务地址 `url` 和可选的 `tunnel`（默认 `off`）。返回二维码、手机链接和电脑扫码页。同一项目、同一开发服务会复用正在运行的预览。 |
| `get_mobile_feedback` | 返回最近 10 条待处理批注。`limit` 可取 1 至 50，`includeResolved` 可包含已处理的批注。 |
| `resolve_feedback` | 将指定 `ids` 标记为已处理，返回本次新处理的数量。 |
| `stop_preview` | 停止当前 MCP 服务启动的预览，开发服务继续运行。 |

所有工具都接受 `projectDir`。传入应用根目录的绝对路径，Agent 就不会读错项目。可以同时预览多个项目，各自使用独立的端口和批注记录。

## 不通过 Agent 手动运行

先启动开发服务，再在项目目录中带上开发服务的端口运行：

```bash
carry-preview 5173 --tunnel off
```

| 选项 | 说明 |
| --- | --- |
| `--tunnel off` | 仅限同一网络。MCP 服务默认使用此模式。 |
| `--tunnel auto` | CLI 的默认值。依次尝试 Tailscale Funnel 和 Cloudflare 临时隧道，都不可用时回退到局域网。 |
| `--tunnel tailscale`、`--tunnel cloudflare` | 只使用指定的隧道。需要已安装对应工具，Funnel 还需在 tailnet 中启用。 |
| `--listen <port>` | 预览端口。默认 5180，被占用时自动换一个空闲端口。`0` 表示随机端口。 |
| `--upstream <host>` | 开发服务主机，默认 `127.0.0.1`。 |
| `--dir <path>` | 批注和运行状态的保存目录，默认 `.carry-preview/`。 |
| `--quiet` | 不在终端打印二维码。 |

公网隧道只有通过健康检查后才会用于扫码。CLI 运行期间收到的批注同样可以由 MCP 服务读取。

## 批注包含的信息

| 内容 | 说明 |
| --- | --- |
| 元素 | CSS 选择器、标签、id、class、文字，以及最多 400 个字符的 HTML 片段，表单 `value` 属性会被清空 |
| 位置 | 元素的边界框，单位为 CSS 像素 |
| 视口 | 尺寸、设备像素比、安全区、是否声明 `viewport-fit=cover`，以及软键盘弹出时的可视视口 |
| 错误 | 点选时最近 20 条控制台错误和警告，以及最近 20 个失败的 `fetch` 或 XHR 请求 |
| 上下文 | 页面地址和 User-Agent |

## 安全与隐私

- **仅在可信网络下用于本地开发。** 预览链接和二维码包含访问凭据，拿到链接的人可以访问你的开发服务。
- 局域网连接使用 HTTP。电脑扫码页只能在本机打开。
- 为了注入脚本，代理会改写 `Host` 和 `Origin`，并移除 HTML 响应中的 `Content-Security-Policy` 头。切勿用于生产服务。
- 页面文字、网址和控制台输出可能包含敏感信息，请使用测试账号和测试数据。
- 批注和运行状态保存在项目的 `.carry-preview/` 中，该目录已自动排除在 Git 之外。请勿分享。

## 环境要求

- 从源码构建：Node.js `^22.18.0`、`^24.11.0` 或 `>=26.0.0`，以及 npm。
- 运行已构建的安装包：Node.js 20.18.1 或更高版本。
- 任何通过 HTTP 提供 HTML 的开发服务，例如 Vite、Next.js 或 webpack。WebSocket 热更新会被一并转发。
- 跨网访问（可选）：[Tailscale](https://tailscale.com/kb/1223/funnel) 或 [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/)。

## 开发

```bash
npm run typecheck
npm run build
npm test
npm run test:package
npx playwright install --only-shell chromium webkit
npm run test:browser
npm pack --dry-run
```

`npm run test:package` 会在空目录中安装打包产物，检查 CLI、MCP 服务和批注脚本体积。加上 `-- --browser` 可以对安装包运行同一套移动端浏览器测试。浏览器模拟无法确认真机的触摸、软键盘和安全区，请再按 [真机验收步骤](INSTALL.zh-CN.md#真机验收) 检查。

## 许可证

[MIT](LICENSE)
