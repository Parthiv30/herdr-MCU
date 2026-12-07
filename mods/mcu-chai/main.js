// Herdr MCU: Chai Break, a little game in a full-width strip along the bottom of the window
// (layouts/patelpad.json, block "chai-break"). Cutting-chai glasses (the person's picture,
// art/make_chai.py) float across the air, bobbing and swaying with steam rising off them; Godi
// hovers in the middle and burns them with laser beams from his eyes. Aim with the pointer, click
// (or hold) to fire; a beam goes on to the strip's edge and breaks every glass it crosses: glass
// shards and tea splash, "+10". A round is 60 s; glasses come faster as it goes; a golden masala
// chai now and then is worth 50; hits in a row raise the multiplier (a miss resets it). The best
// score is kept (localStorage).
//
// Light on purpose (the laptop is short of memory and the window redraws whole): nothing runs
// until a round starts; while one runs a 33 ms timer steps it, and it pauses itself the moment
// the pointer leaves the strip, the window loses focus or the strip is hidden. At rest it's a
// still picture (gentle native bobbing only when lite mode is off).
import { View, div, image, PathBuilder, Background } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, settings, shared, layout, window as appWindow } from "herdr";
import { CUP, GODI } from "./art.js";

const ART = "mods/mcu-chai/art";
const ID = "chai-break";            // its block in the layout
const ROUND = 60;                   // s
const COOL = 0.26;                  // s between shots
const HIT_R = 15;                   // px: how near a beam must pass a glass's middle to break it
const GRAVITY = 420;
// Godi's colours (patelpad/godi-art.js), the tea's, the golden masala chai's
const P = { deep: "#541b22", shade: "#b03933", lit: "#f7753b", glow: "#fcb187", ink: "#1c0a0c", shine: "#ffe6da" };
const WHITE = "#fff7f2", GOLD = "#ffcf4a", GLASS = "#dff1fb";
const TEA = ["#d39a5e", "#a9672f", "#ecbc84"];
const MEMES = [
  [0, "Chai thandi ho gayi..."],
  [1, "Ek cutting aur, bhai!"],
  [100, "Kadak chai, kadak nishana!"],
  [300, "Chai pe charcha champion!"],
  [600, "Claudey Bhujyam!!"],
];

const A = (c, a) => c + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, "0");
const zoom = () => settings()?.zoom || 1;
const liteOn = () => (shared("mcu2.lite") ?? "on") === "on";
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const find = (n, id) => { if (!n) return null; if (n.id === id) return n; for (const c of n.children ?? []) { const f = find(c, id); if (f) return f; } return null; };
const RECT = () => PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();
const ramp = (angle, from, to) => globalThis.window.paint_path(RECT(), Background.linear_gradient(angle, from, to)).absolute().left(0).top(0).size_full();

export default class ChaiBreak extends View {
  init(_props, cx) {
    this.W = 0; this.H = 0;
    this.mode = "idle";              // idle | play | paused | over
    this.g = null;
    this.aim = null; this.inside = false; this.held = false;
    this.task = null; this.last = 0;
    this.best = Number(localStorage.getItem("best") ?? 0) || 0;
    this.newBest = false;
  }

  async close() { this.stop(); }

  // ── the round ──────────────────────────────────────────────────────────────────────────

  start(cx) {
    this.g = { t: 0, left: ROUND, score: 0, combo: 0, bestCombo: 0, shots: 0, hits: 0, broken: 0, golden: 0, escaped: 0,
      cups: [], bits: [], rings: [], pops: [], beams: [], next: 0.4, cool: 0, face: -1 };
    this.newBest = false;
    this.resume(cx);
  }

  resume(cx) {
    this.mode = "play";
    this.last = Date.now();
    if (!this.task) this.task = cx.timer.every(33, (cx) => this.tick(cx));
    cx.notify();
  }

  stop() { this.task?.cancel(); this.task = null; }

  pause() { if (this.mode === "play") this.mode = "paused"; this.held = false; this.stop(); }

