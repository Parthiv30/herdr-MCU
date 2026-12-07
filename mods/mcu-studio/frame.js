// Herdr MCU: the silk frame around the terminal (it replaced the web-ring pictures; the person
// wanted something new that reacts to the mouse). Four 18 px blocks around `build-term` (role
// "frame", props side t / r / b / l), each with two silk strings tied at the corners:
//
// - Click a string: it's plucked there; ripples run along it both ways, bounce off the corners
//   and fade, and it glows brighter while it moves.
// - Drag a string: it's pulled into a V under the pointer; let go and it twangs. Drag across the
//   strings to strum them. A soft light follows the pointer along the nearest string.
// - While Spidey Sense picks up an agent waiting for the person, the strings turn red.
// - They glow (the person asked): each string is drawn as a wide faint halo, a closer brighter one
//   and a bright core, all stronger while it vibrates. Static: the glow costs nothing at rest.
//
// Each string is a wave on a line of points (fixed ends): a few hundred numbers per side, stepped
// only while something is moving. Idle, nothing runs and nothing redraws.
//
// ModiVerse (2026-12-04, the person asked): with Godi chosen, the ring is his laser instead of the
// silk ("godi.ring" in the ModiVerse panel; off: the strips are empty). The same two lines, drawn
// like his heat vision on the memory meter (wide red glow, orange body, white core, humming),
// with streaks of energy racing round the terminal clockwise on the outer beam and the other way
// on the inner one. The four strips share one clock and the ring's size (RING), so a streak runs
// on round the corners into the next strip. Click a beam: a surge runs both ways round the ring.
// An agent elsewhere waiting for the person (Spidey Sense) makes it throb. Settings: moving or
// steady, speed, brightness. Moving, it redraws every 33 ms while the window is focused; steady,
// nothing runs.

import { div, PathBuilder } from "gpui-kit";
import { settings, agents, focused, checking, window, shared } from "herdr";
import { makdaNum, makdaOn, character, A } from "./kit.js";
import { appearanceOn } from "./appearance.js";
import { MEM } from "./perf.js";
import { GPAL as LP } from "./godi-art.js";

export const STRIP = 18;            // the frame's depth (the layout's blocks)
const DEPTHS = [5, 12];             // the two strings, px from the outer edge
const STEP = 6;                     // px between a string's points
const AMP = 5;                      // how far a string can move from its line, px
const C = 900;                      // wave speed, px/s
const DAMP = 2.2;                   // how fast a vibration fades (still in about 3 s)
const SMOOTH = 0.08;                // evens out the sharpest wiggles
const H_MAX = 0.005;                // the longest step, s (keeps the wave stable: C·h < spacing)
const RAD_TOP = 4;                  // the top corners' curve
const RAD_BOTTOM = [11, 4];         // the bottom corners follow the card's rounded corners (16 px)

const zoom = () => Number(settings()?.zoom) || 1;
const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const hex = (n) => Math.round(clampN(n, 0, 255)).toString(16).padStart(2, "0");
const rgba = (r, g, b, a) => `#${hex(r)}${hex(g)}${hex(b)}${hex(clampN(a, 0, 1) * 255)}`;

// ── Godi's laser ring ──
const RING = { w: 0, h: 0, pulses: [] };   // the top/bottom strips' length, the sides', the click surges
const LWHITE = "#fff7f2";
const godiRing = () => character() === "godi";
const frameOn = () => appearanceOn("ring") && shared("mcu2.art") !== false && !shared("mcu2.focus");
const laserOn = () => frameOn() && makdaOn("godi.ring");
const sigilOn = () => frameOn() && makdaOn("darindx.ring");
const motionAllowed = () => window()?.active !== false && window()?.visible !== false
  && !shared("mcu2.reduceMotion") && shared("mcu2.motion") !== false && !MEM.pressure;
