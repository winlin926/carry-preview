# Mobile Review for DeepSeek Harness

[English](README.md) · **简体中文**

在 DeepSeek Harness（DSH）里把当前开发中的前端项目直接扫到手机上看，手机上点选元素写的批注会直接传给 Agent 改代码。这个插件把 [mobile-review](../../README.zh-CN.md) 注册进 DSH，把每次工具调用锁定在当前本机项目目录内，并在插件详情页提供状态看板、偏好设置和内置 `/mobile-review` 技能。

## 怎么用

在本机项目会话里，直接对 Agent 说：

> 帮我把当前项目打开到手机上预览。

Agent 会自动启动或复用项目的 dev server，把二维码和手机链接发给你；如果聊天窗口不方便直接看图，点它给的电脑扫码页链接就行。

手机连同一 Wi-Fi 扫码打开后，点悬浮球选中有问题的元素、写批注发送，再对 Agent 说「读取这个项目的手机批注」，或者直接打开「插件 → 手机真机预览调试」详情页看板处理。调试结束可以在看板里直接点「停止」或对 Agent 说「停止手机预览」，原来的 dev server 会继续留着不关。

## 插件详情页看板

面板只挂载在 `plugins.bundle.config` 槽位（按 npm 包名 `dsh-mobile-review` 注册），直接嵌在插件详情页 README 下方；Host 侧关闭了 DSH 自动生成的裸表单。

### 真机预览与批注

- **服务状态**：显示预览服务已就绪 / 预览工具已暂停 / 服务连接异常；异常时可点「重连」重启 MCP 或重新挂载。
- **在线预览列表**：显示项目名、完整路径、端口、同网 / 公网 HTTPS 标签；若预览由外部终端或其他进程启动，会附「外部终端」标签。每行可「打开扫码页」「复制手机链接」「停止」。
- **停止**：通过宿主 MCP 工具关闭该项目的预览代理与公网隧道，绝不杀共享的 MCP 进程。外部终端启动的预览会提示「该预览由外部终端或其他进程启动，请在对应终端按 Ctrl+C 停止」，不会误杀。
- **手机批注列表**：多项目时可切换项目，支持「待处理 (N) / 全部 (M)」切换；待处理 ≥ 2 条时出现「全部标为已解决 (N)」。每条待处理批注可「复制给 AI」，生成紧凑提示词，例如：`请处理手机批注 [demo] #submit："按钮有点窄"（视口 390×844，底部安全区 34px）`。
- 看板单次最多返回 50 条批注（优先待处理项，再按时间保留最近已解决项），项目统计仍反映全量历史数量。
- 展开批注详情可看元素文本与 `rect` 尺寸、视口与 `safeArea` / `visualViewport`、控制台红/黄条数与内容，以及失败请求的状态码和 URL。
- 没有任何在线预览和历史批注时，显示引导：「在本地项目对话中发送『在手机上预览当前项目』，手机扫码点选元素后，批注会自动同步到这里。」

标记已解决只向项目 `.mobile-review/events.jsonl` 追加 `{ "type": "ack", "id", "at", "by": "mcp" }`，绝不重写整个日志文件。

### 偏好设置

- **默认连接方式**（`defaultTunnel`）：同一 Wi-Fi（`off`，默认）/ 自动公网（`auto`）/ Tailscale / Cloudflare。选择后会追加到 AI 启动预览时收到的规则与技能内容里。
- **AI 唤醒方式**（`skillMode`）：自动 + /命令（`all`，默认）/ 仅 /命令（`manual`）/ 关闭（`off`）。仅 /命令时，内置技能仍可由人通过 `/mobile-review` 唤起，但不会出现在模型可调用的技能目录中。
- **项目补充要求**（`customInstructions`）：最多 2000 字，只在点击「应用补充要求」时显式保存，并显示未保存提示，不会每敲一个字或切窗口失焦就写一次宿主配置。内容会追加到系统上下文与技能正文末尾。
- **高级 → 工具挂载位置**（`mcpMode`）：显示在连接器（`connector`，默认）/ 后台隐藏（`silent`）/ 暂停工具（`paused`）。暂停时会移除受管连接器行、撤销运行时 MCP 注册、隐藏系统上下文并让技能列表返回空。
- **高级 → 当前生效规则预览**：只读查看当前注入给 AI 的系统上下文与内置 `SKILL.md`，并提供「恢复默认设置」一键 `unset` 所有覆盖字段。

枚举项点击即保存；界面文案跟随 DSH 当前语言（中文 / English）自动切换。

## 内置技能

插件注册 `mobile-review` 技能提供方。技能正文在构建时从仓库根目录 `SKILL.md` 同步到插件 `dist/SKILL.md`，因此独立从 npm 安装也能读到。默认「自动 + /命令」既允许模型按对话意图调用，也允许用户输入 `/mobile-review`；「仅 /命令」会从模型目录隐藏；「关闭」则完全移除。当默认连接方式不是 `off` 或填写了项目补充要求时，会以清晰的分隔标题追加到技能正文和系统上下文末尾，不改动第 1~6 步主干与 `projectDir` 硬约束。

