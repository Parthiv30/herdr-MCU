// Herdr MCU: the arms-out spider holding the two side panels together.
//
// Two places he can hang (the Makda panel's "Over Claude Code's text" switch, makda.js):
// - Over the text (default): the mode bar keeps its usual 66 px (its row and the web ring's top
//   band) and he hangs in a see-through overlay window (role "hangover", `hangOverView`) that
//   spans from the sidebar's edge to the panel's edge, just under the mode bar's labels, over the
//   top of the terminal. Herdr has no other way to draw over a terminal, and an overlay takes
//   every press inside its rectangle: the strip under him doesn't take clicks or selection
//   (the wheel is passed on to the terminal). An overlay can't move, so the mode bar replaces it
//   (`syncOverlay`) once the space between the panels has settled after a change.
// - In his own space: the mode bar (modebar.js) draws him and grows to fit him plus his room;
//   the 8 px gaps beside the center card are `bridge` blocks that carry his strands across.
//
// His size and the room he has to move up and down in come from the Makda panel (`hangGeo`).
// From each fist a fan of silk spreads to a panel's edge: four strands up near the top, three
// spreading down, with a few cross threads; glued on at the panel. In his own space the strands
// are drawn under the mode bar's row, so a label they pass stays on top, and their far ends are
// laid out against the mode bar's edges, so they stay on the panels in the same frame as any
// resize; he glides to the new middle on a damped spring, his body swinging as he goes.
//
// He's always working to hold them: the panels pull in turns and he leans against each pull
// (under 2°), and every few seconds he strains harder: his body trembles, the strands quiver and
// their glow brightens, then it eases. Each redraw repaints the whole window, so between those
// pushes he redraws only when what's drawn changed, and steps every 50 ms.
// Herdr puts pictures on whole pixels, so his own motion is in tilted frames (hang/frames/,
// hang-frames.js, made by hang/make_hang.py in a few sizes; the nearest set at or above his size
// is drawn scaled down); his position and the strands' fist ends share the same whole pixel.
//
// Spidey Sense (Makda switch "panels.sense", the person picked it as the useful feature): when an
// agent outside the tab on screen is waiting for the person (blocked), the zigzag lines flash
// around his head, his webs glow red and he tugs toward where it is (up toward the tab strip for
// another tab of this project, left toward the sidebar for another project); a bubble beside him
// says which. Clicking him or the bubble goes there (`agent.focus`). An agent that finished while
// the person was away (done) gets a small hop and a green bubble until it's looked at.
//
// Drag him (the person asked for it to feel physical, in any direction): grab him anywhere and
// pull. His body swings from how fast you move him and he strains while held; the fan you pull
// toward goes slack and sags, the far one pulls taut. Let go and the webs pull him back to his
// rest (a little overshoot), the strands twanging, then calming. A click without a drag: a hop.

import { div, image, PathBuilder } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { settings, shared, setShared, layout, run, focused, agents, spaces, openOverlay, closeOverlay, checking, window as appWindow } from "herdr";
import { ROOT, find, makdaOn, makdaNum } from "./kit.js";
import { SETS, FISTS, HEAD, FEET } from "./hang-frames.js";
import { swingImage } from "./swing-image.js";

export const ROW = 48;              // the mode bar's own row
export const BAND = 18;             // the web ring's top band, drawn under that row
export const SIZE = { min: 40, max: 160, step: 4, def: 124 };    // his height, px (Makda panel)
export const ROOM = { min: 0, max: 96, step: 16, def: 32 };      // room to move up and down, px
const GAP = 8;                      // the bridge blocks' width (the gaps beside the center card)
const GLUE_W = 4;                   // the overlay reaches this far onto each panel, for the glue
const MAX_TILT = (8 * Math.PI) / 180;
const NOMINAL = 560;                // a typical card-edge-to-fist run, px: the slope across the bridges
const CORE = 0.8, HALO = 2.4;       // stroke widths: the silk, and its soft glow
const K = (2 * Math.PI / 1.3) ** 2, C = 2 * 0.6 * Math.sqrt(K);       // sideways: glide, barely overshoot
const KY = (2 * Math.PI / 0.9) ** 2, CY = 2 * 0.5 * Math.sqrt(KY);    // up and down on the strands
const KT = (2 * Math.PI / 1.9) ** 2, CT = 2 * 0.3 * Math.sqrt(KT);    // his body's swing under his fists
const GA = 0.0004;                  // how much his fists' acceleration swings him (rad per px/s²)
const TAU = 2 * Math.PI;
// Cross threads near the panel, between strands i and i+1: [i, u on i, u on i+1], u counted
// along the strand from the panel's side (0) to the fist (1).
const WEBBING = [[0, 0.05, 0.09], [1, 0.12, 0.07], [2, 0.04, 0.1], [4, 0.06, 0.03], [5, 0.1, 0.06]];
// Slack: the webs are stretched a little at rest, so they only go slack once he's pulled more
// than STRETCH of the way toward that side; then they sag like loose silk (parabola: extra
// length L - d ≈ 8s²/3d), up to SAG_MAX px.
const STRETCH = 0.22, SAG_MAX = 44;