const ringMoving = () => makdaNum("godi.ring.move", 1) === 1 && motionAllowed();
const sigilMoving = () => makdaNum("darindx.ring.move", 1) === 1 && motionAllowed();
/** A shimmer in −1…1 from a few fast waves (a laser's hum, as on the memory meter). */
const hum = (t, k = 0) => 0.5 * Math.sin(t * 37 + k) + 0.3 * Math.sin(t * 53 + 2 * k + 1) + 0.2 * Math.sin(t * 91 + 3 * k + 2);

/** Whether an agent outside the tab on screen is waiting for the person (and Spidey Sense is on). */
function sensing() {
  if (makdaNum("panels.sense", 1) !== 1) return false;
  const tab = focused()?.tab;
  return (agents() ?? []).some((a) => a.status === "blocked" && a.tab !== tab);
}

export class FrameStrip {
  init(p, cx) {
    this.side = ["t", "r", "b", "l"].includes(p?.side) ? p.side : "l";
    this.size = null;       // {w, h} in px (the block)
    this.strings = null;    // per depth: { pos, from, to, n, u, v }
    this.drag = null;
    this.hover = null;
    this.active = false;
    this.last = 0;
    if (checking()) return;
    cx.timer.every(33, (cx) => { if (this.tick()) cx.notify(); });
  }

  get horizontal() { return this.side === "t" || this.side === "b"; }

  /** The strings for this size: where each runs (along its side) and its line (across). */
  build() {
    const { w, h } = this.size;
    const len = this.horizontal ? w : h;
    this.strings = DEPTHS.map((d, i) => {
      // Top and bottom strings stop where their corners bend; the side strings run end to end.
      const r = this.side === "t" ? RAD_TOP : this.side === "b" ? RAD_BOTTOM[i] : 0;
      const from = this.horizontal ? d + r : 0, to = this.horizontal ? len - d - r : len;
      const n = Math.max(3, Math.round((to - from) / STEP) + 1);
      const pos = this.side === "t" || this.side === "l" ? d : STRIP - d;
      return { d, r, pos, from, to, n, u: new Float32Array(n), v: new Float32Array(n) };
    });
  }

  /** Displacement into the strip toward the terminal is positive; this flips it onto x or y. */
  get inward() { return this.side === "t" || this.side === "l" ? 1 : -1; }

  /** A pointer (local px) as: which string is nearest, how far along it, and its offset across. */
  near(lx, ly) {
    if (!this.strings) return null;
    const along = this.horizontal ? lx : ly, across = this.horizontal ? ly : lx;
    let best = null;
    this.strings.forEach((s, i) => {
      const off = (across - s.pos) * this.inward;
      if (!best || Math.abs(off) < Math.abs(best.off)) best = { i, off, along };
    });
    return best;
  }

  indexOf(s, along) { return clampN(Math.round(((along - s.from) / Math.max(1, s.to - s.from)) * (s.n - 1)), 1, s.n - 2); }

  /** A pluck: a bump of `amp` px at `along`, which splits into two ripples. `kick`: a push instead. */
  pluck(i, along, amp, kick = false) {
    const s = this.strings?.[i];
    if (!s) return;
    const k = this.indexOf(s, along), ds = (s.to - s.from) / (s.n - 1), sigma = 14 / Math.max(1, ds);
    for (let j = 1; j < s.n - 1; j++) {
      const g = Math.exp(-(((j - k) / sigma) ** 2));
      if (kick) s.v[j] += amp * g; else s.u[j] = clampN(s.u[j] + amp * g, -AMP, AMP);
    }
    this.active = true;
  }

