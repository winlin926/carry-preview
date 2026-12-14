# Mobile Review for DeepSeek Harness

[English](README.md) · **简体中文**

在 DeepSeek Harness（DSH）里把当前开发中的前端项目直接扫到手机上看，手机上点选元素写的批注会直接传给 Agent 改代码。这个插件是个薄壳，只负责把 [mobile-review](../../README.zh-CN.md) 注册进 DSH 的 MCP 连接器，并把每次工具调用锁定在当前本机项目目录内。

## 怎么用

在本机项目会话里，直接对 Agent 说：

> 帮我把当前项目打开到手机上预览。

Agent 会自动启动或复用项目的 dev server，把二维码和手机链接发给你；如果聊天窗口不方便直接看图，点它给的电脑扫码页链接就行。

手机连同一 Wi-Fi 扫码打开后，点悬浮球选中有问题的元素、写批注发送，再对 Agent 说「读取这个项目的手机批注」。调试结束说「停止手机预览」，原来的 dev server 会继续留着不关。

## 安装

在 DSH 的「插件 → 添加插件」里输入 `dsh-mobile-review` 安装并启用；命令行可以用：

```powershell
dsh plugin --profile web add dsh-mobile-review
```

插件市场收录后，也可以直接在插件市场搜索「手机真机预览调试」（英文界面显示 Mobile Review）安装。插件会从 npm 一并装上内核 `mobile-review`，无需保留源码仓库。

## 从源码安装

当前插件直接复用仓库根目录的构建产物（已在 Windows 的 DSH Desktop 与 CLI `0.3.0-rc.1` 上验证）。请使用 Node.js 24 和 npm，先在仓库根目录构建一次：

```
npm ci
npm run build

```

### DSH 桌面端

在仓库根目录打开 PowerShell，生成本机的 `link:` 安装地址：

```
"link:" + (Resolve-Path -LiteralPath 'plugins/dsh-mobile-review').Path.Replace('\','/')

```

1. 复制输出的整行 `link:...` 地址。

2. 在 DSH 里打开「插件 → 添加插件 → 安装第三方插件」，粘贴地址安装，选「立即启用」。

3. 点进「手机真机预览调试」详情页，确认状态为「1 运行中」。启用后去「插件 → 连接器 → 自定义 MCP 服务器」就能看到 `mobile-review` 一行，之后在本机项目会话里直接说预览指令即可，不用手配 MCP，也不依赖远控插件。

停用或卸载都在同一个详情页操作。

### DSH Web / SDK

用 PowerShell 把插件加到对应的 profile 里（下面以 `web` 为例，用 SDK 时把 `web` 换成 `sdk`）：

```
$plugin = (Resolve-Path -LiteralPath 'plugins/dsh-mobile-review').Path.Replace('\','/')
dsh plugin --profile web add "link:$plugin"

```

### 更新源码后怎么生效

以上两种方式都会直接读取仓库目录里的 `node_modules` 和 `dist/`，不要把插件子目录单独拷出来用。拉取或修改源码后，在仓库根目录重新跑 `npm run build`，再去 DSH 里停用并重新启用插件（如果当前客户端不支持热重载，重启一下 DSH 即可）。

## 插件行为说明

* **连接器注册**：启用时优先通过 DSH 配置管理写入一条 `mcp-server-mobile-review`（`@deepseek-ai/dsh-mcp-manager/server`）记录，让 `mobile-review` 显示在「插件 → 连接器 → 自定义 MCP 服务器」里，方便单独开关或查看。如果当前环境没有配置管理接口或写入失败，会自动降级为运行时注册（能正常用，但连接器列表里不显示这一行）。如果你之前已经手动配过同名服务，插件会保留你的原配置，不会覆盖。

* **目录防串项目**：插件会把当前会话的工作目录注入给 Agent，并用工具守卫校验每次调用的 `projectDir` 必须是该目录（或其子应用）的绝对路径。路径缺失、写了相对路径、跨项目调用，或者在远程主机会话里调用，都会被直接拦下。

* **网络与隐私**：除非你明确要求跨网访问，否则默认只走局域网。预览链接和二维码带访问 Token，不要分享给外人；批注记录保存在项目的 `.mobile-review/` 目录下。

* **停用与卸载**：会自动清理本插件写入的 `mcp-server-mobile-review` 连接器配置（如果自动清理失败，去连接器页手动删掉这一行即可），同时注销 MCP 工具并停掉由它拉起的预览，不影响你独立跑的 CLI 或手动配置的 MCP 服务。

## 运行测试与卸载

在已经全局安装 `@deepseek-ai/dsh` 的环境里，进入 `plugins/dsh-mobile-review` 执行 `npm test` 即可跑完整测试（内部起独立的 Cordis 实例、临时项目和本地 dev server，不消耗模型额度，也不需要登录账号）。

从 `web` profile 卸载插件：

```
dsh plugin --profile web remove dsh-mobile-review

```
