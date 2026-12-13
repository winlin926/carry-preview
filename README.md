# carry-preview

把本地开发页面打开到手机上。扫码后轻点悬浮球，选中元素并写下批注，编码 Agent 就能通过 MCP 读取选择器、位置、视口和当时的错误。页面通过反向代理注入批注脚本，业务项目无需安装组件。开发服务支持热更新时，手机可以直接看到改动。

## 先在手机上试一下

当前是源码预览版，尚未发布到 npm。构建和测试建议用 Node.js 24.11+（24.x）或 22.18+（22.x）及 npm。已构建的安装包可在 Node.js 20.18.1 及以上运行。

```bash
git clone https://github.com/winlin926/carry-preview.git
cd carry-preview
npm ci
npm run build
npm run demo
```

手机和电脑连到同一网络后扫码。轻点悬浮球，选中「提交」，写下备注并发送。示例自带 Vite 和测试页面，无需准备前端项目。按 Ctrl+C 结束示例。

## 让 Agent 打开当前项目

在仓库目录运行 `npm link`，确认 `carry-preview --version` 能输出版本号，再在编码工具里添加 stdio MCP 服务。支持 `mcpServers` 的宿主可使用以下配置。无需全局安装的方式和 Windows 路径示例见 [安装与验收](INSTALL.md)。

```json
{
  "mcpServers": {
    "carry-preview": { "command": "carry-preview", "args": ["mcp"] }
  }
}
```

> 帮我把当前项目打开到手机上预览。

Agent 按项目约定启动或复用开发服务，再把实际地址交给 `start_preview`。默认只使用局域网。手机与电脑连到同一网络后扫码，或在电脑上打开工具返回的扫码页。需要跨网时，请明确告诉 Agent。操作指引见 [SKILL.md](SKILL.md)。

| MCP 工具 | 用途 |
| --- | --- |
| `start_preview` | 传入 `url` 和可选的 `tunnel`。返回二维码、手机链接和电脑扫码页。仅有回环地址时返回网络提示。 |
| `get_mobile_feedback` | 默认读取最近 10 条待处理批注。`limit` 允许 1 至 50，`includeResolved` 可包含已处理记录。 |
| `resolve_feedback` | 传入 `ids`。只统计确实存在且本次新处理的批注。 |
| `stop_preview` | 只停止当前 MCP 实例创建的项目预览。开发服务继续运行。 |

四个工具都接受 `projectDir`，建议传入应用根目录的绝对路径。显式目录只使用其下的 `.carry-preview/`。省略时优先使用环境变量 `CARRY_PREVIEW_DIR` 指定的状态目录，再从当前路径向上查找已有状态。首次启动默认写入当前目录。

同一项目和开发地址共用一个预览。MCP 默认只返回同网入口。复用已有公网预览时，原公网通道仍在运行。更换开发服务或切换通道前，先由启动者关闭原预览。关闭 MCP 连接会回收该实例的预览。独立 CLI 的批注也能由 MCP 读取。

## 手动启动

先启动前端项目，再在项目根目录运行以下命令。端口换成开发服务实际使用的端口。

```bash
carry-preview --help
carry-preview --version
carry-preview 5173 --tunnel off
```

| 选项 | 行为 |
| --- | --- |
| `--tunnel off` | 仅同网，不加载公网工具。MCP 默认采用此策略。 |
| `--tunnel auto` | 手动 CLI 的默认值。依次尝试 Tailscale Funnel 和 Cloudflare 临时隧道。 |
| `--tunnel tailscale` 或 `--tunnel cloudflare` | 只尝试指定通道。需要本机已安装相应工具，Funnel 需要登录和授权。 |
| `--listen <port>` | 默认使用 5180，被占用时由系统分配。显式端口冲突会报错，0 表示随机端口。 |
| `--upstream <host>` | 上游主机，默认 `127.0.0.1`。 |
| `--dir <path>` | 指定状态目录，默认 `.carry-preview/`。 |
| `--quiet` | 省略终端二维码。 |

公网入口通过健康检查后才会用于扫码。失败时显示原因，使用可用的局域网地址。前台隧道进程跟随预览关闭。按 Ctrl+C 结束手动预览。

## 数据与使用范围

- 仅用于可信环境下的个人开发。链接和二维码含访问凭据，收到链接的人可以访问开发服务。局域网使用 HTTP。电脑扫码页仅限本机访问。
- 代理会重写上游 Host 和 Origin。为了注入批注脚本，代理会移除重写 HTML 响应中的 CSP 头。请勿用于生产服务。
- 点选时保存 DOM 片段、页面地址、视口、安全区、控制台消息及失败请求。脚本会清空 HTML 中的表单 value 属性。页面文字、网址和日志仍可能含敏感信息，请使用测试数据。
- 状态写入 `.carry-preview/state.json`，批注、处理记录和会话追加到 `events.jsonl`。停止后仍可读取批注历史。请勿分享或提交该目录。

## 开发与验收

```bash
npm run typecheck
npm run build
npm test
npm run test:package
npx playwright install --only-shell chromium webkit
npm run test:browser
npm pack --dry-run
```

`npm run test:package` 独立安装压缩包并验证 CLI、MCP 和批注脚本体积。安装浏览器后，运行 `npm run test:package -- --browser` 可对安装包执行同一套 Chromium 和 WebKit 移动端模拟测试。实体设备的触摸、软键盘和安全区请按 [真机验收步骤](INSTALL.md) 单独确认。

MIT License.