  /** Steps the strings (only while something moves); true when there's something new to draw. */
  tick() {
    const now = Date.now(), dt = clampN((now - (this.last || now)) / 1000, 0, 0.05);
    this.last = now;
    if (!frameOn() || !motionAllowed()) return false;
    if (character()==="darindx") {
      if (!sigilOn() || !sigilMoving() || !this.size || now-(this.sigilAt??0)<90) return false;
      this.sigilAt=now;
      return true;
    }
    if (godiRing()) {
      if (!laserOn() || !this.size) return false;
      RING.pulses = RING.pulses.filter((p) => now / 1000 - p.t0 < 0.9);
      // moving: every frame; steady: only while a surge runs or it throbs for a waiting agent
      return ringMoving() || RING.pulses.length > 0 || sensing();
    }
    if (!this.strings || (!this.active && !this.drag?.pin)) return false;
    const sub = Math.max(1, Math.ceil(dt / H_MAX)), h = dt / sub;
    let maxU = 0;
    for (const s of this.strings) {
      const ds = (s.to - s.from) / (s.n - 1), k = (C * C) / (ds * ds);
      const pin = this.drag?.pin && this.drag.i === this.strings.indexOf(s) ? this.drag.pin : null;
      for (let step = 0; step < sub; step++) {
        for (let j = 1; j < s.n - 1; j++) {
          s.v[j] += (k * (s.u[j - 1] - 2 * s.u[j] + s.u[j + 1]) - DAMP * s.v[j]) * h;
        }
        for (let j = 1; j < s.n - 1; j++) s.v[j] += SMOOTH * (s.v[j - 1] - 2 * s.v[j] + s.v[j + 1]);
        for (let j = 1; j < s.n - 1; j++) s.u[j] = clampN(s.u[j] + s.v[j] * h, -AMP, AMP);
        if (pin) { s.u[pin.k] = pin.off; s.v[pin.k] = 0; }
      }
      for (let j = 1; j < s.n - 1; j++) maxU = Math.max(maxU, Math.abs(s.u[j]), Math.abs(s.v[j]) / 40);
    }
    this.energy = maxU;
    // Once the motion is too small to see, the strings rest: nothing more runs or redraws.
    if (maxU < 0.12 && !this.drag?.pin) {
      for (const s of this.strings) { s.u.fill(0); s.v.fill(0); }
      this.active = false;
    }
    return true;
  }

  release() {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (!d.moved) this.pluck(d.i, d.along, (d.off >= 0 ? 1 : -1) * Math.min(AMP, 2.5 + Math.abs(d.off)));
    this.active = true;
    this.last = Date.now();
  }

  /** The pointer moved with the button held: pull the string, or strum across them. */
  dragTo(lx, ly) {
    const d = this.drag;
    if (!d) return;
    const along = this.horizontal ? lx : ly, across = this.horizontal ? ly : lx;
    if (!d.moved && Math.abs(along - d.along) + Math.abs(across - d.across) < 3) return;
    d.moved = true;
    const s = this.strings[d.i], off = (across - s.pos) * this.inward;
    if (d.pin && Math.abs(off) <= AMP + 7) d.pin = { k: this.indexOf(s, along), off: clampN(off, -AMP, AMP) };
    else if (d.pin) { d.pin = null; this.active = true; }   // slipped off: it twangs
    // Strumming: crossing a string's line while dragging plucks it.
    if (d.lastAcross != null) {
      this.strings.forEach((t, i) => {
        if (d.pin && i === d.i) return;
        if ((d.lastAcross - t.pos) * (across - t.pos) < 0) this.pluck(i, along, (across > d.lastAcross ? 1 : -1) * this.inward * 260, true);
      });
    }
    d.lastAcross = across;
    d.along = along;
    this.active = true;
  }

  /** The block's size: rebuild the lines, and tell the other strips how long this side is. */
  sized(size, cx) {
    const z = zoom(), w = size.width / z, h = size.height / z;
    if (this.horizontal) RING.w = w; else RING.h = h;
    if (!this.size || Math.abs(this.size.w - w) > 0.5 || Math.abs(this.size.h - h) > 0.5) { this.size = { w, h }; this.build(); cx.notify(); }
  }