  end() {
    const g = this.g;
    this.mode = "over";
    this.stop();
    if (g.score > this.best) { this.best = g.score; this.newBest = true; localStorage.setItem("best", String(g.score)); }
  }

  hidden() { return Boolean(find(layout(), ID)?.hidden); }

  tick(cx) {
    const now = Date.now(), dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (!this.inside || appWindow()?.active === false || this.hidden()) { this.pause(); cx.notify(); return; }
    this.step(dt);
    cx.notify();
  }

  /** Godi: hovering about the middle, drifting slowly, facing where he aims. */
  godi(g, at = null) {
    const W = this.W, H = this.H, t = g?.t ?? 0;
    const x = at ?? W / 2 + Math.min(220, W * 0.14) * Math.sin(t * 0.4);
    const top = H - GODI.h - 3 + Math.round(3 * Math.sin(t * 2.4));
    const face = g?.face ?? -1;                       // −1 left (as drawn), 1 right
    const left = x - GODI.w / 2;
    const ex = face < 0 ? left + GODI.eyeX : left + GODI.w - GODI.eyeX, ey = top + GODI.eyeY;
    // his far eye, a little ahead of the near one along the glow (as on the memory meter)
    return { x, left, top, face, eyes: [[ex, ey], [ex + face * 2.9, ey - 0.2]] };
  }

  spawn(g) {
    const W = this.W, H = this.H, p = 1 - g.left / ROUND;
    const gold = Math.random() < 0.05 + 0.05 * p;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const amp = rnd(3, 10), lo = 26 + amp, hi = Math.max(lo, H - 26 - amp);
    g.cups.push({ x: dir > 0 ? -24 : W + 24, y0: rnd(lo, hi), y: 0, vx: dir * rnd(60, 130) * (1 + 0.9 * p) * (gold ? 1.45 : 1),
      amp, f: rnd(1.3, 2.6), ph: rnd(0, 6.3), sway: rnd(0, 6.3), gold });
  }

  step(dt) {
    const g = this.g, W = this.W, H = this.H;
    g.t += dt;
    g.left = Math.max(0, g.left - dt);
    g.cool = Math.max(0, g.cool - dt);
    if (this.aim) g.face = this.aim.x < this.godi(g).x ? -1 : 1;
    const p = 1 - g.left / ROUND;
    // glasses come faster as the round goes
    g.next -= dt;
    if (g.next <= 0 && g.left > 0.6) {
      if (g.cups.length < 3 + Math.floor(6 * p)) this.spawn(g);
      g.next = (1.15 - 0.7 * p) * rnd(0.7, 1.3);
    }
    for (const c of g.cups) { c.x += c.vx * dt; c.y = c.y0 + c.amp * Math.sin(c.f * g.t + c.ph); }
    const before = g.cups.length;
    g.cups = g.cups.filter((c) => c.x > -40 && c.x < W + 40);
    g.escaped += before - g.cups.length;
    if (this.held) this.fire(g);
    for (const b of g.bits) {
      b.age += dt; b.vy += GRAVITY * dt * (b.kind === "drop" ? 1 : 0.8);
      b.vx *= 1 - 1.4 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.rot += b.spin * dt;
    }
    g.bits = g.bits.filter((b) => b.age < b.life && b.y < H + 8).slice(-180);
    for (const r of g.rings) r.age += dt;
    g.rings = g.rings.filter((r) => r.age < r.life);
    for (const q of g.pops) q.age += dt;
    g.pops = g.pops.filter((q) => q.age < q.life);
    for (const b of g.beams) b.age += dt;
    g.beams = g.beams.filter((b) => b.age < b.life);
    if (g.left <= 0) this.end();
  }

