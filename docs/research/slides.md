# maimai DX SLIDE notes — implementation spec (MajdataPlay-exact)

Target: a TypeScript Canvas2D renderer whose slides look identical to **MajdataPlay** (the authority).
Deviations of web-mai-chart-x (wmcx) are listed in §13.

Deliverables next to this file:

| File | What it is |
|---|---|
| `slide_geometry.ts` | A **line-by-line port** of MajdataPlay's slide pipeline: simai → slide code → parametric path → arrows / star poses / judge areas / SlideOK / const. Drop it in the project and call `buildSlide(["1-4","4q7"])`. It is the normative reference; this document explains it. |
| `slide_tables.json` | The 41 predefined judge tables, extracted verbatim from `SlideTables.cs:110-785`. Push them into `PREDEFINED` before calling `buildSlide`. |
| `slide_gen.ts` | Regenerates `slide_geometry.json` and prints validation (`bun run slide_gen.ts`). |
| `slide_geometry.json` | Pre-computed output for **every legal single-segment simai slide** (608 entries: all start keys × all shapes × all ends) plus wifi data. The coordinates are normalised. Use it as a lookup table, or as test fixtures for your own port. |

Path abbreviations used in citations:
- `G/` = `MajdataPlay/Assets/Scripts/Scenes/Game/`
- `P/` = `G/Misc/Parsing/`
- `NB/` = `G/NoteBehaviours/`

---

## 0. Coordinate system and units

* MajdataPlay works in Unity world units: **R = 4.8**, the judgement-ring radius (`P/SlideGeo.cs:15`). One unit is 100 px, so the ring radius is 480 px on the 1080-px playfield.
* x points right and **y points up**. Angles are radians, counter-clockwise positive, with 0 = +x.
* **Button k (1..8) sits at angle θ_k = π(5/8 − k/4) = 112.5° − 45°·k** (`P/SlideGeo.cs:40-44`). Buttons are numbered clockwise:
  - 1 → 67.5°
  - 2 → 22.5°
  - 3 → −22.5°
  - 4 → −67.5°
  - 5 → −112.5°
  - 6 → −157.5°
  - 7 → 157.5°
  - 8 → 112.5°
* **Normalised (JSON):** every length is divided by R, so the ring radius is 1. Rotations are unchanged.
  - Canvas mapping (y down): `px = cx + x·ringPx`, `py = cy − y·ringPx`.
  - A Unity rotation `rotZ` (CCW, degrees) becomes canvas `ctx.rotate(−rotZ·π/180)`.
* **Sprite sizes:** a sprite of `w×h` px is drawn at `w/100 × h/100` units, so the normalised size is `w/480 × h/480` of the ring radius. Multiply by `ringPx` (sprites are pixels-per-unit 100: `CustomSkin.cs` `CreateOutlinedSprite`, `pixelsPerUnit = 100·packedScale`).

---

## 1. Simai slide syntax (what the parser accepts)

### 1.1 Shapes (`P/SimaiSlideTranslator.cs:12-49, 154-225`)

`rel(a,b) = (b − a) mod 8`, in 0..7. The "upper half" is the keys {7, 8, 1, 2}.

| simai | meaning | legality | slide code |
|---|---|---|---|
| `s-e` | straight line | rel(s,e) ∈ 2..6 (neighbour or same key is illegal) | `sKe` |
| `s>e` | along the ring, clockwise if s is in the upper half, else counter-clockwise | any e (e = s → full circle) | upper: `sQ9Ke`, else `sP9Ke` |
| `s<e` | opposite of `>` | any e | upper: `sP9Ke`, else `sQ9Ke` |
| `s^e` | shorter way along the ring | rel ∉ {0, 4} | rel < 4: `sQ9Ke` (CW); rel > 4: `sP9Ke` |
| `sve` | via centre | rel ≠ 4 | `sCKe` |
| `spe` | around the centre circle, CCW | any | `sP0Ke` |
| `sqe` | around the centre circle, CW | any | `sQ0Ke` |
| `sppe` | big loop around side circle c = wrap(s+2), CCW | any; travel t = rel(s,e) | t ∈ {3,4}: `sPcPcKe` (an extra full turn), else `sPcKe` |
| `sqqe` | mirror of pp: c = wrap(s−1), CW | any; t = rel(e,s) | t ∈ {3,4}: `sQcQcKe`, else `sQcKe` |
| `sse` | zig-zag (S) | rel = 4 only | `sB{s−2}B{s+2}Ke` |
| `sze` | zig-zag (Z) | rel = 4 only | `sB{s+2}B{s−2}Ke` |
| `sVme` | L / "big V" via ring key m | rel(s,m) ∈ {2,6}; if 6: rel(s,e) ∈ 1..4; if 2: rel(s,e) ≥ 4 | `sAmKe` |
| `swe` | wifi (fan) | rel = 4 only; never part of a chain | **not slide code**: prefab `WifiDrop` (§10) |

`wrap(k) = ((k−1) mod 8) + 1`. Raw slide code may also be written directly in a chart: if the 2nd char is one of `ABCPQK`, the segment is slide code (`P/SimaiSlideTranslator.cs:18`, `IsSingleSlideCode`).

### 1.2 Chains (connection slides), e.g. `1-4q7-2[8:3]`

* Each segment starts on the key where the previous one ended (`TranslateChain`, `P/SimaiSlideTranslator.cs:50-82`). Otherwise it is a syntax error.
* **The whole chain is one slide object** (`G/NoteLoader.cs:1162-1168`): one guide star travels the whole chain, there is one judge queue, one SlideOK and one judgement.
  - Chain slide code: concatenate, and turn every inner `K` into `A`. Example: `1-4`+`4q7` → `1A4Q0K7`.
  - Judge areas are computed on this joined path (`P/SlideDataBuilder.cs:442`).
  - Arrows are built **per segment** in the default "Classic" path style (§5.3).
* Wifi cannot be in a chain (`G/NoteLoader.cs:1141-1145`).
* Duration rule for chains (`G/NoteLoader.cs:1100-1137`). Either **every** segment has a `[...]`, or **only the last** has one (it then covers the whole chain). Any other mix is a "SLIDE CHAIN ERROR". The total `SlideTime` is the sum. **MajdataPlay moves the star at one constant pose-rate over the whole chain; per-segment durations only add up** (see §8.3; this is a deliberate simplification).

