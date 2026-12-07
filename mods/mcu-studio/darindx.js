// Dr. Doom and Modi aim at the same eased fill value the memory bar draws.
import { div, image, svg, PathBuilder, Background } from "gpui-kit";
import { h_flex, v_flex, Popup } from "gpui-base";
import { settings, run, layout } from "herdr";
import { ROOT, A, makdaOn, find } from "./kit.js";
import { MEM, memUsed } from "./perf.js";
import { FIG, PAL } from "./darindx-art.js";
import { GFIG, GPAL, GHEAD } from "./godi-art.js";

const FOOTER = 244;                // the sidebar footer's height without the strip (layouts/patelpad.json)
const BAR_X = 18, CARD_TOP = 2;    // the meter's inset; the card's top margin without the strip
// The center line is 36 px beneath the character strip.
const barY = (h) => 36 + h.stage;
// Each hero on the meter: his picture, where the beam leaves it (px in it), the strip he needs
// above the card, how far right of the card's edge and above the card he is, his colours, and
// the beam's manner (pulse speed and spacing, px; a laser's white-hot core; the tooltip).
const HEROES = {
  darindx: { part: "darindx.meter", fig: FIG, from: [FIG.handX, FIG.handY], pal: PAL, stage: 146,
    right: 14, lift: 6, float: 0, laser: false, tip: null },
  // Godi: his whole body, head to boots, 140 px (a little smaller than the first 160, as the
  // person asked), floating 6 px clear of the card so his boots never touch it, even at the bottom
  // of his drift. face: his front head from the plan-usage bars, on the tooltip's badge.
  godi: { part: "godi.meter", fig: GFIG, from: [GFIG.eyeX, GFIG.eyeY], pal: GPAL, stage: 148,
    right: 20, lift: 6, float: 2.5, laser: true, tip: "Claudey Bhujyam!!",
    face: ["godi/head-24.png", GHEAD.w24, 24] },   // laser: laserView
};
/** The hero on the memory meter now (null: none). */
export const meterHero = () => (makdaOn("darindx.meter") ? HEROES.darindx : makdaOn("godi.meter") ? HEROES.godi : null);
/** The strip above the Memory card the hero needs (memory.js memRow), px. */
export const stage = () => meterHero()?.stage ?? 0;
const zoom = () => Number(settings()?.zoom) || 1;
const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = (a, b, v) => { const x = clampN((v - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
/** Gives the sidebar footer the strip's room while a hero is shown, and takes it back after. */
export function fitFooter() {
  const want = FOOTER + stage();
  const now = find(layout(), "sidebar-footer")?.size?.px;
  if (now !== want) run("layout.resize", { id: "sidebar-footer", px: want });
}

export function flameState() {
  return { t: 0, last: 0, fill: null, sparks: [], acc: 0, surge: 0, nextSurge: 2, seed: 11 };
}
const rnd = (fx) => { fx.seed = (fx.seed * 16807) % 2147483647; return fx.seed / 2147483647; };

const target = () => (MEM.total ? Math.round(memUsed() * 100) : 0);
/** The meter's fill as drawn while he's shown: eased toward the real figure. */
export const flameFill = (fx) => (fx.fill ?? target());

function geom(size, h, t) {
  const W = size.width / zoom(), H = size.height / zoom();
  // a floating hero drifts up and down and a little sideways (whole px: pictures sit on whole px)
  const bx = h.float ? Math.round(0.8 * Math.sin(t * 1.6)) : 0;
  const by = h.float ? Math.round(h.float * Math.sin(t * 2.4)) : 0;
  const left = W - h.right - h.fig.w + bx;
  const top = CARD_TOP + h.stage - h.fig.h - h.lift + by;
  return { W, H, left, top, hx: left + h.from[0], hy: top + h.from[1] };
}
/** Where the fill ends, footer px. */
const endOf = (fx, g) => BAR_X + (clampN(flameFill(fx), 0, 100) / 100) * (g.W - 2 * BAR_X);

/** One step (true: draw again). `size`: the footer's, from its on_size_change. */
export function flameTick(fx, size) {
  if (!size) return false;
  const now = Date.now();
  const dt = clampN((now - (fx.last || now)) / 1000, 0, 0.05);
  fx.last = now;
  if (!dt) return false;
  fx.t += dt;
  const want = target();
  fx.fill = fx.fill == null ? want : fx.fill + (want - fx.fill) * (1 - Math.exp(-dt / 0.2));
  if (Math.abs(fx.fill - want) < 0.02) fx.fill = want;
  const h = meterHero();
  if (h?.laser) laserTick(fx, h, size, dt);
  return true;
}

/** Draw Doom's straight palm beam along the same segment at all intensity levels. */
export function flameView(fx, size) {
  const h = meterHero();
  if (!size || !h) return null;
  if (h.laser) return laserView(fx, size, h);
  const P = h.pal, t = fx.t, g = geom(size, h, t);
  const start = [g.hx, g.hy], end = [endOf(fx, g), barY(h)];
  const dx = end[0] - start[0], dy = end[1] - start[1];
  const distance = Math.hypot(dx, dy);
  const strength = 0.85 + 0.15 * Math.sin(t * 16);
  const beam = (width, color, from = start, to = end) => {
    const path = PathBuilder.stroke(width).move_to(...from).line_to(...to).build();
    return globalThis.window.paint_path(path, color).absolute().left(0).top(0).w(g.W).h(g.H);
  };
  const orb = ([x,y], radius, color) => div().absolute().left(x-radius).top(y-radius)
    .size(radius*2).rounded_full().bg(color);
  const nodes = [
    figureEl(h, g, fx),
    beam(12, A(P.glow, 0.14 * strength)),
    beam(6, A(P.lit, 0.54 * strength)),
    beam(3, P.glow),
    beam(1.2, "#f1ffe5").id("doom-beam-core"),
    orb(start, 7, A(P.glow, 0.3 * strength)),
    orb(start, 2.3, "#edffe1"),
    orb(end, 4.5, A(P.glow, 0.32 * strength)),
    orb(end, 1.9, P.shine),
  ];
  // Luminous pulses travel toward the fill tip without changing the direction of the beam.
  const along = pixels => [start[0] + dx*pixels/distance, start[1] + dy*pixels/distance];
  for (let offset = (t * 190) % 74; offset < distance; offset += 74) {
    const alpha = smooth(0, 10, offset) * smooth(0, 16, distance-offset);
    nodes.push(beam(4.2, A(P.shine, 0.82 * alpha), along(offset), along(Math.min(distance, offset+14))));
  }
  return div().id("pp-hero").absolute().left(0).top(0).size(0).children(nodes);
}

/** The hero's picture; if he has a line (h.tip), pointing at him pops up his bubble above him. */
function figureEl(h, g, fx) {
  const pic = image(`${ROOT}/${h === HEROES.godi ? "godi" : "darindx"}/${h.fig.file}`);
  if (!h.tip) return pic.absolute().left(g.left).top(g.top).w(h.fig.w).h(h.fig.h);
  const trigger = div().id("pp-hero-fig").w(h.fig.w).h(h.fig.h)
    .on_hover((on, cx) => { fx.tipAt = on ? fx.t : null; cx.notify(); })
    .child(pic.size_full());
  let pop = Popup.new("pp-hero-tip", trigger).anchor("bottom_center");
  if (fx.tipAt != null) pop = pop.content(tipBubble(h, fx));
  return div().absolute().left(g.left).top(g.top).child(pop);
}

/** A rounded rectangle (or, with r = h / 2 = w / 2, a circle) as a filled path at 0,0. */
function rounded(w, h, r) {
  const pts = [];
  for (const [cx, cy, a0] of [[w - r, r, -Math.PI / 2], [w - r, h - r, 0], [r, h - r, Math.PI / 2], [r, r, Math.PI]]) {
    for (let i = 0; i <= 6; i++) { const a = a0 + (i / 6) * (Math.PI / 2); pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  }
  return PathBuilder.fill().add_polygon(pts, true).build();
}
/** A shape filled with a gradient (gradients only fill paths here, not .bg()). */
const shade = (path, w, h, angle, from, to) =>
  globalThis.window.paint_path(path, Background.linear_gradient(angle, from, to)).absolute().left(0).top(0).w(w).h(h);

/** His line in a bubble of his own: dark glass in his reds with a laser-orange edge and glow, a
 *  burning badge, a sheen sweeping across, a laser line under it; it pops up and settles. */
function tipBubble(h, fx) {
  const P = h.pal, since = fx.t - fx.tipAt;
  const e = smooth(0, 0.22, since);                       // pops in over a fifth of a second
  const sweep = (since * 0.8) % 1.6;                      // a sheen crossing it now and then
  const W = 212, H = 46, R = 14, clear = A("#ffffff", 0), sheen = A("#ffffff", 0.13);
  const card = div().relative().w(W).h(H).rounded(R).overflow_hidden()
    .child(shade(rounded(W, H, R), W, H, 135, "#33100f", "#110506"))
    .child(div().absolute().left(-40 + sweep * 200).top(0).w(36).h(H)
      .child(shade(rounded(18, H, 0), 18, H, 90, clear, sheen))
      .child(div().absolute().left(18).top(0).w(18).h(H).child(shade(rounded(18, H, 0), 18, H, 90, sheen, clear))))
    .child(div().absolute().left(14).top(H - 2).w(W - 28).h(2).child(shade(rounded(W - 28, 2, 1), W - 28, 2, 90, A(P.lit, 0), P.lit)))
    .child(h_flex().absolute().left(0).top(0).w(W).h(H).gap(9).items_center().pl(9).pr(12)
      // his badge: his own face (the plan-usage bars' head) in a laser-orange ring
      .child(div().relative().size(32).flex_none().flex().items_center().justify_center()
        .child(shade(rounded(32, 32, 16), 32, 32, 135, P.glow, P.shade))
        .child(div().absolute().left(2).top(2).size(28).rounded_full().bg("#1f0a0c"))
        .child(h.face
          ? image(`${ROOT}/${h.face[0]}`).relative().w(h.face[1]).h(h.face[2])
          : svg(`${ROOT}/icons/sparkles.svg`).relative().size(14).text_color("#fff6f0"))
        .child(div().absolute().left(0).top(0).size(32).rounded_full().border(1).border_color(A("#fff6f0", 0.35))))
      .child(v_flex().gap(1).min_w(0)
        .child(div().text_size(9).font_weight(800).text_color(A(P.glow, 0.95)).child("MODI SAYS"))
        .child(div().text_size(15).font_weight(800).italic().text_color("#fff3ec").child(h.tip))))
    .child(div().absolute().left(0).top(0).w(W).h(H).rounded(R).border(1).border_color(A(P.lit, 0.8)));
  return v_flex().items_center().pb(4 + 8 * (1 - e)).opacity(e)
    .child(div().relative().w(W).h(H)
      .child(div().absolute().left(-6).top(-6).w(W + 12).h(H + 12).rounded(R + 6).bg(A(P.lit, 0.08 + 0.04 * Math.sin(fx.t * 3))))
      .child(div().absolute().left(-3).top(-3).w(W + 6).h(H + 6).rounded(R + 3).bg(A(P.lit, 0.14)))
      .child(card))
    .child(div().mt(4).size(8).rounded_full().bg("#1f0a0c").border(1).border_color(A(P.lit, 0.8)))
    .child(div().mt(2).size(4).rounded_full().bg(A(P.glow, 0.95)));
}

// ── Heat vision (Godi) ─────────────────────────────────────────────────────────────────────

const WHITE = "#fff7f2";
/** A shimmer in −1…1 from a few fast waves (a laser's hum). */
const hum = (t, k = 0) => 0.5 * Math.sin(t * 37 + k) + 0.3 * Math.sin(t * 53 + 2 * k + 1) + 0.2 * Math.sin(t * 91 + 3 * k + 2);
/** Where the beams strike: just inside the end of the fill, on the bar's middle line. */
const strikeOf = (fx, h, g) => [Math.max(endOf(fx, g), BAR_X + 8) - 2, barY(h)];
/** His two eyes, footer px: the near one (the glow in the picture) and the far one, ahead of it
 *  past the bridge of his nose (he faces left), along the same band of glow. Scaled from the
 *  160 px figure. */
const eyesOf = (h, g) => { const k = h.fig.h / 160; return [[g.hx, g.hy], [g.hx - 5 * k, g.hy - 0.3 * k]]; };

/** Surges now and then, and sparks thrown off where the beams strike. */
function laserTick(fx, h, size, dt) {
  const g = geom(size, h, fx.t), [sx, sy] = strikeOf(fx, h, g);
  let burst = 0;
  if (fx.t >= fx.nextSurge) { fx.surge = 0.4; fx.nextSurge = fx.t + 2.6 + rnd(fx) * 1.8; burst = 12; }
  fx.surge = Math.max(0, fx.surge - dt);
  fx.acc += 24 * dt;
  const n = Math.floor(fx.acc) + burst;
  fx.acc -= Math.floor(fx.acc);
  for (let i = 0; i < n; i++) {
    // mostly up and out of the bar, a few skidding along it
    const a = -Math.PI / 2 + (rnd(fx) - 0.5) * 2.6;
    const v = 50 + rnd(fx) * (burst ? 120 : 90);
    fx.sparks.push({ x: sx + (rnd(fx) - 0.5) * 3, y: sy - 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: 0.3 + rnd(fx) * 0.45 });
  }
  fx.sparks = fx.sparks.filter((p) => {
    p.age += dt;
    p.vy += 300 * dt; p.vx *= 1 - 1.2 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    return p.age < p.life && p.y < sy + 14;        // they die out just below the bar, inside the card
  }).slice(-70);
}

/** Godi, his heat vision and the meter's burning end, in footer px. */
function laserView(fx, size, h) {
  const P = h.pal, t = fx.t, g = geom(size, h, t);
  const [sx, sy] = strikeOf(fx, h, g), fe = sx + 2;
  const at = (path, color) => globalThis.window.paint_path(path, color).absolute().left(0).top(0).w(g.W).h(g.H);
  const line = (w, pts) => { const b = PathBuilder.stroke(w); pts.forEach(([x, y], i) => (i ? b.line_to(x, y) : b.move_to(x, y))); return b.build(); };
  const surge = smooth(0, 0.4, fx.surge);                  // 1 at a surge's start, easing to 0
  const kids = [];
  // the end of the fill, white-hot: a smooth heat ramp over the bar's own colour, glowing orange,
  // then white at the very end (gradients, so it has no steps, like the bar under it)
  const room = fe - BAR_X - 2;
  const heat = Math.min(1, 0.85 + 0.15 * hum(t, 4) + 0.2 * surge);
  for (const [len, from, to] of [[30, A(P.lit, 0), A(P.glow, 0.8 * heat)], [13, A(P.glow, 0), A(WHITE, 0.95 * heat)]]) {
    const L = Math.min(len, room);
    if (L > 6) kids.push(div().absolute().left(fe - 1 - L).top(sy - 3).child(shade(rounded(L, 6, 3), L, 6, 90, from, to)));
  }
  // the strike: a soft bloom of light (many faint layers, so no rings show) and a short flare
  const bloom = (0.85 + 0.15 * hum(t, 3)) * (1 + 0.45 * surge);
  for (const [d, col, al] of [[36, P.shade, 0.04], [30, P.shade, 0.05], [24, P.lit, 0.06], [19, P.lit, 0.08], [14, P.glow, 0.12],
    [10, P.glow, 0.2], [7, P.shine, 0.35], [4.5, WHITE, 0.9]]) {
    const D = d * bloom;
    kids.push(div().absolute().left(sx - D / 2).top(sy - D / 2).size(D).rounded_full().bg(A(col, Math.min(1, al * (1 + 0.3 * surge)))));
  }
  kids.push(div().absolute().left(sx - 13 * bloom).top(sy - 0.5).w(26 * bloom).h(1).bg(A(P.shine, 0.22)));
  kids.push(div().absolute().left(sx - 6 * bloom).top(sy - 0.5).w(12 * bloom).h(1).bg(A(WHITE, 0.4)));
  // sparks: streaks along their flight, white when new, then orange, then the deep red
  const buckets = [[0, 0.3, WHITE, 0.95], [0.3, 0.65, P.glow, 0.85], [0.65, 1.01, P.lit, 0.6]];
  for (const [a0, a1, col, al] of buckets) {
    const b = PathBuilder.stroke(1);
    let any = false;
    for (const p of fx.sparks) {
      const f = p.age / p.life;
      if (f < a0 || f >= a1) continue;
      b.move_to(p.x, p.y).line_to(p.x - p.vx * 0.04, p.y - p.vy * 0.04);
      any = true;
    }
    if (any) kids.push(at(b.build(), A(col, al)));
  }
  // him, then the beams and his eyes burning over the picture
  kids.push(figureEl(h, g, fx));
  const eyes = eyesOf(h, g);
  // the beams, over him (they leave his eyes in front of his face, so the picture mustn't hide
  // where they start): wide red glow, orange body, white core, humming; thicker in a surge
  const wk = 1 + 0.12 * hum(t, 1) + 0.7 * surge;
  eyes.forEach(([ex, ey], i) => {
    const to = [sx, sy + (i ? 1 : -1)];
    const al = (i ? 0.75 : 1) * (0.9 + 0.1 * hum(t, 2 + i));
    kids.push(at(line(7 * wk, [[ex, ey], to]), A(P.shade, 0.12 * al)));
    kids.push(at(line(3.4 * wk, [[ex, ey], to]), A(P.lit, 0.4 * al)));
    kids.push(at(line(1.7 * wk, [[ex, ey], to]), A(P.glow, 0.85 * al)));
    kids.push(at(line(0.8, [[ex, ey], to]), A(WHITE, 0.95 * al)));
  });
  // streaks of energy racing down the near beam
  {
    const [ex, ey] = eyes[0], dx = sx - ex, dy = sy - 1 - ey;
    for (let k = 0; k < 3; k++) {
      const a = (t * 2.4 + k / 3) % 1, b = Math.min(1, a + 0.09);
      kids.push(at(line(1.6, [[ex + dx * a, ey + dy * a], [ex + dx * b, ey + dy * b]]), A(WHITE, 0.75 * Math.sin(Math.PI * a))));
    }
  }
  const glow = (0.8 + 0.2 * hum(t, 5)) * (1 + 0.6 * surge);
  for (const [i, [ex, ey]] of eyes.entries()) {
    const D = (i ? 5 : 7) * glow;
    kids.push(div().absolute().left(ex - D / 2).top(ey - D / 2).size(D).rounded_full().bg(A(P.glow, 0.5)));
    if (!i) {
      kids.push(at(line(0.8, [[ex - 4 * glow, ey], [ex + 4 * glow, ey]]), A(WHITE, 0.8)));
      kids.push(at(line(0.8, [[ex, ey - 2.5 * glow], [ex, ey + 2.5 * glow]]), A(WHITE, 0.6)));
    }
    const d = i ? 2 : 2.6;
    kids.push(div().absolute().left(ex - d / 2).top(ey - d / 2).size(d).rounded_full().bg(A(WHITE, 1)));
  }
  return div().id("pp-hero").absolute().left(0).top(0).size(0).children(kids);
}