  /** A shot from his eyes through the aim to the strip's edge: breaks every glass it crosses. */
  fire(g) {
    if (g.cool > 0 || !this.aim) return;
    g.cool = COOL; g.shots++;
    g.face = this.aim.x < this.godi(g).x ? -1 : 1;
    const G = this.godi(g), [ex, ey] = G.eyes[0];
    let dx = this.aim.x - ex, dy = this.aim.y - ey;
    const L = Math.hypot(dx, dy) || 1;
    dx /= L; dy /= L;
    // how far to the edge
    const tx = dx > 0 ? (this.W - ex) / dx : dx < 0 ? -ex / dx : Infinity;
    const ty = dy > 0 ? (this.H - ey) / dy : dy < 0 ? -ey / dy : Infinity;
    const far = Math.min(tx, ty);
    const hit = g.cups.filter((c) => {
      const along = (c.x - ex) * dx + (c.y - ey) * dy;
      return along > 0 && along < far + HIT_R && Math.abs((c.x - ex) * dy - (c.y - ey) * dx) <= HIT_R;
    });
    g.beams.push({ eyes: G.eyes.map(([x, y]) => [x, y]), x1: ex + dx * far, y1: ey + dy * far, age: 0, life: 0.24 });
    if (!hit.length) { g.combo = 0; this.fizz(g, ex + dx * far, ey + dy * far); return; }
    g.hits++;
    g.combo++;
    g.bestCombo = Math.max(g.bestCombo, g.combo);
    const mult = Math.min(5, 1 + Math.floor((g.combo - 1) / 4));
    for (const c of hit) {
      const pts = (c.gold ? 50 : 10) * mult;
      g.score += pts; g.broken++;
      if (c.gold) g.golden++;
      this.shatter(g, c);
      g.pops.push({ x: c.x, y: c.y - 22, text: c.gold ? `+${pts} masala!` : `+${pts}`, col: c.gold ? GOLD : P.glow, age: 0, life: 0.9, big: c.gold });
    }
    if (hit.length > 1) {
      const bonus = 15 * (hit.length - 1) * mult;
      g.score += bonus;
      const c = hit[hit.length - 1];
      g.pops.push({ x: c.x, y: c.y - 38, text: `${hit.length > 2 ? "Chai party!" : "Double chai!"} +${bonus}`, col: WHITE, age: 0, life: 1.1, big: true });
    }
    g.cups = g.cups.filter((c) => !hit.includes(c));
  }

  /** A glass breaks: shards, a splash of tea, a ring of steam. */
  shatter(g, c) {
    for (let i = 0; i < 9; i++) {
      const a = rnd(0, 6.3), v = rnd(60, 210);
      g.bits.push({ kind: "shard", x: c.x + rnd(-6, 6), y: c.y + rnd(-10, 10), vx: Math.cos(a) * v, vy: Math.sin(a) * v - 70,
        age: 0, life: rnd(0.5, 0.9), size: rnd(2, 4.5), rot: rnd(0, 6.3), spin: rnd(-14, 14) });
    }
    for (let i = 0; i < 16; i++) {
      const a = rnd(-Math.PI, 0), v = rnd(40, 170);
      g.bits.push({ kind: "drop", x: c.x + rnd(-5, 5), y: c.y + rnd(-2, 8), vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30,
        age: 0, life: rnd(0.45, 0.85), size: rnd(0.9, 2.3), rot: 0, spin: 0, col: c.gold ? GOLD : TEA[i % 3] });
    }
    g.rings.push({ x: c.x, y: c.y, age: 0, life: 0.38, gold: c.gold });
  }

  /** A miss: a few sparks where the beam meets the strip's edge. */
  fizz(g, x, y) {
    for (let i = 0; i < 6; i++) {
      const a = rnd(0, 6.3), v = rnd(30, 110);
      g.bits.push({ kind: "spark", x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: rnd(0.2, 0.4), size: 1, rot: 0, spin: 0 });
    }
  }

  press(e, cx) {
    if (e.local_position) this.aim = { x: e.local_position.x / zoom(), y: e.local_position.y / zoom() };
    if (this.mode === "idle") { this.start(cx); return; }
    if (this.mode === "over") return;              // its buttons decide
    if (this.mode === "paused") { this.resume(cx); return; }
    this.held = true;
    this.fire(this.g);
    cx.notify();
  }

