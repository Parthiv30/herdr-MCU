// GujjuCoder ModiVerse: Godi's take-off, the show when the person switches to him (2026-12-04).
// A full-window overlay (kind "window", frame none, role "takeoff") for about 4.4 s:
//   0.00  the screen darkens, the ground rumbles (shake), a glow builds at the bottom edge;
//   0.35  lift-off: a flash, a shockwave along the ground, dust clouds rolling out both ways,
//         rock chips thrown up, and Godi (godi/takeoff.png, ~88% of the window's height) rises
//         from below the edge on an energy flare from his boots, trailing after-images, with
//         speed lines rushing down past him; he overshoots a little and settles in the middle;
//   1.35  he hovers there, huge, light rays turning behind him, a pulsing aura, embers rising,
//         his eyes flaring; he drifts a little higher;
//   2.55  he dips (getting ready), then
//   2.80  shoots up out of the top: stretched and motion-blurred (godi/takeoff-blur.png), a
//         sonic boom ring and vapour flash where he left, a column of light behind him, and
//         "Bharat Mata ki Jay!!!" slams in (saffron, white, green) with a shake;
//   3.85  the words and the dark fade away and the overlay closes itself.
// A click skips it. A 16 ms timer runs only while it shows; it doesn't play under memory
// pressure. Replay: palette "GujjuCoder: Godi take-off" (patelpad.godi-takeoff).
import { div, image, PathBuilder, Background } from "gpui-kit";
import { h_flex } from "gpui-base";
import { openOverlay, closeOverlay, props, settings, checking, shared, setShared, window as appWindow } from "herdr";
import { appearanceApplied, appearanceOn, character } from "./appearance.js";
import { ROOT, A } from "./kit.js";
import { MEM } from "./perf.js";
import { TAKEOFF as T } from "./takeoff-art.js";
import { GPAL as P } from "./godi-art.js";

const LEN = 4.4;
const SAFFRON = "#ff9933", GREEN = "#22b24c", WHITE = "#fffaf4";
const CHIP = ["#4a4541", "#6b645e", "#857d76"];

/** Plays the show (not during `herdr-app check`, nor when memory is short). */
export function entranceAllowed() {
  return !(checking() || MEM.pressure || shared("mcu2.reduceMotion") || shared("mcu2.motion") === false || shared("mcu2.focus"));
}

export function playEntrance(role) {
  if (!entranceAllowed()) return;
  openOverlay({ mod: "mcu-studio", kind: "window", frame: "none", width: 1, height: 1, at: { x: 0, y: 0 }, props: { role } });
}

export const ENTRANCE_ROLES = {makda:"spider-entrance", darindx:"doom-entrance", godi:"takeoff"};
const PENDING = "mcu2.pendingEntrance";

export function queueEntrance(id) {
  if (ENTRANCE_ROLES[id] && appearanceOn("entrance",id) && entranceAllowed()) {
    setShared(PENDING,{id,at:Date.now()});
  }
}

