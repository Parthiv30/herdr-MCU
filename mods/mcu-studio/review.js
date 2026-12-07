// Changes mode: review the real uncommitted diff. Figma: modes/ChangesView.tsx.
// Facts come from git; the optional hunk notes come from Claude only when asked, labelled.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { exec, openOverlay, closeOverlay, props, shared, setShared, checking, window, settings } from "herdr";
import { C, A, F, ic, badge, aiBadge, verifiedBadge, button, iconButton, segmented, meter, emptyState, stat, plusMinus, lineRow, highlight, splitPath, skeleton, stop, glass } from "./kit.js";
import { store, refresh, diffOf, poll, REVIEW, reviewOf, setReview, selectedFile, selectFile, FILE_STATUS } from "./store.js";
import { DiffScreen, openDiffZoom } from "./diffview.js";
import { age } from "./perf.js";
import { splitRows } from "./git.js";
import { mode, setMode, showPanel, level } from "./ctx.js";
import * as ai from "./ai.js";


export function toneOf(c, name) {
  return { success: c.success, warning: c.warning, error: c.error, purple: c.purple, cyan: c.cyan, champagne: c.champagne }[name] ?? c.fg3;
}

function tree(files) {
  const root = { name: "", path: "", children: [] };
  for (const f of files) {
    const parts = f.path.split("/");
    let node = root;
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join("/");
      let child = node.children.find((x) => x.name === part && !x.file === (i < parts.length - 1));
      if (!child) { child = { name: part, path, children: [] }; node.children.push(child); }
      if (i === parts.length - 1) child.file = f;
      node = child;
    });
  }
  // Fold single-child folder chains ("src/session" instead of "src" > "session").
  const squash = (n) => {
    n.children.forEach(squash);
    n.children = n.children.map((ch) => {
      let x = ch;
      while (!x.file && x.children.length === 1 && !x.children[0].file) x = { ...x.children[0], name: `${x.name}/${x.children[0].name}` };
      return x;
    });
    n.children.sort((a, b) => Number(!!a.file) - Number(!!b.file) || a.name.localeCompare(b.name));
  };
  squash(root);
  return root.children;
}

export class Review {
  init(_props, cx) {
    if (props()?.reviewMenu) return;
    this.closed = new Set();
    this.full = new Set();
    this.scroll = ScrollHandle.new();
    // Herdr MCU: the diff screen (diffview.js), and the keyboard for it once it's clicked.
    this.screen = new DiffScreen();
    this.fh = cx.focus_handle();
    refresh(cx, 0);
    poll(cx, () => mode() === "review");
  }

  menu() {
    const c = C();
    const { root, path, overlay } = props();
    const now = reviewOf(root, path);
    return glass(c, v_flex().size_full().p(6), { radius: 14, shadow: false })
      .children(Object.entries(REVIEW).map(([k, r]) => {
        const tone = k === "reviewed" ? c.success : k === "question" ? c.cyan : k === "attention" ? c.warning : c.fg3;
        return h_flex().id(`rv-${k}`).h(32).px(8).gap(10).rounded(8).items_center().text_size(13).font_weight(500).text_color(c.fg2).cursor_pointer()
          .hover((s) => s.bg(c.w(0.05)).text_color(c.fg))
          .on_click(() => { setReview(root, path, k); closeOverlay(overlay); })
          .child(ic(r.icon, 14, tone)).child(div().flex_1().child(r.label))
          .when(k === now, (e) => e.child(ic("check", 13, c.secondary)));
      }))
      .child(div().mt(4).pt(8).px(8).pb(4).border_t(1).border_color(c.lineSoft).text_size(11.5).line_height(1.4).text_color(c.fg3)
        .child("Review marks are yours alone. Herdr never approves or commits changes for you."));
  }

  render(cx) {
    if (props()?.reviewMenu) return this.menu();
    const c = C();
    // Hidden behind another mode: skip building the diff (showing it changes the layout, which redraws).
    if (mode() !== "review" && !checking()) return div().size_full().bg(c.bg);
    // A project or folder switch redraws this: notice it now instead of at the next poll.
    if (!checking()) refresh(cx, age(3500));
    const S = store();
    if (!S.data) {
      const why = S.error === "not-a-repo" ? ["Not a git repository", `${S.cwd ?? "This folder"} isn't inside a git repository, so there's nothing to review.`]
        : S.error === "no-folder" ? ["No folder", "Open a terminal in a project to review its changes."]
        : S.error ? ["Couldn't read changes", S.error]
        : ["Reading changes…", "Asking git for the uncommitted changes."];
      return v_flex().size_full().bg(c.bg).items_center().justify_center().child(emptyState(c, ic("git-compare-arrows", 18, c.fg3), why[0], why[1]));
    }
    const d = S.data;
    if (!d.files.length) {
      return v_flex().size_full().bg(c.bg).items_center().justify_center()
        .child(emptyState(c, ic("git-compare-arrows", 18, c.fg3), "No uncommitted changes",
          `Everything in ${d.root.split("/").pop()} matches its last commit${d.branch ? ` on ${d.branch}` : ""}. Changes the agent makes appear here as soon as files change.`,
          button(c, "lens-follow", "secondary", ["Follow activity", ic("arrow-right", 13)], () => setMode("activity"))));
    }
    const sel = d.files.find((f) => f.path === selectedFile(d.root)) ?? d.files[0];
    return v_flex().size_full().bg(c.bg)
      .when(Boolean(this.fh), (e) => e.track_focus(this.fh).on_key_down((ev, cx) => { if (this.screen.key(ev, cx)) cx.stop_propagation(); }))
      .on_mouse_down("left", () => { try { this.fh?.focus(); } catch {} })
      .child(this.overview(c, d))
      .child(h_flex().flex_1().min_h(0).items_start()
        .child(this.fileTree(c, d, sel))
        .child(this.diffPane(c, d, sel, cx)));
  }

