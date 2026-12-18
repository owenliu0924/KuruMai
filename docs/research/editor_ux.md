# Editor UX spec — web simai (maimai DX) chart editor

Status: research-backed proposal. Opinionated on purpose. "WMCX" = web-mai-chart-x (code read at `/tmp/refs/wmcx/Scripts`), "VM" = Visual maimai, "Majdata" = MajdataEdit/MajdataView, "lazer" = osu!lazer editor.

---

## 0. What the references actually do

### 0.1 web-mai-chart-x visual editor (from the code)

Features found:
- Vertical scrolling "track" canvas (`SimaiVisualEditor` in `renderer.js`): 8 button lanes + a `T` touch lane, waveform strip (30% width), zoom, playhead at 50%, smooth wheel scrolling with momentum (`initVisualScroller`).
- Three **layers** you switch between: `note`, `touch` (with a sub-selector for touch group A/B/C/D/E), `bpm` (place `(BPM)` and `{div}` tags).
- Tools: Place (`E`), Select (`V`), Box select (`B`), plus a "modifier" brush mode. Note-type palette: tap / hold / slide / touch / touchhold. Modifier palette: none / break / ex / firework / mine.
- Grid division 1–384 (`settings.gridDivision`), chosen from a sub-menu or typed in a modal.
- Hold placement: long-press 350 ms then drag; tail drag to resize.
- Slide placement: a click always inserts `N-(N+4)[4:1]` (straight line to the opposite button). To change shape you select it → floating menu → **Slide editor modal** (`slideEditorModal.js`, 1,926 lines): pick a shape symbol from `- > < ^ v p q pp qq s z w V`, pick an end key from 1–8 buttons, add segments/branches, set duration, head effect; a mini renderer previews it. It has a correct legality table (`isSlideLegal`).
- Touch groups at one time: **Touch group modal** listing all 33 sensors (C, A1–8, B1–8, D1–8, E1–8) with type/effect/duration.
- Duration: **Note duration modal** that exposes every simai duration syntax (`[8:3]`, `[160#8:3]`, `[160#2]`, `[3##1.5]`, `[3##8:3]`, `[3##160#8:3]`, `[#5.678]`).
- Selection ops: move (drag), copy/paste (internal clipboard grouped by beat), delete, rotate ±45/180, flip V/H (`noteModifier.js`), apply/remove break/ex in bulk.
- Timing tools: "Audio & tempo" modal (`tapBpmModal.js`, 1,920 lines) with audio trimming, BPM/offset auto-detect, multi-BPM "yellow line" segments, tap BPM.
- Text side: CodeMirror-ish editor with autocomplete for `[ ] { } ( ) < >` contexts and slide buttons (`editorAutocomplete.js`), find/replace, a formatter that rewrites fragmented `{}` into minimal divisions using 80,640 ticks/measure (`formatter.js`), a subdivision converter (`subdivision.js`/`subdivisionModal.js`), auto-division (`autoDivision.js`) that creates/merges commas when you click at a time.
- Rebindable keybindings with conflict detection (`core/keybindings.js`).

Why it is clunky (root causes, not cosmetics):
1. **The raw simai text array is the source of truth.** Every visual edit (`visualPlaceNote`, `moveNotesInSimai`, `pasteNotesInSimai`, `transformNotesInSimai`) is regex/string surgery on comma segments, followed by `cleanupSimaiDivisions`, which rewrites the user's `{}` structure behind their back. This is why the module is 2,700 lines of callbacks and why edits are fragile around tags, comments, `/`, `` ` ``, `*` branches.
2. **Slides take 4+ steps and a modal**: place default straight slide → switch to select → open floating menu → modal → pick shape + end → apply. Shape is chosen from a symbol list, not by drawing on the ring.
3. **Mode/layer juggling**: you must switch to the touch layer *and* pick a touch group (A–E) before you can place a touch; tap tools are rejected on the touch lane and vice versa with a toast ("touch lane only touch").
4. **Rejects instead of snapping**: clicks "too far from the beat line" are refused with a toast (`visualEditor.tooFarFromBeat`). 16 toasts in `visualEditor.js` alone act as error handling.
5. **Modal-heavy**: duration, slide shape, touch group, BPM value, division value, subdivision, tempo — all modals. Modals block playback and the preview.
6. **Shortcuts mostly unbound by default**: no keys for note types, divisor, break/ex, rotate/flip (all `defaultShortcut: ''`); play is `Mod+Space`. You can't place a note from the keyboard at all.
7. **Right-click deletes instantly** (no undo hint, no touch equivalent); long-press timing (350 ms) is the only way to make holds on touch.
8. The 9-lane vertical track is narrow and the actual ring preview is a separate view, so you edit in an abstraction and check in another pane.

### 0.2 Visual maimai (manual: visual-maimai-manual.github.io)

