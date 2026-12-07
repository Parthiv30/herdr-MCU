// Herdr MCU: the spider hanging from the sidebar's memory meter (role "footer", memory.js).
//
// One pendulum, always connected: the silk runs from the tip of the meter's red fill to his hands,
// and his body hangs in line with the silk. The script steps the physics (33 ms) and redraws only
// when what's drawn moved; it rests while the window isn't focused or memory is short, and picks
// up from where it was. Herdr can't turn a picture, so spidey/frames/ has him turned to each angle
// (spidey-frames.js, made by spidey/make_spidey.py), each placed so its hand point is on the silk.
//
// - Idle: a light breeze keeps him swinging about ±3°, the silk breathing half a pixel.
// - The meter's fill is drawn from the same eased figure as the silk's top, so when memory moves
//   the anchor slides with the fill's edge, and its motion swings him a little.
// - Drag him anywhere in the footer: the point you grabbed follows the pointer, the silk stretches
//   and turns. Let go and he swings back from the speed you left him with. A click gives a push.
//
// "With Makdi" (Makda panel, meter.who = 1; the person's makdi.jpeg, makdi/make_makdi.py): a double
// pendulum. The silk runs to his top hand and his body turns around it as before; from his lower
// fist a braided web (drawn live, shorter than in the picture so both fit) holds the woman, who
// turns around the top of her web's fan and swings on her own: the two pull on each other
// (point masses at his fist and her middle, damped, a breeze on him, the meter's motion on both).
// Drag him and she swings from his fist as he moves; drag her and both bend to follow (two-link
// reach from the meter); let go of either and they swing on. A click gives the one clicked a push.

import { div, PathBuilder } from "gpui-kit";
import { settings, shared, window as appWindow } from "herdr";
import { makdaOn, makdaNum } from "./kit.js";
import { MEM, memUsed } from "./perf.js";
import { FRAMES } from "./spidey-frames.js";
import { HIM, HER, SIZE } from "./makdi-frames.js";
import { swingImage } from "./swing-image.js";

const L = 26;              // silk at rest, px
const LEFF = 58;           // from the anchor to his middle, px (the pendulum's length)
const BODY = 66;           // hands to head, px (keeps him inside the footer)
const BAR_X = 18;          // the meter's inset from the footer's sides (memRow: mx 8 + px 10)
const BAR_Y = 36;          // the meter's middle, px from the footer's top
const TIP = 1.5;           // the silk sits this far inside the fill's rounded end
const MAX = (60 * Math.PI) / 180;
const W0 = (2 * Math.PI) / 2.6;   // one swing there and back every 2.6 s
const SILK = "#e6e9f2c8";

const zoom = () => Number(settings()?.zoom) || 1;
const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function spideyState() {
  return {
    size: null, still: false, shown: "", last: 0, t: 0,
    th: 0.03, om: 0, l: L, lv: 0,          // silk angle (from straight down, + is right) and length
    fill: null, axPrev: null, axv: 0, axa: 0,
    drag: null,
    // with Makdi: her web's angle and speed, and his fist's motion while he's dragged
    duo: false, th2: 0.03, om2: 0, jPrev: null, jv: [0, 0], ja: [0, 0],
  };
}

// ── With Makdi: the double pendulum ─────────────────────────────────────────────────────────

const L_DUO = 22;                    // silk at rest
const WEB2 = 18;                     // his fist to the top of her web's fan
const FIST = Math.hypot(SIZE.fistX, SIZE.fistY);
const G = W0 * W0 * LEFF;            // the same pull as the single spider (one swing every 2.6 s)
const M1 = 1, M2 = 0.7;              // him, her
export const isDuo = () => makdaNum("meter.who", 0) === 1;

function duoFrame(set, th) {
  const d = (th * 180) / Math.PI;
  const q = Math.abs(d) <= 10 ? Math.round(d * 2) / 2 : Math.sign(d) * Math.min(60, Math.round(Math.abs(d) / 2) * 2);
  return set[(q === 0 ? 0 : q).toFixed(1)] ?? set["0.0"];
}

