# Mobile Review for DeepSeek Harness

**English** · [简体中文](README.zh-CN.md)

Preview the project you're working on in DeepSeek Harness (DSH) on your phone, and hand notes from the phone straight to the agent. This plugin registers the [mobile-review](../../README.md) MCP server for you and keeps every call scoped to the current project.

## Usage

In a local project session, ask:

> Preview this project on my phone.

The agent starts or reuses your dev server and shows a QR code and a phone link. If the chat can't display images, open the QR page link on your computer.

Scan the code with a phone on the same network. Tap the floating button, tap the element you want to change, and send a note. Then ask the agent to read the phone feedback for the project. When you're done, ask it to stop the phone preview. Your dev server keeps running.

## Install

In DSH, open Plugins → Add plugin and enter `dsh-mobile-review`. From the CLI:

```powershell
dsh plugin --profile web add dsh-mobile-review
```

Once listed in the plugin market, you can also search for "Mobile Review" there. npm installs the standalone `mobile-review` kernel as a dependency, so the repository isn't needed.

## Install from source

The plugin runs the local build of mobile-review. We tested it on Windows with DSH Desktop and the DSH CLI at `0.3.0-rc.1`. From the repository root, build once with Node.js 24 and npm.

```sh
npm ci
npm run build
```

### DSH Desktop

Run this command in PowerShell from the same directory to get the local install address.

```powershell
"link:" + (Resolve-Path -LiteralPath 'plugins/dsh-mobile-review').Path.Replace('\','/')
```

1. Copy the entire output line, including `link:`.
2. In DSH, open **Plugins → Add plugin**, choose the third-party plugin installer, paste the address, and enable the plugin after installation.
3. Open **Mobile Review** and check that one instance is running. Ask for a preview in a local project session. The plugin registers MCP automatically and works independently of the remote control plugin. Once enabled, a `mobile-review` row appears under **Plugins → Connectors → Custom MCP servers**.

You can disable or uninstall the plugin from the same details page.

### DSH Web or SDK

In PowerShell, add the plugin to the profile you use. Replace `web` with `sdk` for the SDK profile.

```powershell
$plugin = (Resolve-Path -LiteralPath 'plugins/dsh-mobile-review').Path.Replace('\','/')
dsh plugin --profile web add "link:$plugin"
```

### Updating a local link

Both installation methods need the repository, its dependencies, and `dist/` to stay in place. Copying only the plugin folder leaves it without its server. After changing the server code, rebuild from the repository root and disable and re-enable the plugin. If the host cannot reload plugins, restart that DSH instance.

## How it behaves

- **Registration.** When DSH's config editor is available, the plugin adds a managed `mcp-server-mobile-review` row (`@deepseek-ai/dsh-mcp-manager/server`) to the profile patch, so the `mobile-review` server appears under **Plugins → Connectors → Custom MCP servers** with its own switch and settings. If the editor is unavailable or the write fails, it falls back to registering the server directly with the MCP manager, and no row appears in Connectors. If a server or config row with that name already exists, even a disabled one, the plugin leaves it alone.
- **Project scope.** The plugin gives the agent the session's working folder. Every call must pass an absolute `projectDir` inside that folder; a subfolder is fine for monorepo apps. Calls are rejected when `projectDir` is missing, relative, or points to another project, and when the session runs on a remote host.
- **Network.** Previews use the local network unless you explicitly ask for access from another network. Links and QR codes contain an access token, so don't share them. Notes are stored in the project's `.mobile-review/` folder.
- **Disable or uninstall.** Removes the `mcp-server-mobile-review` row this plugin inserted (delete it in Connectors if automatic removal fails), removes any MCP server and tools it registered at runtime, and stops the previews it started. A standalone CLI or a manually configured server keeps running.

## Test and uninstall

With `@deepseek-ai/dsh` installed globally through npm, run `npm test` in `plugins/dsh-mobile-review`. The test uses its own Cordis instance, temporary projects and a local dev server. No model account is needed.

To remove the plugin from the `web` profile:

```powershell
dsh plugin --profile web remove dsh-mobile-review
```