  overview(c, d) {
    const reviewed = d.files.filter((f) => reviewOf(d.root, f.path) === "reviewed").length;
    const split = (shared("mcu2.diffView") ?? "split") === "split";
    return h_flex().flex_none().gap(28).px(20).py(12).items_center().border_b(1).border_color(c.lineSoft)
      .child(stat(c, "Files changed", String(d.totals.files)))
      .child(stat(c, "Lines", [div().text_color(c.success).child(`+${d.totals.add}`), div().text_color(c.error).child(`−${d.totals.del}`)]))
      .child(stat(c, "Added", String(d.totals.added)))
      .child(stat(c, "Modified", String(d.totals.modified)))
      .child(stat(c, "Deleted", String(d.totals.deleted)))
      .when(d.totals.renamed > 0, (e) => e.child(stat(c, "Renamed", String(d.totals.renamed))))
      .child(v_flex().gap(4).child(div().text_size(11).font_weight(600).text_color(c.fg3).child("Source")).child(verifiedBadge(c, d.branch ? `git · ${d.branch}` : "git")))
      .child(h_flex().ml_auto().gap(16).items_center()
        .child(v_flex().w(104)
          .child(h_flex().justify_between().items_baseline().text_size(11).font_weight(600).text_color(c.fg3)
            .child("Reviewed").child(div().font_family(F.mono).text_size(12).font_weight(400).text_color(c.fg).child(`${reviewed}/${d.files.length}`)))
          .child(div().mt(6).child(meter(c, (reviewed / d.files.length) * 100, c.success))))
        .child(segmented(c, "lens-diff-view", [{ id: "split", label: "Split" }, { id: "unified", label: "Unified" }], split ? "split" : "unified", (id) => setShared("mcu2.diffView", id), { fill: false }))
        .child(button(c, "lens-diff-full", "secondary", [ic("maximize-2", 13), "Full screen"], () => openDiffZoom())));
  }

  fileTree(c, d, sel) {
    const items = [];
    const walk = (nodes, depth) => {
      for (const n of nodes) {
        if (!n.file) {
          const open = !this.closed.has(n.path);
          items.push(h_flex().id(`dir-${n.path}`).h(28).flex_none().pl(8 + depth * 14).pr(8).gap(6).rounded(8).items_center()
            .text_size(13).text_color(c.fg3).cursor_pointer().hover((s) => s.bg(c.w(0.03)).text_color(c.fg2))
            .on_click((_e, cx) => { open ? this.closed.add(n.path) : this.closed.delete(n.path); cx.notify(); })
            .child(ic(open ? "chevron-down" : "chevron-right", 12)).child(ic(open ? "folder-open" : "folder", 13))
            .child(div().min_w(0).truncate().child(n.name)));
          if (open) walk(n.children, depth + 1);
          continue;
        }
        const f = n.file, st = FILE_STATUS[f.status], rv = reviewOf(d.root, f.path), on = f.path === sel.path;
        const rvTone = rv === "reviewed" ? c.success : rv === "question" ? c.cyan : rv === "attention" ? c.warning : A(c.fg3, 0.4);
        items.push(h_flex().id(`file-${f.path}`).h(28).flex_none().pl(8 + depth * 14 + 18).pr(8).gap(8).rounded(8).items_center()
          .text_size(13).cursor_pointer()
          .when(on, (e) => e.bg(c.w(0.06)).text_color(c.fg))
          .when(!on, (e) => e.text_color(c.fg2).hover((s) => s.bg(c.w(0.03)).text_color(c.fg)))
          .tooltip(f.oldPath ? `Renamed from ${f.oldPath}` : f.path)
          .on_click(() => selectFile(d.root, f.path))
          .child(div().flex_1().min_w(0).truncate().font_weight(500).when(f.status === "deleted", (e) => e.line_through().text_color(c.fg3)).child(n.name))
          .when(f.add > 0 || f.del > 0, (e) => e.child(h_flex().flex_none().gap(4).font_family(F.mono).text_size(10.5)
            .when(f.add > 0, (x) => x.child(div().text_color(A(c.success, 0.9)).child(`+${f.add}`)))
            .when(f.del > 0, (x) => x.child(div().text_color(A(c.error, 0.9)).child(`−${f.del}`)))))
          .child(ic(REVIEW[rv].icon, 13, rvTone))
          .child(div().w(12).text_center().font_family(F.mono).text_size(11).font_weight(600).text_color(toneOf(c, st.tone)).child(st.letter)));
      }
    };
    walk(tree(d.files), 0);
    return v_flex().id("lens-tree").w(260).flex_none().h_full().min_h(0).px(8).py(12).border_r(1).border_color(c.lineSoft).overflow_y_scrollbar()
      .child(div().mb(6).px(8).text_size(11.5).font_weight(600).text_color(c.fg3).child("Changed files"))
      .children(items);
  }

