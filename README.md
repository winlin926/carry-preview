# mobile-review

**English** · [简体中文](README.zh-CN.md)

Open your local dev server on a real phone. When something looks wrong, tap it and write a note. Your coding agent reads the note over MCP, along with the element's selector, its position, the viewport and safe-area insets, and the console errors and failed requests from that moment.

You don't install anything in your app. mobile-review runs a reverse proxy in front of your dev server and adds a small annotation script to the HTML it serves. Hot reload still works, so you see the fix on the phone as soon as the agent saves the file.

> [!NOTE]
 > Available on npm: `npm install -g mobile-review`. In DeepSeek Harness, install the `dsh-mobile-review` plugin (search "Mobile Review" in the plugin market once listed). For other AI coding tools, add the MCP server shown below.

## How it works

1. Your agent starts or reuses your dev server and calls `start_preview`.
2. You scan the QR code. The phone opens your app through the proxy.
3. Tap the floating button, tap the element that's off, write what's wrong and send it.
4. The agent calls `get_mobile_feedback`, finds the code, fixes it and marks the note as resolved.

## Try it in two minutes

You need Node.js 22.18+ or 24.11+ and npm. Your phone and computer must be on the same network.

```bash
git clone https://github.com/winlin926/mobile-review.git
cd mobile-review
npm ci
npm run build
npm run demo
```

The demo starts a small Vite page and prints a QR code. Scan it, tap the floating button, tap **提交** (Submit), write a note and send it. The note is saved under `test/fixtures/mobile/.mobile-review/`. Press Ctrl+C to stop.

## Use it with your coding agent

 Install the command globally and check that it runs:

```bash
npm install -g mobile-review
mobile-review --version
```

Then add a stdio MCP server to your agent. For hosts that use `mcpServers`:

```json
{
  "mcpServers": {
    "mobile-review": { "command": "mobile-review", "args": ["mcp"] }
  }
}
```

 If your host can't find the global command, or you'd rather not install it globally, see [INSTALL.md](INSTALL.md) for absolute-path and Windows examples. Hosts that support skills can load [SKILL.md](SKILL.md), which tells the agent how to use the tools.

Now open your project and ask:

> Preview this project on my phone.

The agent starts your dev server if it isn't running, passes the real address to `start_preview`, and shows you the QR code. If your host can't display images, open the QR page link on your computer instead.

### MCP tools

| Tool | What it does |
| --- | --- |
| `start_preview` | Takes the local dev server `url` and an optional `tunnel` (`off` by default). Returns a QR code, the phone link and a QR page for your computer. Reuses the running preview for the same project and server. |
| `get_mobile_feedback` | Returns the 10 most recent open notes. `limit` accepts 1 to 50. Set `includeResolved` to include resolved notes. |
| `resolve_feedback` | Marks the given `ids` as resolved and returns how many were newly resolved. |
| `stop_preview` | Stops the preview this MCP server started. Your dev server keeps running. |

Every tool accepts `projectDir`. Pass the absolute path of the app's root folder so the agent always reads the right project. Two projects can be previewed at once, each with its own port and notes.

## Run it without an agent

Start your dev server, then run mobile-review from the project folder with the dev server's port:

```bash
mobile-review 5173 --tunnel off
```

| Option | Description |
| --- | --- |
| `--tunnel off` | Same network only. The MCP server uses this by default. |
| `--tunnel auto` | Default for the CLI. Tries Tailscale Funnel, then a Cloudflare quick tunnel, and falls back to the local network. |
| `--tunnel tailscale`, `--tunnel cloudflare` | Uses only that tunnel. The tool must be installed, and Funnel must be enabled for your tailnet. |
| `--listen <port>` | Port for the preview. Defaults to 5180, or a free port if 5180 is taken. `0` picks a random port. |
| `--upstream <host>` | Dev server host. Defaults to `127.0.0.1`. |
| `--dir <path>` | Folder for notes and run state. Defaults to `.mobile-review/`. |
| `--quiet` | Doesn't print the QR code in the terminal. |

A public tunnel is used only after a health check passes through it. Notes sent while the CLI runs can also be read by the MCP server.

## What a note contains

| Field | Details |
| --- | --- |
| Element | CSS selector, tag, id, classes, text and up to 400 characters of markup, with form `value` attributes removed |
| Position | The element's box in CSS pixels |
| Viewport | Size, device pixel ratio, safe-area insets, `viewport-fit=cover`, and the visual viewport when the keyboard is open |
| Errors | The last 20 console errors and warnings, and the last 20 failed `fetch` or XHR requests, as of the moment you tapped |
| Context | Page URL and user agent |

## Security and privacy

- **Use it only for local development on networks you trust.** Preview links and QR codes contain an access token. Anyone with the link can reach your dev server.
- The local network connection uses plain HTTP. The computer QR page only opens on the same machine.
- To inject the script, the proxy rewrites `Host` and `Origin` and removes `Content-Security-Policy` headers from HTML responses. Never put it in front of a production server.
- Page text, URLs and console output can contain sensitive data. Use test accounts and test data.
- Notes and run state are stored in `.mobile-review/` in your project. That folder ignores itself in Git. Don't share it.

## Requirements

- Building from source: Node.js `^22.18.0`, `^24.11.0` or `>=26.0.0`, and npm.
- Running a built package: Node.js 20.18.1 or later.
- Any dev server that serves HTML over HTTP, such as Vite, Next.js or webpack. WebSocket hot reload is forwarded.
- Optional, for access from other networks: [Tailscale](https://tailscale.com/kb/1223/funnel) or [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/).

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

`npm run test:package` installs the packed tarball in an empty folder and checks the CLI, the MCP server and the size of the annotation script. Add `-- --browser` to also run the mobile browser tests against the installed package. Browser emulation can't confirm touch, the software keyboard or safe areas on a real device, so follow the device checklist in [INSTALL.md](INSTALL.md) as well.

## Related tools

[dsh-carry](https://github.com/winlin926/dsh-carry): remote-control plugin for DeepSeek Harness — continue sessions, approve tool calls and preview workspace files from your phone.

## License

[MIT](LICENSE)
