// Herdr MCU memory: the sidebar's RAM meter (role "footer"), each tab's memory (read by the
// header), the Memory popup (role "memory") and the low-memory switch (perf.js `pressure()`).
//
// Cost, by design:
// - System RAM: /proc/meminfo through readTextFile (no process), every 5 s (15 s while the window
//   isn't focused). The footer redraws only when the whole-percent figure, swap or pressure moves.
// - Per terminal: `hc get` once per terminal (its shell's pid never changes), then one `ps` every
//   10 s (30 s away) from the header. Sums the shell and everything under it (npm → node, …).
// - The popup runs its own `ps` every 5 s only while it's open.
// Linux only (/proc); elsewhere the meter simply doesn't show.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { shared, exec, hc, readTextFile, terminals, panes, spaces, notify, setShared, openOverlay, closeOverlay, checking, window, props } from "herdr";
import { C, A, F, ic, iconButton, button, meter, glass, stop, makdaOn } from "./kit.js";
import { MEM, memUsed, takeMeminfo, bytes, skipTick, PRESSURE_ON, PRESSURE_OFF } from "./perf.js";
import { footer, narrow } from "./chrome.js";
import { faceBar } from "./usage.js";
import { settled, spideyState, spideyStill, spideyTick, shownFill, followDrag, hanging } from "./spidey.js";
import { flameState, flameTick, flameView, flameFill, fitFooter, stage, meterHero } from "./darindx.js";

// ── Reading ──────────────────────────────────────────────────────────────────

let totalBytes=0;
let sampleTask;
let systemAt=0;
async function sampleHost(){
  if(!totalBytes){
    const ram=await exec("/usr/bin/memory_pressure",["-Q"],{timeout:3000});
    totalBytes=Number(ram.stdout.match(/system has (\d+)/i)?.[1]);
  }
  const stats=await exec("/usr/bin/vm_stat",[],{timeout:3000});
  const page=Number(stats.stdout.match(/page size of (\d+)/)?.[1]);
  if(!page||!totalBytes||stats.code!==0)return false;
  const pages={};
  for(const line of stats.stdout.split("\n")){
    const m=line.match(/^([^:]+):\s*(\d+)\.?$/);
    if(m)pages[m[1]]=Number(m[2]);
  }
  const fields=["Anonymous pages","Pages purgeable","Pages wired down","Pages occupied by compressor"];
  if(fields.some(k=>!Number.isFinite(pages[k])))return false;
  const used=page*(Math.max(0,pages[fields[0]]-pages[fields[1]])+pages[fields[2]]+pages[fields[3]]);
  MEM.total=totalBytes;MEM.avail=Math.max(0,totalBytes-used);MEM.at=Date.now();
  if(Date.now()-systemAt>15000){
    systemAt=Date.now();
    const [swap,pressure]=await Promise.all([exec("/usr/sbin/sysctl",["-n","vm.swapusage"]),exec("/usr/sbin/sysctl",["-n","kern.memorystatus_vm_pressure_level"])]);
    const bytes=(key)=>{const m=swap.stdout.match(new RegExp(key+" = ([0-9.]+)([KMG])"));return m?Number(m[1])*1024**({K:1,M:2,G:3}[m[2]]):null;};
    MEM.swapTotal=bytes("total");MEM.swapFree=bytes("free");
    MEM.pressure=pressure.code===0&&["2","4"].includes(pressure.stdout.trim());
  }
  return true;
}
export async function sampleMem(){
  if(!sampleTask)sampleTask=sampleHost().catch(()=>false).finally(()=>{sampleTask=null;});
  return sampleTask;
}

const PIDS = new Map(); // terminal address -> its shell's pid (0: unknown), fixed for its life
export const TERM = new Map(); // terminal address -> { bytes, top, count }
let termAt = 0;

/** "pid ppid rss(kB) comm" rows → objects (rss in bytes). */
function parsePs(out) {
  const procs = [];
  for (const line of out.split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/.exec(line);
    if (m) procs.push({ pid: +m[1], ppid: +m[2], rss: +m[3] * 1024, comm: m[4].trim() });
  }
  return procs;
}

async function listProcs() {
  const r = await exec("ps", ["-eo", "pid=,ppid=,rss=,comm="], { timeout: 5000 });
  return r.code === 0 ? parsePs(r.stdout) : [];
}

/** Local live terminals, with their shell pids looked up once. */
async function localTerminals() {
  const live = terminals().filter((t) => t.address && !String(t.address).includes("/") && t.state !== "finished");
  const keep = new Set(live.map((t) => t.address));
  for (const a of [...PIDS.keys()]) if (!keep.has(a)) PIDS.delete(a);
  await Promise.all(live.filter((t) => !PIDS.has(t.address)).map(async (t) => {
    try {
      const r = await hc(["get", t.address, "--json"]);
      PIDS.set(t.address, Number(JSON.parse(r.stdout)?.pid) || 0);
    } catch { PIDS.set(t.address, 0); }
  }));
  return live;
}