  // ── drawing ────────────────────────────────────────────────────────────────────────────

  render(cx) {
    const W = this.W, H = this.H, playing = this.mode === "play";
    const kids = [ramp(180, A("#2a0f12", 0.7), A("#0b0a0e", 0.35)), this.horizon()];
    if (W > 0 && H > 0) {
      const g = this.g, live = this.mode !== "idle" && g;
      if (live) kids.push(...this.scene(g));
      else kids.push(...this.still());
      if (this.mode === "play" || this.mode === "paused") kids.push(this.hud(g, cx));
      if (this.mode === "paused") kids.push(this.card(cx, "Paused", "Point back here and click to carry on", null));
      if (this.mode === "over") kids.push(this.overCard(cx));
      if (this.mode === "idle") kids.push(this.intro(cx));
    }
    return div().id("chai-root").relative().size_full().overflow_hidden().rounded(16)
      .when(playing, (e) => e.cursor_crosshair())
      .on_size_change((s, cx) => { const z = zoom(); this.W = s.width / z; this.H = s.height / z; cx.notify(); })
      .on_hover((on, cx) => { this.inside = on; if (!on) this.held = false; if (!on && this.mode === "play") { this.pause(); cx.notify(); } })
      .on_mouse_move((e) => { const z = zoom(); this.aim = { x: e.local_position.x / z, y: e.local_position.y / z }; })
      .on_mouse_down("left", (e, cx) => this.press(e, cx))
      .on_window_mouse_up("left", () => { this.held = false; })
      .children(kids);
  }

  /** A faint warm glow along the bottom edge, where his laser light falls. */
  horizon() {
    return div().absolute().left(0).right(0).bottom(0).h(26).child(ramp(0, A(P.shade, 0.16), A(P.shade, 0)));
  }

  cupEl(c, t) {
    const k = Math.round(2 + 2 * Math.sin(t * 1.7 + c.sway));
    const [tilt, fw, fh] = CUP.frames[clamp(k, 0, CUP.frames.length - 1)];
    const top = c.y - CUP.glassDy - fh / 2, left = c.x - fw / 2;
    const parts = [];
    if (c.gold) {
      parts.push(div().absolute().left(c.x - 24).top(c.y - 24).size(48).rounded_full().bg(A(GOLD, 0.08)));
      parts.push(div().absolute().left(c.x - 17).top(c.y - 17).size(34).rounded_full().bg(A(GOLD, 0.16)));
      parts.push(div().absolute().left(c.x - 15).top(c.y - 15).size(30).rounded_full().border(1).border_color(A(GOLD, 0.7)));
    }
    parts.push(image(`${ART}/cup-${tilt}.png`).absolute().left(Math.round(left)).top(Math.round(top)).w(fw).h(fh));
    return div().absolute().left(0).top(0).size(0).children(parts);
  }

  godiEl(G) {
    return image(`${ART}/godi-${G.face < 0 ? "l" : "r"}.png`).absolute().left(Math.round(G.left)).top(G.top).w(GODI.w).h(GODI.h);
  }

