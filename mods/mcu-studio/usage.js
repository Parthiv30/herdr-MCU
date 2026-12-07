// Herdr MCU: Claude plan usage — the 5-hour session limit and the weekly limit, each with how much
// is used and when it resets — in the Session panel.
//
// Where the numbers come from: Claude Code passes them (rate_limits) to its status-line command,
// which is claude-statusline.sh in this folder (set as "statusLine" in ~/.claude/settings.json).
// The script saves them to data/lens-lite/usage.json on every status-line redraw of any Claude
// session. Here that file is read with readTextFile: no process, no network, no credentials.
// Read every 30 s while the Session panel shows (60 s in lite mode, longer when the window isn't
// focused) and on Refresh. Countdowns are worked out from resets_at; once a reset time passes,
// that window shows 0% until Claude reports again.
//
// Makda theme (2026-12-02, the person asked for his head at the meters' edge and the whole card in
// the makda theme; a switch in the Makda panel, `makdaOn("usage")`):
// - Each limit's bar is a web: the part used is the line he has shot so far, in his face's own
//   reds (maroon at the start to the bright red of his mask at the tip, a gloss and a dark comic
//   outline), with Spider-Man's head (their makda3.png, usage/make_head.py) riding its tip; the
//   rest is a thin silk thread ending in a knot at 100%. Head and line move together.
// - When a number changes (and when the card is pointed at): a wave of light flows along the
//   line to his head with a bright surge, the line glows and his head bobs, once (~2.6 s), as
//   native transitions: a fresh wave element each time, so nothing runs afterwards.
// - Pointing at his head opens a thought bubble with an Indian meme for how much is used
//   ("Ghee khatam!" at the limit; MEMES below), the limit's % and when it resets. Text only.
// - Spidey Sense: from 75% amber tingle marks around his head; from 90% red ones that pulse.
// - The card gets faint web corners, and a little spider hangs from the last bar's knot: it
//   drops down its thread while the pointer is over the card (a transition, so nothing runs
//   while nobody looks).

import { div, image, svg, PathBuilder, Background } from "gpui-kit";
import { h_flex, v_flex, Popup } from "gpui-base";
import { readTextFile, appHome, settings, exec, shared } from "herdr";
import { A, F, ROOT, emblem, ic, iconButton, meter, sectionTitle, makdaOn, breathe, character } from "./kit.js";
import { PAL, PORTRAIT } from "./darindx-art.js";
import { GPAL, GHEAD } from "./godi-art.js";
import { appearanceOn, HERO_APPEARANCE } from "./appearance.js";
import { lite } from "./perf.js";

export const USAGE = { limits: null, at: 0, readAt: 0, missing: false, raw: "", flash: null, wave: {} };

/** A window's used %, as the card shows it (0 once its reset time has passed). */
const pctOf = (w) => {
  if (w?.used_percentage == null) return null;
  return w.resets_at && w.resets_at * 1000 <= Date.now() ? null : Math.min(100, Math.round(w.used_percentage));
};
const pcts = (L) => ({ five: pctOf(L?.five_hour), week: pctOf(L?.seven_day) });

/** Reads usage.json. True when what it says changed (so the panel should redraw). With `cx`, a
 *  limit whose % moved gets a wave along its bar. */
let quota=null,checked=0,pending=false;
async function readCodex(){
  if(!shared("mcu2.codex")||pending||Date.now()-checked<300000)return false;
  pending=true;checked=Date.now();
  try{
    const r=await exec("/opt/homebrew/bin/python3",[appHome()+"/mods/mcu-command/codex_usage.py"],{timeout:11000});
    quota=r.code===0?JSON.parse(r.stdout):null;
  }catch{quota=null;}finally{pending=false;}
  return true;
}
export async function readUsage(cx = null) {
  if(await readCodex())cx?.notify();

  let text = null;
  try { text = await readTextFile(`${appHome()}/data/lens-lite/usage.json`); } catch {}
  USAGE.readAt = Date.now();
  if (!text) {
    const changed = !USAGE.missing;
    USAGE.missing = true; USAGE.limits=null; USAGE.raw="";
    return changed;
  }
  USAGE.missing = false;
  if (text === USAGE.raw) return false;
  USAGE.raw = text;
  const before = pcts(USAGE.limits);
  try {
    const j = JSON.parse(text);
    USAGE.limits = j?.rate_limits ?? null;
    USAGE.at = (Number(j?.at) || 0) * 1000;
  } catch { return false; }
  const after = pcts(USAGE.limits);
  const moved = ["five", "week"].filter((k) => before[k] != null && after[k] != null && before[k] !== after[k]);
  if (moved.length && cx) startWave(moved, cx);
  return true;
}