/** Everything's place, from the anchor (0, 0): his hand, his fist, the top of her fan. */
function duoPose(sp) {
  const hx = sp.l * Math.sin(sp.th), hy = sp.l * Math.cos(sp.th);
  const f1 = duoFrame(HIM, sp.th);
  const jx = hx - f1[1] + f1[5], jy = hy - f1[2] + f1[6];
  const px = jx + WEB2 * Math.sin(sp.th2), py = jy + WEB2 * Math.cos(sp.th2);
  return { hx, hy, jx, jy, px, py, f1, f2: duoFrame(HER, sp.th2) };
}

/** The longest silk that keeps them both in the footer. */
function duoMaxLen(sp, th, th2, ax) {
  const { W, H } = box(sp);
  const s = Math.sin(th), c = Math.max(0.2, Math.cos(th));
  let m = (H - 4 - BAR_Y - FIST * Math.cos(th) - (WEB2 + SIZE.herLow) * Math.cos(th2)) / c;
  if (s > 0.05) m = Math.min(m, (W - 20 - ax) / s - SIZE.himLow);
  if (s < -0.05) m = Math.min(m, (ax - 20) / -s - SIZE.himLow);
  return Math.max(8, m);
}

/** Keeps them inside the footer's sides: his fist and her middle stop at the edges and bounce. */
function duoWalls(sp, ax) {
  const { W } = box(sp);
  const L1 = sp.l + FIST, jlo = 12, jhi = W - 12;
  let jx = ax + L1 * Math.sin(sp.th);
  if (jx > jhi || jx < jlo) {
    const edge = jx > jhi ? jhi : jlo;
    sp.th = Math.asin(clampN((edge - ax) / L1, -0.95, 0.95));
    if ((jx > jhi && sp.om > 0) || (jx < jlo && sp.om < 0)) sp.om *= -0.35;
    jx = ax + L1 * Math.sin(sp.th);
  }
  const r = WEB2 + SIZE.herCm;
  const lo = 6 + SIZE.herHalf * 0.75, hi = W - 6 - SIZE.herHalf * 0.75;
  const cx = jx + r * Math.sin(sp.th2);
  if (cx > hi || cx < lo) {
    const edge = cx > hi ? hi : lo;
    sp.th2 = Math.asin(clampN((edge - jx) / r, -0.95, 0.95));
    if ((cx > hi && sp.om2 > 0) || (cx < lo && sp.om2 < 0)) sp.om2 *= -0.35;
  }
}

function duoPhysics(sp, dt, ax) {
  const n = 6, h = dt / n;
  for (let i = 0; i < n; i++) {
    sp.t += h;
    const t1 = sp.th, t2 = sp.th2, w1 = sp.om, w2 = sp.om2;
    const L1 = sp.l + FIST, L2 = WEB2 + SIZE.herCm;
    const d = t1 - t2, den = 2 * M1 + M2 - M2 * Math.cos(2 * d);
    let a1 = (-G * (2 * M1 + M2) * Math.sin(t1) - M2 * G * Math.sin(t1 - 2 * t2) - 2 * Math.sin(d) * M2 * (w2 * w2 * L2 + w1 * w1 * L1 * Math.cos(d))) / (L1 * den);
    let a2 = (2 * Math.sin(d) * (w1 * w1 * L1 * (M1 + M2) + G * (M1 + M2) * Math.cos(t1) + w2 * w2 * L2 * M2 * Math.cos(d))) / (L2 * den);
    const drag1 = 0.35 + 1.3 * (1 - Math.exp(-((t1 / 0.14) ** 2)));
    const drag2 = 0.3 + 1.1 * (1 - Math.exp(-((t2 / 0.16) ** 2)));
    const breeze = 0;
    const axa = clampN(sp.axa, -1500, 1500);   // a big memory jump jolts them, but not wildly
    a1 += -drag1 * w1 + breeze - (axa * Math.cos(t1)) / L1 + 0.25 * (w2 - w1);
    a2 += -drag2 * w2 - (axa * Math.cos(t2)) / L2 - 0.25 * (w2 - w1);
    sp.om += a1 * h; sp.om2 += a2 * h;
    sp.th += sp.om * h; sp.th2 += sp.om2 * h;
    if (Math.abs(sp.th) > MAX) { sp.th = Math.sign(sp.th) * MAX; sp.om *= -0.3; }
    if (Math.abs(sp.th2) > MAX) { sp.th2 = Math.sign(sp.th2) * MAX; sp.om2 *= -0.3; }
    const rest = L_DUO + 0.6 * Math.sin(0.9 * sp.t);
    sp.lv += (-110 * (sp.l - rest) - 7.3 * sp.lv) * h;
    sp.l += sp.lv * h;
    sp.l = clampN(sp.l, 8, duoMaxLen(sp, sp.th, sp.th2, ax));
    duoWalls(sp, ax);
  }
}