  /** The round in play (or paused, or just over). */
  scene(g) {
    const W = this.W, H = this.H, t = g.t, out = [];
    const at = (path, color) => globalThis.window.paint_path(path, color).absolute().left(0).top(0).w(W).h(H);
    const line = (w, pts) => { const b = PathBuilder.stroke(w); pts.forEach(([x, y], i) => (i ? b.line_to(x, y) : b.move_to(x, y))); return b.build(); };
    for (const c of g.cups) out.push(this.cupEl(c, t));
    // the steam rings where glasses broke
    for (const r of g.rings) {
      const f = r.age / r.life, D = 10 + 46 * f;
      out.push(div().absolute().left(r.x - D / 2).top(r.y - D / 2).size(D).rounded_full().border(2)
        .border_color(A(r.gold ? GOLD : "#ffffff", 0.55 * (1 - f))).bg(A(r.gold ? GOLD : TEA[0], 0.18 * (1 - f))));
    }
    // shards (glass triangles), tea drops, sparks: one path per colour and age, so few elements
    const buckets = new Map();
    const add = (key, poly) => { if (!buckets.has(key)) buckets.set(key, PathBuilder.fill()); const b = buckets.get(key); poly.forEach(([x, y], i) => (i ? b.line_to(x, y) : b.move_to(x, y))); b.close(); };
    for (const b of g.bits) {
      const old = b.age / b.life > 0.55 ? 1 : 0;
      if (b.kind === "shard") {
        add(`${GLASS}|${old}`, [0, 2.3, 4.1].map((a, j) => [b.x + Math.cos(b.rot + a) * b.size * (j ? 1 : 1.5), b.y + Math.sin(b.rot + a) * b.size * (j ? 1 : 1.5)]));
      } else if (b.kind === "drop") {
        add(`${b.col}|${old}`, [0, 1, 2, 3, 4, 5].map((j) => [b.x + Math.cos(j * 1.047) * b.size, b.y + Math.sin(j * 1.047) * b.size]));
      } else {
        add(`${WHITE}|${old}`, [[b.x - 1, b.y - 1], [b.x + 1, b.y - 1], [b.x + 1, b.y + 1], [b.x - 1, b.y + 1]]);
      }
    }
    for (const [key, b] of buckets) {
      const [col, old] = key.split("|");
      out.push(at(b.build(), A(col, old === "1" ? 0.45 : col === GLASS ? 0.9 : 0.95)));
    }
    // Godi, then his beams over him (they leave his eyes)
    const G = this.godi(g);
    out.push(this.godiEl(G));
    if (this.mode === "play" && this.aim) {
      // the laser sight: a faint line from his eye to the aim, and the reticle
      const [ex, ey] = G.eyes[0], { x: ax, y: ay } = this.aim;
      out.push(at(line(1, [[ex, ey], [ax, ay]]), A(P.lit, 0.16)));
      const ready = g.cool <= 0;
      out.push(div().absolute().left(ax - 8).top(ay - 8).size(16).rounded_full().border(1.5).border_color(A(ready ? P.glow : P.shade, ready ? 0.95 : 0.6)));
      out.push(div().absolute().left(ax - 1).top(ay - 1).size(2).rounded_full().bg(A(WHITE, 0.95)));
      for (const [x0, y0, x1, y1] of [[-13, 0, -9, 0], [9, 0, 13, 0], [0, -13, 0, -9], [0, 9, 0, 13]]) {
        out.push(at(line(1.2, [[ax + x0, ay + y0], [ax + x1, ay + y1]]), A(P.glow, ready ? 0.9 : 0.45)));
      }
    }
    for (const b of g.beams) {
      const f = 1 - b.age / b.life;
      b.eyes.forEach(([ex, ey], i) => {
        const to = [b.x1, b.y1 + (i ? 1.2 : 0)], al = (i ? 0.75 : 1) * f;
        const w = 1 + 0.6 * f;                         // fired thick, thinning as it fades
        out.push(at(line(9 * w, [[ex, ey], to]), A(P.shade, 0.18 * al)));
        out.push(at(line(4 * w, [[ex, ey], to]), A(P.lit, 0.55 * al)));
        out.push(at(line(2 * w, [[ex, ey], to]), A(P.glow, 0.95 * al)));
        out.push(at(line(0.9, [[ex, ey], to]), A(WHITE, al)));
      });
    }
    // his eyes: glowing, brighter just after a shot
    const flash = g.beams.length ? 1 - g.beams[g.beams.length - 1].age / 0.24 : 0;
    G.eyes.forEach(([ex, ey], i) => {
      const D = (i ? 4 : 6) * (1 + 0.8 * flash);
      out.push(div().absolute().left(ex - D / 2).top(ey - D / 2).size(D).rounded_full().bg(A(P.glow, 0.45 + 0.3 * flash)));
      out.push(div().absolute().left(ex - 1).top(ey - 1).size(2).rounded_full().bg(A(WHITE, 1)));
    });
    // points rising off broken glasses
    for (const q of g.pops) {
      const f = q.age / q.life;
      out.push(div().absolute().left(q.x - 70).w(140).top(Math.max(14, q.y - 16 * f)).flex().justify_center()
        .text_size(q.big ? 13 : 12).font_weight(800).text_color(A(q.col, f < 0.6 ? 1 : 1 - (f - 0.6) / 0.4)).child(q.text));
    }
    return out;
  }

