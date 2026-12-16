# Installation and troubleshooting

**English** · [简体中文](INSTALL.zh-CN.md)

## Install

Try it without installing anything (Node.js 20.18.1 or later):

```bash
npx mobile-review 5173
```

Or install the command globally:

```bash
npm install -g mobile-review
mobile-review --version
```

To try the bundled fixture page from a checkout, run `npm run build && npm run demo` in the repository root.

### Build from source (development or offline use)

Building requires Node.js `^22.18.0`, `^24.11.0` or `>=26.0.0`. In the repository root:

```bash
npm ci
npm run build
```

To use a source build in other projects, pick one of these options.

| Option | Steps | Notes |
| --- | --- | --- |
| Link a global command | Run `npm link` in the repository, then run `mobile-review --help` from any folder. | Undo with `npm unlink -g mobile-review`. |
| Point to the build | Run `node bin/mobile-review.js --version` in the repository, then use the absolute path in your MCP config. | Keep the repository and its `node_modules`. Rebuild and restart the MCP server after changing the source. |
| Install a local package | Run `npm pack` in the repository, copy the `.tgz` file to an empty folder and install it there, as shown below. | Requires Node.js 20.18.1 or later. Use the file name that `npm pack` prints. |

```bash
npm init -y
npm install ./mobile-review-1.1.1.tgz
npm exec --offline -- mobile-review --version
```

## Configure your coding agent

mobile-review uses the stdio transport. With the package published, no global install is needed:

```json
{
  "mcpServers": {
    "mobile-review": { "command": "npx", "args": ["-y", "mobile-review", "mcp"] }
  }
}
```

If the global command works, set the command to `mobile-review` with the argument `mcp`.

Desktop apps on Windows often can't find global npm commands. In that case, run `node -p "process.execPath"` to find Node.js, and use absolute paths for both Node.js and the script. Forward slashes work in JSON on Windows.

```json
{
  "mcpServers": {
    "mobile-review": {
      "command": "C:/Program Files/nodejs/node.exe",
      "args": ["F:/projects/mobile-review/bin/mobile-review.js", "mcp"]
    }
  }
}
```

For a local package install, use `node_modules/mobile-review/bin/mobile-review.js` inside the install folder. You can also pass `bin/mobile-review-mcp.js` as the only argument instead of `mobile-review.js mcp`.

After saving the config, check that your host lists the five tools: `start_preview`, `get_mobile_feedback`, `wait_for_feedback`, `resolve_feedback` and `stop_preview`. If your host supports skills, add [SKILL.md](SKILL.md).

Open a frontend project and ask your agent to preview it on your phone. For hands-free fixing, say “preview it on my phone and watch my notes” — the agent calls `wait_for_feedback` in a loop, and `resolve_feedback` with a short summary after each fix.

### Same network or public tunnel

Both the CLI and the MCP server default to the local network (`--tunnel off` / `tunnel: "off"`). Add `--tunnel auto` or `tunnel: "auto"` only when you explicitly need access from another network.

The built-in tunnels are a temporary fallback and are frozen. For cross-network access, HTTPS or stronger public authentication, expose mobile-review's listening port through a gateway such as pocketport.

If a request for a local-network preview reuses a preview that already has a public tunnel, the link and QR page only show the local-network address, and the tunnel keeps running. To close the tunnel, have whoever started the preview stop it, then start again with the local network only.

## Device checklist

The demo in `test/fixtures/mobile/` is also the folder to pass as `projectDir` when you test with an agent. Run `npm run build` and `npm run demo`. The demo uses the local network only and prints the computer QR page. Press Ctrl+C to stop it.

Test on Android Chrome first, then repeat on iPhone Safari. Record the device, browser, connection, orientation and result for each run. Browser emulation can't confirm the software keyboard, gestures or safe areas.

1. **Open the page.** Connect the phone to the same network and scan the QR code. You should see 已连接 (Connected), a text field, a list, a bottom button and the floating button. The demo sends one failing request and logs a console error on purpose.
2. **Interact.** Type in the text field. Drag the floating button to the other side; it should snap to the edge when released. Turn on selection, then scroll the list. Selection should stay on.
3. **Select an element.** Tap 提交 (Submit). The submit count shouldn't change. Expand the details; you should see `#submit` and `/api/missing`. Type a note and check that the send button stays above the keyboard. Repeat in landscape, in dark mode, and with the bottom safe area visible.
4. **Pins and screenshot.** Send the note. A numbered orange pin should appear on the element and a toast should confirm the send. The agent should receive the note with a screenshot image block, computed styles and diagnostics. Ask the agent to read it and check the note, selector, viewport and failed request. To test retry, turn off the phone's network after the page loads, send, then reconnect; your note should still be there. Blocking `/_mobile_review_/capture.js` should still send the note as text only.
5. **Resolve loop.** Ask the agent to resolve the note with a short summary. The pin should turn green and show the summary in a toast without switching back to the computer. Reload the page; the green pin and its number should still be there.
6. **Watch mode.** Say “watch my notes and fix them as I send them”. Send two notes quickly; the agent should receive them as one batch via `wait_for_feedback`, and each resolved note should turn green on the phone. Stop the watch loop when done.
7. **Hot reload.** Change `--accent` in `test/fixtures/mobile/style.css` and save. The button color should update and your typed text should stay. Revert the change afterwards. Call `resolve_feedback`, then read the feedback again; only open notes should remain.
8. **Other networks (optional).** Stop the demo. Run `npx vite test/fixtures/mobile --host 127.0.0.1` on its own, and ask the agent to start a preview with that address and `tunnel: "auto"`. Once it returns a public HTTPS address, switch the phone to mobile data, scan again, and repeat the note and hot reload checks. Afterwards, call `stop_preview` and stop Vite yourself.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| A file in `dist` can't be found | Run `npm ci` and `npm run build` in the repository, and check the script path your host uses. |
| `mobile-review mcp` prints nothing in a terminal | That's expected. It waits for protocol messages from a host. Check the tool list in your host, or run `mobile-review --version` in the terminal. |
| No QR code for the phone | Make sure the computer has a Wi-Fi or wired IPv4 address. If only loopback or virtual adapters are available, reconnect and start the preview again. |
| The phone can't open the page | Check that the phone can reach the computer, that the network doesn't isolate guest devices, and that you're using the port shown in the terminal. |
| The link has expired | The preview restarted. Scan the new QR code. |
| 502 error | Check on the computer that the dev server still responds at the same host and port. |
| No floating button | Check that the page is the top-level document, has a `<head>`, and that any CSP `<meta>` tag allows same-origin scripts. |
| The agent can't find notes | Use the same `projectDir` for all five tools. For older single-project setups, `MOBILE_REVIEW_DIR` should point to the `.mobile-review` folder. |
| `wait_for_feedback` returns `timedOut: true` | No new notes arrived within the timeout. Call it again while the user still wants you watching. |
| No pins on the page | Pins only show notes whose captured URL pathname matches the current page. Notes from another route won't appear; open that route to see them. |
| A note has no screenshot | Capture is best-effort: complex cross-origin pages, slow renders (> 800ms) or a blocked `capture.js` degrade to a text-only note. This is expected. |
| A note has no component chain | Framework context is only exposed in dev builds. Production builds, or frameworks without debug metadata, omit it while keeping the selector and other fields. |
| The page opens but doesn't hot reload | Check that hot reload works without mobile-review, and that the dev server doesn't hard-code the WebSocket host or port. |