## 安装

在 DSH 的「插件 → 添加插件」里输入 `dsh-mobile-review` 安装并启用；命令行可以用：

```powershell
dsh plugin --profile web add dsh-mobile-review
```

插件市场收录后，也可以直接在插件市场搜索「手机真机预览调试」（英文界面显示 Mobile Review）安装。插件会从 npm 一并装上内核 `mobile-review`，无需保留源码仓库。

## 从源码安装

当前插件使用仓库的本地构建产物（已在 Windows 的 DSH Desktop 与 CLI `0.3.0-rc.x` 上验证）。请使用 Node.js 24 和 npm，先在仓库根目录构建一次：

```sh
npm ci
npm run build
```

根目录 `npm run build` 在编译内核 `dist/` 之后会一并构建插件的 `dist/`（`index.js`、`typert.js`、`client.js` 以及同步的 `SKILL.md`）。

### DSH 桌面端

在仓库根目录打开 PowerShell，生成本机的 `link:` 安装地址：

```powershell
"link:" + (Resolve-Path -LiteralPath 'plugins/dsh-mobile-review').Path.Replace('\','/')
```

1. 复制输出的整行 `link:...` 地址。
2. 在 DSH 里打开「插件 → 添加插件 → 安装第三方插件」，粘贴地址安装，选「立即启用」。
3. 点进「手机真机预览调试」详情页，确认状态为「1 运行中」。默认的 `connector` 模式启用后，去「插件 → 连接器 → 自定义 MCP 服务器」就能看到 `mobile-review` 一行，之后在本机项目会话里直接说预览指令即可，不用手配 MCP。

停用或卸载都在同一个详情页操作。

### DSH Web / SDK

用 PowerShell 把插件加到对应的 profile 里（下面以 `web` 为例，用 SDK 时把 `web` 换成 `sdk`）：

```powershell
$plugin = (Resolve-Path -LiteralPath 'plugins/dsh-mobile-review').Path.Replace('\','/')
dsh plugin --profile web add "link:$plugin"
```

### 更新源码后怎么生效

以上两种方式都会直接读取仓库目录里的 `node_modules` 和 `dist/`，不要把插件子目录单独拷出来用。拉取或修改源码后，在仓库根目录重新跑 `npm run build`，再去 DSH 里停用并重新启用插件（如果当前客户端不支持热重载，重启一下 DSH 即可）。

## 插件行为说明

* **挂载模式**：`connector` 会写入一条受管的 `mcp-server-mobile-review`（`@deepseek-ai/dsh-mcp-manager/server`）连接器行，让 `mobile-review` 显示在「插件 → 连接器 → 自定义 MCP 服务器」里；写不进去时自动降级为运行时注册。`silent` 移除受管行、只做后台运行时注册。`paused` 两者都移除并从 AI 侧隐藏工具。重启后仍会按 id 认领上一次运行写入的受管行，停用或卸载时照常清理。协调过程串行执行，遇到 `HMR transactions cannot be nested` 会按 150ms 退避最多重试 60 次；只删除本插件创建的 `mcp-server-mobile-review` 行，绝不删除或覆盖用户自己添加的同名 `mobile-review` 行，也不动已存在的同名服务配置。
* **目录防串项目**：插件会把当前会话的工作目录注入给 Agent，并用工具守卫校验每次调用的 `projectDir` 必须是该目录（或其子应用）的绝对路径。路径缺失、写了相对路径、跨项目调用，或者在远程主机会话里调用，都会被直接拦下。看板里的 `resolveFeedback` / `stopPreview` 同样用 `realpathSync.native` 校验已知本机工作区范围。
* **工作区扫描**：看板根路径来自 `workspaceRegistry` 与会话中记录的本机目录；只检查根目录自身及最多两层子目录，跳过隐藏目录以及 `node_modules`、`dist`、`target`、`build`、`out`、`coverage`、`vendor`；对未标记停止的 `state.json`，用 500ms 超时探活 `/_mobile_review_/health` 并核对 `startedAt`，不会把陈旧的 `state.json` 当成在线。
* **网络与隐私**：除非你明确要求跨网访问或把默认连接方式改成了公网，否则默认只走局域网。预览链接和二维码带访问 Token，不要分享给外人；批注记录保存在项目的 `.mobile-review/` 目录下。
* **停用与卸载**：会自动清理本插件写入的 `mcp-server-mobile-review` 连接器配置（如果自动清理失败，去连接器页手动删掉这一行即可），同时注销 MCP 工具并停掉由它拉起的预览，不影响你独立跑的 CLI 或手动配置的 MCP 服务。

## 运行测试与卸载

在已经全局安装 `@deepseek-ai/dsh` 的环境里，进入 `plugins/dsh-mobile-review` 执行 `npm test` 即可跑完整测试（`pretest` 会先重新构建插件，测试内部起独立的 Cordis 实例、临时项目、本地 dev server 与独立 CLI 预览，不消耗模型额度，也不需要登录账号）。

从 `web` profile 卸载插件：

```powershell
dsh plugin --profile web remove dsh-mobile-review
```