### 1.3 `*` groups (same-head slides)

`1-5*-3*>7[4:1]`: every `*` part shares the head tap (same key, same time). Each part is an independent slide (own star, arrows, SlideOK). Only the first part draws the head (`DrawsHead`, `G/NoteLoader.cs:1129`).

### 1.4 Durations (MajSimai; the DLL's XML docs are the only source, behaviour matches wmcx `decode.js:253 parseSlideTime`)

| form | wait before the star moves (`StartTiming − Timing`) | travel time (`Length`) |
|---|---|---|
| `[a:b]` | 1 beat = 60/bpm | (240/bpm)·b/a |
| `[B#a:b]` | 60/B | (240/B)·b/a |
| `[B#s]` | 60/B | s seconds |
| `[#s]` (alias `[bpm#s]`) | 1 beat at current bpm | s seconds |
| `[w##s]` | w seconds | s seconds |
| `[w##a:b]` | w seconds | a:b at current bpm |
| `[w##B#a:b]` | w seconds | a:b at bpm B |

In a chain with per-segment brackets, **the wait comes from the first bracket that sets one**, and the lengths add up.

### 1.5 Flags

* `b` anywhere in the slide body (e.g. `1-5b[4:1]`) marks a **break slide**: `note.IsSlideBreak` uses break sprites and the break material.
* Head flags (`1b-5`) belong to the tap.
* `?` / `!` after the start key (e.g. `1?-5`) remove the head tap: no tap star is created (`G/NoteLoader.cs:1584`, `note.Head is SimaiNote`). The guide star still fades and scales in during the wait as in §8.2. Separately, `IsSlideNoHead` (`NB/SingleSlideBase.cs:87-90`) is a **user mod** (`_isSlideNoHead`, `G/NoteLoader.cs:1625`), not chart syntax: it skips the star's fade/scale-in.
* `m` (mine) uses mine sprites.
* **Each colour (yellow):** `IsEach = !isMine && (isEach || multiple > 1)` (`G/NoteLoader.cs:1619`). `isEach` means another slide/note shares this timing point (`NoteCreateHelper.IsEachNote`). Sprite priority: break > each > normal (`NB/SingleSlideBase.cs:381-414`).

---

## 2. Slide code: grammar and path construction

### 2.1 Grammar (`P/SlideCodeParser.cs:12-92`)

```
code   := digit cmd+          ; first char = start key (A node), must end with  K digit
cmd    := 'A' digit+ | 'B' digit+ | 'C' | 'P' digit+ | 'Q' digit+ | 'K' digit
A k    : ring node (button k)                 B k : B node (radius GROUP_B_RADIUS, same angle as A k)
C      : centre (no digit)                    K k : end node (= A k), must be last
P n    : orbit circle n counter-clockwise     Q n : orbit circle n clockwise
         n = 0 centre circle, 1..8 side (ppqq) circles, 9 judgement ring
"P33"  : a letter followed by several digits repeats the command (= P3 P3)
```

### 2.2 Geometry constants (`P/SlideGeo.cs:15-34`)

| name | formula | value (units) | normalised |
|---|---|---|---|
| R | 4.8 | 4.8 | 1 |
| CENTER_RADIUS (circle 0) | R·cos(3π/8) | 1.836880 | 0.382683 |
| GROUP_B_RADIUS | CENTER_RADIUS / cos(π/8) | 1.988225 | 0.414214 |
| b | cos(π/8)/2 | — | — |
| a | 1 − b | — | — |
| s | (a² + b² − 2ab·cos(π/4)) / (2a − 2b·cos(π/4)) | — | — |
| PPQQ_RADIUS | R·b | 2.217311 | 0.461940 |
| TRANSFER_RADIUS | R·(b + s) | 3.935893 | 0.819978 |
| EDGE_TRANSFER_RAD | π/4 | — | — |
| PPQQ_TRANSFER_RAD | acos((s² + b² − (a−s)²)/(2bs)) | 0.363486 rad | — |
| DEFAULT_DISTANCE (arrow spacing) | R·π/32 = ring circumference / 64 | 0.471239 | 0.0981748 |
| EPS / EPS_RAD | 1e−4 / 0.002 | | |

Circles (`P/SlideGeo.cs:88-103`):
* circle 0: centre (0,0), radius CENTER_RADIUS.
* circle 9: centre (0,0), radius R.
* circle k = 1..8: centre `polar(PPQQ_RADIUS, π(3/4 − k/4))`, radius PPQQ_RADIUS. It passes through the origin and the D_k panel. Example: circle 3 is centred at (+2.217, 0).

Helpers:
* `calcTangentAngle(p, circle, ccw) = IEEERem(phase(p − c) ± acos(r/|p − c|), 2π)`, with + for ccw (`:108`).
* `transferOutData(k, ccw)` (`:121`):
  - ppqqRad = π(3/4 − k/4).
  - ccw: start = ppqqRad − PPQQ_TRANSFER_RAD, end = ppqqRad + π/4. cw: the signs flip.
  - Returns the transfer circle (centre `polar(R − TRANSFER_RADIUS, end)`, radius TRANSFER_RADIUS), `IEEERem(start)` and `IEEERem(end)`.