  /** At rest: a few glasses hanging in the air and Godi, a still picture (bobbing natively only
   *  when lite mode is off). */
  still() {
    const W = this.W, H = this.H, out = [], bob = !liteOn();
    const spots = [[0.08, 0.36, 2], [0.2, 0.62, 1], [0.33, 0.3, 3], [0.66, 0.34, 1], [0.78, 0.64, 3], [0.91, 0.32, 2]];
    spots.forEach(([fx, fy, k], i) => {
      const [tilt, fw, fh] = CUP.frames[k], x = W * fx, y = H * fy;
      let el = image(`${ART}/cup-${tilt}.png`).absolute().left(Math.round(x - fw / 2)).top(Math.round(y - CUP.glassDy - fh / 2)).w(fw).h(fh);
      if (bob) el = el.loop("top", { from: Math.round(y - CUP.glassDy - fh / 2) - 3, to: Math.round(y - CUP.glassDy - fh / 2) + 3, period: 2200 + 330 * i });
      out.push(el);
    });
    const G = this.godi(null, W / 2 + 230);          // beside the intro card, facing the glasses
    let gd = this.godiEl(G);
    if (bob) gd = gd.loop("top", { from: G.top - 3, to: G.top + 3, period: 2600 });
    out.push(gd);
    return out;
  }

  // ── words and buttons ──────────────────────────────────────────────────────────────────

