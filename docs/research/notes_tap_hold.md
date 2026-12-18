# maimai DX note rendering spec: tap, star head, hold, each lines, hit effects, judgement

Reference implementation: MajdataPlay (MP). Paths below are relative to `/tmp/refs/mplay/Assets/`.
Comparison: web-mai-chart-x (wmcx), paths relative to `/tmp/refs/wmcx/Scripts/`.
Where they differ, follow MP. MajdataView was not examined in detail.

Units: "u" means Unity world units. "n" means normalized units, where n = u / 4.8, so the judgement ring radius is 1.
FRAME = 1/60 s.

---------------------------------------------------------------------------------------------------

## 1. Coordinates

### 1.1 Camera and pixel scale
- `Prefabs/Main Camera.prefab`: orthographic, size 9.6, position (0, 4.2, -10). The game screen is 9:16 portrait. Visible y runs from -5.4 to 13.8 and visible x from -5.4 to 5.4.
- The playfield is the square [-5.4, 5.4]^2 u, centred on the ring centre (0, 0). The UI fills the top part of the screen.
- At 1080 px screen width, 1 u = 100 px, so the ring radius is 480 px.
- Sprites are imported at pixelsPerUnit = 100 with pivot (0.5, 0.5) (`Scripts/Scenes/Game/Misc/Notes/Skins/CustomSkin.cs:1256-1260`). Every PNG's natural size in u is therefore px/100. All note SpriteRenderers use DrawMode Simple (prefab `m_DrawMode: 0`), so they draw at natural size. Holds are the exception: they use Sliced mode (`m_DrawMode: 1`).

| quantity | u | n |
|---|---|---|
| judgement ring radius (button radius, `GetTapPosition(pos, 4.8)`) | 4.8 | 1 |
| inner spawn radius | 1.225 | 0.255208 |
| playfield half-size | 5.4 | 1.125 |
| tap sprite (122 px) | 1.22 | 0.254167 |
| tap_ex (128 px) | 1.28 | 0.266667 |
| star.png / star_each.png (139 px) | 1.39 | 0.289583 |
| other star_* (126 px) | 1.26 | 0.2625 |
| hold width (122 px) | 1.22 | 0.254167 |
| hold end marker (64 px) | 0.64 | 0.133333 |
| guide-line sprite Normal/Each/Break/Slide (1080 px) | 10.8 | 2.25 |
| EachLine1-4 sprite (980 px) | 9.8 | 2.041667 |

**Canvas mapping.** For a square canvas region of side `S` px that shows the playfield:
- `pxPerU = S / 10.8`
- `pxPerN = S * 4.8 / 10.8 = 0.444444 * S`
- Canvas is y-down, so a Unity point (x, y) maps to `(cx + x*pxPerU, cy - y*pxPerU)`.

### 1.2 Button positions
`Scripts/Utils/NoteHelper.cs:239-244`:
```
GetTapPosition(pos, d) = ( d*cos((5 - 2*pos)*PI/8), d*sin((5 - 2*pos)*PI/8) )   // Unity, y-up
```
- Button 1 is at 67.5 deg counter-clockwise from +x, which is 22.5 deg clockwise from 12 o'clock. Buttons go clockwise.
- In canvas y-down: `x = d*cos(a)`, `y = -d*sin(a)` with `a = (5 - 2*pos)*PI/8`. Equivalently `canvasAngle = (2*pos - 5)*PI/8`.
- **Note rotation:** Euler z = -22.5 - 45*(pos-1) deg (Unity, counter-clockwise positive). The sprite's local +y axis then points outward from the centre along the button direction.
  - Canvas equivalent: `ctx.rotate(rotCanvas)` with `rotCanvas = (22.5 + 45*(pos-1)) * PI/180`. Then draw the image with its "up" (-y in canvas) pointing outward.
  - Check: for pos 1, outward is 22.5 deg clockwise of up.
- `_innerPos = GetTapPosition(pos, 1.225)` and `_outerPos = GetTapPosition(pos, 4.8)`.

wmcx: `core/chartGeometry.js` uses `scaleBase = 100` and `innerCirleBase = 100*0.889/2 = 44.45` as the ring radius in its own units. `noteRefPos[i]` angle = `(i - 1.5)*PI/4` (canvas y-down, i zero-based), which is the same direction set as MP. Tap size `noteBaseSize = 11` gives 11/44.45 = 0.2475 n, slightly smaller than MP's 0.2542 n. **Minor deviation:** use MP's sizes.