  render() {
    if (character()==="darindx") return this.sigilRender();
    if (godiRing()) return this.laserRender();
    if (!frameOn()) return div().id(`frame-${this.side}`).size_full();
    const red = sensing();
    const silk = red ? [255, 110, 118] : [226, 232, 245], glow = red ? [255, 70, 80] : [186, 205, 255];
    const root = div().id(`frame-${this.side}`).relative().size_full()
      .on_size_change((size, cx) => this.sized(size, cx))
      .on_mouse_move((e, cx) => {
        if (this.drag || !motionAllowed()) return;
        const z = zoom(), lp = e.local_position;
        const hv = lp && this.near(lp.x / z, lp.y / z);
        const next = hv && Math.abs(hv.off) <= 8 ? hv : null;
        if (Boolean(next) !== Boolean(this.hover) || (next && Math.abs(next.along - this.hover.along) > 2)) { this.hover = next; cx.notify(); }
      })
      .on_hover((on, cx) => { if (!on && this.hover) { this.hover = null; cx.notify(); } })
      .on_mouse_down("left", (e, cx) => {
        if (!motionAllowed()) return;
        const z = zoom(), lp = e.local_position;
        const hit = lp && this.near(lp.x / z, lp.y / z);
        if (!hit || Math.abs(hit.off) > 8) return;
        cx.stop_propagation();
        const s = this.strings[hit.i];
        this.drag = { i: hit.i, along: hit.along, across: this.horizontal ? lp.y / z : lp.x / z, off: hit.off, moved: false,
          pin: { k: this.indexOf(s, hit.along), off: clampN(hit.off, -AMP, AMP) }, lastAcross: null };
        this.active = true;
        cx.notify();
      })
      .on_window_mouse_move((e, cx) => {
        if (!this.drag) return;
        if (e.pressed_button !== "left") { this.release(); cx.notify(); return; }
        const z = zoom(), lp = e.local_position;
        if (lp && Number.isFinite(lp.x) && Number.isFinite(lp.y)) { this.dragTo(lp.x / z, lp.y / z); cx.notify(); }
      })
      .on_window_mouse_up("left", (_e, cx) => { if (this.drag) { this.release(); cx.notify(); } })
      .when(Boolean(this.hover), (e) => e.cursor_pointer());
    if (!this.size || !this.strings) return root;
    // If drawing ever fails (an odd size mid-reload), show the plain strip rather than an error.
    try { return root.children(this.drawing(silk, glow)); } catch { return root; }
  }

  /** One line's course into the path builder `p`: along its side, and (top and bottom strips)
   *  round the corners, bending into the side strips. `at(j)`: point j, displaced or not. */
  trace(p, s, at) {
    const { w } = this.size;
    if (this.horizontal) {
      const bend = (x0, cornerX) => {
        if (this.side === "t") p.move_to(cornerX, STRIP).line_to(cornerX, s.pos + s.r).curve_to(x0, s.pos, cornerX, s.pos);
        else p.move_to(cornerX, 0).line_to(cornerX, s.pos - s.r).curve_to(x0, s.pos, cornerX, s.pos);
      };
      bend(s.from, s.d);
      for (let j = 1; j < s.n; j++) p.line_to(...at(j));
      if (this.side === "t") p.curve_to(w - s.d, s.pos + s.r, w - s.d, s.pos).line_to(w - s.d, STRIP);
      else p.curve_to(w - s.d, s.pos - s.r, w - s.d, s.pos).line_to(w - s.d, 0);
    } else {
      p.move_to(...at(0));
      for (let j = 1; j < s.n; j++) p.line_to(...at(j));
    }
  }

  // ── Godi's laser ring ──

  /** This strip's stretch of the ring (clockwise from the top left), and a point on line `s` at
   *  ring position q. */
  span() {
    const W = RING.w || (this.horizontal ? this.size.w : 0), Hs = RING.h || (this.horizontal ? 0 : this.size.h);
    const P = 2 * W + 2 * Hs;
    const p0 = { t: 0, r: W, b: W + Hs, l: 2 * W + Hs }[this.side];
    const len = this.horizontal ? this.size.w : this.size.h;
    return { P, p0, p1: p0 + len, len };
  }