const zoom = () => Number(settings()?.zoom) || 1;
const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const hex = (n) => Math.round(clampN(n, 0, 255)).toString(16).padStart(2, "0");
const rgba = (r, g, b, a) => `#${hex(r)}${hex(g)}${hex(b)}${hex(a * 255)}`;
const SILK = (a) => rgba(232, 236, 245, a);
const GLOW = (a) => rgba(196, 212, 255, a);
const STRONG = SILK(0.74), FAINT = SILK(0.44), GLUE = SILK(0.3), REST_GLOW = GLOW(0.09);
const stopPress = (_e, cx) => cx.stop_propagation();

/** Whether he hangs over Claude Code's text (an overlay) rather than in his own space. */
export const overMode = () => makdaNum("panels.over", 1) === 1;

/** His size and the space he hangs in, from the Makda panel (or `over`, for a value being set).
 *  H: the height he's drawn in (the mode bar's, or the overlay's); he rests with his fists at
 *  restY and moves between yMin and yMax. */
export function hangGeo(over = {}) {
  const s = clampN(over.size ?? makdaNum("panels.size", SIZE.def), SIZE.min, SIZE.max);
  const room = clampN(over.room ?? makdaNum("panels.room", ROOM.def), ROOM.min, ROOM.max);
  const ov = over.over ?? overMode();
  const head = -HEAD * s + 1.5 + 0.09 * s, feet = FEET * s + 1.5;   // headroom for the spidey-sense lines
  const need = Math.ceil(head + room + feet);
  const H = ov ? need : Math.max(ROW + BAND, need);
  const yMin = head, yMax = H - feet;
  const set = SETS.find((x) => x.h >= s) ?? SETS[SETS.length - 1];
  return {
    s, room, ov, H, yMin, yMax, restY: Math.min(yMax, yMin + room / 2), set, k: s / set.h,
    fists: FISTS.map(([x, y]) => [x * s, y * s]),
    margin: 0.46 * s + 12,            // how near the edges he can be pulled (half his width, and some)
    minW: 580 + 0.9 * s,              // a narrower mode bar needs the room for its labels
    lo: ov ? 16 : 54,                 // where the lower fan starts on the panel (in his own space: under the labels)
    gap: ov ? 0 : GAP,                // in his own space the strands cross the bridges first
  };
}

/** Each strand: where it's glued on the panel's edge (px from the top of his space), how strong
 *  it is, and where it leaves his fist (px below the fist's middle). The lower three spread over
 *  whatever height there is. */
function fanOf(g) {
  const lo = g.lo, hi = Math.max(lo + 6, g.H - 4), f = g.s / 124;
  return [
    [1, 0.5, -3 * f], [3.5, 0.8, -2 * f], [6, 0.6, -1 * f], [8.5, 0.42, 0],
    [lo + (hi - lo) * 0.1, 0.5, 1.2 * f], [lo + (hi - lo) * 0.45, 0.75, 2.2 * f], [lo + (hi - lo) * 0.85, 0.4, 3.2 * f],
  ];
}
/** Where a strand glued at `ya` on the panel crosses the card's edge, on its way to the fist. */
const atCard = (ya, g) => ya - ((ya - g.restY) * g.gap) / NOMINAL;

/** How hard he's holding now, 0.2..1: builds and eases every few seconds, never quite the same. */
const strain = (t) => clampN(0.6 + 0.25 * Math.sin((t * TAU) / 4.3) + 0.15 * Math.sin((t * TAU) / 2.7 + 1.1), 0.2, 1);
/** A push of effort: 0 most of the time, up to 1 at the top of a strain. */
const push = (t) => clampN((strain(t) - 0.7) / 0.3, 0, 1);

export function hangState() {
  return {
    size: null, still: false, last: 0, t: Math.random() * 20, inset: 0,
    x: null, y: null, vx: 0, vy: 0, th: 0, om: 0, px: null, py: null, drag: null, sig: "",
    twang: 0, sagL: 0, sagR: 0,   // the strands' ringing after a release; each fan's slack, px
  };
}

/** Whether he should rest now (window not focused, or memory short): re-read every second. */
export const hangStill = () => shared("mcu2.motion")===false || shared("mcu2.reduceMotion") || appWindow()?.active === false || shared("mcu2.pressure")?.on === true;

const width = (h) => (h?.size ? h.size.width / zoom() : 0);
const shows = (h, g) => width(h) >= g.minW;

/** On the mode bar's size change: tell the bridges whether he's there (only when it flips). */
export function hangSized(h, size) {
  h.size = size;
  h.sizedAt = Date.now();
  const on = shows(h, hangGeo());
  if (shared("mcu2.hang.on") !== on) setShared("mcu2.hang.on", on);
}