### 1.3 Draw order
`NoteHelper.Sorting` (`Scripts/Utils/NoteHelper.cs:39-72`). Sorting layers, back to front:
1. Slides
2. SlideStars
3. SlideOK
4. TapLines
5. Tap
6. TouchHoldBorder
7. Touch

Within a layer, a higher sortingOrder draws in front.
- `NoteLoader._noteSortOrder` starts at `short.MaxValue` and is decremented by the note's layer count (`NOTE_LAYER_COUNT`, `NoteLoader.cs:134`: Tap 2, Hold 3, Slide/Star 2, Touch 6, TouchHold 6). So **an earlier note in chart order draws on top of a later one**.
  - Canvas: draw notes in reverse chart order (latest first), so the earliest ends up on top.
- Per-note sub-orders:
  - Tap: sprite at `SortOrder-1`, EX overlay at `SortOrder` (in front).
  - Hold: body at `-1`, EX at `0`, end marker at `-2` (behind the body).
- Guide lines (the "tap lines") are on layer TapLines at order 0, and each lines are on TapLines at order 100. All guide lines therefore draw under every tap, hold and star head, and each lines draw over the guide lines.

---------------------------------------------------------------------------------------------------

## 2. Speed, appear timing and phases

### 2.1 Speed
`Scripts/Scenes/Game/GamePlayManager.cs:864-874` and `ViewManager.cs:426-432`:
```
NoteSpeed  = sign(TapSpeed) * 107.25 / (71.4184491 * (|TapSpeed| + 0.9975)^(-0.985558604))   // u per second
TouchSpeed = raw setting (default 7.5)
per note:  Speed = NoteSpeed * HSpeed      // HSpeed is the chart's per-note hispeed, default 1
```
- Default TapSpeed is 7.5, giving NoteSpeed = 12.3725 u/s (= 2.5776 n/s).
- Reference values: TapSpeed 1 → 2.9698; 5 → 8.7765; 8 → 13.0897; 10 → 15.9530 u/s.
- NoteAppearRate `r` defaults to 0.265 (`SettingDefaults.Game.cs`).

wmcx: `engine/judgeEngine.js:71` uses
`calcPiecewiseSpeed(x) = x >= 1 ? 0.8833x + 0.8167 : 1.7x`
(default speed 6.5) together with a cubic `timeFunction` (see 3.5). **This deviates:** MP's motion is linear in time.

### 2.2 Shared per-frame quantities (tap, star head, hold head)
```
timing    = now - T                        // s; negative before the hit
distance  = timing * Speed + 4.8           // u along the button ray
destScale = distance * r + (1 - 1.225 * r) // equals 1 exactly when distance = 1.225
```
`now` is the chart time with the user's judge offset applied (`GetTimeSpanToArriveTiming`).

| event | distance (u) | lead before T at default speed 12.3725 |
|---|---|---|
| appears (destScale >= 0) | 1.225 - 1/r = -2.548585 | 0.5939 s (= 7.348585 / Speed) |
| guide line on (destScale > 0.3) | 1.225 - 0.7/r = -1.416 | 0.5024 s (= 6.2165 / Speed) |
| fully grown, starts moving (distance >= 1.225) | 1.225 | 0.2889 s (= 3.575 / Speed) |
| reaches ring | 4.8 | 0 |

**Object activation** (`NoteLoader.CreateTap:543-590`):
- `appearTiming = min(T - (1 + 3.575r)/(|Speed| * r), T - 0.15)`. The first term equals the "appears" lead above.
- For stars, also take the min with `T - 3.926913/Speed + SlideFadeInOffset` (`NoteLoader.cs:663`).
- Rendering is gated by destScale anyway. The reimplementation can simply compute state from `now`, with no pooling needed.

### 2.3 Phases (TapDrop and HoldDrop share these)
- **Inited** (destScale < 0): nothing drawn.
- **Scaling** (destScale >= 0 and distance < 1.225):
  - Note sits at the inner position (radius 1.225 u).
  - Uniform scale = `destScale * TapScale` (or `HoldScale`); user settings default to 1.
  - The guide line is drawn only if destScale > 0.3, at scale 1.225/4.8 = 0.255208.
- **Running** (distance >= 1.225):
  - Scale = TapScale.
  - Position = `outerPos * distance/4.8`, **not clamped**. A tap keeps flying outward past the ring until it is judged or until the too-late check (+9f by default, see section 7) ends it. In autoplay it ends at `now - T >= -1/60`.

