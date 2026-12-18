import type { PHold, PSlide, PTap, PTouch, PTouchHold } from '../core/compile';
import type { LiveSlideOk, LiveState } from '../play/judge';
import { sample, type Keys } from './anim';
import { clamp, FRAME, INNER, keyPos, keyRot, lerp, RING, sensorPos, smooth, APPEAR_RATE, touchTimes } from './geom';
import { achievementAt, comboAt, maxAchievement, type FireworkFx, type Fx, type GlowFx, type HitFx, type Scene, type TextFx, type TouchFx } from './scene';
import type { Ctx2D, Img, Skin } from './skin';
import { TOUCH_ZONES } from './touchZones';

export interface FrameOptions {
  /** square viewport in canvas px (before the context's own transform) */
  x: number;
  y: number;
  size: number;
  background?: Img | null;
  /** MajdataPlay BackgroundDim, default 0.8 */
  bgDim?: number;
  /** header above the combo, "COMBO" by default */
  comboHeader?: string;
  showCombo?: boolean;
  /** font family for the combo (Inter from the skin package) */
  font?: string;
  /** what the centre shows; overrides showCombo. 'score' counts the DX achievement up, 'score-down' from 101% */
  middle?: 'combo' | 'score' | 'score-down' | 'none';
  /** fill black and draw `background` first (default true); off when the host draws the background */
  drawBackground?: boolean;
  /** touch panel zones with their labels */
  showSensor?: boolean;
  /** judgement text (CRITICAL PERFECT …), default true */
  showJudge?: boolean;
  /** FAST / LATE labels in manual play mode, default true */
  showFastLate?: boolean;
  /** hit effects, hold glow and fireworks, default true */
  showEffects?: boolean;
  /** slide tracks, default true */
  showSlideTrack?: boolean;
  /** live gameplay state when playing manually (omit for autoplay) */
  live?: LiveState;
}

const D2R = Math.PI / 180;
const NAT = (img: Img) => img.width / 100;

/** Draws one frame of the chart at chart time `t`. Pure function of `t`. */
export function renderFrame(ctx: Ctx2D, scene: Scene, skin: Skin, t: number, o: FrameOptions) {
  const r = new Renderer(ctx, scene, skin, t, o);
  r.draw();
}

class Renderer {
  private B: { a: number; b: number; c: number; d: number; e: number; f: number };
  private k: number;
  private cx: number;
  private cy: number;

