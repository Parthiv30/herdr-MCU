// GujjuCoder: the ModiVerse panel (first called Makda), a popup opened by clicking the agent logo on the
// Session card (intel.js: a secret door, no button; also the palette). ModiVerse (2026-12-03): pick the character at the top (shared "mcu2.character",
// kit.js character()): Makda (Spider-Man: the cards below), Dr. Darindx (the person's own
// character: DARINDX) or Godi (laser eyes, the person's pictures: GODI); a part shows only while
// its character is the chosen one.
// The person asked for: one switch per spider (and they'll add more spiders: add an entry to
// MAKDAS, and have the spider check makdaOn(id)); a main switch at the top for all of them at
// once; sliders for the center spider's size and its room to move (the "gap"); and a new,
// livelier panel that reacts to the mouse:
// - At the top a mini Spider-Man hangs on a silk thread and swings to follow the pointer; click
//   him for a push. (Steps only while the panel is open.)
// - Each spider is a card; a soft spotlight follows the pointer over it, and it lights up on hover.
// - Under the center spider: Spidey Sense, "Over Claude Code's text", Size (live while dragged)
//   and Room (applied when let go, so the terminal doesn't jump while the slider moves).
// Choices are shared state ("mcu2.makda": shown or not; "mcu2.makdaSet": the settings), kept across
// restarts. A hidden spider isn't drawn and its timer does nothing, so it costs nothing.

import { div, image, PathBuilder } from "gpui-kit";
import { h_flex, v_flex, Slider, SliderTrack, SliderIndicator, SliderThumb, SliderState } from "gpui-base";
import { run, shared, setShared, openOverlay, closeOverlay, props, settings, checking, layout, window as appWindow } from "herdr";
import { C, A, ic, iconButton, glass, stop, makdaOn, makdaNum, ROOT, character, find } from "./kit.js";
import { ROW, SIZE, ROOM, hangGeo, overMode } from "./hang.js";
import { FRAMES as MINI } from "./spidey-frames.js";
import { fitFooter } from "./darindx.js";
import { FIG, PORTRAIT } from "./darindx-art.js";
import { GPAL, GHEAD } from "./godi-art.js";
import { ENTRANCE_ROLES, entranceAllowed, queueEntrance } from "./takeoff.js";
import { appearance, appearanceOn, applyAppearance, HERO_APPEARANCE, setAppearance } from "./appearance.js";

/** The mode bar's height: tall only while the center spider hangs in his own space. */
const fitBar = (on, over = {}) => {
  const own = on && !(over.over ?? overMode());
  run("layout.resize", { id: "modebar", px: own ? hangGeo(over).H : ROW });
};

export const MAKDAS = [
  {
    id: "meter",
    name: "On the memory meter",
    detail: () => (makdaNum("meter.who", 0) === 1
      ? "Spider-Man holds Gwen Stacy on a web from the memory meter: two swings pulling on each other. Drag either of them, or click one for a push."
      : "Hangs from the sidebar's memory meter and swings. Drag him, or click for a push."),
    preview: () => (makdaNum("meter.who", 0) === 1 ? ["makdi/preview.png", 46, 40] : ["spidey/frames/a0.0.png", 26, 37]),
    settings: [
      { key: "meter.who", kind: "choice", def: 0, icon: "spider", label: "Who hangs from the meter",
        hint: (v) => (v === 1 ? "Spider-Man and Gwen Stacy: a double pendulum" : "Spider-Man on his silk"),
        options: [
          { v: 0, label: "Spider-Man", img: [HERO_APPEARANCE.makda.emblem, 34, 34] },
          { v: 1, label: "With Gwen Stacy", img: ["makdi/preview.png", 46, 40] },
        ] },
    ],
  },
  {
    id: "panels",
    name: "Holding the side panels",
    detail: () => (overMode()
      ? "Over the top of Claude Code's text, holding both panels with his webs. Drag him any way."
      : `In his own space above the terminal, holding both panels. Drag him any way. Hidden, the terminal gets ${hangGeo().H - ROW} px back.`),
    preview: ["hang/frames/v0.00.png", 33, 37],
    toggled: (on) => fitBar(on),
    settings: [
      { key: "panels.sense", over: "sense", kind: "switch", def: 1, icon: "sparkles", label: "Spidey Sense",
        hint: (v) => (v ? "tingles when an agent elsewhere needs you; click him to go" : "off: he doesn't watch your agents") },
      { key: "panels.over", over: "over", kind: "switch", def: 1, icon: "square-terminal", label: "Over Claude Code's text",
        hint: (v) => (v ? "the terminal keeps its height; the strip under him doesn't take clicks" : "off: he has his own space above the terminal") },
      { key: "panels.size", over: "size", kind: "slider", icon: "maximize-2", label: "Size", hint: () => "his height", live: true, ...SIZE },
      { key: "panels.room", over: "room", kind: "slider", icon: "unfold-vertical", label: "Room to move", hint: () => "the gap he can be dragged up and down in", live: false, ...ROOM, step: 4 },
    ],
  },
  {
    id: "usage",
    name: "On the plan usage card",
    detail: () => "His head rides the tip of the 5-hour and weekly bars, with Spidey Sense near the limit. Web corners on the card, and a little spider drops down its thread when you point at it.",
    preview: ["usage/head-24.png", 20, 24],
  },
];