/** While he's dragged she swings on: only her pendulum steps, pulled by his fist's motion. */
function duoHerOnly(sp, dt, ax) {
  const p = duoPose(sp), J = [ax + p.jx, BAR_Y + p.jy];
  if (dt > 0 && sp.jPrev) {
    const v = [(J[0] - sp.jPrev[0]) / dt, (J[1] - sp.jPrev[1]) / dt];
    sp.ja = [clampN((v[0] - sp.jv[0]) / dt, -4000, 4000), clampN((v[1] - sp.jv[1]) / dt, -4000, 4000)];
    sp.jv = v;
  }
  sp.jPrev = J;
  const n = 4, h = dt / n, L2 = WEB2 + SIZE.herCm;
  for (let i = 0; i < n; i++) {
    const t2 = sp.th2;
    const drag2 = 0.3 + 1.1 * (1 - Math.exp(-((t2 / 0.16) ** 2)));
    const a2 = (-(G + sp.ja[1]) * Math.sin(t2) - sp.ja[0] * Math.cos(t2)) / L2 - drag2 * sp.om2;
    sp.om2 += a2 * h;
    sp.th2 += sp.om2 * h;
    if (Math.abs(sp.th2) > MAX) { sp.th2 = Math.sign(sp.th2) * MAX; sp.om2 *= -0.3; }
  }
  duoWalls(sp, ax);
}


/** Whether he should rest now (re-read by the footer's 5 s timer). */
export const spideyStill = () => shared("mcu2.motion")===false || shared("mcu2.reduceMotion")===true || !appWindow()?.active || Boolean(MEM.pressure);

const box = (sp) => ({ W: sp.size.width / zoom(), H: sp.size.height / zoom() });
const anchorX = (sp, W) => BAR_X + (clampN(sp.fill ?? 0, 0, 100) / 100) * (W - 2 * BAR_X);
const targetFill = () => (MEM.total ? Math.round(memUsed() * 100) : 0);

/** The meter's fill as drawn: eased toward the real figure while he moves, else exact. */
export function shownFill(sp) {
  if (sp.fill == null || sp.still || !sp.size || !makdaOn("meter")) sp.fill = targetFill();
  return sp.fill;
}

function frameOf(th) {
  const d = (th * 180) / Math.PI;
  const q = Math.abs(d) <= 10 ? Math.round(d * 2) / 2 : Math.sign(d) * Math.min(60, Math.round(Math.abs(d) / 2) * 2);
  return FRAMES[(q === 0 ? 0 : q).toFixed(1)] ?? FRAMES["0.0"];
}

/** How long the silk may be at angle th before he'd leave the footer. */
function maxLen(sp, th, ax) {
  const { W, H } = box(sp);
  const s = Math.sin(th), c = Math.cos(th);
  let m = (H - 4 - BAR_Y) / Math.max(0.2, c) - BODY;
  if (s > 0.05) m = Math.min(m, (W - 20 - ax) / s - BODY);
  if (s < -0.05) m = Math.min(m, (ax - 20) / -s - BODY);
  return Math.max(8, m);
}

