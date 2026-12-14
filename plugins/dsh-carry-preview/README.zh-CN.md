# Carry Preview for DeepSeek Harness

[English](README.md) · **简体中文**

在 DeepSeek Harness（DSH）中，把正在开发的项目打开到手机上，并把手机上的批注直接交给 Agent。插件会自动注册 [carry-preview](../../README.zh-CN.md) MCP 服务，并确保每次调用都限定在当前项目内。

## 使用方法

在本机项目会话中对 Agent 说：

> 帮我把当前项目打开到手机上预览。

Agent 会启动或复用开发服务，并给出二维码和手机链接。聊天窗口无法显示图片时，在电脑上打开扫码页链接即可。

用同一网络下的手机扫码。轻点悬浮球，点选要修改的元素并发送批注。然后对 Agent 说「读取这个项目的手机批注」。用完后说「停止手机预览」，开发服务会继续运行。

## 从源码安装

插件直接使用本仓库的构建产物。Windows 上已验证 DSH Desktop 和 CLI `0.3.0-rc.1`。使用 Node.js 24 和 npm，在仓库根目录构建一次。

```sh
npm ci
npm run build
```

### DSH 桌面版

在同一目录打开 PowerShell，生成本机的安装地址。

```powershell
"link:" + (Resolve-Path -LiteralPath 'plugins/dsh-carry-preview').Path.Replace('\','/')
```

1. 复制以 `link:` 开头的整行输出。
2. 在 DSH 打开「插件 → 添加插件 → 安装第三方插件」，粘贴安装地址并安装，选择「立即启用」。
3. 打开「Carry Preview 真机预览」详情，确认显示「1 运行中」。在本机项目会话中使用上面的预览指令，无需另配 MCP 或安装远控插件。插件启用后，可在「插件 → 连接器 → 自定义 MCP 服务器」看到 `carry-preview` 一行。

可在同一详情页停用或卸载。

### DSH Web 或 SDK

用 PowerShell 将插件添加到所用的配置。以下命令适用于 `web`，使用 SDK 时将配置名换成 `sdk`。

```powershell
$plugin = (Resolve-Path -LiteralPath 'plugins/dsh-carry-preview').Path.Replace('\','/')
dsh plugin --profile web add "link:$plugin"
```

### 更新本地链接

两种方式都需要保留整个仓库、依赖和 `dist/`。单独复制插件目录会找不到服务。更新内核源码后，在仓库根目录重新构建，再停用并重新启用插件。宿主不支持热重载时，重启对应的 DSH 实例。

## 运行规则

- **注册。** 插件优先通过 DSH 的配置编辑器在 profile 补丁写入一行 `mcp-server-carry-preview`（`@deepseek-ai/dsh-mcp-manager/server`），让 `carry-preview` 服务显示在「插件 → 连接器 → 自定义 MCP 服务器」中，带开关和设置。宿主没有配置编辑器或写入失败时，退回直接向 MCP 管理器注册，此时连接器页不会显示该行。如果已存在同名服务或同名配置行（即使处于停用状态），插件会保留原配置，不再注册。
- **项目范围。** 插件把会话的工作目录提供给 Agent。每次调用都必须传入位于该目录内的绝对路径 `projectDir`，多应用仓库可以使用子目录。`projectDir` 缺失、为相对路径或指向其他项目，以及会话运行在远程主机上时，调用都会被拒绝。
- **网络。** 除非你明确要求跨网访问，预览只使用局域网。链接和二维码包含访问凭据，请勿分享。批注保存在项目的 `.carry-preview/` 目录中。
- **停用与卸载。** 会移除本插件插入的 `mcp-server-carry-preview` 配置行（自动移除失败时请在连接器中手动删除），移除运行时注册的 MCP 服务和工具，并关闭它启动的预览。独立运行的 CLI 和手动配置的服务不受影响。

## 测试与卸载

在已通过 npm 全局安装 `@deepseek-ai/dsh` 的环境中，进入 `plugins/dsh-carry-preview` 运行 `npm test`。测试使用独立的 Cordis 实例、临时项目和本地开发服务，无需模型账号。

从 `web` 配置中移除插件：

```powershell
dsh plugin --profile web remove dsh-carry-preview
```
