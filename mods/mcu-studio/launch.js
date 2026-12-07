// Herdr MCU: start or resume Claude Code in the project's own folder (role "launch", a popup).
//
// Why: Herdr's "+" starts an agent where the space's new terminals start. A project whose first
// terminal was opened in ~ (and then `npm run dev` went into a subfolder) starts there: in the home
// folder. Claude Code keeps sessions per exact folder, so /resume there finds none. This menu works
// out the project's root (the git repository its terminals are in), starts Claude there, and lists
// that folder's past sessions to resume. A session already open in a terminal shows "Open" instead:
// resuming it a second time would have two Claudes writing the same log.
//
// Cost: runs only while the menu is open: one `git rev-parse` per folder, one `sh` that lists the
// 15 newest logs (reading the last 300 KB of each for its title), and `hc get` for Claude terminals.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, hc, spaces, panes, agents, run, openOverlay, closeOverlay, props, checking, home, pickFolder } from "herdr";
import { C, A, F, ic, iconButton, glass, stop, agentGlyph, ago } from "./kit.js";
import { bytes } from "./perf.js";

const ROOTS = new Map(); // space id -> { root, at }
const SAFE_GIT = ["-c", "core.fsmonitor=false", "--no-optional-locks"];

/** The project folder of a space: the git repository most of its terminals are in (never ~ or /). */
export async function projectRoot(space) {
  if (!space) return null;
  const memo = ROOTS.get(space.id);
  if (memo && Date.now() - memo.at < 60000) return memo.root;
  const h = home();
  const tabIds = new Set((space.tabs ?? []).map((t) => t.id));
  const cands = [...new Set([...panes().filter((p) => tabIds.has(p.tab) && p.cwd).map((p) => p.cwd), space.folder].filter(Boolean))];
  let root = null;
  if (cands.length) {
    try {
      // One line per folder (empty when it isn't in a repository), in order.
      const r = await exec("sh", ["-c", 'for d; do git -c core.fsmonitor=false --no-optional-locks -C "$d" rev-parse --show-toplevel 2>/dev/null || echo; done', "sh", ...cands],
        { on: space.machine ?? null, timeout: 8000 });
      const count = new Map();
      for (const t of r.stdout.split("\n").map((x) => x.trim())) if (t && t !== h && t !== "/") count.set(t, (count.get(t) ?? 0) + 1);
      root = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    } catch {}
  }
  root ??= cands.find((d) => d !== h && d !== "/") ?? space.folder ?? h;
  ROOTS.set(space.id, { root, at: Date.now() });
  return root;
}

/** Claude Code's folder for a working directory's sessions (as agentlog.js finds them). */
const sessionDir = (root) => `${home()}/.claude/projects/${root.replace(/[^A-Za-z0-9]/g, "-")}`;

// The 15 newest session logs in $1: "path \t mtime size \t last title/prompt lines (\036-joined)".
// Then "--" and the sessions running now (Claude Code's own registry, live pids only).
const LIST = [
  'd=$1',
  'if [ -d "$d" ]; then ls -t "$d"/*.jsonl 2>/dev/null | head -n 15 | while IFS= read -r f; do',
  '  s=$(stat -c "%Y %s" "$f" 2>/dev/null || stat -f "%m %z" "$f")',
  '  t=$(tail -c 300000 "$f" | grep -a -E \'^\\{"type":"(ai-title|last-prompt)"\' | tail -n 2 | tr "\\n" "\\036")',
  '  printf "%s\\t%s\\t%s\\n" "$f" "$s" "$t"',
  'done; fi',
  'echo --',
  'for f in "$HOME"/.claude/sessions/*.json; do [ -f "$f" ] || continue; p=${f##*/}; p=${p%.json}; kill -0 "$p" 2>/dev/null && { tr -d "\\n" < "$f"; echo; }; done',
  'exit 0',
].join("\n");

export const openLaunch = (spaceId) => openOverlay({ mod: "mcu-studio", kind: "popup", width: 420, height: 560, frame: "none", props: { role: "launch", space: spaceId ?? spaces().find((s) => s.active)?.id ?? null } });