export function settled(sp){
  if (isDuo()) return false;
  return !sp.drag && sp.fill===targetFill() && (Math.abs(sp.th)<.002 || sp.wallRest) && Math.abs(sp.om)<.006 && Math.abs(sp.lv)<.08 && Math.abs(sp.l-L)<.08;
}
// Bound the rotated silhouette as well as the string. Near a full or empty
// bar the neutral pose may itself cross the wall, so lean it slightly inward.
function keepInside(sp,ax){
  const {W}=box(sp);
  const bounds=theta=>{
    const [,pivot,,width]=frameOf(theta);
    const left=ax+sp.l*Math.sin(theta)-pivot;
    return {left,right:left+width};
  };
  const fits=theta=>{const b=bounds(theta);return b.left>=1&&b.right<=W-1;};
  sp.wallRest=false;
  if(fits(sp.th))return;
  let good=bounds(sp.th).left<1?MAX:-MAX,bad=sp.th;
  if(!fits(good))return;
  for(let i=0;i<9;i++){
    const middle=(good+bad)/2;
    if(fits(middle))good=middle;else bad=middle;
  }
  sp.th=good;sp.om*=-.23;sp.wallRest=true;
}
function grabPose(sp,d,mx,my,ax){
  const dx=mx-ax,dy=my-BAR_Y;
  const length=Math.sqrt(Math.max(0,dx*dx+dy*dy-d.b*d.b))-d.a;
  const angle=clampN(Math.atan2(dx,dy)-Math.atan2(d.b,Math.max(1,length+d.a)),-MAX,MAX);
  sp.l=clampN(length,8,maxLen(sp,angle,ax));sp.th=angle;
  keepInside(sp,ax);
}

function physics(sp, dt, ax) {
  const n = 3, h = dt / n;
  for (let i = 0; i < n; i++) {
    sp.t += h;
    const th = sp.th;
    // light air drag near rest, more when swinging wide, so a big swing settles in a few seconds
    const drag = 0.85 + 1.3 * (1 - Math.exp(-((th / 0.14) ** 2)));
    const breeze = 0;
    const acc = -W0 * W0 * Math.sin(th) - drag * sp.om + breeze - (sp.axa * Math.cos(th)) / LEFF;
    sp.om += acc * h;
    sp.th += sp.om * h;
    if (Math.abs(sp.th) > MAX) { sp.th = Math.sign(sp.th) * MAX; sp.om *= -0.3; }
    const rest = L;
    sp.lv += (-110 * (sp.l - rest) - 7.3 * sp.lv) * h;
    sp.l += sp.lv * h;
    sp.l = clampN(sp.l, 8, maxLen(sp, sp.th, ax));
  }
}