/** Dr. Darindx's parts. */
export const DARINDX = [
  {
    id: "darindx.meter",
    name: "On the memory meter",
    detail: () => "Casts a straight green beam from his palm to the memory bar’s moving edge. The animation rests while the window is inactive.",
    preview: [`darindx/${FIG.file}`, 29, 40],
  },
  {
    id: "darindx.usage",
    name: "On the plan usage card",
    detail: () => "His hooded head rides the tip of the 5-hour and weekly bars in his greens, with the memes on hover. The memory meter turns green with him too.",
    preview: [PORTRAIT, 23, 24],
  },
  {
    id: "darindx.ring",
    name: "Mystic sigil ring",
    detail: () => "Double emerald rails trace the terminal, with gold sigils and a moving pulse.",
    preview: [HERO_APPEARANCE.darindx.emblem, 36, 36],
    settings: [
      { key: "darindx.ring.move", kind: "switch", def: 1, icon: "activity", label: "Moving sigils",
        hint: (v) => (v ? "energy moves around the ring" : "steady rails and sigils") },
      { key: "darindx.ring.speed", kind: "slider", icon: "gauge", label: "Speed", hint: () => "how fast the pulse moves", live: true, min: 40, max: 500, step: 20, def: 180, unit: " px/s" },
      { key: "darindx.ring.glow", kind: "slider", icon: "sparkles", label: "Brightness", hint: () => "how bright the ring glows", live: true, min: 20, max: 100, step: 5, def: 70, unit: "%" },
    ],
  },
];
/** Godi's parts. */
export const GODI = [
  {
    id: "godi.meter",
    name: "On the memory meter",
    detail: () => "Floats above the memory %, firing a laser from his eyes that runs into the meter's end. Point at him for \"Claudey Bhujyam!!\" (the laser rests while the window isn't focused).",
    preview: ["godi/figure-50.png", 21, 40],
  },
  {
    id: "godi.usage",
    name: "On the plan usage card",
    detail: () => "His head rides the tip of the 5-hour and weekly bars in his cape and laser reds, with the memes on hover. The memory meter takes his colours too.",
    preview: ["godi/head-24.png", GHEAD.w24, 24],
  },
  {
    // frame.js: the terminal's ring turns into his laser (no silk while he's chosen)
    id: "godi.ring",
    name: "Laser ring round the terminal",
    detail: () => "His laser runs round the terminal in place of the silk, energy racing along it like his heat vision on the meter. Click a beam to send a surge round the ring. Off: no ring.",
    preview: ["godi/ring-preview.png", 40, 30],
    settings: [
      { key: "godi.ring.move", kind: "switch", def: 1, icon: "activity", label: "Moving energy",
        hint: (v) => (v ? "streaks race round the ring (they rest while the window isn't focused)" : "off: a steady laser, nothing runs") },
      { key: "godi.ring.speed", kind: "slider", icon: "gauge", label: "Speed", hint: () => "how fast the energy runs", live: true, min: 40, max: 600, step: 20, def: 200, unit: " px/s" },
      { key: "godi.ring.glow", kind: "slider", icon: "sparkles", label: "Brightness", hint: () => "how bright the laser burns", live: true, min: 20, max: 100, step: 5, def: 75, unit: "%" },
    ],
  },
];
export const CHARACTERS = [
  { id: "makda", name: "Spider-Man", sub: "web swing", img: [HERO_APPEARANCE.makda.emblem, 34, 34] },
  { id: "darindx", name: "Dr. Doom", sub: "green energy", img: [HERO_APPEARANCE.darindx.emblem, 38, 38] },
  { id: "godi", name: "Modi", sub: "laser eyes", img: [HERO_APPEARANCE.godi.emblem, 38, 38] },
];
// Games, shown whatever the character: Chai Break (mods/chai-break), the strip along the window's
// bottom. On or off is its layout block shown or hidden (the game's own × and the palette's
// "Chai Break game (show / hide)" do the same), so this switch always says what's on screen.
const GAME_BLOCK = "chai-break";
const gameOn = () => { const n = find(layout(), GAME_BLOCK); return Boolean(n) && !n.hidden; };
export const GAMES = [
  {
    id: "game.chai",
    name: "Chai Break",
    detail: () => "A full-width strip along the window's bottom: break the flying cutting chai with Modi's laser eyes. Off gives the terminals its 140 px back; nothing of it runs.",
    preview: ["mods/mcu-chai/art/cup-0.png", 26, 37],
    abs: true,                       // its picture is the game's, not under patelpad
    on: gameOn,
    set: (on) => run(on ? "layout.show" : "layout.hide", { id: GAME_BLOCK }),
  },
];
const LISTS = { makda: MAKDAS, darindx: DARINDX, godi: GODI };
const listNow = () => LISTS[character()] ?? MAKDAS;
// The top scene's floating head for the heroes: picture, width, height, glow colour.
const HERO_HEAD = {
  darindx: [PORTRAIT, 62, 64, "#5be64e"],
  godi: ["godi/head-64.png", GHEAD.w64, 64, GPAL.lit],
};

