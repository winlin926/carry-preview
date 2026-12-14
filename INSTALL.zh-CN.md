# 安装与真机验收

[English](INSTALL.md) · **简体中文**

## 安装

carry-preview 尚未发布到 npm。请先按 [README](README.zh-CN.md) 克隆仓库并构建：

```bash
npm ci
npm run build
```

构建需要 Node.js `^22.18.0`、`^24.11.0` 或 `>=26.0.0`。只想在手机上试一下的话，直接运行 `npm run demo`，无需任何配置。

要在其他项目中使用，可以任选以下一种方式。

| 方式 | 步骤 | 说明 |
| --- | --- | --- |
| 链接全局命令 | 在仓库中运行 `npm link`，然后在任意目录运行 `carry-preview --help` 验证。 | 取消链接用 `npm unlink -g carry-preview`。 |
| 直接指向构建目录 | 在仓库中运行 `node bin/carry-preview.js --version`，然后在 MCP 配置中使用绝对路径。 | 需保留仓库及其 `node_modules`。修改源码后重新构建并重启 MCP 服务。 |
| 安装本地包 | 在仓库中运行 `npm pack`，把生成的 `.tgz` 复制到空目录，按下面的示例安装。 | 需要 Node.js 20.18.1 或更高版本。文件名以 `npm pack` 的输出为准。 |

```bash
npm init -y
npm install ./carry-preview-1.0.0.tgz
npm exec --offline -- carry-preview --version
```

## 配置编码 Agent

carry-preview 使用 stdio 连接。全局命令可用时，命令填 `carry-preview`，参数填 `mcp`。

Windows 上的桌面应用经常找不到 npm 全局命令。这时运行 `node -p "process.execPath"` 查到 Node.js 的路径，Node.js 和脚本都改用绝对路径。Windows 下的 JSON 路径可以使用正斜杠。

```json
{
  "mcpServers": {
    "carry-preview": {
      "command": "C:/Program Files/nodejs/node.exe",
      "args": ["F:/projects/carry-preview/bin/carry-preview.js", "mcp"]
    }
  }
}
```

使用本地包时，脚本路径改为安装目录下的 `node_modules/carry-preview/bin/carry-preview.js`。也可以用 `bin/carry-preview-mcp.js` 作为唯一参数，代替 `carry-preview.js mcp`。

保存配置后，确认宿主列出了 `start_preview`、`get_mobile_feedback`、`resolve_feedback` 和 `stop_preview` 四个工具。宿主支持技能时，再加载 [SKILL.md](SKILL.md)。

打开一个前端项目，对 Agent 说「帮我把当前项目打开到手机上预览」。在手机上发送批注后，再说「读取这个项目的手机批注」。

### 同网与公网

MCP 服务默认只使用局域网。CLI 默认会尝试公网隧道，只需局域网时请加 `--tunnel off`。

如果同网请求复用了一个已开启公网隧道的预览，返回的链接和扫码页只提供局域网地址，公网隧道仍会继续运行。需要关闭公网时，请由原启动者停止预览，再以同网模式重新启动。

## 真机验收

示例位于 `test/fixtures/mobile/`，用 Agent 验收时也把这个目录作为 `projectDir`。运行 `npm run build` 和 `npm run demo`。示例只开放局域网，终端会打印电脑扫码页。按 Ctrl+C 结束。

先在 Android Chrome 上完成以下步骤，再用 iPhone Safari 复验。每次记录设备、浏览器、连接方式、屏幕方向和结果。浏览器模拟无法确认软键盘、手势和安全区。

1. **打开页面。** 手机连接同一网络后扫码。页面应显示「已连接」、输入框、列表、底部按钮和悬浮球。示例会故意发送一次失败请求，并输出一条控制台错误。
2. **基本交互。** 在输入框中输入文字。把悬浮球拖到另一侧，松手后应自动贴边。进入点选状态后滚动列表，点选状态应保持不变。
3. **点选元素。** 点选「提交」，提交次数不应增加。展开详情，应能看到 `#submit` 和 `/api/missing`。输入批注，确认键盘弹出时发送按钮仍可点击。在横屏、深色模式和底部安全区下重复检查。
4. **交给 Agent。** 发送批注后让 Agent 读取，核对备注、选择器、视口和失败请求。验证重试时，在页面打开后断开手机网络再发送，重新联网后原备注应仍在。
5. **热更新。** 修改 `test/fixtures/mobile/style.css` 中的 `--accent` 并保存。按钮颜色应随之更新，已输入的文字应保留。验收后还原样式。调用 `resolve_feedback` 后再次读取，应只剩待处理的批注。
6. **跨网访问。** 先结束示例，单独运行 `npx vite test/fixtures/mobile --host 127.0.0.1`，让 Agent 用实际地址和 `tunnel: "auto"` 启动预览。拿到公网 HTTPS 地址后，把手机切到移动数据重新扫码，复验批注和热更新。完成后调用 `stop_preview`，再手动结束 Vite。

## 常见问题

| 现象 | 排查方法 |
| --- | --- |
| 提示找不到 `dist` 中的文件 | 在仓库中运行 `npm ci` 和 `npm run build`，并检查宿主使用的脚本路径。 |
| 在终端运行 `carry-preview mcp` 没有输出 | 这是正常的，它在等待宿主发送协议消息。请在宿主中查看工具列表，或在终端运行 `carry-preview --version`。 |
| 没有手机二维码 | 确认电脑有 Wi-Fi 或有线网络的 IPv4 地址。只有回环或虚拟网卡时，重新联网后再启动预览。 |
| 手机打不开页面 | 确认手机能访问电脑、网络没有开启访客隔离，并核对终端显示的实际端口。 |
| 提示链接已失效 | 预览已重启，请扫描新的二维码。 |
| 502 错误 | 在电脑上确认开发服务在同一主机和端口上仍能访问。 |
| 没有悬浮球 | 确认是顶层页面且包含 `<head>`，页面内的 CSP `<meta>` 允许同源脚本。 |
| Agent 读不到批注 | 四个工具要使用相同的 `projectDir`。旧的单项目配置中，`CARRY_PREVIEW_DIR` 应指向 `.carry-preview` 目录。 |
| 能打开页面但没有热更新 | 先确认不经过 carry-preview 时热更新正常，再检查开发服务是否写死了 WebSocket 的主机或端口。 |