* `IEEERem(x, y) = x − y·roundHalfEven(x/y)` (C# `Math.IEEERemainder`).

### 2.3 Segments (`P/Slide/Segments/*.cs`) and the path (`P/Slide/ParametricSlidePath.cs`)

* **Line:**
  - point = a + (b − a)·t;
  - tangent = normalised (b − a);
  - length = |b − a|.
* **Arc** (circle, start, end):
  - angle = start + t·(end − start), linear and **without wrapping**;
  - point = c + polar(r, angle);
  - tangent = polar(1, angle)·i if start < end, else polar(−1, angle)·i;
  - length = |end − start|·r.
* **Circle** (full turn): same as an arc of ±2π from start; length = 2πr; the current point is unchanged.
* **Path:**
  - AccumulatedLengths[i] and Fractions[i] = acc[i]/total;
  - `segmentAt(t)` = first segment with `Fractions[idx] ≥ t` (C# `Array.BinarySearch`), local t = (t − F[idx−1])/(F[idx] − F[idx−1]); t ≤ 0 → seg 0 at 0; t ≥ 1 → last segment at 1;
  - **`pointAt(t)` uses arc-length fraction t**.
* `endShape()`: last segment Circle/Arc → `CircleCCW` if ccw (arc end > start), else `CircleCW`; otherwise `Straight` (`:159`).

### 2.4 Builder operations (`P/Slide/SlidePathConstructor.cs`)

```ts
arcToAngle(center, endRad, ccw, skipIfZero):            // :100
  r = |cur − center|; startRad = phase(cur − center)
  if |IEEERem(endRad − startRad, 2π)| < 0.002:
       if skipIfZero: return
       endRad = startRad ± 2π                          // same angle ⇒ a FULL extra turn
  else if ccw && startRad > endRad: startRad −= 2π
  else if !ccw && startRad < endRad: startRad += 2π
  push Arc(circle(center, r), startRad, endRad); cur = arc.pointAt(1)
arcToTangentTowards(target, center, ccw):              // :158
  endRad = calcTangentAngle(target, circle(center, |cur − center|), !ccw); arcToAngle(center, endRad, ccw, false)
tangentToCircle(circle, ccw): lineTo(circle.c + polar(circle.r, calcTangentAngle(cur, circle, ccw)))   // :75
fullCircle(center, ccw): push Circle(circle(center, |cur − center|), phase(cur − center), ccw)            // :182
externTangentTransfer(curCenter, target, ccw):         // :208
  d = |cur − curCenter|
  if |d − target.r| < 1e-4: endRad = phase((target.c − curCenter)·(ccw ? −i : i))
  elif target.r > d:        endRad = calcTangentAngle(curCenter, circle(target.c, target.r − d), ccw)
  else:                     endRad = calcTangentAngle(target.c, circle(curCenter, d − target.r), !ccw)
  arcToAngle(curCenter, endRad, ccw, false); lineTo(target.c + polar(target.r, endRad))
```

### 2.5 Parser transitions (`P/SlideCodeParser.cs:110-268`)

Start at `pointA(startKey)`. For each command, act on the pair (previous, current):

| prev → cur | action |
|---|---|
| node → node | identical command, or points within 1e-6: nothing. Else `lineTo(node)` |
| node → orbit n | the node is ON the circle (`abs(dist − r) < 0.1`): nothing. If prev is an `A` node and n = 9, mark the **last** segment `ForceAlign`. The node is inside the circle: error. Else `tangentToCircle(circle n, ccw)` |
| orbit → node | the node is on the circle: `arcToAngle(c, phase(node − c), ccw, false)`. Else `arcToTangentTowards(node, c, ccw)` then `lineTo(node)` |
| orbit → orbit | must be the same direction. Same n: `fullCircle`. Mixing 0 and 9: error. To 9: `[tc, s, e] = transferOutData(prev, ccw)`, then `arcToAngle(prevC, s, ccw, false)`, then `arcToAngle(tc.c, e, ccw, false)`, then mark the last segment `SmoothAlign`. From 9: `[tc, s, e] = transferOutData(cur, !ccw)`, then `arcToAngle(0, e, ccw, true)`, then `arcToAngle(tc.c, s, ccw, false)`. Otherwise `externTangentTransfer` |

A worked example of the "same-angle ⇒ full turn" rule: `1>1` = `1Q9K1` is a full circle (63 arrows), and `1p1` is a full loop around the centre circle.

### 2.6 Chart rotation and mirror (`P/SlideCodeShape.cs`)

* **Rotate by d keys clockwise** (`:47, :96`): A/B/K keys k → `((k−1+d) mod 8) + 1`. Side circles 1..8 rotate the same way. Circles 0 and 9 and `C` are unchanged. `G/NoteLoader.cs:1573` rotates the code before parsing (`GetSlideRotation`).
* **Mirror about the A1–C–A5 axis** (`:74, :110`): keys k → `((8 − (k−1)) mod 8) + 1`. P ↔ Q swap. Side circle k → `((2 − k) mod 8) + 1`.
* The geometry is rotation-invariant, so **you may compute a slide once for start key 1 and rotate all points by −45°·(start−1)**. The JSON nevertheless contains every start key.

---

## 3. Arrows: count, spacing, orientation

### 3.1 `BuildArrowData` (`P/SlideDataBuilder.cs:25-86`), exact port

```ts
const res = []; let cur = 0, si = 0; const total = path.length();
while (cur < total) {
  const t = cur / total;
  let pt = path.pointAt(t), tg = path.tangentAt(t);
  if (path.segmentAt(t).seg.isCurve && cur > 0) tg = normalize(pt − res.at(-1).p); // ARC ARROWS POINT ALONG THE CHORD
  res.push({ p: pt, dir: tg, len: cur });
  let next = cur + path.segs[si].arrowDistance;           // default R·π/32
  if (si < nSeg − 1 && next >= path.acc[si]) {            // about to cross into the next segment
    if (path.segs[si+1].marker === SmoothAlign) {         // ppqq → judgement ring transfer
      const delta = path.acc[si+1] − cur, n = roundHalfEven(delta / DEFAULT_DISTANCE);
      path.segs[si+1].arrowDistance = delta / n; next = cur + delta / n;   // arrows land exactly on the ring arc start
    }
    if (path.segs[si].marker === ForceAlign)              // line → ring at an A node (e.g. 1A7 then Q9…)
      next = path.acc[si] + path.segs[si+1].arrowDistance;
    si++;
  }
  cur = next;
}
res.push({ p: path.pointAt(1), dir: path.tangentAt(1), len: total });   // path end
```

* Arrows are spaced **evenly along arc length, 0.4712 units (1/64 of the ring circumference)**, continuing across segment joints (spacing carries over).
* `res[0]` (path start) and `res.at(-1)` (path end) are **never drawn**; they are poses only.
* **Conditional last arrow** (`:101`): `cond = end.len − res.at(-2).len ≤ DEFAULT_DISTANCE/2` (0.2356 u = 23.56 px). On a standalone slide, a conditional last arrow is **hidden** (and the star skips it).
* Drawn arrows = `res[1 .. n−2]`, minus `res[n−2]` if `cond` (`NB/ExtendSlideDrop.cs:191-197`). Their order is the **bar index** used by the hide-progress numbers.
* Orientation:
  - line arrows: the exact tangent;
  - arc arrows: the chord from the previous arrow (`res.at(-1)`), so they lag the tangent by half the step angle. Example: `1>3`'s first arrow has rotZ 154.69°, against a tangent of 157.5°. This is intentional ("official cabinet does this", comment at `:42-44`).

### 3.2 Arrow counts (shown) for start key 1, verified against the prefab arrow counts

All drawn-arrow counts were checked against `Slide_*.prefab` (the hand-made official-like prefabs). Matches, by end key 1..8:

| shape | end 1 | end 2 | end 3 | end 4 | end 5 | end 6 | end 7 | end 8 |
|---|---|---|---|---|---|---|---|---|
| `>` (Q9) | 63 | 7 | 15 | 23 | 31 | 39 | 47 | 55 |
| `-` | — | — | 13 | 18 | 19 | 18 | 13 | — |
| `pp` | 35 | 28 | **21** (prefab 22) | 49 | 49 | 48 | 46 | 41 |
| `p` | 33 | 30 | 27 | 24 | 21 | 42 | **39** (prefab 40) | 36 |
| `v` | **19** (prefab 20) | 19 | 19 | 19 | — | 19 | 19 | 19 |

* `V` (via 7): end 2 → 32, end 3 → 34, end 4 → 32, end 5 → 28 (all match).
* `s`: **29** (prefab 30).

The four ±1 mismatches are prefab artefacts. MajdataPlay ships with `IsSimaiSlideTranslated = true` (`G/NoteLoader.cs:47`), so the **parametric count is what users see**; follow it.

### 3.3 Connection slides: path style (`G/NoteLoader.cs:53` default **Classic**; `G/Utils/ExtendSlideHelper.cs:98-121`; `P/SlideDataBuilder.cs:129-201`)

* **Classic (default):**
  - Each simai segment gets its own `BuildArrowData`, exactly as if it were a standalone slide, so arrows overlap the standalone shape.
  - A trailing "rounding arrow" closer than 1e-4 to the segment end is dropped.
  - **No arrow at the joints**, but the star passes through each joint pose.
  - The conditional last arrow is hidden **only on the final segment**; inner segments keep theirs.
* **Medium:** like Classic, except that a joint between two judgement-ring arcs gets an arrow (direction = chord from the previous arrow).
* **Perfect:** a single `BuildArrowData` on the joined path.
* Lengths stay cumulative along the chain. Judge areas always come from the joined path.
* Reference (unit test `ExtendSlideHelperTests.cs:206-212`): `1^2^3` Classic has 14 shown arrows and 17 star poses. Medium has 15 shown arrows and 17 star poses.

---

## 4. Poses: arrow rotation, star rotation

* **Arrow pose** (`G/Utils/ExtendSlideHelper.cs:22-33`): `rotZ = 180 + degrees(phase(dir))`, measured CCW. The **slide.png sprite points LEFT** (its chevron tip is on the left), so rotZ 0 means it points left.
  - Canvas: `ctx.translate(px,py); ctx.rotate(−rotZ·π/180); drawImage(arrow, −w/2, −h/2, w, h)`.
  - Equivalently, rotate the sprite so its tip points along `dir`.
* **Star pose** (`NB/ExtendSlideDrop.cs:181-186`):
  - star poses = arrow raw data minus the conditional last arrow (`IsStarPose`, `ExtendSlideHelper.cs:264`). Classic chains also include the joint poses;
  - **star rotation = rotZ + 18°**, which aligns a point of the 5-point star with the direction of travel (the star sprite's "up" tip, rotated);
  - between poses the rotation is `Quaternion.SlerpUnclamped`, which for a z-only rotation is the shortest-arc angle interpolation.
* The JSON gives `arrows[i] = [x, y, rotZdeg (0..360), pathLen]` and `stars[i]` likewise (add 18° yourself).

---

## 5. Judge areas, slide const, judge time

You need these for (a) hiding arrows during autoplay or play and (b) the slide const. The const decides when SlideOK appears and the judge window.

### 5.1 Generated table (`P/SlideDataBuilder.cs:442-579` + `ExtendSlideHelper.cs:155-253`)

1. **Sampling:** sample `count = roundHalfEven(total / (R/48))` points at t = i/count.
2. **Zone test** for each point:
   - C zone: |p| < R·55/480.
   - Else for j = 0..7, with φ = π(3/8 − j/4):
     - A_j zone: disc radius R·80/480 at `polar(R·440/480, φ)`;
     - B_j zone: disc radius R·45/480 at `polar(R·210/480, φ)`;
     - **A is tested before B for each j.**
3. **Node list:** record enter/leave. The "closest point" of a zone is the midpoint of its enter and leave lengths. Append the last zone with length = total, then set the first node's length to 0.
4. **Expand each consecutive pair (prev → next)** with the lookup table `SlideAreaLookup` (`:271-424`, ported verbatim in the TS). Each lookup entry gives fractional push/finish positions and inserted OR-areas (e.g. `A2|B2`).
5. **Fix the last two areas:**
   - second-to-last `finish = total − lastDist`, where lastDist is:
     - 175/480·R when the path ends with an arc;
     - 130/480·R when it ends with a line coming from an A zone;
     - 159/480·R otherwise;
   - last area = (total, total).
6. **Convert lengths to arrow-progress counts** (`ExtendSlideHelper.cs:186-213`):

   ```ts
   let ai = 1, last = 0; const finalMax = cond ? n − 7 : n − 6;   // n = raw arrow count incl. start/end
   for (i in areas except last) {
     target = last + 0.33·(area.push − last);  while (raw[ai].len <= target) ai++;  last = area.push;
     progressOn = max(ai − 1, 2);
     target = last + 0.33·(area.finish − last); while (raw[ai].len <= target) ai++;
     progressFinish = min(ai − 1, finalMax); last = area.finish;
   }
   lastArea.progressOn = lastArea.progressFinish = n;
   ```

7. **Skippable flag:** if there are ≤ 3 areas, area[1] (or area[0] when there are only 2) is not skippable (`NB/ExtendSlideDrop.cs:155-164`).
8. **Slide const** (`ExtendSlideHelper.cs:278-292`): find the fractional **star-pose index** where the path length equals `areas[^2].finish`:
   - `const = 1 − idx/(starCount − 1)`.
   - Because the star moves at a constant number of poses per second, this is a share of time, not of length.

### 5.2 Predefined tables override (`G/Utils/SlideTables.cs`, data in `slide_tables.json`)

* `FindTableBySlideCode(rotatedCode)` (`:862-905`):
  1. Normalise the code to start at key 1 (rotation r).
  2. Look up `slideCode`. If there is no match, look up its **mirror**.
  3. If found, mirror the sensors about A1 (`k → (1−k) mod 8 + 1`, for A and B groups), then rotate by r.
* Tables cover:
  - circle1–8 (`1Q9Kk`);
  - line3–7 (`1Kk`);
  - v1–v8 (`1CKk`, no v5);
  - ppqq1–8 (`1P3Kk`; 4 and 5 are `1P3P3Kk`);
  - L2–5 (`1A7Kk`);
  - s (`1B7B3K5`);
  - pq1–8 (`1P0Kk`).
* Mirror matching makes `<`, `qq`, `q`, `z` and the mirrored V use them too.
* A chain whose joined code happens to equal a table shape also matches. Example: `1-7-5` → `1A7K5` = L5.
* When a table matches, **its judge queue and its `Const` (modern) / `ClassicConst` (classic) are used**; the generated ones are ignored (`NB/ExtendSlideDrop.cs:114-128`).

The judge timing uses whichever const applies:

```
JudgeTiming      = StartTiming + Length·(1 − const)     // perfect frame
LastWaitTimeSec  = Length·const                           // time between the perfect frame and End()
```

Selected constants (modern / classic):

| shape | constants |
|---|---|
| circle2 | .465 / .5293 |
| circle3 | .233 / .2726 |
| circle4 | .155 / .1836 |
| circle5 | .116 / .1384 |
| circle6 | .093 / .1111 |
| circle7 | .078 / .0927 |
| circle8 | .066 / .0796 |
| circle1 | .058 / .0697 |
| line3 / line7 | .182 / .2106 |
| line4 / line6 | .19 / .2106 |
| line5 | .152 / .191 |
| v | .15–.185 / .191 |
| L | ~.1 / .12–.145 |
| s | .13 / .1296 |
| wifi | .16287 (modern) / .2106 (classic) |

Full data is in `slide_tables.json`.

### 5.3 Judge windows (for completeness; `G/NoteBehaviours/NoteLongDrop.cs:12-32`, `SlideBase.cs:365-420`)

Frame f = 1/60 s. Modern mode:
* ext = min(LastWait·1000/4, 22f).
* Perfect window = 14f + ext, split into thirds: Critical ≤ 1/3, P2 ≤ 2/3, P3 ≤ 1.
* Great: 21f / 25f / 29f.
* Otherwise Good. Too late = Length + 36f.

Classic mode: both fast and late use 4/8/12f (Perfect tiers) and 16/20/24f (Great tiers).

---

## 6. SlideOK (the "Just" text at the end)

### 6.1 Type and pose (`G/Utils/ExtendSlideHelper.cs:17-70, 221-247`)

`endButton = lastArea.sensorA + 1`. It comes from the **generated** queue's last area (always an A zone).

| end shape | okType | pose (units) |
|---|---|---|
| CircleCCW (arc ending CCW, `P`/`<`-type) | `CircleL` | pos = polar(4.62, π(2 − end)/4), rotZ = 360 − 45·end |
| CircleCW | `CircleR` | pos = polar(4.62, π(3 − end)/4), rotZ = 405 − 45·end |
| Straight, end > 4 | `StraightL` | pos = endPoint − dir·2.05; rotZ = deg(phase(dir)) + 180 |
| Straight, end ≤ 4 | `StraightR` | pos = endPoint − dir·2.05; rotZ = deg(phase(dir)) |

Here dir = the true tangent at the path end and 4.62 = R·462/480. Normalised: radius 0.9625, offset 0.42708.

Unit-test anchors:
* `1>3` → CircleR at (4.62, 0), rotZ 270.
* `1<3` → CircleL, rotZ 225.
* `1-3` → StraightR.

### 6.2 Sprite choice (`NB/SlideOK.cs:74-263`, `CustomSkin.cs:656`)

* **Index:** `Shape (Curv 0, Str 1, Wifi 2) + (R ? 0 : 3) + judgeOffset`.
  - Suffixes: `{curv_r, str_r, wifi_u, curv_l, str_l, wifi_d}`.
  - `IsJustR = okType ∈ {StraightR, CircleR}` (`NB/ExtendSlideDrop.cs:216-221`).
* **File names:**
  - `just_<s>.png` = Critical Perfect;
  - `just_<s>_p` = Perfect;
  - `_fast_p`, `_fast_gr`, `_fast_gd`, `_late_p`, `_late_gr`, `_late_gd`;
  - `miss_<s>`, `toofast_<s>`.
  - For an autoplay player you only need `just_*`.
* **Sizes** in the MajdataPlay default skin (`StreamingAssets/Skins/default/SlideOKSkins`): curv 410×180, str 428×140, wifi 668×188 px. The anchor is the sprite centre.

### 6.3 Animation (`Animation/NoteEffects/SlideAnims/*.anim`; `NB/SlideOK.cs:146-178`)

Alpha keys use clamped-auto tangents with zero slope at the keys, so each ramp is smoothstep-like.

* **StarOver** (modern, normal): alpha 0 at 0 s → 1 at 0.0333 s, holds to 0.2833 s, → 0 at 0.4167 s.
* **BreakStarOver** (modern, perfect + break): same alpha. The material switches to ShineMaterial (ColorAdjustEffect: rgb·Brightness, contrast 0.79). `_Brightness` alternates 0.9 ↔ 1.6 every 0.0333 s (2-frame flashes).
* **ClassicStarOver:** alpha 0 → 1 in 0.0333 s, holds to 0.4167 s, → 0 at 0.5 s. Brightness 1.5 → 1 → 1.5.
* The object hides at 0.5 s.
* SlideOK is drawn **above** slides, stars and taps (`NoteLayer.SlideOK`).

---

## 7. Sprites, colours, sizes

| asset (MajdataPlay default skin) | px | units | normalised (/480) | notes |
|---|---|---|---|---|
| `SlideSkins/slide.png`, `slide_each.png`, `slide_break.png` (+ `slide_mine`, `slide_break_mine` in other skins) | 70×94 | 0.70×0.94 | 0.1458×0.1958 | tip points LEFT; scaled by user `SlideScale` (default 1) |
| `StarSkins/star.png`, `star_each.png` | 139×139 | 1.39 | 0.2896 | guide star; also `star_break.png` 126, `star_mine`, `star_break_mine` |
| `WifiSkins/wifi_{0..10}.png` (+ `_each`, `_break`, `_mine`, `_break_mine`) | 111×68 … 653×313 | | | see §10 |

* **Arrow alpha** follows §8.1.
* **Break:** after fade-in completes, arrows switch to `BreakMaterial` (`BrightnessAdjustAnimate.shader:61-83`). The break **star** gets the material from the start (`NB/SingleSlideBase.cs:426-429`). With T = elapsed real time in seconds:

  ```
  S = sin(12.5·T)                               // _Time.x/0.0008·0.2 = 12.5·T  (≈1.99 Hz)
  brightness = 0.95 + max(0.65·S, 0)
  contrast   = 1 + min(−0.55·S, 0)              // = 1 − 0.55·max(S,0)
  rgb' = lerp(0.5, rgb·brightness, contrast); alpha unchanged
  ```

  In Canvas this is **exactly** `ctx.filter = \`brightness(${brightness}) contrast(${contrast})\``. CSS contrast(c) = lerp(0.5, x, c), applied after brightness. Pre-render a few tinted copies if `filter` is too slow.
* **Sort order** (`G/NoteLoader.cs:1629-1640`, `NB/SingleSlideBase.cs:419`):
  - within a slide, **earlier arrows draw on top** (SortOrder decrements per bar);
  - in Modern sort mode, **earlier slides draw on top** of later ones;
  - stars are on the SlideStars layer, above all arrows;
  - Canvas: iterate slides latest-first, and within a slide draw arrows from last to first.

---

## 8. Timeline (one slide, absolute time t in seconds)

Definitions:
* `Timing` = head tap time.
* `StartTiming` = Timing + wait (the star starts moving).
* `Length` = travel time.
* `ArriveTiming = StartTiming + Length`.

### 8.1 Arrow fade-in (`NB/ExtendSlideDrop.cs:74-95`, `NB/SlideBase.cs:866-903`)

```ts
const NoteSpeed = 107.25 / (71.4184491 * Math.pow(tapSpeed + 0.9975, -0.985558604)); // GamePlayManager.cs:868
const Speed = Math.abs(NoteSpeed * hSpeed);                    // hSpeed = chart HS multiplier, default 1
const fadeIn     = Timing − 3.926913 / Speed + slideFadeInOffset;  // tapSpeed 8.0 → 0.300 s lead; 7.5 → 0.317 s
const completed  = Timing − 0.05;
const dur        = clamp(completed − fadeIn, 0, 0.2);
const cutoff     = fadeIn + dur;
function arrowAlpha(t) {
  if (t < fadeIn) return 0;                                    // not drawn
  if (t > completed) return 1;                                 // + break material from here on
  if (t > cutoff) return 0.5;                                  // FadeInMaxAlpha (wifi: 1.0)
  return (1 − (cutoff − t) / dur) * 0.5;                       // linear 0 → 0.5 over ≤ 0.2 s
}
```

The arrows appear at `fadeIn`, ramp to 50 % over at most 0.2 s, hold at 50 %, then **snap to 100 % 50 ms before the head time**. Wifi uses the same curve with max 1.0, so it ramps straight to 1.

### 8.2 Guide star (`NB/SingleSlideBase.cs:42-138`)

```ts
if (t <= Timing) hidden;                                         // State Inited
else if (t <= StartTiming) {                                     // State Scaling (only for a head part, not for IsSlideNoHead)
  a = clamp(1 − (StartTiming − t)/(StartTiming − Timing), 0, 1); // 0 → 1 linearly from head time to start
  alpha = a; scale = modern ? a + 0.5 : 1 + a/2;                 // modern: 0.5 → 1.5 ; classic: 1 → 1.5
  pose = starPoses[0]  (position + rotation rotZ+18)
} else {                                                         // Running (alpha 1, scale 1.5)
  p = clamp((t − StartTiming)/Length, 0, 1);
  f = (starPoses.length − 1)·p; i = floor(f); u = f − i;
  pos = lerp(starPoses[i], starPoses[i+1], u);
  rot = slerpAngle(starPoses[i].rotZ+18, starPoses[i+1].rotZ+18, u);
  if (t ≥ ArriveTiming) pos/rot = last pose (Arrived; stays until End())
}
```

* The star size is the sprite size (139 px) × **scale 1.5** while running. This overrides the prefab scale.
* The star moves at a **constant pose rate**, not at constant speed: the last gap (start→first arrow, last arrow→end) is shorter or longer.
* With the `IsSlideNoHead` user mod, the star is invisible while scaling (not chart syntax; see §1.5).

### 8.3 Connected / chained slides

The whole chain is one ExtendSlideDrop: a single star from the first start pose to the final end over `Length = sum of segment lengths`. There is no per-segment speed. **(Real maimai and wmcx move each segment in its own time. If you want per-segment timing, map time → star pose index piecewise using each segment's pose range. This deviates from MajdataPlay.)**

### 8.4 Arrow removal (autoplay, the normal "viewer" mode; `NB/SingleSlideBase.cs:296-350`)

```ts
// N = judgeQueue.length (predefined or generated), queue = the full queue initially; hidden = 0
p = clamp((t − StartTiming)/Length, 0, 1);
if (p >= 1) { hide ALL arrows; judged; End() next frame ⇒ SlideOK plays at ArriveTiming; slide (arrows + star) disappears }
else {
  k = floor(p·N);
  if (k !== lastK) { lastK = k; drop = queue.length − (N − k);
     if (drop > 0) { hideBar(queue[0].progressFinish); queue = queue.slice(drop); } }
}
hideBar(m) { hide drawn arrows with index < m  (monotonic, never un-hides) }   // SlideBase.cs:494
```

* When area k is passed, the arrows up to that area's `progressFinish` vanish **instantly**. There is no fade.
* Real play uses the same `hideBar`, driven by sensors: `progressOn` when an area is touched, `progressFinish` when it is finished (`NB/SingleSlideBase.cs:207-237`).
* In autoplay the star reaches the end at ArriveTiming and the slide ends on that frame (LastWait = 0).
* In real play the slide ends `LastWaitTimeSec` after judgement (≈ ArriveTiming for a perfect).

### 8.5 Head star rotation (tap star at the slide start; `G/NoteLoader.cs:1190-1201`)

```
speed = (barCount + 1)·0.47 / (Length·1000);  ratio = speed / 0.0034803742562305
RotateSpeed = max(−68.54838709677419·ratio, −1080) deg/s     // negative = clockwise; wifi uses 20 instead of barCount+1
```

`barCount` is the number of drawn arrows.

---

## 9. Rendering pseudo-code (Canvas2D, autoplay viewer)

```ts
import { buildSlide, PREDEFINED } from './slide_geometry';
PREDEFINED.push(...tables);                                  // slide_tables.json
const meta = buildSlide(segmentsOf(note), 'Classic', chartRotation);   // cache per note
// or: const meta = geometryJson.slides["1-4"]   (single segments, normalised)

function drawSlide(ctx, meta, note, t, ringPx, cx, cy) {
  const A = arrowAlpha(t); if (A <= 0) return;
  const p = (t − note.startTiming) / note.length;
  if (p >= 1) return;                                        // ended (SlideOK handled separately)
  const hidden = autoplayHiddenCount(meta.judgeAreas, p);    // §8.4
  const img = note.isBreak ? slideBreak : note.isEach ? slideEach : slide;
  const w = 70/100/4.8*ringPx, h = 94/100/4.8*ringPx;       // ×SlideScale
  ctx.save(); ctx.globalAlpha = A;
  if (note.isBreak && t > note.timing − 0.05) ctx.filter = breakFilter(realTime);
  for (let i = meta.shownArrows.length − 1; i >= hidden; i−−) {   // later arrows first ⇒ earlier on top
    const a = meta.shownArrows[i];
    ctx.setTransform(1,0,0,1, cx + a.x/4.8*ringPx, cy − a.y/4.8*ringPx);
    ctx.rotate(−a.rotZ * Math.PI/180);
    ctx.drawImage(img, −w/2, −h/2, w, h);
  }
  ctx.restore();
  drawGuideStar(ctx, meta.starPoses, note, t);               // §8.2, sprite 139px × scale, rot = rotZ + 18
}
```

---

## 10. Wifi (`NB/WifiDrop.cs`, `Prefabs/.../Slide_Wifi.prefab`, `SlideTables.cs:786-838`)

* **Legal shape:** `swe` with e opposite to s only (`ValidateWifi`). Never chained.
* **Root rotation:** −45°·(start − 1) about the origin (`WifiDrop.cs:215`). All local data below is for start = 1, end = 5.
* **11 bars**, bar i (0..10) uses sprite `wifi_i.png` (break: `wifi_break_i`, each: `wifi_each_i`, and so on). Every bar has **local scale x = −1 (horizontally mirrored)** and no local rotation; the mirrored chevron opens toward the start key. The sprites are centred at these local positions (units; ÷4.8 for normalised):

| i | x | y | sprite px |
|---|---|---|---|
| 0 | 1.578 | 3.894 | 111×68 |
| 1 | 1.389 | 3.392 | 160×90 |
| 2 | 1.1562 | 2.811 | 204×110 |
| 3 | 0.911 | 2.204 | 253×136 |
| 4 | 0.641 | 1.597 | 298×154 |
| 5 | 0.329 | 0.841 | 353×179 |
| 6 | 0.017 | 0.113 | 410×205 |
| 7 | −0.28 | −0.61 | 464×226 |
| 8 | −0.577 | −1.321 | 519×251 |
| 9 | −0.864 | −2.05 | 571×271 |
| 10 | −1.225 | −2.868 | 653×313 |

* **Fade:** same as §8.1 with max alpha **1.0** (`WifiDrop.cs:184`).
* **Three stars** (index 0 = R, 1 = Centre, 2 = L; `WifiDrop.cs:88-119, 195-213`):
  - Pose formula: `tapPos(p, d) = (d·cos((−2p+5)π/8), d·sin((−2p+5)π/8))` (`NoteHelper.GetTapPosition`, accepts fractional p).
  - Ends: R → button `end−1`, Centre → `end`, L → `end+1`, all at d = 4.8.
  - Starts (modern): all three at `tapPos(start, 4.8)`.
  - Starts (classic): R at `tapPos(start+0.11, 4.55)`, Centre at `tapPos(start, 4.8)`, L at `tapPos(start−0.13, 4.55)`.
  - Motion: `lerp(startPos, endPos, (t−StartTiming)/Length)`, i.e. **straight lines at constant speed** (`WifiDrop.cs:415-438`). Before that, the same fade and scale as §8.2. Running scale is 1.5.
  - Rotation is fixed: `−22.5°·(8 + i + 2(start−1))` (`WifiDrop.cs:623`).
* **SlideOK:** local (−1.61, −3.87) in the rotated root frame, rotZ 157.43°.
  - `IsJustR` when end ∈ {7, 8, 1, 2}: `just_wifi_u`.
  - Otherwise `just_wifi_d`, **rotated an extra 180°** (`WifiDrop.cs:627-635`).
  - Sprite 668×188.
* **Judge:** three lanes.
  - Left: A1(0), B8(2), B7(4), A6|D6(7, last).
  - Centre: A1, B1, C, A5|B5.
  - Right: A1, B2, B3, A4|D5.
  - All lanes are rotated by start−1.
  - Const 0.16287 (modern) / 0.2106 (classic). In classic, the centre lane is A1, B1, C(7, last).
* **Autoplay bar hiding** (`WifiDrop.cs:469-537`): p > 0.15 → hide bars [0, 2); p > 0.4 → [0, 5); p > 0.7 → [0, 9); p ≥ 1 → all.
* **Real play** (`WifiDrop.cs:303-337`): hide up to the most-remaining lane's next `progressFinish`. When the centre lane is done and both sides have ≤ 1 left → 9; classic: all ≤ 1 → 8.
* JSON: `slide_geometry.json → wifi` holds the same numbers, normalised.

---

## 11. Validation checklist (all pass with `slide_geometry.ts`)

| case | expected (MajdataPlay unit tests `Tests/EditMode/Game/GamePlay/Utils/ExtendSlideHelperTests.cs:78-135`) | port |
|---|---|---|
| `1-5` (`1K5`) | length 9.6, 22 raw poses, cond = true, const 0.150112, StraightL, progress (2,3)(5,7)(9,12)(14,15)(22,22), areas A1 B1 C B5 A5 | ✔ (const 0.150113, float rounding) |
| `1>3` (`1Q9K3`) | CircleR, OK (4.62, 0) rotZ 270, areas A1 A2 A3 | ✔ |
| `1<3` (`1P9K3`) | CircleL, rotZ 225, 7 areas | ✔ |
| `1-3` | StraightR, area[1] = A2\|B2 | ✔ |
| `1>2` | cond false, progress (2,3)(9,9) | ✔ |
| `1^2^3` Classic / Medium | 14 / 15 shown arrows, 17 star poses | ✔ |
| prefab arrow counts | §3.2 | 41 of 45 equal; 4 differ by 1 (prefab artefacts) |

Additional anchors:
* `1-5` first arrow at (1.6565, 3.9993) units, rotZ 67.5. The prefab Line5 starts at (1.6569, 4.0), spaced 0.4704.
* `1>3` arrows at ring angles 61.875° − k·5.625° (prefab), with rotZ = chord direction (prefab uses the tangent, about 2.8° different; follow the parametric version).

---

## 12. Practical notes for the implementer

1. Compute `buildSlide` once per note at chart load and cache it. Each call costs well under 1 ms.
2. Mirror charts: mirror the simai text before translating (key k → 9 − k for horizontal mirror; `>` ↔ `<`, `p` ↔ `q`, `pp` ↔ `qq`, `s` ↔ `z`). Alternatively, apply `mirrorCode` (an A1-axis mirror) followed by a rotation.
3. Each/break/mine sprite switching applies to both the arrows and the star (§1.5, §7).
4. Hold the star at the end pose until End(). In autoplay that is the arrival frame, so it vanishes as SlideOK appears.
5. `p` = counter-clockwise on screen and `q` = clockwise (slide code `P0` / `Q0`); `pp`/`qq` follow the same directions around their side circles.

---

## 13. web-mai-chart-x (wmcx) differences

| topic | wmcx | MajdataPlay (follow this) |
|---|---|---|
| path geometry | `Scripts/decode.js:367-560 computeSlidePath`: hand-tuned constants (`R_INNER_38 = innerCircleBase·0.38`, `PP_C_FACTORS = [-0.3,-0.35,-0.2,0,0.02,0,-0.15,-0.2]`, `1.001` radius fudge) | exact construction §2 (centre circle radius 0.38268·R, ppqq circles 0.46194·R through the centre) |
| arrow spacing | `render/simaiRenderer.js:5765, 6007`: `0.3963·size` along the path, arrows hidden progressively by star position/sensor | 0.098175·R (=R·π/32), joint carry-over, SmoothAlign/ForceAlign, conditional last arrow, hide by judge-area progress |
| arrow orientation | path tangent | tangent on lines, **chord** on arcs |
| track alpha | `simaiRenderer.js:5985`: `0.75·clamp(...)` single ramp, 1 after the head is hit | 0 → 0.5 ramp (≤ 0.2 s), hold 0.5, snap to 1 at Timing − 50 ms |
| star | `simaiRenderer.js:6040-6075`: size grows from 0 to `noteBaseSize·1.45`, alpha = size ramp, position by **arc-length** progress (constant speed), rotation `rot + π/2` | alpha 0 → 1 and scale 0.5 → 1.5 over the wait; constant **pose-rate**; rotation = arrow rotZ + 18° |
| break flash | `(1 + sin(globalTime·4π))·0.25` brightness add | brightness/contrast shader §7 (≈ 2 Hz, positive half-wave only) |
| chains | per-segment `slideDuration` (each segment its own speed) | one star, one constant rate over the summed time |
| wifi | 3 stars lerp along lines to end ± 1 (same idea) | identical endpoints; classic start offsets ±0.11/0.13 at r = 4.55 |
| durations | `decode.js:253 parseSlideTime` | same semantics (§1.4) |

---

## 14. Uncertainties and caveats

* **`?` vs `!` (no-head slides):** MajdataPlay only drops the head tap for both. Whether `!` should make the guide star appear without fading was not found in the readable source.
* **MajSimai is a compiled DLL.** The duration grammar (§1.4), `*` splitting, and flag parsing come from its XML docs plus wmcx's parser. The edge cases are not verified from source: `[#s]` vs `[bpm#s]` wait, and a `b` placed on an inner chain segment.
* **Chain timing:** MajdataPlay's single constant-rate star ignores per-segment durations. This is faithful to MajdataPlay, but not necessarily to the arcade.
* **Prefab vs parametric:** four shapes differ by one arrow (§3.2). The prefab table names (v1, ppqq3, pq7, s) suggest the official count may be the prefab one. MajdataPlay ships parametric.
* **Mirror of tables:** only A/B/C sensors were checked for the A1-axis mirror. D/E appear only in the wifi tables, which are never mirrored.
* **SlideOK curve shapes:** the alpha easing is from Unity clamped-auto tangents. Smoothstep between keys is a close approximation, not bit-exact.
* **Skins:** the sizes quoted are from MajdataPlay's `StreamingAssets/Skins/default`. wmcx's Default skin differs (e.g. SlideOK curv 410×140 vs 410×180, star 126 vs 139). Keep the anchor at the sprite centre either way.