export function setCharacter(id) {
  const was = character();
  setShared("mcu2.character", id);
  if (was !== id) queueEntrance(id);
  applyAppearance();
  MAKDAS.find((m) => m.id === "panels").toggled(id === "makda" && (shared("mcu2.makda") ?? {}).panels !== false);
  fitFooter();
}

export function setMakda(id, on) {
  setShared("mcu2.makda", { ...(shared("mcu2.makda") ?? {}), [id]: on });
  MAKDAS.find((m) => m.id === id)?.toggled?.(on);
  fitFooter();
}

/** The main switch: every part of the chosen character on, or every one off. */
export function setAllMakda(on) {
  const list = listNow();
  setShared("mcu2.makda", { ...(shared("mcu2.makda") ?? {}), ...Object.fromEntries(list.map((m) => [m.id, on])) });
  for (const m of list) m.toggled?.(on);
  fitFooter();
}

/** Sets one of a spider's settings ("panels.size", …); for the center one, fits the mode bar. */
export function setMakdaNum(key, value) {
  setShared("mcu2.makdaSet", { ...(shared("mcu2.makdaSet") ?? {}), [key]: value });
  const s = MAKDAS.find((m) => m.id === "panels").settings.find((x) => x.key === key);
  if (s && makdaOn("panels")) fitBar(true, { [s.over]: s.kind === "switch" ? value === 1 : value });
}

export const openMakda = () => openOverlay({
  mod: "mcu-studio", kind: "popup", width: 400, height: 640, frame: "none", props: { role: "makda" },
});

const zoom = () => Number(settings()?.zoom) || 1;
const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const HERO_H = 132, MINI_K = 0.56, MINI_L = 44;   // the panel's top scene: its height, the mini spider's scale and thread

function toggle(c, id, on, onChange, { size = "md", partial = false } = {}) {
  const big = size === "lg", w = big ? 44 : size === "sm" ? 32 : 38, k = big ? 20 : size === "sm" ? 14 : 16;
  return div().id(id).w(w).h(k + 4).p(2).flex_none().flex().items_center().rounded_full().cursor_pointer()
    .when(on, (e) => e.justify_end().bg(partial ? A(c.pink, 0.55) : c.pink)).when(!on, (e) => e.justify_start().bg(c.w(0.14)))
    .hover((s) => s.opacity(0.9))
    .tooltip(on ? "On: click to turn off" : "Off: click to turn on")
    .on_mouse_down("left", stop).on_click(() => onChange(!on))
    .child(div().size(k).rounded_full().bg(on ? "#ffffff" : c.fg2));
}

