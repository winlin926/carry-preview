# 安装与真机验收

## 选择运行方式

当前版本尚未发布到 npm。按照 [README](README.md) 获取源码并运行 `npm ci` 和 `npm run build`。构建工具要求 Node.js `^22.18.0 || ^24.11.0 || >=26.0.0`。如果只想在手机上试用，直接运行 `npm run demo`，无需全局安装或配置 MCP。

要在其他项目使用，可以选以下一种方式。

- **直接使用构建目录**。先在仓库运行 `node bin/carry-preview.js --version`。保留仓库和依赖，在宿主中按下文配置绝对路径。修改源码后重新构建并重启 MCP。
- **链接到全局命令**。在仓库执行 `npm link`，在其他目录运行 `carry-preview --help` 验证。取消链接用 `npm unlink -g carry-preview`。
- **试用本地安装包**。在仓库执行 `npm pack`，它会自动构建。将生成的 `.tgz` 复制到一个空目录，在该目录按下面的示例安装。文件名以打包输出为准。运行安装包需要 Node.js 20.18.1 或更高版本。

```bash
npm init -y
npm install ./carry-preview-0.1.0.tgz
npm exec --offline -- carry-preview --version
```

## 配置编码工具

使用 stdio 连接。若全局命令可用，使用 `carry-preview` 加参数 `mcp` 即可。Windows 桌面程序找不到全局命令时，运行 `node -p "process.execPath"` 确认 Node 路径，下面两个绝对路径都应换成本机实际值。Windows 的 JSON 路径可使用正斜杠。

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

使用本地安装包时，将脚本路径改为安装目录下的 `node_modules/carry-preview/bin/carry-preview.js`。也可改用 `bin/carry-preview-mcp.js` 作为 Node 的唯一参数。两个入口任选一个即可。配置后确认宿主列出了 [四个 MCP 工具](README.md)。支持技能的宿主可读取 [SKILL.md](SKILL.md)。

在前端项目中对 Agent 说「帮我把当前项目打开到手机上预览」。Agent 启动或复用开发服务，将实际本机 HTTP 地址和项目目录交给 MCP。扫码发送备注后，再说「读取这个项目的手机批注」。

MCP 默认同网。手动运行 CLI 时默认尝试公网，若只需同网，请加 `--tunnel off`。已有公网预览被同网请求复用时，返回的链接和扫码页只提供同网入口，原公网通道仍然运行。需要关闭公网时，请让原启动者停止预览，再以同网模式启动。

## 验收示例

在本仓库运行 `npm run build` 和 `npm run demo`。示例位于 `test/fixtures/mobile/`，该目录也是真机验收时传给 MCP 的 `projectDir`。示例只开放局域网。终端会打印本机扫码页，按 Ctrl+C 可结束示例。

先在 Android Chrome 完成以下步骤，再用 iPhone Safari 复验。记录设备、浏览器、连接方式、屏幕方向和结果。浏览器模拟无法确认实体键盘、手势和安全区。

1. 手机连接同一局域网，扫电脑上的二维码。页面应显示「已连接」、输入框、列表、底部按钮和悬浮球。示例有意发送一次失败请求并输出控制台错误。
2. 在输入框中输入文字。拖动悬浮球到另一侧，松手后应贴边。进入点选状态，滚动列表应保持点选状态。
3. 点选「提交」，检查提交次数未增加。展开详情应看到 `#submit` 和 `/api/missing`。在批注里输入文字，检查键盘上方仍能点击发送。重复检查横屏、深色和底部安全区。
4. 发送后让 Agent 读取批注，核对备注、选择器、视口和失败请求。测试失败重试时可在页面已打开后临时断开手机网络，重连后应保留原备注。
5. 修改 `test/fixtures/mobile/style.css` 中的 `--accent` 并保存。观察按钮颜色更新且原输入保留，验收后还原样式。修复确认后调用 `resolve_feedback`，再次读取应只剩待处理项。
6. 异网验收时先关闭示例。单独启动 `npx vite test/fixtures/mobile --host 127.0.0.1`，让 Agent 使用实际地址和 `tunnel: "auto"` 启动预览。确认返回公网 HTTPS 地址后，手机切到蜂窝网络再扫码，复验批注和热更新。完成后调用 `stop_preview`，单独结束 Vite。

## 故障定位

| 现象 | 检查方法 |
| --- | --- |
| 提示找不到 `dist` 中的文件 | 在源码目录完成 `npm ci` 和 `npm run build`，检查桌面程序使用的脚本路径。 |
| 在终端启动 `carry-preview mcp` 后没有输出 | 该命令会等待宿主发送协议消息。请在宿主里检查工具列表，或在终端用 `--version` 检查安装。 |
| 无手机二维码 | 确认有可用的 Wi-Fi 或有线 IPv4 地址。只有回环或虚拟网卡时，重新联网后重启预览。 |
| 同网打不开 | 确认手机与电脑网络互通、没有访客网络隔离，并核对终端显示的实际监听端口。 |
| 链接失效 | 预览重启后，使用新的完整链接重新扫码。 |
| 502 | 在电脑上确认原开发服务仍可访问，核对主机和端口。 |
| 没有批注球 | 检查顶层页面是否有 HTML head，文档内的 CSP meta 是否允许同源脚本。 |
| 读不到批注 | 四个工具使用相同的 `projectDir`。旧的单项目配置中 `CARRY_PREVIEW_DIR` 应指向状态目录。 |
| 预览能打开但没有热更新 | 先确认原项目支持热更新，再检查开发服务是否写死了 WebSocket 的主机或端口。 |