- Unity desktop app (2024, CH3COOOHH); mobile build exists. Menus: File (Open audio → auto-imports `maidata.txt`/`pv.mp4` from folder, Save as `maidata.txt` + `chart.json`, Import maidata, Export chart, Export zip → `.adx` for AstroDX, Chart Sharing co-op since 1.3.0, Total note summary, Fullscreen preview / Export video), Edit (undo/redo, select all, copy/cut/paste/delete, mirror L-R/U-D, rotate ±45°, toggle Break, toggle EX, next/previous impossible note), Options (volumes, preferences: tap/touch speed, track arrangement, waveform, beat-line alignment, impossible-note check; BPM calculator by clicking).
- Layout: **Track area (left)** with lanes 8…1 bottom-to-top plus `T`, BPM box beside it, impossible-note markers; **Note Info (centre)**: beat divisor ({1},{2},{4},{8},{16}, triplets listed but *struck through as unsupported*), zoom slider, note palette (Tap, Hold, Slide, Break, EX, Pseudo-each, Fan slide, FESTiVAL slides, "slide after a quarter delay", "allow slide editing"), touch palette (Touch, TouchHold, Firework), note actions; **Preview window** (the real ring) where touches are placed and slide paths are **drawn by dragging**; **Edit chart info** (difficulty, audio shift, metadata).
- Workflow: tap = click lane at divisor column; hold = click start, click end, same lane; slide = click start, click end on track, then drag the route in the preview (route → shape); second slide from same star = click the star again and draw; touch = scroll preview to time, click sensor; touch hold = click start, click end; multiple touches = click-drag.
- Only documented shortcut: `DEL`. Middle-click a star to edit it (only if "Allow slide editing" is enabled). BPM typed by hand.
- Strengths: drawing slides on the real ring; impossible-note checker with next/prev navigation; export to AstroDX zip; video export; co-op.
- Weaknesses: two-click stateful placement; hidden middle-click; options that change semantics ("quarter delay", "FESTiVAL slides") as global toggles; no keyboard workflow; triplets unsupported; taps on the track but touches only on the preview (split mental model); desktop/Unity only.

### 0.3 osu!lazer editor (wiki + `GlobalActionContainer.cs` default bindings)

- Screens: Compose (F1), Design (F2), Timing (F3), Setup (F4), Verify (Ctrl+Shift+A). Bottom bar: summary timeline with timing/bookmark/kiai/break marks, time display, playback rate (25–100%), Test button.
- Compose: tools on number keys (1 = select, 2.. = object types), placement "blueprints" (ghost of what will be placed follows the cursor), zoomable hit-object timeline with waveform, ticks coloured by divisor, drag to move/resize, beat snap divisor control (Shift+1…9 set 1/N, Ctrl+wheel cycles), grid/distance snap toggles (T/Y, hold Shift/Alt to invert temporarily).
- Selection tools: box select, rotate (Ctrl+R) / scale (Ctrl+E) handles, flip H/V (Ctrl+H / Ctrl+J), clone (Ctrl+D = paste one measure after), nudge (J/K by one divisor).
- Navigation: ←/→ seek by snap, ↑/↓ previous/next timing point, Ctrl+←/→ previous/next object, Z start, X play from start, Space/C pause, V end, Alt+←/→ bookmarks, Ctrl+B add bookmark.
- Timing screen: list of timing points, tap-for-BPM (T) with a swinging metronome, waveform comparison per beat to check offset, offset/BPM nudge buttons.
- Test play: F5 from current time; Tab toggles autoplay; Ctrl+P quick pause; F1 quick-exit back to the *initial* time.
- Verify: issue list (problems/warnings) where clicking an issue jumps the editor to it.
- What makes it pleasant: everything is a non-modal panel; one-key tools; a ghost preview before you click; consistent snapping everywhere; instant test play with a way back to where you were; explicit, colour-coded timeline.

### 0.4 Majdata (MajdataEdit + MajdataView)

- Text-first editor (`maidata.txt` syntax) with a waveform timeline at the bottom (wheel/drag to seek, zoom buttons), separate View window that renders the real game screen. Ctrl+click on text seeks to that note; Ctrl+arrow moves the caret *and* the playhead. "Follow play" mode. Mirror L-R / U-D / 180 / ±45 on the selected *text*. BPM tap window. Muri (impossible) check + syntax check with result list. Record mode (intro + AP animation) for video. Autosave + crash recovery. Playback speed up/down with a transient indicator. Sound volumes per SFX, chart info dialog, `&clock_count`.
- Lessons: power users love the text; the click-text-to-seek link is the killer feature; a second window and "send to view" is friction.

---

## (a) Feature list by priority

### Must-have (v1)