function frameOf(th, g) {
  const d = (th * 180) / Math.PI;
  const q = Math.abs(d) <= 3 ? Math.round(d * 4) / 4 : Math.sign(d) * Math.min(8, Math.round(Math.abs(d)));
  return g.set.frames[(q === 0 ? 0 : q).toFixed(2)] ?? g.set.frames["0.00"];
}

/** How hard he's working this moment: his pushes, being held, or the strands still ringing. */
const effort = (h) => Math.max(push(h.t), h.drag?.moved ? 0.85 : 0, h.twang, h.sense?.kind === "need" ? 0.75 : 0);

// ── Spidey Sense ───────────────────────────────────────────────────────────────────────────
export const senseOn = () => makdaNum("panels.sense", 1) === 1;

/** What his sense picks up now: the agent waiting longest for the person outside the tab on
 *  screen (blocked first, then done), or null. `up`: it's in another tab of the shown project. */
function senseNow() {
  if (!senseOn()) return null;
  const f = focused();
  const list = (agents() ?? []).filter((a) => (a.status === "blocked" || a.status === "done") && a.tab !== f?.tab);
  if (!list.length) return null;
  list.sort((a, b) => (a.status === b.status ? a.seq - b.seq : a.status === "blocked" ? -1 : 1));
  const a = list[0], kind = a.status === "blocked" ? "need" : "done";
  const tab = (spaces() ?? []).find((s) => s.id === a.space)?.tabs?.find((t) => t.id === a.tab);
  return {
    kind, address: a.address, up: a.space === f?.space,
    where: a.space === f?.space ? (a.tab_name || `tab ${a.tab_index + 1}`) : a.space_name,
    who: a.pane_name || a.program?.name || "Agent", since: tab?.changed_at ?? null,
    more: list.filter((x) => (x.status === "blocked" ? "need" : "done") === kind).length - 1,
  };
}

/** Re-read his sense (at most every 250 ms); a new finished agent gets a hop. */
function sense(h) {
  const now = Date.now();
  if (now - (h.senseAt || 0) < 250) return h.sense;
  h.senseAt = now;
  h.sense = senseNow();
  if (h.sense?.kind === "done" && h.doneHop !== h.sense.address) { h.doneHop = h.sense.address; h.vy -= 30; h.om += 0.3; }
  if (!h.sense) h.doneHop = null;
  return h.sense;
}

/** Go to what his sense picked up. */
function follow(h) {
  const s = h.sense;
  if (!s) return false;
  run("agent.focus", { terminal: s.address });
  h.sense = null; h.senseAt = 0;
  return true;
}

/** His tilt as drawn: the swing, plus a tremble while he works. */
const shownTilt = (h) => h.th + 0.009 * effort(h) * Math.sin(h.t * TAU * 4.6);

function sagFor(span, rest) {
  const slack = rest * (1 - STRETCH) - span;
  return slack <= 0 ? 0 : Math.min(SAG_MAX, 0.45 * Math.sqrt(Math.max(1, span) * slack));
}

/** Where he's drawn (whole pixels, as Herdr places the picture) and his fists, turned with him. */
function placed(h, g) {
  const th = shownTilt(h);
  const X = Math.round(h.x), Y = Math.round(h.y), c = Math.cos(th), s = Math.sin(th);
  const at = ([dx, dy]) => [X + dx * c + dy * s, Y - dx * s + dy * c];
  return { X, Y, th, l: at(g.fists[0]), r: at(g.fists[1]) };
}

function swing(h, dt, ax) {
  // The panels pull in turns; he leans against each pull.
  const tug = 0.25 * (0.75 + 0.25 * Math.sin(h.t * 0.41)) * Math.sin((h.t * TAU) / 3.3);
  h.om += (-KT * h.th - CT * h.om - GA * ax + tug) * dt;
  h.th = clampN(h.th + h.om * dt, -MAX_TILT, MAX_TILT);
}

function step(h, dt, W, g) {
  const n = 3, s = dt / n;
  for (let i = 0; i < n; i++) {
    h.t += s;
    const ax = -K * (h.x - W / 2) - C * h.vx;
    h.vx += ax * s;
    h.x += h.vx * s;
    h.vy += (-KY * (h.y - g.restY) - CY * h.vy) * s;
    const y = h.y + h.vy * s;
    h.y = clampN(y, g.yMin, g.yMax);
    if (h.y !== y) h.vy *= -0.25;   // touching the top or bottom of his space: a soft bounce
    swing(h, s, ax);
  }
}

/** Never let one bad number (a NaN from an odd pointer event) stop him: put it back in range. */
function sane(h, W, g) {
  if (!Number.isFinite(h.x)) { h.x = W / 2; h.vx = 0; }
  for (const k of ["vx", "vy", "th", "om", "twang", "sagL", "sagR"]) if (!Number.isFinite(h[k])) h[k] = 0;
  if (!Number.isFinite(h.y)) h.y = g.restY;
  h.y = clampN(h.y, g.yMin, g.yMax);   // his room may have just shrunk
}