/** The popup's view (role "makda"): its sliders and the mini spider's swing are its own state. */
export class MakdaPanel {
  init(_p, cx) {
    this.mini = { th: 0.15, om: 0, t: 0, last: 0, mouse: null };
    this.spot = null;       // { id, x, y }: the spotlight under the pointer on a card
    this.drag = {};         // key -> value shown while a slider is held (applied on release)
    this.sliders = {};
    for (const s of [...MAKDAS, ...DARINDX, ...GODI].flatMap((m) => m.settings ?? []).filter((x) => x.kind === "slider")) {
      try {
        const st = SliderState.new({ min: s.min, max: s.max, step: s.step, value: clampN(makdaNum(s.key, s.def), s.min, s.max) });
        st.on("change", (val, cx) => {
          const n = Number(val);
          if (!Number.isFinite(n)) return;
          if (s.live) { if (n !== makdaNum(s.key, s.def)) setShared("mcu2.makdaSet", { ...(shared("mcu2.makdaSet") ?? {}), [s.key]: n }); }
          else this.drag[s.key] = n;
          cx.notify();
        });
        st.on("release", (val, cx) => { const n = Number(val); delete this.drag[s.key]; if (Number.isFinite(n)) setMakdaNum(s.key, n); cx.notify(); });
        this.sliders[s.key] = st;
      } catch {}
    }
    if (checking()) return;
    // The mini spider swings toward the pointer while it's over the top scene, else idles.
    cx.timer.every(33, (cx) => {
      if (!appWindow()?.active || shared("mcu2.reduceMotion") || shared("mcu2.motion") === false) return;
      const m = this.mini, now = Date.now(), dt = clampN((now - (m.last || now)) / 1000, 0, 0.05);
      m.last = now; m.t += dt;
      const target = m.mouse == null ? 0.16 * Math.sin(m.t * 1.6) : clampN((m.mouse - this.width / 2) / 230, -0.8, 0.8);
      m.om += (-16 * (m.th - target) - 2.4 * m.om) * dt;
      m.th = clampN(m.th + m.om * dt, -1, 1);
      cx.notify();
    });
  }

  get width() { return 400; }

  close() { for (const s of Object.values(this.sliders)) { try { s.release(); } catch {} } }

  render() { return makdaPopup(this); }
}