  diffPane(c, d, f, cx) {
    return this.screen.render(c, d, f, cx);
  }
}


/** The full-screen diff viewer (role "diffzoom", a dialog: openDiffZoom in diffview.js). The same
 *  files and diff screen as the Changes view, over the whole window, with the keyboard from the
 *  start; Esc (or its button) closes it. */
export class DiffZoom extends Review {
  init(_props, cx) {
    this.closed = new Set();
    this.screen = new DiffScreen();
    this.fh = cx.focus_handle();
    if (checking()) return;
    refresh(cx, 0);
    poll(cx, () => true);
  }

  render(cx) {
    const c = C();
    const close = () => closeOverlay(props()?.overlay);
    if (!this.focused && !checking()) { this.focused = true; try { this.fh.focus(); } catch {} }
    const S = store(), d = S.data;
    const frame = (kids) => glass(c, v_flex().size_full().overflow_hidden(), { radius: 16 }).bg(c.float)
      .track_focus(this.fh).on_key_down((ev, cx) => { if (this.screen.key(ev, cx)) cx.stop_propagation(); })
      .on_mouse_down("left", () => { try { this.fh.focus(); } catch {} })
      .children(kids);
    const split = (shared("mcu2.diffView") ?? "split") === "split";
    const top = h_flex().h(52).flex_none().px(18).gap(14).items_center().border_b(1).border_color(c.lineSoft)
      .child(ic("git-compare-arrows", 17, c.pink))
      .child(div().text_size(15).font_weight(600).text_color(c.fg).child("Changes"))
      .when(Boolean(d), (e) => e
        .child(div().text_size(12.5).text_color(c.fg3).child(`${d.root.split("/").pop()}${d.branch ? ` · ${d.branch}` : ""}`))
        .child(div().text_size(12).text_color(c.fg2).child(`${d.totals.files} file${d.totals.files === 1 ? "" : "s"}`))
        .child(plusMinus(c, d.totals.add, d.totals.del, 12)))
      .child(div().flex_1())
      .child(segmented(c, "lens-zoom-view", [{ id: "split", label: "Split" }, { id: "unified", label: "Unified" }], split ? "split" : "unified", (id) => setShared("mcu2.diffView", id), { fill: false }))
      .child(iconButton(c, "lens-zoom-close", "x", close, { label: "Close (Esc)", size: 32, iconSize: 16 }));
    const keys = [["↑ ↓", "change"], ["← →", "file"], ["U", "split / unified"], ["E", "expand all"], ["C", "fold change"], ["R", "reviewed"], ["+ −", "text size"], ["Esc", "close"]];
    const hint = h_flex().h(32).flex_none().px(18).gap(16).items_center().border_t(1).border_color(c.lineSoft).text_size(11.5).text_color(c.fg3)
      .children(keys.map(([k, what]) => h_flex().gap(6).items_center()
        .child(div().px(6).h(18).rounded(5).bg(c.w(0.07)).border(1).border_color(c.w(0.1)).font_family(F.mono).text_size(11).text_color(c.fg2).flex().items_center().child(k))
        .child(div().child(what))));
    if (!d || !d.files.length) {
      const why = !d ? (S.error === "not-a-repo" ? "This project isn't a git repository." : S.error ?? "Reading changes…") : "No uncommitted changes.";
      return frame([top, v_flex().flex_1().items_center().justify_center().child(emptyState(c, ic("git-compare-arrows", 18, c.fg3), "Nothing to show", why)), hint]);
    }
    const sel = d.files.find((f) => f.path === selectedFile(d.root)) ?? d.files[0];
    return frame([
      top,
      h_flex().flex_1().min_h(0).items_start().child(this.fileTree(c, d, sel)).child(this.screen.render(c, d, sel, cx, { zoomed: true, onClose: close })),
      hint,
    ]);
  }
}