/** One step of his motion; true to redraw: every step while he works, is held or rings,
 *  otherwise only when his frame, place, glow or slack changed. Called every 50 ms by the view
 *  that draws him ("bar": the mode bar, "over": the overlay). */
export function hangTick(h, where = "bar") {
  const now = Date.now();
  const dt = clampN((now - (h.last || now)) / 1000, 0, 0.06);
  h.last = now;
  if (h.still || dt === 0 || !makdaOn("panels") || (where === "over") !== overMode()) return false;
  const g = hangGeo();
  if (!shows(h, g)) return false;
  const W = width(h);
  if (h.x == null) h.x = W / 2;
  sane(h, W, g);
  h.twang *= Math.exp(-dt / 0.7);
  if (h.twang < 0.02) h.twang = 0;
  // Spidey Sense: while an agent waits for the person, a tug toward it every 1.8 s.
  const sn = sense(h);
  if (sn?.kind === "need" && !h.drag) {
    h.tugT = (h.tugT ?? 0) + dt;
    if (h.tugT > 1.8) { h.tugT = 0; if (sn.up) h.vy -= 120; else h.vx -= 380; }
  } else h.tugT = 0;
  if (h.drag?.moved) {
    // The pointer holds him; his body still swings from how his fists move (pointer moves come
    // unevenly, so the speed is smoothed before it swings him).
    const vx = 0.55 * h.vx + 0.45 * (h.px == null ? 0 : (h.x - h.px) / dt);
    const ax = clampN((vx - h.vx) / dt, -4000, 4000);
    h.vx = vx;
    h.vy = 0.55 * h.vy + 0.45 * (h.py == null ? 0 : (h.y - h.py) / dt);
    h.t += dt;
    swing(h, dt, ax);
  } else step(h, dt, W, g);
  h.px = h.x; h.py = h.y;
  // Each fan's slack follows how far his fist is from its panel now, against at rest (eased, so a
  // loose web settles, not pops).
  const fan = fanOf(g), yRef = fan.reduce((a, f) => a + f[0], 0) / fan.length;
  const { l: [lx, ly], r: [rx, ry] } = placed(h, g), k = 1 - Math.exp(-dt / 0.12);
  const rest = Math.hypot(W / 2 - Math.abs(g.fists[0][0]), g.restY - yRef);
  h.sagL += (sagFor(Math.hypot(lx, ly - yRef), rest) - h.sagL) * k;
  h.sagR += (sagFor(Math.hypot(W - rx, ry - yRef), rest) - h.sagR) * k;
  if (effort(h) > 0 || h.drag) { h.sig = ""; return true; }
  const sig = `${frameOf(shownTilt(h), g)[0]}|${Math.round(h.x)}|${Math.round(h.y)}|${Math.round(W)}|${g.H}|${g.s}|${Math.round(strain(h.t) * 8)}|${Math.round(h.sagL)}|${Math.round(h.sagR)}|${sn ? `${sn.kind}${sn.address}${sn.more}${sn.since ? Math.floor((Date.now() - sn.since) / 60000) : ""}` : ""}`;
  if (sig === h.sig) return false;
  h.sig = sig;
  return true;
}

/** A cubic Bézier's y at u (its x runs evenly from one end to the other). */
const cAt = (a, c1, c2, b, u) => (1 - u) ** 3 * a + 3 * (1 - u) ** 2 * u * c1 + 3 * (1 - u) * u * u * c2 + u ** 3 * b;

/** One fan, as three native paths (glow, strong strands, faint strands and cross threads).
 *  Left: a box from his space's left edge to the fist, in px. Right: from the fist to the right
 *  edge, x in % of it, so its far end is wherever that edge is when it's laid out. */
function fanPaths(side, g, fx, fy, t, S, Q, sag, glowColor) {
  const L = side === "l";
  const xAt = (u) => (L ? fx * u : `${(100 * (1 - u)).toFixed(3)}%`);   // u: the edge 0 → fist 1
  const glow = PathBuilder.stroke(HALO), strong = PathBuilder.stroke(CORE), faint = PathBuilder.stroke(CORE);
  const s = fanOf(g).map(([ya, a, off], i) => {
    const yc = atCard(ya, g), yf = fy + off;
    // Held taut, each strand quivers a little at its own pace while he works or after a twang.
    // A slack fan sags; the bend is near the fist, so each strand still leaves its edge in line.
    const d = 1.6 * Q * Math.sin(t * TAU * (2.3 + 0.37 * i) + i * 1.7 + (L ? 0 : 0.9));
    const c1 = yc + (yf - yc) / 3 + d * 0.5, c2 = yc + ((yf - yc) * 2) / 3 + d + sag / 0.444;
    for (const p of [glow, a >= 0.6 ? strong : faint]) p.move_to(xAt(0), yc).cubic_bezier_to(xAt(1), yf, xAt(1 / 3), c1, xAt(2 / 3), c2);
    return { yc, yf, c1, c2 };
  });
  for (const [i, ui, uj] of WEBBING) {
    const a = s[i], b = s[i + 1];
    faint.move_to(xAt(ui), cAt(a.yc, a.c1, a.c2, a.yf, ui)).line_to(xAt(uj), cAt(b.yc, b.c1, b.c2, b.yf, uj));
  }
  const box = (p, color) => {
    const el = globalThis.window.paint_path(p.build(), color).absolute().top(0).h(g.H);
    return L ? el.left(0).w(Math.max(1, fx)) : el.left(fx).right(0);
  };
  return [box(glow, glowColor ?? GLOW(0.05 + 0.1 * S)), box(faint, FAINT), box(strong, STRONG)];
}