/** The Refresh button: re-reads the file and says for a few seconds what it found, since nothing
 *  else may change (the numbers only move when a Claude session replies). */
export function refreshUsage(_e, cx) {
  cx.spawn(async (cx) => {
    const changed = await readUsage(cx);
    const until = Date.now() + 6000;
    USAGE.flash = {
      until,
      text: changed ? "New numbers from Claude Code"
        : USAGE.missing ? "Nothing reported yet"
        : "Nothing newer yet: Claude Code sends new numbers with its next reply",
    };
    cx.notify();
    await cx.sleep(6000);
    if (USAGE.flash?.until === until) { USAGE.flash = null; cx.notify(); }
  });
}

/** "2 h 13 m", "45 m", "3 d 11 h". */
function left(ms) {
  const m = Math.max(1, Math.round(ms / 60000));
  if (m < 60) return `${m} m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ${m % 60} m`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}
// 12-hour clock with AM/PM (the person asked for it), e.g. "9:30 PM".
const hhmm = (d) => { const h = d.getHours(); return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]; // QuickJS has no Intl
const dayHhmm = (d) => `${DAYS[d.getDay()]} ${hhmm(d)}`;
function since(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} m ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} h ${m % 60} m ago` : `${Math.floor(h / 24)} d ago`;
}

// ── The makda meter ────────────────────────────────────────────────────────────────────────

const HEAD = `${ROOT}/usage/head-20.png`;   // 16 × 20, facing the way the bar fills
const ROW_H = 22;                            // room for his head around the line
const slide = (el, prop, ms = 600) => (lite() ? el : el.transition(prop, ms));
// His face's reds, sampled from the head picture: shadow, mid, the lit mask; a glow, the comic
// outline, and the light of the wave.
const FACE = { deep: "#7c0c28", shade: "#930e1d", lit: "#de1a2c", glow: "#ff3b4f", ink: "#2a0409", shine: "#ffc2ca" };
// ModiVerse: Dr. Darindx's greens (darindx-art.js, from his flame and cloak).
const GREEN = { deep: PAL.deep, shade: PAL.shade, lit: PAL.lit, glow: PAL.glow, ink: PAL.ink, shine: PAL.shine };
// Godi's: his cape's maroon to red, then the laser orange from his eyes (godi-art.js).
const GODI = { ...GPAL };
// hw: the head's width at rest and hovered (its height is 20 / 24)
const THEMES = {
  makda: { face: FACE, head: HEAD, icon: "spider", hw: [16, 19] },
  darindx: { face: GREEN, head: `${ROOT}/${PORTRAIT}`, icon: "sparkles", hw: [19, 23] },
  godi: { face: GODI, head: `${ROOT}/godi/head-20.png`, icon: "sparkle", hw: [GHEAD.w20, GHEAD.w24] },
};
// The filled part's colour, one smooth gradient (it was eight flat bands, which read as a palette):
// the character's darkest at the start, through the mid tone at half way, to the bright colour at
// the fill's end (where Dr. Darindx's flame and Godi's laser meet it, in that same colour). Two
// gradients side by side, as a gradient here has two colours; the first runs 1% under the second
// so no seam shows. (A gradient only paints through a path: .bg() won't take one.)
const RECT = () => PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();
const ramp = (from, to) => globalThis.window.paint_path(RECT(), Background.linear_gradient(90, from, to)).absolute().left(0).top(0).size_full();
const smoothFill = (face) => div().absolute().left(0).top(0).size_full()
  .child(div().absolute().left(0).top(0).h_full().w("51%").child(ramp(face.deep, face.shade)))
  .child(div().absolute().left("50%").top(0).h_full().w("50%").child(ramp(face.shade, face.lit)));
/** The usage card's character theme (null: plain), and the bars' colours for the chosen character. */
const theme = () => {
  const id=character();
  if (!makdaOn(id==="makda"?"usage":`${id}.usage`)) return null;
  const entry=THEMES[id];
  return appearanceOn("emblems") ? {...entry, head:`${ROOT}/${HERO_APPEARANCE[id].emblem}`, hw:[20,24]} : entry;
};
export const barTheme = () => THEMES[character()] ?? THEMES.makda;
const LAMBDA = 14;          // the wave's length, px
const FLOW_MS = 2600;       // one flow along the bar
const FLOW_K = 9;           // wavelengths it travels
const ROW_W = {};           // each meter row's width (px), for the wave

/** The memory meter in the same style (memory.js): the face-red line with gloss and outline over a
 *  silk track, ticks and the knot, drawn over a 4 px row so the spider's anchor doesn't move. */
export function faceBar(c, pct, ticks = [], animate = false) {
  const p = Math.max(0, Math.min(100, pct)), T = barTheme();
  let fill = div().absolute().left(0).top(-2).h(8).w(`${p}%`).rounded_full().overflow_hidden().border(1).border_color(T.face.ink)
    .child(smoothFill(T.face))
    .child(div().absolute().left(0).right(0).top(0).h(1).bg(A("#ffffff", 0.32)))
    .child(div().absolute().left(0).right(0).bottom(0).h(1).bg(A("#000000", 0.25)));
  if (animate && !lite()) fill = fill.transition("width", 500);
  return div().relative().w_full().h(4)
    .child(div().absolute().left(0).right(0).top(1).h(2).rounded_full().bg(c.w(0.09)))
    .child(fill)
    .children(ticks.map((t) => div().absolute().top(-3).h(10).w(1).bg(c.w(0.22)).left(`${t}%`)))
    .child(div().absolute().right(-3).top(-1).size(6).rounded_full().border(1).border_color(c.w(0.32)).bg(c.raised));
}

/** One flow of light along these bars ("five", "week"): a fresh wave element starts behind the
 *  bar's start, then a moment later is given its end place, so a native transition carries it. */
export function startWave(keys, cx) {
  if (lite()) return;
  const until = Date.now() + FLOW_MS + 150;
  for (const k of keys) USAGE.wave[k] = { gen: (USAGE.wave[k]?.gen ?? 0) + 1, until, armed: false };
  cx.notify();
  cx.spawn(async (cx) => {
    await cx.sleep(60);
    for (const k of keys) if (USAGE.wave[k]?.until === until) USAGE.wave[k].armed = true;
    cx.notify();
    await cx.sleep(FLOW_MS + 200);
    cx.notify();                // the glow and the bob end with it
  });
}
/** The card was pointed at: flow once, unless a flow is on already. */
export function playWave(cx) {
  if (Object.values(USAGE.wave).some((w) => w && Date.now() < w.until)) return;
  startWave(["five", "week"], cx);
}

function wavePath(w) {
  const p = PathBuilder.stroke(1.4), cy = 3, amp = 1.7;
  p.move_to(0, cy);
  let up = true;
  for (let x = 0; x < w; x += LAMBDA / 2) { p.curve_to(x + LAMBDA / 2, cy, x + LAMBDA / 4, up ? cy - 2 * amp : cy + 2 * amp); up = !up; }
  return p.build();
}

// Indian memes for how much of a limit is used: the first row whose minimum the % reaches.
// Text only (the person asked for no voice). A hover picks one of each row's lines.
export const MEMES = [
  [100, ["Ghee khatam!", "Khatam, tata, bye bye!", "Utha le re deva, utha le!"]],
  [90, ["claudey Bhujyam !!", "Bas kar pagle, rulayega kya?", "Moye moye..."]],
  [75, ["Kuch toh gadbad hai, Daya!", "Mummy kasam, bas last prompt", "Bhai, sambhal ke!"]],
  [50, ["Control Uday, control!", "Aadha khatam, aadha baaki", "Thoda dheere, bhai"]],
  [25, ["Sab changa si!", "Chill maaro, abhi bahut baaki hai", "Mast chal raha hai"]],
  [1, ["Abhi toh party shuru hui hai!", "Aal izz well", "Tension lene ka nahi, sirf dene ka"]],
  [0, ["Naya din, naya quota", "How's the josh? High sir!"]],
];
export const memeFor = (pct, seed = 0) => {
  const lines = (MEMES.find(([min]) => pct >= min) ?? MEMES[MEMES.length - 1])[1];
  return lines[Math.abs(seed) % lines.length];
};

/** The thought bubble over his head. */
function memeBubble(c, pct, tone, o) {
  return v_flex().items_center().pb(2)
    .child(v_flex().w(232).px(12).py(10).gap(4).rounded(14).bg(c.float).border(1).border_color(A(tone, 0.6)).shadow_lg()
      .child(h_flex().gap(6).items_center()
        .child(svg(`${ROOT}/icons/${(theme() ?? THEMES.makda).icon}.svg`).size(12).flex_none().text_color(tone))
        .child(div().text_size(10.5).font_weight(700).text_color(tone).child(`${o.title.toUpperCase()} · ${pct}% USED`)))
      .child(div().text_size(15.5).font_weight(800).line_height(1.25).text_color(c.fg).child(memeFor(pct, o.seed)))
      .child(div().text_size(11).text_color(c.fg3).child(o.sub)))
    .child(div().mt(3).size(8).rounded_full().bg(c.float).border(1).border_color(A(tone, 0.6)))
    .child(div().mt(2).size(4).rounded_full().bg(A(tone, 0.85)));
}

/** A limit's bar as a web line with his head at its tip (see the top of this file). `o`: the row's
 *  key, title and reset text, and the card's hover state ({ head, seed, setHead }). */
function makdaMeter(c, pct, ticks, o) {
  const p = Math.max(0, Math.min(100, pct)), T = theme() ?? THEMES.makda;
  const warn = pct >= 75, danger = pct >= 90;
  const tone = danger ? c.error : warn ? c.warning : T.face.lit;
  const W = ROW_W[o.key] ?? 0;
  const wave = USAGE.wave[o.key];
  const flowing = Boolean(!lite() && wave && Date.now() < wave.until);
  const hovered = o.head === o.key;
  let sense = null;
  if (warn) {
    sense = svg(`${ROOT}/icons/sense.svg`).absolute().left(hovered ? -10 : -12).top(hovered ? 1 : -1).w(40).h(22).text_color(tone);
    if (danger) sense = breathe(sense, 0.25, 900);
  }

  // The flowing light: a sine wave wider than the bar, clipped by the filled part.
  let waveEl = null, surge = null;
  if (W > 0 && flowing) {   // only while a change flows: at rest the line is plain, like the memory bar
    const gen = wave?.gen ?? 0, waveW = W + (FLOW_K + 1) * LAMBDA;
    const at = !gen ? -LAMBDA / 2 : wave.armed ? 0 : -FLOW_K * LAMBDA;
    waveEl = div().id(`pp-wave-${o.key}-${gen}`).absolute().top(0).h(6).w(waveW).left(at)
      .child(globalThis.window.paint_path(wavePath(waveW), A(T.face.shine, flowing ? 0.95 : 0.3)).absolute().left(0).top(0).w(waveW).h(6));
    if (gen && !lite()) waveEl = waveEl.transition("left", { duration: FLOW_MS, easing: "ease-out" });
    if (flowing) {
      surge = div().id(`pp-surge-${o.key}-${gen}`).absolute().top(0).h(6).w(56).rounded_full().bg(A("#ffffff", 0.72))
        .left(wave.armed ? (W * p) / 100 : -56).transition("left", { duration: Math.round(FLOW_MS * 0.75), easing: "ease-in-out" });
    }
  }
  const fill = div().absolute().left(0).top(7).h(8).w(`${p}%`).rounded_full().overflow_hidden().border(1).border_color(T.face.ink)
    .child(smoothFill(T.face))
    .child(div().absolute().left(0).right(0).top(0).h(1).bg(A("#ffffff", 0.32)))
    .child(div().absolute().left(0).right(0).bottom(0).h(1).bg(A("#000000", 0.25)))
    .when(Boolean(waveEl), (e) => e.child(waveEl))
    .when(Boolean(surge), (e) => e.child(surge));

  // His head; pointing at it opens the meme bubble above.
  const head = div().id(`pp-head-${o.key}`).relative().cursor_pointer()
    .w(hovered ? T.hw[1] : T.hw[0]).h(hovered ? 24 : 20)
    .on_hover((h, cx) => o.setHead?.(h ? o.key : null, cx))
    .when(Boolean(sense), (e) => e.child(sense))
    .child(image(T.head).absolute().left(0).top(0).size_full());
  let pop = Popup.new(`pp-meme-${o.key}`, head).anchor("bottom_center");
  if (hovered) pop = pop.content(memeBubble(c, pct, tone, o));
  let rider = div().absolute().right(hovered ? -10 : -8).top(hovered ? -1 : 1).child(pop);
  if (flowing && !hovered) rider = rider.loop("top", { from: 2, to: -1, period: 420 });

  return div().id(`pp-meter-${o.key}`).relative().w_full().h(ROW_H)
    .on_size_change((size, cx) => {
      const w = size.width / (Number(settings()?.zoom) || 1);
      if (Math.abs((ROW_W[o.key] ?? 0) - w) > 1) { ROW_W[o.key] = w; cx.notify(); }
    })
    // the silk still to go, and the knot at the limit
    .child(div().absolute().left(0).right(0).top(10).h(2).rounded_full().bg(c.w(0.09)))
    .when(flowing || hovered, (e) => e.child(div().absolute().left(-4).top(3).h(16).w(`${p}%`).rounded_full().bg(A(T.face.glow, flowing ? 0.24 : 0.16))))
    .child(slide(fill, "width"))
    .children(ticks.map((t) => div().absolute().top(6).h(10).w(1).bg(c.w(0.22)).left(`${t}%`)))
    .child(div().absolute().right(-3).top(8).size(6).rounded_full().border(1).border_color(c.w(0.32)).bg(c.raised))
    // his head, riding the tip
    .child(slide(div().absolute().left(0).top(0).h(ROW_H).w(`${p}%`), "width").child(rider));
}

/** A little spider on a thread from the last bar's knot (44 px above the footer row, at its right
 *  edge); it drops down the thread while the card is pointed at. */
function hangingSpider(c, down) {
  const len = down ? 46 : 28;
  return div().absolute().right(-8).top(-44).w(16).h(64)
    .child(slide(div().absolute().left(8).top(0).w(1).bg(c.w(0.24)).h(len), "height", 500))
    .child(slide(div().absolute().left(0).top(len - 3), "top", 500)
      .child(svg(`${ROOT}/icons/spider.svg`).size(16).text_color(A(c.pink, 0.92))));
}

/** Web corners and hover for a card holding the usage (the Session panel's top card). `hover` is
 *  { on, set(on, cx) }: the card's own pointer state. Plain when the switch is off. */
export function makdaCard(c, el, id, hover) {
  if (!makdaOn("usage")) return el;
  const web = (icon, pos) => svg(`${ROOT}/icons/${icon}.svg`).absolute().size(58).text_color(c.w(0.075)).when(true, pos);
  return el.id(id).relative()
    .on_hover((h, cx) => hover?.set(h, cx))
    .child(web("web-corner", (e) => e.top(5).left(5)))
    .child(web("web-corner-br", (e) => e.bottom(5).right(5)));
}

/** One limit: its name and %, a meter, and when it resets. */
function windowRow(c, title, w, when, key, o = {}) {
  const now = Date.now();
  const resetMs = w?.resets_at ? w.resets_at * 1000 : null;
  const passed = resetMs != null && resetMs <= now;
  const pct = w?.used_percentage == null ? null : passed ? null : Math.min(100, Math.round(w.used_percentage));
  const tone = pct == null ? c.fg3 : pct >= 90 ? c.error : pct >= 75 ? c.warning : c.fg2;
  const sub = resetMs == null ? "Reset time not reported"
    : passed ? `Reset at ${when(new Date(resetMs))} · awaiting fresh quota`
    : `Resets in ${left(resetMs - now)} · ${when(new Date(resetMs))}`;
  return v_flex().gap(6)
    .child(h_flex().items_center().gap(8)
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(c.fg2).child(title))
      .child(div().flex_none().font_family(F.mono).text_size(13).font_weight(500).text_color(tone).child(pct == null ? "—" : `${pct}%`)))
    .child(theme() ? makdaMeter(c, pct ?? 0, [75, 90], { ...o, key, title, sub }) : meter(c, pct ?? 0, c.pink, [75, 90])) // Herdr MCU: red bar; the % keeps its warning colour
    .child(div().truncate().text_size(11.5).text_color(c.fg3).child(sub));
}

/** Plan usage without a frame: a small heading with Refresh, the two limits, and when Claude last
 *  reported them. The Session panel puts it in its top card. `onRefresh(event, cx)` re-reads. */
export function usageBody(c, onRefresh, { hover = false, head: headKey = null, seed = 0, setHead = null } = {}) {
  const makda = Boolean(theme());
  const L = USAGE.limits;
  const refresh = iconButton(c, "lens-usage-refresh", "refresh-cw", onRefresh,
    { label: "Refresh usage", size: 22, iconSize: 12 });
  const claudeHead = h_flex().items_center().gap(8)
    .when(makda, (e) => e.child(emblem("session",17)))
    .child(div().flex_1().text_size(12).font_weight(500).text_color(c.fg3).child("Claude Code usage"))
    .child(refresh);
  const head=v_flex().gap(8);
  if(shared("mcu2.codex")){
    head.child(div().font_weight(500).text_size(12).text_color(c.fg2).child("Codex usage"));
    const windows=quota?.windows??[];
    if(!windows.length)head.child(div().text_size(12).text_color(c.fg3).child("Usage unavailable"));
    windows.forEach((w,i)=>{
      const title=w.minutes==null?"Quota window":w.minutes%1440===0?w.minutes/1440+"-day limit":w.minutes%60===0?w.minutes/60+"-hour limit":w.minutes+"-minute limit";
      head.child(windowRow(c,title,{used_percentage:w.used,resets_at:w.reset},d=>d.toLocaleString(),"codex"+i,{}));
    });
  }
  head.child(claudeHead);
  if (!L || (!L.five_hour && !L.seven_day)) {
    return v_flex().gap(4).child(head)
      .child(div().text_size(12.5).line_height(1.5).text_color(c.fg3)
        .child(USAGE.missing || !USAGE.readAt
          ? "Shows after Claude Code's next reply: Claude reports your limits through its status line."
          : "Claude Code reports no plan limits for this login (an API key has none)."));
  }
  return v_flex().gap(12).child(head)
    .when(Boolean(L.five_hour), (e) => e.child(windowRow(c, "5-hour session", L.five_hour, hhmm, "five", { head: headKey, seed, setHead })))
    .when(Boolean(L.seven_day), (e) => e.child(windowRow(c, "Weekly · all models", L.seven_day, dayHhmm, "week", { head: headKey, seed, setHead })))
    .child(USAGE.flash
      ? h_flex().gap(6).items_start().text_size(11).line_height(1.4).text_color(c.fg2)
        .child(div().mt(1).child(ic("refresh-cw", 12, c.fg3)))
        .child(div().flex_1().min_w(0).child(USAGE.flash.text))
      : h_flex().id("lens-usage-age").relative().gap(6).items_center().text_size(11).text_color(c.fg3)
        .when(makdaOn("usage"), (e) => e.child(hangingSpider(c, hover)))
        .tooltip("Claude Code sends these numbers with every reply, from any of its sessions. Use in Claude Desktop or claude.ai shows here after Claude Code's next reply.")
        .child(ic("history", 12, c.fg3))
        .child(div().truncate().child(`Claude Code reported ${since(Date.now() - USAGE.at)}`)));
}

/** Plan usage on its own card (the Session panel when the tab has no agent). */
export function usageCard(c, onRefresh) {
  return v_flex().flex_none().p(14).rounded(16).bg(c.raised).border(1).border_color(c.w(0.07)).child(usageBody(c, onRefresh));
}