---------------------------------------------------------------------------------------------------

## 3. Tap variants (tap, break, EX, star head, mine)

### 3.1 Sprites (`TapDrop.LoadTapSkin / LoadStarSkin`, `TapDrop.cs:415-536`; `SkinManager.cs:110-120`)
- **Tap base:** `tap.png`; `tap_each.png` if IsEach; `tap_break.png` if IsBreak (break wins over each); `tap_mine.png`; `tap_break_mine.png`.
- **Tap EX:** an extra renderer using `tap_ex.png` (128 px), drawn in front of the base and tinted by multiplying the sprite colour:
  - normal (255,172,225) pink
  - each (255,254,119) yellow
  - break (255,254,119)
- **Star base:**
  - `star.png`, `star_each.png`, `star_break.png`
  - double (IsDouble) uses the `_double` variants: `star_double`, `star_each_double`, `star_break_double`
  - mine variants: `star_mine`, `star_mine_double`, `star_break_mine`, `star_break_double_mine`
- **Star EX:** `star_ex.png` / `star_ex_double.png` (prefab Star_Ex size 1.34×1.3, but DrawMode Simple so natural size is used). Tint: normal white (1,1,1), each and break (255,254,119).
- **Break:** drawn with BreakMaterial, shader `Rendering/Shaders/BrightnessAdjustAnimate.shader`. Global time t in seconds, s = sin(12.5 t), period 0.5027 s, same phase for every break note:
  ```
  brightness = 0.95 + max(0.65*s, 0)
  contrast   = 1 + min(-0.55*s, 0)
  rgb'       = 0.5 + contrast*(rgb*brightness - 0.5)     // alpha unchanged, clamp 0..1
  ```
  - Canvas implementation: pre-render about 30 phase frames per break sprite into offscreen canvases (per-pixel transform via getImageData) and pick one by `t mod 0.50265`.
  - Alternative: approximate with `filter: brightness() contrast()`. CSS contrast pivots on 0.5, which matches this formula, so `ctx.filter = brightness(b) contrast(c)` is exact up to clamping order.
- **Guide line ("tap line")** sprite from `NoteGuideSkins`:
  - tap and hold: `Normal.png` / `Each.png` / `Break.png`
  - star: `Slide.png` / `Each.png` / `Break.png`
  - 1080×1080 px, drawn centred on (0,0), rotated like the note.
  - Its arc lies at radius about 481 px of the image (4.81 u at scale 1) and spans about 59-121 deg, i.e. ±31 deg around the image's up direction.
  - Drawn scale: Scaling phase 0.255208; Running phase `|distance/4.8|` (taps unclamped; holds clamped to 1).

wmcx: `getTapImage`, `getStarImage`, `getEXColor`, `getArcImage` (guide arc). Break: `getBreakTint` (`render/simaiRenderer.js:1205`) uses `sin^2(-6*globalTime)*0.7` additive tint. **Deviation:** use MP's shader formula.

### 3.2 IsEach / IsDouble
- **IsEach** (`NoteLoader.cs:1736`): more than one non-mine, non-slide note at the same timing point. A slide's star head counts once.
- **IsDouble** (`NoteLoader.cs:1779`): the star head has more than one non-mine slide starting from it at that timing.

### 3.3 Star rotation (`TapDrop.cs:183-242`, `NoteLoader.UpdateStarRotateSpeed:1190-1201`)
```
speed       = arrows * 0.47 / (slideTimeSec * 1000)
RotateSpeed = max(-68.54838709677419 * speed / 0.0034803742562305, -1080)    // deg/s, negative = clockwise
            ~= max(-9.256976 * arrows / slideTimeSec, -1080)
```
- `arrows` is the slide's arrow count; Wifi uses 20. For multiple slides, use the slide MP binds (the first). If no slide exists (fake star tap), RotateSpeed = -440.
- The rotation is applied every frame in the Scaling and Running phases (`if IsStar && StarRotation && game running: rotate z by RotateSpeed*dt`).
- Deterministic form for seeking:
  ```
  angleDeg = baseRotDeg + RotateSpeed * (now - tAppear)
  tAppear  = T - 7.348585/Speed
  ```
  In canvas, clockwise is positive rotation, so add `-RotateSpeed` (a positive value) to the canvas angle.