| # | Feature | Rationale |
|---|---|---|
| 1 | **Structured chart model** (notes with exact rational beat positions, timing points, tags) with a **lossless simai parser/serializer** that preserves comments and untouched text; formatter only runs on request | Fixes WMCX root cause #1 (string surgery + silent `{}` rewrites). Reuse WMCX's 80,640-tick idea for exact serialization of 1/3, 1/5, 1/7, 1/9. |
| 2 | **Ring view = the real player renderer** at the playhead, with a hit-test overlay for 8 buttons + 33 touch sensors | VM's best idea (edit on the real screen); our player must already be pixel-exact, so editing and preview are the same canvas — no second window (Majdata pitfall). |
| 3 | **Horizontal timeline** with waveform, colour-coded divisor ticks, measure numbers, rows for buttons 1–8, one Touch row, one Timing row (BPM, HS, markers) | lazer timeline; DAW-familiar; wide screens show more time than WMCX/VM's narrow vertical track. |
| 4 | **Ghost preview** under the cursor/finger before placing (type, flags, snapped time, button) | lazer placement blueprints; removes "where will this land?" guesswork; replaces WMCX's reject-toasts. |
| 5 | **Always snap, never reject**: any click snaps to the nearest divisor tick | WMCX refuses clicks with a toast. |
| 6 | **One-gesture placement for every note type** (see §b) incl. **drawn slides with shape recognition** on the ring | VM draws slides; WMCX needs a modal. |
| 7 | **Keyboard placement**: `1`–`8` place the current tool on that button at the playhead | Nobody has it; it is the fastest way to chart. |
| 8 | **Beat snap divisor**: presets {1,2,3,4,6,8,12,16,24,32,48,64} + custom 1–384, incl. triplets/quintuplets; keyboard + wheel | VM can't do triplets; lazer's Shift+N model. |
| 9 | **Timing screen**: timing-point list (BPM, HS, beat position), tap-BPM with metronome, offset nudge, waveform-per-beat comparison, auto BPM/offset detect, "keep beats vs keep times" when changing BPM | lazer Timing; WMCX `tapBpmModal` functionality but as a panel. |
| 10 | **Selection**: click, Shift/Ctrl add, box on timeline, lasso on ring, "select same time / same type / same button"; drag on timeline = move in time, drag around the ring = rotate buttons | lazer + VM/WMCX. |
| 11 | **Transforms**: mirror L-R, mirror U-D, rotate ±45°, 180°; nudge J/K; clone (paste one measure later); change flags in bulk | All references have mirror/rotate; lazer adds nudge/clone. |
| 12 | **Inspector panel** (non-modal) for the selection: type, button/sensor, flags, duration (beats ↔ seconds), slide segments/branches/wait, head style | Replaces all three WMCX modals. |
| 13 | **Code view** (CodeMirror) synced both ways: selecting notes highlights text, clicking text seeks, live diagnostics, autocomplete | Majdata's Ctrl+click-to-seek; WMCX autocomplete. |
| 14 | **Quick input** (`Enter`): type simai at the playhead (`1-5[8:3]`, `B3/C`, `2bx`) | Turns simai fluency into speed; zero-UI fallback for every rare syntax. |
| 15 | **Problems panel** (Verify): syntax errors, impossible (muri) patterns, overlapping notes, illegal slides, notes before 0 / after end; click to jump; next/prev problem keys | VM impossible-note check, Majdata muri/syntax check, lazer Verify. |
| 16 | **Transport**: play/pause, playback rate 25–100% (pitch-preserving), loop region, metronome, hit-sound click, offset preview | lazer bottom bar; Majdata speed control. |
| 17 | **Test play** from the playhead with autoplay toggle and "return to where I started" | lazer F5/Tab/quick-exit. |
| 18 | **Undo/redo** unlimited, every action labelled ("Rotate 6 notes +45°") with a history list | Basic, but must cover timing edits too. |
| 19 | **Difficulty tabs** (`inote_1`…`inote_7`) sharing audio/metadata, copy notes between difficulties | VM difficulty dropdown. |
| 20 | **Autosave** to IndexedDB every change + crash recovery + named snapshots | Majdata autosave-recover. |
| 21 | **Import/Export**: `maidata.txt`, folder/zip (`track.mp3`, `bg`, `pv.mp4`), `.adx`; system-clipboard copy/paste as simai text | VM export zip/.adx; interop with any text editor. |
| 22 | **Touch-first phone layout** (§c) with large targets, no hover/right-click dependency | Requirement; none of the references does this well. |
| 23 | **Rebindable shortcuts** with conflict detection and a cheat-sheet overlay (`?`) | WMCX `keybindings.js` already does conflicts — keep that, ship real defaults. |

### Should-have

