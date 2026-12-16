# mobile-review

**English** · [简体中文](README.zh-CN.md)

> Preview your Web / H5 project on a real phone and browse the whole product from the landing page. When something looks wrong, tap the element and leave a note: your AI edits the code, the phone hot-reloads, and the orange pin turns green live.

Works with **Claude Code, Cursor, Codex, DeepSeek Harness (DSH)** and any MCP-capable AI coding tool. No changes to app code, no app to install on the phone, and full proxying for multi-page and SPA routing.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/workflow-en-dark.svg">
  <img src="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/workflow-en-light.svg" alt="Four-step mobile-review loop: scan the QR code to open your localhost app on a real phone; tap an element and write a note; your coding agent reads the note, source context and screenshot over MCP and fixes the code; the pin on your phone turns green with the fix summary." width="1200">
</picture>

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/demo-poster.webp">
  <img src="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/demo.gif" alt="Annotation loop demo on a React 19 sample app (recorded in a mobile viewport): tap an element, send a note, and watch the pin turn green with the fix summary" width="300">
</picture>

> [!NOTE]
> Try it without installing: `npx mobile-review 5173`. Also on npm: `npm install -g mobile-review`. In DeepSeek Harness, install the `dsh-mobile-review` plugin. For other AI coding tools, add the MCP server below.

## Quick start

No clone needed. Start your dev server (for example Vite on `5173`), then run:

```bash
npx mobile-review 5173
```

Connect your phone to the same Wi-Fi and scan the QR code in the terminal. The default is local network only; if your terminal can't show the QR code, open the computer QR page link it prints.

To let your agent watch notes and fix them one by one, add this MCP server:

```json
{
  "mcpServers": {
    "mobile-review": { "command": "npx", "args": ["-y", "mobile-review", "mcp"] }
  }
}
```

Then ask:

> Preview this project on my phone and watch my notes, fixing them as they arrive.

The first `npx` call downloads the package. For Windows hosts that can't find the command, pinned versions or offline use, see [INSTALL.md](INSTALL.md).

## DeepSeek Harness plugin

In the DeepSeek Harness plugin market, search for `mobile-review` to install `dsh-mobile-review`. The plugin page needs no setup study: before a preview starts, it shows a three-step guide with a copyable chat prompt; while one is running, it puts the phone entry points and pending notes front and center.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/onboarding-dark.png">
  <img src="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/onboarding-light.png" alt="The plugin page on first open: a three-step preview guide with a copyable chat prompt, and collapsed advanced settings" width="860">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/active-dark.png">
  <img src="https://raw.githubusercontent.com/winlin926/mobile-review/main/docs/panel-preview/active-light.png" alt="The plugin page with a running preview: preview status, phone entry points and pending notes at a glance" width="860">
</picture>

## The real-device loop

1. The agent starts or reuses your dev server, calls `start_preview`, and shows you the QR code.
2. Scan it, tap the floating button, tap the element that's off, write a note and send it. Opening the note sheet preloads the capture script in the background; on send, the note carries a cropped screenshot with a red box around the target (JPEG ≤ 60KB). If capture fails or takes longer than 800ms, the note is sent as text only.
3. The agent reads notes with `get_mobile_feedback`, or loops `wait_for_feedback` in watch mode. Consecutive taps within a few seconds are batched together.
4. After fixing the code, the agent calls `resolve_feedback` with a short `summary`. The phone receives the status over SSE: the orange pin turns green and shows the summary. Pins and status survive a full page reload.

### MCP tools

| Tool | What it does |
| --- | --- |
| `start_preview` | Takes the local dev server `url` and an optional `tunnel` (`off` by default, same network). Returns a QR code, the phone link and a QR page for your computer. Reuses the running preview for the same project and server. |
| `get_mobile_feedback` | Returns the 10 most recent open notes. `limit` accepts 1 to 50; set `includeResolved` to include resolved notes. Screenshots come back as MCP image blocks. |
| `wait_for_feedback` | Blocks until new notes arrive, for hands-free watch loops. `timeoutSeconds` defaults to 30 (max 90); `batchWindowSeconds` defaults to 4 (max 10). The first call returns existing open notes; later calls return only notes not yet delivered to this process. Returns `timedOut: true` on timeout. |
| `resolve_feedback` | Marks the given `ids` as resolved and returns how many were newly resolved. Accepts an optional `summary` (≤ 500 chars) shown on the phone's pin. |
| `stop_preview` | Stops the preview this MCP server started. Your dev server keeps running. |

Every tool accepts `projectDir`. Pass the absolute path of the app's root folder so the agent always reads the right project. Two projects can be previewed at once, each with its own port and notes. Screenshots come back as MCP image blocks; `items[].screenshot.imageIndex` is the index of that image in the `content` array.

## What a note contains

