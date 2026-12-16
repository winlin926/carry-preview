# Mobile Review for DeepSeek Harness

**English** · [简体中文](README.zh-CN.md)

Preview the project you're working on in DeepSeek Harness (DSH) on your phone, and hand notes from the phone straight to the agent. This plugin registers the [mobile-review](../../README.md) MCP server for you, keeps every call scoped to the current project, and adds a dashboard, preferences, and a built-in `/mobile-review` skill on the plugin details page.

## Usage

In a local project session, ask:

> Preview this project on my phone.

The agent starts or reuses your dev server and shows a QR code and a phone link. If the chat can't display images, open the QR page link on your computer.

Scan the code with a phone on the same network. Tap the floating button, tap the element you want to change, and send a note. Then ask the agent to read the phone feedback for the project, or open **Plugins → Mobile Review** to work from its dashboard. When you're done, stop the preview from the dashboard or ask the agent. Your dev server keeps running.

## Dashboard on the plugin page

The plugin details page renders its own configuration slot (`plugins.bundle.config`, keyed by `dsh-mobile-review`) below the README; DSH's auto-generated bare form is turned off.

### Phone preview & notes

- **Service status** shows whether the preview service is ready, paused, or unreachable, with a **Reconnect** action when it fails.
- **Online previews** list each running preview with its project, path, port, and same-Wi-Fi / public HTTPS tag (plus an **External terminal** tag when another process started it). Actions: **Open QR page**, **Copy phone link**, and **Stop**.
- **Stop** closes the proxy and public tunnel for that project through the host MCP tool. It never kills the shared MCP process. If the preview was started by a CLI or another process, the dashboard says so and asks you to press Ctrl+C in that terminal instead.
- **Phone notes** can be filtered by project and switched between **Pending** and **All**. When at least two notes are pending, **Resolve all** marks them in one click (one `resolveFeedback` call per project). Each pending note has **Copy for AI**, which copies a compact prompt such as `Please fix the phone note [demo] #submit: "The button is too narrow" (viewport 390×844, bottom safe area 34px)`.
- The dashboard returns at most 50 notes at a time (pending notes first, then the most recent resolved notes) while project counters still reflect the full history.
- Expanding a note shows the element text and rect, viewport, safe-area and visual viewport, console errors/warnings, and failed requests with HTTP status and URL.
- With no previews and no notes, a short guide explains how to start from a local project chat.

Marking a note resolved only appends `{ "type": "ack", "id", "at", "by": "mcp" }` to the project's `.mobile-review/events.jsonl`; it never rewrites the log.

### Preferences

- **Default network** (`defaultTunnel`): Same Wi-Fi (`off`, default), Auto public (`auto`), Tailscale, or Cloudflare. The chosen tunnel is appended to the instructions the AI receives when starting a preview.
- **AI activation** (`skillMode`): Auto + /command (`all`, default), `/command` only (`manual`), or Off (`off`). In manual mode the built-in skill stays available to `/mobile-review` for people but is hidden from model-facing catalogs.
- **Project instructions** (`customInstructions`): up to 2000 characters appended to both the injected system context and the skill body. Saved only when you click **Apply instructions**, with an unsaved-changes hint; it does not write on every keystroke or when the window loses focus.
- **Advanced → Tool mounting** (`mcpMode`): Show in Connectors (`connector`, default), Hide in background (`silent`), or Pause tools (`paused`). Paused removes the managed connector row, revokes the runtime MCP registration, hides the injected system context, and returns an empty skill list.
- **Advanced → Active prompt & skill**: read-only preview of the system context and built-in `SKILL.md` currently in effect, plus **Restore defaults**, which unsets all overridden fields.

Enum changes are saved immediately through DSH's settings form. The panel follows the active DSH locale (Chinese or English).

## Built-in skill

The plugin registers a `mobile-review` skill provider. Its body is synced from the repository root `SKILL.md` into `dist/SKILL.md` at build time, so an independent npm install can read it. The default (Auto + /command) lets the AI invoke it from conversation intent and lets people invoke `/mobile-review`; `/command` only hides it from model catalogs; Off removes it entirely. When `defaultTunnel` is not `off` or `customInstructions` is non-empty, those preferences are appended to the skill body and to the system context without changing steps 1–6 or the `projectDir` guard.

