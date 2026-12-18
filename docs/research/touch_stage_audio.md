# Touch, Touch-Hold, Stage, Scoring and Audio — MajdataPlay-exact spec for a TS Canvas2D renderer

Authority: **MajdataPlay** (Unity C#). Secondary: MajdataView (MV), web-mai-chart-x (wmcx).
All citations are read-only references:

- `MP:` = `/tmp/refs/mplay/Assets/` (Scripts under `MP:Scripts/...`, prefabs `MP:Prefabs/...`, anims `MP:Animation/...`, skin `MP:StreamingAssets/Skins/default/...`, SFX `MP:StreamingAssets/SFX/...`)
- `MV:` = `/tmp/refs/mview/Assets/`
- `WX:` = `/tmp/refs/wmcx/Scripts/`

Common short paths: `Game/` = `MP:Scripts/Scenes/Game/`, `NB/` = `Game/NoteBehaviours/`, `ED/` = `Game/EffectDisplayers/`.

---

## 0. Coordinate system, units, frame conventions

### 0.1 Unity world units (original)
- Sprites are imported at **100 px = 1 world unit (u)**, pivot at the sprite centre. Skin sprites: `CustomSkin.cs:1256` (`pixelsPerUnit = 100f * packedScale`, packedScale = 1 for an un-packed skin). Built-in effect sprites: `.meta` `spritePixelsToUnits: 100` (e.g. `MP:Sprites/Game/EffectSprites/Hex.png.meta`). In `SpriteDrawMode.Simple` the `m_Size` field written in prefabs is ignored; the native pixel size / 100 is what renders.
- **Judge ring radius = 4.8 u.** (Tap positions use `GetTapPosition(i, 4.8f)`, `Game/NoteControllers/NoteEffectPool.cs:183`.)
- Origin = centre of the play circle, **+y up**, angles in Unity are CCW-positive about +z (a positive Euler z rotates CCW on screen).
- Frame length `FRAME_LENGTH = 1/60 s` (all "f" values below are 60 fps frames).
- Main camera: orthographic size 9.6, y = 4.2 (`MP:Prefabs/Main Camera.prefab`); the canvas is 1080×1920 portrait. The play area (Main_Display) is the bottom **1080×1080** square whose centre is world (0,0). So **1 u = 100 screen px of the 1080 reference**, ring radius = 480 px, square half-width 540 px.

### 0.2 Normalized units (use these in the TS renderer)
`N = world / 4.8`. Ring radius = 1. The 1080² square spans x,y ∈ [−1.125, 1.125]. Pixel → N: `N = px / 480`.

```ts
const U = 1 / 4.8;                    // world unit -> normalized
const SQUARE_HALF = 1.125;            // 540 px / 480
// Canvas mapping (y down): 
function toCanvas(nx: number, ny: number, cx: number, cy: number, R: number) {
  return [cx + nx * R, cy - ny * R];  // R = ring radius in canvas px
}
// Rotation: a Unity CCW angle a (radians) becomes ctx.rotate(-a) in canvas.
```

### 0.3 Animation-clip convention used below
Unity `.anim` keys are listed as `frame:value` at 60 fps. Unity evaluates them as Hermite curves with the stored tangents; for the clips quoted here the keys are 2–3 per channel and the visual difference from **linear interpolation** is small, so linear is the recommended reproduction (flagged as an approximation). Before the first key the first value holds; after the last key the last value holds. Boolean/sprite channels (`m_Enabled`, `m_Sprite`) are step functions.

All effect animators are advanced with `MajTimeline.DeltaTime` (chart time, scaled by playback speed) in `OnLateUpdate`, and the trigger is applied on the next LateUpdate after `Play()` (e.g. `ED/JudgeTextDisplayer.cs:117-140`, `ED/FireworkDisplayer.cs:39-64`). Shader time (`_Time`) is **wall-clock** (`Time.time`, `MP:Plugins/MajdataPlay/Rendering/RenderPipelines/MajRenderPipeline/Runtime/MajCameraRenderer.cs:1002-1015`, `_Time = (t/20, t, 2t, 3t)`).

---

## 1. Sensor positions (33 areas)

Source: `Game/Utils/NoteHelper.cs:143-184` (`GetTouchAreaPosition`), `:199` (`GetTouchAreaDistance`), enum `MP:Scripts/IO/Base/Enums/SensorArea.cs` (order A1..A8 = 0–7, B1..B8 = 8–15, C = 16, D1..D8 = 17–24, E1..E8 = 25–32).

| Group | Distance (u) | Normalized | Angle of index i (1..8), radians, CCW from +x |
|---|---|---|---|
| A | 4.0 | 0.833333 | `5π/8 − i·π/4` (A1 = 67.5°, then clockwise every 45°) |
| B | 2.2 | 0.458333 | same as A |
| C | 0 | 0 | — (0,0) |
| D | 4.1 | 0.854167 | `6π/8 − i·π/4` (D1 = 90°, top; clockwise) |
| E | 3.1 | 0.645833 | same as D |

`pos = (cos θ, sin θ) · distance`.

Precomputed (normalized, y up):

```
A1( 0.31890, 0.76990) A2( 0.76990, 0.31890) A3( 0.76990,-0.31890) A4( 0.31890,-0.76990)
A5(-0.31890,-0.76990) A6(-0.76990,-0.31890) A7(-0.76990, 0.31890) A8(-0.31890, 0.76990)
B1( 0.17540, 0.42344) B2( 0.42344, 0.17540) B3( 0.42344,-0.17540) B4( 0.17540,-0.42344)
B5(-0.17540,-0.42344) B6(-0.42344,-0.17540) B7(-0.42344, 0.17540) B8(-0.17540, 0.42344)
C ( 0, 0)
D1( 0.00000, 0.85417) D2( 0.60399, 0.60399) D3( 0.85417, 0.00000) D4( 0.60399,-0.60399)
D5( 0.00000,-0.85417) D6(-0.60399,-0.60399) D7(-0.85417, 0.00000) D8(-0.60399, 0.60399)
E1( 0.00000, 0.64583) E2( 0.45667, 0.45667) E3( 0.64583, 0.00000) E4( 0.45667,-0.45667)
E5( 0.00000,-0.64583) E6(-0.45667,-0.45667) E7(-0.64583, 0.00000) E8(-0.45667, 0.45667)
```

```ts
type Group = 'A'|'B'|'C'|'D'|'E';
const DIST: Record<Group, number> = { A: 4.0/4.8, B: 2.2/4.8, C: 0, D: 4.1/4.8, E: 3.1/4.8 };
function sensorPos(g: Group, i: number /*1..8*/): [number, number] {
  if (g === 'C') return [0, 0];
  const base = (g === 'A' || g === 'B') ? 5 * Math.PI / 8 : 6 * Math.PI / 8;
  const a = base - i * Math.PI / 4;
  return [Math.cos(a) * DIST[g], Math.sin(a) * DIST[g]];
}
```

### 1.1 "Outward" rotation used by touch effects and judge text
`NoteHelper.GetTouchRoation` (`NoteHelper.cs:215-223`): `d = −pos; deg = 180 + atan2(d.x, d.y)·(180/π); rotZ = −deg`; C returns 0.
Effect: the object's **local +y axis points outward** (from the centre through the sensor). For C local +y = screen up.

```ts
// Unity CCW angle so that local +y points outward:
function outwardRot(x: number, y: number, isC: boolean): number {
  if (isC) return 0;
  const theta = Math.atan2(y, x);   // outward direction
  return theta - Math.PI / 2;       // Unity CCW angle
}
// Canvas: ctx.rotate(-(theta - PI/2)) == ctx.rotate(PI/2 - theta)
```
Result: text at bottom sensors is upside-down (its top faces the rim), exactly as in maimai.

**wmcx** (`WX:core/chartGeometry.js:118-150`): ring radius `innerCirleBase = 100·0.889/2 = 44.45`; distances A 0.833, B 0.458, D 0.854, E 0.645 (MajdataPlay 0.64583, 0.13% smaller); angles identical (canvas y-down, `(i−1.5)·π/4` for A/B, `(i−2)·π/4` for D/E). Use MajdataPlay values.

---

## 2. Touch note (TouchDrop)

Source: `NB/TouchDrop.cs`; constants `NB/NoteDrop.cs:181-208`; prefab `MP:Prefabs/Game/Touch.prefab`.

### 2.1 Speed and timing
- `Speed = TouchSpeed × |HSpeed|` (per-note `HSpeed` from the chart, default 1) — `Game/.../NoteLoader.cs:736`. Default `TouchSpeed = 7.5` (`MP:Scripts/Misc/Settings/Defaults/SettingDefaults.Game.cs:10`).
- Durations (`NB/TouchDrop.cs:138-140`; identical for touch-hold at `NB/TouchHoldDrop.cs:165`; MV `MV:Scripts/Notes/TouchDrop.cs:42-44`):

```ts
const whole   = 3.209385682 * Math.pow(speed, -0.9549621752); // s
const move    = 0.8 * whole;
const display = 0.2 * whole;
```

| TouchSpeed | whole (s) | move | display(fade-in) |
|---|---|---|---|
| 5 | 0.6901 | 0.5521 | 0.1380 |
| 6 | 0.5799 | 0.4639 | 0.1160 |
| 7 | 0.5005 | 0.4004 | 0.1001 |
| **7.5 (default)** | **0.4686** | **0.3749** | **0.0937** |
| 8 | 0.4406 | 0.3524 | 0.0881 |
| 10 | 0.3560 | 0.2848 | 0.0712 |

- Arrive time = judge time (`TOUCH_DISPLAY_OFFSET_SEC = 0`). Pool spawn time is `min(t − whole, t − 0.15)` (NoteLoader); irrelevant for drawing because nothing is visible before `−whole`.

### 2.2 Parts and sprites (default skin, `MP:StreamingAssets/Skins/default/TouchSkins/`)

| Part | Sprite | px | world u | normalized |
|---|---|---|---|---|
| fan ×4 | `touch.png` | 112×82 | 1.12×0.82 | 0.23333×0.17083 |
| centre point | `touch_point.png` | 43×43 | 0.43 | 0.08958 |
| just border | `touch_just.png` | 128×128 | 1.28 | 0.26667 |
| multi-touch border | `touch_border_2.png`, `touch_border_3.png` (+`_each`, `touch_break_border_*`) | 228×228 | 2.28 | 0.475 |

All parts are multiplied by `TouchScale` (default 1; `SettingDefaults.Display.cs:24`).

Fan sprite shape: an isoceles "arrow/triangle" whose **apex is at the top of the image** (opaque from row ≈22 of 82, widening to the base at row ≈78). In the prefab each fan is rotated so the apex points **toward the note centre**:

| child | prefab pos (u) | rot Z | role (`_fanTransforms`) |
|---|---|---|---|
| TouchPart_3 | (−0.02, 0.225) | 180° | index 0 = **top** |
| TouchPart_2 | (0.205, −0.009) | +90° | index 1 = **right** |
| TouchPart_1 | (−0.024, −0.224) | 0° | index 2 = **bottom** |
| TouchPart_4 | (−0.24, 0) | −90° | index 3 = **left** |

(`NB/TouchDrop.cs:66-74`, `Touch.prefab`.) Prefab positions are overwritten every frame by `SetFansPosition`.

Skin selection (`NB/TouchDrop.cs:193-230`):

| Case | fans | point | fan material |
|---|---|---|---|
| mine+break | `touch_break_mine.png` | `touch_break_point_mine.png` | Break |
| mine | `touch_mine.png` | `touch_point_mine.png` | Default |
| break | `touch_break.png` | `touch_break_point.png` | Break |
| each | `touch_each.png` | `touch_point_each.png` | Default |
| normal | `touch.png` | `touch_point.png` | Default |

Just border is always `touch_just.png`. (Mine sprites are not in the default skin folder; the skin loader falls back to built-ins — out of scope.)

### 2.3 Fan placement

`SetFansPosition` (`NB/TouchDrop.cs:501-509`):
```
pos_i = (0.226 + d) · (sin(i·π/2), cos(i·π/2))   // i=0 top, 1 right, 2 bottom, 3 left   (world u)
```
Normalized: centre of each fan sprite at `(0.226 + d)/4.8 = 0.047083 + d/4.8` from the note centre along its axis; d ∈ [0, 0.30] u → [0, 0.0625] N.

### 2.4 State machine (per frame; `timing = now − arriveTime`, negative before arrival) — `NB/TouchDrop.cs:376-433`

```ts
const START_D = 0.30;            // TouchFanStartDistance, NoteDrop.cs:207
const FADE_RATIO = 0.30 / 0.4;   // TouchFadeInRatio = 0.75, NoteDrop.cs:208

function touchVisual(timing: number, whole: number, move: number, display: number) {
  if (-timing >= whole) return null;                      // Inited: not visible
  let alpha = 1, d = START_D, justVisible = false;
  if (-timing >= move) {                                  // Scaling (fade-in), fans stay at d=0.30
    alpha = clamp((whole + timing) / display, 0, 1);
    d = START_D;                                          // set at init: TouchDrop.cs:92/149
  } else if (timing < 0) {                                // Running (converge)
    const pow = -Math.exp(8 * (timing * 0.43 / move) - 0.85) + 0.42;
    d = clamp(pow * FADE_RATIO, 0, START_D);
    if (Number.isNaN(d)) d = 0;
  } else {                                                // Arrived
    d = clamp((-Math.exp(-0.85) + 0.42) * FADE_RATIO, 0, START_D); // == 0
    justVisible = true;                                   // touch_just enabled
  }
  return { fanAlpha: alpha, d, pointVisible: true, justVisible };
}
```
- Point and fans are enabled at the Inited→Scaling transition; only **fan** alpha is animated (the point is fully opaque from the first frame; `SetFansColor` only touches the 4 fans).
- d profile (independent of speed, as a function of `timing/move`):

| timing/move | −1 | −0.75 | −0.5 | −0.25 | −0.1 | −0.05 | −0.02 | ≥ −0.0051 |
|---|---|---|---|---|---|---|---|---|
| d (u) | 0.3000 | 0.2907 | 0.2576 | 0.1794 | 0.0877 | 0.0451 | 0.0158 | 0 |

- The note stays in Arrived (fans touching, `touch_just` visible) until it is judged; then it disappears instantly (no fade).

**MV deviation** (`MV:Scripts/Notes/TouchDrop.cs:196-238`): uses `0.4` instead of `0.43`, clamps d to [0, 0.4] without the 0.75 ratio (max offset 0.40 u, i.e. 33% wider start), computes d during the fade-in too, and shows the just effect from `timing > −0.02`. MajdataPlay is the target.

### 2.5 Draw (Canvas2D)

```ts
function drawTouch(ctx, n: TouchNote, now: number, R: number) {
  const v = touchVisual(now - n.time, whole, move, display); if (!v) return;
  const [x, y] = sensorPos(n.group, n.index);
  const s = touchScale * U;                // world->N
  ctx.save(); ctx.translate(cx + x*R, cy - y*R);
  // draw order (Unity z, more negative = in front): fans/point/just at z≈-6; just border on top of fans
  // 1. multi-touch border (see 2.6) – drawn by the per-sensor border object, behind the note
  // 2. fans
  ctx.globalAlpha = v.fanAlpha;
  const off = (0.226 + v.d) * s;
  for (let i = 0; i < 4; i++) {
    ctx.save();
    const a = i * Math.PI / 2;                      // 0 top,1 right,2 bottom,3 left
    ctx.translate(Math.sin(a) * off * R, -Math.cos(a) * off * R);
    ctx.rotate(a + Math.PI);                        // apex (image top) toward centre
    drawCentered(ctx, fanImg, 1.12 * s * R, 0.82 * s * R);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  drawCentered(ctx, pointImg, 0.43*s*R, 0.43*s*R);
  if (v.justVisible) drawCentered(ctx, justImg, 1.28*s*R, 1.28*s*R);
  ctx.restore();
}
```
(Rotation check: the top fan needs the image upside-down = π; the right fan needs the image top pointing left = canvas rotate(3π/2) = −π/2, i.e. `a+π` with a = π/2. OK.)

Break fans use the Break material (2.8).

### 2.6 Multi-touch border ("2"/"3" brackets) — `Game/.../TouchBorder.cs:26-130`, `MultTouchHandler.cs:44-52`, prefab `MP:Prefabs/Game/Touch_EachBorder.prefab`
- One border object per sensor (33), at the sensor position, scaled by `TouchScale`; two renderers "Two" and "Three" (sprites 2.28 u = 0.475 N), drawn behind/around notes.
- A touch or touch-hold **registers** when it becomes visible (Inited→Scaling) and **unregisters** when it ends (judged). The per-sensor queue is FIFO.
- `queue.length < 2` → nothing drawn. Else "Two" = sprite chosen by **queue[1]** (break → `touch_break_border_2`, each → `touch_border_2_each`, else `touch_border_2`); if `queue.length > 2`, "Three" = by **queue[2]** (`*_3*`). Both are drawn at full alpha, unrotated, centred on the sensor.

**wmcx** (`WX:render/simaiRenderer.js:5650-5660`): draws border by count but sized `2.65·0.7·noteBaseSize` = 0.459 N (MajdataPlay 0.475) and picks the sprite by the drawn note, not queue[1]/queue[2].

### 2.7 Judging (needed for autoplay/score/effects)
Windows (`NB/NoteDrop.cs:189-195`, frames): fast side: hit earlier than −9f is ignored; within 9f early → Perfect. Late diff ≤9 Perfect, ≤10.5 LatePerfect2nd, ≤12 LatePerfect3rd, ≤13 LateGreat, ≤14 LateGreat2nd, ≤15 LateGreat3rd, ≤18 LateGood, > 18f → Miss (TooLateCheck, `NB/TouchDrop.cs:233`). Touch groups: if `GroupInfo.Percent > 0.5` the note copies the group result.

**Autoplay** (`NB/NoteDrop.cs:284-311`, `NB/TouchDrop.cs:316-330`): on the first frame with `now − arriveTime ≥ −0.016667`, grade = `AutoplayGrade` (default `Perfect`, `GamePlayManager.cs:83`), `Diff = 0` for Perfect (+1 late grades, −1 fast grades), then `End()` immediately in the same frame. Because judging runs in PreUpdate before the visual OnUpdate, **in autoplay the touch normally vanishes up to one frame before arrival and the `touch_just` border is never shown** (frame-rate dependent). Reproduce: end the note on the first rendered frame with `now ≥ t − 1/60`.

### 2.8 Break material (break touches, break touch-hold fans) — `MP:Rendering/Materials/BreakMaterial.mat`, shader `MP:Rendering/Shaders/BrightnessAdjustAnimate.shader:61-83`
Per pixel (premultiplied by vertex colour):
```ts
const T = wallClockSeconds;            // _Time.x = T/20 -> frames = (T/20)/0.0008 = 62.5*T
const s = Math.sin(62.5 * T * 0.2);    // = sin(12.5*T), period 0.5027 s
const brightness = 0.95 + Math.max(s * 0.65, 0);
const contrast   = 1 + Math.min(-s * 0.55, 0);
// rgb' = lerp(0.5, rgb*brightness, contrast); alpha unchanged
```
Canvas approximation: draw the sprite, then for `s>0` draw it again with `globalCompositeOperation='lighter'` and alpha `(brightness−1)` and accept the slight contrast difference, or pre-render a small set (e.g. 16 phases) of tinted bitmaps with an offscreen pixel loop (exact).

**wmcx** uses `1 + (1 + sin(4π·t))·0.25` brightness (period 0.5 s, chart time, no contrast term) — different curve.

### 2.9 Judge-time effects for a touch — order inside `End()` (`NB/TouchDrop.cs:161-190`)
1. unregister border; 2. if hanabi (firework flag `h` in simai) and result is not Miss/TooFast: `PlayFireworkEffect(note position)`; 3. `PlayJudgeSFX`; 4. `PlayTouchJudgeResult(result, sensor)` (touch judge effect + judge text); 5. `ObjectCounter.ReportResult`.

#### 2.9.1 Touch judge effect (`MP:Prefabs/Game/Effects/TouchJudgeEffect.prefab`, controller `MP:Animation/NoteEffects/JudgeEffectAnims/TouchEffect.controller`, clips `MP:Animation/TouchEffects/touch{Perfect,Great,Good}.anim`, displayer `ED/TouchJudgeEffectDisplayer.cs:27,65-100`)
- One effect object per sensor (`NoteEffectPool.cs:157-170`). The parent `TouchEffect` is rotated by `outwardRot` (`ED/TouchEffectDisplayer.cs:35-56`); the judge effect sits at local `(0, distance)` = the sensor position.
- Played for every non-Miss, non-mine grade: Good grades → "good", Great grades → "great", Perfect grades (incl. 2nd/3rd) → "perfect". Length 19f (clip) / 20f (displayer). Restarting on the same sensor resets it.
- Hierarchy (all positions in world u, local to the effect centre; the whole thing is rotated by `outwardRot`):
  - `TouchCircle`: `TouchEff.png` 512 px (5.12 u), a filled circle whose alpha is a radial ramp (transparent centre → opaque rim; soft edge). Scale **0.1 → 0.3 (10f) → 0.35 (19f)** ⇒ diameter 0.512 → 1.536 → 1.792 u (N: 0.1067 → 0.32 → 0.3733).
  - `InnerStar` group (scale **1 → 1.5** over 0–19f): four `TouchEffparts_02.png` (solid 4-point star, 104 px = 1.04 u) at local scale 0.17252 (0.1794 u = 0.0374 N) at (0, ±0.246) and (±0.246, 0) u (N 0.05125).
  - `OuterStar1` group (scale **0 → 1.2** over 0–19f): four `TouchEffparts_02` at scale 0.31461 (0.3272 u = 0.0682 N) at (±0.254, ±0.256) u, each rotated −45°; plus child `OuterStar2` (scale 1, inherits OuterStar1) with four `TouchEffparts_01.png` (4-point star with a dark/transparent radial centre) at scale 0.31461 at (0, ±0.359), (±0.359, 0) u (N 0.0748), unrotated.
  - Draw order: circle (z −6.4) behind the stars (z −6.8). Material DefaultSprite (normal alpha blend).
- Colour + alpha (all 13 sprites; alpha **1 → 0 linearly over 0–19f**):

| grade | TouchCircle RGB | star RGB |
|---|---|---|
| perfect | (1, 0.99439, 0.46698) | (1, 0.90005, 0.46667) |
| great | (1, 0.67453, 0.88292) | same |
| good | (0.36792, 1, 0.40541) | same |

  Sprites are white; multiply (tint) them by the RGB.

```ts
function touchJudgeEffect(ctx, f /*frames since play*/, grade, sensor) {
  if (f > 19) return;
  const k = f / 19, a = 1 - k;
  const circleScale = f <= 10 ? lerp(0.1, 0.3, f/10) : lerp(0.3, 0.35, (f-10)/9);
  const inner = lerp(1, 1.5, k), outer = lerp(0, 1.2, k);
  // in local frame rotated by outwardRot, origin at sensor, units = world u * U * R
  drawTinted(TouchEff, 0,0, 5.12*circleScale, circleRGB, a);
  for (const [px,py] of [[0,.246],[0,-.246],[.246,0],[-.246,0]])
    drawTinted(parts02, px*inner, py*inner, 1.04*0.17252*inner, starRGB, a);
  for (const [px,py] of [[.254,.256],[.254,-.256],[-.254,-.256],[-.254,.256]])
    drawTinted(parts02, px*outer, py*outer, 1.04*0.31461*outer, starRGB, a, /*rotUnityDeg*/ -45);
  for (const [px,py] of [[0,.359],[0,-.359],[-.359,0],[.359,0]])
    drawTinted(parts01, px*outer, py*outer, 1.04*0.31461*outer, starRGB, a);
}
```
**wmcx** (`WX:render/simaiRenderer.js:2433-...`, `queueTouchEffect` 1654): procedural orb + 8 rays, 0.25 s, additive (`'lighter'`), judge colours; not the MajdataPlay sprite effect.

#### 2.9.2 Touch judge text + fast/late (`ED/TouchEffectDisplayer.cs:35-160`, `ED/JudgeTextDisplayer.cs`, `ED/FastLateDisplayer.cs`, prefabs `JudgeText.prefab`, `FastLateText.prefab`, `TouchEffect.prefab`)
- In the TouchEffect prefab the JudgeText/FastLate roots have rotation 0 and their `JudgeObject` child at y = 0 (prefab overrides), so the sprite sits exactly at the displayer position.
- Positions along the outward axis (local +y), `ratio = InnerJudgeDistance` (default 1, `SettingDefaults.Judge.cs:45`):
  - `textDistance = distance − 0.66·(2 − ratio)` → default `distance − 0.66` u
  - `fastLateDistance = textDistance − 0.56`
  - fast/late displayer **A** at fastLateDistance (used when the judge text is shown), **B** at textDistance (used when the judge text is suppressed by the display setting).
  - If `InnerJudgeDistance == 0` no text at all (`_isEnabled`).

| group | judge text centre (N, along outward axis) | fast/late A (N) |
|---|---|---|
| A | (4.0−0.66)/4.8 = 0.69583 | 0.57917 |
| B | 0.32083 | 0.20417 |
| D | 0.71667 | 0.60000 |
| E | 0.50833 | 0.39167 |
| C | −0.13750 (below centre, upright) | −0.25417 |

- Text rotation = `outwardRot` (text up = outward).
- Sprite (default skin `JudgeTextSkins/`): `judge_text_{perfect,great,good,miss,cPerfect}.png` 223×82 px (0.46458×0.17083 N); break-score sprites `judge_text_break_{1000,1250,1500,2000,2500,2550}.png` 250×120 (0.52083×0.25 N), `judge_text_break_2600.png` and `_2600_shine.png` 250×160 (0.52083×0.33333 N), `judge_text_break_0.png` 223×82; `fast.png`/`late.png` 223×82.
- Which text (`ED/JudgeTextDisplayer.cs:117-245`), defaults `DisplayBreakScore = true`, `DisplayCriticalPerfect = false` (`SettingDefaults.Judge.cs:25-27`):
  - non-break (or break with DisplayBreakScore off): Good→`good`, Great*→`great`, Perfect2nd/3rd→`perfect`, Perfect→`perfect` (or `cPerfect` if DisplayCriticalPerfect), Miss/TooFast→`miss`.
  - break with DisplayBreakScore: Good→`break_1000`, Great3rd→`1250`, Great2nd→`1500`, Great→`2000`, Perfect3rd→`2500`, Perfect2nd→`2550`, Perfect→`2600`, Miss→`break_0`.
  - Break overlay sprite ("shine", `JudgeCPBreak` renderer, ShineMaterial = ColorAdjust brightness 1.3, contrast 0.79, saturation 1): `judge_text_break_2600_shine` if DisplayBreakScore else `judge_text_perfect_break` (or `cPerfect_break` with CP on) — `JudgeTextDisplayer.cs:64-87`.
  - "Class C" combined fast/late text sprites (`*_fast.png`, `*_late.png`) are not in the default skin; ignore.
- Visibility filter `CheckJudgeDisplaySetting` (`Game/NoteControllers/NoteEffectManager.cs:167-182`), grade enum value v (Miss=0 … Perfect=7 … TooFast=14, `Game/Misc/Notes/Enums/JudgeGrade.cs`): All → true; BelowCP → v≠7; BelowP → |7−v|>2; BelowGR → |7−v|>5; MissOnly → miss/toofast. Touches use `TouchJudgeType` (default All), break touches `BreakJudgeType` (default All). Mines show text only on Miss/TooFast.
- Fast/late shown only if `FastLateType` (default **Disable**) passes, and never for Diff == 0, Miss or TooFast (`ED/FastLateDisplayer.cs:88-106`). So by default no FAST/LATE text.
- Animations (controller `JudgeEffect.controller`; text clip length 21f in code):
  - **"perfect"** trigger (every non-break-Perfect case, including Miss text): `JudgePerfect.anim` — JudgeObject scale **1.2 → 1.0 over 0–4f**; colour alpha **1 until 10f, → 0 at 16f**; shine renderer disabled.
  - **"break"** trigger (break AND grade == Perfect): `JudgeBreak.anim` — same scale and alpha on both renderers, plus the shine renderer **blinks**: enabled on frames [2,4), [6,8), [10,12), [14,16), off otherwise.
  - FastLate uses the same controller: "perfect" for non-break, "break" for break (it has no shine renderer).

```ts
function judgeTextAnim(f: number) {           // f = frames since play
  const scale = f < 4 ? lerp(1.2, 1.0, f/4) : 1;
  const alpha = f <= 10 ? 1 : f >= 16 ? 0 : 1 - (f - 10) / 6;
  const shineOn = Math.floor(f / 2) % 2 === 1 && f < 16;   // break-perfect only
  return { scale, alpha, shineOn };
}
```

### 2.10 Hanabi (firework) — `ED/FireworkDisplayer.cs`, prefab `MP:Prefabs/Game/Firework.prefab`, clip `MP:Animation/NoteEffects/FireworkAnims/fire.anim`, materials `Hanabi.mat`, `AddictiveBall.mat`, shader `MP:Rendering/Shaders/MaimaiColorEffect.shader`
- **Single global instance**: a new firework request moves it to the new note position and restarts the clip (`FireworkDisplayer.cs:39-64`); stays visible 1.5 s (`AnimDurationSec`, :30); the clip is 80f (1.333 s). Triggered at the note's world position for touch (judge time) and touch-hold (end time) when the note has the hanabi flag and the result is not Miss/TooFast.
- Children (all centred on the note):
  1. `ColorBallBig`: `ColorBall.png` 512 px (5.12 u). Scale 1 → 1.15 (18f), hold. RGB: (1,1,1) at 0f → (1,0.75,0.75) at 4f → (1,1,1) at 18f. Alpha 0.5 until 4f → 0.1 at 10f → 0 at 53f.
  2. `ColorBall`: same texture. Scale 0.2 → 0.5 (10f), hold. Alpha 0.9 until 6f → 0.1 at 12f → 0 at 18f. RGB white.
     - `ColorBall.png`: radial gradient — magenta (255,0,255) centre → yellow (255,255,0) at the rim on the +x axis / cyan-blue toward +y (it is a hue-rotated disc), alpha ~0.11 at centre rising to 1 at r≈0.5 of radius… fading after r≈0.84 of radius. Use the texture.
     - Material AddictiveBall = ColorAdjustEffect with brightness 1, saturation 1, contrast 1 (identity), blend `SrcAlpha OneMinusSrcAlpha` (normal alpha, despite the name).
  3. `Firework` (rays): `Firework_new.png` 1080 px (10.8 u) — **15 white wedges, each 12°, alternating with 12° gaps**, full radius. Scale 0 until 6f → 0.6 (8f) → 1.25 (14f) → 5.0 (80f). Rotation Z (Unity) 0 until 8f → −72° (73f) → −78.857° (80f) (negative = clockwise). Material `_Alpha` A = 0.589 until 30f → 0 at 80f.
     Hanabi shader per pixel (uv centred `x,y ∈ [−0.5,0.5]`):
```ts
function hanabiPixel(x: number, y: number, texel: RGBA, A: number, T /*wall clock s*/: number) {
  const radius = clamp(4*(x*x + y*y), 0, 1) * A;
  const ramp = (v: number, lb: number, ub: number) => (clamp(v, lb, ub) - lb) / (ub - lb);
  const alpha = A * ramp(radius, 0.018, 0.054) * ramp(1 - radius, 1 - 0.429, 1 - 0.36);
  let ang = Math.atan2(y, x); if (ang <= 0) ang += 2*Math.PI; ang /= 6.28;
  const h = Math.ceil(fract(ang*3 + Math.ceil(T*0.5*5)*0.2) * 5) / 5;   // 5 hues x 3 = 15 sectors of 24°, steps every 0.4 s
  const rgb = hsb2rgb(h, /*S*/0.506, /*B*/0.5);
  return { r: rgb.r*texel.r, g: rgb.g*texel.g, b: rgb.b*texel.b, a: texel.a * alpha }; // normal alpha blend
}
function hsb2rgb(h: number, s: number, b: number) {
  const f = (o: number) => { let c = clamp(Math.abs(((h*6 + o) % 6) - 3) - 1, 0, 1); return c*c*(3-2*c); };
  const r = f(0), g = f(4), bl = f(2);
  return { r: b*lerp(1, r, s), g: b*lerp(1, g, s), b: b*lerp(1, bl, s) };
}
```
     Consequences: visible annulus between uv radius `sqrt(0.018/(4A))` (fade-in to `sqrt(0.054/(4A))`) and `sqrt(0.36/(4A))` (fade-out to `sqrt(0.429/(4A))`, capped at the texture edge 0.5). World radius = uv·10.8·scale. At 14f (A 0.589, scale 1.25): inner edge 1.18–2.04 u, outer fade 5.3–5.76 u (≈1.2 N, i.e. beyond the ring). As A falls after 30f the annulus moves outward and fades. Recommended implementation: pre-render the masked/coloured ray disc per frame into an offscreen canvas at modest resolution (e.g. 256²) with the formula above, then draw scaled/rotated; or approximate with a radial-gradient mask + 15 coloured wedges.
- Draw order inside: ColorBall/ColorBallBig/Firework all at the same z (−0.4); assume prefab order (ColorBall, ColorBallBig, Firework on top).

**wmcx** (`WX:render/simaiRenderer.js:2552-2700`, settings `defaultRenderSettings.js:21,38-39`): procedural "richHanabi" (15 rays, colours `#0086d6,#9cb800,#eab900,#e64b00,#d81b78`, radius 53/44.45 = 1.19 N, 0.8–1.1 s) or "simpleHanabi"; wmcx allows several concurrent fireworks (per sensor). Visual approximation only.

---

## 3. Touch hold (TouchHoldDrop)

Source: `NB/TouchHoldDrop.cs`, prefab `MP:Prefabs/Game/TouchHold.prefab`, skin `MP:StreamingAssets/Skins/default/TouchHoldSkins/`.

### 3.1 Parts
| Part | Sprite | px | N |
|---|---|---|---|
| fans ×4 | `touchhold_{0..3}.png` (break: `touchhold_break_{0..3}`) | 112×82 | 0.23333×0.17083 |
| border (progress ring) | `touchhold_border.png` (break: `touchhold_break_border.png`) | 240×240 | 0.5 |
| border when released | `touchhold_off.png` (white rounded diamond) | 240×240 | 0.5 |
| point | `touch_point.png` / `touch_point_each.png` (each) / break point | 43 | 0.08958 |

Fan colours/placement: `GetAngle(i) = π/4 + i·π/2` as `(sin, cos)` (`NB/TouchHoldDrop.cs:696-700`), `pos_i = (0.226 + d)·(sin, cos)`:
- i=0 `touchhold_0` **red**, top-right (rot 135°, child 4)
- i=1 `touchhold_1` **yellow**, bottom-right (rot 45°, child 3)
- i=2 `touchhold_2` **green**, bottom-left (rot −45°, child 2)
- i=3 `touchhold_3` **cyan/blue**, top-left (rot −135°, child 1)
(`NB/TouchHoldDrop.cs:75-82`, prefab.) Apex toward the centre, same sprite geometry as touch.
`touchhold_border.png`: a rounded diamond outline whose four sides are glowing red/yellow/green/blue matching the fans.

### 3.2 State machine (`NB/TouchHoldDrop.cs:360-420`)
Identical to the touch (2.4) for Inited/Scaling/Running (same constants, fans start at d = 0.30, lines 101/176). Differences:
- At `timing ≥ 0`: **border renderer enabled** (no `touch_just`), state Arrived.
- Arrived: `progress = clamp(timing / Length, 0, 1)` (written as `1 − (Length − timing)/Length`), sent to the border's `_Progress`.
- Fans stay at d = 0 and remain visible until End.

Border shader `RadialMask` (TouchHoldMask.mat, softness 0.005, CCW 0, invert 0):
```ts
// angle measured from +y (12 o'clock), clockwise, 0..1
function radialMaskAlpha(x: number, y: number /*uv-0.5, y up*/, p: number) {
  let ang = Math.atan2(x, y); if (ang < 0) ang += 2*Math.PI;
  const norm = ang / (2*Math.PI), soft = 0.005;
  const fillEnd = p * (1 + soft);
  return 1 - smoothstep(fillEnd - soft, fillEnd, norm);
}
```
Canvas: clip to a pie wedge from −π/2 going clockwise by `2π·p` (canvas angles), radius ≥ 0.5·0.5 N·√2, then draw the border image.

### 3.3 Hold / release visuals
- Head judged and sensor held (autoplay: always held): `PlayHoldEffect` → border sprite = **board_On** (coloured border; for break the break border), fans' material reset to Default if they were Break (so a break touch-hold stops shining once held) — `NB/TouchHoldDrop.cs:675-688`.
- Released (after the 2-frame forgiveness `DELUXE_HOLD_RELEASE_IGNORE = 2f`): `StopHoldEffect` → border sprite = `touchhold_off.png`, holding glow stopped (`:689-700`).
- **Holding glow** (`HoldEffectDisplayer`, prefab `MP:Prefabs/Game/Hold_Effect.prefab`, one per sensor at the sensor position, not rotated, `NoteEffectPool.cs:189-202`): a particle system: transform scale 1.2, emits **10 particles/s** at the centre (radius 0.0001), max 5 alive, lifetime **0.3 s**, speed 0, texture `CircleMiss.png` (thin soft white ring, 256 px), start size 1 u (×1.2 = 1.2 u); size-over-life multiplier = 2 × curve(0: 0.2245, 0.4386: 0.8878, 1: 1.0) ⇒ ring diameter 0.54 → 2.13 → 2.4 u (N 0.11 → 0.44 → 0.5); alpha-over-life gradient keys (time: alpha) 0: 0.008, 0.0946: 0.541, 0.1429: 0.977, 0.502: 1.0, 0.5965: 0.301, 0.666: 0.310, 1.0: 0. Tint `_Color` by head grade: Perfect* = (1, 227/255, 0) yellow, Great* = (1, 0.70, 0.94) pink, Good = (0.56, 1, 0.59) green, else white (`HoldEffectDisplayer.cs:28-31,56-90`). Material Sprites-Default (normal alpha). Glow is reset at End.

```ts
// deterministic re-implementation: one ring spawned every 0.1 s while holding
function holdGlow(ctx, heldSince: number, now: number, tint: RGB) {
  for (let k = 0; ; k++) {
    const born = heldSince + k * 0.1; if (born > now) break;
    const age = (now - born) / 0.3; if (age >= 1) continue;
    const d = 1.2 * 2 * sizeCurve(age) * U;           // diameter in N
    drawTinted(circleMiss, 0, 0, d, tint, alphaCurve(age));
  }
}
```

### 3.4 Judging and end
- Head: same windows as touch (`NB/TouchHoldDrop.cs:309-340`). Autoplay: first frame with `now − t ≥ −0.016667` → head judged with AutoplayGrade, `PlayJudgeSFX` (3.6), hold effect starts (`:744-790`).
- End when `remaining == 0` (`ForceEndCheck`) — i.e. at `t + Length` (autoplay: same).
- Final grade: `HoldEndJudge(head, 15f + 12f)` (`NB/TouchHoldDrop.cs:207`, `NB/NoteLongDrop.cs:73-262`): `realityHT = clamp(Length − 27f, 0, Length − 0.3)`; `percent = clamp((realityHT − releasedTime)/realityHT, 0, 1)`; if realityHT ≤ 0 → head grade. Tiers ≥1, ≥0.67, ≥0.33, ≥0.05, else; at 100% Perfect-family heads keep their grade, Great/Good heads become LateGreat/FastGreat… (see table in NoteLongDrop.cs:97-262). Autoplay: always 100% ⇒ head grade (Perfect).
- `End()` order (`:189-244`): report result; if hanabi and not miss → firework at note position; `PlayJudgeSFX` with **IsBreak = false** (so the tail plays `tap_perfect.wav`, never the break sound); stop riser; `PlayTouchHoldJudgeResult(sensor, result)`; reset holding glow.

### 3.5 Touch-hold judge effect + text (`NoteEffectPool.cs:204-215`, `ED/TapEffectDisplayer.cs:25-60,80-200`, `ED/TouchHoldEffectDisplayer.cs`, prefab `MP:Prefabs/Game/Effects/TouchHoldEffect.prefab`)
- Root rotated by `outwardRot`; `effectParent` at local (0, distance) = sensor position. It is the **tap judge effect** (PerfectEffect / GreatEffect / GoodEffect prefabs, `GoodEffect` scaled 0.4086 in this prefab). Not played for mines or Miss. Break → always "perfect"-family break clip; otherwise by grade family.
  - Perfect (`tapEffect.anim`, 43f; break: `breakEffect.anim` 48f, Star.png instead of Hex.png): root sprite (`Hex.png` 1.92 u, yellow glowing hexagon outline; break: `Star.png` yellow 5-point star outline) scale 0 → 0.7 (5f) → 1.3 (27f); alpha 1 (0f) → ~1 (14f) → 0 (25f). Four small copies (scale 0.4788 → 0.6/0.8 at 16f) start at (0.552,0.5), (−0.431,−0.527), (0.473,−0.468), (−0.502,0.492) u and move to the centre by 30–34f while their parent groups spin 0 → ±180° (28f) → ±360° (43f). Root prefab rotation 90°.
  - Great (`greatEffect.anim`, 25f): three `Hex_Pink.png` (2.56 u) rings at scales 0.746/0.547/0.382, group scales 0→0.693 (5/6/7f) → 1.3 (17f) / 1.8 (19f) / 2.5 (21f); alphas 1 until 8/10/12f → 0 at 17/19/21f; rotations 28.6°, 0°, −29.9°. Root rot ≈ 120.6°.
  - Good (`goodEffect.anim`, 31f): three `Hex_Green.png` (1.92 u) that fly out from the centre to ≈(0.79,0.44), (−0.02,−0.93), (−0.81,0.47) u by 9f, return at 12f, out again at 15f; root scale 0 → 0.7 (7f), hold to 9f, → 0 (24f). Root rot ≈ 120°.
  (These clips are shared with tap notes; a tap-effect spec should own them. Values from `MP:Animation/NoteEffects/JudgeEffectAnims/*.anim`.)
- Text placement differs from touch: `textDistance = 1·(2 − InnerJudgeDistance)` = **1.0 u toward the centre from the sensor**; fast/late A at **1.66 u**; B at the text position (`TapEffectDisplayer.cs:36-53,83-103`; `GetPoint`, `MP:Plugins/MajdataPlay/Numerics/Extensions/Vector3Extensions.cs:13-31`). For C: text at (0, −1.0) u, fast/late at (0, −1.66).
  Normalized text centres: A 0.625, B 0.25, D 0.64583, E 0.4375, C −0.20833; fast/late A: A 0.49167, B 0.12500, D 0.51250, E 0.31250, C −0.34583.
- Text sprites/anim/filters exactly as 2.9.2 (`TouchHoldEffectDisplayer.PlayResult` uses `TouchJudgeType`/`BreakJudgeType`). Note the **result reported for text is the real break flag** (break touch-hold shows `break_2600` etc.), while the SFX uses IsBreak=false.
- Enabled only if `OuterJudgeDistance != 0 && DistanceRatio != 0` (`TapEffectDisplayer.cs:103`).

### 3.6 wmcx differences for touch-hold (`WX:render/simaiRenderer.js:5585-5650`)
Petals drawn with a −0.75π rotation, size 0.7·noteBaseSize (fan ≈0.236×0.173 N, OK), border `2.6·0.7·11/44.45 = 0.450 N` (MajdataPlay 0.5), clip arc clockwise from 12 o'clock (matches), point 0.069 N (MajdataPlay 0.0896), fan alpha `1 − (1−t)·0.5` (never fully transparent; MajdataPlay fades 0→1 linearly in the first 20% of `whole`), break brightness via its own sine. No off-border state, no holding glow particles (uses its own queueHoldEffect).

---

## 4. Stage

### 4.1 Layout / reference size
- Reference canvas 1080×1920 portrait (`CanvasTemplate.prefab`, match width). Bottom 1080×1080 = Main_Display (play area, centre = world origin, 540 px above the bottom). Above it: **Sub_Cover** black 1080×390 (canvas y 1080–1470), and **Sub_Display** 1080×450 (top, sprite `SubBackgourd.png` 1080×450).
- For an embeddable square player: render only the 1080² main display; square half-size = 1.125 N.

### 4.2 Draw order (back → front), Main_Display
1. Clear black.
2. **Background** (`Main_Display/Background`, `Game/BGManager.cs`): 1080×1080 cover image (`Default_Background.png` when the chart has none) or video; image scaled to **width 1080** (`scale = 1080/texWidth`, height follows aspect, centred, cropped by the square); shader `BrightnessAdjustOpaque`: `rgb × _Brightness`, alpha 1 (`BGManager.cs:184`).
   - `brightness = 1 − BackgroundDim`, default dim **0.8** ⇒ brightness **0.2** (`SettingDefaults.Game.cs:14`). If dim ≥ 1 no background.
   - Fade-in before the song: `fadeStart = min(firstClockTiming, −0.25)`; for `fadeStart < now < 0`: `brightness = clamp((now − fadeStart)/0.25, 0, 1) · (1 − dim)` (`GamePlayManager.cs:933,1044-1075`); before `fadeStart` brightness 0 (black); after 0 it is `1 − dim` (`:1093`).
   - Canvas: draw the image then fill black with alpha `1 − brightness` (exact for rgb×k).
3. **Outline** (`Outline`, `OutlineLoader.cs`): `outline.png` 980 px ⇒ 9.8 u ⇒ **diameter 2.04167 N** (radius 1.0208), centred, white; the bright ring peaks at r ≈ 476–482 px of the image (≈4.78 u ≈ 0.996 N; glow 456–504 px). Classic mode only: tinted by difficulty (Easy (32,63,255), Basic (75,250,65), Advanced (249,230,65), Expert (255,0,0), Master/Re:Master (119,0,255), UTAGE (255,169,218)). A child `OutlineEffect` (`outline_effect.bak.png`, 9.8 u, alpha 0) flashes on tap/hold judgements only (ObjectCounter `_isOutlinePlayRequested`, `ObjectCounter.cs:747-760`) — not touches.
4. Notes (touch-hold borders, multi-touch borders, touches, …). Unity z: Notes container z=100, Outline z=108 (behind notes), Effects z=90 (in front of notes), Background canvas furthest.
5. Effects: touch judge effects, firework, hold glow, judge text (text on top).
6. HUD (`CenterInfoDisplayer`, `TopInfoDisplayer`).
- **No on-screen buttons** are drawn by MajdataPlay; the 8 buttons are physical. Outside the ring only the dimmed background shows (the `NoteMask` sprite mask exists but is a mod, default "Disable": `SettingDefaults.Mod.cs:26`, `GamePlayManager.cs:918-926`).

### 4.3 Centre combo display (`ObjectCounter.cs`, scene `Main_Display/CenterInfoDisplayer`)
- Box 400×400 px centred; TMP font **Jua-Regular**, size **65 px**, centre-aligned. Header text above it: size **44 px**, anchored to the top of the box at y = −137.3 px (height 107.8) ⇒ the header's centre is ≈ 200 − 137.3 = **62.7 px above the centre** (N ≈ 0.13); value centred at 0. (Header line metrics from the scene; treat ±10 px as uncertain.)
- Default `BGInfo = Combo` (`SettingDefaults.Display.cs:12`). Header text: `"COMBO"` in the scene / `"Combo"` per code; **"AUTOPLAY"** when autoplay is on; "LIFE" in life mode. Header has an Animator with a `fadeIn` trigger fired at song start.
- Value: the combo count; **hidden while combo == 0**.
- Colour fixed by the chosen option (not dynamic): Combo option → (0.729, 0.243, 0.463) = #BA3E76; PCombo → (0.851, 0.537, 0); CPCombo → (0.835, 0.788, 0.333). The header uses the same colour (scene colour (0.792, 0.243, 0.486)).
- Secondary display (`SecondaryBGInfo`, default None) at y = −192 px, scale 0.7.
- Top info (`TopInfo`, default None).
- Achievement option text (if chosen for centre/sub screen): `"{0:F4}%"` (DX) or `"{0:F2}%"` (classic), value floored to 4/2 decimals first; colour ≥100 gold (0.784, 0.624, 0.427), ≥97 silver (0.624 grey), ≥80 bronze (0.498, 0.188, 0.125), else dud (0.247, 0.498, 0.690) (`ObjectCounter.cs:840-912,1316-1330`). Sub-screen default = Achievement (`_accRate[4]`, `:878-885`), text size 64.1, colour (0.298, 0.227, 0.216) in the scene.
- DXScore option shows lost DX (negative), DXScoreRank shows `✧n`/`+n`, Diff shows `{0:F2}` with a fading FAST/LATE header — not default.

**wmcx**: `drawMiddleDisplay` (`WX:render/simaiRenderer.js:4440+`) and auxiliary text use their own fonts/layout; outline drawn at `100·0.905` ⇒ 1.018 N radius (MajdataPlay 1.0208).

### 4.4 Sub display (portrait only; optional)
JudgmentDetail panel (Critical/Perfect/Great/Good/Miss counts, Jua 17, colours Critical (0.898,0.443,0.071), Perfect (0.898,0.565,0.071), Great (0.757,0.227,0.561), Good (0.635,0.784,0.188), Miss (0.239,0.239,0.239)); Fast (0.224,0.573,0.945) / Late (0.886,0.353,0.353); achievement "100.0000 %" (Jua 64.1, (0.298,0.227,0.216)); chart info (title/artist/designer Jua 20, cover scale 0.646); chart density graph 982×100. Positions in the summary scene dump (`/tmp/rs/game_scene.txt`, not part of the spec).

---

## 5. Scoring

Source: `Game/ObjectCounter.cs`, `MP:Scripts/Misc/Collections/UnpackJudgeInfo.cs`, `JudgeDetail.cs:59-110`.

### 5.1 Note counting (`CountNoteSumAsync`, `ObjectCounter.cs:~700-727`)
- TapSum = taps incl. star heads (non-break); HoldSum = Hold + TouchHold; SlideSum; TouchSum; BreakSum = any break note (tap/hold/slide/touch/touch-hold).
- `TotalBase = (Tap + Touch)·500 + Hold·1000 + Slide·1500 + Break·2500`; `TotalExtra = Break·100`; `totalDX = NoteSum·3` (`:725-727`).

### 5.2 Per-note score
Non-break (base 500 tap/touch, 1000 hold/touch-hold, 1500 slide): Perfect family ×1.0, Great family ×0.8, Good ×0.5, Miss 0.
Break (base / extra; classic extra in brackets): Perfect (Critical) 2500/100 [100]; Perfect2nd 2500/75 [50]; Perfect3rd 2500/50 [0]; Great 2000/40; Great2nd 1500/40; Great3rd 1250/40; Good 1000/30; Miss 0/0 (`UpdateNoteScoreCount`, `ObjectCounter.cs:1467+`).
A **break touch / break touch-hold** scores as a break (2500 + bonus).

### 5.3 Achievement (`UpdateAccRate`, `ObjectCounter.cs:~655-679`)
```ts
const ex = TotalExtra === 0 ? 1 : TotalExtra;
acc_DX    = 100 * (CurBase / TotalBase + CurExtra / (ex * 100));                  // [4] default "Achievement"
acc_101m  = 100 * ((TotalBase - LostBase)/TotalBase + (TotalExtra - LostExtra)/(ex*100)); // [2]
acc_100m  = 100 * ((TotalBase - LostBase)/TotalBase + CurExtra/(ex*100));         // [3]
acc_classic = 100 * CurBaseClassic / TotalBase;                                   // [0]
```
(decimal arithmetic in C#; use integers then divide.)

### 5.4 Combo and DX score (`UpdateComboCount`, `ObjectCounter.cs:1426-1466`; combo `:745-748`)
- Any non-Miss/TooFast result: `combo += 1` (counted when the note **ends**: touch-hold at its tail).
- Critical (Perfect): cp++, p++. Perfect2nd/3rd: cp=0, p++, DX −1. Great*: cp=p=0, DX −2. Good: cp=p=0, DX −3. Miss/TooFast: combo=cp=p=0, DX −3.
- DX score = totalDX + lostDX (lostDX ≤ 0).
- Judge-count categories: Critical (Perfect), Perfect (Perfect2nd/3rd), Great, Good, Miss (Miss+TooFast). TouchHold counted under Hold. Fast = grades > Perfect (enum value > 7), Late = grades < Perfect, non-miss.

### 5.5 FC / AP (`UnpackJudgeInfo.cs:13-16`, `ObjectCounter.cs:530-545`)
```ts
FC   = all > 0 && miss == 0;  FCp = FC && good == 0;  AP = FCp && great == 0;
APp  = AP && breakInfo.perfect == 0;   // all breaks critical (break Perfect2nd/3rd count as "perfect")
state = APp ? 'AP+' : AP ? 'AP' : FCp ? 'FC+' : FC ? 'FC' : 'none';
```

**wmcx** (`WX:core/noteScore.js:13-60`): same tables (Great 0.8, Good 0.5, break tiers and bonuses identical).

---

## 6. Audio

### 6.1 Files and groups (`Game/NoteControllers/NoteAudioManager.cs:96-131`, `MP:Scripts/IO/AudioManager.cs:352-365,455-478`)
16 note SFX (all 48 kHz stereo WAV in `MP:StreamingAssets/SFX/`):

| idx | file | length | volume group |
|---|---|---|---|
| 0 | tap_perfect.wav | 0.96 s | Tap |
| 1 | tap_great.wav | 0.96 | Tap |
| 2 | tap_good.wav | 0.84 | Tap |
| 3 | tap_ex.wav | 0.48 | Ex |
| 4 | break_tap.wav | 0.96 | Break |
| 5 | break.wav | 1.92 | Break |
| 6 | slide.wav | 0.96 | Slide |
| 7 | slide_break_start.wav | 1.44 | Slide |
| 8 | slide_break_slide.wav | 0.96 | Slide |
| 9 | **touch.wav** | 0.12 | Touch |
| 10 | **touch_Hold_riser.wav** | 7.68 | Touch |
| 11 | **touch_hanabi.wav** | 1.92 | Hanabi |
| 12 | answer.wav | 0.24 | Answer |
| 13 | answer_clock.wav | 0.46 | Answer |
| 14 | answer_mine.wav | 0.48 | Answer |
| 15 | tap_miss.wav | 0.48 | Tap |

Group by filename prefix: `tap_ex`→Ex, `touch_hanabi`→Hanabi, `bgm*`→BGM, `answer*`→Answer, `break*`→Break, `slide*`→Slide, `tap*`→Tap, `touch*`→Touch.

### 6.2 Volumes (`MP:Scripts/Misc/Settings/Defaults/SettingDefaults.Volume.cs`)
Global 0.3, BGM 1, Track (music) 1, Answer 0.8, Tap 0.3, Ex 0.3, Break 0.3, Slide 0.3, Touch 0.3, Hanabi 0.3, Voice 1.
Effective gain = `groupVolume (clamp 0..2) × Global (clamp 0..1)` (`MP:Scripts/IO/Base/Audio/BassAudioSample.cs:81`). Music: `Track + chart TrackVolumeOffset` × Global (`GamePlayManager.cs:286`).
So by default: music 0.3, answer/clock 0.24, touch/tap/break/hanabi 0.09. If you expose a single master knob, keep these ratios.

### 6.3 Playback model
- SFX requests are collected per frame into a 16-slot flag array and fired once per slot per frame (`NoteAudioManager.cs:185-318`) ⇒ **a given SFX plays at most once per frame** (simultaneous notes do not stack volume). Mirror this: dedupe per sample per render frame (or per ~16.7 ms window).
- `touch_Hold_riser`: requested every frame while any touch-hold is in its sounding state; starts once (PlayOneShot) when the request appears, **stops** the frame no hold requests it; not looped (7.68 s file). One global instance shared by all touch-holds.

### 6.4 What plays when (touch-related)
| Event | SFX | Source |
|---|---|---|
| Touch judged, non-break, non-mine, not Miss | `touch.wav` | `NB/TouchDrop.cs:540-556` |
| Touch judged, break | `PlayTapSound` → break family: Perfect = `break_tap` + `break.wav`; other non-miss = `break_tap` | `NoteAudioManager.cs:369-452` |
| Touch, mine | Miss/TooFast → `tap_miss.wav`; else nothing | same |
| Touch with hanabi, not Miss/TooFast | additionally `touch_hanabi.wav` | `TouchDrop.cs:550-555` |
| Touch-hold head judged in autoplay | `PlayTapSound(IsBreak)` → `tap_perfect.wav` (break: `break_tap`+`break`) | `NB/TouchHoldDrop.cs:778-787` |
| Touch-hold head judged by a player | no judge SFX (riser starts) | `:309-560` |
| Touch-hold body (head judged & not Miss, or currently pressed) | `touch_Hold_riser.wav` (continuous) | `:562-565` |
| Touch-hold end (not Miss/mine) | `PlayTapSound(IsBreak=false)` → `tap_perfect`/`tap_great`/`tap_good` by final grade; riser stopped | `:230-240,729-739` |
| Touch-hold end with hanabi, not Miss | `touch_hanabi.wav` | `:732-738` |
| Note answer ("guide") at each note time | `answer.wav` (normal) / `answer_mine.wav` (mine) | 6.5 |
| Count-in | `answer_clock.wav` | 6.5 |
| Song end FC/AP | AP+: `all_perfect_plus.wav`+`bgm_explosion.mp3`; AP: `all_perfect.wav`+`bgm_explosion.mp3`; FC+: `full_combo_plus.wav`+`bgm_explosion.mp3`; FC: `full_combo.wav`+`bgm_explosion.mp3` | `GamePlayManager.cs:1591-1620` |
| Life game over | `GameOver.wav` | `:1629` |

Tap judge SFX mapping (for completeness): EX → `tap_ex`; Good → `tap_good`; Great* → `tap_great`; Perfect* → `tap_perfect`.
`track_start*.wav` is a song-select voice (`Scenes/List/ListManager.cs:460`), **not** played in-game.

### 6.5 Answer track and count-in (`NoteAudioManager.cs:459-612`, `GamePlayManager.cs:809-815`)
- Clock count = chart command `&clock_count=` (int), default **4**; practice mode → no clocks.
- `interval = 60 / firstBpm` (BPM of the first timing point).
- If **any note timing < clockCount·interval**: clocks at `−interval, −2·interval, … , −clockCount·interval` (before the music; the music start is delayed accordingly). Otherwise clocks at `0, interval, …, (clockCount−1)·interval` (over the intro).
- Answers: for each timing point (offset by `AnswerOffset`, default 0 frames), skip slide-path notes (star heads are their own taps); emit one answer at the timing (normal if any non-mine note, mine flag if any mine). Holds/touch-holds with `HoldTime ≥ 1/60` also emit an answer at `t + HoldTime`.
- Group equal times; then merge any two consecutive (non-clock) answers closer than 1/60 s (OR their flags).
- Playback: each point fires when `now − (t + ANSWER_PLAYBACK_OFFSET_SEC) > 0` with `ANSWER_PLAYBACK_OFFSET_SEC = −1/60` (i.e. **16.67 ms early**), at most one per frame (`AnswerSFXUpdate`, `:321-360`). When the BASS backend supports it MajdataPlay pre-mixes the answers sample-aligned into a track at Answer volume (`:621-700`); same timing, no 1-frame quantisation. A web player should pre-schedule with WebAudio `start(when)` at `t − 1/60`.
- `FirstClockTiming` = earliest scheduled point; it drives the background fade start (4.2).

```ts
function buildAnswerSchedule(chart, clockCount = 4, practice = false) {
  const pts: {t: number, clock?: boolean, normal?: boolean, mine?: boolean}[] = [];
  const interval = 60 / chart.timings[0].bpm;
  if (!practice) {
    const early = chart.timings.some(tp => tp.time < clockCount * interval);
    for (let i = 0; i < clockCount; i++)
      pts.push({ t: early ? -(i + 1) * interval : i * interval, clock: true });
  }
  const raw = new Map<number, {normal: boolean, mine: boolean}>();
  const add = (t: number, normal: boolean, mine: boolean) => {
    const e = raw.get(t) ?? { normal: false, mine: false }; e.normal ||= normal; e.mine ||= mine; raw.set(t, e);
  };
  for (const tp of chart.timings) {
    const t = tp.time + answerOffsetSec; let normal = false, mine = false;
    for (const n of tp.notes) {
      if (n.type === 'slide') continue;
      if (n.isMine) mine = true; else normal = true;
      if ((n.type === 'hold' || n.type === 'touchhold') && n.holdTime >= 1/60) add(t + n.holdTime, !n.isMine, n.isMine);
    }
    if (normal || mine) add(t, normal, mine);
  }
  const ans = [...raw.entries()].sort((a, b) => a[0] - b[0]).map(([t, e]) => ({ t, ...e }));
  for (let i = 0; i + 1 < ans.length; i++)
    if (ans[i + 1].t - ans[i].t < 1/60) { ans[i].normal ||= ans[i+1].normal; ans[i].mine ||= ans[i+1].mine; ans.splice(i + 1, 1); i--; }
  return [...pts, ...ans].sort((a, b) => a.t - b.t);   // play each at t - 1/60
}
```

### 6.6 Lead-in
`LeadInTime` default 1 s (clamped 1–5). `extraTime = leadIn`, or `−firstClockTiming + leadIn` when the first clock is negative, limited by `−FirstNoteAppearTiming + leadIn` (`GamePlayManager.cs`, see summary §BGManager/GamePlayManager). The chart clock runs negative during the lead-in; music starts at chart time 0.

### 6.7 Autoplay timing summary
Touch/touch-hold heads are judged on the first frame with `now ≥ t − 0.016667 s` (Perfect, Diff 0) and their SFX fire in that frame's audio flush; answers fire at `t − 1/60`. So in autoplay `touch.wav` and `answer.wav` coincide (both ≈ one frame early).

### 6.8 wmcx audio differences (`WX:audioManager.js:110-150,860-895`, `WX:core/sfxRenderer.js:95-150`)
- Own sample set (`touch.ogg`, `hanabi.ogg`, `touchHold_riser.ogg`, `clock.ogg`, `answer.ogg`, `judge*.ogg`), volumes clock 0.8, answer 1.0, judge/touch 0.4, hanabi 0.6, riser 0.6.
- Touch with hanabi plays **hanabi instead of** touch (MajdataPlay plays both); break touch plays `touch` (MajdataPlay plays `break_tap`+`break` for break-Perfect).
- Touch-hold: `touch` at head, riser looped with loop points 10–11.8 s (their file), hanabi at end; MajdataPlay plays `tap_perfect` at the head (autoplay) and at the end, riser non-looping, hanabi at end.
- Clocks: 4 at `(i/4)·240/bpm` from t = 0 (`readyBeat`), never negative; MajdataPlay moves them before 0 when notes occur in the first `clockCount` beats and honours `clock_count`.

---

## 7. Uncertainties / judgement calls
1. Unity animation curves are Hermite with stored tangents; linear interpolation is specified (small visual difference, mostly in the firework scale curve 14f→80f and the hold-glow size curve).
2. Exact text/HUD vertical metrics (Jua font ascent, TMP auto-size) are approximated from RectTransforms.
3. Firework ColorBall material is named "Addictive" but its shader blend is normal alpha; verified in `ColorAdjustEffect.shader:26`. Hanabi colour stepping uses wall-clock time, so it is not reproducible frame-exactly in a renderer driven by chart time (cosmetic).
4. Break-material shine also uses wall-clock time.
5. Draw order between Outline and notes is inferred from z (Outline z=108 behind Notes z=100); MajdataPlay's custom sorting (`NoteHelper.Sorting`) may also apply.
6. Touch "mine" sprites are not in the default skin folder.
7. The tap judge-effect clips used by touch-hold (3.5) are summarised, not fully specified; a tap-effect spec should be the reference.
