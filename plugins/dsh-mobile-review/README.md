# Mobile Review · Real-device preview for DeepSeek Harness

**English** · [简体中文](README.zh-CN.md)

Preview the Web / H5 frontend project you're building in DeepSeek Harness (DSH) on a real phone. When something looks wrong, tap the element and leave a note; the agent reads the context and fixes the code, the phone hot-reloads, and the orange pin turns green with a short summary.

## Preview

On first open: a three-step guide with a copyable chat prompt, while advanced settings stay out of the way.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/onboarding-dark.png">
  <img src="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/onboarding-light.png" alt="The plugin page on first open: a three-step preview guide with a copyable chat prompt, and collapsed advanced settings" width="860">
</picture>

While a preview is running: status, phone entry points and pending notes at a glance.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/active-dark.png">
  <img src="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/active-light.png" alt="The plugin page with a running preview: one phone preview running, QR page and link actions, and two pending notes" width="860">
</picture>

<details>
<summary>More states: the reminder when AI handling is off</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/ai-off-dark.png">
  <img src="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/ai-off-light.png" alt="A reminder at the top of the panel when AI handling is off, with a one-click button to turn it back on" width="860">
</picture>

</details>

## Install

In DSH, open **Plugins → Plugin Market** and search for `mobile-review` (or `real-device preview`), then install and enable it. You can also add `dsh-mobile-review` from **Plugins → Add plugin**. The plugin registers the MCP server for you and installs the standalone `mobile-review` kernel; no manual MCP setup is needed.

## Usage

In any local Web / H5 frontend project chat in DSH, just say:

> Preview this project on my phone.

The agent starts or reuses your dev server and sends a QR code or a computer QR-page link. Connect your phone to the same Wi-Fi, scan the code, tap the floating button, then tap the element that looks wrong and send a short note.

Then tell the agent to read the phone feedback, or to watch your notes and fix them one by one. It marks each note resolved as it goes, and the pin on your phone turns green. Say "stop the phone preview" when you're done; your dev server keeps running.

**Scope**: Web / H5 pages served by a local HTTP dev server only. Native iOS/Android apps, React Native or Flutter apps without a web dev server, and mini-programs need their own platform tools for real-device runs. For hybrid apps such as uni-app, Taro, Capacitor or Ionic, only the H5 page is previewed; native-only features still need a device build.

## What the plugin adds

- **Zero setup**: registers the `mobile-review` MCP server automatically and keeps notes scoped to the current project, so multiple projects never mix.
- **Two-way real-device loop**: element, component chain, source location, annotated screenshot and mobile diagnostics flow to the agent; fix status streams back to the phone over SSE.
- **Plugin page dashboard**: see running previews and pending notes, copy a note for the AI, mark notes resolved, or stop a preview from **Plugins → Mobile Review**.
- **Optional preferences**: change the default network, how the AI is woken, or project-specific instructions; pause or switch off the plugin whenever you like.

## Privacy

Use it only for local development on networks you trust. The default is same-Wi-Fi only. Preview links and QR codes contain an access token, so don't share them. Notes live in the project's `.mobile-review/` folder and stay out of Git by default.

## More

Standalone CLI usage, manual MCP setup, how it works and troubleshooting live in the main repository: [winlin926/mobile-review](https://github.com/winlin926/mobile-review#readme).