function letGo(h) {
  const d = h.drag;
  h.drag = null;
  h.last = Date.now();
  if (!d) return;
  if (!d.moved) { h.vy -= 22; h.om += (Math.random() < 0.5 ? -1 : 1) * 0.35; }   // a small hop (and, below, his sense)
  else {
    // Let go: he keeps the pointer's speed and the webs pull him home; they ring as they snap taut.
    const g = hangGeo();
    h.vx = clampN(h.vx, -700, 700); h.vy = clampN(h.vy, -400, 400);
    h.twang = clampN(0.35 + Math.abs(h.x - width(h) / 2) / 500 + Math.abs(h.y - g.restY) / 150 + Math.abs(h.vx) / 900, 0.35, 1);
  }
  // Pressing an overlay may take the keyboard from the terminal: give it back. Then a click (not a
  // drag) while his sense is up goes to the agent it picked up.
  if (d.pane) run("pane.focus", { pane: d.pane });
  if (!d.moved) follow(h);
}

/** Window-wide drag tracking: put on the root of the view that draws him. */
export function hangDrag(el, view) {
  return el
    .on_window_mouse_move((e, cx) => {
      const h = view.hang;
      if (!h) return;
      const d = h.drag;
      if (!d) return;
      if (e.pressed_button !== "left") { letGo(h); cx.notify(); return; }
      const z = zoom();
      if (!d.moved && Math.abs(e.position.x - d.sx) + Math.abs(e.position.y - d.sy) < 3 * z) return;
      d.moved = true;
      const W = width(h), lp = e.local_position, g = hangGeo();
      if (!lp || !Number.isFinite(d.ox)) return;
      h.x = clampN(lp.x / z - h.inset - d.ox, g.margin, W - g.margin);
      h.y = clampN(lp.y / z - (d.oy ?? 0), g.yMin, g.yMax);
      cx.notify();
    })
    .on_window_mouse_up("left", (_e, cx) => { if (view.hang?.drag) { letGo(view.hang); cx.notify(); } });
}

/** His fans (`web`) and him (`him`), in a space as wide as from panel to panel. */
function drawHang(h, g) {
  const W = width(h);
  if (h.x == null) h.x = W / 2;
  sane(h, W, g);
  const { X, Y, th, l: [lx, ly], r: [rx, ry] } = placed(h, g);
  const [file, px, py, fw, fh] = frameOf(th, g);
  const S = Math.round(strain(h.t) * 8) / 8, Q = effort(h);
  const sn = sense(h), need = sn?.kind === "need";
  const pulse = 0.5 + 0.5 * Math.sin(h.t * TAU * 1.3);
  const glowColor = need ? rgba(255, 70, 80, 0.16 + 0.22 * pulse) : null;
  const web = div().absolute().left(0).top(0).size_full()
    .children([...fanPaths("l", g, lx, ly, h.t, S, Q, h.sagL, glowColor), ...fanPaths("r", g, rx, ry, h.t, S, Q, h.sagR, glowColor)]);
  const kids = [];
  if (need) kids.push(...tingle(X, Y, g.s, h.t));
  const grabbed = Boolean(h.drag?.moved);
  // Pointer handlers only reach GPUI on div/h_flex/v_flex (gpui-kit.d.ts), never on an image:
  // the press goes on a plain box the picture fills (scaled from its set to his size).
  kids.push(div().id("hang-spidey").absolute().left(X - px * g.k).top(Y - py * g.k).w(fw * g.k).h(fh * g.k)
    .overflow_hidden().child(swingImage("hang", file, g.k))
    .when(grabbed, (e) => e.cursor_grabbing()).when(!grabbed, (e) => e.cursor_grab())
    .on_mouse_down("left", (e, cx) => {
      cx.stop_propagation();
      const z = zoom(), lp = e.local_position;
      const mx = X - px * g.k + (lp ? lp.x / z : px * g.k), my = Y - py * g.k + (lp ? lp.y / z : py * g.k);
      h.drag = { sx: e.position.x, sy: e.position.y, ox: mx - h.x, oy: my - h.y, moved: false, pane: g.ov ? focused()?.pane ?? null : null };
      cx.notify();
    }));
  if (sn) kids.push(bubble(h, sn, X, Y, g.s, W));
  return { web, him: div().absolute().left(0).top(0).size_full().children(kids) };
}