export class Launch {
  init(_props, cx) {
    this.root = null;
    this.sessions = null; // [{ id, title, prompt, at, size, running: address | true | null }]
    this.error = null;
    this.custom = false; // a folder the person picked
    if (checking()) return;
    this.load(cx);
  }

  space() {
    const id = props()?.space;
    return spaces().find((s) => s.id === id) ?? spaces().find((s) => s.active) ?? null;
  }

  load(cx, root = null) {
    cx.spawn(async (cx) => {
      const sp = this.space();
      try {
        this.root = root ?? (await projectRoot(sp));
        cx.notify();
        const on = sp?.machine ?? null;
        const r = await exec("sh", ["-c", LIST, "sh", sessionDir(this.root)], { on, timeout: 15000 });
        const [list, live = ""] = r.stdout.split("\n--\n");
        // Running sessions: id -> pid, then pid -> the Claude terminal showing it.
        const runningPid = new Map();
        for (const line of live.split("\n")) {
          try { const j = JSON.parse(line); if (j?.sessionId) runningPid.set(j.sessionId, Number(j.pid)); } catch {}
        }
        const pidToAddress = new Map();
        if (runningPid.size) {
          const claude = agents().filter((a) => a.program?.key === "claude" || /claude/i.test(a.app ?? ""));
          await Promise.all(claude.map(async (a) => {
            try { const g = JSON.parse((await hc(["get", a.address, "--json"])).stdout); if (g?.foreground?.pid) pidToAddress.set(Number(g.foreground.pid), a.address); } catch {}
          }));
        }
        this.sessions = list.split("\n").filter((l) => l.includes("\t")).map((l) => {
          const [file, st = "", meta = ""] = l.split("\t");
          const id = file.split("/").pop().replace(/\.jsonl$/, "");
          const [mtime, size] = st.trim().split(/\s+/).map(Number);
          let title = null, prompt = null;
          for (const m of meta.split("\x1e")) {
            try { const j = JSON.parse(m); if (j.type === "ai-title") title = j.aiTitle ?? title; else if (j.type === "last-prompt") prompt = j.lastPrompt ?? prompt; } catch {}
          }
          const pid = runningPid.get(id);
          return { id, title, prompt, at: (mtime || 0) * 1000, size: size || 0, running: pid ? pidToAddress.get(pid) ?? true : null };
        });
        this.error = null;
      } catch (e) {
        this.error = String(e?.message ?? e).slice(0, 200);
        this.sessions = this.sessions ?? [];
      }
      cx.notify();
    });
  }

  start(argv) {
    const sp = this.space();
    if (!sp || !this.root) return;
    // Named after the program, so the tab follows Claude's live title as Herdr's own menu does.
    run("tab.new", { space: sp.id, folder: this.root, argv, name: "Claude Code" });
    closeOverlay(props()?.overlay);
  }