- wmcx: rotates stars when `rotateStars` (default true), with its own speed. Use MP.

### 3.4 Per-frame pseudo-code (tap / star)
```ts
const R = 4.8, INNER = 1.225, r = 0.265;
function tapFrame(n: TapNote, now: number, noteSpeed: number) {
  const speed = noteSpeed * n.hspeed;
  const timing = now - n.time;
  const distance = timing * speed + R;
  const destScale = distance * r + (1 - INNER * r);
  if (destScale < 0) return null;                           // Inited
  if (n.judged || timing > n.tooLateLimit) return null;      // ended (tooLate = +9f, or autoplay at -1/60)
  const dir = unitVec(n.pos);                                // (cos a, sin a), a = (5-2pos)*PI/8, Unity y-up
  let pos, scale, lineScale, lineOn;
  if (distance < INNER) {                                    // Scaling
    pos = mul(dir, INNER); scale = destScale * tapScale;
    lineScale = INNER / R; lineOn = destScale > 0.3;
  } else {                                                   // Running (unclamped)
    pos = mul(dir, distance); scale = tapScale;
    lineScale = Math.abs(distance / R); lineOn = true;
  }
  let rot = -(22.5 + 45 * (n.pos - 1));                      // Unity deg
  if (n.isStar && starRotation) rot += n.rotateSpeed * (now - (n.time - (R - INNER + 1 / r) / speed));
  return { pos, scale, rotUnityDeg: rot, lineScale, lineOn };
}
// draw: guide line (layer TapLines) at origin, rotated rotBase, scaled lineScale (10.8 u sprite);
// then base sprite at pos, rotation rot, size natural*scale; then EX overlay (tinted) same transform.
```

### 3.5 wmcx motion (deviation, for reference only)
`getNoteTransform` (`render/simaiRenderer.js:2956`):
```
t = 1 - timeFunction(noteT * speed)
timeFunction(x) = 0.0216048x^3 - 0.0755369x^2 + 0.435099x + 0.00025      // line 1381
displayT = max(md, t)                                                      // md = middleDistance 0.25
currentScale = t < md ? max(0, (t + 0.9)/(0.9 + md)) : 1
```
This is a cubic, non-linear radial motion. **Do not copy it.** MP is linear: radius n = distance/4.8. MP's inner point is 0.2552 n; wmcx's is 0.25.

---------------------------------------------------------------------------------------------------

## 4. Each lines

**Creation** (`NoteLoader.cs:414-441`, `CreateEachLine:461-538`):
- Per timing point, take the "each" notes in chart order, excluding mines and touches but including star heads.
- For each consecutive pair (x, x+1) with different positions A and B:
  - `diff = (B - A) mod 8`. If diff > 4, swap A and B and recompute, so diff is in 1..4.
  - Sprite `EachLine{diff}.png` (980 px = 9.8 u), centred at (0,0).
  - Rotation z = `-45*(startPos - 1)` deg, with **no** -22.5 offset: the arc inside the image already starts at button 1's angle.
- Measured arcs in the images (Unity angles, at radius about 479.5 px = 4.795 u at scale 1; colour (253,253,51)):
  - EachLine1: 22.5..67.5
  - EachLine2: -22.5..67.5
  - EachLine3: -67.5..67.5
  - EachLine4: the full circle (as shipped). Unverified whether the intended span is 180 deg; the image shows a full ring.

  The arc goes clockwise from button startPos.
- Note: a chord of 3+ notes produces lines between chart-order neighbours, not a convex hull. 3 notes give 2 lines.

**Per frame** (`EachLineDrop.cs:109-160`):
- The line follows the "distance" of the note it is bound to. EachLineBinding prefers a tap over a hold.
- Visible only when that note's destScale > 0.3.
- Scale = 1.225/4.8 while distance < 1.225, otherwise `|distance/4.8|`. For holds the bound distance is clamped at 4.8, giving scale 1.
- The line is removed as soon as any bound note ends (is judged).
- Draw on layer TapLines at order 100 (above guide lines, below notes).

```ts
function eachLineFrame(l: EachLine, now: number) {
  const n = l.boundNote;                           // tap preferred
  const { distance, destScale, ended } = noteState(n, now);   // hold: distance clamped <= 4.8
  if (ended || destScale <= 0.3) return null;
  const scale = distance < 1.225 ? 1.225 / 4.8 : Math.abs(distance / 4.8);
  return { img: `EachLine${l.diff}`, rotUnityDeg: -45 * (l.startPos - 1), scale }; // 9.8 u sprite at origin
}
```

