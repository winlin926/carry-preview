import { ACCENT, PRIMARY_BUTTON } from '../theme.js'

export const STYLE = `
:host {
  --ink:#17181c; --muted:#646771; --fill:#f2f3f7;
  --surface:#fff; --glass:rgba(255,255,255,.91); --line:rgba(8,23,42,.09);
}
@media (prefers-color-scheme:dark) {
  :host {
    --ink:#f7f7fa; --muted:#b3b4be; --fill:#36363a;
    --surface:#1c1c1e; --glass:rgba(30,30,33,.95); --line:rgba(255,255,255,.14);
  }
}
* { box-sizing:border-box; font:15px/1.4 -apple-system,BlinkMacSystemFont,system-ui,sans-serif; }
:host > *,button,textarea { color:var(--ink); }
[hidden] { display:none !important; }
button,textarea { appearance:none; border:0; margin:0; font-size:16px; }
button,summary { cursor:pointer; -webkit-tap-highlight-color:transparent; user-select:none; -webkit-user-select:none; }
button { border-radius:15px; font-weight:600; min-height:46px; background:var(--fill); }
.cancel:active { opacity:.75; }
button:focus-visible,summary:focus-visible { outline:2px solid ${ACCENT}; outline-offset:3px; }
button:disabled { opacity:.58; }
.ball,.hint,.toast,.sheet {
  position:fixed; background:var(--glass); box-shadow:0 5px 24px #12234720,0 0 0 1px var(--line);
  -webkit-backdrop-filter:blur(22px) saturate(160%); backdrop-filter:blur(22px) saturate(160%);
}
.ball {
  z-index:2; color:${ACCENT}; width:48px; height:48px; padding:0; border-radius:50%; pointer-events:auto; touch-action:none;
  display:grid; place-items:center; right:calc(14px + env(safe-area-inset-right));
  top:clamp(calc(10px + env(safe-area-inset-top)),var(--y,70%),calc(100% - 58px - env(safe-area-inset-bottom)));
}
.ball.left { left:calc(14px + env(safe-area-inset-left)); right:auto; }
.ball[aria-pressed=true] { color:white; background:${ACCENT}; box-shadow:0 2px 6px ${ACCENT}42; }
.hint,.toast {
  left:50%; transform:translateX(-50%); top:calc(16px + env(safe-area-inset-top));
  white-space:nowrap; max-width:calc(100vw - 24px); overflow:hidden; text-overflow:ellipsis;
  padding:11px 18px; border-radius:25px; font-size:14px; font-weight:600;
}
.pins { position:fixed; inset:0; pointer-events:none; }
.pin {
  position:fixed; pointer-events:auto; min-height:0; width:22px; height:22px; padding:0;
  border-radius:50% 50% 50% 3px; transform:translate(-50%,-100%); background:#d9773f; color:#fff;
  font-size:11px; font-weight:700; line-height:22px; box-shadow:0 2px 8px #0003,0 0 0 2px #fff;
}
.pin.resolved { background:#1f8a5b; }
.shade { position:fixed; inset:0; pointer-events:auto; touch-action:none; background:#0b183629; }
.rect { position:fixed; border-radius:9px; outline:2px solid ${ACCENT}; background:${ACCENT}24; box-shadow:0 0 0 4px #fff6; }
.sheet {
  background:var(--surface); transform:translateX(-50%); max-width:500px; padding:20px 20px calc(14px + env(safe-area-inset-bottom));
  pointer-events:auto; display:flex; flex-direction:column; gap:16px; border-radius:26px 26px 0 0;
  box-shadow:0 -6px 40px #10183320;
}
.body { overflow:auto; overscroll-behavior:contain; min-height:0; }
h2 { margin:0; font-size:19px; font-weight:650; letter-spacing:-.3px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
summary { padding:6px 0 14px; color:var(--muted); font-size:13px; }
pre { font:12px/1.6 ui-monospace,monospace; margin:0 0 12px; overflow-wrap:anywhere; white-space:pre-wrap; }
textarea {
  display:block; resize:none; width:100%; padding:13px 14px; background:var(--fill); border-radius:15px;
  line-height:1.45; caret-color:${ACCENT}; outline:none; border:1px solid var(--line);
}
textarea:focus { border-color:${ACCENT}; box-shadow:inset 0 0 0 1px ${ACCENT}30; }
textarea::placeholder { color:var(--muted); }
.actions { display:grid; grid-template-columns:1fr 1.9fr; gap:12px; }
${PRIMARY_BUTTON}
.compact { padding:10px 16px max(8px,env(safe-area-inset-bottom)); gap:10px; border-radius:20px 20px 0 0; }
.compact textarea { height:62px; padding:7px 12px; }
.compact h2 { font-size:16px; }
.compact summary { padding:3px 0 8px; }
`