  pointAt(s, q, sp) {
    const d = q - sp.p0, { w, h } = this.size;
    if (this.side === "t") return [d, s.pos];
    if (this.side === "r") return [s.pos, d];
    if (this.side === "b") return [w - d, s.pos];
    return [s.pos, h - d];
  }

  /** Where the pointer is on the ring. */
  ringPos(lx, ly) {
    const sp = this.span(), { w, h } = this.size;
    const d = this.side === "t" ? lx : this.side === "r" ? ly : this.side === "b" ? w - lx : h - ly;
    return sp.p0 + d;
  }

  laserRender() {
    const root = div().id(`frame-${this.side}`).relative().size_full()
      .on_size_change((size, cx) => this.sized(size, cx))
      .on_mouse_down("left", (e, cx) => {
        if (!laserOn() || !motionAllowed() || !this.size) return;
        const z = zoom(), lp = e.local_position;
        if (!lp) return;
        cx.stop_propagation();
        RING.pulses.push({ q: this.ringPos(lp.x / z, lp.y / z), t0: Date.now() / 1000 });
        cx.notify();
      });
    if (!laserOn() || !this.size || !this.strings) return root;
    try { return root.cursor_pointer().children(this.laserDrawing()); } catch { return root; }
  }

  laserDrawing() {
    const { w, h } = this.size, t = Date.now() / 1000, sp = this.span();
    const moving = ringMoving(), g = clampN(makdaNum("godi.ring.glow", 75), 20, 100) / 100;
    const speed = clampN(makdaNum("godi.ring.speed", 200), 20, 1000);
    const alert = motionAllowed() && sensing() ? 0.5 + 0.5 * Math.sin(t * 7) : 0;
    const at = (path, color) => globalThis.window.paint_path(path, color).absolute().left(0).top(0).w(w).h(h);
    const kids = [];
    // the beams: the outer one his main laser, the inner one fainter
    this.strings.forEach((s, i) => {
      const flat = (j) => {
        const along = s.from + ((s.to - s.from) * j) / (s.n - 1);
        return this.horizontal ? [along, s.pos] : [s.pos, along];
      };
      const k = (i ? 0.62 : 1) * g * (1 + 0.6 * alert), wk = (i ? 0.8 : 1) * (1 + (moving ? 0.12 * hum(t, i) : 0) + 0.5 * alert);
      for (const [wd, col, al] of [[7, LP.shade, 0.14], [3.2, LP.lit, 0.42], [1.6, LP.glow, 0.85], [0.8, LWHITE, 0.95]]) {
        const b = PathBuilder.stroke(wd === 0.8 ? 0.8 : wd * wk);
        this.trace(b, s, flat);
        kids.push(at(b.build(), A(col, Math.min(1, al * k))));
      }
    });
    // energy streaks: clockwise on the outer beam, the other way (slower) on the inner one
    const segs = [];   // [line, from q, to q, alpha]
    if (moving && sp.P > 0) {
      for (const [i, dir, n0, L, al] of [[0, 1, 300, 56, 1], [1, -1, 420, 38, 0.6]]) {
        const n = Math.max(2, Math.round(sp.P / n0)), v = speed * (i ? 0.7 : 1);
        for (let m = 0; m < n; m++) {
          const head = (((dir * t * v + (m * sp.P) / n) % sp.P) + sp.P) % sp.P;
          segs.push([i, head, head - dir * L, al]);
        }
      }
    }
    // the surges from a click: two bright heads running both ways, fading
    for (const p of motionAllowed() ? RING.pulses : []) {
      const age = t - p.t0, f = 1 - age / 0.9, d = 650 * age;
      if (f <= 0) continue;
      for (const dir of [1, -1]) segs.push([0, p.q + dir * d, p.q + dir * (d - 80), 1.4 * f], [1, p.q + dir * d * 0.8, p.q + dir * (d * 0.8 - 60), f]);
    }
    const heads = [];
    for (const [i, head, tail, al] of segs) {
      const s = this.strings[i];
      // a streak is a few pieces, brighter toward its head; it may wrap past the ring's start
      for (const shift of [0, sp.P, -sp.P]) {
        const a = head + shift, b = tail + shift;
        const lo = Math.max(Math.min(a, b), sp.p0), hi = Math.min(Math.max(a, b), sp.p1);
        if (hi <= lo) continue;
        for (let piece = 0; piece < 3; piece++) {
          const u0 = piece / 3, u1 = (piece + 1) / 3;
          const q0 = b + (a - b) * u0, q1 = b + (a - b) * u1;
          const l2 = Math.max(Math.min(q0, q1), lo), h2 = Math.min(Math.max(q0, q1), hi);
          if (h2 <= l2) continue;
          const pa = this.pointAt(s, l2, sp), pb = this.pointAt(s, h2, sp), alpha = al * g * [0.25, 0.55, 1][piece];
          heads.push({ pa, pb, alpha, big: i === 0 });
        }
        if (a >= sp.p0 && a <= sp.p1) heads.push({ dot: this.pointAt(s, a, sp), alpha: al * g, big: i === 0 });
      }
    }
    // drawn in a few batches (by beam and brightness), not one shape per piece
    const batch = new Map();
    for (const x of heads) {
      if (x.dot) {
        const r = x.big ? 3 : 2;
        kids.push(div().absolute().left(x.dot[0] - r * 2).top(x.dot[1] - r * 2).size(r * 4).rounded_full().bg(A(LP.glow, 0.35 * Math.min(1, x.alpha))));
        kids.push(div().absolute().left(x.dot[0] - r / 2).top(x.dot[1] - r / 2).size(r).rounded_full().bg(A(LWHITE, Math.min(1, x.alpha))));
        continue;
      }
      const key = `${x.big ? 1 : 0}|${Math.round(Math.min(1, x.alpha) * 10)}`;
      if (!batch.has(key)) batch.set(key, [PathBuilder.stroke(x.big ? 4.5 : 3.2), PathBuilder.stroke(x.big ? 1.8 : 1.3)]);
      for (const b of batch.get(key)) b.move_to(...x.pa).line_to(...x.pb);
    }
    for (const [key, [glowB, coreB]] of batch) {
      const al = Number(key.split("|")[1]) / 10;
      kids.push(at(glowB.build(), A(LP.glow, 0.55 * al)));
      kids.push(at(coreB.build(), A(LWHITE, al)));
    }
    return kids;
  }