/** Each terminal's memory: its shell and every process under it. */
function sumTrees(procs) {
  const kids = new Map();
  const byPid = new Map();
  for (const p of procs) {
    byPid.set(p.pid, p);
    if (!kids.has(p.ppid)) kids.set(p.ppid, []);
    kids.get(p.ppid).push(p.pid);
  }
  TERM.clear();
  for (const [address, pid] of PIDS) {
    if (!pid || !byPid.has(pid)) continue;
    let sum = 0, top = null, count = 0;
    const stack = [pid], seen = new Set();
    while (stack.length) {
      const q = stack.pop();
      if (seen.has(q)) continue;
      seen.add(q);
      const p = byPid.get(q);
      if (p) { sum += p.rss; count++; if (q !== pid && (!top || p.rss > top.rss)) top = p; }
      for (const k of kids.get(q) ?? []) stack.push(k);
    }
    TERM.set(address, { bytes: sum, top: top?.comm ?? null, count });
  }
  termAt = Date.now();
}

/** One `ps` for every terminal. Returns the process list (the popup reuses it). */
export async function sampleTerminals() {
  await localTerminals();
  if (!PIDS.size) { TERM.clear(); return []; }
  const procs = await listProcs();
  sumTrees(procs);
  return procs;
}

/** A tab's memory: every terminal pane in it. */
export function tabBytes(tabId, ps = panes()) {
  let sum = 0;
  for (const p of ps) if (p.tab === tabId && p.terminal) sum += TERM.get(p.terminal)?.bytes ?? 0;
  return sum;
}
/** What the header shows, rounded the way it's drawn: redraw only when this changes. */
export function tabMemSig(ps = panes()) {
  const tabs = new Set(ps.map((p) => p.tab));
  return [...tabs].map((t) => `${t}:${tabLabel(tabBytes(t, ps))}`).join("|");
}
/** "1.4G" / "620M"; "" under 100 MB (not worth a badge). */
export function tabLabel(n) {
  if (!(n >= 100 * 2 ** 20)) return "";
  return n >= 2 ** 30 ? `${(n / 2 ** 30).toFixed(1)}G` : `${Math.round(n / 2 ** 20)}M`;
}
export const memTone = (c, n) => (n >= 2 * 2 ** 30 ? c.error : n >= 2 ** 30 ? c.warning : c.fg3);

export const openMemory = () => openOverlay({ mod: "mcu-studio", kind: "popup", width: 400, height: 540, frame: "none", props: { role: "memory" } });

// ── Footer (sidebar): the RAM meter above Machines / Add machine / Settings ──

const memSig = () => `${Math.round(memUsed() * 100)}|${Math.round((MEM.swapTotal - MEM.swapFree) / 2 ** 26)}|${MEM.pressure}`;

export class Footer {
  init(_props, cx) {
    this.shown = "";
    this.sp = spideyState();
    this.fx = flameState();          // ModiVerse: Dr. Darindx's flame or Godi's laser (darindx.js)
    this.sp.still = spideyStill();
    if (checking()) return;
    const go = (cx) => cx.spawn(async (cx) => {
      if (!(await sampleMem())) return;
      if (spideyStill()) this.fx.fill=Math.round(memUsed()*100);
      const sig = memSig();
      if (sig !== this.shown) { this.shown = sig; cx.notify(); }
    });
    go(cx);
    cx.spawn(async cx=>{
      try {
        const r=await exec("/usr/bin/defaults",["read","com.apple.universalaccess","reduceMotion"]);
        const reduced=r.code===0&&/^(1|yes|true)$/i.test(r.stdout.trim());
        if(shared("mcu2.reduceMotion")!==reduced)setShared("mcu2.reduceMotion",reduced);
      } catch {}
    });
    let tick = 0;
    // Not lite-stretched: pressure must be noticed promptly. 15 s while the window isn't focused.
    cx.timer.every(5000, (cx) => {
      tick++;
      // the hanging spider's sway rests while the window isn't focused or memory is short
      fitFooter();                       // the hero's strip: the footer's height follows him
      const still = spideyStill();
      if (still !== this.sp.still) { this.sp.still = still; cx.notify(); }
      if (window()?.visible === false || (window()?.active === false && tick % 3 !== 0)) return;
      go(cx);
    });
  }