/** The spidey-sense lines: three zigzags on each side of his head, flickering outward. */
function tingle(X, Y, s, t) {
  const hx = X, hy = Y - 0.105 * s, r0 = 0.085 * s, len = 0.09 * s, amp = Math.max(1.2, 0.014 * s);
  const R = r0 + len * 1.25 + 4, glow = PathBuilder.stroke(Math.max(2.4, 0.03 * s)), core = PathBuilder.stroke(Math.max(1.1, 0.013 * s));
  for (const side of [-1, 1]) {
    [32, 58, 84].forEach((deg, i) => {
      const flick = 0.8 + 0.45 * (0.5 + 0.5 * Math.sin(t * TAU * 3.1 + i * 1.9 + (side > 0 ? 1 : 0)));
      const a = (deg * Math.PI) / 180, ux = side * Math.sin(a), uy = -Math.cos(a), nx = -uy, ny = ux;
      const pts = [0, 0.33, 0.66, 1].map((u, k) => {
        const d = r0 + len * flick * u, w = k === 1 ? amp : k === 2 ? -amp : 0;
        return [R + ux * d + nx * w, R + uy * d + ny * w];
      });
      for (const p of [glow, core]) { p.move_to(...pts[0]); for (const q of pts.slice(1)) p.line_to(...q); }
    });
  }
  const at = (p, c) => globalThis.window.paint_path(p.build(), c).absolute().left(hx - R).top(hy - R).w(2 * R).h(2 * R);
  const k = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * TAU * 2.2));
  return [at(glow, rgba(255, 60, 70, 0.22 * k)), at(core, rgba(255, 92, 100, 0.95 * k))];
}

const ago = (ms) => (ms < 60000 ? "just now" : ms < 3600000 ? `${Math.floor(ms / 60000)}m` : `${Math.floor(ms / 3600000)}h ${Math.floor((ms % 3600000) / 60000)}m`);

/** The bubble beside him: who needs the person (or finished), where, and that a click goes there. */
function bubble(h, sn, X, Y, s, W) {
  const need = sn.kind === "need", w = 240;
  const right = X + 0.16 * s + 8;
  const left = right + w <= W - 6 ? right : Math.max(6, X - 0.16 * s - 8 - w);
  const waited = sn.since ? ago(Date.now() - sn.since) : null;
  const line1 = `${need ? "Needs you" : "Done"} · ${sn.where}`;
  const line2 = [sn.who, need && waited ? `waiting ${waited}` : null, sn.more > 0 ? `+${sn.more} more` : null, "click to go"].filter(Boolean).join(" · ");
  const tone = need ? rgba(255, 80, 90, 1) : rgba(70, 200, 120, 1);
  return div().id("hang-sense").absolute().left(left).top(Y + 0.12 * s).w(w).flex().flex_col().gap(1).px(9).py(6).rounded(9)
    .bg(rgba(16, 16, 20, 0.92)).border(1).border_color(need ? rgba(255, 80, 90, 0.55) : rgba(70, 200, 120, 0.45))
    .cursor_pointer().on_mouse_down("left", stopPress).on_click(() => { follow(h); })
    .child(div().flex().items_center().gap(6)
      .child(div().size(6).rounded_full().bg(tone).flex_none())
      .child(div().truncate().text_size(11.5).font_weight(600).text_color(rgba(240, 240, 245, 1)).child(line1)))
    .child(div().truncate().text_size(10.5).text_color(rgba(170, 172, 182, 1)).child(line2));
}

/** In his own space: his fans (`web`, drawn first, under the mode bar's row) and him (`him`,
 *  drawn last). Null when he isn't shown there. */
export function hanging(view) {
  const h = view.hang;
  if (!h?.size || !makdaOn("panels") || overMode()) return null;
  const g = hangGeo();
  if (!shows(h, g)) return null;
  h.inset = 0;
  return drawHang(h, g);
}

// ── Over Claude Code's text: the overlay ────────────────────────────────────────────────────

// His motion lives here, not in one overlay copy, so a replacement overlay picks him up where he
// was (module code is shared by a mod's copies).
const LIVE = { h: null };

/** For a new overlay copy: his state, moved into its coordinates (props x, y: its window spot). */
export function adoptHang(p) {
  const h = LIVE.h ?? (LIVE.h = hangState());
  const z = zoom();
  if (h.x != null && h.ox != null && p?.x != null) { h.x += (h.ox - p.x) / z; h.y += (h.oy - p.y) / z; h.px = null; h.py = null; }
  if (p?.x != null) { h.ox = p.x; h.oy = p.y; }
  h.inset = GLUE_W;
  return h;
}

/** The overlay's view (role "hangover"): transparent, his fans and him, glued on both panels.
 *  Presses anywhere in it are kept (else they'd drag the overlay window); the wheel is passed on
 *  to the terminal underneath. */