| Field | Details |
| --- | --- |
| Element | CSS selector, tag, id, up to 24 classes, text and up to 400 characters of markup with form `value` attributes removed. In dev builds it also extracts the component chain and source location: React 18 (`_debugSource`, with line and column), React 19 (`_debugOwner` chain; `_debugStack` contributes only the source file, not compiled line numbers), Vue 3 (`__vueParentComponent` chain + `__file`), Svelte (`__svelte_meta.loc`) and Astro (`data-astro-source-file` / `data-astro-source-loc`) |
| Visual | Cropped viewport screenshot with a red highlight box, JPEG ≤ 60KB. The capture script preloads in the background when the note sheet opens; capture happens on send and is skipped on failure or timeout |
| Computed styles | `display`, `position`, `fontSize`, `lineHeight`, `color`, `backgroundColor`, `padding`, `margin`, `overflow`, `zIndex` |
| Mobile diagnostics | Horizontal page overflow, element past the right viewport edge, interactive element, touch target smaller than 44 × 44px |
| Viewport | Size, device pixel ratio, safe-area insets, `viewport-fit=cover`, and the visual viewport when the keyboard is open |
| Errors | The last 20 console errors and warnings, and the last 20 failed `fetch` or XHR requests, as of the moment you tapped |
| Context | Page URL and user agent |

> Component chains and source locations are only available in dev builds. Production builds or frameworks that don't expose debug info simply omit them.

## Run it without an agent

Start your dev server, then run mobile-review from the project folder with the dev server's port:

```bash
npx mobile-review 5173
```

| Option | Description |
| --- | --- |
| `--tunnel off` | Default. Same network only. The MCP server also defaults to `off`. |
| `--tunnel auto` | Tries Tailscale Funnel, then a Cloudflare quick tunnel, and falls back to the local network. |
| `--tunnel tailscale`, `--tunnel cloudflare` | Uses only that tunnel. The tool must be installed, and Funnel must be enabled for your tailnet. |
| `--listen <port>` | Port for the preview. Defaults to 5180, or a free port if 5180 is taken. `0` picks a random port. |
| `--upstream <host>` | Dev server host. Defaults to `127.0.0.1`. |
| `--dir <path>` | Folder for notes and run state. Defaults to `.mobile-review/`. |
| `--quiet` | Doesn't print the QR code in the terminal. |

A public tunnel is used only after a health check passes through it. Notes sent while the CLI runs can also be read by the MCP server.

The built-in tunnels are a temporary fallback and are frozen. For cross-network access, HTTPS or stronger public authentication, expose mobile-review's listening port through a gateway such as pocketport instead.

## Security and privacy

- **Use it only for local development on networks you trust.** Preview links and QR codes contain an access token. Anyone with the link can reach your dev server.
- The local network connection uses plain HTTP. The computer QR page only opens on the same machine.
- To inject the script, the proxy rewrites `Host` and `Origin` and removes `Content-Security-Policy` headers from HTML responses. Never put it in front of a production server.
- Page text, URLs, screenshots and console output can contain sensitive data. Use test accounts and test data.
- Notes and run state are stored in `.mobile-review/` in your project. That folder ignores itself in Git. Don't share it.

## Requirements

- Building from source: Node.js `^22.18.0`, `^24.11.0` or `>=26.0.0`, and npm.
- Running a built package: Node.js 20.18.1 or later.
- Any dev server that serves HTML over HTTP, such as Vite, Next.js or webpack. WebSocket hot reload is forwarded.
- **Scope**: Web / H5 pages served by a local HTTP dev server only. Native iOS/Android app binaries (Swift, Kotlin, etc.), React Native or Flutter apps without a web dev server, and mini-programs can't be previewed directly; use their own real-device workflow instead (Xcode/Android Studio, `adb`, Expo, `flutter run`, or the mini-program devtools). For hybrid apps such as uni-app, Taro, Capacitor or Ionic, only the H5 page is previewed; native-only capabilities still need a device build.
- Optional, for access from other networks: [Tailscale](https://tailscale.com/kb/1223/funnel) or [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/).

For AI tools, [llms.txt](llms.txt) is a compact overview of the MCP tools and note fields.

<details>
<summary>Development</summary>

## Development

```bash
npm run typecheck
npm run build
npm test
npm run test:package
npx playwright install --only-shell chromium webkit
npm run test:browser
npm pack --dry-run
```

To try the bundled fixture page from a checkout, run `npm run build && npm run demo`. `npm run test:package` installs the packed tarball in an empty folder and checks the CLI, the MCP server and the size of the annotation script. Add `-- --browser` to also run the mobile browser tests against the installed package. Browser emulation can't confirm touch, the software keyboard or safe areas on a real device, so follow the device checklist in [INSTALL.md](INSTALL.md) as well.

</details>

## Related tools

- [dsh-carry](https://github.com/winlin926/dsh-carry): remote-control plugin for DeepSeek Harness — continue sessions, approve tool calls and preview workspace files from your phone.
- pocketport: combine it with mobile-review when you need to expose the local preview port publicly with stronger authentication.

## License

[MIT](LICENSE)
