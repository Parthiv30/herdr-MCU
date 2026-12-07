// Where the person is working now: the shown space and tab, its agent and folder.

import { spaces, panes, agents, layout, run, shared, setShared, hc, window } from "herdr";
import { agentKind, panelOpen as agentPanelOpen } from "./agents.js";
import { find } from "./kit.js";
import { pressure } from "./perf.js";

export function activeContext() {
  const sp = spaces().find((s) => s.active) ?? null;
  const tab = sp?.tabs.find((t) => t.active) ?? null;
  const ps = panes().filter((p) => p.tab === tab?.id);
  const ag = agents();
  const focusedPane = ps.find((p) => p.focused) ?? ps.find((p) => p.terminal) ?? null;
  const agent = ag.find((a) => a.pane === focusedPane?.pane) ?? ag.find((a) => a.tab === tab?.id) ?? null;
  const pane = (agent && ps.find((p) => p.pane === agent.pane)) || focusedPane;
  return {
    space: sp, tab, pane, agent,
    panes: ps, agents: ag, // this tab's panes and every agent, as read once here
    cwd: pane?.cwd || sp?.folder || null,
    on: sp?.machine ?? null,
    branch: pane?.branch ?? sp?.branch ?? null,
  };
}

export const MODES = [
  { id: "build", label: "Build", icon: "square-terminal" },
  { id: "review", label: "Changes", icon: "git-compare-arrows" },
  { id: "activity", label: "Activity", icon: "activity" },
];

export function mode() {
  return find(layout(), "workbench")?.active ?? "build";
}

export const isBuild = (m = mode()) => m === "build" || m === "live";

/** The tab's focused terminal pane (else its first one). */
const focusedTerminal = (ctx) => ctx.panes.find((p) => p.focused && p.terminal) ?? ctx.panes.find((p) => p.terminal) ?? null;

/** What Build shows: always the real terminal, so Claude Code (and every other program) looks
 *  exactly as it does on its own. Herdr MCU dropped Agent Lens's chat-style rich view. */
export function buildChild(_ctx) {
  return "build";
}

// Agents whose real terminal is shown for now: a command opened a picker, dialog or panel there
// (/resume, /model, /config…) that the rich view can't draw. Back to the rich view once it closes.
const RAW = new Map(); // address -> { at, closed, checking, onClose }
export const rawFor = (address) => RAW.has(address);

/** `manual`: you asked for the terminal, so it stays until you choose the rich view again. */
export function showTerminalFor(address, onClose, manual = false) {
  if (!address) return;
  RAW.set(address, { at: Date.now(), closed: 0, checking: false, onClose, manual });
  setShared("mcu2.raw", `${address}+${Date.now()}`); // every view redraws; the mode bar switches Build
}
export function backToRich(address) {
  const st = RAW.get(address);
  if (!RAW.delete(address)) return;
  st.onClose?.();
  setShared("mcu2.raw", `${address}-${Date.now()}`);
}

/** While a terminal is shown for a panel: back to the rich view after its prompt returns. */
export function watchRaw(cx) {
  if (!RAW.size || window()?.visible === false) return;
  for (const [address, st] of RAW) {
    if (st.checking || st.manual) continue;
    st.checking = true;
    cx.spawn(async () => {
      try {
        const a = agents().find((x) => x.address === address);
        if (!a) return backToRich(address); // the agent quit: its terminal stays (Build shows it anyway)
        const r = await hc(["read", address, "--json"]);
        if (r.code !== 0) return backToRich(address);
        if (agentPanelOpen(agentKind(a), JSON.parse(r.stdout).text ?? "")) st.closed = 0;
        else if (++st.closed >= 2 && Date.now() - st.at > 1500) backToRich(address);
      } catch {} finally { st.checking = false; }
    });
  }
}

let switching = null; // { want, at }: a switch already asked for, so redraws don't repeat it

/** Keeps Build on the right child as agents start and stop and focus moves. Called from the
 *  mode bar's render (it redraws on every agent, focus and layout change) and a slow timer. */
export function syncBuild(cx) {
  const now = mode();
  if (!isBuild(now)) return;
  const ctx = activeContext();
  const want = buildChild(ctx);
  if (now === want) { switching = null; return; }
  if (switching?.want === want && Date.now() - switching.at < 1500) return;
  switching = { want, at: Date.now() };
  const pane = focusedTerminal(ctx)?.pane ?? null;
  cx.spawn(async () => {
    run("layout.select", { stack: "workbench", child: want });
    // The real terminal takes the keyboard (the rich view's composer had it).
    if (want === "build" && pane) run("pane.focus", { pane });
  });
}

export function setMode(id) {
  if (!MODES.some((m) => m.id === id)) return;
  const child = id === "build" ? buildChild() : id;
  run("layout.select", { stack: "workbench", child });
  if (child === "build") { const p = focusedTerminal(activeContext()); if (p) run("pane.focus", { pane: p.pane }); }
  setShared("mcu2.mode", id);
}


export const panelOpen = () => {
  const p = find(layout(), "panel");
  return Boolean(p && !p.hidden);
};
export const panelChild = () => find(layout(), "panel-body")?.active ?? "intel";

// Herdr MCU: the hanging spider's right strands cross an 8 px block beside the panel
// (`bridge-r`); it comes and goes with the panel (hang.js syncBridges catches anything else).
export function showPanel(child) {
  if (child) run("layout.select", { stack: "panel-body", child });
  run("layout.show", { id: "panel" });
  run("layout.show", { id: "bridge-r" });
}
export const hidePanel = () => { run("layout.hide", { id: "panel" }); run("layout.hide", { id: "bridge-r" }); };

export const level = () => shared("mcu2.level") ?? "intermediate";
export const setLevel = (l) => setShared("mcu2.level", l);