  sigilRender() {
    const root=div().id(`frame-${this.side}`).relative().size_full()
      .on_size_change((size,cx)=>this.sized(size,cx));
    if (!sigilOn() || !this.size || !this.strings) return root;
    return root.children(this.sigilDrawing());
  }

  sigilDrawing() {
    const {w,h}=this.size, span=this.span();
    if (span.len<18) return [];
    const strength=clampN(makdaNum("darindx.ring.glow",70),20,100)/100;
    const at=(path,color)=>globalThis.window.paint_path(path,color).absolute()
      .left(0).top(0).w(w).h(h);
    const kids=[];
    // Two rails use the shared corner geometry and stay connected at all sizes.
    this.strings.forEach((s,i)=>{
      const trace=(width)=>{
        const p=PathBuilder.stroke(width);
        this.trace(p,s,j=>{
          const along=s.from+(s.to-s.from)*j/(s.n-1);
          return this.horizontal?[along,s.pos]:[s.pos,along];
        });
        return p.build();
      };
      kids.push(at(trace(5),A("#47db72",strength*(i?0.12:0.24))));
      kids.push(at(trace(i?0.85:1.45),A(i?"#92d57f":"#a5ff93",strength)));
    });

    const glyphs=PathBuilder.stroke(1.2);
    const point=(along,across)=>{
      const inward=this.side==="t" || this.side==="l" ? across : STRIP-across;
      return this.horizontal?[along,inward]:[inward,along];
    };
    const count=Math.max(1,Math.floor((span.len-28)/68));
    for(let i=0;i<count;i++){
      const x=span.len*(i+0.5)/count;
      glyphs.move_to(...point(x-5,8.5)).line_to(...point(x,4)).line_to(...point(x+5,8.5))
        .line_to(...point(x,13)).close();
      glyphs.move_to(...point(x,7)).line_to(...point(x,10));
    }
    kids.push(at(glyphs.build(),A("#e9cb8b",strength*0.88)));

    if (sigilMoving() && span.P>0) {
      const pace=clampN(makdaNum("darindx.ring.speed",180),40,500);
      const head=((this.sigilAt??Date.now())/1000*pace)%span.P;
      const outer=this.strings[0];
      for(const q of [head,head+span.P/2]){
        for(const turn of [-span.P,0,span.P]){
          const tip=q+turn,a=Math.max(tip-36,span.p0),b=Math.min(tip,span.p1);
          if (b<=a) continue;
          const path=PathBuilder.stroke(2.5).move_to(...this.pointAt(outer,a,span))
            .line_to(...this.pointAt(outer,b,span)).build();
          kids.push(at(path,A("#eaffd9",strength)));
        }
      }
    }
    return kids;
  }

