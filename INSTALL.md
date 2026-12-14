# Installation and device testing

**English** · [简体中文](INSTALL.zh-CN.md)

## Install

Install globally from npm (requires Node.js 20.18.1 or later):

```bash
npm install -g mobile-review
mobile-review --version
```

To try it on your phone without configuring anything, run `npm run demo` in the repository root.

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
npm install ./mobile-review-1.0.0.tgz
npm exec --offline -- mobile-review --version
```

## Configure your coding agent

mobile-review uses the stdio transport. If the global command works, set the command to `mobile-review` with the argument `mcp`.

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

After saving the config, check that your host lists the four tools: `start_preview`, `get_mobile_feedback`, `resolve_feedback` and `stop_preview`. If your host supports skills, add [SKILL.md](SKILL.md).

Open a frontend project and ask your agent to preview it on your phone. After you send a note from the phone, ask it to read the phone feedback for the project.

### Same network or public tunnel

The MCP server uses the local network by default. The CLI tries a public tunnel by default, so add `--tunnel off` if you only need the local network.

If a request for a local-network preview reuses a preview that already has a public tunnel, the link and QR page only show the local-network address, and the tunnel keeps running. To close the tunnel, have whoever started the preview stop it, then start again with the local network only.

## Device testing

The demo in `test/fixtures/mobile/` is also the folder to pass as `projectDir` when you test with an agent. Run `npm run build` and `npm run demo`. The demo uses the local network only and prints the computer QR page. Press Ctrl+C to stop it.

Test on Android Chrome first, then repeat on iPhone Safari. Record the device, browser, connection, orientation and result for each run. Browser emulation can't confirm the software keyboard, gestures or safe areas.

1. **Open the page.** Connect the phone to the same network and scan the QR code. You should see 已连接 (Connected), a text field, a list, a bottom button and the floating button. The demo sends one failing request and logs a console error on purpose.
2. **Interact.** Type in the text field. Drag the floating button to the other side; it should snap to the edge when released. Turn on selection, then scroll the list. Selection should stay on.
3. **Select an element.** Tap 提交 (Submit). The submit count shouldn't change. Expand the details; you should see `#submit` and `/api/missing`. Type a note and check that the send button stays above the keyboard. Repeat in landscape, in dark mode, and with the bottom safe area visible.
4. **Hand off.** Send the note and ask the agent to read it. Check the note, selector, viewport and failed request. To test retry, turn off the phone's network after the page loads, send, then reconnect. Your note should still be there.
5. **Hot reload.** Change `--accent` in `test/fixtures/mobile/style.css` and save. The button color should update and your typed text should stay. Revert the change afterwards. Call `resolve_feedback`, then read the feedback again; only open notes should remain.
6. **Other networks.** Stop the demo. Run `npx vite test/fixtures/mobile --host 127.0.0.1` on its own, and ask the agent to start a preview with that address and `tunnel: "auto"`. Once it returns a public HTTPS address, switch the phone to mobile data, scan again, and repeat the note and hot reload checks. Afterwards, call `stop_preview` and stop Vite yourself.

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
| The agent can't find notes | Use the same `projectDir` for all four tools. For older single-project setups, `MOBILE_REVIEW_DIR` should point to the `.mobile-review` folder. |
| The page opens but doesn't hot reload | Check that hot reload works without mobile-review, and that the dev server doesn't hard-code the WebSocket host or port. |
