// Herdr MCU for Herdr: one mod, one role per layout block (props.role).
// Design source: Figma Make "Redesign Herdr Workspace". See RECIPE.md.

import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { props, checking, shared, setShared, window, nextCommand, notify } from "herdr";
import { applyAppearance } from "./appearance.js";
import { C, restoreCharacterPreset } from "./kit.js";
import { brand, footer, panelHead } from "./chrome.js";
import { modebar } from "./modebar.js";
import { syncBuild, watchRaw, showPanel } from "./ctx.js";
import { Projects } from "./projects.js";
import { Crew } from "./crew.js";
import { Header } from "./header.js";
import { Review, DiffZoom } from "./review.js";
import { Activity } from "./activity.js";
import { Intel } from "./intel.js";
import { GitPanel } from "./gitpanel.js";
import { Footer, MemoryPopup, openMemory } from "./memory.js";
import { Launch, openLaunch } from "./launch.js";
import { detectLowEnd, setLite, lite, skipTick } from "./perf.js";
import { hangState, hangStill, hangTick, bridge, syncBridges, syncOverlay, HangOver } from "./hang.js";
import { MakdaPanel, openMakda, setMakda } from "./makda.js";

import { GodiTakeoff, playEntrance, playPendingEntrance } from "./takeoff.js";
import { DoomEntrance } from "./doom-entrance.js";
import { SpiderEntrance } from "./spider-entrance.js";
import { WorkspaceOptions, openWorkspaceOptions } from "./workspace-options.js";
import { openDiffZoom } from "./diffview.js";
import { Briefing, openBriefing } from "./briefing.js";
import { FrameStrip } from "./frame.js";

const SIMPLE = {
  brand: (v) => brand(v),
  panelhead: () => panelHead(),
  modebar: (v, cx) => { if (!checking()) syncBuild(cx); return modebar(v); },
  bridge: () => bridge(props()?.side),
};

// Roles with their own state (init/render/close), one module each.
const STATEFUL = { briefing: Briefing, footer: Footer, memory: MemoryPopup, makda: MakdaPanel, takeoff: GodiTakeoff, "doom-entrance": DoomEntrance, "spider-entrance": SpiderEntrance, "workspace-options": WorkspaceOptions, hangover: HangOver, diffzoom: DiffZoom, frame: FrameStrip, launch: Launch, projects: Projects, crew: Crew, header: Header, review: Review, activity: Activity, intel: Intel, git: GitPanel };

export default class AgentLens extends View {
  init(_props, cx) {
    this.role = props()?.role ?? (checking() ? "all" : "brand");
    this.parts = {};
    const want = this.role === "all" ? Object.keys(STATEFUL) : [this.role];
    for (const r of want) if (STATEFUL[r]) {
      const part = new STATEFUL[r]();
      part.init?.(props(), cx);
      this.parts[r] = part;
    }
    // Build follows the focused pane (rich view for Claude Code, terminal otherwise). The mode
    // bar's render does this on every change; this slow check is only a safety net.
    if (this.role === "modebar" && !checking()) {
      restoreCharacterPreset();
      applyAppearance();
      // Lite mode (perf.js): look at the hardware once, and take the palette's lite commands.
      cx.spawn(async () => { await detectLowEnd(); });
      cx.spawn(async () => {
        for (;;) {
          const c = await nextCommand();
          // "Git: …" palette commands: show the Git panel and let it run the command.
          const g = /^git-([a-z-]+)$/.exec(c)?.[1];
          if (g) { showPanel("changes"); setShared("mcu2.gitCommand", { what: g, at: Date.now() }); continue; }
          if (c === "briefing") { openBriefing(); continue; }
          if (c === "memory") { openMemory(); continue; }
          if (c === "makda") { openMakda(); continue; }

          if (c === "godi-takeoff") { playEntrance("takeoff"); continue; }
          if (c === "doom-entrance" || c === "spider-entrance") { playEntrance(c); continue; }
          if (c === "workspace-options") { openWorkspaceOptions(); continue; }
          if (c === "diff-zoom") { openDiffZoom(); continue; }
          // "patelpad.makda-off-panels", "patelpad.makda-on-meter", …: what the Makda panel's switches do.
          const mk = /^makda-(on|off)-([a-z0-9-]+)$/.exec(c);
          if (mk) { setMakda(mk[2], mk[1] === "on"); continue; }
          if (c === "launch") { openLaunch(); continue; }
          const m = /^lite-(auto|on|off)$/.exec(c)?.[1];
          if (!m) continue;
          setLite(m);
          notify({ title: "Herdr MCU", body: m === "auto" ? `Lite mode: automatic (${lite() ? "on" : "off"} on this machine)` : `Lite mode ${m}` });
        }
      });
      let tick = 0;
      cx.timer.every(2000, (cx) => { if (window()?.visible !== false && !skipTick(++tick)) syncBuild(cx); });
      // A terminal shown for a picker goes back to the rich view when the picker closes.
      cx.timer.every(1000, (cx) => watchRaw(cx));
      // Herdr MCU: the spider holding the side panels (hang.js). Steps every 50 ms and redraws
      // when what's drawn changed; rests while the window isn't focused or memory is short.
      this.hang = hangState();
      this.hang.still = hangStill();
      // Over Claude Code's text he hangs in an overlay window the mode bar keeps in place.
      cx.timer.every(50, (cx) => {
        if (!window()?.visible) return;
        syncOverlay(this);
        playPendingEntrance();
        if (window()?.active && shared("mcu2.motion")!==false && !shared("mcu2.reduceMotion") && hangTick(this.hang, "bar")) cx.notify();
      });
      cx.timer.every(1000, () => {
        const still = hangStill();
        if (still !== this.hang.still) { this.hang.still = still; this.hang.last = Date.now(); }
        syncBridges();
      });
    }
  }

  get changeCount() {
    return shared("mcu2.changeCount") ?? 0;
  }

  draw(role, cx) {
    if (SIMPLE[role]) return SIMPLE[role](this, cx);
    if (this.parts[role]) return this.parts[role].render(cx);
    return div().p(12).text_color(C().fg3).child(`Unknown Herdr MCU role: ${role}`);
  }

  render(cx) {
    if (this.role === "all") {
      // `herdr-app check`: every role once, so a broken one fails the check.
      return v_flex().size_full().children([...Object.keys(SIMPLE), ...Object.keys(this.parts)].map((r) => div().h(300).w(900).child(this.draw(r, cx))));
    }
    return this.draw(this.role, cx);
  }

  async close(cx) {
    for (const p of Object.values(this.parts)) await p.close?.(cx);
  }
}