/** One step of his motion; true when the drawing changed. Called every 33 ms by the footer. */
export function spideyTick(sp) {
  const now = Date.now();
  const dt = clampN((now - (sp.last || now)) / 1000, 0, 0.05);
  sp.last = now;
  if (sp.still || !sp.size || !makdaOn("meter")) return false;   // hidden: Makda panel
  const {W}=box(sp),oldFill=sp.fill,target=targetFill();
  sp.fill=oldFill==null?target:oldFill+(target-oldFill)*(1-Math.exp(-dt/.16));
  if(Math.abs(target-sp.fill)<.01)sp.fill=target;
  const ax=anchorX(sp,W);
  const duo = isDuo();
  if (duo !== sp.duo) { sp.duo = duo; sp.th2 = sp.th; sp.om2 = sp.om; sp.jPrev = null; sp.shown = ""; }
  if (sp.drag) {
    // Dragging him with Makdi: she still swings from his fist.
    if(!duo){
      if(oldFill!==sp.fill && Number.isFinite(sp.drag.mx))grabPose(sp,sp.drag,sp.drag.mx,sp.drag.my,ax);
      return oldFill!==sp.fill;
    }
    if (sp.drag.who !== "him" || !sp.drag.moved) return false;
    const { W } = box(sp);
    duoHerOnly(sp, dt, anchorX(sp, W));
    const f2 = duoFrame(HER, sp.th2), p = duoPose(sp);
    const sig = `d|${f2[0]}|${Math.round(p.px * 3)}|${Math.round(p.py * 3)}|${sp.shown}`;
    if (sig === sp.shownHer) return false;
    sp.shownHer = sig;
    return true;
  }
  if (dt > 0) {
    const v = sp.axPrev == null ? 0 : (ax - sp.axPrev) / dt;
    sp.axa = clampN((v - sp.axv) / dt, -3000, 3000);
    sp.axv = v;
  }
  sp.axPrev = ax;
  if (duo) {
    duoPhysics(sp, dt, ax);
    const p = duoPose(sp);
    const sig = `${p.f1[0]}|${p.f2[0]}|${Math.round(p.hx * 3)}|${Math.round(p.hy * 3)}|${Math.round(p.px * 3)}|${Math.round(p.py * 3)}|${Math.round(ax * 3)}`;
    if (sig === sp.shown) return false;
    sp.shown = sig;
    return true;
  }
  physics(sp, dt, ax);
  keepInside(sp,ax);
  const f = frameOf(sp.th);
  const sig = `${f[0]}|${Math.round(sp.l * Math.sin(sp.th) * 3)}|${Math.round(sp.l * Math.cos(sp.th) * 3)}|${Math.round(ax * 3)}`;
  if (sig === sp.shown) return false;
  sp.shown = sig;
  return true;
}

/** The silk from the bar (0,0) to his hands, as a native path stretched over its box. */
function silkTo(x, y) {
  const left = Math.min(0, x), top = Math.min(0, y);
  const w = Math.max(1, Math.abs(x)), h = Math.max(1, Math.abs(y));
  const p = PathBuilder.stroke(1.2);
  const path = ((x >= 0) === (y >= 0) ? p.move_to("0%", "0%").line_to("100%", "100%") : p.move_to("100%", "0%").line_to("0%", "100%")).build();
  return globalThis.window.paint_path(path, SILK).absolute().left(left).top(top).w(w).h(h);
}

/** A braided web between two points (footer px from the anchor): a straight strand and one that
 *  twists round it, like the picture's silk. */
function braid(x0, y0, x1, y1) {
  const left = Math.min(x0, x1) - 3, top = Math.min(y0, y1) - 3;
  const w = Math.abs(x1 - x0) + 6, h = Math.abs(y1 - y0) + 6;
  const ax = x0 - left, ay = y0 - top, bx = x1 - left, by = y1 - top;
  const len = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / len, ny = (bx - ax) / len;
  const p = PathBuilder.stroke(1);
  p.move_to(ax, ay).line_to(bx, by);
  const steps = Math.max(2, Math.round(len / 3));
  p.move_to(ax, ay);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, o = 1.1 * Math.sin((t * len) / 2.2) * Math.min(1, t * 6, (1 - t) * 6);
    p.line_to(ax + (bx - ax) * t + nx * o, ay + (by - ay) * t + ny * o);
  }
  return globalThis.window.paint_path(p.build(), SILK).absolute().left(left).top(top).w(w).h(h);
}

function release(sp) {
  const d = sp.drag;
  sp.drag = null;
  sp.last = Date.now();
  if (!d) return;
  if (d.who === "her") {
    if (!d.moved) sp.om2 += (Math.random() < 0.5 ? -1 : 1) * (1.3 + Math.random() * 0.6); // a push
    else { sp.om = clampN(d.om, -7, 7); sp.om2 = clampN(d.om2, -9, 9); sp.lv = clampN(d.lv, -400, 400); }
    return;
  }
  if (!d.moved) sp.om += (Math.random() < 0.5 ? -1 : 1) * (0.9 + Math.random() * 0.5); // a push
  else { const decay = Math.exp(-Math.max(0,Date.now()-d.at-40)/85); sp.om = clampN(d.om*decay, -7, 7); sp.lv = clampN(d.lv*decay, -400, 400); }
}