wmcx: `EACH_LINE_START_ANGLES = (i - 1.5)*PI/4`, `DEFAULT_EACH_LINE_COLOR = '#fdfd33'`, width ratio 5/479.5 (`simaiRenderer.js:67-72`); `getEachLineImage`, `_resolveEachLineSpecFromPositions`. wmcx groups all notes with the same `round(time*1000)` and draws **one** spec per group (`_prepareTapAndHoldItems`, `pushEachLineForGroup`), possibly drawing the arc procedurally. **Deviation:** MP draws one sprite per consecutive pair. Follow MP.

---------------------------------------------------------------------------------------------------

## 5. Hold

**Sprites** (`HoldDrop.cs`; 9-slice per `CustomSkin.cs:601`, border (L,B,R,T) = (0,58,0,58) px, applied to `hold*.png` at lines 641-654):
- **Off (idle):** `hold.png`, `hold_each.png`, `hold_break.png`, `hold_mine.png`, `hold_break_mine.png`; EX `hold_ex.png` tinted like tap EX.
- **Pressed:** `hold_on.png`, `hold_each_on.png`, `hold_break_on.png` (and `*_mine_on`), using HoldShineMaterial:
  ```
  brightness = 0.95 + 0.5*|sin(12.5 t)|
  ```
  rgb is multiplied by this; there is no contrast term.
- **Released (StopHoldEffect, line 606):** `hold_off.png` with the default material.
- **Missed head:** the sprite later turns gray.
- **End marker:** `Hold_*_End.png` (NoteGuideSkins; 64 px = 0.64 u; prefab Hold_End DrawMode Simple), drawn behind the body.
- **9-slice:** native image 122×200 px. Top and bottom caps are 58 px (0.58 u) each and are not stretched. The middle 84 px stretches to fill `height - 1.16 u`. Full width is 1.22 u. If the height is under 1.16, Unity shrinks the caps proportionally.

**Per frame** (`HoldDrop.cs:259-358`). Same distance/destScale as a tap, plus:
```
holdDistance = (timing - Length) * Speed + 4.8
```
- **Inited → Scaling:** body size (1.22, 1.42), guide line 0.2552, at the inner position. Scale = destScale * HoldScale while distance < 1.225.
- **Running:**
  ```
  if holdDistance < 1.225: holdDistance = 1.225                    // tail not yet visible
  else: endPoint visible
  if distance >= 4.8: distance = 4.8                               // head pinned to ring
  dis  = (distance + holdDistance)/2
  size = (distance - holdDistance + 1.4*S)/S                       // S = HoldScale (1)
  position = outerPos * dis/4.8 ; renderer.size = (1.22, size) ; scale = S
  endPoint.localY = 0.6825 - size/2                                // just inside the body's inner end
  lineScale = min(|distance/4.8|, 1)
  ```
  The body extends 0.7 u past both the head point and the tail point. The head cap is outward (+y local).
- **Arrived** (remaining time without offset == 0): position follows `outerPos * endDistance/4.8`.
  - In practice the note ends at remaining == 0 (modern mode): the hold disappears the moment its tail reaches the ring, and the end judge text plays.

**Hold effect** (`PlayHoldEffect:597`): while pressed or under autoplay, the particle effect plays at the button (see 6.4).

**Body judging** runs from head + 6 frames to end - 12 frames, with 2 frames of release forgiveness (`DELUXE_HOLD_RELEASE_IGNORE_TIME_SEC`). Final grade: `HoldEndJudge` (`NoteLongDrop.cs:73`), using thresholds on the released percentage of 1 / 0.67 / 0.33 / 0.05.

```ts
function holdFrame(h: HoldNote, now: number, noteSpeed: number) {
  const speed = noteSpeed * h.hspeed, timing = now - h.time;
  let distance = timing * speed + 4.8;
  const destScale = distance * r + (1 - 1.225 * r);
  if (destScale < 0 || now >= h.time + h.length) return null;       // modern: ends when tail arrives
  const dir = unitVec(h.pos);
  if (distance < 1.225)
    return { mode: 'scaling', pos: mul(dir, 1.225), scale: destScale * S, height: 1.42,
             lineScale: 0.255208, lineOn: destScale > 0.3, endOn: false };
  let hd = (timing - h.length) * speed + 4.8;
  const endOn = hd >= 1.225; if (!endOn) hd = 1.225;
  distance = Math.min(distance, 4.8);
  const height = (distance - hd + 1.4 * S) / S;
  return { mode: 'running', pos: mul(dir, (distance + hd) / 2), scale: S, height,
           endLocalY: 0.6825 - height / 2, lineScale: Math.min(Math.abs(distance / 4.8), 1),
           lineOn: true, endOn, pressed: h.pressedOrAuto };
}
// draw order: end marker (if endOn) -> 9-slice body (1.22 x height, rotated like tap, local +y outward) -> EX overlay.
```