  button(id, label, primary, act) {
    return div().id(id).relative().h(26).px(14).rounded_full().flex().items_center().justify_center().cursor_pointer()
      .border(1).border_color(A(primary ? P.lit : "#ffffff", primary ? 0.9 : 0.18))
      .bg(primary ? P.shade : A("#ffffff", 0.06))
      .hover((s) => s.border_color(A(P.glow, 1)).bg(primary ? P.lit : A("#ffffff", 0.12)))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); act(cx); })
      .child(div().relative().text_size(12).font_weight(800).text_color(primary ? "#fff3ec" : A("#ffffff", 0.8)).child(label));
  }

  closeBtn() {
    return div().id("chai-close").size(22).rounded_full().flex().items_center().justify_center().cursor_pointer()
      .text_size(14).text_color(A("#ffffff", 0.55)).hover((s) => s.bg(A("#ffffff", 0.1)).text_color("#ffffff"))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.stop(); this.mode = "idle"; run("layout.hide", { id: ID }); cx.notify(); })
      .child("×");
  }

  title(size = 15) {
    return h_flex().gap(6).items_center()
      .child(div().text_size(size).font_weight(900).italic().text_color(P.glow).child("CHAI"))
      .child(div().text_size(size).font_weight(900).italic().text_color("#fff3ec").child("BREAK"));
  }

  intro(cx) {
    return div().absolute().left(0).top(0).size_full().flex().items_center().justify_center()
      .child(v_flex().items_center().gap(5).px(18).py(10).rounded(14).bg(A(P.ink, 0.72)).border(1).border_color(A(P.lit, 0.45))
        .child(this.title(17))
        .child(div().text_size(11).text_color(A("#ffffff", 0.75)).child("Break the flying cutting chai with Modi's laser eyes"))
        .child(div().text_size(10).text_color(A("#ffffff", 0.5)).child("Aim with the pointer · click or hold to fire · 60 s · golden masala chai = 50"))
        .child(h_flex().gap(8).items_center().mt(3)
          .child(this.button("chai-play", "Play", true, (cx) => this.start(cx)))
          .child(div().text_size(11).text_color(A(P.glow, 0.85)).child(`Best ${this.best}`))))
      .child(div().absolute().top(8).right(10).child(this.closeBtn()));
  }

  hud(g, cx) {
    const W = this.W, mult = Math.min(5, 1 + Math.floor(Math.max(0, g.combo - 1) / 4));
    const frac = g.left / ROUND;
    return div().absolute().left(0).top(0).size_full()
      // the time left: a thin bar across the top, emptying
      .child(div().absolute().left(16).top(6).w(W - 32).h(3).rounded_full().bg(A("#ffffff", 0.07)))
      .child(div().absolute().left(16).top(6).w(Math.max(0, (W - 32) * frac)).h(3).rounded_full().overflow_hidden()
        .child(ramp(90, frac < 0.2 ? P.lit : P.deep, frac < 0.2 ? "#ffd2b8" : P.lit)))
      .child(h_flex().absolute().left(16).top(14).gap(10).items_center()
        .child(this.title(12))
        .child(div().text_size(18).font_weight(900).text_color("#ffffff").child(String(g.score)))
        .when(mult > 1, (e) => e.child(div().px(7).py(1).rounded_full().bg(A(P.lit, 0.25)).border(1).border_color(A(P.lit, 0.8))
          .text_size(11).font_weight(800).text_color(P.glow).child(`x${mult} combo`))))
      .child(h_flex().absolute().right(10).top(12).gap(10).items_center()
        .child(div().text_size(12).font_weight(700).text_color(g.left < 10 ? P.lit : A("#ffffff", 0.75)).child(`${Math.ceil(g.left)} s`))
        .child(div().text_size(11).text_color(A(P.glow, 0.8)).child(`Best ${this.best}`))
        .child(this.closeBtn()));
  }

  card(cx, head, sub, extra) {
    return div().absolute().left(0).top(0).size_full().bg(A("#000000", 0.35)).flex().items_center().justify_center()
      .child(v_flex().items_center().gap(4).px(18).py(10).rounded(14).bg(A(P.ink, 0.85)).border(1).border_color(A(P.lit, 0.6))
        .child(div().text_size(15).font_weight(900).text_color(P.glow).child(head))
        .child(div().text_size(11).text_color(A("#ffffff", 0.7)).child(sub))
        .when(Boolean(extra), (e) => e.child(extra)));
  }

  overCard(cx) {
    const g = this.g, acc = g.shots ? Math.round((100 * g.hits) / g.shots) : 0;
    const meme = MEMES.filter(([min]) => g.score >= min).pop()[1];
    return div().absolute().left(0).top(0).size_full().bg(A("#000000", 0.4)).flex().items_center().justify_center()
      .child(h_flex().gap(16).items_center().px(18).py(10).rounded(14).bg(A(P.ink, 0.88)).border(1).border_color(A(P.lit, 0.7))
        .child(v_flex().items_center().gap(1)
          .child(div().text_size(10).font_weight(800).text_color(A(P.glow, 0.8)).child("TIME UP"))
          .child(div().text_size(26).font_weight(900).text_color("#ffffff").child(String(g.score)))
          .child(div().text_size(10).font_weight(800).text_color(this.newBest ? GOLD : A("#ffffff", 0.5)).child(this.newBest ? "NEW BEST!" : `Best ${this.best}`)))
        .child(v_flex().gap(3)
          .child(div().text_size(14).font_weight(800).italic().text_color(P.glow).child(meme))
          .child(div().text_size(11).text_color(A("#ffffff", 0.65))
            .child(`${g.broken} broken · ${acc}% accuracy · best combo ${g.bestCombo} · ${g.golden} golden · ${g.escaped} got away`))
          .child(h_flex().gap(8).mt(3)
            .child(this.button("chai-again", "Play again", true, (cx) => this.start(cx)))
            .child(this.button("chai-done", "Done", false, (cx) => { this.mode = "idle"; cx.notify(); })))))
      .child(div().absolute().top(8).right(10).child(this.closeBtn()));
  }
}