export function hangOverView(view) {
  const h = view.hang;
  const root = div().id("hangover").relative().size_full()
    .on_size_change((size, cx) => { h.size = { width: size.width - 2 * GLUE_W * zoom(), height: size.height }; cx.notify(); })
    .on_mouse_down("left", stopPress).on_mouse_down("right", stopPress).on_mouse_down("middle", stopPress)
    .on_scroll_wheel((e) => {
      view.wheel = (view.wheel ?? 0) - (e.delta_lines?.y ?? e.delta.y / 18);
      const n = Math.trunc(view.wheel);
      if (n) { view.wheel -= n; run("terminal.scroll", { lines: n }); }
    });
  if (!h?.size || !makdaOn("panels") || !overMode()) return root;
  const g = hangGeo();
  if (!shows(h, g)) return root;
  const { web, him } = drawHang(h, g);
  // The glue: each strand splits into two short threads on the panel's edge.
  const ends = (L) => {
    const p = PathBuilder.stroke(0.7);
    for (const [ya] of fanOf(g)) for (const dy of [-1.3, 1.3]) p.move_to(L ? GLUE_W : 0, ya).line_to(L ? 0.5 : GLUE_W - 0.5, ya + dy);
    const el = globalThis.window.paint_path(p.build(), GLUE).absolute().top(0).w(GLUE_W).h(g.H);
    return L ? el.left(0) : el.right(0);
  };
  return hangDrag(root, view)
    .child(ends(true)).child(ends(false))
    .child(div().absolute().left(GLUE_W).right(GLUE_W).top(0).bottom(0).child(web).child(him));
}

/** The overlay copy (role "hangover"): steps him every 50 ms while it's the one he hangs in. */
export class HangOver {
  init(p, cx) {
    this.hang = checking() ? hangState() : adoptHang(p);
    if (checking()) return;
    cx.timer.every(50, (cx) => { if (hangTick(this.hang, "over")) cx.notify(); });
    cx.timer.every(1000, () => {
      const still = hangStill();
      if (still !== this.hang.still) { this.hang.still = still; this.hang.last = Date.now(); }
    });
  }
  render() { return hangOverView(this); }
}

const sameRect = (a, b) => a && b && ["x", "y", "w", "h"].every((k) => Math.abs(a[k] - b[k]) <= 1);

/** Where the overlay should be: from the sidebar's edge to the panel's edge, under the mode bar's
 *  row, as tall as his space. `h` is the mode bar's state (its size). */
function wantRect(h) {
  if (!overMode() || !makdaOn("panels") || !h?.size) return null;
  const g = hangGeo(), z = zoom(), W = h.size.width / z;
  if (W < g.minW) return null;
  // From the layout: the window's 8 px padding, the sidebar, the left bridge; the tab row above.
  // (A pointer event's `bounds` didn't match the overlay's `at` once tried: it put him 50 px up.)
  const L = layout(), side = find(L, "sidebar"), bl = find(L, "bridge-l");
  const bx = 8 + (side?.hidden ? 0 : side?.size?.px ?? 240) + (bl?.hidden ? 0 : GAP), by = 8 + 48;
  const x = Math.max(0, bx - GAP - GLUE_W);
  return { x: Math.round(x * z), y: Math.round((by + ROW) * z), w: Math.round(bx + W + GAP + GLUE_W - x), h: g.H };
}

/** Run by the mode bar every 50 ms: opens, replaces or closes the overlay so it's where it should
 *  be. A change waits until it's held still for 250 ms (a panel being dragged, a slider moving),
 *  so the overlay is replaced once, not on every step. */
export function syncOverlay(view) {
  const h = view.hang;
  if (!h) return;
  const want = wantRect(h), cur = h.ov ?? null;
  const key = want ? `${want.x},${want.y},${want.w},${want.h}` : "";
  if (key !== h.wantKey) { h.wantKey = key; h.wantAt = Date.now(); }
  if (!want) {
    if (cur) { closeOverlay(cur.id); h.ov = null; setShared("mcu2.hang.ov", null); }
    else if (shared("mcu2.hang.ov")) { closeOverlay(shared("mcu2.hang.ov")); setShared("mcu2.hang.ov", null); }
    return;
  }
  if (cur && sameRect(cur.rect, want)) return;
  if (cur && Date.now() - h.wantAt < 250) return;
  const id = openOverlay({
    mod: "mcu-studio", kind: "window", frame: "none", width: want.w, height: want.h,
    at: { x: want.x, y: want.y }, props: { role: "hangover", x: want.x, y: want.y },
  });
  const old = cur?.id ?? shared("mcu2.hang.ov");
  if (old) closeOverlay(old);
  h.ov = { id, rect: want };
  setShared("mcu2.hang.ov", id);
}

// ── In his own space: the ring, bridges and glue the mode bar and panels draw ─────────────────