wmcx: `_prepareTapAndHoldItems` (`simaiRenderer.js:4841`) computes `t` and `t1` (tail) via the cubic timeFunction, `sizeOffset = ...27.15*(1-md)/baseSize`, and `resolveHoldVisualState` (4819) switches to the `_on` image when `noteT <= -0.15`. `handleHoldCompletedOrTriggered` ends the hold when `-noteT > holdDuration`. Drawing: `drawTapAndHoldList` (5306). **Deviations:** the cubic motion, and the on-state starting 150 ms after the head instead of at the head judgement.

---------------------------------------------------------------------------------------------------

## 6. Hit effects, judge text, fast/late

### 6.1 Placement (`TapEffectDisplayer.cs`, `NoteEffectPool.Init`)
- Per button i (0..7), a root rotated z = -22.5 - 45i.
- The effect parent is at local (0, 4.8): the button on the ring.
- Text distance = 2 - OuterJudgeDistance (default 1), which gives:
  - judge text at radius 3.8 u (0.7917 n)
  - FastLateA at 3.14 u (0.6542 n), used together with the judge text
  - FastLateB at 3.8 u, used when the judge text is hidden
- **Text is rotated with the button**: its top faces outward, so it is upside-down at buttons 4-5.
- Text sprites are 223×82 px (2.23×0.82 u). Break score sprites are 250×120 px; break_2600 and its shine are 250×160 px.

### 6.2 Which effect plays (`PlayEffect`)
- Nothing for Miss or for mine notes.
- **Break:** PerfectEffect object with trigger "break" (perfect), "bGreat", or "bGood".
- **Non-break:** perfect → "tap"; great → GreatEffect "great"; good → GoodEffect "good".
- Lifetimes: perfect/break 48 frames, great 26, good 32.