  render(_cx) {
    const c = C();
    const sp = this.space();
    const h = home();
    const short = (p) => (p && h && p.startsWith(h) ? `~${p.slice(h.length)}` : p ?? "");
    const name = this.root ? this.root.split("/").filter(Boolean).pop() ?? this.root : "…";
    const row = (id, icon, title, sub, onClick, trailing = null) => h_flex().id(id).flex_none().min_h(40).py(5).px(10).gap(10).items_center().rounded(10).cursor_pointer()
      .hover((s) => s.bg(c.w(0.05))).active((s) => s.bg(c.w(0.08)))
      .on_mouse_down("left", stop).on_click(onClick)
      .child(h_flex().w(22).flex_none().justify_center().child(icon))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(13).font_weight(500).text_color(c.fg).child(title))
        .when(Boolean(sub), (e) => e.child(div().truncate().text_size(11.5).text_color(c.fg3).child(sub))))
      .when(Boolean(trailing), (e) => e.child(trailing));
    const claudeIcon = agentGlyph(c, { key: "claude", icon: "icons/claude.svg" }, 16);
    const list = this.sessions;
    const body = v_flex().size_full().p(8).id("lens-launch").overflow_y_scroll()
      .child(h_flex().px(10).pt(6).pb(8).gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(12).font_weight(600).text_color(c.fg2).child(sp ? `New in ${sp.name}` : "New"))
        .child(iconButton(c, "lens-launch-close", "x", () => closeOverlay(props()?.overlay), { label: "Close", size: 24, iconSize: 13 })))
      // Where Claude will start, and a way to choose another folder.
      .child(h_flex().mx(10).mb(8).px(10).py(7).gap(8).items_center().rounded(10).bg(c.w(0.03)).border(1).border_color(c.w(0.06))
        .child(ic("folder", 14, c.fg3))
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().text_size(12.5).text_color(c.fg).child(name))
          .child(div().truncate().font_family(F.mono).text_size(11).text_color(c.fg3).child(short(this.root) || "Finding the project folder…")))
        .child(h_flex().id("lens-launch-pick").flex_none().h(26).px(8).items_center().rounded(8).text_size(12).text_color(c.fg2).cursor_pointer()
          .hover((s) => s.bg(c.w(0.06)).text_color(c.fg)).tooltip("Start in another folder")
          .on_mouse_down("left", stop).on_click((_e, cx) => cx.spawn(async (cx) => {
            const f = await pickFolder({ prompt: "Start Claude Code in" });
            if (f) { this.custom = true; this.sessions = null; this.load(cx, f); }
          })).child("Change")))
      .child(row("lens-launch-new", claudeIcon, "New Claude session", `Starts in ${name}`, () => this.start(["claude"])))
      .child(row("lens-launch-pickr", ic("history", 15, c.fg3), "Resume with Claude's own list", "claude --resume, in this folder", () => this.start(["claude", "--resume"])))
      .child(h_flex().px(10).pt(12).pb(4).items_center()
        .child(div().flex_1().text_size(11).font_weight(600).text_color(c.fg3).child(`RECENT SESSIONS HERE${list ? ` (${list.length}${list.length === 15 ? "+" : ""})` : ""}`))
        .child(iconButton(c, "lens-launch-reload", "refresh-cw", (_e, cx) => { this.sessions = null; ROOTS.delete(sp?.id); this.load(cx, this.custom ? this.root : null); cx.notify(); }, { label: "Look again", size: 22, iconSize: 12 })))
      .when(!list, (e) => e.child(div().px(10).py(6).text_size(12).text_color(c.fg3).child("Reading…")))
      .when(Boolean(list) && !list.length, (e) => e.child(div().px(10).py(6).text_size(12).line_height(1.5).text_color(c.fg3)
        .child(this.error ? `Couldn't list sessions: ${this.error}` : "No Claude sessions saved for this folder yet.")))
      .children((list ?? []).map((s) => {
        const title = s.title || (s.prompt ? s.prompt.replace(/\s+/g, " ").slice(0, 80) : "Untitled session");
        const sub = [s.at ? `${ago(Date.now() - s.at)} ago` : null, s.size ? bytes(s.size) : null, s.running ? "open now" : null].filter(Boolean).join(" · ");
        if (s.running) {
          return row(`lens-launch-s-${s.id}`, ic("circle-check", 15, c.success), title, sub,
            () => { if (typeof s.running === "string") run("agent.focus", { terminal: s.running }); closeOverlay(props()?.overlay); },
            div().flex_none().px(8).h(22).flex().items_center().rounded(6).bg(A(c.success, 0.14)).text_size(11.5).text_color(c.success).child(typeof s.running === "string" ? "Open" : "Running"));
        }
        return row(`lens-launch-s-${s.id}`, ic("message-square-text", 15, c.fg3), title, sub, () => this.start(["claude", "--resume", s.id]));
      }))
      .child(div().mx(10).my(8).h(1).flex_none().bg(c.lineSoft))
      .child(row("lens-launch-term", ic("square-terminal", 15, c.fg3), "Terminal", `In ${name}`, () => {
        if (sp && this.root) run("tab.new", { space: sp.id, folder: this.root });
        closeOverlay(props()?.overlay);
      }))
      .child(row("lens-launch-more", ic("plus", 15, c.fg3), "More…", "Other agents, new space, worktrees", () => {
        closeOverlay(props()?.overlay);
        openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 });
      }));
    return glass(c, v_flex().size_full().overflow_hidden(), { radius: 14 }).bg(c.float).child(body);
  }
}
