// The context panel: Session (Build), Learn (Understand), Review (Changes), Details (Activity).
// Figma: shell/IntelPanel.tsx, panels/LearnPanel.tsx. Everything shown is read from the agent's
// transcript, git, or Herdr; AI text appears only after the person asks, labelled.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { shared, setShared, run, machines, openOverlay, checking, layout, settings } from "herdr";
import { C, A, F, ic, dot, badge, aiBadge, verifiedBadge, button, iconButton, segmented, sectionTitle, emptyState, meter, dlRow, plusMinus, skeleton, statusOf, agentTile, spinner, fmtK, ago, clock, splitPath, card, VENDOR, codeSample, agentGlyph, statusChip, statTile, lifted, statRow, find, agentTone, art, vGradient } from "./kit.js";
import { mode, setMode, activeContext, level, panelOpen, panelChild } from "./ctx.js";
import { session, refreshSession, pollSession, sessionStamp, REASONS } from "./session.js";
import { store, refresh, diffOf, selectedFile, selectFile, FILE_STATUS, reviewOf } from "./store.js";
import { usedBy, isTest, hash } from "./git.js";
import { eventIcon, dur } from "./activity.js";
import { explainKey, md, qaCard, saveNote } from "./understand.js";
import { toneOf } from "./review.js";
import * as ai from "./ai.js";
import { usageBody, readUsage, refreshUsage, makdaCard, playWave } from "./usage.js";
import { openLaunch } from "./launch.js";
import { openMakda } from "./makda.js";
import { age } from "./perf.js";

/** "9:30 PM": a 12-hour clock (the person asked for it over 24-hour). */
const clock12 = (d) => { const h = d.getHours(); return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };

export class Intel {
  init(_props, cx) {
    this.impact = new Map(); // path -> { loading, usedBy }
    try {
      const saved = JSON.parse(localStorage.getItem("answers") ?? "{}");
      for (const [k, v] of Object.entries(saved)) if (!ai.answer(k)) ai.restore(k, v);
    } catch {}
    refreshSession(cx, 0);
    refresh(cx, 0);
    pollSession(cx, () => ["build", "live", "activity"].includes(mode()) && panelOpen() && panelChild() === "intel", () => this.drawnStamp);
    cx.timer.every(2500, (cx) => this.persist());
    // Running time in the Session card, the plan-usage countdowns, and the usage file (Herdr MCU:
    // a plain file read, every 30 s while the Session view shows; stretched in lite mode / away).
    if (!checking()) cx.spawn(async (cx) => { if (await readUsage(cx)) cx.notify(); });
    let usageTick = 0;
    cx.timer.every(30000, (cx) => {
      const showing = mode() === "build" && panelOpen() && panelChild() === "intel";
      if (!showing) return;
      cx.notify();
      if (++usageTick * 30000 >= age(30000)) { usageTick = 0; cx.spawn(async (cx) => { if (await readUsage(cx)) cx.notify(); }); }
    });
  }

  persist() {
    if (this.savedVersion === ai.version()) return; // nothing answered since the last save
    this.savedVersion = ai.version();
    const keep = {};
    for (const k of ai.keys()) {
      const a = ai.answer(k);
      if (a?.status === "done" && k.startsWith("file:")) keep[k] = { text: a.text, at: a.at };
    }
    const s = JSON.stringify(keep);
    if (s !== this.saved && s.length < 200000) { this.saved = s; localStorage.setItem("answers", s); }
  }

  render(cx) {
    const c = C();
    // Panel hidden or showing Files/Git: nothing to build (showing it changes the layout).
    if ((!panelOpen() || panelChild() !== "intel") && !checking()) return div().size_full();
    this.drawnStamp = sessionStamp();
    const m = mode();
    // Session fits the panel's height with no scrollbar (Recent activity shows only the rows
    // that fit); the other modes scroll.
    if (m !== "understand" && m !== "review" && m !== "activity") {
      return v_flex().id("lens-intel").size_full().overflow_hidden().child(this.sessionPanel(c, cx));
    }
    const body = m === "understand" ? this.learn(c) : m === "review" ? this.review(c, cx) : this.details(c);
    return v_flex().id("lens-intel").size_full().overflow_y_scrollbar().child(body);
  }

  // ── Session ────────────────────────────────────────────────────────────────

