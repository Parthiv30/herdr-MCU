// Workspace mode switcher and the shown agent's status. Figma: shell/Workbench.tsx.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { C, A, F, ic, dot, statusOf, statusChip, underlineTabs, agentGlyph, ago, stop } from "./kit.js";
import { MODES, mode, setMode, activeContext, isBuild, showPanel } from "./ctx.js";
import { syncSummary } from "./gitsync.js";
import { pressure, memUsed } from "./perf.js";
import { openMemory } from "./memory.js";
import { ROW, hanging, hangDrag, hangSized } from "./hang.js";

export function modebar(view) {
  const c = C();
  const now = mode();
  const ctx = activeContext();
  const a = ctx.agent;
  const tab = ctx.tab;
  const st = statusOf(c, a?.status);
  const since = tab?.working_since ?? null;
  const hasChanges = Boolean(view.changeCount);

  // Underline tabs, as in the design's Changes · Editor · Preview row.
  const switcher = underlineTabs(c, "lens-modes", MODES.map((m) => ({
    id: m.id,
    label: m.label,
    tooltip: m.id === "build" ? "Build: the terminal" : m.id === "review" ? "Changes: review the uncommitted diff" : "Activity: what the agent did",
  })), isBuild(now) ? "build" : now, (id) => setMode(id), { height: 48, gap: 24 });

  // Herdr MCU: low on memory, so session logs aren't read. Says why; opens the Memory popup.
  const low = pressure() && h_flex().id("lens-low-mem").h(26).px(10).gap(6).items_center().rounded_full().flex_none().cursor_pointer()
    .bg(A(c.warning, 0.14)).text_size(12).font_weight(500).text_color(c.warning)
    .tooltip(`RAM is ${Math.round(memUsed() * 100)}% used: session details are paused until it's under 75%. Click for what's using it.`)
    .on_mouse_down("left", stop).on_click(() => openMemory())
    .child(ic("memory-stick", 13, c.warning)).child("Low memory · details paused");
  const status = a
    ? h_flex().ml_auto().min_w(0).gap(12).items_center().text_size(12)
      .when(Boolean(low), (e) => e.child(low))
      .child(h_flex().gap(8).items_center().font_weight(500).text_color(c.fg2)
        .child(agentGlyph(c, a.program, 14, c.fg3))
        .child(div().whitespace_nowrap().child(a.program?.name ?? "Agent")))
      .child(h_flex().gap(8).items_center()
        .child(statusChip(c, st))
        .when(a.status === "working" && Boolean(since), (e) => e.child(div().font_family(F.mono).text_size(11.5).text_color(c.fg3).child(ago(Date.now() - since)))))
      .when(Boolean(ctx.branch), (e) => e
        .child(div().h(14).w(1).bg(c.line))
        .child(branchChip(c, ctx.branch)))
    : h_flex().ml_auto().gap(8).items_center().text_size(12).text_color(c.fg3)
      .child(ic("square-terminal", 13, c.fg3))
      .child(ctx.pane?.program?.name ? `${ctx.pane.program.name} · no agent in this tab` : "No agent in this tab")
      .when(Boolean(ctx.branch), (e) => e.child(div().h(14).w(1).bg(c.line)).child(branchChip(c, ctx.branch)));

  // The top of the rounded workbench panel: its own corners follow the panel's.
  const row = h_flex().h(ROW).w_full().flex_none().relative().px(20).gap(16).items_center()
    .rounded_t(16).border_b(1).border_color(c.lineSoft)
    .child(switcher)
    .child(status);
  // Herdr MCU: under the row, the web ring's top (Build only); the spider holding the side
  // panels (hang.js): his strands under the row, him over everything. Without his state
  // (`herdr-app check`) it's just the row.
  const band = null;   // the frame around the terminal is its own blocks now (frame.js)
  const spider = view.hang ? hanging(view) : null;
  const root = v_flex().id("lens-modebar").relative().size_full()
    .on_size_change((size, cx) => { if (view.hang) { hangSized(view.hang, size); cx.notify(); } })
    .when(Boolean(spider), (e) => e.child(spider.web))
    .child(row)
    .when(Boolean(band), (e) => e.child(band))
    .when(Boolean(spider), (e) => e.child(spider.him));
  return view.hang ? hangDrag(root, view) : root;
}

/** The branch and whether it's pushed (↑ to push, ↓ to pull, ✓ pushed). Opens the Git panel. */
function branchChip(c, branch) {
  const s = syncSummary();
  const mine = s && s.branch === branch ? s : null;
  const tip = !mine ? "Open the Git panel" : !mine.remotes ? "No remote: not connected to GitHub"
    : !mine.upstream ? "This branch isn't on GitHub yet" : mine.ahead || mine.behind
      ? `${mine.ahead ? `${mine.ahead} not pushed` : ""}${mine.ahead && mine.behind ? " · " : ""}${mine.behind ? `${mine.behind} to pull` : ""}` : `Everything is pushed to ${mine.upstream}`;
  return h_flex().id("lens-branch-chip").min_w(0).h(24).px(6).gap(6).items_center().rounded(6).cursor_pointer()
    .font_family(F.mono).text_size(11.5).text_color(c.fg3).hover((x) => x.bg(c.w(0.05)).text_color(c.fg2))
    .tooltip(tip).on_mouse_down("left", stop).on_click(() => showPanel("changes"))
    .child(ic("git-branch", 12, c.fg3))
    .child(div().min_w(0).truncate().child(branch))
    .when(Boolean(mine?.ahead), (e) => e.child(div().flex_none().text_color(c.secondary).child(`↑${mine.ahead}`)))
    .when(Boolean(mine?.behind), (e) => e.child(div().flex_none().text_color(c.warning).child(`↓${mine.behind}`)))
    .when(Boolean(mine && mine.upstream && !mine.ahead && !mine.behind), (e) => e.child(ic("cloud-check", 12, c.success)))
    .when(Boolean(mine && mine.remotes && !mine.upstream), (e) => e.child(ic("cloud-upload", 12, c.fg3)));
}