| Feature | Rationale |
|---|---|
| **Live record mode**: play at 50–75%, press `1`–`8` / tap ring; presses quantise to divisor, held keys become holds; recorded notes land as a selectable layer you can accept/undo | Fastest rough-draft workflow; StepMania-style; none of the references have it. |
| **Pattern tools**: "fill" a selected time range with a stream along a direction (CW/CCW/zigzag/jack), "convert taps → each pairs mirrored", "spread selection evenly" | lazer-style object manipulation adapted to a ring. |
| Bookmarks with names; density heat strip on the overview bar | lazer bookmarks + summary timeline. |
| Command palette (`Ctrl+K`) for every action, with shortcut hints | Discoverability without menus; ChatGPT-style minimal chrome. |
| Note count summary and per-type counts, max combo, estimated difficulty hints | VM total note summary. |
| HS (`<HS*x>`) speed-change lane with preview | Majdata/maipad HS support. |
| Video export using the player renderer | VM/Majdata/WMCX all have it. |
| Pseudo-each (`` ` ``), star-tap (`$`), headless slides (`?`, `!`) in the inspector | Completeness without polluting the palette. |
| Auto-follow: timeline + ring scroll while playing; "lock playhead centre" option | Majdata follow-play. |

### Later

| Feature | Rationale |
|---|---|
| Real-time co-op editing (CRDT over the structured model) | VM 1.3 chart sharing; structured model makes this feasible. |
| PV / background video sync | VM, Majdata. |
| Extension/plugin API (pattern generators, checkers, auto-charting assistants) | WMCX extension system; lets research tools plug in. |
| Hit-sound/SFX per-note volume mixing | Majdata per-SFX volume. |
| Vertical "falling lanes" timeline option for VM migrants | Familiarity for VM users only if requested. |

---

## (b) Editing model

### b.1 Core principles

1. **Playhead-centric**: the ring always shows the chart at the playhead; placing on the ring places *at the playhead*. The timeline places *at the cursor's snapped time*. Both are first-class.
2. **Tool + flags** are sticky state shown as one chip ("Tap · Break") next to the divisor chip. Flags are toggles that apply to the next placement *and*, if something is selected, to the selection (one key, two meanings, no "modifier brush mode").
3. **No layers**: buttons and touch sensors live together on the ring; the timeline has a Touch row. Clicking a sensor with the Tap tool places a Touch; clicking a button with the Touch tool places a Tap. The tool decides *kind* (tap-like vs hold-like vs slide), the target decides *where*. Never show "wrong lane" errors.
4. **Each** is automatic: notes on the same tick are an each-pair (drawn yellow); pseudo-each is a flag.
5. **Duration defaults** = 1 beat for holds/touch holds, slide wait = 1 beat, slide travel = 1 beat; changed by dragging tails (snapped) or `Shift+J/K`.

### b.2 Mouse

| Note | Ring view (at playhead) | Timeline (at cursor time) |
|---|---|---|
| Tap | Click button | Click in button row |
| Hold | Press on button, drag **outward/along the timeline** or hold the Hold tool and click; tail length = default; adjust by dragging tail in timeline | Press in row and drag right; release = tail (snapped). Plain click = default length |
| Star / Slide | Press on start button, **drag along the path**, release on end button. Recogniser (below) picks the shape; ranked alternatives appear as chips at the end point; scroll wheel or `C` cycles them. Keep dragging past the end button to add a chained segment (`1-4-7`). Alt+drag from an existing star adds a branch (`*`). | Click in row places a star with the last-used slide shape (remembered per start-button offset); slide body is a bar after the head showing wait (hatched) + travel; drag the bar end to change travel, drag the hatch boundary to change wait |
| Touch | Click a sensor (A/B/C/D/E regions, hit areas enlarged) | Click Touch row → small radial picker of 33 sensors opens *at the cursor* (one more click) — or default to last sensor |
| Touch hold | Hold tool on a sensor (C by default): press-drag like hold | Drag in Touch row |
| Break / EX / Firework | Toggle flag chip before placing, or select and press key; Alt+click on a note toggles break (fast fix) | same |
| Delete | Select + `Del`; or with any placement tool, click an existing note of the same kind → selects it (does **not** delete); right-click → context menu (Delete is first item) | same |
| Move | Drag a selected note on the ring to another button = rotate/relocate; drag on timeline = time shift (snapped); Shift-drag constrains | same |

**Slide recogniser**: sample the drag in ring coordinates; compute candidate set = all simai shapes legal for (start, end) (reuse WMCX `isSlideLegal`), plus `V` with each legal turn point; render each candidate's path from the slide tables (WMCX `engine/slidetables.js`) and score with DTW / Fréchet distance against the drag; also consider direction (CW/CCW decides `<`/`>`, `p`/`q`). Show the top 3 as chips with mini path icons. A straight-ish short drag between non-adjacent buttons = `-`; passing through centre = `v`/`s`/`z`; hugging the outer ring = `<`/`>`; a loop around centre = `p`/`q`/`pp`/`qq`; a wide sweep to the opposite side with "fan" gesture (drag with two fingers / hold `W`) = `w`. Legality is enforced *before* scoring, so you can never create an illegal slide.

### b.3 Keyboard (no mouse needed)

- Choose tool: `W` Tap, `E` Hold, `R` Slide, `T` Touch, `Y` Touch hold, `Q` Select.
- Place: `1`–`8` at the playhead on that button with the current tool.
  - Tap: done.
  - Hold: places with default length; `Shift+K` / `Shift+J` lengthen/shorten by one divisor while it stays selected.
  - Slide: after `1`, the editor enters a 1-keystroke "end" state: press the end button digit (e.g. `5`) → most likely shape for that pair is applied (recogniser prior = most common shape in charts for that offset, then your last-used one); `C`/`Shift+C` cycle legal shapes; press another digit to chain; `Enter`/`Esc` commits. So `R 1 5 C` = `1>5` in 4 keys.
  - Touch: `T` then type the sensor name `B3`, `C`, `E8` (2 keys) — commits on the second char (C commits immediately).
- Flags: `B` break, `X` EX, `F` firework, `` ` `` pseudo-each; apply to selection or to the next placement.
- Move through time: `←/→` one divisor, `Shift+←/→` one beat, `PageUp/PageDown` one measure, `Ctrl+←/→` previous/next note, `↑/↓` previous/next timing point, `Home/End`.
- Quick input `Enter`: type any simai fragment for the playhead tick (`1-5[8:3]`, `2b/7x`, `Ch[2:1]`, `(180){16}`); autocomplete as in WMCX; `Enter` commits, `Tab` commits and advances one divisor.

### b.4 Touch (phone/tablet)

- Ring: **tap a button** = place tap (or current tool) at playhead; **press and drag along the ring** = slide (recogniser, chips appear above your thumb); **press, then drag down onto the timeline strip** or tap with Hold tool = hold with default length; **tap a sensor** = touch.
- Timeline strip: **one-finger swipe** = scrub (snaps to divisor with light haptic per tick where `navigator.vibrate` exists); **tap** in a row = place at that time; **long-press** a note = select (enters selection mode; further taps add); **drag** selected = move in time; **pinch** = zoom.
- Two-finger tap anywhere = undo; three-finger tap = redo (Procreate convention) plus visible undo/redo buttons.
- No right-click, no hover, no long-press-only actions without a visible button alternative. Minimum hit target 44 px; touch sensors' hit areas extended to Voronoi cells of the ring so nothing is too small.
- Bottom sheet inspector (half-height, drag to expand) instead of modals.

### b.5 Timing

- **Divisor** is per editor, not per chart. Stored note positions are exact rationals; the serializer chooses `{N}` minimally (WMCX formatter approach) *only for edited regions*, preserving the author's untouched text.
- Divisor chip shows simai notation (`{16}`) and the beat fraction on hover (`1/4 beat`). Presets in a popover; custom field 1–384. Tick colours (lazer-style): measure = bright white, beat = white, {8} = red, {16} = blue, {32} = yellow, triplet family {12,24,48} = purple, {6} = pink, others = grey.
- **BPM changes** = timing points on the Timing row; drag horizontally to move (snapped to the current divisor), double-click/tap to edit value inline. Dialog-free choice when changing a BPM: "Keep notes on beats" (default, notes move in time) vs "Keep notes at times" (re-quantise, flags any note that no longer lands on a tick).
- **Measure grid**: simai has no time signature; display a 4-beat measure grid by default with a display-only "beats per measure" per timing point (for 3/4, 7/8 songs). Measure numbers on the timeline and in the time display (`m12 b3.50`).
- **Offset**: chart `&first` plus audio offset; nudge ±1 ms / ±10 ms with buttons and `,`/`.` (Shift for 10 ms) while in the Timing screen; waveform-per-beat comparison strip (lazer) shows the transient against each beat line.
- **Tap BPM**: `T` in the Timing screen (lazer), with metronome; result offered as a timing point, plus auto-detect (WMCX `bpmDetector.js`) as a suggestion.
- **HS** (`<HS*x>`) points on the Timing row in a different colour; ring preview reflects them.

---

## (c) Layout

Visual language: black (#0d0d0d) background, one surface grey (#171717/#212121), 1 px #2f2f2f dividers, white text, a single accent for selection/playhead, system font, 8 px radius, no gradients, icons only with tooltips, panels collapse to nothing. Chrome should feel like the ChatGPT web app: a thin top bar, content centre, everything else in collapsible side panels.

### c.1 Desktop (≥1200 px)

```
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ◧  Song title — artist      [ BASIC  ADV  EXP  MAS  Re:M ]    Compose Timing Setup Verify │  ⤓ Export  ⋯ │
├──────┬───────────────────────────────────────────────────────┬─────────────────────┤
│ Tools│                                                       │ Inspector           │
│  ⬚ Q │                                                       │  Slide  1 → 5       │
│  ● W │                 ╭───────────────────╮                 │  Shape  [>] [-] [v] │
│  ▬ E │               ╱   8    1    2      ╲                  │  Wait   1 beat      │
│  ★ R │              │ 7               3    │                 │  Travel 3/8  ⇄ sec  │
│  ◆ T │              │       (ring view)    │                 │  Flags  B  EX       │
│  ◈ Y │              │ 6               4    │                 │  Head   ★ ? !       │
│ ──── │               ╲    5               ╱                  ├─────────────────────┤
│  B   │                 ╰───────────────────╯                 │ Problems (2)        │
│  EX  │                                                       │  ⚠ m24 b1 triple    │
│  F   │      Tap·Break  {16}▾  snap●   ⟲ ⟳                    │  ✕ m31 illegal 3s4  │
├──────┴───────────────────────────────────────────────────────┴─────────────────────┤
│ ▁▂▃▅▇▅▃ overview: density + bookmarks + timing marks ─────────────●────────────── │
│ Timing  ▲180          ▲HS1.5                       ▲200                             │
│ ┆m12   ┆    ┆    ┆   ┃m13 ┆    ┆    ┆   ┆m14 ┆                                        │
│ 8 ─────●──────────────┃────────────────────                                        │
│ 7 ──────────▬▬▬▬▬▬────┃────────────────────                                        │
│ …                     ┃                                                            │
│ 1 ──●─────────★▒▒▒▒══─┃──●─────────────────                                        │
│ T ─────────B3─────────┃────Ch▬▬▬▬──────────                                        │
│ ∿∿∿∿∿∿∿∿∿ waveform ∿∿∿∿┃∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿                                        │
├────────────────────────────────────────────────────────────────────────────────────┤
│ ▶  00:42.310  m12 b3.50   BPM 180   ×0.75 ▾   ♩ metronome   ⌖ test play   </> code   │
└────────────────────────────────────────────────────────────────────────────────────┘
```
- `</> code` toggles a code pane that splits the centre (ring left, simai right). Code selection ↔ note selection are linked.
- Left tool rail and right inspector collapse (`[` `]`-style toggles in the top bar) → ring + timeline only.
- Timeline height resizable; playhead fixed at 30% from left while playing, free while paused.
- Timing screen swaps the centre for the timing-point list + metronome + waveform comparison; timeline stays.

### c.2 Phone portrait (≈390×844)

```
┌──────────────────────────────┐
│ ‹  Song · MASTER ▾      ⋯    │ 44 px
├──────────────────────────────┤
│                              │
│          ring view           │ 100vw × 100vw
│     (tap / drag to place)    │
│                              │
├──────────────────────────────┤
│ 0:42.31  m12 b3.5   {16}▾  ▶ │ 40 px transport
│ T ──B3─────────┃────Ch▬▬──── │
│ 8 ─●───────────┃──────────── │ timeline strip
│ …  (compact: 8 thin rows)    │ ~170 px, swipe=scrub,
│ 1 ●────★▒▒══───┃──●───────── │ pinch=zoom
│ ∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿┃∿∿∿∿∿∿∿∿∿∿∿∿ │
├──────────────────────────────┤
│ [⬚][●][▬][★][◆][◈]  [B][EX]  │ 56 px tool row (thumb zone)
│ [⟲]  [⟳]  [⇆ mirror]  [⋯]    │ 48 px actions / opens sheet
└──────────────────────────────┘
  Inspector, problems, timing, code → bottom sheets
```

### c.3 Phone landscape / small tablet

```
┌─────────────────────┬──────────────────────────────────┐
│                     │ ▶ 0:42.31 m12 b3.5 {16}▾ ×0.75   │
│     ring view       ├──────────────────────────────────┤
│   (height × height) │  horizontal timeline (all rows)  │
│                     │                                  │
├─────────────────────┴──────────────────────────────────┤
│ tools · flags · undo/redo · inspector toggle           │
└────────────────────────────────────────────────────────┘
```

### c.4 Embedding modes (affects layout)

`<simai-studio mode="full|editor|player">`: `player` = ring + transport only; `editor` = ring + timeline + tool row, no project/file chrome; `full` = everything above. Layout chooses desktop/phone variant from the component's own width (container queries), not the window, so a 400 px-wide embed on a desktop page gets the phone layout.

---

## (d) Keyboard shortcuts (defaults; all rebindable)

Chosen to avoid keys browsers won't give up (`Ctrl+W/T/N/Tab`, `Ctrl+1…9` tab switching, `F5`/`Ctrl+R` reload, `Alt+←/→` history). `Ctrl` = `⌘` on macOS.

| Area | Key | Action | Source/idea |
|---|---|---|---|
| Playback | `Space` | Play / pause | lazer (WMCX's `Mod+Space` dropped) |
| | `Shift+Space` | Play from where playback last started | lazer X-like |
| | `Home` / `End` | Seek to start / end | lazer Z/V |
| | `Ctrl+↑` / `Ctrl+↓` | Playback rate +/− 25% (with Shift: 5%) | lazer |
| | `L` | Toggle loop over selection / region | DAW |
| | `N` | Metronome on/off | |
| Seek | `←` / `→` | Step one divisor (wheel does the same) | lazer |
| | `Shift+←` / `Shift+→` | Step one beat | |
| | `PageUp` / `PageDown` | Step one measure | |
| | `Ctrl+←` / `Ctrl+→` | Previous / next note | lazer |
| | `↑` / `↓` | Previous / next timing point | lazer |
| | `M` / `Shift+M` | Add / remove bookmark | lazer Ctrl+B |
| | `Alt+↑` / `Alt+↓` | Previous / next bookmark | |
| | `F8` / `Shift+F8` | Next / previous problem | VM next impossible |
| Tools | `Q` `W` `E` `R` `T` `Y` | Select, Tap, Hold, Slide, Touch, Touch hold | lazer tool keys, moved off digits |
| Place | `1`–`8` | Place current tool on button N at playhead | new |
| | `T` then sensor (`C`, `A1`…`E8`) | Place touch at playhead | new |
| | `Enter` | Quick simai input at playhead | Majdata text power |
| Flags | `B` / `X` / `F` / `` ` `` | Break / EX / Firework / pseudo-each (selection or next note) | VM/WMCX toggles |
| Slides | `C` / `Shift+C` | Cycle shape of selected/active slide segment | new |
| Divisor | `Shift+1`…`Shift+9` | {4},{8},{12},{16},{24},{32},{48},{64},{6} | lazer Shift+N |
| | `[` / `]` | Previous / next divisor preset | |
| | `Alt+wheel` | Cycle divisor | lazer Ctrl+wheel (moved: see zoom) |
| Zoom | `Ctrl+wheel`, pinch, `Ctrl+=`/`Ctrl+-` | Timeline zoom (trackpad pinch sends Ctrl+wheel, so zoom must own it) | |
| Edit | `Ctrl+Z` / `Ctrl+Shift+Z` (`Ctrl+Y`) | Undo / redo | |
| | `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | Copy / cut / paste at playhead (system clipboard as simai) | |
| | `Ctrl+D` | Clone selection one measure later | lazer |
| | `Del` / `Backspace` | Delete selection | |
| | `Ctrl+A` / `Esc` | Select all / clear selection, cancel gesture | |
| | `J` / `K` | Nudge selection earlier / later by one divisor | lazer |
| | `Shift+J` / `Shift+K` | Shorten / lengthen duration (hold, touch hold, slide travel) | new |
| | `,` / `.` | Rotate selection −45° / +45° | VM/WMCX |
| | `Shift+H` / `Shift+U` | Mirror left-right / up-down | (avoid `Ctrl+H/J`: browser history/downloads) |
| | `/` | Rotate 180° | |
| | `Ctrl+Shift+F` | Format simai (minimal divisions) | WMCX formatter |
| Views | `Alt+1`…`Alt+4` | Compose / Timing / Setup / Verify | lazer F1–F4 remapped |
| | `Ctrl+`` ` `` | Toggle code pane | Majdata |
| | `Ctrl+K` | Command palette | |
| | `?` | Shortcut cheat-sheet | |
| Test | `Ctrl+Enter` | Test play from playhead | lazer F5 (F5 reloads the page) |
| | `Tab` (in test) | Toggle autoplay | lazer |
| | `Esc` (in test) | Exit and return to the start time | lazer quick-exit |
| Timing screen | `T` | Tap BPM | lazer |
| | `,` / `.` *(Timing screen only)* | Offset −/+1 ms (Shift: 10 ms) | lazer timing nudges |
| File | `Ctrl+S` / `Ctrl+O` / `Ctrl+E` | Save (project/IndexedDB + download if asked) / open / export | |

Shortcuts are context-scoped (Compose vs Timing vs Test vs text focus): when the code pane has focus, only `Ctrl+…` editor shortcuts and `Esc` (return focus) are active, so typing simai never places notes.

---

## (e) Pitfalls to avoid

1. **Text as the model** (WMCX): never mutate simai strings to edit; edit the model, re-serialize locally, keep untouched text byte-identical. Never auto-reformat `{}` without the user asking.
2. **Modals for routine edits** (WMCX duration/slide/touch-group/BPM/division modals): use the inspector, inline popovers and drag handles; playback and preview must keep running.
3. **Default straight slide + "edit later"** (WMCX): the shape must be chosen in the placement gesture.
4. **Layers and groups before you can place** (WMCX note/touch/bpm layers, touch group A–E): the target under the pointer decides; no mode switches for location.
5. **Rejecting input with toasts** ("too far from beat", "touch lane only touch"): snap or coerce, show the ghost, never refuse silently or noisily.
6. **Unbound default shortcuts** (WMCX ships most actions with `''`) and **no keyboard shortcuts at all** (VM only `DEL`): ship a complete default map and a `?` sheet.
7. **Hidden interactions** (VM middle-click to edit a star, only when an option is on; WMCX right-click instant delete): every action must be visible in a menu/inspector, and right-click opens a menu rather than deleting.
8. **Two-click stateful placement** (VM hold/slide start click then end click; easy to lose state when scrolling): use press-drag-release; if two-step is ever needed, show the pending state with an obvious cancel.
9. **Global toggles that change semantics** (VM "slide after a quarter delay", "FESTiVAL slides"): make wait time and chaining per-note properties in the inspector with sensible defaults.
10. **Incomplete rhythm support** (VM: triplets struck out as unsupported): exact rational positions; any divisor 1–384, mixed in one chart.
11. **Split editing surfaces** (VM taps on track but touches only in preview; Majdata separate View window with "send to view"): one window, ring and timeline both accept every note type.
12. **Browser-reserved keys** (lazer's F5 test play, Ctrl+H/J flip, Alt+←/→ bookmarks would reload or navigate the page): remapped above; register keyboard listeners on the component, not `window`, when embedded, so the host page keeps its shortcuts.
13. **Ctrl+wheel conflict**: trackpad pinch arrives as Ctrl+wheel; giving it to divisor (lazer) breaks pinch zoom on laptops.
14. **Hover/right-click-only UI and 350 ms long-press as the only hold gesture** (WMCX): every gesture needs a visible button alternative on touch; 44 px minimum targets.
15. **Wrong mirror semantics** (VM's own manual gives two different results for up-down flip): define mirror maps in one tested table (L-R: n ↦ 9−n; U-D: n ↦ (12−n) mod 8 +1, i.e. 1↔4, 2↔3, 5↔8, 6↔7; rotation direction flips, so `<`/`>` must be recomputed from the start button rather than blindly swapped, while `p`↔`q`, `pp`↔`qq`, `s`↔`z` swap; touch sensors A/B/D/E use the same index maps) and show a preview before applying.
16. **Losing your place after test play** (common in all but lazer): test play must return to the initial time and selection.
17. **Silent data loss**: autosave every change, warn on unsupported syntax instead of dropping it, keep a raw passthrough for unknown tags/commands.
18. **Mega-files of callbacks** (WMCX's 2,700-line `visualEditor.js`, 4,000+ line renderer): split model / commands (undoable) / views / input; every edit is a command object, which is what makes undo labels, co-op and the embedding API cheap.
19. **Non-standard extensions as first-class** (WMCX exposes `mine` next to break/ex): keep engine-specific syntax (mine, Majdata-only leniencies) behind an "extensions" toggle and flag them in Verify, since they may not run in other players (Majdata README notes its lenient syntax breaks elsewhere).

---

## Sources

- web-mai-chart-x code: `/tmp/refs/wmcx/Scripts/features/visualEditor.js`, `renderer.js` (`SimaiVisualEditor`), `main.js`, `core/keybindings.js`, `modals/slideEditorModal.js`, `modals/touchGroupModal.js`, `modals/noteDurationModal.js`, `modals/tapBpmModal.js`, `features/subdivision.js`, `features/autoDivision.js`, `features/formatter.js`, `features/editorAutocomplete.js`, `engine/slidetables.js`.
- Visual maimai manual: https://visual-maimai-manual.github.io/en/intro/what-is-vm.html, https://visual-maimai-manual.github.io/en/guide/gui.html, https://visual-maimai-manual.github.io/en/guide/make-charts.html, https://visual-maimai-manual.github.io/guide/gui.html
- osu! wiki: https://osu.ppy.sh/wiki/en/Client/Beatmap_editor, https://osu.ppy.sh/wiki/en/Client/Beatmap_editor/Timelines, https://osu.ppy.sh/wiki/en/Client/Keyboard_shortcuts ; lazer default bindings: `osu.Game/Input/Bindings/GlobalActionContainer.cs` in github.com/ppy/osu ; timing UI PR https://github.com/ppy/osu/pull/18339
- Majdata: github.com/LingFeng-bbben/MajdataView README and wiki "快速入门"; MajdataEdit `MainWindow.xaml.cs`.