  sessionPanel(c, cx) {
    const ctx = activeContext();
    const a = ctx.agent;
    // Every block in this panel is the same quiet card: no bright card, nothing louder than the
    // plan limits, which are what's watched here.
    const box = () => v_flex().flex_none().rounded(16).bg(c.raised).border(1).border_color(c.lineSoft);
    // Herdr MCU: the card with the plan limits is a makda card (usage.js): web corners, and a
    // little spider that drops down while the pointer is over it.
    // Pointing at the card also sends a wave along the bars; pointing at his head opens a meme.
    const hover = {
      on: Boolean(this.cardHover),
      set: (h, cx) => { if (h !== Boolean(this.cardHover)) { this.cardHover = h; if (h) playWave(cx); cx.notify(); } },
    };
    const heads = {
      head: this.headHover?.key ?? null, seed: this.headHover?.seed ?? 0,
      setHead: (k, cx) => {
        if (k === (this.headHover?.key ?? null)) return;
        this.headHover = k ? { key: k, seed: Math.floor(Date.now() / 1000) } : null;
        cx.notify();
      },
    };
    if (!a) {
      return v_flex().size_full().gap(18).p(14)
        .child(makdaCard(c, box().p(14), "lens-usage-card", hover).child(usageBody(c, refreshUsage, { hover: hover.on, ...heads })))
        .child(v_flex().pt(24).child(emptyState(c, ic("web-corner", 30, A(c.pink, 0.75)), "No agent in this tab",
          ctx.pane?.program?.name ? `This tab runs ${ctx.pane.program.name}. Start an agent with + to see its session here.` : "Start an agent with + to see its session here.",
          button(c, "lens-new-agent", "secondary", [ic("plus", 13), "New session"], () => openLaunch(ctx.space?.id)))));
    }
    const S = session();
    const d = S.address === a.address ? S.data : null;
    const st = statusOf(c, a.status);
    const started = d?.started ? new Date(d.started) : null;
    const since = ctx.tab?.working_since;
    const why = !d ? REASONS[S.reason] : null;
    const name = a.program?.name ?? "This agent";
    const pct = d?.context != null && d.contextWindow ? Math.round((d.context / d.contextWindow) * 100) : null;

    // 1. The top card: who (logo, name, model, status), then the plan limits.
    // The logo is also the ModiVerse panel's secret door (the person asked: no button anyone would
    // spot): a click opens it, with no pointer, hover or tooltip to give it away.
    const who = h_flex().gap(10).items_center()
      .child(div().id("lens-agent-logo").size(32).flex_none().rounded_full().bg(c.surface).border(1).border_color(c.w(0.08))
        .on_click(() => openMakda())
        .flex().items_center().justify_center().child(agentGlyph(c, a.program, 16)))
      .child(v_flex().flex_1().min_w(0)
        .child(div().min_w(0).truncate().text_size(14).font_weight(500).text_color(c.fg).child(a.program?.name ?? "Agent"))
        .child(div().id("lens-model").min_w(0).truncate().font_family(F.mono).text_size(11.5).text_color(c.fg3).tooltip("Model")
          .child(d?.model ?? (why ? "Model not reported" : "…"))))
      .child(statusChip(c, st));
    const top = makdaCard(c, box().p(14).gap(14), "lens-top-card", hover)
      .child(who)
      .child(div().h(1).bg(c.w(0.06)))
      .child(usageBody(c, refreshUsage, { hover: hover.on, ...heads }));

    // 2. This session: one row per fact, label on the left, value on the right. Context is one
    // of them, not a headline.
    const working = a.status === "working" && since;
    const row = (icon, label, value, sub = null, { live = false, mono = false, id = null, tip = null } = {}) => {
      let r = h_flex().h(32).px(12).gap(10).items_center()
        .child(live ? h_flex().w(14).flex_none().justify_center().child(dot(c.working, true, 6)) : ic(icon, 14, c.fg3))
        .child(div().flex_none().text_size(12.5).text_color(c.fg3).child(label))
        .child(h_flex().flex_1().min_w(0).justify_end().gap(6).items_center().text_size(12.5)
          .child(div().min_w(0).truncate().text_color(c.fg2).when(mono, (e) => e.font_family(F.mono).text_size(12)).child(value))
          .when(Boolean(sub), (e) => e.child(div().flex_none().text_color(c.fg3).child(sub))));
      if (id && tip) r = r.id(id).tooltip(tip);
      return r;
    };
    const ctxValue = d?.context == null ? (why ? "Not reported" : "—") : pct != null ? `${fmtK(d.context)} · ${pct}%` : `${fmtK(d.context)} tokens`;
    const facts = box().py(4)
      .child(working
        ? row("clock", "Working for", ago(Date.now() - since), "this turn", { live: true })
        : row("clock", "Running", started ? ago(Date.now() - started) : "—", started ? `since ${clock12(started)}` : null))
      .child(row("message-square-text", "Last reply", d?.lastResponse ? `${fmtK(d.lastResponse.output)} tokens` : "—",
        d?.lastResponse ? `· ${ago(Date.now() - new Date(d.lastResponse.at))} ago` : null))
      .child(row("gauge", "Context", ctxValue, null, {
        id: "lens-ctx", tip: pct != null ? `${fmtK(d.context)} of ${fmtK(d.contextWindow)} tokens in ${name}'s context` : `Tokens in ${name}'s context right now (read from its session log)`,
      }))
      .when(Boolean(ctx.branch), (e) => e.child(row("git-branch", "Branch", ctx.branch, null, { mono: true })));
    const ctxSec = v_flex().flex_none()
      .child(sectionTitle(c, "This session"))
      .when(!d, (e) => e.child(div().mt(4).text_size(12.5).line_height(1.5).text_color(c.fg3).child(why ? why[1] : "Reading the session…")))
      .child(facts.mt(8));
    // The task in at most three lines, and the plan around the step in progress (four steps),
    // so the panel never needs a scrollbar.
    const plan = Array.isArray(d?.plan) ? d.plan : [];
    const open = plan.findIndex((p) => p.status !== "completed");
    const now = open < 0 ? plan.length - 1 : open; // all done: the last steps
    const from = Math.max(0, Math.min(now - 1, plan.length - 4));
    const steps = plan.slice(from, from + 4);
    const taskText = d?.title ?? (d?.lastPrompt ? d.lastPrompt : why ? "Not reported by this agent" : "—");
    const task = v_flex().flex_none()
      .child(sectionTitle(c, "Current task", plan.length ? div().text_size(11.5).font_family(F.mono).text_color(c.fg3).child(`${plan.filter((p) => p.status === "completed").length}/${plan.length}`) : null))
      .child(div().mt(2).max_h(60).overflow_hidden().text_size(13).line_height(1.5).text_color(c.fg).child(taskText.length > 150 ? taskText.slice(0, 150).trimEnd() + "…" : taskText))
      .when(steps.length > 0, (e) => e.child(v_flex().mt(8).gap(6).children(steps.map((p) => h_flex().gap(10).items_center().text_size(12.5).line_height(1.4)
        .child(h_flex().w(14).flex_none().justify_center().child(p.status === "completed" ? ic("circle-check", 14, c.success) : p.status === "in_progress" ? spinner(c) : ic("circle", 14, A(c.fg3, 0.6))))
        .child(div().flex_1().min_w(0).truncate().text_color(p.status === "completed" ? c.fg2 : p.status === "in_progress" ? c.fg : c.fg3).child(p.status === "in_progress" ? p.activeForm ?? p.content : p.content))))));
    // As many recent steps as the space left fits (measured: this section takes what remains).
    const ROW = 32;
    const fit = this.actRows ?? 4;
    const recent = fit > 0 ? (d?.events ?? []).filter((e) => e.kind !== "prompt").slice(-fit).reverse() : []; // slice(-0) would be all of them
    const act = v_flex().id("lens-recent").flex_1().min_h(0).overflow_hidden()
      .on_size_change((size, cx) => {
        const n = Math.max(0, Math.floor((size.height / (settings()?.zoom || 1) - 30) / (ROW + 2)));
        if (n !== this.actRows) { this.actRows = n; cx.notify(); }
      })
      .child(sectionTitle(c, "Recent activity", button(c, "lens-all-activity", "ghost", ["View all", ic("arrow-right", 12)], () => setMode("activity"))))
      .child(v_flex().mt(4).gap(2)
        .when(!recent.length && fit > 0, (e) => e.child(div().text_size(13).text_color(c.fg3).child(why ? "Not reported by this agent." : "Nothing yet.")))
        .children(recent.map((e) => h_flex().id(`ra-${e.id}`).h(ROW).flex_none().gap(10).items_center().px(6).rounded(8).cursor_pointer().hover((s) => s.bg(c.w(0.03)))
          .on_click(() => { setShared("mcu2.event", e.id); setMode("activity"); })
          .child(eventIcon(c, e, 22))
          .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(c.fg2).child(e.title))
          .child(div().flex_none().font_family(F.mono).text_size(11).text_color(c.fg3).child(clock(e.time).slice(0, 5))))));
    return v_flex().size_full().gap(18).p(14).child(top).child(ctxSec).child(task).child(act);
  }

  // ── Learn ──────────────────────────────────────────────────────────────────

  learn(c) {
    const tab = shared("mcu2.learnTab") ?? "concepts";
    const notes = shared("mcu2.notes") ?? [];
    const tabs = h_flex().child(segmented(c, "lens-learn-tabs", [{ id: "concepts", label: "Concepts" }, { id: "notes", label: "Notes", count: notes.length }], tab, (id) => setShared("mcu2.learnTab", id)));
    return v_flex().gap(16).p(16).child(tabs).child(tab === "notes" ? this.notes(c, notes) : this.concepts(c));
  }

  concepts(c) {
    const key = explainKey();
    const ex = key ? ai.answer(key) : null;
    const list = ex?.status === "done" ? ex.json?.concepts ?? [] : [];
    const done = shared("mcu2.understood") ?? {};
    const openOne = shared("mcu2.concept");
    if (!list.length) {
      return v_flex().pt(40).child(emptyState(c, ic("graduation-cap", 18, c.fg3), "No concepts yet",
        ex?.status === "loading" ? "Claude is reading the change; its concepts appear here when it finishes." : "Explain the changes in Understand and the programming concepts they use show up here, with an example for each.",
        ex?.status === "loading" ? null : button(c, "lens-go-understand", "warm", [ic("lightbulb", 13), "Go to Understand"], () => setMode("understand"))));
    }
    const n = list.filter((k) => done[k.name]).length;
    return v_flex().gap(12)
      .child(v_flex().relative().overflow_hidden().rounded(12).border(1).border_color(c.lineSoft).bg(c.surface).p(16)
        .child(h_flex().gap(8).items_center().child(ic("graduation-cap", 14, c.fg3)).child(div().text_size(12).font_weight(500).text_color(c.fg2).child("Learning checkpoint")).child(div().text_size(11.5).text_color(c.fg3).child("optional")))
        .child(div().mt(6).text_size(16).font_weight(500).text_color(c.fg).child("What did we just build?"))
        .child(h_flex().mt(10).justify_between().text_size(11.5).text_color(c.fg3).child("Concepts understood").child(div().font_family(F.mono).text_color(c.fg2).child(`${n}/${list.length}`)))
        .child(div().mt(6).child(meter(c, (n / list.length) * 100, c.tertiary)))
        .child(h_flex().mt(10).child(aiBadge(c, "Concepts are AI-generated"))))
      .children(list.map((k, i) => {
        const open = openOne === k.name;
        return v_flex().rounded(10).border(1).border_color(open ? c.line : c.lineSoft).bg(open ? c.surface : A(c.bg, 0))
          .child(h_flex().id(`lc-${i}`).gap(10).items_center().px(12).py(10).cursor_pointer()
            .on_click(() => setShared("mcu2.concept", open ? null : k.name))
            .child(div().id(`lc-done-${i}`).size(16).flex_none().rounded_full().border(1).border_color(done[k.name] ? c.success : c.line).bg(done[k.name] ? A(c.success, 0.15) : A(c.bg, 0))
              .flex().items_center().justify_center().tooltip(done[k.name] ? "Marked as understood" : "Mark as understood")
              .on_click((_e, cx) => { cx.stop_propagation(); setShared("mcu2.understood", { ...done, [k.name]: !done[k.name] }); })
              .when(Boolean(done[k.name]), (x) => x.child(ic("check", 11, c.success))))
            .child(v_flex().flex_1().min_w(0)
              .child(div().text_size(13).font_weight(500).text_color(c.fg).child(k.name ?? ""))
              .when(!open, (x) => x.child(div().truncate().text_size(12).text_color(c.fg3).child(k.short ?? ""))))
            .child(ic(open ? "chevron-down" : "chevron-right", 14, c.fg3)))
          .when(open, (x) => x.child(v_flex().gap(12).px(12).pb(12)
            .child(div().text_size(13).line_height(1.55).text_color(c.fg2).child(k.short ?? ""))
            .when(Boolean(k.inThisCode), (y) => y.child(v_flex().child(div().text_size(11).font_weight(600).text_color(c.fg3).child("In this code")).child(div().mt(2).child(md(c, `lc-in-${i}`, k.inThisCode, 12.5)))))
            .when(Boolean(k.example), (y) => y.child(v_flex().child(div().text_size(11).font_weight(600).text_color(c.fg3).child("Example")).child(div().mt(4).child(codeSample(c, k.example)))))
            .child(h_flex().gap(8)
              .child(button(c, `lc-save-${i}`, "ghost", [ic("bookmark-plus", 12), "Save to notes"], () => saveNote({ title: k.name, body: `${k.short ?? ""}\n\n${k.inThisCode ?? ""}\n\n\`\`\`\n${k.example ?? ""}\n\`\`\``, topic: "Concept" }))))));
      }));
  }

  notes(c, notes) {
    if (!notes.length) {
      return v_flex().pt(40).child(emptyState(c, ic("bookmark-plus", 18, c.fg3), "No saved notes", "Use Save on an explanation, an answer or a concept to keep it here."));
    }
    return v_flex().gap(10).children(notes.map((n, i) => v_flex().rounded(10).border(1).border_color(c.lineSoft).bg(A(c.surface, 0.5)).p(12)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(13).font_weight(500).text_color(c.fg).child(n.title ?? "Note"))
        .child(iconButton(c, `note-del-${i}`, "x", () => setShared("mcu2.notes", notes.filter((x) => x.id !== n.id)), { label: "Delete note", size: 22, iconSize: 12 })))
      .child(div().mt(2).text_size(11).text_color(c.fg3).child(`${n.topic ?? "Note"} · ${new Date(n.at).toLocaleDateString()}`))
      .child(div().mt(8).child(md(c, `note-${n.id}`, (n.body ?? "").slice(0, 3000), 12.5)))));
  }

  // ── Review ─────────────────────────────────────────────────────────────────

  review(c, cx) {
    const S = store();
    const d = S.data;
    if (!d || !d.files.length) {
      return v_flex().pt(64).child(emptyState(c, ic("git-compare-arrows", 18, c.fg3), "Nothing to review", "File explanations and impact appear here once there are uncommitted changes."));
    }
    const f = d.files.find((x) => x.path === selectedFile(d.root)) ?? d.files[0];
    const st = FILE_STATUS[f.status];
    const entry = diffOf(cx, f);
    const contexts = [...new Set((entry?.diff?.hunks ?? []).map((h) => h.context.trim()).filter(Boolean))].slice(0, 8);
    const key = `file:${d.root}:${f.path}:${f.add}:${f.del}:${level()}`;
    const ans = ai.answer(key);
    const j = ans?.status === "done" ? ans.json : null;
    let imp = this.impact.get(f.path);
    if (!imp) {
      imp = { loading: true, usedBy: [] };
      this.impact.set(f.path, imp);
      cx.spawn(async (cx) => { imp.usedBy = await usedBy(d.root, d.on, f.path); imp.loading = false; cx.notify(); });
    }
    const explainBtn = button(c, "lens-explain-file", "warm", [ic("lightbulb", 13), "Explain this change"], (_e, cx) => {
      const text = (entry?.diff?.hunks ?? []).map((h) => `@@ ${h.context}\n` + h.lines.map((l) => l.sign + l.code).join("\n")).join("\n").slice(0, 30000);
      ai.ask(key, { prompt: ai.fileChangePrompt(f.path, text || "(no text diff)", level()), cwd: d.root, on: d.on, json: true }, cx);
    });
    const qs = (shared("mcu2.fileQuestions") ?? []).filter((q) => q.root === d.root && q.path === f.path);
    return v_flex().gap(24).p(16)
      .child(v_flex()
        .child(h_flex().gap(8).items_center().child(badge(c, toneOf(c, st.tone), st.label)).child(plusMinus(c, f.add, f.del)))
        .child(div().mt(8).text_size(16).font_weight(500).text_color(c.fg).child(splitPath(f.path).name))
        .child(div().truncate().font_family(F.mono).text_size(11.5).text_color(c.fg3).child(f.oldPath ? `${f.oldPath} → ${f.path}` : f.path))
        .when(contexts.length > 0, (e) => e.child(h_flex().mt(10).flex_wrap().gap(6).children(contexts.map((x) => div().px(6).rounded(6).bg(c.w(0.045)).font_family(F.mono).text_size(11).line_height(1.8).text_color(c.fg2).max_w(300).truncate().child(x))))))
      .child(!ai.ENABLED ? div() : v_flex()
        .child(sectionTitle(c, "Explain this change", j ? aiBadge(c, "AI explanation") : null))
        .when(!ans, (e) => e.child(v_flex().mt(8).gap(8).child(div().text_size(13).line_height(1.5).text_color(c.fg3).child("Claude reads this file's diff (read-only) and explains why it changed, what the new code does and what to check.")).child(h_flex().child(explainBtn))))
        .when(ans?.status === "loading", (e) => e.child(div().mt(10).child(skeleton(c, 4))))
        .when(ans?.status === "error", (e) => e.child(v_flex().mt(8).gap(8).child(div().text_size(13).text_color(c.error).child(ans.text)).child(h_flex().child(button(c, "lens-file-retry", "secondary", "Try again", (_e, cx) => { ai.forget(key); cx.notify(); })))))
        .when(ans?.status === "done" && !j, (e) => e.child(div().mt(8).child(md(c, `lens-file-raw-${hash(key)}`, ans.text, 13))))
        .when(Boolean(j), (e) => e
          .child(div().mt(6).child(md(c, `lens-file-sum-${hash(key)}`, j.summary, 13)))
          .child(v_flex().mt(12).gap(10).children([["Why it changed", j.why], ["What the new code does", j.what], ["How it affects the app", j.effect]].filter(([, t]) => t).map(([l, t], i) => v_flex()
            .child(div().text_size(11).font_weight(600).text_color(c.fg3).child(l)).child(div().mt(2).child(md(c, `lens-file-${i}-${hash(key)}`, t, 12.5))))))
          .when(Boolean(j.risk), (x) => x.child(v_flex().mt(12).rounded(10).border(1).border_color(A(c.warning, 0.2)).bg(A(c.warning, 0.05)).p(12)
            .child(h_flex().gap(6).items_center().text_size(12).font_weight(600).text_color(c.warning).child(ic("triangle-alert", 13)).child("Worth checking").child(div().ml_auto().child(aiBadge(c, "AI suggestion"))))
            .child(div().mt(6).child(md(c, `lens-file-risk-${hash(key)}`, j.risk, 12.5)))))))
      .child(v_flex()
        .child(sectionTitle(c, "Change impact"))
        .child(v_flex().mt(8).rounded(10).border(1).border_color(c.lineSoft).bg(c.w(0.015)).p(12)
          .child(h_flex().child(verifiedBadge(c, "From git grep")))
          .child(v_flex().mt(10).gap(10).text_size(13)
            .child(v_flex().child(div().text_size(11).font_weight(600).text_color(c.fg3).child(`Files that mention ${splitPath(f.path).name.replace(/\.[^.]+$/, "")}`))
              .when(imp.loading, (x) => x.child(div().mt(4).text_color(c.fg3).child("Searching…")))
              .when(!imp.loading && !imp.usedBy.length, (x) => x.child(div().mt(4).text_color(c.fg3).child("None found")))
              .children(imp.usedBy.filter((p) => !isTest(p)).map((p, i) => {
                const known = d.files.some((x) => x.path === p);
                return div().id(`ub-${i}`).mt(4).truncate().font_family(F.mono).text_size(11.5).text_color(known ? c.cyan : c.fg2)
                  .when(known, (y) => y.cursor_pointer().hover((s) => s.text_color(c.fg)).on_click(() => selectFile(d.root, p)))
                  .child(known ? `${p} ↗` : p);
              })))
            .child(v_flex().child(div().text_size(11).font_weight(600).text_color(c.fg3).child("Tests that mention it"))
              .children(imp.usedBy.filter(isTest).map((p) => h_flex().mt(4).gap(6).items_center().text_color(c.fg2).child(ic("flask-conical", 12, c.fg3)).child(div().truncate().font_family(F.mono).text_size(11.5).child(p))))
              .when(!imp.loading && !imp.usedBy.some(isTest), (x) => x.child(div().mt(4).text_color(c.fg3).child("None found")))))
          .child(div().mt(10).text_size(11).line_height(1.4).text_color(c.fg3).child("A text search for the file's name: a quick map, not a full dependency graph."))));
  }

  // ── Details ────────────────────────────────────────────────────────────────

  details(c) {
    const S = session();
    const evs = S.data?.events ?? [];
    if (!evs.length) {
      const why = REASONS[S.reason];
      return v_flex().pt(64).child(emptyState(c, ic("activity", 18, c.fg3), why?.[0] ?? "No events yet", why?.[1] ?? "Events appear as the agent works."));
    }
    const e = evs.find((x) => x.id === shared("mcu2.event")) ?? evs[evs.length - 1];
    const fileEvents = evs.filter((x) => x.kind === "edit").slice(-30).reverse();
    const kind = { agent: "Agent message", prompt: "Your prompt", read: "Read files", edit: "File change", command: "Command", plan: "Plan update", tool: "Tool" }[e.kind] ?? "Event";
    const status = e.status === "error" ? ["Failed", c.error] : e.status === "running" ? ["In progress", c.cyan] : ["Done", c.success];
    const S2 = store();
    const rel = S2.root && e.detail?.startsWith(S2.root + "/") ? e.detail.slice(S2.root.length + 1) : null;
    const inDiff = rel && S2.data?.files.some((f) => f.path === rel);
    return v_flex().gap(24).p(16)
      .child(card(c, [
        h_flex().gap(12).items_start()
          .child(eventIcon(c, e, 32))
          .child(v_flex().flex_1().min_w(0)
            .child(div().text_size(14).font_weight(500).line_height(1.45).text_color(e.status === "error" ? c.error : c.fg).child(e.title ?? ""))
            .child(div().font_family(F.mono).text_size(11.5).text_color(c.fg3).child(clock(e.time)))),
        v_flex().mt(14).gap(8)
          .child(dlRow(c, "Type", kind))
          .child(dlRow(c, "Status", badge(c, status[1], status[0])))
          .when(e.duration != null, (x) => x.child(dlRow(c, "Duration", div().font_family(F.mono).text_size(12).child(dur(e.duration)))))
          .when(e.exit != null, (x) => x.child(dlRow(c, "Exit code", div().font_family(F.mono).text_size(12).text_color(e.exit === 0 ? c.success : c.error).child(String(e.exit)))))
          .when(Boolean(e.stat), (x) => x.child(dlRow(c, "Lines", plusMinus(c, e.stat.add, e.stat.del, 12))))
          .when(Boolean(e.detail), (x) => x.child(dlRow(c, "Path", div().min_w(0).truncate().font_family(F.mono).text_size(11.5).child(e.detail)))),
      ]).when(Boolean(e.cmd), (x) => x.child(v_flex().mt(14).rounded(10).border(1).border_color(c.lineSoft).bg(c.term).font_family(F.mono).text_size(11.5).line_height(1.65)
          .child(div().px(12).py(6).border_b(1).border_color(c.lineSoft).text_color(c.fg).child(`$ ${(e.cmd ?? "").split("\n")[0]}`))
          .child(v_flex().id("lens-detail-out").px(12).py(8).max_h(260).overflow_y_scrollbar().text_color(c.fg2).children((e.output ?? "").split("\n").slice(0, 60).map((l) => div().whitespace_nowrap().child(l || " "))))))
        .when(Boolean(e.body) && e.kind !== "command", (x) => x.child(div().mt(14).child(md(c, `lens-detail-${e.id}`, (e.body ?? "").slice(0, 4000), 12.5))))
        .when(e.kind === "edit", (x) => x.child(h_flex().mt(14).gap(8)
          .when(Boolean(inDiff), (y) => y.child(button(c, "lens-view-change", "secondary", ["View change", ic("arrow-up-right", 13)], () => { selectFile(S2.root, rel); setMode("review"); }))))))
      .child(v_flex()
        .child(sectionTitle(c, "File events", div().text_size(11.5).text_color(c.fg3).child(`${fileEvents.length} edits`)))
        .child(v_flex().mt(6).gap(2).children(fileEvents.map((x) => h_flex().id(`fe-${x.id}`).gap(10).items_center().px(6).py(6).rounded(8).cursor_pointer()
          .bg(x.id === e.id ? c.w(0.05) : A(c.side, 0)).hover((s) => s.bg(c.w(0.03)))
          .on_click(() => setShared("mcu2.event", x.id))
          .child(eventIcon(c, x, 22))
          .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(c.fg2).child(x.title))
          .when(Boolean(x.stat), (y) => y.child(plusMinus(c, x.stat.add, x.stat.del, 11)))))));
  }
}