  constructor(
    private ctx: Ctx2D,
    private scene: Scene,
    private skin: Skin,
    private t: number,
    private o: FrameOptions,
  ) {
    const m = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
    this.B = m ? { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f } : { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
    this.k = o.size / 10.8;
    this.cx = o.x + o.size / 2;
    this.cy = o.y + o.size / 2;
  }

  /** Transform: unit = u, origin at (x, y) Unity, rotated by Unity degrees, scaled. */
  private T(x: number, y: number, rotDeg = 0, sx = 1, sy = sx) {
    const th = -rotDeg * D2R;
    const cs = Math.cos(th);
    const sn = Math.sin(th);
    const k = this.k;
    const La = k * sx * cs, Lb = k * sx * sn, Lc = -k * sy * sn, Ld = k * sy * cs;
    const Le = this.cx + k * x, Lf = this.cy - k * y;
    const B = this.B;
    this.ctx.setTransform(
      B.a * La + B.c * Lb, B.b * La + B.d * Lb,
      B.a * Lc + B.c * Ld, B.b * Lc + B.d * Ld,
      B.a * Le + B.c * Lf + B.e, B.b * Le + B.d * Lf + B.f,
    );
  }

  /** Sprite at natural size × scale. */
  private spr(img: Img | undefined, x: number, y: number, rot = 0, sx = 1, sy = sx, alpha = 1) {
    if (!img || alpha <= 0 || sx === 0 || sy === 0) return;
    this.T(x, y, rot, sx, sy);
    const w = NAT(img), h = img.height / 100;
    this.ctx.globalAlpha = Math.min(alpha, 1);
    this.ctx.drawImage(img, -w / 2, -h / 2, w, h);
  }

  /** Sprite drawn at an explicit size in u. */
  private sprSized(img: Img | undefined, x: number, y: number, rot: number, w: number, h: number, alpha = 1) {
    if (!img || alpha <= 0 || w <= 0 || h <= 0) return;
    this.T(x, y, rot);
    this.ctx.globalAlpha = Math.min(alpha, 1);
    this.ctx.drawImage(img, -w / 2, -h / 2, w, h);
  }

  private img(name: string) {
    return this.skin.get(name);
  }

  private brk(img: Img | undefined, on: boolean) {
    return img && on ? this.skin.breakShine(img, this.t) : img;
  }

  draw() {
    const { ctx, o } = this;
    ctx.save();
    // clip to the square
    const B = this.B;
    ctx.setTransform(B.a, B.b, B.c, B.d, B.e, B.f);
    ctx.beginPath();
    ctx.rect(o.x, o.y, o.size, o.size);
    ctx.clip();
    this.stage();
    if (o.showSensor) this.sensors();
    if (o.live) this.inputFeedback(o.live);
    // the centre display sits under the notes
    this.hud();
    ctx.globalAlpha = 1;
    const live = o.live;
    const vis = live
      ? this.scene.items.filter((it) => {
          if (live.judgedNotes.has(it.note.id)) return false;
          const pad = it.note.type === 'slide' ? 0.65 : it.note.type === 'touch' || it.note.type === 'touchHold' ? 0.32 : 0.16;
          return it.from <= this.t && this.t <= it.to + pad;
        })
      : this.scene.items.filter((it) => it.from <= this.t && this.t <= it.to);
    vis.reverse(); // later notes first, so earlier notes end up on top
    // layer: Slides
    if (o.showSlideTrack !== false) for (const it of vis) if (it.note.type === 'slide') this.slideArrows(it.note);
    // layer: SlideStars
    for (const it of vis) if (it.note.type === 'slide') this.slideStars(it.note);
    // layer: SlideOK
    if (live) {
      for (const ok of live.slideOks) this.liveSlideOk(ok);
    } else {
      for (const it of vis) if (it.note.type === 'slide') this.slideOk(it.note);
    }
    // layer: TapLines (guide lines then each lines)
    for (const it of vis) if (it.note.type === 'tap' || it.note.type === 'hold') this.guideLine(it.note);
    this.eachLines();
    // layer: Tap
    for (const it of vis) {
      if (it.note.type === 'tap') this.tap(it.note);
      else if (it.note.type === 'hold') this.hold(it.note);
    }
    // layer: TouchHoldBorder
    for (const it of vis) if (it.note.type === 'touchHold') this.touchHoldBorder(it.note);
    // layer: Touch
    this.multiTouchBorders();
    for (const it of vis) {
      if (it.note.type === 'touch') this.touch(it.note);
      else if (it.note.type === 'touchHold') this.touchHoldFans(it.note);
    }
    this.effects();
    ctx.restore();
  }

  // ---------------------------------------------------------------- stage

  private stage() {
    const { ctx, o, t } = this;
    const B = this.B;
    ctx.setTransform(B.a, B.b, B.c, B.d, B.e, B.f);
    ctx.globalAlpha = 1;
    if (o.drawBackground === false) {
      this.spr(this.img('outline'), 0, 0);
      return;
    }
    ctx.fillStyle = '#000';
    ctx.fillRect(o.x, o.y, o.size, o.size);
    const dim = o.bgDim ?? 0.8;
    const bg = o.background;
    if (bg && dim < 1) {
      let bright = 1 - dim;
      if (t < 0) {
        const fadeStart = Math.min(this.scene.firstClock, -0.25);
        bright = t <= fadeStart ? 0 : clamp((t - fadeStart) / 0.25, 0, 1) * (1 - dim);
      }
      if (bright > 0) {
        const s = o.size / bg.width;
        const h = bg.height * s;
        ctx.drawImage(bg, o.x, o.y + (o.size - h) / 2, o.size, h);
        ctx.fillStyle = `rgba(0,0,0,${1 - bright})`;
        ctx.fillRect(o.x, o.y, o.size, o.size);
      } else {
        ctx.fillRect(o.x, o.y, o.size, o.size);
      }
    }
    this.spr(this.img('outline'), 0, 0);
  }

  // ---------------------------------------------------------------- taps

  private speedOf(hs: number) {
    return Math.abs(this.scene.noteSpeed * (hs || 1));
  }

  private headState(time: number, hs: number) {
    const speed = this.speedOf(hs);
    const timing = this.t - time;
    const distance = timing * speed + RING;
    const destScale = distance * APPEAR_RATE + (1 - INNER * APPEAR_RATE);
    return { speed, timing, distance, destScale };
  }

  private guideLine(n: PTap | PHold) {
    const { distance, destScale } = this.headState(n.time, n.hs);
    if (destScale < 0) return;
    let scale: number;
    if (distance < INNER) {
      if (destScale <= 0.3) return;
      scale = INNER / RING;
    } else {
      scale = Math.abs(distance / RING);
      if (n.type === 'hold') scale = Math.min(scale, 1);
    }
    const star = n.type === 'tap' && n.star;
    const name = n.break ? 'Break' : n.each ? 'Each' : star ? 'Slide' : 'Normal';
    this.spr(this.img(name), 0, 0, keyRot(n.key), scale);
  }

  private eachLines() {
    const t = this.t;
    for (const l of this.scene.eachLines) {
      if (t >= l.time - FRAME) continue;
      let distance = (t - l.time) * l.speed + RING;
      const destScale = distance * APPEAR_RATE + (1 - INNER * APPEAR_RATE);
      if (destScale <= 0.3) continue;
      if (l.hold) distance = Math.min(distance, RING);
      const scale = distance < INNER ? INNER / RING : Math.abs(distance / RING);
      this.spr(this.img(`EachLine${l.diff}`), 0, 0, -45 * (l.start - 1), scale);
    }
  }

  private tap(n: PTap) {
    const { speed, distance, destScale } = this.headState(n.time, n.hs);
    if (destScale < 0) return;
    let x: number, y: number, scale: number;
    if (distance < INNER) {
      [x, y] = keyPos(n.key, INNER);
      scale = destScale;
    } else {
      [x, y] = keyPos(n.key, distance);
      scale = 1;
    }
    let rot = keyRot(n.key);
    if (n.star && n.rotate) rot += n.rotateSpeed * (this.t - (n.time - 7.348585 / speed));
    const yellow: [number, number, number] = [1, 254 / 255, 119 / 255];
    let base: Img | undefined;
    let ex: Img | undefined;
    if (n.star) {
      const d = n.double ? '_double' : '';
      base = this.img((n.break ? 'star_break' : n.each ? 'star_each' : 'star') + d);
      if (n.ex) {
        const e = this.img(n.double ? 'star_ex_double' : 'star_ex');
        ex = e && (n.each || n.break ? this.skin.tint(e, ...yellow) : e);
      }
    } else {
      base = this.img(n.break ? 'tap_break' : n.each ? 'tap_each' : 'tap');
      if (n.ex) {
        const e = this.img('tap_ex');
        ex = e && (n.each || n.break ? this.skin.tint(e, ...yellow) : this.skin.tint(e, 1, 172 / 255, 225 / 255));
      }
    }
    if (base && n.mine) base = this.skin.grey(base);
    this.spr(this.brk(base, n.break), x, y, rot, scale);
    this.spr(ex, x, y, rot, scale);
  }

  private hold(n: PHold) {
    const t = this.t;
    const { speed, timing, distance: dist0, destScale } = this.headState(n.time, n.hs);
    if (destScale < 0) return;
    const rot = keyRot(n.key);
    const live = this.o.live;
    const pressed = live ? live.heldNotes.has(n.id) : t >= n.time - FRAME && !n.mine;
    const dropped = !!live && !pressed && t > n.time + 0.05 && !n.mine;
    let name: string;
    let img: Img | undefined;
    if (pressed) {
      name = n.break ? 'hold_break_on' : n.each ? 'hold_each_on' : 'hold_on';
      img = this.img(name);
      img = img && this.skin.holdShine(img, t);
    } else if (dropped) {
      img = this.img('hold_off') ?? this.img('hold');
    } else {
      name = n.break ? 'hold_break' : n.each ? 'hold_each' : 'hold';
      img = this.brk(this.img(name), n.break);
    }
    if (img && n.mine) img = this.skin.grey(img);
    let ex = n.ex ? this.img('hold_ex') : undefined;
    if (ex) ex = n.each || n.break ? this.skin.tint(ex, 1, 254 / 255, 119 / 255) : this.skin.tint(ex, 1, 172 / 255, 225 / 255);
    if (dist0 < INNER) {
      const [x, y] = keyPos(n.key, INNER);
      this.nine(img, x, y, rot, destScale, 1.42);
      this.nine(ex, x, y, rot, destScale, 1.42);
      return;
    }
    let hd = (timing - n.dur) * speed + RING;
    const endOn = hd >= INNER;
    if (!endOn) hd = INNER;
    const d = Math.min(dist0, RING);
    const height = d - hd + 1.4;
    const [x, y] = keyPos(n.key, (d + hd) / 2);
    if (endOn) {
      const endName = n.break ? 'Hold_Break_End' : n.each ? 'Hold_Each_End' : 'Hold_End';
      const ly = 0.6825 - height / 2;
      const [ox, oy] = keyPos(n.key, (d + hd) / 2 + ly);
      this.spr(this.img(endName), ox, oy, rot);
    }
    this.nine(img, x, y, rot, 1, height);
    this.nine(ex, x, y, rot, 1, height);
  }

  /** Hold body: 9-slice with 58 px caps, local +y (image top) outward. */
  private nine(img: Img | undefined, x: number, y: number, rot: number, scale: number, height: number) {
    if (!img || scale <= 0) return;
    const { ctx } = this;
    this.T(x, y, rot, scale);
    ctx.globalAlpha = 1;
    const W = NAT(img);
    const capPx = Math.min(58, img.height / 2 - 1);
    let cap = capPx / 100;
    if (height < 2 * cap) cap = height / 2;
    const mid = Math.max(height - 2 * cap, 0);
    const top = -height / 2;
    ctx.drawImage(img, 0, 0, img.width, capPx, -W / 2, top, W, cap);
    if (mid > 0) ctx.drawImage(img, 0, capPx, img.width, img.height - 2 * capPx, -W / 2, top + cap, W, mid);
    ctx.drawImage(img, 0, img.height - capPx, img.width, capPx, -W / 2, top + cap + mid, W, cap);
  }

  // ---------------------------------------------------------------- slides

  private slideAlpha(n: PSlide) {
    const speed = this.speedOf(n.hs);
    const fadeIn = n.time - 3.926913 / speed;
    const completed = n.time - 0.05;
    const dur = clamp(completed - fadeIn, 0, 0.2);
    const cutoff = fadeIn + dur;
    const max = n.wifi ? 1 : 0.5;
    const t = this.t;
    if (t < fadeIn) return { alpha: 0, done: false };
    if (t > completed) return { alpha: 1, done: true };
    if (t > cutoff || dur <= 0) return { alpha: max, done: false };
    return { alpha: (1 - (cutoff - t) / dur) * max, done: false };
  }

  private slideImgSuffix(n: PSlide) {
    return n.break ? '_break' : n.each ? '_each' : '';
  }

  private slideArrows(n: PSlide) {
    const t = this.t;
    const live = this.o.live;
    const arrive = n.start + n.dur;
    if (!live && t >= arrive) return;
    if (live && t >= arrive + 0.65) return;
    const { alpha, done } = this.slideAlpha(n);
    if (alpha <= 0) return;
    const p = n.dur > 0 ? (t - n.start) / n.dur : t >= n.start ? 1 : 0;
    if (n.wifi) {
      let hide = 0;
      if (live) {
        hide = live.slideProgress.get(n.id) ?? 0;
      } else {
        if (p > 0.7) hide = 9;
        else if (p > 0.4) hide = 5;
        else if (p > 0.15) hide = 2;
      }
      const th = -45 * (n.key - 1);
      const c = Math.cos(th * D2R), s = Math.sin(th * D2R);
      for (let i = 10; i >= hide; i--) {
        const [lx, ly] = WIFI_BARS[i];
        let img = this.img(`wifi${this.slideImgSuffix(n)}_${i}`);
        if (img && n.mine) img = this.skin.grey(img);
        this.spr(this.brk(img, n.break && done), lx * c - ly * s, lx * s + ly * c, th, -1, 1, alpha);
      }
      return;
    }
    const g = n.geom;
    if (!g) return;
    let hidden = 0;
    if (live) {
      hidden = live.slideProgress.get(n.id) ?? 0;
    } else if (p > 0) {
      const N = g.judgeAreas.length;
      const kk = Math.min(Math.floor(p * N), N);
      for (let i = 0; i < kk; i++) hidden = Math.max(hidden, g.judgeAreas[i].progressFinish);
    }
    let img = this.img(`slide${this.slideImgSuffix(n)}`);
    if (img && n.mine) img = this.skin.grey(img);
    img = this.brk(img, n.break && done);
    for (let i = g.shownArrows.length - 1; i >= hidden; i--) {
      const a = g.shownArrows[i];
      this.spr(img, a.x, a.y, a.rotZ, 1, 1, alpha);
    }
  }

  /** Star alpha/scale for the scaling phase; null if hidden. */
  private starPhase(n: PSlide) {
    const t = this.t;
    if (n.head === 'sudden') return t >= n.start ? { a: 1, s: 1.5 } : null;
    if (t <= n.time) return null;
    if (t >= n.start) return { a: 1, s: 1.5 };
    const a = n.start > n.time ? clamp(1 - (n.start - t) / (n.start - n.time), 0, 1) : 1;
    return { a, s: a + 0.5 };
  }

  private slideStars(n: PSlide) {
    const t = this.t;
    const arrive = n.start + n.dur;
    if (t >= arrive) return;
    const ph = this.starPhase(n);
    if (!ph) return;
    const p = n.dur > 0 ? clamp((t - n.start) / n.dur, 0, 1) : t >= n.start ? 1 : 0;
    let img = this.img(n.break ? 'star_break' : n.each ? 'star_each' : 'star');
    if (img && n.mine) img = this.skin.grey(img);
    img = this.brk(img, n.break);
    if (n.wifi) {
      const [sx, sy] = keyPos(n.key, RING);
      for (let i = 0; i < 3; i++) {
        const [ex, ey] = keyPos(n.end - 1 + i, RING);
        const rot = -22.5 * (8 + i + 2 * (n.key - 1));
        this.spr(img, lerp(sx, ex, p), lerp(sy, ey, p), rot, ph.s, ph.s, ph.a);
      }
      return;
    }
    const g = n.geom;
    if (!g || !g.starPoses.length) return;
    const poses = g.starPoses;
    let x: number, y: number, rot: number;
    if (t <= n.start || poses.length === 1) {
      x = poses[0].x;
      y = poses[0].y;
      rot = poses[0].rotZ + 18;
    } else {
      const f = (poses.length - 1) * p;
      const i = Math.min(Math.floor(f), poses.length - 2);
      const u = f - i;
      const A = poses[i], Bp = poses[i + 1];
      x = lerp(A.x, Bp.x, u);
      y = lerp(A.y, Bp.y, u);
      let d = (Bp.rotZ - A.rotZ) % 360;
      if (d > 180) d -= 360;
      if (d < -180) d += 360;
      rot = A.rotZ + d * u + 18;
    }
    this.spr(img, x, y, rot, ph.s, ph.s, ph.a);
  }

  private slideOk(n: PSlide) {
    const t = this.t;
    const arrive = n.start + n.dur;
    const age = t - arrive;
    if (age < 0 || age >= 0.5 || n.mine) return;
    const f = age * 60;
    const alpha = sample(OK_ALPHA, f, true);
    if (alpha <= 0) return;
    let img: Img | undefined;
    let x: number, y: number, rot: number;
    if (n.wifi) {
      const justR = [7, 8, 1, 2].includes(n.end);
      img = this.img(justR ? 'just_wifi_u' : 'just_wifi_d');
      const th = -45 * (n.key - 1);
      const c = Math.cos(th * D2R), s = Math.sin(th * D2R);
      x = -1.61 * c + 3.87 * s;
      y = -1.61 * s - 3.87 * c;
      rot = 157.43 + th + (justR ? 0 : 180);
    } else {
      const g = n.geom;
      if (!g) return;
      const name = { CircleL: 'just_curv_l', CircleR: 'just_curv_r', StraightL: 'just_str_l', StraightR: 'just_str_r' }[g.okType];
      img = this.img(name);
      x = g.okPose.x;
      y = g.okPose.y;
      rot = g.okPose.rotZ;
    }
    if (img && n.break) img = this.skin.adjust(img, Math.floor(age / (2 * FRAME)) % 2 ? 1.6 : 0.9, 0.79);
    this.spr(img, x, y, rot, 1, 1, alpha);
  }

  private liveSlideOk(ok: LiveSlideOk) {
    const age = this.t - ok.t;
    if (age < 0 || age >= 0.5) return;
    const alpha = sample(OK_ALPHA, age * 60, true);
    if (alpha <= 0) return;
    const n = ok.note;
    const prefix = ok.grade; // just | fast | late | toofast | miss
    let img: Img | undefined;
    let x: number, y: number, rot: number;
    if (n.wifi) {
      const justR = [7, 8, 1, 2].includes(n.end);
      img = this.img(`${prefix}_wifi_${justR ? 'u' : 'd'}`) ?? this.img(`just_wifi_${justR ? 'u' : 'd'}`);
      const th = -45 * (n.key - 1);
      const c = Math.cos(th * D2R), s = Math.sin(th * D2R);
      x = -1.61 * c + 3.87 * s;
      y = -1.61 * s - 3.87 * c;
      rot = 157.43 + th + (justR ? 0 : 180);
    } else {
      const g = n.geom;
      if (!g) return;
      const suf = { CircleL: 'curv_l', CircleR: 'curv_r', StraightL: 'str_l', StraightR: 'str_r' }[g.okType];
      img = this.img(`${prefix}_${suf}`) ?? this.img(`just_${suf}`);
      x = g.okPose.x;
      y = g.okPose.y;
      rot = g.okPose.rotZ;
    }
    if (img && n.break && ok.grade === 'just') img = this.skin.adjust(img, Math.floor(age / (2 * FRAME)) % 2 ? 1.6 : 0.9, 0.79);
    this.spr(img, x, y, rot, 1, 1, alpha);
  }

  // ---------------------------------------------------------------- touches

  private touchState(n: PTouch | PTouchHold) {
    const sp = Math.abs(this.scene.opts.touchSpeed * (n.hs || 1));
    const { whole, move, display } = touchTimes(sp);
    const timing = this.t - n.time;
    if (-timing >= whole) return null;
    let alpha = 1;
    let d = 0.3;
    if (-timing >= move) alpha = clamp((whole + timing) / display, 0, 1);
    else if (timing < 0) {
      const pow = -Math.exp(8 * ((timing * 0.43) / move) - 0.85) + 0.42;
      d = clamp(pow * 0.75, 0, 0.3);
      if (Number.isNaN(d)) d = 0;
    } else d = 0;
    return { alpha, d, timing };
  }

  private touch(n: PTouch) {
    const st = this.touchState(n);
    if (!st) return;
    const [x, y] = sensorPos(n.sensor);
    let fan = this.img(n.break ? 'touch_break' : n.each ? 'touch_each' : 'touch');
    let point = this.img(n.break ? 'touch_break_point' : n.each ? 'touch_point_each' : 'touch_point');
    if (n.mine) {
      fan = fan && this.skin.grey(fan);
      point = point && this.skin.grey(point);
    }
    fan = this.brk(fan, n.break);
    const off = 0.226 + st.d;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      this.spr(fan, x + Math.sin(a) * off, y + Math.cos(a) * off, 180 - 90 * i, 1, 1, st.alpha);
    }
    this.spr(point, x, y);
    if (st.timing >= 0) this.spr(this.img('touch_just'), x, y);
  }