  drawing(silk, glow) {
    const { w, h } = this.size, H = this.horizontal, inward = this.inward;
    const energy = this.active ? Math.min(1, (this.energy ?? 0) / AMP) : 0;
    const kids = [];
    this.strings.forEach((s, i) => {
      const at = (j) => {
        const along = s.from + ((s.to - s.from) * j) / (s.n - 1), across = s.pos + s.u[j] * inward;
        return H ? [along, across] : [across, along];
      };
      const core = PathBuilder.stroke(i === 0 ? 1.2 : 1), halo = PathBuilder.stroke(3.2), aura = PathBuilder.stroke(7);
      for (const p of [core, halo, aura]) this.trace(p, s, at);
      const a = (i === 0 ? 0.85 : 0.62) + 0.15 * energy;
      kids.push(globalThis.window.paint_path(aura.build(), rgba(...glow, (i === 0 ? 0.07 : 0.05) + 0.12 * energy)).absolute().left(0).top(0).w(w).h(h));
      kids.push(globalThis.window.paint_path(halo.build(), rgba(...glow, (i === 0 ? 0.2 : 0.14) + 0.25 * energy)).absolute().left(0).top(0).w(w).h(h));
      kids.push(globalThis.window.paint_path(core.build(), rgba(...silk, a)).absolute().left(0).top(0).w(w).h(h));
      // A few dew drops, riding the string.
      for (const f of i === 0 ? [0.18, 0.61, 0.87] : [0.36, 0.74]) {
        const j = Math.round(f * (s.n - 1)), [x, y] = at(j);
        kids.push(div().absolute().left(x - 3).top(y - 3).size(6).rounded_full().bg(rgba(...glow, 0.22)));
        kids.push(div().absolute().left(x - 1.5).top(y - 1.5).size(3).rounded_full().bg(rgba(...silk, 0.95)));
      }
    });
    // A soft light under the pointer, on the nearest string.
    if (this.hover && !this.drag) {
      const s = this.strings[this.hover.i];
      const x = H ? this.hover.along : s.pos, y = H ? s.pos : this.hover.along;
      kids.push(div().absolute().left(x - 12).top(y - 12).size(24).rounded_full().bg(rgba(...glow, 0.12)));
      kids.push(div().absolute().left(x - 7).top(y - 7).size(14).rounded_full().bg(rgba(...glow, 0.22)));
      kids.push(div().absolute().left(x - 3).top(y - 3).size(6).rounded_full().bg(rgba(...silk, 0.6)));
    }
    return kids;
  }
}