  animate(cx){
    if(this.motionTask || !this.sp.size || !MEM.total || !window()?.active || narrow() || spideyStill())return;
    if(!meterHero() && (!makdaOn("meter") || settled(this.sp)))return;
    const step=inner=>{
      if(!window()?.active || !window()?.visible || this.sp.still || narrow() || (!meterHero()&&(!makdaOn("meter")||settled(this.sp)))){
        this.motionTask?.cancel();this.motionTask=null;return;
      }
      if(meterHero()?flameTick(this.fx,this.sp.size):spideyTick(this.sp))inner.notify();
    };
    this.motionTask=cx.timer.every(meterHero()?42:33,step);
  }
  close(){this.motionTask?.cancel();}
  render(cx) {
    this.sp.still=spideyStill();
    if(!makdaOn("meter")||!window()?.active)this.sp.drag=null;
    if(this.sp.still)this.fx.fill=Math.round(memUsed()*100);
    if(!checking())this.animate(cx);
    const c = C();
    const spider = narrow() || !MEM.total || !makdaOn("meter") ? null : hanging(this);
    const darindx = narrow() || !MEM.total || !meterHero() ? null : flameView(this.fx, this.sp.size);
    const root = v_flex().id("lens-footer-root").relative().size_full().min_h(0)
      .on_size_change((size, cx) => { if(this.sp.size?.width!==size.width||this.sp.size?.height!==size.height){this.sp.size=size;cx.notify();} })
      .child(memRow(c, narrow(), darindx ? flameFill(this.fx) : shownFill(this.sp), darindx ? stage() : 0))
      .child(div().flex_1().min_h(0).child(footer(this)))
      .when(Boolean(spider), (e) => e.child(spider))
      .when(Boolean(darindx), (e) => e.child(darindx));
    return followDrag(root, this);
  }
}

function memRow(c, collapsed, fill, stage = 0) {
  if (!MEM.total) return div().px(16).py(8).text_color(c.fg3).child("Memory · awaiting macOS sample");
  const used = memUsed();
  const pct = Math.round(used * 100);
  const tone = used >= 0.9 ? c.error : used >= 0.8 ? c.warning : c.success;
  const swap = MEM.swapTotal - MEM.swapFree;
  const tip = `Estimated RAM ${bytes(MEM.total - MEM.avail)} of ${bytes(MEM.total)} in use${swap > 0 ? ` · swap ${bytes(swap)}` : ""}. Click for what's using it.`;
  if (collapsed) {
    return v_flex().id("lens-mem").h(44).flex_none().items_center().justify_center().gap(2).cursor_pointer()
      .tooltip(tip).on_mouse_down("left", stop).on_click(() => openMemory())
      .child(ic("memory-stick", 16, tone))
      .child(div().text_size(10).font_family(F.mono).text_color(tone).child(`${pct}%`));
  }
  const doom = stage > 0 && makdaOn("darindx.meter");
  const label = h_flex().h(18).gap(8).items_center()
    .child(ic("memory-stick", 14, c.fg3))
    .child(div().text_size(12.5).font_weight(500).text_color(c.fg2).child("Memory"))
    .child(div().ml_auto().font_family(F.mono).text_size(11.5).text_color(tone).child(`${pct}%`));
  return v_flex().id("lens-mem").mx(8).mt(2 + stage).mb(6).px(9).py(7).gap(6).flex_none().rounded(10).cursor_pointer()
    .bg(c.raised).border(1).border_color(c.lineSoft).hover((s) => s.bg(c.selected)).active((s) => s.bg(c.selected))
    .tooltip(tip).on_mouse_down("left", stop).on_click(() => openMemory())
    // Reserve the same room above the track so the beam keeps its anchor and the label stays clear.
    .child(doom ? div().h(18) : label)
    .child(faceBar(c, fill ?? pct, [PRESSURE_ON * 100], !makdaOn("meter") && !meterHero()))
    .when(doom, (e) => e.child(label))
    .child(h_flex().justify_between().gap(8).text_size(11).text_color(c.fg3)
      .child(div().truncate().child(`${bytes(MEM.total - MEM.avail)} of ${bytes(MEM.total)}`))
      .when(swap > 64 * 2 ** 20, (e) => e.child(div().flex_none().child(`swap ${bytes(swap)}`))))
    .when(MEM.pressure, (e) => e.child(div().text_size(11).text_color(c.warning).child("Low memory: rich view paused")));
}

// ── The Memory popup ─────────────────────────────────────────────────────────

export class MemoryPopup {
  init(_props, cx) {
    this.apps = [];
    this.loaded = false;
    this.stopping = new Set();
    if (checking()) return;
    this.load(cx);
    cx.timer.every(5000, (cx) => this.load(cx));
  }