/** Dragging her: the grabbed point follows the pointer and both bend to reach it from the meter
 *  (two links: the silk and him, then her web and her), the silk stretching when it must. */
function dragHer(sp, d, mx, my, ax) {
  const dx = mx - ax, dy = my - BAR_Y, dist = Math.max(1, Math.hypot(dx, dy));
  const r2 = WEB2 + d.a;
  let l = sp.l, th, th2;
  const L1 = l + FIST, phi = Math.atan2(dx, dy);
  if (dist >= L1 + r2 - 0.5) {
    l = clampN(dist - r2 - FIST, 8, duoMaxLen(sp, phi, phi, ax));
    th = th2 = phi;
  } else if (dist <= Math.abs(L1 - r2)) {
    th = th2 = phi;
  } else {
    const al = Math.acos(clampN((L1 * L1 + dist * dist - r2 * r2) / (2 * L1 * dist), -1, 1));
    th = Math.abs(phi + al - sp.th) < Math.abs(phi - al - sp.th) ? phi + al : phi - al;
    const jx = L1 * Math.sin(th), jy = L1 * Math.cos(th);
    th2 = Math.atan2(dx - jx, dy - jy);
  }
  th = clampN(th, -MAX, MAX); th2 = clampN(th2, -MAX, MAX);
  if (![th, th2, l].every(Number.isFinite)) return;
  const now = Date.now(), dt = Math.max(0.008, (now - d.at) / 1000);
  d.om = 0.6 * d.om + 0.4 * ((th - sp.th) / dt);
  d.om2 = 0.6 * d.om2 + 0.4 * ((th2 - sp.th2) / dt);
  d.lv = 0.6 * d.lv + 0.4 * ((l - sp.l) / dt);
  d.at = now;
  sp.th = th; sp.th2 = th2; sp.l = l; sp.om = 0; sp.om2 = 0; sp.lv = 0;
}

/** Window-wide drag tracking: put on the footer's root. */
export function followDrag(el, view) {
  return el
    .on_window_mouse_move((e, cx) => {
      const sp = view.sp;
      const d = sp.drag;
      if (!d) return;
      if (e.pressed_button !== "left") { release(sp); cx.notify(); return; }
      if (!e.local_position || !Number.isFinite(e.local_position.x) || !Number.isFinite(e.local_position.y)) return;
      const z = zoom();
      const mx = e.local_position.x / z, my = e.local_position.y / z;
      if (!d.moved && Math.abs(e.position.x - d.sx) + Math.abs(e.position.y - d.sy) < 3 * z) return;
      d.moved = true;
      const { W } = box(sp);
      const ax = anchorX(sp, W);
      if (d.who === "her") { dragHer(sp, d, mx, my, ax); cx.notify(); return; }
      const oldAngle=sp.th,oldLength=sp.l;
      const now=Date.now(),dt=Math.max(.008,(now-d.at)/1000);
      d.mx=mx;d.my=my;
      grabPose(sp,d,mx,my,ax);
      d.om=.6*d.om+.4*(sp.th-oldAngle)/dt;
      d.lv=.6*d.lv+.4*(sp.l-oldLength)/dt;
      d.at=now;sp.om=0;sp.lv=0;
      cx.notify();
    })
    .on_window_mouse_up("left", (_e, cx) => { if (view.sp.drag) { release(view.sp); cx.notify(); } });
}