### 6.3 Effect animations (`Animation/NoteEffects/JudgeEffectAnims/*.anim`, 60 fps keys)
Keys are Hermite curves with slope 0 unless a slope is listed (Unity's default "auto/flat" easing). Sample them with cubic Hermite.

**tapEffect.anim** (43 frames, 0.7167 s). PerfectEffect root is rotated z = 90 deg in TapEffect.prefab.
- Root sprite `Hex.png` (192 px yellow hexagon, 1.92 u).
  - Scale: 0 → 0.7 at 5f (out-slope 2.889 per frame-unit) → 1.3 at 27f.
  - Alpha: 1 → 0.9953 at 14f → 0 at 25f.
- Four child groups "GameObject (0..3)", each holding one small Hex at a local offset.
  - Group positions are (0, -0.002).
  - Group rotations: groups 0 and 1 go 0 → +180 deg at 28f → +360 at 43f; groups 2 and 3 go negative. Each inner Hex counter-rotates.
  - Hex child start offsets: (0.552, 0.5), (-0.431, -0.527), (0.473, -0.468), (-0.502, 0.492). They scale by about 0.79 at 15f, then go to 0 at 30-34f.
  - Hex child scale: 0.4788 → 0.6 (groups 0, 1) or 0.8 (groups 2, 3) at 16f.
  - Child alpha matches the root.

**breakEffect.anim:** the same curves with `Star.png` (yellow star) sprites. breakGrEffect uses `Star_Pink` children and breakGdEffect uses `Star_Green` children; their root sprite is not animated (it stays the default).

**greatEffect.anim** (25f). GreatEffect root rotation z = 120.599 deg. Three ring groups with `Hex_Pink.png` (256 px):

| group | scale keys | Hex child scale | Hex child rotation | alpha |
|---|---|---|---|---|
| G0 | 0 → 0.69273 at 5f → 1.3 at 17f | 0.746 | 28.6 deg | 1 until 8f → 0 at 17f |
| G1 | 0 until 5f → 0.69273 at 6f → 1.8 at 19f | 0.5465 | 0 | 1 until 10f → 0 at 19f |
| G2 | 0 until 5f → 0.69273 at 7f → 2.5 at 21f | 0.3815 | -29.9 deg | 1 until 12f → 0 at 21f |

**goodEffect.anim:** `Hex_Green.png`. GoodEffect root scale 0.4086, rotation z = 120.088 deg.
- Root scale: 0 → 0.7 at 7f, held to 9f, → 0 at 24f.
- Three hexes move from 0 to (0.791, 0.439), (-0.018, -0.925), (-0.808, 0.465) at 9f, then back to 0 at 12f.

wmcx: `standardHitEffect` (`simaiRenderer.js:2299`) is a procedural approximation:
- decay 0.4 s; alpha ramps 0..0.125 and fades 0.67..1
- tint `#fffb00` at 0.5
- `centerSize = base*2.326*p^0.531`
- four satellites at `dis10 = poly(p)*10` rotating 5p rad
- `HexEffect` / `StarEffect` images

It has no separate great/good animations. **Deviation:** replicate MP's anims.

### 6.4 Hold effect particles (`Prefabs/Game/Hold_Effect.prefab`)
- At the button (radius 4.8), local scale 1.2. Loops with prewarm.
- Emission 10/s, lifetime 0.3 s, max 5 alive, speed 0, start size 1 u (× 1.2).
- **Size over lifetime** = 2 × curve (0 → 0.2245, 0.4386 → 0.8878, 1 → 1). Final diameter is about 2.4 u.
- **Alpha over lifetime:** keys (0, 0.0078), (0.0946, 0.541), (0.1428, 0.977), (0.5019, 1.0), (0.5965, 0.30085), (0.666, 0.3098), (1.0, 0). Linear gradient interpolation.
- Texture `CircleMiss.png`: 256 px thin white ring at about 92 px radius. Same content as wmcx `Skin/Shared/Effects/HoldEffect.png`.
- Colour: perfect (1, 0.890, 0) yellow; great (1, 0.70, 0.94); good (0.56, 1, 0.59).
- Deterministic canvas version: particles spawn at `tStart + k*0.1` and each lives 0.3 s, so at most 3 overlap.
- Blend: probably alpha blend (Sprites/Default); unverified, additive may look closer.

wmcx `standardHoldEffect` (2343):
- waves every 1/15 s, skipping every 4th slot
- wave life 0.22 s, size `nb*0.85 → nb*2.9`
- `lighter` blend

**Deviation:** use MP's 10/s emission with 0.3 s life.

### 6.5 Judge text (`JudgeTextDisplayer.cs`; `JudgePerfect.anim` / `JudgeBreak.anim`)
- Duration 21 frames.
- Scale: 1.2 → 1.0 over frames 0-4 (out-slope -3, flat in), then 1.0.
- Alpha: 1 until 10f, then linear to 0 at 16f.
- **Break perfect** ("break" trigger) with DisplayBreakScore (default true): a `judge_text_break_2600_shine` overlay over the break score sprite. It is enabled at frames 2, 6, 10 and 14 and disabled at frames 0, 4, 8, 12 and 16 (blinks in 2-frame steps). Its alpha also fades 10 → 16f.
- **Sprite selection** (`LoadTapSkin / LoadBreakSkin`, lines 142-270): `judge_text_perfect`, `_great`, `_good`, `_miss`, critical variants, `break_{score}` sprites.
- **Defaults:**
  - DisplayCriticalPerfect = false (show plain Perfect)
  - DisplayBreakScore = true
  - FastLateType = Disable
  - BreakFastLateType = Disable
- Hold: head judge text is hidden by default (DisplayHoldHeadJudgeResult = false). The final text appears at hold end.

### 6.6 Fast/late (`FastLateDisplayer.cs`)
- Same controller and animation as the judge text, using `fast.png` / `late.png` (223×82).
- Hidden on Miss or when Diff == 0. Off by default in MP. Expose a setting.

wmcx: `drawJudgeEffects` (2061) draws the judge text 20 units wide (`20*82/223` tall), offset 8 units inward from the effect point (about 0.18 n inward from the ring, i.e. at radius about 0.82 n vs MP's 0.79 n), rotated per button. **Minor deviation.**

```ts
function judgeTextFrame(ageFrames: number) {          // 0..21
  if (ageFrames > 21) return null;
  const scale = ageFrames < 4 ? hermite(1.2, 1.0, ageFrames / 4, /*m0*/ -3 * 4 / 0.2, /*m1*/ 0) : 1; // approx ease-out
  const alpha = ageFrames < 10 ? 1 : Math.max(0, 1 - (ageFrames - 10) / 6);
  return { radiusU: 3.8, scale, alpha };              // rotated with button, top outward
}
```

---------------------------------------------------------------------------------------------------

## 7. Judgement windows (`NoteDrop.cs:181-205`, `NoteLongDrop.cs:12-49`)

Unit is frames at 60 fps; windows are symmetric in |diff|.

**Tap, hold head, star head:**

| grade | window |
|---|---|
| Critical Perfect | ±1f |
| Perfect 2nd | ±2f |
| Perfect 3rd | ±3f |
| Great | ±4f |
| Great 2nd | ±5f |
| Great 3rd | ±6f |
| Good | ±9f |

- Beyond +9f (late) the note is a Miss (TooLateCheck). Earlier than -9f, input is ignored.
- Mine: ±3f.

**Touch** (`TouchDrop.cs:436-460`): 9 / 10.5 / 12 / 13 / 14 / 15 / 18f. Hits earlier than 9f are ignored; the rest are graded as "late"-side.

**Slide** (`SlideBase.cs:375-400`), modern:
- `ext = min(stay_ms/4, 22f)`; perfect windows are 14f + ext, split into ×1/3, ×2/3 and ×1.
- Great 21 / 25 / 29f; Good 36f.
- Classic slide: 4 / 8 / 12 / 16 / 20 / 24f.

**Hold:**
- head ignore 6f; tail ignore 12f; release forgiveness 2f
- classic hold end perfect: fast 9f, late 14f; overrun allowed 20f

**JudgeGrade enum:** Miss 0, LateGood, LateGreat3rd, LateGreat2nd, LateGreat, LatePerfect3rd, LatePerfect2nd, Perfect 7, FastPerfect2nd, FastPerfect3rd, FastGreat, FastGreat2nd, FastGreat3rd, FastGood, TooFast. IsFast is `diff < 0`.

**JudgeStyle conversions** (`NoteDrop.cs:334-472`): MAJI, GACHI and GORI remap grades.

**Autoplay** (`NoteDrop.Autoplay:284-311`): judged at `now - T >= -1/60` as Perfect (Diff 0). The tap is removed in that frame and the effect starts. For playback rendering, the effect start time is therefore T - 1/60, or simply T.

wmcx: the judge engine is in `engine/judgeEngine.js`. In playback, `handleTapOrStarCompletedOrTriggered` removes the tap at noteT <= 0, then queues the hit effect and judge text.

---------------------------------------------------------------------------------------------------

## 8. Skin PNG names relied on (wmcx `/tmp/refs/wmcx/Skin`, same names as MP `StreamingAssets/Skins/default`)

- **TapSkins:** tap, tap_each, tap_break, tap_ex, tap_mine, tap_break_mine
- **HoldSkins:** hold, hold_each, hold_break, hold_ex, hold_on, hold_each_on, hold_break_on, hold_off, hold_mine, hold_mine_on, hold_break_mine, hold_break_mine_on
- **StarSkins:** star, star_each, star_break, star_double, star_each_double, star_break_double, star_ex, star_ex_double, star_mine, star_mine_double, star_break_mine, star_break_double_mine (wmcx also has star_pink)
- **Shared/NoteGuideSkins:** Normal, Each, Break, Slide, Mine, EachLine1-4, Hold_*_End
- **Shared/JudgeTextSkins:** judge_text_* (perfect, great, good, miss, critical, break_*), fast, late. wmcx adds judge_text_{good, great, perfect}_{fast, late}.
- **Shared/Effects:** HexEffect (192, the equivalent of MP Hex), StarEffect (192), HoldEffect (256, the equivalent of CircleMiss), ColorBall, outline. MP also has Hex_Pink and Hex_Green (256) and Star_Pink and Star_Green, which wmcx lacks: tint HexEffect/StarEffect to substitute.

## 9. Open uncertainties
- Hold particle shader and blend mode were not confirmed.
- Unity weighted or auto tangents are approximated as Hermite with the listed slopes.
- The breakGr/Gd root sprite is not animated, so its visibility is unclear.
- EachLine4 is a full ring in the image.
- The end-marker sprite name pattern (Hold_*_End) has a variant per type.
- MajdataView was not compared.