/** The top scene: a little Spider-Man on a silk thread, swinging toward the pointer. */
function hero(c, view, all, any) {
  const m = view.mini, W = view.width, px = W / 2;
  const deg = (m.th * 180) / Math.PI;
  const q = Math.abs(deg) <= 10 ? Math.round(deg * 2) / 2 : Math.sign(deg) * Math.min(60, Math.round(Math.abs(deg) / 2) * 2);
  const [file, hx, hy, fw, fh] = MINI[(q === 0 ? 0 : q).toFixed(1)] ?? MINI["0.0"];
  const ex = px + MINI_L * Math.sin(m.th), ey = MINI_L * Math.cos(m.th);
  const hh = HERO_HEAD[character()], dx = Boolean(hh);
  const thread = PathBuilder.stroke(1.1).move_to(px, 0).line_to(ex, ey);
  const glowT = PathBuilder.stroke(3).move_to(px, 0).line_to(ex, ey);
  // Faint corner webs in the scene.
  const web = PathBuilder.stroke(0.8);
  for (const [x0, sx] of [[0, 1], [W, -1]]) {
    for (const r of [22, 40, 58]) web.move_to(x0, r).curve_to(x0 + sx * r, 0, x0 + sx * r * 0.62, r * 0.62);
    for (const a of [0.25, 0.6, 1.0]) web.move_to(x0, 0).line_to(x0 + sx * 70 * Math.sin(a + 0.25), 70 * Math.cos(a + 0.25));
  }
  const tip = any ? (m.mouse == null ? "Point here: he follows" : "Click him for a push") : "All of him is off";
  return div().id("pp-makda-hero").relative().h(HERO_H).flex_none().overflow_hidden().rounded_t(14)
    .bg(c.w(0.025)).border_b(1).border_color(c.lineSoft)
    .on_mouse_move((e, cx) => { const lp = e.local_position; if (lp) { m.mouse = lp.x / zoom(); } })
    .on_hover((on, cx) => { if (!on) m.mouse = null; })
    .on_mouse_down("left", (_e, cx) => { m.om += (m.th >= 0 ? 1 : -1) * 3.2; cx.stop_propagation(); })
    .child(globalThis.window.paint_path(web.build(), c.w(0.07)).absolute().left(0).top(0).w(W).h(80))
    .when(!dx, (e) => e
      .child(globalThis.window.paint_path(glowT.build(), A(c.info, 0.22)).absolute().left(0).top(0).w(W).h(HERO_H))
      .child(globalThis.window.paint_path(thread.build(), A(c.fg, 0.8)).absolute().left(0).top(0).w(W).h(HERO_H))
      .child(image(`${ROOT}/spidey/${file}`).absolute().left(ex - hx * MINI_K).top(ey - hy * MINI_K).w(fw * MINI_K).h(fh * MINI_K).opacity(any ? 1 : 0.35)))
    // Dr. Darindx / Godi: his head floats toward the pointer in a glow of his colour
    .when(dx, (e) => e
      .child(div().absolute().left(px + 0.6 * (ex - px) - 34).top(ey - 6).size(68).rounded_full().bg(A(hh[3], any ? 0.13 : 0.05)))
      .child(image(`${ROOT}/${hh[0]}`).absolute().left(px + 0.6 * (ex - px) - hh[1] / 2).top(ey - 4).w(hh[1]).h(hh[2]).opacity(any ? 1 : 0.35)))
    // Title and the main switch.
    .child(h_flex().absolute().left(16).right(14).top(14).items_center().gap(8)
      .child(ic("spider", 16, c.pink))
      .child(div().text_size(16).font_weight(700).text_color(c.fg).child("MCU"))
      .child(div().flex_1())
      .child(v_flex().items_end().gap(1).mr(4)
        .child(div().text_size(11.5).font_weight(600).text_color(c.fg2).child(all ? "All on" : any ? "Some on" : "All off"))
        .child(div().text_size(10).text_color(c.fg3).child(`all of ${CHARACTERS.find((ch) => ch.id === character())?.name ?? "Spider-Man"}`)))
      .child(toggle(c, "pp-makda-all", any, (v) => setAllMakda(v), { size: "lg", partial: any && !all }))
      .child(div().ml(4).child(iconButton(c, "pp-makda-close", "x", () => closeOverlay(props()?.overlay), { label: "Close", size: 26, iconSize: 13 }))))
    .child(div().absolute().left(16).bottom(10).text_size(11).text_color(c.fg3).child(tip));
}

/** One setting row under a spider's card. */
function setting(c, view, s) {
  const row = h_flex().id(`pp-set-${s.key}`).flex_none().gap(10).px(12).py(8).items_center().rounded(10)
    .hover((x) => x.bg(c.w(0.035)))
    .child(div().size(28).flex_none().flex().items_center().justify_center().rounded(8).bg(c.w(0.05)).child(ic(s.icon, 14, c.fg2)));
  if (s.kind === "choice") {
    // Picture tiles: click one to choose it.
    const cur = makdaNum(s.key, s.def);
    const tile = (o) => {
      const on = o.v === cur;
      return v_flex().id(`pp-set-${s.key}-${o.v}`).flex_1().items_center().gap(4).py(7).rounded(10).cursor_pointer()
        .border(1).border_color(on ? A(c.pink, 0.6) : c.w(0.07)).bg(on ? A(c.pink, 0.1) : c.w(0.02))
        .hover((x) => x.border_color(A(c.pink, on ? 0.7 : 0.4)).bg(c.w(0.045)))
        .on_mouse_down("left", stop).on_click(() => setMakdaNum(s.key, o.v))
        .child(div().h(42).flex().items_center().justify_center().child(image(`${ROOT}/${o.img[0]}`).w(o.img[1]).h(o.img[2])))
        .child(div().text_size(11.5).font_weight(on ? 600 : 500).text_color(on ? c.fg : c.fg2).child(o.label));
    };
    return row.items_start()
      .child(v_flex().flex_1().min_w(0).gap(8)
        .child(v_flex().gap(1)
          .child(div().text_size(12.5).font_weight(500).text_color(c.fg).child(s.label))
          .child(div().text_size(10.5).line_height(1.35).text_color(c.fg3).child(s.hint(cur))))
        .child(h_flex().gap(8).children(s.options.map(tile))));
  }
  if (s.kind === "switch") {
    const on = makdaNum(s.key, s.def) === 1;
    return row
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().text_size(12.5).font_weight(500).text_color(c.fg).child(s.label))
        .child(div().text_size(10.5).line_height(1.35).text_color(c.fg3).child(s.hint(on))))
      .child(toggle(c, `pp-set-${s.key}-sw`, on, (v) => setMakdaNum(s.key, v ? 1 : 0), { size: "sm" }));
  }
  const st = view?.sliders?.[s.key];
  const v = view?.drag?.[s.key] ?? clampN(makdaNum(s.key, s.def), s.min, s.max);
  const holding = view?.drag?.[s.key] != null;
  const pill = div().flex_none().h(22).px(8).rounded(7).flex().items_center().font_weight(600).text_size(11.5)
    .bg(holding ? A(c.pink, 0.18) : c.w(0.06)).text_color(holding ? c.pink : c.fg).child(`${v}${s.unit ?? " px"}`);
  const control = st
    ? Slider.new(st).flex_1().min_w(0).child(
      SliderTrack.new(st).flex().items_center().h(24).w_full().cursor_pointer().child(
        SliderIndicator.new(st).relative().w_full().h(6).rounded(3).bg(c.w(0.12))
          .range_style((fill) => fill.rounded(3).bg(c.pink))
          .child(SliderThumb.new(st).size(16).rounded(8).bg("#ffffff").border(2).border_color(c.pink).ml(-8))))
    : div().flex_1();
  return row.child(v_flex().flex_1().min_w(0).gap(4)
    .child(h_flex().items_center().gap(8)
      .child(div().flex_1().min_w(0).text_size(12.5).font_weight(500).text_color(c.fg).child(s.label))
      .child(pill))
    .child(control)
    .child(div().text_size(10.5).text_color(c.fg3).child(`${s.hint()} · ${s.min}–${s.max}${s.unit ?? " px"}${s.live ? "" : " · applies when you let go"}`)));
}