/** The silk and the spider, drawn last in the footer so he's over its rows. */
export function hanging(view) {
  const sp = view.sp;
  if (!sp.size) return null;
  if (isDuo()) return duoHanging(view);
  const { W } = box(sp);
  const ax = anchorX(sp, W);
  const hx = sp.l * Math.sin(sp.th), hy = sp.l * Math.cos(sp.th);
  const [file, px, py, fw, fh] = frameOf(sp.th);
  // Pointer handlers only reach GPUI on div/h_flex/v_flex (gpui-kit.d.ts), never on an image:
  // the press goes on a plain box the picture fills.
  const pic = div().id("spidey").absolute().left(hx - px).top(hy - py).w(fw).h(fh)
    .overflow_hidden().child(swingImage("spidey", file))
    .when(Boolean(sp.drag?.moved), (e) => e.cursor_grabbing()).when(!sp.drag?.moved, (e) => e.cursor_grab())
    .on_mouse_down("left", (e, cx) => {
      cx.stop_propagation();
      const z = zoom();
      // where the press is, in the footer, then in his own frame (u along the silk, n across)
      const lp = e.local_position;
      const mx = ax + hx - px + (lp ? lp.x / z : px), my = BAR_Y + hy - py + (lp ? lp.y / z : py);
      const ux = Math.sin(sp.th), uy = Math.cos(sp.th);
      const rx = mx - (ax + hx), ry = my - (BAR_Y + hy);
      sp.drag = { mx, my, sx: e.position.x, sy: e.position.y, a: rx * ux + ry * uy, b: rx * uy - ry * ux, moved: false, at: Date.now(), om: 0, lv: 0 };
      cx.notify();
    });
  const rig = div().id("spidey-rig").absolute().left(ax).top(BAR_Y).size(0)
    .child(silkTo(hx, hy))
    .child(pic);
  return rig;
}

/** With Makdi: the silk, him, the braided web from his fist, her. */
function duoHanging(view) {
  const sp = view.sp;
  if (!sp.duo) { sp.duo = true; sp.th2 = sp.th; sp.om2 = sp.om; }
  const { W } = box(sp);
  const ax = anchorX(sp, W);
  const p = duoPose(sp);
  const [f1, p1x, p1y, w1, h1] = p.f1, [f2, p2x, p2y, w2, h2] = p.f2;
  const grab = (el) => el.when(Boolean(sp.drag?.moved), (e) => e.cursor_grabbing()).when(!sp.drag?.moved, (e) => e.cursor_grab());
  const him = grab(div().id("spidey").absolute().left(p.hx - p1x).top(p.hy - p1y).w(w1).h(h1).overflow_hidden().child(swingImage("makdi", f1)))
    .on_mouse_down("left", (e, cx) => {
      cx.stop_propagation();
      const z = zoom(), lp = e.local_position;
      const mx = ax + p.hx - p1x + (lp ? lp.x / z : p1x), my = BAR_Y + p.hy - p1y + (lp ? lp.y / z : p1y);
      const ux = Math.sin(sp.th), uy = Math.cos(sp.th);
      const rx = mx - (ax + p.hx), ry = my - (BAR_Y + p.hy);
      sp.drag = { who: "him", sx: e.position.x, sy: e.position.y, a: rx * ux + ry * uy, b: rx * uy - ry * ux, moved: false, at: Date.now(), om: 0, lv: 0 };
      sp.jPrev = null; sp.jv = [0, 0]; sp.ja = [0, 0];
      cx.notify();
    });
  const her = grab(div().id("makdi").absolute().left(p.px - p2x).top(p.py - p2y).w(w2).h(h2).overflow_hidden().child(swingImage("makdi", f2)))
    .on_mouse_down("left", (e, cx) => {
      cx.stop_propagation();
      const z = zoom(), lp = e.local_position;
      const mx = ax + p.px - p2x + (lp ? lp.x / z : p2x), my = BAR_Y + p.py - p2y + (lp ? lp.y / z : p2y);
      const ux = Math.sin(sp.th2), uy = Math.cos(sp.th2);
      const a = Math.max(0, (mx - (ax + p.px)) * ux + (my - (BAR_Y + p.py)) * uy);
      sp.drag = { who: "her", sx: e.position.x, sy: e.position.y, a, moved: false, at: Date.now(), om: 0, om2: 0, lv: 0 };
      cx.notify();
    });
  const rig = div().id("spidey-rig").absolute().left(ax).top(BAR_Y).size(0)
    .child(braid(0, 0, p.hx, p.hy))
    .child(braid(p.jx, p.jy, p.px, p.py))
    .child(her)
    .child(him);
  return rig;
}