/** The web ring's top (it was a layout row of `build`; now under the mode bar's row): its band,
 *  then (while he hangs in his own space, in the room he needs) the top of its sides, running on
 *  into `build`'s side strips below. */
export function ringTop() {
  const piece = (n) => image(`${ROOT}/web/${n}-3.png`);
  const sideH = makdaOn("panels") && !overMode() ? hangGeo().H - ROW - BAND : 0;
  const side = (n) => div().w(BAND).h(sideH).flex_none().overflow_hidden().child(piece(n).w(BAND).h(1600));
  return v_flex().w_full().flex_none()
    .child(h_flex().h(BAND).w_full().flex_none()
      .child(piece("tl").w(BAND).h(BAND).flex_none())
      .child(h_flex().flex_1().min_w(0).h(BAND).overflow_hidden().justify_center()
        .child(piece("top").w(2560).h(BAND).flex_none()))
      .child(piece("tr").w(BAND).h(BAND).flex_none()))
    .when(sideH > 0, (e) => e.child(h_flex().h(sideH).w_full().flex_none().justify_between().child(side("left")).child(side("right"))));
}

/** Two short threads where a strand is glued on at (x, y), splaying toward `dir` (+1 right). */
function glue(p, x, y, dir) {
  for (const dy of [-1.3, 1.3]) p.move_to(x, y).line_to(x + dir * 3.5, y + dy);
}

/** A bridge block: the strands across the gap between the center card and a panel. Glued on
 *  the sidebar's edge here; on the right panel, its rounded top corner means the upper ones are
 *  glued on the panel itself (panelGlue, drawn by the panel's header). Static: drawn once. */
export function bridge(side) {
  if (shared("mcu2.hang.on") === false || !makdaOn("panels") || overMode()) return div().size_full();
  const L = side === "l", g = hangGeo();
  const glow = PathBuilder.stroke(HALO), strong = PathBuilder.stroke(CORE), faint = PathBuilder.stroke(CORE), ends = PathBuilder.stroke(0.7);
  for (const [ya, a] of fanOf(g)) {
    const yc = atCard(ya, g);
    // x 0 → GAP: left bridge from the sidebar (ya) to the card (yc); right one from the card to the panel.
    for (const p of [glow, a >= 0.6 ? strong : faint]) (L ? p.move_to(0, ya).line_to(GAP, yc) : p.move_to(0, yc).line_to(GAP, ya));
    if (L) glue(ends, 3.5, ya, -1);
    else if (ya >= 16) glue(ends, GAP - 3.5, ya, 1);
  }
  const box = (p, color) => globalThis.window.paint_path(p.build(), color).absolute().left(0).top(0).w(GAP).h(g.H);
  return div().relative().size_full().children([box(glow, REST_GLOW), box(faint, FAINT), box(strong, STRONG), box(ends, GLUE)]);
}

/** On the right panel, from its edge to just past its rounded (16 px) top corner: the upper
 *  strands' ends, glued on. */
export function panelGlue() {
  if (shared("mcu2.hang.on") === false || !makdaOn("panels") || overMode()) return null;
  const glow = PathBuilder.stroke(HALO), strong = PathBuilder.stroke(CORE), faint = PathBuilder.stroke(CORE), ends = PathBuilder.stroke(0.7);
  for (const [ya, a] of fanOf(hangGeo())) {
    if (ya >= 16) continue;
    const arc = 16 - Math.sqrt(256 - (16 - ya) ** 2);
    for (const p of [glow, a >= 0.6 ? strong : faint]) p.move_to(0, ya).line_to(arc + 1.5, ya);
    glue(ends, arc - 2, ya, 1);
  }
  const box = (p, color) => globalThis.window.paint_path(p.build(), color).absolute().left(0).top(0).w(24).h(ROW);
  return div().absolute().left(0).top(0).size_full().children([box(glow, REST_GLOW), box(faint, FAINT), box(strong, STRONG), box(ends, GLUE)]);
}

/** The mode bar's height for the Makda settings now: tall only while he hangs in his own space. */
export const barHeight = (over) => (makdaOn("panels") && !(over?.over ?? overMode()) ? hangGeo(over).H : ROW);

/** The bridges (and the tab row's pad) come and go with the panel and the sidebar beside them,
 *  and the mode bar is as tall as it should be (the Makda panel sets it at once; this catches
 *  anything else, like a restart). */
export function syncBridges() {
  const L = layout();
  const want = barHeight(), bar = find(L, "modebar");
  if (bar?.size?.px != null && Math.round(bar.size.px) !== want) run("layout.resize", { id: "modebar", px: want });
  for (const [a, b] of [["sidebar", "bridge-l"], ["sidebar", "tabs-pad"], ["panel", "bridge-r"]]) {
    const na = find(L, a), nb = find(L, b);
    if (na && nb && Boolean(na.hidden) !== Boolean(nb.hidden)) run(na.hidden ? "layout.hide" : "layout.show", { id: b });
  }
}