  load(cx) {
    cx.spawn(async (cx) => {
      try {
        await sampleMem();
        const procs = await sampleTerminals();
        const all = procs.length ? procs : await listProcs();
        // Group by program: Chrome is twenty processes, one line here.
        const groups = new Map();
        for (const p of all) {
          const g = groups.get(p.comm) ?? { name: p.comm, bytes: 0, count: 0 };
          g.bytes += p.rss; g.count++;
          groups.set(p.comm, g);
        }
        this.apps = [...groups.values()].sort((a, b) => b.bytes - a.bytes).slice(0, 8);
      } catch {}
      this.loaded = true;
      cx.notify();
    });
  }

  render(_cx) {
    const c = C();
    const used = memUsed();
    const pct = Math.round(used * 100);
    const tone = used >= 0.9 ? c.error : used >= 0.8 ? c.warning : c.success;
    const swap = MEM.swapTotal - MEM.swapFree;
    // Herdr terminals, biggest first, with where they live.
    const ps = panes();
    const spaceOf = new Map();
    for (const sp of spaces()) for (const t of sp.tabs ?? []) spaceOf.set(t.id, sp.name);
    const rows = [...TERM.entries()].map(([address, v]) => {
      const pane = ps.find((p) => p.terminal === address);
      // What it is ("npm exec quasar dev"), and where (its space). Agents get no Stop: Ctrl+C
      // would interrupt their turn, and twice would quit them.
      const title = pane?.name || pane?.title || pane?.program?.name || address;
      return { address, ...v, title, space: pane ? spaceOf.get(pane.tab) ?? null : null, agent: Boolean(pane?.program?.agent) };
    }).filter((r) => r.bytes > 0).sort((a, b) => b.bytes - a.bytes);
    const section = (title, sub) => h_flex().mt(14).mb(6).items_center().justify_between()
      .child(div().text_size(11).font_weight(600).text_color(c.fg3).child(title))
      .when(Boolean(sub), (e) => e.child(div().text_size(11).text_color(c.fg3).child(sub)));
    const line = (id, name, detail, n, trailing = null) => h_flex().id(id).flex_none().min_h(32).py(4).px(8).gap(10).items_center().rounded(8).hover((s) => s.bg(c.w(0.04)))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(12.5).text_color(c.fg).child(name))
        .when(Boolean(detail), (e) => e.child(div().truncate().text_size(10.5).text_color(c.fg3).child(detail))))
      .child(div().flex_none().font_family(F.mono).text_size(11.5).text_color(memTone(c, n)).child(bytes(n)))
      .when(Boolean(trailing), (e) => e.child(trailing));

    const body = v_flex().size_full().p(14).id("lens-mem-pop").overflow_y_scroll()
      .child(h_flex().items_center().gap(8)
        .child(ic("memory-stick", 15, c.fg2))
        .child(div().text_size(14).font_weight(600).text_color(c.fg).child("Memory"))
        .child(div().ml_auto().child(iconButton(c, "lens-mem-close", "x", () => closeOverlay(props()?.overlay), { label: "Close", size: 24, iconSize: 13 }))))
      .when(Boolean(MEM.total), (e) => e
        .child(h_flex().mt(10).items_end().gap(8)
          .child(div().text_size(26).font_weight(600).line_height(1).text_color(tone).child(`${pct}%`))
          .child(div().pb(2).text_size(12).text_color(c.fg2).child(`${bytes(MEM.total - MEM.avail)} of ${bytes(MEM.total)} in use`)))
        .child(div().mt(8).child(meter(c, pct, c.pink, [PRESSURE_ON * 100])))
        .child(div().mt(6).text_size(11).text_color(c.fg3).child(MEM.swapTotal==null?"Swap unavailable":`Swap ${bytes(swap)} of ${bytes(MEM.swapTotal)}`)))
      .child(button(c,"memory-details","secondary","Details and processes",()=>openOverlay({mod:"mcu-command",kind:"dialog",width:570,height:615,props:{part:"memory"}})))
      .child(section("IN HERDR", "Resident memory"))
      .children(rows.slice(0,8).map(r=>line("mem-"+r.address,r.title,[r.space,r.top].filter(Boolean).join(" · "),r.bytes)))
      .child(section("WHOLE COMPUTER", "by program"))
      .children(this.apps.map((g) => line(`lens-mem-a-${g.name}`, g.name, g.count > 1 ? `${g.count} processes` : null, g.bytes)))
      .child(div().mt(12).text_size(11).line_height(1.5).text_color(c.fg3)
        .child("Figures are resident memory (RSS); programs that share memory are counted in each, so totals can run high."));
    // Opaque: a list of figures has to read cleanly over whatever is behind it.
    return glass(c, v_flex().size_full().overflow_hidden(), { radius: 14 }).bg(c.float).child(body);
  }
}