  private touchHoldFans(n: PTouchHold) {
    const st = this.touchState(n);
    if (!st) return;
    const [x, y] = sensorPos(n.sensor);
    const held = this.t >= n.time - FRAME;
    const off = 0.226 + st.d;
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      let fan = this.img(n.break ? `touchhold_break_${i}` : `touchhold_${i}`);
      if (fan && n.mine) fan = this.skin.grey(fan);
      fan = this.brk(fan, n.break && !held);
      this.spr(fan, x + Math.sin(a) * off, y + Math.cos(a) * off, 135 - 90 * i, 1, 1, st.alpha);
    }
    this.spr(this.img(n.break ? 'touch_break_point' : n.each ? 'touch_point_each' : 'touch_point'), x, y);
  }

  private touchHoldBorder(n: PTouchHold) {
    const t = this.t;
    if (t < n.time - FRAME) return;
    const p = n.dur > 0 ? clamp((t - n.time) / n.dur, 0, 1) : 1;
    if (p <= 0) return;
    const img = this.img(n.break ? 'touchhold_break_border' : 'touchhold_border');
    if (!img) return;
    const [x, y] = sensorPos(n.sensor);
    const { ctx } = this;
    ctx.save();
    this.T(x, y);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 2, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * p);
    ctx.closePath();
    ctx.clip();
    this.spr(img, x, y);
    ctx.restore();
  }

  private multiTouchBorders() {
    const t = this.t;
    for (const [sensor, list] of this.scene.borders) {
      let q0: (typeof list)[number] | undefined, q1: typeof q0, q2: typeof q0;
      let count = 0;
      for (const e of list) {
        if (e.from <= t && t < e.to) {
          if (count === 0) q0 = e;
          else if (count === 1) q1 = e;
          else if (count === 2) q2 = e;
          count++;
        }
      }
      if (count < 2 || !q0) continue;
      const [x, y] = sensorPos(sensor);
      const pick = (e: typeof q0 | undefined, k: 2 | 3) => e &&
        this.img(e.note.break ? `touch_break_border_${k}` : e.note.each ? `touch_border_${k}_each` : `touch_border_${k}`);
      this.spr(pick(q1, 2), x, y);
      if (count > 2) this.spr(pick(q2, 3), x, y);
    }
  }

  // ---------------------------------------------------------------- effects

  private effects() {
    const t = this.t;
    const fx = this.o.live ? this.o.live.fx : this.scene.fx;
    let live: Fx[];
    if (this.o.live) {
      live = fx.filter((e) => e.t <= t && t < e.end);
    } else {
      // fx is sorted by start; nothing lives longer than 1.5 s
      let lo = 0, hi = fx.length;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (fx[m].t < t - 1.6) lo = m + 1;
        else hi = m;
      }
      live = [];
      for (let i = lo; i < fx.length && fx[i].t <= t; i++) if (t < fx[i].end) live.push(fx[i]);
    }
    const o = this.o;
    if (o.showEffects !== false) {
      for (const e of live) if (e.type === 'glow') this.glow(e);
      for (const e of live) if (e.type === 'hit') this.hit(e);
      for (const e of live) if (e.type === 'touch') this.touchFx(e);
      for (const e of live) if (e.type === 'firework') this.firework(e);
    }
    if (o.showJudge !== false) {
      for (const e of live) {
        if (e.type !== 'text') continue;
        if (o.showFastLate === false && (e.sprite === 'fast' || e.sprite === 'late')) continue;
        this.text(e);
      }
    }
  }

  /** Subtle ring feedback for pressed keys and sensors in manual play mode. */
  private inputFeedback(live: LiveState) {
    if (!live.pressedKeys.size && !live.pressedSensors.size) return;
    const { ctx } = this;
    ctx.save();
    for (const k of live.pressedKeys) {
      const [x, y] = keyPos(k, RING);
      this.T(x, y);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.beginPath();
      ctx.arc(0, 0, 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const s of live.pressedSensors) {
      if (s.startsWith('A') && live.pressedKeys.has(+s.slice(1))) continue;
      const [x, y] = sensorPos(s);
      this.T(x, y);
      ctx.fillStyle = 'rgba(94, 210, 255, 0.28)';
      ctx.beginPath();
      ctx.arc(0, 0, 0.52, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private glow(e: GlowFx) {
    const base = this.img('CircleMiss');
    if (!base) return;
    const img = this.skin.tint(base, ...e.color);
    const t = this.t;
    const k0 = Math.max(0, Math.ceil((t - 0.3 - e.t) / 0.1 - 1e-9));
    const k1 = Math.floor((t - e.t) / 0.1 + 1e-9);
    for (let k = k0; k <= k1; k++) {
      const age = (t - (e.t + k * 0.1)) / 0.3;
      if (age < 0 || age >= 1) continue;
      const size = 1.2 * 2 * sample(GLOW_SIZE, age);
      this.sprSized(img, e.x, e.y, 0, size, size, sample(GLOW_ALPHA, age));
    }
  }

  private hit(e: HitFx) {
    const f = (this.t - e.t) * 60;
    if (e.kind === 'perfect' || e.kind === 'break') {
      const root = this.img(e.kind === 'break' ? 'Star' : 'Hex');
      const rot = e.rot + 90;
      const a = sample(HEX_ALPHA, f);
      if (a <= 0) return;
      const s = sample(HEX_SCALE, f);
      this.spr(root, e.x, e.y, rot, s, s, a);
      const off = sample(HEX_CHILD_OFF, f);
      for (let g = 0; g < 4; g++) {
        const gr = (g < 2 ? 1 : -1) * sample(HEX_GROUP_ROT, f);
        const [ox, oy] = HEX_CHILD[g];
        const th = (rot + gr) * D2R;
        const px = ox * off, py = oy * off;
        const wx = e.x + px * Math.cos(th) - py * Math.sin(th);
        const wy = e.y + px * Math.sin(th) + py * Math.cos(th);
        const cs = sample(g < 2 ? HEX_CHILD_S01 : HEX_CHILD_S23, f);
        this.spr(root, wx, wy, rot, cs, cs, a);
      }
      return;
    }
    if (e.kind === 'great') {
      const img = this.img('Hex_Pink');
      const rot = e.rot + 120.599;
      for (const g of GREAT_GROUPS) {
        const a = sample(g.alpha, f);
        const s = sample(g.scale, f) * g.child;
        this.spr(img, e.x, e.y, rot + g.rot, s, s, a);
      }
      return;
    }
    const img = this.img('Hex_Green');
    const rot = e.rot + 120.088;
    const rs = 0.4086 * sample(GOOD_SCALE, f);
    if (rs <= 0) return;
    const o = sample(GOOD_OFF, f);
    const th = rot * D2R;
    for (const [ox, oy] of GOOD_HEX) {
      const px = ox * o * rs, py = oy * o * rs;
      this.spr(img, e.x + px * Math.cos(th) - py * Math.sin(th), e.y + px * Math.sin(th) + py * Math.cos(th), rot, rs);
    }
  }

  private touchFx(e: TouchFx) {
    const f = (this.t - e.t) * 60;
    if (f > 19) return;
    const k = f / 19;
    const a = 1 - k;
    const col = TOUCH_FX_COLORS[e.grade];
    const circle = this.img('TouchEff');
    const p1 = this.img('TouchEffparts_01');
    const p2 = this.img('TouchEffparts_02');
    const cScale = f <= 10 ? lerp(0.1, 0.3, f / 10) : lerp(0.3, 0.35, (f - 10) / 9);
    const th = e.rot * D2R;
    const at = (lx: number, ly: number): [number, number] => [
      e.x + lx * Math.cos(th) - ly * Math.sin(th),
      e.y + lx * Math.sin(th) + ly * Math.cos(th),
    ];
    if (circle) this.spr(this.skin.tint(circle, ...col[0]), e.x, e.y, e.rot, cScale, cScale, a);
    const inner = lerp(1, 1.5, k);
    const outer = lerp(0, 1.2, k);
    if (p2) {
      const s2 = this.skin.tint(p2, ...col[1]);
      for (const [px, py] of [[0, 0.246], [0, -0.246], [0.246, 0], [-0.246, 0]]) {
        const [x, y] = at(px * inner, py * inner);
        this.spr(s2, x, y, e.rot, 0.17252 * inner, 0.17252 * inner, a);
      }
      for (const [px, py] of [[0.254, 0.256], [0.254, -0.256], [-0.254, -0.256], [-0.254, 0.256]]) {
        const [x, y] = at(px * outer, py * outer);
        this.spr(s2, x, y, e.rot - 45, 0.31461 * outer, 0.31461 * outer, a);
      }
    }
    if (p1) {
      const s1 = this.skin.tint(p1, ...col[1]);
      for (const [px, py] of [[0, 0.359], [0, -0.359], [-0.359, 0], [0.359, 0]]) {
        const [x, y] = at(px * outer, py * outer);
        this.spr(s1, x, y, e.rot, 0.31461 * outer, 0.31461 * outer, a);
      }
    }
  }

  private fireworkRays?: Img;

  private firework(e: FireworkFx) {
    const f = (this.t - e.t) * 60;
    const ball = this.img('ColorBall');
    if (ball) {
      const s = sample([[0, 0.2], [10, 0.5]], f);
      this.spr(ball, e.x, e.y, 0, s, s, sample([[0, 0.9], [6, 0.9], [12, 0.1], [18, 0]], f));
      const sb = sample([[0, 1], [18, 1.15]], f);
      const g = sample([[0, 1], [4, 0.75], [18, 1]], f);
      this.spr(this.skin.tint(ball, 1, g, g), e.x, e.y, 0, sb, sb, sample([[0, 0.5], [4, 0.5], [10, 0.1], [53, 0]], f));
    }
    const A = sample([[0, 0.589], [30, 0.589], [80, 0]], f);
    const scale = sample([[0, 0], [6, 0], [8, 0.6], [14, 1.25], [80, 5]], f);
    if (A <= 0.005 || scale <= 0) return;
    const rays = this.hanabi(A);
    if (!rays) return;
    const rot = sample([[0, 0], [8, 0], [73, -72], [80, -78.857]], f);
    this.sprSized(rays, e.x, e.y, rot, 10.8 * scale, 10.8 * scale, 1);
  }

  /** Hanabi shader (MaimaiColorEffect) baked at 256 px for alpha A. */
  private hanabi(A: number): Img | undefined {
    const src = this.img('Firework_new');
    if (!src) return;
    let small = HANABI_SMALL.get(src);
    if (!small) {
      const c = this.skin.createCanvas(256, 256);
      (c.getContext('2d') as Ctx2D).drawImage(src, 0, 0, 256, 256);
      small = c;
      HANABI_SMALL.set(src, small);
    }
    const aq = Math.round(A * 100) / 100;
    const step = Math.ceil(this.t * 0.5 * 5) * 0.2;
    const stepKey = Math.round((step % 1) * 5);
    return this.skin.custom(small, `hanabi${aq},${stepKey}`, (d, w, h) => {
      for (let py = 0; py < h; py++) {
        for (let px = 0; px < w; px++) {
          const i = (py * w + px) * 4;
          if (d[i + 3] === 0) continue;
          const x = (px + 0.5) / w - 0.5;
          const y = 0.5 - (py + 0.5) / h;
          const radius = clamp(4 * (x * x + y * y), 0, 1) * aq;
          const ramp = (v: number, lb: number, ub: number) => (clamp(v, lb, ub) - lb) / (ub - lb);
          const alpha = aq * ramp(radius, 0.018, 0.054) * ramp(1 - radius, 1 - 0.429, 1 - 0.36);
          let ang = Math.atan2(y, x);
          if (ang <= 0) ang += 2 * Math.PI;
          ang /= 6.28;
          const fr = (v: number) => v - Math.floor(v);
          const hue = Math.ceil(fr(ang * 3 + step) * 5) / 5;
          const ch = (off: number) => {
            const c = clamp(Math.abs(((hue * 6 + off) % 6) - 3) - 1, 0, 1);
            return c * c * (3 - 2 * c);
          };
          const S = 0.9, Bv = 1;
          d[i] *= Bv * lerp(1, ch(0), S);
          d[i + 1] *= Bv * lerp(1, ch(4), S);
          d[i + 2] *= Bv * lerp(1, ch(2), S);
          d[i + 3] *= alpha;
        }
      }
    });
  }

  private text(e: TextFx) {
    const f = (this.t - e.t) * 60;
    if (f > 21) return;
    const scale = f < 4 ? lerp(1.2, 1, f / 4) : 1;
    const alpha = f <= 10 ? 1 : f >= 16 ? 0 : 1 - (f - 10) / 6;
    if (alpha <= 0) return;
    const flash = e.shine && Math.floor(f / 2) % 2 === 1 && f < 16;
    if (flash && e.sprite === 'judge_text_break_2600') {
      const sh = this.img('judge_text_break_2600_shine');
      this.spr(sh ? this.skin.adjust(sh, 1.3, 0.79) : this.img(e.sprite), e.x, e.y, e.rot, scale, scale, alpha);
      return;
    }
    const base = this.img(e.sprite);
    this.spr(flash && base ? this.skin.adjust(base, 1.35, 0.82) : base, e.x, e.y, e.rot, scale, scale, alpha);
  }

  // ---------------------------------------------------------------- HUD

  private hud() {
    const { ctx, o, t } = this;
    const mode = o.middle ?? (o.showCombo === false ? 'none' : 'combo');
    if (mode === 'none') return;
    if (t < this.scene.firstClock) return;
    const B = this.B;
    ctx.setTransform(B.a, B.b, B.c, B.d, B.e + B.a * this.cx + B.c * this.cy, B.f + B.b * this.cx + B.d * this.cy);
    ctx.globalAlpha = 1;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    if (mode === 'combo') {
      const combo = o.live ? o.live.combo : comboAt(this.scene, t);
      if (combo <= 0) return;
      this.mono(o.comboHeader ?? 'COMBO', 0, -7, 4.4, 'center', 0, COMBO_FILL);
      this.mono(String(combo), 0, 0, 7.4, 'center', -0.1, COMBO_FILL);
      return;
    }
    const v = o.live
      ? Math.max(mode === 'score' ? o.live.achievement : o.live.achievementDown, 0)
      : Math.max(mode === 'score' ? achievementAt(this.scene, t) : maxAchievement(this.scene), 0);
    const str = v.toFixed(4);
    const [whole, frac] = str.split('.');
    const fill = v > 100 ? '#99853A' : v > 80 ? '#9E3D2E' : '#4061A8';
    this.mono(whole, -1.8, 0, 7.4, 'right', -0.1, fill);
    this.mono('.', -2.3, 0.6, 5, 'left', -0.12, fill);
    this.mono(frac, 0, 0.5, 5, 'left', -0.12, fill);
    this.mono('%', 14.4, 1.2, 3, 'left', -0.12, fill);
  }

  /**
   * Centre display text: bold monospaced cells with a grey outline over a dark drop line, in
   * centre-display units (1/100 of the playfield, y down).
   */
  private mono(text: string, x: number, y: number, fs: number, align: 'left' | 'center' | 'right', spacing: number, fill: string) {
    const { ctx, o } = this;
    const u = this.k * 0.108;
    const cell = Math.max(fs * 0.8 + fs * spacing, 0) * u;
    let cx = x * u;
    if (align === 'center') cx -= (text.length * cell) / 2;
    else if (align === 'right') cx -= text.length * cell;
    ctx.font = `bold ${fs * u}px ${o.font ?? 'Inter, system-ui, sans-serif'}`;
    ctx.lineWidth = 0.5 * u;
    const py = y * u;
    const pass = (dy: number, how: 'stroke' | 'fill') => {
      for (let i = 0; i < text.length; i++) {
        const w = ctx.measureText(text[i]).width;
        const px = cx + i * cell + (cell - w) / 2;
        if (how === 'stroke') ctx.strokeText(text[i], px, py + dy);
        else ctx.fillText(text[i], px, py + dy);
      }
    };
    ctx.strokeStyle = '#000';
    pass(0.3 * u, 'stroke');
    ctx.strokeStyle = '#A6ABAE';
    pass(0, 'stroke');
    ctx.fillStyle = fill;
    pass(0, 'fill');
  }

  /** Touch panel zones (TouchPanelMai2) with their labels. */
  private sensors() {
    const { ctx } = this;
    ctx.save();
    this.T(0, 0);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 0.025;
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    for (const z of TOUCH_ZONES) {
      const p = z.poly;
      ctx.beginPath();
      ctx.moveTo(p[0], -p[1]);
      for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], -p[i + 1]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    const B = this.B;
    const k = this.k;
    ctx.setTransform(B.a, B.b, B.c, B.d, B.e + B.a * this.cx + B.c * this.cy, B.f + B.b * this.cx + B.d * this.cy);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${0.22 * k}px ${this.o.font ?? 'Inter, system-ui, sans-serif'}`;
    for (const z of TOUCH_ZONES) {
      const p = z.poly;
      let x = 0, y = 0;
      for (let i = 0; i < p.length; i += 2) {
        x += p[i];
        y += p[i + 1];
      }
      const n = p.length / 2;
      ctx.fillText(z.label, (x / n) * k, (-y / n) * k);
    }
    ctx.restore();
  }
}

const HANABI_SMALL = new WeakMap<Img, Img>();
const COMBO_FILL = '#A1435D';

const WIFI_BARS: [number, number][] = [
  [1.578, 3.894], [1.389, 3.392], [1.1562, 2.811], [0.911, 2.204], [0.641, 1.597], [0.329, 0.841],
  [0.017, 0.113], [-0.28, -0.61], [-0.577, -1.321], [-0.864, -2.05], [-1.225, -2.868],
];

const OK_ALPHA: Keys = [[0, 0], [2, 1], [17, 1], [25, 0]];
const GLOW_SIZE: Keys = [[0, 0.2245], [0.4386, 0.8878], [1, 1]];
const GLOW_ALPHA: Keys = [[0, 0.0078], [0.0946, 0.541], [0.1428, 0.977], [0.5019, 1], [0.5965, 0.30085], [0.666, 0.3098], [1, 0]];
const HEX_SCALE: Keys = [[0, 0], [5, 0.7], [27, 1.3]];
const HEX_ALPHA: Keys = [[0, 1], [14, 0.9953], [25, 0]];
const HEX_GROUP_ROT: Keys = [[0, 0], [28, 180], [43, 360]];
const HEX_CHILD_OFF: Keys = [[0, 1], [15, 0.79], [32, 0]];
const HEX_CHILD_S01: Keys = [[0, 0.4788], [16, 0.6]];
const HEX_CHILD_S23: Keys = [[0, 0.4788], [16, 0.8]];
const HEX_CHILD: [number, number][] = [[0.552, 0.5], [-0.431, -0.527], [0.473, -0.468], [-0.502, 0.492]];
const GREAT_GROUPS = [
  { scale: [[0, 0], [5, 0.69273], [17, 1.3]] as Keys, child: 0.746, rot: 28.6, alpha: [[0, 1], [8, 1], [17, 0]] as Keys },
  { scale: [[0, 0], [5, 0], [6, 0.69273], [19, 1.8]] as Keys, child: 0.5465, rot: 0, alpha: [[0, 1], [10, 1], [19, 0]] as Keys },
  { scale: [[0, 0], [5, 0], [7, 0.69273], [21, 2.5]] as Keys, child: 0.3815, rot: -29.9, alpha: [[0, 1], [12, 1], [21, 0]] as Keys },
];
const GOOD_SCALE: Keys = [[0, 0], [7, 0.7], [9, 0.7], [24, 0]];
const GOOD_OFF: Keys = [[0, 0], [9, 1], [12, 0], [15, 1], [24, 1]];
const GOOD_HEX: [number, number][] = [[0.791, 0.439], [-0.018, -0.925], [-0.808, 0.465]];
const TOUCH_FX_COLORS: Record<string, [[number, number, number], [number, number, number]]> = {
  perfect: [[1, 0.99439, 0.46698], [1, 0.90005, 0.46667]],
  great: [[1, 0.67453, 0.88292], [1, 0.67453, 0.88292]],
  good: [[0.36792, 1, 0.40541], [0.36792, 1, 0.40541]],
};

export { smooth };
