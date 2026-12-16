# Mobile Review · Real-device preview for DeepSeek Harness

**English** · [简体中文](README.zh-CN.md)

Preview the frontend project you're building in DeepSeek Harness (DSH) on a real phone. When something looks wrong, tap the element and leave a note; the agent reads the context and fixes the code, the phone hot-reloads, and the orange pin turns green with a short summary.

## Install

In DSH, open **Plugins → Plugin Market** and search for `mobile-review` (or `real-device preview`), then install and enable it. You can also add `dsh-mobile-review` from **Plugins → Add plugin**. The plugin registers the MCP server for you and installs the standalone `mobile-review` kernel; no manual MCP setup is needed.

## Usage

In any local frontend project chat in DSH, just say:

> Preview this project on my phone.

The agent starts or reuses your dev server and sends a QR code or a computer QR-page link. Connect your phone to the same Wi-Fi, scan the code, tap the floating button, then tap the element that looks wrong and send a short note.

Then tell the agent to read the phone feedback, or to watch your notes and fix them one by one. It marks each note resolved as it goes, and the pin on your phone turns green. Say "stop the phone preview" when you're done; your dev server keeps running.

## What the plugin adds

- **Zero setup**: registers the `mobile-review` MCP server automatically and keeps notes scoped to the current project, so multiple projects never mix.
- **Two-way real-device loop**: element, component chain, source location, annotated screenshot and mobile diagnostics flow to the agent; fix status streams back to the phone over SSE.
- **Plugin page dashboard**: see running previews and pending notes, copy a note for the AI, mark notes resolved, or stop a preview from **Plugins → Mobile Review**.
- **Optional preferences**: change the default network, how the AI is woken, or project-specific instructions; pause or switch off the plugin whenever you like.

## Privacy

Use it only for local development on networks you trust. The default is same-Wi-Fi only. Preview links and QR codes contain an access token, so don't share them. Notes live in the project's `.mobile-review/` folder and stay out of Git by default.

## More

Standalone CLI usage, manual MCP setup, how it works and troubleshooting live in the main repository: [winlin926/mobile-review](https://github.com/winlin926/mobile-review#readme).
