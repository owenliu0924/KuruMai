# KuruMai — design

KuruMai is a web component that plays and edits maimai DX charts (simai /
`maidata.txt`). One custom element, `<kuru-mai>` (and alias `<mai-chart>`), works as a full standalone
studio, as a player only, or as player + editor, and exposes a programmatic API
for host pages.

## 1. Keep or rewrite the Deepseek version

**Rewrite.** Nothing of the Deepseek code is kept.

| Area | What we found | Decision |
| --- | --- | --- |
| Player | Vendored web-mai-chart-x renderer patched over; touch-area polygons drawn on the playfield, oversized hexagon effects, timings differ from the game. | Rewrite against MajdataPlay's numbers (see §4). |
| Chart model | Own parser with float beats (`0.3333…`), so triplets and round-trips drift; serializer loses formatting. | Rewrite with exact rational ticks. |
| Editor | Vertical 9-lane timeline, modal dialogs, no ring editing, slides typed as text. | Rewrite (see §6). |
| UI | React 19 + zustand, light/dark mix, many panels. | Rewrite in Preact inside Shadow DOM. |
| Sounds / skin | wmcx skin + ogg sounds. | Replaced by MajdataPlay's default skin, effect sprites and 48 kHz WAV SFX (sizes match the spec). |
| Demo song | "Neon Circuit" (original, CC0, procedurally generated). | Kept as the bundled demo. |

## 2. Licence

MajdataPlay, MajdataView and web-mai-chart-x are GPL-3.0. KuruMai reuses
MajdataPlay's skin, effect sprites, SFX and ports its geometry/timing code, so
**the whole project is GPL-3.0-only**. Credits live in `docs/CREDITS.md`. The
note art derives from SEGA's maimai; this is a fan tool.

## 3. Architecture

```
src/
  core/        framework-free, no DOM
    rational.ts      exact fractions
    simai/           tokenizer, parser -> Chart, serializer Chart -> simai
    model.ts         Chart, Note, Slide, Timing types (ticks, not floats)
    timing.ts        BPM map: tick <-> seconds, HS changes
    slide/           MajdataPlay slide geometry port + judge tables
    score.ts         achievement / DX score / FC-AP rules
  render/      Canvas2D renderer (works in browser and in Node for tests)
    skin.ts          sprite atlas loading
    stage.ts         background, outline, combo
    notes/*.ts       tap, hold, star, slide, wifi, touch, touch hold
    effects.ts       hit effects, judge text, firework
    frame.ts         renderFrame(ctx, state, t) — pure function of time
  audio/       WebAudio engine: music clock, SFX scheduler, answer/clock
  player/      Player = Chart + Audio + Renderer + loop; autoplay judgement
  editor/      EditorState, commands + undo stack, tools, selection, timeline
  io/          zip/.adx import-export (fflate), IndexedDB library (idb)
  export/      video export: WebCodecs + mediabunny mp4, MediaRecorder fallback
  ui/          Preact components (dark minimal design system)
  element/     <mai-chart> custom element + public API
```

Rules:

- **Time is a pure input.** `renderFrame(ctx, chart, t)` draws the whole
  playfield for chart time `t` with no hidden state. Effects are derived from
  note times, not spawned by events. This makes seeking, scrubbing, editor
  preview, deterministic video export and Node snapshot tests all the same code.
- **Exact chart model.** Positions are ticks (1 measure = 80 640 ticks, which
  divides every common divisor incl. triplets, 5ths, 7ths, 9ths). The simai
  serializer regenerates clean text; unchanged regions keep their original text.
- **No framework in core/render/audio/player.** A host that only wants a
  canvas player can import `@maicanvas/player` without Preact.

## 4. Player fidelity

The renderer follows MajdataPlay (the open re-implementation closest to the
arcade), with numbers ported from its source:

- Playfield units: ring radius 4.8 u; notes spawn at 1.225 u; 1 u = S/10.8 px.
- Tap speed curve `107.25 / (71.4184491·(speed+0.9975)^-0.985558604)`;
  touch speed `3.209385682·speed^-0.9549621752`. Default 7.5 / 7.5, user set.
- Tap/star/hold scale-in, guide line, each lines, EX tint and break pulse
  (`brightness 0.95+max(0.65·sin12.5t,0)`, `contrast 1+min(-0.55·sin12.5t,0)`).
- Holds as 9-slice sprites with head/tail clamping and on-state shine.
- Slides: all 13 shapes via a line-by-line port of MajdataPlay's slide
  builder, arrow spacing R·π/32, fade-in, star travel, arrow consumption by
  judge-area progress, wifi 11-bar fans, chains, SlideOK text.
- Touch fans converge, multi-touch borders, touch hold radial progress,
  firework (hanabi).
- Hit effects, judge text, combo in Jua `#BA3E76`, background dim 0.8.
- Audio: tap/break/ex/slide/touch/hanabi/hold riser SFX with MajdataPlay
  volumes, answer sound, `&clock_count` count-in, each SFX at most once per frame.
- Autoplay judges every note Critical Perfect; achievement and DX score update.

Verification: `npm run snap` renders frames in Node with `@napi-rs/canvas` and
writes PNGs that are compared with MajdataPlay reference stills by eye. A
browser cannot be run in the build environment, so in-browser behaviour (audio
sync, input latency, Safari) is checked by the person using it.

## 5. Embed modes and layout

```html
<script type="module" src="https://…/mai-chart.js"></script>

<mai-chart mode="player" src="/songs/abc/"></mai-chart>          <!-- player only -->
<mai-chart mode="editor" src="/songs/abc/maidata.txt"></mai-chart> <!-- player + editor -->
<mai-chart mode="studio"></mai-chart>                             <!-- full app with library -->
```

