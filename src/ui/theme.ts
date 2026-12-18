/** Shadow-DOM stylesheet. Pure black and quiet, after the ChatGPT web settings pages. */
export const CSS = /* css */ `
:host {
  --bg: #000;
  --s1: #000;
  --s2: #171717;
  --s3: #212121;
  --s4: #2a2a2a;
  --border: #242424;
  --border-strong: #363636;
  --text: #f2f2f2;
  --text-2: #a6a6a6;
  --text-3: #6f6f6f;
  --accent: #f2f2f2;
  --accent-text: #000;
  --link: #5b9bff;
  --green: #10a37f;
  --red: #f15b5b;
  --amber: #f5b544;
  --r: 14px;
  --r-sm: 10px;
  --ease: cubic-bezier(.16, 1, .3, 1);
  --font: ui-sans-serif, -apple-system, BlinkMacSystemFont, "SF Pro Text", "MaiInter", Inter, "Segoe UI", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Noto Sans JP", sans-serif;
  --mono: "ShareTechMono", ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  --hit: 36px;
  display: block;
  position: relative;
  box-sizing: border-box;
  background: var(--bg);
  color: var(--text);
  font: 400 14px/1.5 var(--font);
  -webkit-font-smoothing: antialiased;
  container-type: size;
  container-name: mc;
  overflow: hidden;
  border-radius: var(--mc-radius, 0);
  -webkit-tap-highlight-color: transparent;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: manipulation;
}
:host([mode="player"]) { aspect-ratio: 1 / 1; }
:host(:not([mode="player"])) { min-height: 520px; height: var(--mc-height, 720px); }
:host([hidden]) { display: none; }
@media (pointer: coarse) { :host { --hit: 44px; } }
*, *::before, *::after { box-sizing: border-box; }
button, input, select, textarea { font: inherit; color: inherit; }
button { cursor: pointer; }
:focus-visible { outline: 2px solid var(--link); outline-offset: 1px; }
.root { position: absolute; inset: 0; display: flex; flex-direction: column; }
::-webkit-scrollbar { width: 10px; height: 10px; }
::-webkit-scrollbar-thumb { background: #2b2b2b; border-radius: 5px; border: 3px solid transparent; background-clip: padding-box; }
::-webkit-scrollbar-track { background: transparent; }

/* ---------- buttons ---------- */
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  height: var(--hit); min-width: var(--hit); padding: 0 14px;
  border: 0; border-radius: 999px; background: transparent; color: var(--text);
  transition: background .18s var(--ease), color .18s var(--ease), opacity .18s var(--ease), transform .18s var(--ease), border-color .18s var(--ease);
  white-space: nowrap; font-size: 14px;
}
@media (hover: hover) { .btn:hover { background: var(--s3); } }
.btn:active { background: var(--s4); }
@media (hover: none) { .btn.icon:active { color: var(--text); } }
.btn[disabled] { opacity: .35; pointer-events: none; }
.btn.icon { padding: 0; width: var(--hit); color: var(--text-2); }
@media (hover: hover) { .btn.icon:hover { color: var(--text); } }
.btn.fill { background: var(--s2); }
@media (hover: hover) { .btn.fill:hover { background: var(--s3); } }
.btn.primary { background: var(--accent); color: var(--accent-text); font-weight: 500; }
@media (hover: hover) { .btn.primary:hover { background: #d9d9d9; } }
.btn.outline { box-shadow: inset 0 0 0 1px var(--border-strong); }
.btn.on { background: var(--s3); color: var(--text); }
.btn.sm { height: 32px; min-width: 32px; padding: 0 12px; font-size: 13px; }
.btn.sm.icon { width: 32px; padding: 0; }
.btn svg { width: 20px; height: 20px; flex: none; }
.btn.sm svg { width: 16px; height: 16px; }
.chip {
  height: 30px; padding: 0 12px; border-radius: 999px; border: 0;
  background: transparent; color: var(--text-2); font-size: 13px; display: inline-flex; align-items: center; gap: 6px;
  transition: background .18s var(--ease), color .18s var(--ease), border-color .18s var(--ease);
}
@media (hover: hover) { .chip:hover { color: var(--text); background: var(--s2); } }
.chip.on { background: var(--s3); color: var(--text); }
.rate-chip { font-family: var(--font); font-weight: 500; min-width: 46px; justify-content: center; font-variant-numeric: tabular-nums; }
.dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }
.kbd { font-size: 11px; font-variant-numeric: tabular-nums; color: var(--text-3); padding: 0 2px; }
.muted { color: var(--text-2); }
.faint { color: var(--text-3); }
.sm { font-size: 13px; }
.mono { font-family: var(--font); font-variant-numeric: tabular-nums; letter-spacing: 0; }
.digits { font-family: var(--mono); font-variant-numeric: tabular-nums; }
.grow { flex: 1; min-width: 0; }
.row { display: flex; align-items: center; gap: 8px; }
.col { display: flex; flex-direction: column; gap: 8px; }
.sep { width: 1px; align-self: stretch; background: var(--border); margin: 8px 4px; }
.hsep { height: 1px; background: var(--border); margin: 6px 0; }

/* ---------- popovers / menus / sheets ---------- */
.pop {
  position: fixed; z-index: 60; min-width: 220px; max-width: min(340px, calc(100vw - 16px));
  max-height: calc(100vh - 24px); overflow: auto;
  background: var(--s2); border: 1px solid var(--border); border-radius: 14px;
  box-shadow: 0 16px 48px rgba(0,0,0,.6); padding: 6px;
  animation: pop-in .2s var(--ease);
}
@keyframes pop-in { from { opacity: 0; transform: translateY(6px) scale(.97); } }
.pop.down { transform-origin: top center; }
.pop.up { transform-origin: bottom center; }
.pop.down { animation-name: pop-down; }
@keyframes pop-down { from { opacity: 0; transform: translateY(-6px) scale(.97); } }
.pop.out { animation: pop-out .14s var(--ease) forwards; pointer-events: none; }
@keyframes pop-out { to { opacity: 0; transform: scale(.96); } }
@keyframes fade-out { to { opacity: 0; } }
.pm, .ed, .studio { animation: fade .24s var(--ease); }
.ed-side .panel, .ed-side .tab-body { animation: fade .18s var(--ease); }
.menu-item {
  display: flex; align-items: center; gap: 10px; width: 100%; min-height: 36px; padding: 6px 10px;
  background: transparent; border: 0; border-radius: var(--r-sm); text-align: left; color: var(--text); font-size: 13.5px;
  transition: background .16s var(--ease), color .16s var(--ease);
}
.menu-item svg { color: var(--text-2); }
@media (hover: hover) { .menu-item:hover { background: var(--s3); } }
.menu-item.on { background: var(--s3); }
.menu-item.danger { color: var(--red); }
.menu-item.danger svg { color: var(--red); }
.menu-item .hint { margin-left: auto; color: var(--text-3); font-size: 12px; }
.menu-label { padding: 10px 12px 6px; font-size: 13px; color: var(--text-3); }
.scrim { position: fixed; inset: 0; z-index: 59; }
.mark-menu { position: absolute; width: 0; height: 0; z-index: 40; }
.mark-ring { position: absolute; left: -104px; top: -104px; overflow: visible; filter: drop-shadow(0 10px 28px rgba(0,0,0,.6)); animation: mk-in .16s var(--ease) both; }
.mark-seg { fill: rgba(28,28,28,.94); stroke: rgba(255,255,255,.07); stroke-width: 1; cursor: pointer; outline: none; transition: fill .1s; touch-action: none; }
.mark-seg.on { fill: rgba(245,181,68,.16); }
.mark-seg.hot, .mark-seg:focus-visible { fill: rgba(255,255,255,.2); stroke: rgba(255,255,255,.35); }
.mark-seg.danger.hot { fill: rgba(241,91,91,.55); }
.mark-seg.off { cursor: default; }
.mark-hub { fill: rgba(0,0,0,.55); stroke: rgba(255,255,255,.14); stroke-width: 1; pointer-events: none; }
.mark-ico { position: absolute; left: -17px; top: -17px; width: 34px; height: 34px; display: grid; place-items: center; color: var(--text-2); pointer-events: none; transition: scale .12s var(--ease), color .1s; animation: mk-in .2s var(--ease) both; }
.mark-ico svg { width: 22px; height: 22px; }
.mark-ico svg.note-ico { width: 34px; height: 34px; }
.mark-ico.hot { color: var(--text); scale: 1.18; }
.mark-ico.off { opacity: .3; }
.mark-on { position: absolute; right: -2px; top: -2px; width: 8px; height: 8px; border-radius: 50%; background: var(--amber); box-shadow: 0 0 0 2px #1c1c1c; }
.mark-label { position: absolute; left: 0; top: -142px; transform: translateX(-50%); white-space: nowrap; padding: 5px 12px; border-radius: 999px; background: rgba(28,28,28,.96); border: 1px solid var(--border-strong); color: var(--text); font-size: 13px; pointer-events: none; animation: mk-in .16s var(--ease) both; }
@keyframes mk-in { from { opacity: 0; scale: .9; } }
@media (prefers-reduced-motion: reduce) { .mark-ring, .mark-ico, .mark-label { animation: none; transition: none; } }
.sheet-scrim { position: fixed; inset: 0; z-index: 70; background: rgba(0,0,0,.62); animation: fade .22s var(--ease); }
.sheet-scrim.out { animation: fade-out .2s var(--ease) forwards; }
@keyframes fade { from { opacity: 0; } }
.sheet {
  position: fixed; z-index: 71; left: 0; right: 0; bottom: 0; max-height: 82%;
  background: var(--s2); border-radius: 20px 20px 0 0; border-top: 1px solid var(--border);
  display: flex; flex-direction: column; animation: sheet-in .28s var(--ease);
  padding-bottom: env(safe-area-inset-bottom);
  transition: transform .24s var(--ease);
}
@keyframes sheet-in { from { transform: translateY(40%); opacity: 0; } }
.sheet.out { animation: sheet-out .2s var(--ease) forwards; }
@keyframes sheet-out { to { transform: translateY(60%); opacity: 0; } }
.sheet .grab-zone { flex: none; padding: 4px 0 6px; cursor: grab; touch-action: none; }
.sheet .grab { width: 36px; height: 4px; border-radius: 2px; background: var(--border-strong); margin: 4px auto 0; flex: none; }
.dialog {
  position: fixed; z-index: 71; left: 50%; top: 50%; transform: translate(-50%, -50%);
  width: min(540px, calc(100vw - 24px)); max-height: calc(100vh - 24px); overflow: auto;
  background: var(--s2); border: 1px solid var(--border); border-radius: 20px; padding: 24px;
  box-shadow: 0 24px 64px rgba(0,0,0,.7); animation: dialog-in .18s var(--ease);
}
@keyframes dialog-in { from { opacity: 0; transform: translate(-50%, calc(-50% + 8px)) scale(.98); } }
.dialog.out { animation: dialog-out .14s var(--ease) forwards; }
@keyframes dialog-out { to { opacity: 0; transform: translate(-50%, calc(-50% + 6px)) scale(.98); } }
.dialog h2 { margin: 0 0 16px; font-size: 20px; font-weight: 500; }
.dialog .desc { margin: -12px 0 18px; color: var(--text-2); font-size: 14px; }

/* ---------- form controls ---------- */
.field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.field > span { font-size: 13px; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.input {
  height: 38px; width: 100%; padding: 0 14px; border-radius: 999px; border: 1px solid var(--border-strong);
  background: transparent; color: var(--text); outline: none; min-width: 0; font-size: 14px;
}
.input::placeholder { color: var(--text-3); }
.input:focus { border-color: #5a5a5a; }
select.input {
  -webkit-appearance: none; appearance: none; cursor: pointer; padding-right: 34px;
  background: var(--s2) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23a6a6a6' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E") no-repeat right 13px center;
  border-color: transparent;
}
@media (hover: hover) { select.input:hover { background-color: var(--s3); } }
select.input option { background: #171717; color: var(--text); }
input.input[type="number"] { font-variant-numeric: tabular-nums; -moz-appearance: textfield; }
input.input[type="number"]::-webkit-inner-spin-button, input.input[type="number"]::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.num-field { display: inline-flex; align-items: center; height: 38px; border-radius: 999px; border: 1px solid var(--border-strong); padding: 0 4px 0 14px; min-width: 0; transition: border-color .15s; }
.num-field:focus-within { border-color: #5a5a5a; }
.num-field input { flex: 1; min-width: 0; height: 100%; border: 0; outline: none; background: transparent; font-size: 14px; font-variant-numeric: tabular-nums; -moz-appearance: textfield; }
.num-field input::-webkit-inner-spin-button, .num-field input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.num-field input::placeholder { color: var(--text-3); }
.num-field .unit { color: var(--text-3); font-size: 12px; padding: 0 6px; white-space: nowrap; }
.num-field .step { width: 28px; height: 28px; border: 0; border-radius: 50%; background: transparent; color: var(--text-2); display: grid; place-items: center; flex: none; }
@media (hover: hover) { .num-field .step:hover { background: var(--s3); color: var(--text); } }
textarea.input { height: auto; padding: 10px 14px; resize: vertical; border-radius: var(--r); }
.setting { display: flex; align-items: center; gap: 12px; min-height: 44px; padding: 2px 12px; }
.setting > label { flex: 1; color: var(--text); font-size: 14px; }
.setting.col-setting { flex-direction: column; align-items: stretch; gap: 6px; padding-top: 8px; padding-bottom: 8px; }
.setting.col-setting .seg { display: flex; width: 100%; background: var(--s2); padding: 3px; border-radius: 10px; gap: 2px; }
.setting.col-setting .seg button { flex: 1; min-width: 0; height: 28px; padding: 0 6px; border-radius: 7px; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.setting .val { min-width: 46px; text-align: right; color: var(--text-2); font-size: 12px; font-variant-numeric: tabular-nums; }
.range { -webkit-appearance: none; appearance: none; width: 120px; height: 20px; background: transparent; }
.range::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: var(--s4); }
.range::-moz-range-track { height: 4px; border-radius: 2px; background: var(--s4); }
.range::-webkit-slider-thumb { -webkit-appearance: none; width: 14px; height: 14px; border-radius: 50%; background: var(--text); margin-top: -5px; }
.range::-moz-range-thumb { width: 14px; height: 14px; border: 0; border-radius: 50%; background: var(--text); }
.switch { position: relative; width: 36px; height: 22px; border-radius: 11px; background: var(--s4); border: 0; padding: 0; transition: background .15s; flex: none; }
.switch::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: transform .15s var(--ease); }
.switch.on { background: var(--green); }
.switch.on::after { transform: translateX(14px); }
.seg { display: inline-flex; gap: 2px; padding: 0; border-radius: 999px; background: transparent; }
.seg button { height: 30px; padding: 0 12px; border: 0; border-radius: 999px; background: transparent; color: var(--text-2); font-size: 13px; }
@media (hover: hover) { .seg button:hover { color: var(--text); } }
.seg button.on { background: var(--s3); color: var(--text); }

/* ---------- player ---------- */
.pm { position: absolute; inset: 0; display: flex; flex-direction: column; background: #000; }
.test-view, .player-view { position: relative; flex: 1 1 0; min-height: 0; min-width: 0; }
.stage { position: relative; flex: 1 1 0; min-height: 0; background: #000; overflow: hidden; }
.stage canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; }
.stage .loading { position: absolute; inset: 0; display: grid; place-items: center; color: var(--text-3); font-size: 13px; pointer-events: none; }
.stage .loading { animation: fade .3s .15s both; }
.stage .loading { gap: 10px; align-content: center; }
.load-count { font: 12px/1.4 var(--mono, ui-monospace, monospace); color: var(--text-3); }
.stage-problem { position: absolute; left: 10px; right: 10px; bottom: 10px; z-index: 5; display: flex; gap: 8px; align-items: flex-start; padding: 8px 10px; border: 1px solid var(--s4); border-radius: 10px; background: rgba(20,20,20,.92); color: var(--text-2); font: 12px/1.45 var(--mono, ui-monospace, monospace); text-align: left; cursor: pointer; overflow-wrap: anywhere; }
.stage-problem svg { flex: none; margin-top: 1px; color: #f5a524; }
.stage-error { position: absolute; inset: 0; z-index: 4; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 24px; text-align: center; color: var(--text-2); font-size: 13px; animation: fade .2s; }
.stage-error b { color: var(--text); font-weight: 500; font-size: 15px; }
.stage-error span { max-width: 340px; line-height: 1.5; }
.stage-error .btn { margin-top: 6px; }
.offline-pill { position: absolute; top: 12px; left: 50%; transform: translateX(-50%); z-index: 5; padding: 4px 12px; border-radius: 999px; background: rgba(23,23,23,.9); border: 1px solid var(--border); color: var(--text-2); font-size: 12px; pointer-events: none; animation: fade .2s var(--ease); }
.spinner { width: 22px; height: 22px; border-radius: 50%; border: 2px solid var(--s4); border-top-color: var(--text); animation: spin .75s linear infinite; }
.mini-spin { display: inline-block; width: 15px; height: 15px; border-radius: 50%; border: 1.8px solid rgba(255,255,255,.22); border-top-color: var(--text); animation: spin .7s linear infinite; flex: none; }
.mini-spin.dark { border-color: rgba(0,0,0,.22); border-top-color: #000; }
.load-bar { position: absolute; top: 0; left: 0; right: 0; height: 2px; z-index: 25; overflow: hidden; background: rgba(255,255,255,.08); pointer-events: none; }
.load-bar::after { content: ""; position: absolute; inset: 0; width: 38%; background: var(--text); border-radius: 2px; animation: load-slide 1.1s var(--ease) infinite; }
@keyframes load-slide { 0% { transform: translateX(-110%); } 100% { transform: translateX(310%); } }
@keyframes spin { to { transform: rotate(360deg); } }
.bigplay {
  position: absolute; left: 50%; top: 50%; width: 68px; height: 68px; margin: -34px 0 0 -34px; border-radius: 50%;
  border: 0; background: rgba(255,255,255,.92); color: #000; display: grid; place-items: center;
  box-shadow: 0 8px 32px rgba(0,0,0,.5); transition: opacity .2s, transform .2s var(--ease);
  animation: bigplay-in .22s var(--ease);
}
@keyframes bigplay-in { from { opacity: 0; transform: scale(.85); } }
.bigplay svg { width: 28px; height: 28px; margin-left: 3px; }
@media (hover: hover) { .bigplay:hover { transform: scale(1.05); } }
.overlay-bar {
  position: absolute; z-index: 5;
  left: calc(12px + env(safe-area-inset-left)); right: calc(12px + env(safe-area-inset-right)); bottom: calc(12px + env(safe-area-inset-bottom));
  display: flex; flex-direction: column; gap: 0; padding: 4px 6px;
  background: rgba(10,10,10,.82); border: 1px solid rgba(255,255,255,.07); border-radius: 18px;
  backdrop-filter: blur(16px) saturate(1.2); -webkit-backdrop-filter: blur(16px) saturate(1.2);
  transition: opacity .24s var(--ease), transform .24s var(--ease);
}
.overlay-bar.player-dock {
  left: 0; right: 0; bottom: 0; transform: none;
  width: 100%; border: 0; border-radius: 0; box-shadow: none;
  backdrop-filter: none; -webkit-backdrop-filter: none;
  background: linear-gradient(to top, rgba(0,0,0,.92) 0%, rgba(0,0,0,.62) 68%, rgba(0,0,0,0) 100%);
  padding: 22px calc(16px + env(safe-area-inset-right)) calc(14px + env(safe-area-inset-bottom)) calc(16px + env(safe-area-inset-left));
  gap: 8px; align-items: center;
}
.overlay-bar.player-dock > * { width: 100%; max-width: 640px; }
.pm-dock-wrap { flex: none; display: flex; justify-content: center; padding: 12px 16px calc(14px + env(safe-area-inset-bottom)); background: #000; }
.overlay-bar.pm-dock {
  position: static; left: auto; right: auto; bottom: auto; transform: none;
  width: min(640px, 100%);
  padding: 8px 14px 8px; gap: 6px;
  background: #111112; border: 1px solid var(--border); border-radius: 16px;
  backdrop-filter: none; -webkit-backdrop-filter: none;
}
.overlay-bar.fs-float {
  left: 50%; right: auto; bottom: calc(16px + env(safe-area-inset-bottom));
  transform: translateX(-50%);
  width: min(640px, calc(100% - 28px));
  padding: 8px 14px 8px; gap: 6px;
  background: rgba(17, 17, 18, .86); border: 1px solid rgba(255, 255, 255, .09); border-radius: 16px;
  transition: opacity .18s var(--ease), transform .18s var(--ease);
}
.overlay-bar.fs-float.hide { opacity: 0; transform: translate(-50%, 10px); pointer-events: none; }
.pm.fs-idle { cursor: none; }
.overlay-bar.hide { opacity: 0; transform: translateY(10px); pointer-events: none; }
.overlay-bar.player-dock.hide { opacity: 0; transform: translateY(12px); pointer-events: none; }
.transport { display: flex; align-items: center; gap: 2px; min-height: 40px; }
.transport .time { font: 12px var(--mono); font-variant-numeric: tabular-nums; color: var(--text-2); padding: 0 8px; white-space: nowrap; }
.transport .btn.icon.main { color: var(--text); }

.player-transport { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 8px; min-height: 42px; }
.pt-left { display: flex; align-items: center; gap: 6px; min-width: 0; justify-self: start; }
.pt-center { display: flex; align-items: center; gap: 8px; justify-self: center; }
.pt-right { display: flex; align-items: center; gap: 2px; justify-self: end; }
.play-center {
  width: 38px; height: 38px; border-radius: 50%; border: 0; padding: 0;
  background: var(--text); color: #000; display: grid; place-items: center;
  transition: transform .18s var(--ease), background .18s var(--ease), opacity .18s var(--ease);
}
.play-center svg { margin-left: 2px; }
.play-center.on svg { margin-left: 0; }
@media (hover: hover) { .play-center:hover { transform: scale(1.06); background: #fff; } }
.play-center:active { transform: scale(.94); }
.play-center[disabled] { opacity: .7; pointer-events: none; }

@media (max-width: 600px), (pointer: coarse) {
  .overlay-bar { left: calc(10px + env(safe-area-inset-left)); right: calc(10px + env(safe-area-inset-right)); bottom: calc(16px + env(safe-area-inset-bottom)); padding: 6px 8px 8px; border-radius: 22px; }
  .overlay-bar.player-dock { left: 0; right: 0; bottom: 0; width: 100%; border-radius: 0; padding: 20px 14px calc(18px + env(safe-area-inset-bottom)); }
  .transport { min-height: 44px; }
  .player-transport { gap: 4px; }
  .pt-center { gap: 6px; }
  .play-center { width: 42px; height: 42px; }
}
@container mc (max-width: 560px) {
  .player-transport .diff-name { display: none; }
}
.dock { flex: none; border-top: 1px solid var(--border); background: var(--bg); padding: 4px 8px; }

/* seek bar: ultra-minimal hairline progress with subtle density */
.seek-row { display: flex; align-items: flex-end; gap: 10px; padding: 0; }
.seek-t { font-size: 11px; color: var(--text-3); font-variant-numeric: tabular-nums; line-height: 14px; min-width: 34px; user-select: none; }
.seek-t:last-child { text-align: right; }
.seek { position: relative; height: 24px; cursor: pointer; touch-action: none; margin: 0 8px; }
.seek.rich { flex: 1; margin: 0; height: 26px; }
.seek canvas.density { position: absolute; left: 0; right: 0; bottom: 9px; width: 100%; height: 14px; opacity: .55; pointer-events: none; }
.seek.rich canvas.density { bottom: 9px; height: 14px; opacity: .55; }
.seek .track { position: absolute; left: 0; right: 0; bottom: 6px; height: 2px; border-radius: 999px; background: rgba(255,255,255,.18); transition: height .18s var(--ease), bottom .18s var(--ease); }
.seek .hover-fill { position: absolute; left: 0; bottom: 6px; height: 2px; border-radius: 999px; background: rgba(255,255,255,.26); pointer-events: none; transition: height .18s var(--ease), bottom .18s var(--ease); }
.seek .fill { position: absolute; left: 0; bottom: 6px; height: 2px; border-radius: 999px; background: var(--text); transition: height .18s var(--ease), bottom .18s var(--ease); }
@media (hover: hover) {
  .seek:hover .track, .seek:hover .fill, .seek:hover .hover-fill,
  .seek.drag .track, .seek.drag .fill, .seek.drag .hover-fill { height: 4px; bottom: 5px; }
}
.seek .knob {
  position: absolute; bottom: 7px; width: 10px; height: 10px; margin: 0 0 -5px -5px;
  border-radius: 50%; background: var(--text);
  transform: scale(0); transition: transform .18s var(--ease);
}
@media (hover: hover) { .seek:hover .knob, .seek.drag .knob { transform: scale(1); } }
.seek.drag .knob { transform: scale(1.15); }
.seek .loopband { position: absolute; bottom: 3px; height: 8px; background: rgba(255,255,255,.22); border-radius: 4px; }
.seek .tip {
  position: absolute; bottom: 28px; transform: translateX(-50%);
  padding: 2px 7px; border-radius: 6px; background: var(--s2); border: 1px solid var(--border);
  font: 11px var(--mono); color: var(--text); pointer-events: none; white-space: nowrap;
}

/* difficulty picker: minimal dot + clean typography */
.diff-pill {
  display: inline-flex; align-items: center; gap: 7px; height: 30px; padding: 0 9px;
  border-radius: 999px; border: 1px solid transparent; background: transparent; color: var(--text);
  font-size: 13px; white-space: nowrap; flex: none;
  transition: background .18s var(--ease), border-color .18s var(--ease), color .18s var(--ease);
}
@media (hover: hover) { .diff-pill:hover { background: var(--s2); border-color: var(--border); } }
.diff-pill.open { background: var(--s2); border-color: var(--border-strong); }
.diff-pill .chev { color: var(--text-3); margin-left: -2px; transition: transform .18s var(--ease); }
.diff-pill.open .chev { transform: rotate(180deg); }
.diff-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }
.diff-name { font-weight: 450; color: var(--text); }
.diff-lv { font-size: 12px; color: var(--text-2); font-variant-numeric: tabular-nums; }
.diff-badge { display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 8px; border-radius: 999px; border: 1px solid var(--border); background: var(--s2); color: var(--text); font-size: 12px; flex: none; }
.diff-item { gap: 10px; }
.diff-item-lv { font-size: 12px; color: var(--text-3); font-variant-numeric: tabular-nums; }
.menu-sep { height: 1px; margin: 4px 8px; background: var(--border); }
.menu-back { color: var(--text-2); }
@container mc (max-width: 520px) { .transport .diff-name { display: none; } }

.toast {
  position: absolute; left: 50%; top: 14px; transform: translateX(-50%); z-index: 50;
  padding: 9px 16px; border-radius: 999px; background: var(--s3); border: 1px solid var(--border);
  font-size: 14px; box-shadow: 0 8px 28px rgba(0,0,0,.5); animation: fade .15s var(--ease); white-space: nowrap; max-width: calc(100% - 24px); overflow: hidden; text-overflow: ellipsis;
}
.toast.err { color: #ffb4b4; }
.hint-toast { font-family: var(--mono); font-variant-numeric: tabular-nums; pointer-events: none; }

.dropzone { position: absolute; inset: 0; z-index: 60; display: grid; place-items: center; background: rgba(0,0,0,.86); border: 1px dashed var(--border-strong); border-radius: inherit; font-size: 15px; pointer-events: none; }

:host([fullscreen]) { position: fixed !important; inset: 0 !important; z-index: 2147483647; width: auto !important; height: auto !important; aspect-ratio: auto; border-radius: 0; }

/* ---------- editor layout ---------- */
.ed { position: absolute; inset: 0; display: flex; flex-direction: column; background: var(--bg); }
.ed-top { flex: none; height: 56px; display: flex; align-items: center; gap: 4px; padding: 0 10px 0 12px; border-bottom: 1px solid var(--border); min-width: 0; }
@container mc (max-width: 520px) {
  .ed-top { gap: 0; padding: 0 4px; height: 48px; }
  .ed-top .btn.icon { width: 32px; height: 32px; }
  .ed-top .btn.icon svg { width: 17px; height: 17px; }
  .ed-top .btn.sm { height: 32px; padding: 0 7px; }
  .ed-top .diff-pill { padding: 0 3px 0 2px; gap: 2px; height: 30px; }
}
.ed-title { display: flex; flex-direction: column; min-width: 0; padding: 0 8px 0 4px; line-height: 1.25; }
.ed-title b { font-weight: 500; font-size: 15px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ed-title span { font-size: 12px; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ed-body { flex: 1; min-height: 0; display: flex; }
.ed-tools { flex: none; width: 60px; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 12px 0; border-right: 1px solid var(--border); overflow-y: auto; scrollbar-width: none; }
.ed-tools .sep-h { width: 24px; height: 1px; background: var(--border); margin: 8px 0; flex: none; }
.ed-center { flex: 1; min-width: 0; display: flex; flex-direction: column; background: #000; position: relative; }
.ed-main { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; position: relative; }
.ed-center.vert { flex-direction: row; }
.ed-center.vert .ed-dock { flex: none; }
.ed-vtl { flex: none; display: flex; flex-direction: column; min-width: 0; border-left: 1px solid var(--border); background: var(--bg); animation: drawer-in .18s var(--ease); }
.timeline.vertical { border-top: 0; min-height: 0; }
.splitter-v { flex: none; width: 8px; margin-left: -4px; margin-right: -4px; cursor: ew-resize; position: relative; z-index: 3; touch-action: none; }
@media (hover: hover) { .splitter-v:hover::after, .splitter-v.drag::after { content: ""; position: absolute; top: 0; bottom: 0; left: 3px; width: 2px; background: var(--border-strong); } }
.ed-side { flex: none; width: 360px; display: flex; flex-direction: column; border-left: 1px solid var(--border); background: var(--bg); min-height: 0; }
.ed-side.drawer { position: absolute; right: 0; top: 56px; bottom: 0; z-index: 20; box-shadow: -24px 0 48px rgba(0,0,0,.7); animation: drawer-in .18s var(--ease); }
@keyframes drawer-in { from { transform: translateX(24px); opacity: 0; } }
.tabs { flex: none; display: flex; align-items: center; gap: 2px; padding: 10px 10px 8px; overflow-x: auto; scrollbar-width: none; }
.tab { height: 30px; padding: 0 9px; border: 0; border-radius: 999px; background: transparent; color: var(--text-2); font-size: 13px; white-space: nowrap; transition: background .16s var(--ease), color .16s var(--ease); }
@media (hover: hover) { .tab:hover { color: var(--text); } }
.tab.on { color: var(--text); background: var(--s3); }
.panel { flex: 1; min-height: 0; overflow: auto; padding: 14px 18px 24px; display: flex; flex-direction: column; gap: 18px; }
.panel > .muted:first-child { font-size: 12.5px; line-height: 1.55; color: var(--text-3); }
.ed-dock { flex: none; display: flex; flex-direction: column; border-top: 1px solid var(--border); background: var(--bg); }
.ed-dock .transport { padding: 2px 8px 6px; }
.ed-dock .seek { margin-top: 4px; }
.splitter { flex: none; height: 8px; margin-top: -4px; cursor: ns-resize; position: relative; z-index: 3; touch-action: none; }
@media (hover: hover) { .splitter:hover::after, .splitter.drag::after { content: ""; position: absolute; left: 0; right: 0; top: 3px; height: 2px; background: var(--border-strong); } }
.timeline { position: relative; flex: 1; min-height: 80px; touch-action: none; cursor: default; border-top: 1px solid var(--border); }
.tl-zoom {
  position: absolute; top: 8px; right: 8px; z-index: 4;
  display: flex; flex-direction: column; gap: 2px; padding: 3px;
  border-radius: 10px; background: rgba(16, 16, 18, .72); border: 1px solid var(--border);
  backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
  opacity: .55; transition: opacity .15s var(--ease);
}
.timeline:hover .tl-zoom, .tl-zoom:hover { opacity: 1; }
.tl-zoom button {
  width: 26px; height: 26px; border: 0; border-radius: 7px;
  background: transparent; color: var(--text-2); display: grid; place-items: center; cursor: pointer;
}
@media (hover: hover) { .tl-zoom button:hover { background: var(--s3); color: var(--text); } }
.timeline canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.tool { width: 40px; height: 40px; border-radius: 12px; border: 0; background: transparent; color: var(--text-2); display: grid; place-items: center; position: relative; flex: none; transition: background .12s, color .12s; }
@media (hover: hover) { .tool:hover { background: var(--s2); color: var(--text); } }
.tool.on { background: var(--s3); color: var(--text); }
.tool.flag.on { background: transparent; color: var(--amber); box-shadow: inset 0 0 0 1px rgba(245,181,68,.45); }
.tool[disabled] { opacity: .35; pointer-events: none; }
.tool svg { width: 20px; height: 20px; }
.tool svg.note-ico { width: 30px; height: 30px; opacity: .78; transition: opacity .12s, scale .12s var(--ease); }
.tool.on svg.note-ico, .tool.flag.on svg.note-ico { opacity: 1; }
@media (hover: hover) { .tool:hover svg.note-ico { opacity: 1; scale: 1.06; } }
.mobile-tools .tool svg.note-ico { width: 32px; height: 32px; }
.tool .k { display: none; }
.div-btn { min-width: 40px; max-width: 52px; height: 30px; padding: 0 6px; border-radius: 999px; border: 0; background: var(--s2); font: 500 12px var(--font); font-variant-numeric: tabular-nums; color: var(--text); flex: none; }
@media (hover: hover) { .div-btn:hover { background: var(--s3); } }
.diff-tabs { display: flex; gap: 2px; overflow-x: auto; scrollbar-width: none; padding: 0 4px; }
.diff-tab { height: 32px; padding: 0 10px 0 5px; border-radius: 999px; border: 0; background: transparent; color: var(--text-2); font-size: 13px; display: inline-flex; align-items: center; gap: 7px; white-space: nowrap; }
@media (hover: hover) { .diff-tab:hover { color: var(--text); } }
.diff-tab.on { background: var(--s3); color: var(--text); }
.diff-tab .muted { color: var(--text-3); }
.diff-tab.on .muted { color: var(--text-2); }
.chips-float { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); z-index: 6; display: flex; gap: 2px; padding: 4px; border-radius: 999px; background: rgba(23,23,23,.92); border: 1px solid var(--border); max-width: calc(100% - 16px); overflow-x: auto; scrollbar-width: none; animation: fade .14s var(--ease); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); }
.chips-float .chip { flex: none; color: var(--text); font-variant-numeric: tabular-nums; }
.chips-float .chip.on { background: var(--text); color: #000; }
.quick { position: absolute; left: 12px; right: 12px; top: 12px; z-index: 6; display: flex; gap: 6px; }
.quick .input { flex: 1; background: rgba(0,0,0,.8); font-variant-numeric: tabular-nums; backdrop-filter: blur(8px); }
.code { flex: 1; min-height: 240px; width: 100%; resize: none; font: 13px/1.65 ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, monospace; background: transparent; color: var(--text); border: 1px solid var(--border); border-radius: var(--r); padding: 12px 14px; outline: none; white-space: pre; overflow: auto; tab-size: 2; user-select: text; -webkit-user-select: text; }
.code:focus { border-color: var(--border-strong); }
.diag { display: flex; gap: 10px; align-items: flex-start; padding: 8px 10px; border-radius: var(--r-sm); font-size: 13px; color: var(--text-2); background: transparent; border: 0; text-align: left; width: 100%; }
@media (hover: hover) { .diag:hover { background: var(--s2); color: var(--text); } }
.diag svg { width: 14px; height: 14px; flex: none; margin-top: 3px; }

/* clean open sections with real typographic hierarchy (no lazy box-around-everything) */
.card {
  display: flex; flex-direction: column; gap: 10px;
  padding: 0; border: 0; background: transparent;
}
.card h3 { margin: 0; font-size: 11px; font-weight: 600; color: var(--text-3); letter-spacing: .06em; text-transform: uppercase; }
.dur-row { display: flex; align-items: center; gap: 10px; }
.dur-row-lbl { width: 46px; flex: none; font-size: 13px; color: var(--text-2); }
.insp-hero {
  display: flex; align-items: center; gap: 10px;
  padding: 10px 12px; border-radius: 12px;
  background: var(--s2); border: 1px solid var(--border);
}
.insp-hero-icon {
  width: 34px; height: 34px; border-radius: 9px; flex: none;
  background: var(--s3); display: grid; place-items: center; color: var(--text);
}
.insp-hero-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.insp-hero-title { font-size: 14px; font-weight: 600; color: var(--text); }
.info-hero {
  display: flex; align-items: center; gap: 12px;
  padding: 12px; border-radius: 12px;
  background: var(--s2); border: 1px solid var(--border);
}
.info-jacket {
  width: 58px; height: 58px; border-radius: 10px; flex: none; padding: 0; overflow: hidden;
  border: 1px solid var(--border-strong); background: var(--s3); color: var(--text-3);
  display: grid; place-items: center; cursor: pointer;
}
.info-jacket img { width: 100%; height: 100%; object-fit: cover; display: block; }
.info-hero-meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.info-hero-title { font-size: 14px; font-weight: 600; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.info-hero-tags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px; }
.kbd-list { display: flex; flex-direction: column; gap: 6px; }
.kbd-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12.5px; color: var(--text-2); }
.kbd-row kbd {
  font: 11px/1.3 var(--mono, ui-monospace, monospace);
  padding: 2px 6px; border-radius: 5px;
  background: var(--s2); border: 1px solid var(--border); color: var(--text);
  white-space: nowrap;
}
.card .desc { margin: -6px 0 2px; font-size: 13px; color: var(--text-2); }
.card .setting { padding: 0; min-height: 40px; }
.kv { display: grid; grid-template-columns: auto 1fr; gap: 8px 16px; font-size: 14px; }
.kv > :nth-child(odd) { color: var(--text-2); }
.grid2 { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px; }
.stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0; border: 1px solid var(--border); border-radius: var(--r); overflow: hidden; }
.stat { padding: 12px 14px; box-shadow: 1px 1px 0 var(--border); }
.stat b { display: block; font-size: 18px; font-weight: 500; font-variant-numeric: tabular-nums; }
.stat span { font-size: 12px; color: var(--text-2); }
.keys8 { display: grid; grid-template-columns: repeat(8, 1fr); gap: 4px; }
.keys8 button { height: 34px; border-radius: 999px; border: 0; background: var(--s2); color: var(--text-2); font-size: 13px; font-weight: 500; }
@media (hover: hover) { .keys8 button:hover { color: var(--text); background: var(--s3); } }
.keys8 button.on { background: var(--text); color: #000; }
.hist-item { display: flex; gap: 10px; align-items: center; width: 100%; min-height: 36px; padding: 6px 12px; border: 0; border-radius: var(--r-sm); background: transparent; text-align: left; font-size: 14px; color: var(--text); }
@media (hover: hover) { .hist-item:hover { background: var(--s2); } }
.hist-item.on { background: var(--s3); }
.hist-item.future { color: var(--text-3); }
.badge { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--red); color: #fff; font: 500 11px/18px var(--font); text-align: center; }
.mobile-tools-wrap {
  flex: none; display: flex; flex-direction: column; border-top: 1px solid var(--border); background: var(--bg);
  padding-bottom: env(safe-area-inset-bottom); max-height: 96px; overflow: hidden;
  transition: transform .22s var(--ease), max-height .24s var(--ease), opacity .2s var(--ease), border-color .2s var(--ease);
}
.mobile-tools-wrap.hidden { max-height: 0; opacity: 0; padding-bottom: 0; border-top-color: transparent; pointer-events: none; }
.mobile-pull { display: grid; place-items: center; padding: 10px 0 4px; cursor: grab; touch-action: none; }
.mobile-pull i { width: 32px; height: 3px; border-radius: 2px; background: var(--border-strong); transition: background .16s var(--ease), width .16s var(--ease); }
.mobile-pull:active i { background: var(--text-2); width: 42px; }
.mobile-tools { flex: none; display: flex; gap: 2px; padding: 2px 8px 6px; overflow-x: auto; scrollbar-width: none; background: transparent; align-items: center; }
.mobile-tools .tool { width: 44px; height: 44px; }
.mobile-tools .hsep { width: 1px; height: 24px; margin: 0 6px; flex: none; }
.sheet .ed-side { width: auto; border: 0; background: transparent; flex: 1; }
:host([mode="player"]) .stage canvas { touch-action: manipulation; }
@media (pointer: coarse) { .splitter-v { width: 22px; margin-left: -11px; margin-right: -11px; } .splitter { height: 26px; margin-top: -13px; z-index: 6; touch-action: none; } .splitter::after { content: ""; position: absolute; left: 50%; top: 11px; width: 38px; height: 4px; margin-left: -19px; border-radius: 2px; background: var(--border-strong); } }
.back-btn { position: absolute; top: 12px; left: 12px; z-index: 30; display: flex; gap: 6px; }

/* ---------- studio / library: a quiet sidebar like ChatGPT's ---------- */
.studio { position: absolute; inset: 0; display: flex; background: var(--bg); }
.studio > main { flex: 1; min-width: 0; min-height: 0; position: relative; display: flex; flex-direction: column; }
.skin-tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.skin-tile { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 10px 6px 8px; border-radius: 12px; border: 1px solid var(--border); background: transparent; color: var(--text-2); font-size: 12px; transition: border-color .12s, background .12s; }
@media (hover: hover) { .skin-tile:hover { background: var(--s2); } }
.skin-tile.on { border-color: var(--text-2); background: var(--s2); color: var(--text); }
.skin-prev { display: flex; gap: 4px; align-items: center; }
.skin-prev img { width: 26px; height: 26px; object-fit: contain; }
.media { display: flex; align-items: center; gap: 10px; padding: 8px; margin: 0 -8px; border-radius: 12px; border: 1px dashed transparent; transition: background .12s, border-color .12s; }
@media (hover: hover) { .media:hover { background: var(--s2); } }
.media.over { border-color: var(--text-3); background: var(--s2); }
.media-thumb { width: 52px; height: 38px; flex: none; border-radius: 8px; border: 0; padding: 0; overflow: hidden; background: var(--s3); color: var(--text-3); display: grid; place-items: center; }
.media-thumb img, .media-thumb video { width: 100%; height: 100%; object-fit: cover; display: block; }
.media.empty .media-thumb { background: transparent; border: 1px dashed var(--border-strong); }
.media-meta { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; text-align: left; line-height: 1.35; }
.media-meta b { font-weight: 500; font-size: 13px; }
.media-meta span { width: 100%; font-size: 12px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
.lib-rail { flex: none; width: 52px; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 10px 0; border-right: 1px solid var(--border); background: var(--bg); animation: fade .18s var(--ease); }
.lib { flex: none; width: 260px; display: flex; flex-direction: column; background: var(--bg); border-right: 1px solid var(--border); min-height: 0; }
.lib.drawer { position: absolute; left: 0; top: 0; bottom: 0; z-index: 35; width: min(300px, 86%); box-shadow: 24px 0 48px rgba(0,0,0,.7); animation: drawer-l .18s var(--ease); }
@keyframes drawer-l { from { transform: translateX(-24px); opacity: 0; } }
.lib-head { flex: none; padding: 10px 10px 0; display: flex; flex-direction: column; gap: 2px; }
.brand { display: flex; align-items: center; gap: 10px; height: 44px; padding: 0 10px; font-size: 15px; font-weight: 500; }
.brand .logo { width: 20px; height: 20px; border-radius: 50%; border: 2px solid var(--text); display: grid; place-items: center; flex: none; }
.brand .logo i { width: 6px; height: 6px; border-radius: 50%; background: var(--text); }
.nav-item { display: flex; align-items: center; gap: 12px; width: 100%; height: 38px; padding: 0 10px; border: 0; border-radius: var(--r-sm); background: transparent; color: var(--text); font-size: 14px; text-align: left; white-space: nowrap; }
.nav-item svg { width: 18px; height: 18px; color: var(--text); flex: none; }
@media (hover: hover) { .nav-item:hover { background: var(--s2); } }
.nav-item.on { background: var(--s3); }
.nav-label { padding: 18px 10px 6px; font-size: 13px; color: var(--text-3); }
.search { position: relative; display: flex; align-items: center; margin: 6px 0 4px; }
.search svg { position: absolute; left: 13px; width: 16px; height: 16px; color: var(--text-2); pointer-events: none; }
.search input { flex: 1; min-width: 0; height: 38px; padding: 0 14px 0 38px; border-radius: 999px; border: 1px solid var(--border-strong); background: transparent; color: var(--text); font: inherit; font-size: 14px; outline: none; }
.search input::placeholder { color: var(--text-3); }
.search input:focus { border-color: var(--text-3); }
.dur { display: inline-flex; align-items: center; height: 36px; padding: 0 6px; border-radius: 999px; border: 1px solid var(--border-strong); font-size: 13px; font-variant-numeric: tabular-nums; color: var(--text-3); }
.dur input { width: 44px; height: 100%; border: 0; background: transparent; color: var(--text); font: inherit; text-align: center; outline: none; -moz-appearance: textfield; }
.dur input::-webkit-inner-spin-button, .dur input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.dur:focus-within { border-color: var(--text-3); }
.lib-list { flex: 1; overflow: auto; padding: 4px 10px 14px; scrollbar-width: thin; display: flex; flex-direction: column; gap: 4px; }
.lib-list.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(112px, 1fr)); gap: 10px; align-content: start; padding: 4px 10px 14px; }
.lib-actions { display: grid; grid-template-columns: 1fr 1fr auto; gap: 6px; margin-top: 6px; }
.lib-act {
  height: 34px; padding: 0 10px; border-radius: 10px; border: 1px solid var(--border);
  background: var(--s2); color: var(--text); font-size: 12.5px; font-weight: 500;
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; white-space: nowrap;
  transition: background .16s var(--ease), border-color .16s var(--ease);
}
@media (hover: hover) { .lib-act:hover { background: var(--s3); border-color: var(--border-strong); } }
.lib-act.primary { background: var(--text); color: #000; border-color: transparent; }
@media (hover: hover) { .lib-act.primary:hover { background: #dcdcdc; } }
.lib-count { display: inline-block; margin-left: 4px; padding: 0 6px; border-radius: 999px; background: var(--s2); color: var(--text-2); font-size: 11px; font-style: normal; line-height: 18px; }
.view-sw { display: inline-flex; gap: 2px; padding: 2px; border-radius: 8px; background: var(--s2); }
.view-sw button { width: 24px; height: 22px; border: 0; border-radius: 6px; background: transparent; color: var(--text-3); display: grid; place-items: center; transition: background .16s var(--ease), color .16s var(--ease); }
.view-sw button.on { background: var(--s3); color: var(--text); }
.lib-card {
  display: flex; flex-direction: column; border-radius: 12px; overflow: hidden;
  background: var(--s2); border: 1px solid var(--border); cursor: pointer;
  transition: transform .18s var(--ease), border-color .18s var(--ease), background .18s var(--ease);
}
@media (hover: hover) { .lib-card:hover { border-color: var(--border-strong); transform: translateY(-2px); } }
.lib-card.on { border-color: var(--text); box-shadow: 0 0 0 1px var(--text); }
.lib-card-art { position: relative; aspect-ratio: 1 / 1; background: var(--bg); overflow: hidden; }
.lib-card-art img { width: 100%; height: 100%; object-fit: cover; display: block; }
.cover-ph { width: 100%; height: 100%; display: grid; place-items: center; color: var(--text-3); background: radial-gradient(circle at 50% 45%, #222, #0b0b0b); }
.lib-card-dots { position: absolute; left: 6px; right: 6px; bottom: 6px; display: flex; flex-wrap: wrap; gap: 4px; }
.lib-lv-chip {
  display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; border-radius: 6px;
  background: rgba(0,0,0,.78); border: 1px solid rgba(255,255,255,.12);
  color: var(--text); font-size: 10.5px; line-height: 1.2;
}
.lib-lv-chip i, .lib-lv-mini i { width: 6px; height: 6px; border-radius: 50%; flex: none; }
.lib-card-act {
  position: absolute; top: 5px; right: 5px; width: 26px; height: 26px; border-radius: 999px; border: 0;
  background: rgba(0,0,0,.72); color: var(--text-2); display: grid; place-items: center;
  opacity: 0; transition: opacity .16s var(--ease), color .16s var(--ease);
}
@media (hover: hover) { .lib-card:hover .lib-card-act, .lib-card-act.show { opacity: 1; } .lib-card-act:hover { color: var(--text); } }
@media (pointer: coarse) { .lib-card-act { opacity: 1; } }
.lib-card-info { display: flex; flex-direction: column; gap: 1px; padding: 8px 9px 9px; min-width: 0; }
.lib-card-info b { font-size: 13px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lib-card-info span { font-size: 11px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lib-row-badges { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 3px; }
.lib-lv-mini { display: inline-flex; align-items: center; gap: 3px; font-size: 11px; color: var(--text-2); line-height: 1.2; }
.lib-drop-card {
  grid-column: 1 / -1; margin-top: 6px; padding: 14px 12px; border-radius: 12px;
  border: 1px dashed var(--border-strong); background: transparent; color: var(--text-3);
  display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; font-size: 12px; line-height: 1.4;
  transition: background .16s var(--ease), border-color .16s var(--ease), color .16s var(--ease);
}
@media (hover: hover) { .lib-drop-card:hover { background: var(--s2); border-color: var(--text-3); color: var(--text-2); } }

/* new chart jacket preview */
.nc-wrap { display: flex; gap: 18px; align-items: flex-start; min-width: min(440px, 84vw); }
.nc-preview { width: 146px; flex: none; display: flex; flex-direction: column; border-radius: 14px; overflow: hidden; border: 1px solid var(--border); background: var(--bg); }
.nc-jacket { position: relative; width: 100%; aspect-ratio: 1 / 1; padding: 0; border: 0; background: #0c0c0c; overflow: hidden; display: block; }
.nc-jacket img { width: 100%; height: 100%; object-fit: cover; display: block; }
.nc-jacket-ph { width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; color: var(--text-3); font-size: 12px; transition: color .16s var(--ease), background .16s var(--ease); }
@media (hover: hover) { .nc-jacket:hover .nc-jacket-ph { color: var(--text-2); background: var(--s2); } }
.nc-bpm { position: absolute; left: 6px; bottom: 6px; padding: 2px 6px; border-radius: 6px; background: rgba(0,0,0,.74); border: 1px solid rgba(255,255,255,.12); font-size: 10.5px; color: var(--text); }
.nc-card-info { padding: 8px 10px 9px; display: flex; flex-direction: column; gap: 1px; }
.nc-card-info b { font-size: 13px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nc-card-info span { font-size: 11px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nc-card-sub { display: flex; justify-content: space-between; align-items: center; margin-top: 4px; padding-top: 4px; border-top: 1px solid var(--border); font-size: 11px; color: var(--text-2); }
.nc-fields { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; }
.grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.nc-media { display: flex; align-items: center; gap: 4px; }
.nc-media-btn {
  flex: 1; min-width: 0; height: 34px; padding: 0 12px; border-radius: 10px;
  border: 1px solid var(--border); background: transparent; color: var(--text);
  display: flex; align-items: center; gap: 8px; font-size: 13px;
  transition: background .16s var(--ease), border-color .16s var(--ease);
}
@media (hover: hover) { .nc-media-btn:hover { background: var(--s3); border-color: var(--border-strong); } }
.nc-media-name { flex: 1; min-width: 0; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 560px) { .nc-wrap { flex-direction: column; align-items: stretch; min-width: min(320px, 84vw); } .nc-preview { width: 140px; align-self: center; } .grid3 { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }
.lib-item {
  display: flex; align-items: center; gap: 11px; width: 100%; padding: 8px 10px;
  border-radius: 12px; border: 1px solid transparent; background: transparent;
  text-align: left; color: var(--text); position: relative; cursor: pointer;
  transition: background .16s var(--ease), border-color .16s var(--ease);
}
@media (hover: hover) { .lib-item:hover { background: var(--s2); border-color: var(--border); } }
.lib-item.on { background: var(--s2); border-color: var(--border-strong); }
.lib-item.on::before { content: ""; position: absolute; left: 0; top: 10px; bottom: 10px; width: 3px; border-radius: 0 3px 3px 0; background: var(--text); }
.lib-item img, .lib-item .cover { width: 46px; height: 46px; border-radius: 9px; object-fit: cover; background: var(--s3); border: 1px solid var(--border); flex: none; display: grid; place-items: center; color: var(--text-3); }
.lib-item .meta { min-width: 0; flex: 1; display: flex; flex-direction: column; line-height: 1.3; }
.lib-item .meta b { font-weight: 500; font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lib-item .meta span { font-size: 11.5px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lib-item .act { opacity: 0; color: var(--text-2); }
@media (hover: hover) { .lib-item:hover .act, .lib-item.on .act { opacity: 1; } }
@media (pointer: coarse) { .lib-item .act { opacity: 1; } }
.lib-foot { flex: none; display: flex; align-items: center; gap: 8px; padding: 10px 12px 10px 20px; border-top: 1px solid var(--border); font-size: 12px; color: var(--text-3); }
.lib-foot select { height: 30px; border: 0; background: transparent; color: var(--text-2); font-size: 13px; padding: 0 6px; border-radius: 8px; }
@media (hover: hover) { .lib-foot select:hover { background: var(--s2); color: var(--text); } }
.empty { padding: 24px 12px; text-align: center; color: var(--text-3); font-size: 13px; }
.progress { height: 4px; border-radius: 2px; background: var(--s4); overflow: hidden; }
.progress > div { height: 100%; background: var(--text); transition: width .2s; }

/* ---------- video export range scrubber ---------- */
.vdlg { gap: 12px; width: 100%; }
.vdlg .setting { padding: 0; min-height: 36px; }
.vrange-sec { display: flex; flex-direction: column; gap: 8px; padding: 4px 0; }
.vrange-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 14px; }
.chip.sm { height: 26px; padding: 0 9px; font-size: 12px; }
.vrange { position: relative; height: 38px; border-radius: 10px; background: var(--bg); border: 1px solid var(--border); overflow: hidden; touch-action: none; }
.vrange-dens { position: absolute; inset: 4px 6px; width: calc(100% - 12px); height: 28px; pointer-events: none; }
.vrange-dim { position: absolute; top: 0; bottom: 0; background: rgba(0,0,0,.58); pointer-events: none; }
.vrange-cur { position: absolute; top: 3px; bottom: 3px; width: 1px; background: rgba(255,255,255,.35); pointer-events: none; }
.vrange-band { position: absolute; top: 0; bottom: 0; border-top: 2px solid var(--text); border-bottom: 2px solid var(--text); cursor: grab; touch-action: none; }
.vrange-band:active { cursor: grabbing; }
.vrange-handle {
  position: absolute; top: 0; bottom: 0; width: 12px; margin-left: -6px; padding: 0;
  border-radius: 3px; border: 0; background: var(--text); cursor: ew-resize; touch-action: none;
  display: grid; place-items: center;
}
.vrange-handle::after { content: ""; width: 2px; height: 12px; border-radius: 1px; background: #000; opacity: .45; }
.vrange-inputs { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 10px; }
.vrange-in {
  height: 30px; width: 100%; min-width: 0; padding: 0 8px; border-radius: 8px;
  border: 1px solid var(--border); background: var(--bg); color: var(--text);
  font-size: 12.5px; text-align: center; outline: none; transition: border-color .16s var(--ease);
}
.vrange-in:focus { border-color: var(--border-strong); }
.vrange-meta { text-align: left; }

/* ---------- osu!lazer-inspired timing panel ---------- */
.timing-panel { gap: 12px; }
.timing-hero { display: grid; grid-template-columns: 78px minmax(0, 1fr); gap: 10px; align-items: stretch; }
.metro-box {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  padding: 8px 6px; border-radius: 12px; background: var(--s2); border: 1px solid var(--border); cursor: pointer;
  transition: border-color .16s var(--ease), background .16s var(--ease);
}
@media (hover: hover) { .metro-box:hover { border-color: var(--border-strong); background: var(--s3); } }
.metro-svg { width: 52px; height: 64px; overflow: visible; }
.metro-arm { transform-origin: 32px 62px; transition: transform .12s var(--ease); }
.metro-bpm { font-size: 12px; font-weight: 600; color: var(--text); line-height: 1.1; }
.metro-tag { font-size: 10px; color: var(--text-3); letter-spacing: .04em; }
.metro-tag.on { color: #5eead4; font-weight: 600; }
.beat-wf-wrap { border-radius: 12px; background: var(--bg); border: 1px solid var(--border); overflow: hidden; min-height: 128px; position: relative; }
.beat-wf { display: block; width: 100%; height: 100%; }

.scrub-row {
  display: grid; grid-template-columns: minmax(0, 1fr) 168px; align-items: center; gap: 8px;
  padding: 8px 10px; border-radius: 12px; background: var(--s2); border: 1px solid var(--border);
}
.scrub-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.scrub-meta > span { font-size: 11px; color: var(--text-3); }
.scrub-val-wrap { display: flex; align-items: baseline; gap: 4px; }
.scrub-input {
  width: 66px; border: 0; background: transparent; color: var(--text); font-size: 15px; font-weight: 500;
  padding: 0; outline: none; font-variant-numeric: tabular-nums;
}
.scrub-unit { font-size: 11px; color: var(--text-3); }
.step-strip {
  display: grid; grid-template-columns: repeat(6, 1fr); height: 34px; border-radius: 8px; overflow: hidden;
  border: 1px solid rgba(94, 234, 212, .18);
}
.step-btn {
  border: 0; padding: 0; font: 600 10.5px var(--mono); color: rgba(255,255,255,.86);
  display: grid; place-items: center; touch-action: none;
  transition: filter .12s var(--ease), transform .08s var(--ease);
}
.step-btn.t0 { background: #1e2a29; }
.step-btn.t1 { background: #263937; }
.step-btn.t2 { background: #2f4b48; }
@media (hover: hover) { .step-btn:hover { filter: brightness(1.22); } }
.step-btn:active { filter: brightness(1.4); }

.tap-deck { display: flex; align-items: center; justify-content: center; gap: 14px; padding: 4px 0; }
.tap-side-btns { display: flex; flex-direction: column; gap: 6px; align-items: center; }
.tap-pad {
  width: 96px; height: 96px; border-radius: 50%; border: 2px solid var(--border-strong);
  background: radial-gradient(circle at 50% 35%, var(--s3), var(--s2));
  color: var(--text); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  transition: transform .1s var(--ease), border-color .16s var(--ease);
}
.tap-pad b { font-size: 16px; font-weight: 600; line-height: 1.1; }
.tap-pad span { font-size: 11px; color: var(--text-2); }
@media (hover: hover) { .tap-pad:hover { border-color: var(--text-2); } }
.tap-pad:active { transform: scale(.94); border-color: #5eead4; }
.tap-pad.hit { animation: tap-ring .24s var(--ease); }
@keyframes tap-ring { 0% { border-color: #5eead4; transform: scale(.96); } 100% { border-color: var(--border-strong); transform: scale(1); } }

/* ---------- tap tempo & metronome ---------- */
.tap-bpm { display: flex; align-items: center; gap: 4px; }
.tap-btn { justify-content: flex-start; gap: 8px; padding: 0 12px; }
.beat-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--text-3); flex: none; }
.beat-dot.flash { animation: beat-flash .22s var(--ease); }
@keyframes beat-flash { 0% { background: #fff; transform: scale(1.45); } 100% { background: var(--text-3); transform: scale(1); } }

.ext-section { padding: 2px 12px 8px; font-size: 13px; color: var(--text-2); }

/* ---------- guided tour ---------- */
.tour { position: absolute; inset: 0; z-index: 70; }
.tour-catch { position: absolute; inset: 0; }
.tour-catch.dim { background: rgba(0,0,0,.66); animation: fade .2s; }
.tour-hole {
  position: absolute; border-radius: 14px; pointer-events: none;
  box-shadow: 0 0 0 9999px rgba(0,0,0,.66); outline: 1px solid rgba(255,255,255,.3);
  transition: left .3s var(--ease), top .3s var(--ease), width .3s var(--ease), height .3s var(--ease);
  animation: fade .25s var(--ease);
}
.tour-card {
  position: absolute; display: flex; flex-direction: column; gap: 6px; padding: 16px;
  background: var(--s2); border: 1px solid var(--border); border-radius: 18px; box-shadow: 0 16px 48px rgba(0,0,0,.6);
  animation: fade .22s var(--ease);
}
.tour-card b { font-size: 15px; font-weight: 500; }
.tour-card p { margin: 0 0 8px; color: var(--text-2); font-size: 14px; line-height: 1.55; }
.tour-count { font-size: 12px; font-variant-numeric: tabular-nums; color: var(--text-3); }

/* ---------- shortcuts ---------- */
.keys { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 4px 20px; margin: 0 -12px; }
.keys-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 5px 12px; font-size: 13px; color: var(--text-2); }
.keys kbd { font-size: 12px; font-family: var(--font); padding: 2px 7px; border-radius: 6px; background: var(--s3); border: 1px solid var(--border); color: var(--text); white-space: nowrap; }
.keys .gesture { font-size: 12px; color: var(--text); text-align: right; }

/* ---------- manual play HUD & results ---------- */
.mode-chip {
  display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px;
  border-radius: 999px; border: 1px solid var(--border); background: transparent;
  color: var(--text-2); font-size: 12px; white-space: nowrap;
  transition: background .18s var(--ease), color .18s var(--ease), border-color .18s var(--ease);
}
@media (hover: hover) { .mode-chip:hover { color: var(--text); background: var(--s2); border-color: var(--border-strong); } }
.mode-chip .mode-dot { width: 6px; height: 6px; border-radius: 50%; border: 1.5px solid var(--text-3); background: transparent; transition: background .18s var(--ease), border-color .18s var(--ease); }
.mode-chip.on { color: var(--text); border-color: var(--border-strong); background: var(--s2); }
.mode-chip.on .mode-dot { background: var(--text); border-color: var(--text); }
.play-hud {
  position: absolute; top: 12px; right: 12px; z-index: 25;
  display: flex; align-items: center; gap: 8px; padding: 4px 6px 4px 12px;
  border-radius: 999px; background: rgba(15,15,15,.82); border: 1px solid var(--border);
  backdrop-filter: blur(8px);
}
.play-ach { font-size: 14px; font-weight: 600; color: var(--text); font-variant-numeric: tabular-nums; }
.play-fl { display: inline-flex; gap: 6px; font-size: 11px; }
.play-fl i, .res-fl i { font-style: normal; font-weight: 500; }
.fast { color: #5aa8ff; }
.late { color: #f26d6d; }
.play-hint {
  position: absolute; top: 14px; left: 50%; transform: translateX(-50%); z-index: 20;
  padding: 6px 14px; border-radius: 999px; background: rgba(18,18,18,.84); border: 1px solid var(--border);
  color: var(--text-2); font-size: 12px; white-space: nowrap; max-width: calc(100% - 24px); overflow: hidden; text-overflow: ellipsis; pointer-events: none;
}
@container mc (max-width: 680px) { .play-hint { top: 58px; } }

.res-scrim {
  position: absolute; inset: 0; z-index: 45; display: grid; place-items: center; padding: 16px;
  background: rgba(0,0,0,.76); backdrop-filter: blur(10px); animation: fade .2s var(--ease);
}
.res-card {
  width: min(440px, 100%); max-height: 100%; overflow: auto;
  display: flex; flex-direction: column; gap: 16px; padding: 20px;
  background: var(--s1); border: 1px solid var(--border-strong); border-radius: 18px;
  box-shadow: 0 20px 60px rgba(0,0,0,.7);
}
.res-head { display: flex; align-items: center; gap: 10px; }
.res-song { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; }
.res-song-meta { min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
.res-song-meta b { font-size: 15px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.res-song-meta span { font-size: 12px; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.res-badge { padding: 3px 9px; border-radius: 999px; font-size: 12px; font-weight: 700; letter-spacing: .02em; }
.res-badge.ap { background: rgba(246, 211, 101, .18); color: #f6d365; border: 1px solid rgba(246, 211, 101, .45); }
.res-badge.fc { background: rgba(16, 163, 127, .2); color: #4ce0b3; border: 1px solid rgba(16, 163, 127, .45); }
.res-hero { display: flex; align-items: center; gap: 18px; padding: 12px 14px; border-radius: 14px; background: var(--s2); }
.res-rank { font-size: 36px; font-weight: 800; letter-spacing: -.03em; line-height: 1; min-width: 78px; text-align: center; }
.res-score-col { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.res-ach { font-size: 26px; font-weight: 600; line-height: 1.1; font-variant-numeric: tabular-nums; }
.res-ach span { font-size: 15px; color: var(--text-2); margin-left: 2px; }
.res-sub { display: flex; flex-wrap: wrap; gap: 6px 12px; font-size: 12px; color: var(--text-2); }
.res-sub b { color: var(--text); font-weight: 500; }
.res-sub i { font-style: normal; }
.res-fl { display: inline-flex; gap: 8px; }
.res-grades { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; }
.res-grade { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 8px 4px; border-radius: 10px; background: var(--s2); }
.res-dot { width: 8px; height: 8px; border-radius: 50%; }
.res-gname { font-size: 11px; color: var(--text-2); }
.res-grade b { font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; }
.res-table-wrap { border: 1px solid var(--border); border-radius: 12px; overflow: hidden; }
.res-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.res-table th, .res-table td { padding: 6px 8px; text-align: right; border-bottom: 1px solid var(--border); }
.res-table th:first-child, .res-table td:first-child { text-align: left; color: var(--text-2); font-weight: 500; }
.res-table th { color: var(--text-3); font-weight: 500; background: var(--s2); }
.res-table tr:last-child td { border-bottom: 0; }
.res-table tr.dim { opacity: .4; }
.res-actions { display: flex; align-items: center; gap: 8px; }

/* ---------- live stage loader ---------- */
.load-card {
  width: min(290px, calc(100% - 36px));
  display: flex; flex-direction: column; gap: 10px;
  padding: 16px 18px; border-radius: 16px;
  background: rgba(16, 16, 18, .92); border: 1px solid var(--border-strong);
  box-shadow: 0 14px 40px rgba(0, 0, 0, .55);
}
.load-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.load-brand { font-size: 13px; font-weight: 600; letter-spacing: .04em; color: var(--text); }
.load-pct { font-size: 12px; color: var(--text-2); font-variant-numeric: tabular-nums; }
.load-track { position: relative; height: 4px; border-radius: 999px; background: var(--s3); overflow: hidden; }
.load-fill { height: 100%; border-radius: 999px; background: var(--text); transition: width .12s linear; }
.load-fill.indet { width: 38%; animation: load-slide 1.1s var(--ease) infinite; }
.load-meta { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 16px; }
.load-ticker {
  font-size: 11px; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  animation: tick-in .14s var(--ease);
}
@keyframes tick-in { from { opacity: .45; transform: translateY(3px); } to { opacity: 1; transform: none; } }
.load-pill {
  position: absolute; top: 14px; left: 50%; transform: translateX(-50%); z-index: 24;
  display: inline-flex; align-items: center; gap: 8px;
  padding: 6px 12px; border-radius: 999px;
  background: rgba(16, 16, 18, .88); border: 1px solid var(--border-strong);
  backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
  font-size: 12px; color: var(--text-2); pointer-events: none;
  max-width: calc(100% - 32px); animation: fade .18s var(--ease);
}
.load-pill-txt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ---------- storage & offline file manager ---------- */
.stg-wrap { display: flex; flex-direction: column; gap: 12px; }
.stg-summary {
  display: flex; flex-direction: column; gap: 10px;
  padding: 14px; border-radius: 14px; background: var(--s2); border: 1px solid var(--border);
}
.stg-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.stg-big { font-size: 22px; font-weight: 600; color: var(--text); line-height: 1.15; }
.stg-badges { display: flex; align-items: center; gap: 6px; flex: none; }
.stg-pill { display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 500; }
.stg-pill.ok { background: rgba(16, 163, 127, .16); color: #5eead4; border: 1px solid rgba(94, 234, 212, .28); }
.stg-bar { height: 7px; border-radius: 999px; background: var(--s3); overflow: hidden; display: flex; gap: 2px; }
.stg-seg { height: 100%; border-radius: 999px; transition: width .25s var(--ease); }
.stg-seg.charts { background: #34d399; }
.stg-seg.cache { background: #60a5fa; }
.stg-legend { display: flex; flex-wrap: wrap; gap: 8px 16px; font-size: 12px; color: var(--text-2); }
.stg-legend .dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; margin-right: 5px; vertical-align: middle; }
.stg-legend .dot.charts { background: #34d399; }
.stg-legend .dot.cache { background: #60a5fa; }
.stg-legend b { color: var(--text); font-weight: 500; }
.stg-sync {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 10px 14px; border-radius: 12px; background: var(--s2); border: 1px solid var(--border);
}
.stg-sync-info { min-width: 0; }
.stg-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.stg-dot.on { background: #34d399; box-shadow: 0 0 0 3px rgba(52, 211, 153, .16); }
.stg-dot.off { background: #f59e0b; }
.stg-tabs { display: flex; gap: 4px; padding: 3px; border-radius: 10px; background: var(--s2); border: 1px solid var(--border); }
.stg-tabs button {
  flex: 1; height: 30px; border: 0; border-radius: 7px;
  background: transparent; color: var(--text-2); font-size: 12.5px; font-weight: 500;
  transition: background .15s var(--ease), color .15s var(--ease);
}
.stg-tabs button.on { background: var(--s3); color: var(--text); }
@media (hover: hover) { .stg-tabs button:not(.on):hover { color: var(--text); } }
.stg-list { display: flex; flex-direction: column; gap: 6px; max-height: 270px; overflow: auto; }
.stg-item {
  display: flex; align-items: center; gap: 8px;
  padding: 9px 10px; border-radius: 11px; background: var(--s2); border: 1px solid var(--border);
}
.stg-item-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.stg-item-title { font-size: 13px; font-weight: 500; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.stg-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.stg-chip { font-size: 10.5px; color: var(--text-2); background: var(--s3); padding: 1px 6px; border-radius: 6px; font-variant-numeric: tabular-nums; }
.stg-size { font-size: 12px; color: var(--text); white-space: nowrap; padding: 0 4px; }
.stg-update-dot {
  border: 0; border-radius: 999px; padding: 3px 9px; font-size: 11px; font-weight: 500;
  background: rgba(52, 211, 153, .18); color: #5eead4; cursor: pointer; white-space: nowrap;
}
@media (hover: hover) { .stg-update-dot:hover { background: rgba(52, 211, 153, .28); } }

/* ---------- custom language pill ---------- */
.lang-btn {
  display: inline-flex; align-items: center; gap: 4px;
  height: 28px; padding: 0 9px; border-radius: 999px;
  border: 1px solid var(--border); background: var(--s2); color: var(--text-2);
  font-size: 12px; cursor: pointer; white-space: nowrap;
  transition: background .15s var(--ease), color .15s var(--ease), border-color .15s var(--ease);
}
@media (hover: hover) { .lang-btn:hover { background: var(--s3); color: var(--text); border-color: var(--border-strong); } }

/* ---------- frosted glass theme (.root.glass) ---------- */
@keyframes glass-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
.root.glass {
  background: #060608;
  isolation: isolate;
  --text: #f7f7fa;
  --text-2: rgba(255, 255, 255, .78);
  --text-3: rgba(255, 255, 255, .54);
  --border: rgba(255, 255, 255, .13);
  --border-strong: rgba(255, 255, 255, .22);
  --s1: rgba(14, 14, 18, .58);
  --s2: rgba(255, 255, 255, .08);
  --s3: rgba(255, 255, 255, .15);
  --s4: rgba(255, 255, 255, .24);
}
.root.glass::before {
  content: "";
  position: fixed;
  left: 50%;
  top: 50%;
  width: 132vmax;
  height: 132vmax;
  margin: -66vmax 0 0 -66vmax;
  z-index: 0;
  pointer-events: none;
  background-color: #09090d;
  background-image: var(--glass-bg, radial-gradient(circle at 42% 38%, rgba(116, 126, 255, .32), rgba(20, 16, 28, .92) 65%));
  background-size: cover;
  background-position: center;
  filter: blur(20px) saturate(1.3) brightness(.46);
  will-change: transform;
  animation: glass-spin 64s linear infinite;
  transition: background-image .45s var(--ease);
}
.root.glass > .studio,
.root.glass > .pm,
.root.glass > .ed { z-index: 1; }
.root.glass .studio,
.root.glass .ed,
.root.glass .pm,
.root.glass .stage,
.root.glass .pm-dock-wrap { background: transparent; }
.root.glass .lib,
.root.glass .lib-rail,
.root.glass .ed-top,
.root.glass .ed-tools,
.root.glass .ed-side,
.root.glass .tl,
.root.glass .dock,
.root.glass .overlay-bar.pm-dock,
.root.glass .overlay-bar.fs-float,
.root.glass .load-card {
  background: rgba(12, 12, 16, .60);
  border-color: rgba(255, 255, 255, .13);
  backdrop-filter: blur(14px) saturate(1.25);
  -webkit-backdrop-filter: blur(14px) saturate(1.25);
}
.root.glass .pop,
.root.glass .dialog,
.root.glass .sheet {
  background: rgba(16, 16, 22, .76);
  border-color: rgba(255, 255, 255, .16);
  backdrop-filter: blur(26px) saturate(1.4);
  -webkit-backdrop-filter: blur(26px) saturate(1.4);
}
.root.glass .lib-item.on {
  background: rgba(255, 255, 255, .14);
  border-color: rgba(255, 255, 255, .22);
}
.root.glass .lib-act.primary {
  background: #f5f5f7;
  color: #0b0b0d;
  border-color: transparent;
}
.root.glass .btn.fill {
  background: rgba(255, 255, 255, .92);
  color: #0b0b0d;
}
.root.glass .tabs button.on {
  background: rgba(255, 255, 255, .16);
  color: #fff;
}
.root.glass .ed-top .btn:not(.fill):not(.icon),
.root.glass .num-field,
.root.glass .input {
  background: rgba(255, 255, 255, .07);
  border-color: rgba(255, 255, 255, .15);
}
.root.glass .num-field .step {
  background: rgba(255, 255, 255, .09);
  color: var(--text);
}
@media (hover: hover) {
  .root.glass .num-field .step:hover { background: rgba(255, 255, 255, .18); }
}

@media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
`;
