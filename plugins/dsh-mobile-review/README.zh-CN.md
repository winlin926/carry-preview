# Mobile Review · 手机真机预览调试

[English](README.md) · **简体中文**

把在 DeepSeek Harness（DSH）里开发的 Web / H5 前端项目直接扫到实体手机上预览。哪里不对，在手机上点选元素写句批注，Agent 就会读到上下文并改代码；手机热更新后，橙色图钉实时变绿并显示修复说明。

## 界面预览

首次打开：三步引导和可复制的聊天指令，高级设置默认收起。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/onboarding-dark.png">
  <img src="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/onboarding-light.png" alt="首次打开插件详情页：三步预览引导与可复制的聊天指令，高级设置默认收起" width="860">
</picture>

预览运行中：状态、手机入口和待处理批注一目了然。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/active-dark.png">
  <img src="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/active-light.png" alt="预览运行中的插件详情页：显示 1 个预览运行中，并提供扫码页、手机链接和待处理批注" width="860">
</picture>

<details>
<summary>更多状态：AI 自动处理关闭时的提醒</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/ai-off-dark.png">
  <img src="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/ai-off-light.png" alt="AI 自动处理关闭时，面板顶部显示提醒和一键重新开启按钮" width="860">
</picture>

</details>

## 安装

在 DSH 的「插件 → 插件市场」搜索 `mobile-review` 或「真机预览」，安装并启用即可。也可以在「插件 → 添加插件」输入 `dsh-mobile-review`。插件会自动注册好 MCP，并一并安装内核 `mobile-review`，不需要再手动配置。

## 怎么用

在任意本地 Web / H5 前端项目的 DSH 会话里直接说：

> 帮我把当前项目打开到手机上预览。

Agent 会启动或复用项目的 dev server，把二维码或电脑扫码页链接发给你。手机和电脑连同一个 Wi-Fi，扫码打开页面，点悬浮球，再点有问题的元素，写一句批注发送。

然后对 Agent 说「读取手机批注」，或者「盯着我的批注，来一条改一条」：Agent 会边改边把结果标为已解决，手机上的图钉随之变绿。想结束时说「停止手机预览」，原来的 dev server 会继续运行。

**适用范围**：只预览本地 HTTP 开发服务提供的 Web / H5 页面。原生 iOS / Android App、没有 Web 开发服务的 React Native / Flutter 应用、小程序请用各自平台的真机运行方式；uni-app、Taro、Capacitor、Ionic 等混合应用只预览其 H5 页面，原生能力仍需真机安装包验证。

## 插件能力

- **开箱即用**：自动注册 `mobile-review` MCP，批注按当前项目目录隔离，多个项目互不串线。
- **真机双向闭环**：手机点选批注，Agent 读取组件链、源码位置、红框截图和移动端诊断；修复结果通过 SSE 实时回写手机。
- **详情页看板**：在「插件 → 手机真机预览调试」查看在线预览与待处理批注，支持复制给 AI、全部标为已解决、停止预览。
- **可调偏好**：按需修改默认连接方式、AI 唤醒方式和项目补充要求；不用时可直接暂停或关闭。

## 隐私说明

仅用于本地开发调试，默认同 Wi-Fi 直连。预览链接和二维码带访问令牌，不要分享给外人；批注保存在项目 `.mobile-review/` 目录下，默认不进 Git。

## 更多

独立 CLI、MCP 配置、原理说明和故障排查见主仓库：[winlin926/mobile-review](https://github.com/winlin926/mobile-review/blob/main/README.zh-CN.md)。