// The mode bar outlives the picker. Start from it after the theme and focus
// have settled, even if switching the theme recreated the picker or mode bar.
export function playPendingEntrance() {
  const request=shared(PENDING);
  if (!request) return;
  const {id,at}=request, age=Date.now()-at, role=ENTRANCE_ROLES[id];
  if (!role || id!==character() || !Number.isFinite(at) || age>2500
      || !appearanceOn("entrance",id) || !entranceAllowed()) {
    setShared(PENDING,null);
    return;
  }
  const view=appWindow();
  const settleTime=appearanceApplied() ? 150 : 650;
  if (age<settleTime || !view?.active || !view.visible) return;
  setShared(PENDING,null);
  playEntrance(role);
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const seg = (t, a, b) => clamp01((t - a) / (b - a));
const outCubic = (u) => 1 - (1 - u) ** 3;
const inCubic = (u) => u * u * u;
const outBack = (u, s = 1.2) => 1 + (s + 1) * (u - 1) ** 3 + s * (u - 1) ** 2;
const lerp = (a, b, u) => a + (b - a) * u;
const zoom = () => Number(settings()?.zoom) || 1;
const RECT = () => PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();
const ramp = (angle, from, to) => globalThis.window.paint_path(RECT(), Background.linear_gradient(angle, from, to)).absolute().left(0).top(0).size_full();
/** A soft sprite (godi/fx-*.png, made by make_takeoff.py: plain shapes and paths have hard
 *  edges) centred on x, y: "glow" (white-hot to orange), "white", "dust-a" / "dust-b". */
const FX = ["glow", "white", "dust-a", "dust-b"];
const fx = (name, x, y, w, h, al) => image(`${ROOT}/godi/fx-${name}.png`).absolute().left(x - w / 2).top(y - h / 2).w(w).h(h).opacity(clamp01(al));

export class GodiTakeoff {
  init(_p, cx) {
    this.W = 0; this.H = 0; this.t = 0; this.done = false;
    this.start = Date.now(); this.last = this.start;
    this.dust = []; this.chips = []; this.embers = [];
    this.fired = {};
    this.seed = 11;
    this.lines = Array.from({ length: 30 }, () => ({ x: this.rnd(), len: 90 + 220 * this.rnd(), off: this.rnd(), w: 0.6 + 1.6 * this.rnd(), hot: this.rnd() < 0.25 }));
    if (checking()) return;
    this.task = cx.timer.every(16, (cx) => this.tick(cx));
  }

  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  close() { this.task?.cancel(); }

  finish() {
    if (this.done) return;
    this.done = true;
    this.task?.cancel();
    closeOverlay(props()?.overlay);
  }

  tick(cx) {
    const now = Date.now(), dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.t = (now - this.start) / 1000;
    if (this.t >= LEN) { this.finish(); return; }
    if (this.W > 0) this.step(dt);
    cx.notify();
  }

  // ── where he is ──────────────────────────────────────────────────────────────────────────

  /** His box at time t: left, top, width, height (stretched while he shoots up). */
  pose(t) {
    const W = this.W, H = this.H, FH = Math.min(H * 0.88, H - 24), FW = (FH * T.w) / T.h;
    const mid = H / 2 - FH / 2, below = H + 30;
    let top = below, sx = 1, sy = 1;
    if (t >= 0.35 && t < 1.35) top = lerp(below, mid, outBack(seg(t, 0.35, 1.35)));
    else if (t >= 1.35) {
      top = mid - 0.04 * H * outCubic(seg(t, 1.35, 2.55)) + 5 * Math.sin((t - 1.35) * 3.4);   // hovering, drifting up
      top += 0.04 * H * outCubic(seg(t, 2.55, 2.8));                                        // the dip
      if (t >= 2.8) {
        const u = seg(t, 2.8, 3.15);
        top -= (H + FH * 1.6) * inCubic(u);
        sy = 1 + 0.45 * u; sx = 1 - 0.16 * u;
      }
      if (t >= 2.55 && t < 2.8) { const d = Math.sin(Math.PI * seg(t, 2.55, 2.8)); sy = 1 - 0.035 * d; sx = 1 + 0.025 * d; }
    }
    const w = FW * sx, h = FH * sy;
    return { left: W / 2 - w / 2, top: top - (h - FH) / 2, w, h, FW, FH, k: FH / T.h };
  }

  /** px a second he's moving up (+) or down. */
  speed(t) { return (this.pose(t - 0.016).top - this.pose(t).top) / 0.016; }

  // ── the bits flying about ───────────────────────────────────────────────────────────────

  once(name, at) { if (this.t >= at && !this.fired[name]) { this.fired[name] = true; return true; } return false; }

  puff(x, y, big = 1) {
    const side = x < this.W / 2 ? -1 : 1;
    this.dust.push({ x, y, vx: side * (120 + 520 * this.rnd()) * big, vy: -(30 + 220 * this.rnd()) * big, r: 18 + 26 * this.rnd(),
      grow: 70 + 120 * this.rnd(), age: 0, life: 1.1 + 1.1 * this.rnd(), kind: this.rnd() < 0.5 ? "dust-a" : "dust-b", al: 0.5 + 0.35 * this.rnd() });
  }

  step(dt) {
    const W = this.W, H = this.H, t = this.t;
    // lift-off: dust rolling out both ways, rock chips thrown up
    if (this.once("lift", 0.35)) {
      for (let i = 0; i < 46; i++) this.puff(W / 2 + (this.rnd() - 0.5) * W * 0.5, H + 10 - 30 * this.rnd(), 1.2);
      for (let i = 0; i < 44; i++) {
        this.chips.push({ x: W / 2 + (this.rnd() - 0.5) * W * 0.3, y: H + 6, vx: (this.rnd() - 0.5) * 900, vy: -(450 + 900 * this.rnd()),
          s: 3 + 7 * this.rnd(), rot: this.rnd() * 6.3, spin: (this.rnd() - 0.5) * 18, col: CHIP[Math.floor(this.rnd() * CHIP.length)] });
      }
    }
    if (t > 0.05 && t < 1.1) {   // dust keeps coming while the flare is near the ground
      const n = Math.floor((t < 0.35 ? 10 : 40) * dt * 10 + this.rnd());
      for (let i = 0; i < n; i++) this.puff(W / 2 + (this.rnd() - 0.5) * W * 0.22, H + 8, t < 0.35 ? 0.5 : 1);
    }
    // embers rising round him while he hovers, and in his wake
    if (t > 1.0 && t < 3.6 && this.embers.length < 90) {
      const p = this.pose(t);
      for (let i = 0; i < 2; i++) {
        this.embers.push({ x: p.left + p.w * (0.15 + 0.7 * this.rnd()), y: Math.min(H + 5, p.top + p.h * (0.3 + 0.7 * this.rnd())),
          vx: (this.rnd() - 0.5) * 40, vy: -(40 + 120 * this.rnd()), age: 0, life: 0.7 + 1.0 * this.rnd(), r: 1 + 2 * this.rnd() });
      }
    }
    for (const d of this.dust) {
      d.age += dt; d.vx *= 1 - 1.7 * dt; d.vy *= 1 - 1.2 * dt; d.vy -= 10 * dt;
      d.x += d.vx * dt; d.y += d.vy * dt; d.r += d.grow * dt * (1 - d.age / d.life);
    }
    this.dust = this.dust.filter((d) => d.age < d.life).slice(-140);
    for (const c of this.chips) { c.vy += 1700 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.spin * dt; }
    this.chips = this.chips.filter((c) => c.y < H + 40);
    for (const e of this.embers) { e.age += dt; e.x += e.vx * dt + Math.sin(e.age * 9 + e.r) * 0.4; e.y += e.vy * dt; }
    this.embers = this.embers.filter((e) => e.age < e.life);
  }

  // ── drawing ──────────────────────────────────────────────────────────────────────────────

  render() {
    const W = this.W, H = this.H, t = this.t, kids = [];
    if (W > 0 && H > 0) this.scene(kids, W, H, t);
    // load every picture from the first frame, so nothing pops in late
    for (const f of ["takeoff", "takeoff-blur", ...FX.map((n) => `fx-${n}`)]) kids.push(image(`${ROOT}/godi/${f}.png`).absolute().left(0).top(0).size(1).opacity(0));
    return div().id("pp-takeoff").relative().size_full().overflow_hidden()
      .on_size_change((s, cx) => { const z = zoom(); this.W = s.width / z; this.H = s.height / z; cx.notify(); })
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.finish(); })
      .children(kids);
  }

  scene(kids, W, H, t) {
    const at = (path, color) => globalThis.window.paint_path(path, color).absolute().left(0).top(0).w(W).h(H);
    const fade = seg(t, 0, 0.3) * (1 - seg(t, 3.9, LEN));
    // the shake: the rumble, the lift-off, the blast and the words landing
    const amp = 3 * seg(t, 0, 0.35) * (t < 0.35 ? 1 : 0) + 16 * Math.exp(-6 * Math.max(0, t - 0.35)) * (t >= 0.35 ? 1 : 0)
      + 12 * Math.exp(-7 * Math.max(0, t - 2.8)) * (t >= 2.8 ? 1 : 0);
    const shx = amp * Math.sin(t * 97), shy = amp * Math.sin(t * 73 + 1.3);
    const stage = [];

    // the dark, and a vignette
    kids.push(div().absolute().left(0).top(0).size_full().bg(A("#070707", 0.62 * fade)));
    kids.push(div().absolute().left(0).top(0).w(W).h(H * 0.3).child(ramp(180, A("#000000", 0.45 * fade), A("#000000", 0))));
    kids.push(div().absolute().left(0).top(H * 0.7).w(W).h(H * 0.3).child(ramp(0, A("#000000", 0.45 * fade), A("#000000", 0))));

    const p = this.pose(t), v = this.speed(t);
    const cx = W / 2, chest = p.top + p.h * 0.32;
    const hover = seg(t, 1.2, 1.6) * (1 - seg(t, 2.75, 2.95));

    // light rays turning slowly behind him while he hovers
    if (hover > 0) {
      const b = PathBuilder.fill(), R = Math.max(W, H) * 1.2, n = 14, rot = t * 0.25;
      for (let i = 0; i < n; i++) {
        const a = rot + (i / n) * Math.PI * 2, w = 0.07;
        b.move_to(cx, chest).line_to(cx + R * Math.cos(a - w), chest + R * Math.sin(a - w)).line_to(cx + R * Math.cos(a + w), chest + R * Math.sin(a + w)).close();
      }
      stage.push(at(b.build(), A(P.glow, 0.07 * hover)));
      stage.push(fx("glow", cx, chest, p.FW * 1.7, p.FH * 1.15, 0.5 * hover * (0.85 + 0.15 * Math.sin(t * 6))));
    }

    // the glow building at the bottom edge before lift-off, and the flare under his boots
    const build = seg(t, 0, 0.35) * (1 - seg(t, 0.6, 1.2));
    if (build > 0) stage.push(fx("glow", cx, H + 20, W * 0.95, H * 0.75, build), fx("white", cx, H + 10, W * 0.32, H * 0.2, 0.85 * build));
    const thrust = clamp01(Math.abs(v) / 1500) * (t < 2.8 ? 1 : 0) + 0.35 * hover;
    if (t >= 0.35 && t < 2.8 && thrust > 0.02) {
      const fy = p.top + p.h * 0.985, fw = p.FW * 0.42, fl = p.FH * (0.12 + 0.3 * thrust);
      const fl2 = fl * (0.9 + 0.1 * Math.sin(t * 40));
      stage.push(fx("glow", cx, fy + fl2 * 0.4, fw * 1.7, fl2 * 1.6, 0.95 * thrust), fx("white", cx, fy + fl2 * 0.12, fw * 0.55, fl2 * 0.55, 0.9 * thrust));
    }

    // dust behind the shockwave; rock chips
    for (const d of this.dust) {
      const f = d.age / d.life, al = d.al * (f < 0.15 ? f / 0.15 : 1 - (f - 0.15) / 0.85);
      stage.push(fx(d.kind, d.x, d.y, d.r * 2.4, d.r * 1.8, al * fade));
    }
    const chipPaths = {};
    for (const c of this.chips) {
      const b = (chipPaths[c.col] ??= PathBuilder.fill());
      [0, 2.1, 4.0].forEach((a, j) => { const x = c.x + Math.cos(c.rot + a) * c.s * (j ? 1 : 1.3), y = c.y + Math.sin(c.rot + a) * c.s * (j ? 0.8 : 1); j ? b.line_to(x, y) : b.move_to(x, y); });
      b.close();
    }
    for (const [col, b] of Object.entries(chipPaths)) stage.push(at(b.build(), A(col, 0.95)));
    // the shockwave along the ground at lift-off
    {
      const u = seg(t, 0.35, 1.0);
      if (u > 0 && u < 1) {
        const w = 60 + W * 1.3 * outCubic(u), h = w * 0.16;
        stage.push(div().absolute().left(cx - w / 2).top(H - h / 2).w(w).h(h).rounded_full().border(3).border_color(A(WHITE, 0.55 * (1 - u))));
        stage.push(div().absolute().left(cx - w * 0.4).top(H - h * 0.4).w(w * 0.8).h(h * 0.8).rounded_full().border(2).border_color(A(P.glow, 0.4 * (1 - u))));
      }
    }

    // speed lines rushing down past him while he's moving fast
    const rush = clamp01(Math.abs(v) / 1800);
    if (rush > 0.05) {
      const b1 = PathBuilder.stroke(1.2), b2 = PathBuilder.stroke(1.6);
      for (const l of this.lines) {
        const y = ((t * (900 + 2600 * rush) + l.off * (H + l.len)) % (H + l.len)) - l.len;
        (l.hot ? b2 : b1).move_to(l.x * W, y).line_to(l.x * W, y + l.len * (0.6 + rush));
      }
      stage.push(at(b1.build(), A(WHITE, 0.22 * rush)));
      stage.push(at(b2.build(), A(P.glow, 0.3 * rush)));
    }

    // after-images trailing him, then him (motion-blurred when he's very fast)
    if (Math.abs(v) > 300) {
      for (let k = 1; k <= 4; k++) {
        const q = this.pose(t - k * 0.035);
        if (q.top > H) continue;
        stage.push(image(`${ROOT}/godi/takeoff.png`).absolute().left(q.left).top(q.top).w(q.w).h(q.h).opacity(clamp01(Math.abs(v) / 2500) * 0.28 / k));
      }
    }
    if (p.top < H && p.top + p.h > -10) {
      const blur = clamp01((Math.abs(v) - 1600) / 2400);
      if (blur < 1) stage.push(image(`${ROOT}/godi/takeoff.png`).absolute().left(p.left).top(p.top).w(p.w).h(p.h).opacity(1 - 0.85 * blur));
      if (blur > 0) {
        // the smeared picture: its figure part (between the pads) on his box
        const sy = p.h / (T.blur.h - 2 * T.blur.pad);
        stage.push(image(`${ROOT}/godi/takeoff-blur.png`).absolute().left(p.left).top(p.top - T.blur.pad * sy).w(p.w).h(T.blur.h * sy).opacity(blur));
      }
      // his eyes flaring: once he's settled, and as he goes
      const flare = Math.max(Math.sin(Math.PI * seg(t, 1.45, 2.05)), Math.sin(Math.PI * seg(t, 2.6, 3.0)));
      if (flare > 0.01) {
        for (const [ex0, ey0] of T.eyes) {
          const ex = p.left + ex0 * (p.w / T.w), ey = p.top + ey0 * (p.h / T.h), L = 70 * flare;
          stage.push(fx("glow", ex, ey, 70 * flare, 70 * flare, 0.9), fx("white", ex, ey, 26 * flare, 26 * flare, 1));
          stage.push(at(PathBuilder.stroke(2).move_to(ex - L, ey).line_to(ex + L, ey).build(), A(WHITE, 0.75 * flare)));
          stage.push(at(PathBuilder.stroke(1.4).move_to(ex, ey - L * 0.35).line_to(ex, ey + L * 0.35).build(), A(P.glow, 0.7 * flare)));
        }
      }
    }

    // embers
    if (this.embers.length) {
      const b1 = PathBuilder.fill(), b2 = PathBuilder.fill();
      for (const e of this.embers) {
        const r = e.r * (1 - e.age / e.life), b = e.age / e.life < 0.4 ? b1 : b2;
        b.move_to(e.x - r, e.y).line_to(e.x, e.y - r).line_to(e.x + r, e.y).line_to(e.x, e.y + r).close();
      }
      stage.push(at(b1.build(), A(WHITE, 0.9)));
      stage.push(at(b2.build(), A(P.lit, 0.8)));
    }

    // the blast: a sonic boom ring and a vapour flash where he left, a column of light behind him
    if (t >= 2.8) {
      const lp = this.pose(2.8), ly = lp.top + lp.h * 0.45, u = seg(t, 2.82, 3.35);
      if (u > 0 && u < 1) {
        const R = 40 + Math.max(W, H) * 0.75 * outCubic(u);
        stage.push(div().absolute().left(cx - R).top(ly - R * 0.55).w(R * 2).h(R * 1.1).rounded_full().border(4).border_color(A(WHITE, 0.6 * (1 - u))));
        stage.push(div().absolute().left(cx - R * 0.8).top(ly - R * 0.44).w(R * 1.6).h(R * 0.88).rounded_full().border(2).border_color(A(P.glow, 0.5 * (1 - u))));
        const vw = W * (0.3 + 1.0 * outCubic(u)), vh = 26 + 30 * u;
        stage.push(fx("white", cx, ly, vw, vh * 2.4, 0.55 * (1 - u)));
      }
      const c = seg(t, 2.85, 3.0) * (1 - seg(t, 3.1, 3.8));
      if (c > 0) {   // from where he left up to the top: faint at the top, bright at the launch
        for (const [w, col, al] of [[90, P.shade, 0.12], [44, P.lit, 0.22], [16, P.glow, 0.5], [5, WHITE, 0.9]]) {
          stage.push(div().absolute().left(cx - w / 2).top(0).w(w).h(Math.min(H, ly + 30)).child(ramp(180, A(col, 0.35 * al * c), A(col, al * c))));
        }
      }
    }

    kids.push(div().absolute().left(shx).top(shy).size_full().children(stage));

    // flashes: lift-off and blast
    const flash = 0.28 * (1 - seg(t, 0.35, 0.58)) * (t >= 0.35 ? 1 : 0) + 0.22 * (1 - seg(t, 2.82, 3.02)) * (t >= 2.82 ? 1 : 0);
    if (flash > 0.01) kids.push(div().absolute().left(0).top(0).size_full().bg(A("#fff1e4", flash)));

    // the words
    if (t >= 2.85) kids.push(this.words(W, H, t, shx, shy));
  }

  /** A 3 px line centred on x, brightest in the middle, fading out to both ends. */
  stripe(x, y, w, col, al) {
    return div().absolute().left(x - w / 2).top(y).w(w).h(3)
      .child(div().absolute().left(0).top(0).w(w / 2 + 1).h(3).child(ramp(90, A(col, 0), A(col, al))))
      .child(div().absolute().left(w / 2).top(0).w(w / 2).h(3).child(ramp(90, A(col, al), A(col, 0))));
  }

  words(W, H, t, shx, shy) {
    const s = seg(t, 2.85, 3.05), out = seg(t, 3.85, 4.3);
    const base = Math.max(44, Math.min(96, W * 0.05)), size = base * (1 + 0.9 * (1 - outCubic(s))) * (1 - 0.06 * out);
    const al = outCubic(s) * (1 - out);
    const y = H * 0.5 - size * 0.65;
    const part = (text, col, shadow) => div().text_size(size).font_weight(800).line_height(1)
      .text_color(shadow ? A("#000000", 0.6 * al) : A(col, al)).child(text);
    // a dark copy 3, 4 px off as a drop shadow; the words twice, 1.5 px apart, to make them heavier
    const row = (shadow, dx = 0) => h_flex().absolute().left(shadow ? 3 : dx).top(shadow ? y + 4 : y).w(W).justify_center().gap(size * 0.26)
      .child(part("Bharat", SAFFRON, shadow)).child(part("Mata ki", WHITE, shadow)).child(part("Jay!!!", GREEN, shadow));
    const band = W * 0.7 * outCubic(s);
    return div().absolute().left(shx * 0.5).top(shy * 0.5).size_full()
      // a dark band behind the words and the tricolour lines above and below, opening out
      .child(div().absolute().left(W / 2 - band / 2).top(y - size * 0.35).w(band).h(size * 1.7)
        .child(div().absolute().left(0).top(0).w(band / 2).h(size * 1.7).child(ramp(90, A("#000000", 0), A("#000000", 0.45 * al))))
        .child(div().absolute().left(band / 2).top(0).w(band / 2).h(size * 1.7).child(ramp(90, A("#000000", 0.45 * al), A("#000000", 0)))))
      .child(this.stripe(W / 2, y - size * 0.32, band, SAFFRON, al))
      .child(this.stripe(W / 2, y + size * 1.27, band, GREEN, al))
      .child(row(true))
      .child(row(false))
      .child(row(false, 1.5));
  }
}