## Install

In DSH, open Plugins → Add plugin and enter `dsh-mobile-review`. From the CLI:

```powershell
dsh plugin --profile web add dsh-mobile-review
```

Once listed in the plugin market, you can also search for "Mobile Review" there. npm installs the standalone `mobile-review` kernel as a dependency, so the repository isn't needed.

## Install from source

The plugin runs the local build of mobile-review. We tested it on Windows with DSH Desktop and the DSH CLI at `0.3.0-rc.x`. From the repository root, build once with Node.js 24 and npm:

```sh
npm ci
npm run build
```

`npm run build` compiles the kernel `dist/` and then builds the plugin's `dist/` (`index.js`, `typert.js`, `client.js`, and the synced `SKILL.md`).

### DSH Desktop

Run this command in PowerShell from the same directory to get the local install address.

```powershell
"link:" + (Resolve-Path -LiteralPath 'plugins/dsh-mobile-review').Path.Replace('\','/')
```

1. Copy the entire output line, including `link:`.
2. In DSH, open **Plugins → Add plugin**, choose the third-party plugin installer, paste the address, and enable the plugin after installation.
3. Open **Mobile Review** and check that one instance is running. Ask for a preview in a local project session. With the default `connector` mode, a `mobile-review` row appears under **Plugins → Connectors → Custom MCP servers**.

You can disable or uninstall the plugin from the same details page.

### DSH Web or SDK

In PowerShell, add the plugin to the profile you use. Replace `web` with `sdk` for the SDK profile.

```powershell
$plugin = (Resolve-Path -LiteralPath 'plugins/dsh-mobile-review').Path.Replace('\','/')
dsh plugin --profile web add "link:$plugin"
```

### Updating a local link

Both installation methods need the repository, its dependencies, and `dist/` to stay in place. After changing the plugin source, rebuild from the repository root and disable and re-enable the plugin. If the host cannot reload plugins, restart that DSH instance.

## How it behaves

- **Registration modes.** `connector` adds a managed `mcp-server-mobile-review` row (`@deepseek-ai/dsh-mcp-manager/server`) so the server appears under Connectors with its own switch and settings; if the editor is unavailable or the write fails, it falls back to a runtime registration. `silent` removes that row and registers the server only at runtime. `paused` removes both and hides the tools from the AI. A managed row persisted by an earlier run is claimed by id after restart, so disabling or uninstalling still removes it. Reconciliation is serialized, retries `HMR transactions cannot be nested` up to 60 times at 150 ms, and never removes a user-owned row whose id is not `mcp-server-mobile-review` (even if it uses the same `mobile-review` server name). An existing configured server is left untouched.
- **Project scope.** The plugin gives the agent the session's working folder. Every call must pass an absolute `projectDir` inside that folder; a subfolder is fine for monorepo apps. Calls are rejected when `projectDir` is missing, relative, or points to another project, and when the session runs on a remote host. The dashboard validates paths the same way with `realpathSync.native`.
- **Workspace discovery.** The dashboard scans the workspace registry plus directories recorded from sessions, checking only each root and up to two non-hidden subdirectory levels (skipping `node_modules`, `.git`, `dist`, `target`, `build`, `out`, `coverage`, `vendor`) for `.mobile-review/`. A state file counts as running only when its local health endpoint answers `ok: true` with the same `startedAt`.
- **Network and privacy.** Previews use the local network unless you explicitly ask for another network or set a different default. Links and QR codes contain an access token, so don't share them. Notes are stored in the project's `.mobile-review/` folder.
- **Disable or uninstall.** Removes the `mcp-server-mobile-review` row this plugin inserted (delete it in Connectors if automatic removal fails), removes any MCP server and tools it registered at runtime, and stops the previews it started. A standalone CLI or a manually configured server keeps running.

## Test and uninstall

With `@deepseek-ai/dsh` installed globally through npm, run `npm test` in `plugins/dsh-mobile-review`. The tests build the plugin first (`pretest`), then use their own Cordis instance, temporary projects, a local dev server, and a standalone CLI preview. No model account is needed.

To remove the plugin from the `web` profile:

```powershell
dsh plugin --profile web remove dsh-mobile-review
```