/** A spider's card (or a game's: its own on() / set()): a spotlight follows the pointer over it;
 *  click it to show or hide him. */
function card(c, view, m) {
  const on = m.on ? m.on() : makdaOn(m.id), id = `pp-makda-${m.id}`;
  const set = m.set ?? ((v) => setMakda(m.id, v));
  const [file, w, h] = typeof m.preview === "function" ? m.preview() : m.preview;
  const spot = view?.spot?.id === id ? view.spot : null;
  const head = h_flex().id(`${id}-head`).gap(12).p(12).items_center().cursor_pointer()
    .on_mouse_down("left", stop).on_click(() => set(!on))
    .child(div().size(52).flex_none().flex().items_center().justify_center().rounded(12)
      .bg(on ? A(c.pink, 0.12) : c.w(0.035)).border(1).border_color(on ? A(c.pink, 0.35) : c.w(0.06))
      .child(image(m.abs ? file : `${ROOT}/${file}`).w(w).h(h).opacity(on ? 1 : 0.3)))
    .child(v_flex().flex_1().min_w(0).gap(3)
      .child(h_flex().gap(8).items_center()
        .child(div().text_size(13.5).font_weight(600).text_color(on ? c.fg : c.fg2).child(m.name))
        .child(div().px(6).h(16).rounded(5).flex().items_center().text_size(10).font_weight(600)
          .bg(on ? A(c.success, 0.15) : c.w(0.06)).text_color(on ? c.success : c.fg3).child(on ? "ON" : "OFF")))
      .child(div().text_size(11).line_height(1.4).text_color(c.fg3).child(m.detail())))
    .child(toggle(c, `${id}-sw`, on, set));
  return div().id(id).relative().flex_none().overflow_hidden().rounded(14).border(1)
    .border_color(on ? A(c.pink, 0.28) : c.w(0.07)).bg(c.w(on ? 0.03 : 0.015))
    .hover((s) => s.border_color(on ? A(c.pink, 0.55) : c.w(0.16)).bg(c.w(on ? 0.045 : 0.03)))
    .on_mouse_move((e, cx) => { const lp = e.local_position; if (lp) { view.spot = { id, x: lp.x / zoom(), y: lp.y / zoom() }; cx.notify(); } })
    .on_hover((hv, cx) => { if (!hv && view.spot?.id === id) { view.spot = null; cx.notify(); } })
    .when(Boolean(spot), (e) => e.child(div().absolute().left(spot.x - 110).top(spot.y - 110).size(220).rounded_full().bg(A(on ? c.pink : c.info, 0.07))))
    .child(head)
    .when(on && Boolean(m.settings), (e) => e.child(v_flex().px(6).pb(8).gap(2).border_t(1).border_color(c.w(0.06)).pt(6)
      .children(m.settings.map((s) => setting(c, view, s)))));
}

