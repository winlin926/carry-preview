# 安装与真机验收

npm 尚未发布。请先按 [README 的源码安装步骤](README.md) 安装；下文命令使用源码安装后提供的 CLI。

## 1. 起服务

在你的前端项目根目录（有 `package.json` 的那一层）打开一个终端：

```bash
carry-preview 5173
```

把 `5173` 换成你的 dev server 端口。终端会打印：

```
  局域网  http://192.168.1.5:5180/?k=xxxx
  本机    http://127.0.0.1:5180/?k=xxxx
  公网    https://xxx.trycloudflare.com/?k=xxxx
  批注    <你的项目>/.carry-preview/events.jsonl
```

下面会跟一个二维码。公网通道开启时二维码优先指向公网地址；否则使用 Wi-Fi 或有线网卡地址，手机和电脑需要处于同一可达网络。公网通道不可用且手机不在同一网络时，首次扫码无法连接。

## 2. 接上 Agent（MCP）

服务是 stdio 型 MCP，命令统一为：

```
carry-preview mcp
```

### Claude Code

```bash
claude mcp add carry-preview -- carry-preview mcp
```

或写进项目里的 `.mcp.json`：

```json
{ "mcpServers": { "carry-preview": { "command": "carry-preview", "args": ["mcp"] } } }
```

### Cursor

`~/.cursor/mcp.json`（或项目 `.cursor/mcp.json`）用同一段 `mcpServers` JSON。

### Codex CLI

`~/.codex/config.toml`：

```toml
[mcp_servers.carry-preview]
command = "carry-preview"
args = ["mcp"]
```

### DeepSeek Harness

在 DSH 的 MCP 服务设置里添加一个 stdio 服务，命令同样是 `carry-preview mcp`
（不同版本的入口位置可能不同，以你所用版本的 MCP 设置为准）。

> 注意：MCP 进程会用 Agent 自己的工作目录去查找 `.carry-preview/state.json`。
> 如果 Agent 不在项目根目录启动，给它加环境变量 `CARRY_PREVIEW_DIR=<项目绝对路径>/.carry-preview`。

## 3. 真机验收清单

1. 手机扫终端二维码，页面能打开，右下角出现半透明圆球。
2. 点圆球 → 顶部出现「点一下出问题的地方」→ 手指点一个元素 → 底部弹出面板，顶部显示该元素的 CSS 选择器。
3. 面板里输入一句话 → 点「发送给 AI」→ 出现「已发到电脑」提示。
4. 电脑上 `cat .carry-preview/events.jsonl`，最后一行是一条 `feedback` 记录。
5. 对 Agent 说「看下手机批注」→ Agent 调用 `get_mobile_feedback` 并复述出你的备注与选择器。
6. 让 Agent 改一行样式并保存 → 手机页面热更新，且批注球仍在。

## 4. 常见问题

**页面 401「链接已失效」**：这是 token 校验。回终端用最新的二维码或整条 URL 重新打开；重启服务后旧链接必然失效。

**页面 502**：上游 dev server 没起来或端口写错。先 `curl http://127.0.0.1:5173` 自测。

**二维码扫出来打不开**：检查手机和电脑是否处于同一可达 Wi-Fi/有线网络。异网访问需要可用的 Tailscale Funnel 或 cloudflared 公网通道。

**页面上没有批注球**：

- 打开了子 iframe？批注球只在顶层页面注入；
- 上游响应头的 CSP 会由代理移除；HTML 内的 CSP meta 仍可能阻止批注脚本，需在开发页面中允许同源脚本；
- 服务是不是没重启？改完源码后 `npm run build` 再起。

**Agent 说找不到状态文件**：设置 `CARRY_PREVIEW_DIR`，或让 Agent 在项目根目录工作。