| Mode | Contents |
| --- | --- |
| `player` | Square playfield, minimal transport bar (play, seek, difficulty, speed, fullscreen). Controls auto-hide. |
| `editor` | Playfield + timeline + tools + inspector + code pane. |
| `studio` | `editor` + song library (IndexedDB), import/export, video export, settings. Default for the standalone page. |

Layout uses container queries on the element itself, so it adapts to the
space the host gives it, not to the window:

- **≥ 1100 px**: tools left, playfield centre, inspector right, timeline bottom.
- **700–1100 px**: playfield + side panel in tabs, timeline bottom.
- **< 700 px (phone)**: playfield full width, timeline strip under it, thumb
  tool row at the bottom, inspector and code as bottom sheets. Touch gestures:
  tap to place, drag to slide, two-finger pan/zoom on the timeline.

Attributes: `mode`, `src`, `difficulty`, `autoplay`, `controls`, `speed`,
`touch-speed`, `theme` (`dark` default), `readonly`, `lang` (`zh-TW`, `en`, `ja`).

## 6. Editor

Goal: faster than Visual maimai, with osu!lazer-style direct manipulation.

- Two views of the same chart that both accept every note type: the **ring**
  (place on buttons and sensors, drag between buttons to draw slides with
  shape recognition and alternative chips) and a **horizontal timeline**
  (time on x, rows per button + touch row, BPM/HS/divisor track).
- Always snap to the current divisor (1–96, triplets, `Shift+1..9` presets,
  `[` `]` to cycle). Placement never fails; conflicts go to a Problems panel.
- Keyboard first: `1`–`8` place at playhead, tools `Q W E R T Y`
  (select / tap / hold / slide / touch / touch hold), flags `B` break, `X` EX,
  `F` firework, `` ` `` star; `Space` play, `Ctrl+Z/Y`, copy/paste, mirror
  L↔R / U↕D / rotate, nudge with arrows.
- Inspector panel instead of modals; code pane with simai text synced both ways;
  quick-input box (type simai, `Enter` inserts at playhead).
- Timing screen: tap BPM, offset (`&first`) with waveform, metronome.
- Test play from the cursor at 25–100 % rate, returning to the start.
- Labelled undo history, autosave to IndexedDB, difficulty tabs, metadata form.
- Key listeners are attached to the element, never `window`, so the editor
  doesn't steal keys from the host page.

## 7. Files and recording

- Import: folder drop, `.zip`, `.adx`, single `maidata.txt` + audio + bg.
- Export: `.zip` / `.adx`, `maidata.txt`.
- Library: IndexedDB, songs with title/artist/cover, search, duplicate, delete.
- Video export: render offscreen at fixed fps through `renderFrame`, encode
  with WebCodecs (H.264/VP9) + mediabunny MP4/WebM muxing with the mixed audio
  (music + SFX rendered by `OfflineAudioContext`). Faster than real time where
  the device allows; falls back to `MediaRecorder` capture.

## 8. Public API

```ts
const el = document.querySelector('mai-chart') as MaiChartElement;

// loading
await el.load({ maidata: string | File | URL, audio?: Blob | URL, background?: Blob | URL, video?: … });
await el.loadZip(fileOrBlob);
el.chart;                          // parsed Chart (read-only snapshot)
el.getMaidata(): string;           // current simai text
el.setMaidata(text: string);

// playback / timeline
el.play(); el.pause(); el.stop();
el.currentTime;                    // seconds, get/set (seek)
el.duration;
el.playbackRate;                   // 0.25–2
el.difficulty;                     // 1–7
el.volume; el.sfxVolume;
el.settings = { noteSpeed, touchSpeed, mirror, bgDim, … };

// export
await el.exportZip(): Blob;
await el.recordVideo({ fps, size, from, to, onProgress }): Blob;
el.captureFrame(t?): Promise<Blob>;

// editor
el.mode = 'player' | 'editor' | 'studio';
el.undo(); el.redo();
el.select(ids); el.selection;

// events (CustomEvent on the element)
'ready' 'load' 'play' 'pause' 'ended' 'timeupdate' 'seek'
'change' (chart edited, detail: { maidata, difficulty })
'judge'  (detail: { note, result, combo, achievement })
'error'
```

The same API is available without the custom element:

```ts
import { createPlayer } from 'maicanvas/player';
const p = createPlayer(canvas, { audioContext });
```

## 9. Design system

Dark, minimal, after the ChatGPT web app:

- Background `#0d0d0d` / surfaces `#171717`, `#212121`; borders `#2f2f2f`;
  text `#ececec`, secondary `#a3a3a3`; one accent (white) and a status green.
- System font stack (Inter / SF / Noto Sans TC), 14 px base, 8 px grid,
  12 px radii, pill buttons, no gradients or glow in chrome.
- Icons: inline 1.5 px stroke SVG.
- Motion 120–200 ms ease-out; respects `prefers-reduced-motion`.
- All controls ≥ 40 px touch targets on coarse pointers.

## 10. Milestones

1. Core: rational ticks, simai parser/serializer with round-trip tests on
   the MajdataPlay chart set and the demo.
2. Renderer + Node snapshots: taps, holds, stars, slides, wifi, touch, effects.
3. Audio engine + player loop + autoplay scoring.
4. `<mai-chart mode="player">` with transport UI and API.
5. Editor: ring + timeline + tools + inspector + code pane + undo.
6. Studio: library, import/export, video export, settings.
7. Phone layout and touch gestures pass; docs and embed examples.