function appearanceSettings(c) {
  const hero=appearance();
  const swatches=[hero.metal,hero.accent,hero.secondary].map(color=>div().size(13).rounded(4).bg(color));
  const choices = [
    ["palette","Workspace palette","Character accents across panels, terminals and dialogs"],
    ["emblems","Character emblems","Workspace, project and session marks"],
    ...(character()==="makda" ? [["ring","Terminal frame",hero.ring]] : []),
    ["entrance","Entrance animation","Play when switching to this character"],
  ];
  return v_flex().id("mcu-appearance").p(12).gap(8).rounded(12)
    .bg(c.raised).border(1).border_color(c.lineSoft)
    .child(h_flex().items_center().justify_between()
      .child(div().text_size(13.5).font_weight(700).text_color(c.fg).child("Appearance"))
      .child(h_flex().gap(4).children(swatches)))
    .children(choices.map(([key,label,description])=>h_flex().gap(8).items_center().justify_between()
      .child(v_flex().gap(2).child(div().text_size(12).text_color(c.fg).child(label))
        .child(div().text_size(10.5).text_color(c.fg3).child(description)))
      .child(toggle(c,`mcu-appearance-${key}`,appearanceOn(key),value=>setAppearance(key,value),{size:"sm"}))));
}

export function makdaPopup(view) {
  const c = C();
  const list = listNow(), now = character();
  const all = list.every((m) => makdaOn(m.id)), any = list.some((m) => makdaOn(m.id));
  const pick = (ch) => {
    const on = ch.id === now;
    return v_flex().id(`pp-char-${ch.id}`).flex_1().min_w(0).gap(5).px(6).py(8).items_center().rounded(12).cursor_pointer()
      .border(1).border_color(on ? A(c.pink, 0.6) : c.w(0.07)).bg(on ? A(c.pink, 0.1) : c.w(0.02))
      .hover((x) => x.border_color(A(c.pink, on ? 0.7 : 0.4)).bg(c.w(0.045)))
      .on_mouse_down("left", stop).on_click(() => {
        const play = ENTRANCE_ROLES[ch.id] && appearanceOn("entrance",ch.id) && entranceAllowed();
        if (play) closeOverlay(props()?.overlay);
        if (!on) setCharacter(ch.id);
        else if (play) queueEntrance(ch.id);
      })
      .child(div().size(42).flex_none().flex().items_center().justify_center().rounded(10).bg(c.w(0.04))
        .child(image(`${ROOT}/${ch.img[0]}`).w(ch.img[1]).h(ch.img[2])))
      .child(v_flex().min_w(0).gap(1).items_center()
        .child(div().text_size(12.5).font_weight(on ? 700 : 600).text_color(on ? c.fg : c.fg2).truncate().child(ch.name))
        .child(div().text_size(10).text_color(on ? c.fg2 : c.fg3).truncate().child(on ? `${ch.sub} · on` : ch.sub)));
  };
  const body = v_flex().id("pp-makda-pop").flex_1().min_h(0).overflow_y_scroll().p(12).gap(10)
    .child(v_flex().gap(6)
      .child(div().px(2).text_size(10.5).font_weight(700).text_color(c.fg3).child("CHARACTER"))
      .child(h_flex().gap(8).children(CHARACTERS.map(pick))))
    .child(appearanceSettings(c))
    .children(list.map((m) => card(c, view, m)))
    .child(v_flex().gap(6).mt(4)
      .child(div().px(2).text_size(10.5).font_weight(700).text_color(c.fg3).child("GAMES"))
      .children(GAMES.map((m) => card(c, view, m))))
    .child(h_flex().mt(2).px(4).gap(6).items_center().text_size(10.5).text_color(c.fg3)
      .child(ic("sparkle", 11, c.fg3))
      .child(div().child(now === "darindx" ? "His beam rests while the window isn't focused"
        : now === "godi" ? "His laser rests while the window isn't focused · point at him on the meter"
        : "Drag the spiders · click or drag the silk around the terminal to pluck it")));
  return glass(c, v_flex().size_full().overflow_hidden(), { radius: 14 }).bg(c.float)
    .child(hero(c, view ?? { mini: { th: 0, mouse: null }, width: 400 }, all, any))
    .child(body);
}
