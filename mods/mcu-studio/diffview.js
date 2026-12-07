// Herdr MCU: the diff screen, shared by the Changes view (review.js, `Review`) and its full-screen
// viewer (`DiffZoom`, a dialog). The person asked for a proper, interactive side-by-side diff with
// the changes highlighted in real colors, and a way to see it full screen.
//
// - Side by side (or unified): removed lines red on the left, added green on the right, a colored
//   bar on each changed line, gutters a step stronger; where one side has no line, the cell is
//   striped. Inside a replaced line, the words that changed are marked (`wordRanges`); a line
//   that changed almost entirely is just tinted. Code colors come from the theme (`runsOf`).
// - Every change has its own header ("Change 2 of 5", the hunk's range and function, +/−): click
//   it to fold the change away or open it again; click a change to make it the current one (it's
//   outlined in the accent color). Lines light up under the pointer.
// - Unchanged stretches fold into "N unchanged lines" rows; clicking one opens it (the whole-file
//   diff is loaded once, `wholeDiffOf`). "Expand all" opens every one.
// - The file bar: ‹ › files, ↑ i / N ↓ changes (the change goes to the top), Expand all, text
//   size, review mark, open in its app, full screen. A change map down the right edge jumps too.
// - Keys (once the diff has the keyboard: click it, or the full-screen viewer has it at once):
//   ↑ ↓ / k j changes, ← → / p n files, U split/unified, E expand all, C fold the current change,
//   R mark reviewed, + − text size, Esc closes the full-screen viewer.
// - Only what's on screen is drawn (a virtual list), so a long diff scrolls smoothly; each side
//   of a change scrolls sideways for long lines.
// Reads only (git diff, through store.js); nothing here stages, writes or pushes anything.

import { div, image, PathBuilder } from "gpui-kit";
import { h_flex, v_flex, v_virtual_list, Scrollbar, VirtualListScrollHandle } from "gpui-base";
import { exec, openOverlay, shared, setShared, settings, window } from "herdr";
import { A, F, ic, badge, button, iconButton, plusMinus, skeleton, splitPath } from "./kit.js";
import { splitRows } from "./git.js";
import { diffOf, wholeDiffOf, REVIEW, reviewOf, setReview, selectFile, FILE_STATUS } from "./store.js";

const HEAD_H = 34;             // a change's header
const GAP_H = 30;              // a folded "N unchanged lines" row
const SPACE = 12;              // between changes
const CTX = 3;                 // unchanged lines kept around a change
const FOLD_MIN = 4;            // fewer hidden lines than this aren't worth a fold
const GUT_W = 58;              // a side's gutter: change bar, line number, sign
const MAX_CHARS = 600;         // longer lines are cut here (still colored up to it)
const STRIPES_W = 1800;        // the striped filler is drawn this wide and clipped

const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const diffFont = () => clampN(Number(shared("mcu2.diffFont")) || 12.5, 11, 15.5);
const rowHOf = (font) => Math.round(font * 1.6 + 1);
const zoom = () => Number(settings()?.zoom) || 1;

export const openDiffZoom = () => openOverlay({
  mod: "mcu-studio", kind: "dialog", width: 0.97, height: 0.95, frame: "none", props: { role: "diffzoom" },
});

/** The diff palette, from the theme: tints for whole lines, stronger ones for changed words. */
export function palette(c) {
  return {
    delRow: A(c.error, 0.15), delHover: A(c.error, 0.24), delGut: A(c.error, 0.26), delWord: A(c.error, 0.5), delNum: c.error, delBar: c.error,
    addRow: A(c.success, 0.13), addHover: A(c.success, 0.22), addGut: A(c.success, 0.24), addWord: A(c.success, 0.44), addNum: c.success, addBar: c.success,
    ctxHover: c.w(0.045), filler: c.w(0.018), stripe: c.w(0.055), num: A(c.fg3, 0.7),
    kw: c.t.ansi12 ?? c.purple, str: c.champagne, num_: c.t.ansi9 ?? c.warning, fn: c.info, type: c.t.ansi14 ?? c.cyan,
    cm: c.fg3, punct: A(c.fg2, 0.92), id: A(c.fg, 0.94), fg: c.fg, hi: "#ffffff",
  };
}

const toneOf = (c, name) => ({ success: c.success, warning: c.warning, error: c.error, purple: c.purple, cyan: c.cyan }[name] ?? c.fg3);

// ── Code colors ───────────────────────────────────────────────────────────────────────────

const KEYWORDS = new Set(["export", "import", "from", "class", "private", "public", "protected", "readonly", "async", "await", "const", "let", "var", "return", "new", "constructor", "function", "if", "else", "elif", "type", "interface", "extends", "implements", "try", "catch", "except", "finally", "throw", "raise", "for", "while", "do", "switch", "case", "break", "continue", "default", "def", "fn", "pub", "use", "mod", "impl", "struct", "enum", "match", "self", "this", "super", "static", "yield", "in", "of", "as", "with", "lambda", "package", "func", "go", "defer", "true", "false", "null", "undefined", "None", "True", "False", "nil", "void", "int", "long", "double", "float", "boolean", "char", "final", "abstract", "synchronized", "select", "where", "and", "or", "not", "is", "typeof", "instanceof", "delete", "get", "set", "template", "script", "style"]);
// Line comments (//, #), one-line block comments (/* */, <!-- -->), strings, numbers,
// identifiers, whitespace, punctuation.
const SYN = /(\/\/.*$|#(?![\w{[]).*$|\/\*.*?\*\/|<!--.*?-->)|('(?:[^'\\]|\\.)*'?|"(?:[^"\\]|\\.)*"?|`[^`]*`?)|(\b\d[\d_.xXa-fA-F]*\b)|([A-Za-z_$][\w$-]*)|(\s+)|([^\sA-Za-z_$\d'"`]+)/g;
const CALL = /\s*\(/y;
const RUNS = new Map();
const RUNS_MAX = 8000;

/** A line as colored runs: [text, colorKey, italic]. Cached: diffs redraw often. */
function runsOf(line) {
  const hit = RUNS.get(line);
  if (hit) return hit;
  const runs = [];
  let m;
  SYN.lastIndex = 0;
  while ((m = SYN.exec(line))) {
    if (!m[0]) { SYN.lastIndex++; continue; }
    const [tok, comment, str, num, ident, ws] = m;
    let key = "punct";
    if (ws) key = runs.length ? runs[runs.length - 1][1] : "id";
    else if (comment) key = "cm";
    else if (str) key = "str";
    else if (num) key = "num_";
    else if (ident) {
      CALL.lastIndex = SYN.lastIndex;
      key = KEYWORDS.has(ident) ? "kw" : CALL.test(line) ? "fn" : /^[A-Z]/.test(ident) ? "type" : "id";
    }
    const last = runs[runs.length - 1];
    if (last && last[1] === key) last[0] += tok;
    else runs.push([tok, key, key === "cm"]);
  }
  RUNS.set(line, runs);
  if (RUNS.size > RUNS_MAX) RUNS.delete(RUNS.keys().next().value);
  return runs;
}

// ── Changed words ─────────────────────────────────────────────────────────────────────────

const WTOK = /\w+|\s+|[^\w\s]/g;
const WORDS = new Map();
const WORDS_MAX = 4000;

/** Which characters changed between an old line and the new line that replaced it: [[from, to]]
 *  ranges for each side, from a token LCS. Null when they're too different to say (the whole
 *  line is the change then). */
export function wordRanges(a, b) {
  const key = a + "\u0001" + b;
  if (WORDS.has(key)) return WORDS.get(key);
  let res = null;
  const ta = a.match(WTOK) ?? [], tb = b.match(WTOK) ?? [];
  const n = ta.length, m = tb.length;
  if (n && m && n * m <= 60000) {
    const W = m + 1, dp = new Uint16Array((n + 1) * W);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i * W + j] = ta[i] === tb[j] ? dp[(i + 1) * W + j + 1] + 1 : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
      }
    }
    const ka = new Uint8Array(n), kb = new Uint8Array(m);
    for (let i = 0, j = 0; i < n && j < m; ) {
      if (ta[i] === tb[j]) { ka[i] = 1; kb[j] = 1; i++; j++; }
      else if (dp[(i + 1) * W + j] >= dp[i * W + j + 1]) i++;
      else j++;
    }
    let same = 0;
    ta.forEach((t, i) => { if (ka[i] && t.trim()) same += t.length; });
    const longest = Math.max(a.replace(/\s/g, "").length, b.replace(/\s/g, "").length, 1);
    if (same / longest >= 0.3) res = { a: spans(ta, ka), b: spans(tb, kb) };
  }
  WORDS.set(key, res);
  if (WORDS.size > WORDS_MAX) WORDS.delete(WORDS.keys().next().value);
  return res;
}

/** The changed tokens' character ranges, joined across the whitespace between them. */
function spans(toks, kept) {
  const text = toks.join(""), out = [];
  let pos = 0;
  toks.forEach((t, i) => {
    const end = pos + t.length;
    if (!kept[i] && t.trim()) {
      const last = out[out.length - 1];
      if (last && !text.slice(last[1], pos).trim()) last[1] = end;
      else out.push([pos, end]);
    }
    pos = end;
  });
  return out;
}

/** Runs cut where changed ranges begin and end: [text, colorKey, italic, changed]. */
function segments(runs, ranges) {
  if (!ranges?.length) return runs.map(([t, k, it]) => [t, k, it, false]);
  const out = [];
  let pos = 0, ri = 0;
  for (const [t, k, it] of runs) {
    let s = 0;
    while (s < t.length) {
      const abs = pos + s;
      while (ri < ranges.length && ranges[ri][1] <= abs) ri++;
      const r = ranges[ri];
      let end, hl;
      if (r && r[0] <= abs) { end = Math.min(t.length, r[1] - pos); hl = true; }
      else { end = r ? Math.min(t.length, r[0] - pos) : t.length; hl = false; }
      out.push([t.slice(s, end), k, it, hl]);
      s = end;
    }
    pos += t.length;
  }
  return out;
}

function codeLine(P, code, ranges, side) {
  const line = code.length > MAX_CHARS ? code.slice(0, MAX_CHARS) + " …" : code || " ";
  return segments(runsOf(line), ranges).map(([t, k, it, hl]) => {
    let el = div().flex_none().text_color(hl ? P.hi : P[k] ?? P.fg).child(t);
    if (it) el = el.italic();
    if (hl) el = el.bg(side === "del" ? P.delWord : P.addWord).rounded(3);
    return el;
  });
}

// ── What to show: changes and folded gaps ──────────────────────────────────────────────────

const lastOld = (h) => { let o = h.oldStart - 1; for (const l of h.lines) if (l.old != null) o = l.old; return o; };

/** The diff as items for the list. `ctx`: the 3-line-context diff; `whole`: the whole-file diff
 *  (or null); `open`: opened gaps ("all": every one); `folded`: changes folded away. Each item
 *  has a height; `changes` are the header items of changes, in order. */
export function layoutDiff(ctx, whole, open, split, folded = new Set(), rowH = 20) {
  const segs = [];
  if (whole) {
    const lines = whole.hunks.flatMap((h) => h.lines);
    let cur = [];
    for (let k = 0; k < lines.length; ) {
      if (lines[k].sign !== " ") { cur.push(lines[k++]); continue; }
      let j = k;
      while (j < lines.length && lines[j].sign === " ") j++;
      const run = lines.slice(k, j), atStart = k === 0, atEnd = j === lines.length;
      const head = atStart ? 0 : CTX, tail = atEnd ? 0 : CTX, hidden = run.length - head - tail;
      const key = `gap:${run[head]?.old ?? run[0].old}`;
      if (hidden >= FOLD_MIN && !open.has("all") && !open.has(key)) {
        cur.push(...run.slice(0, head));
        if (cur.length) segs.push({ lines: cur });
        cur = [];
        segs.push({ gap: { key, n: hidden } });
        cur.push(...run.slice(run.length - tail));
      } else cur.push(...run);
      k = j;
    }
    if (cur.length) segs.push({ lines: cur });
  } else {
    ctx.hunks.forEach((h, i) => {
      const prev = i ? lastOld(ctx.hunks[i - 1]) : 0, n = h.oldStart - prev - 1;
      if (n > 0) segs.push({ gap: { key: `gap:${prev + 1}`, n } });
      segs.push({ lines: h.lines, context: h.context });
    });
  }
  const items = [], marks = [], changes = [];
  let y = 0;
  for (const s of segs) {
    if (s.gap) {
      const h = GAP_H + SPACE;
      items.push({ kind: "gap", key: s.gap.key, h, gap: s.gap });
      y += h;
      continue;
    }
    const rows = split ? splitRows(s.lines) : s.lines;
    const olds = s.lines.filter((l) => l.old != null).map((l) => l.old), news = s.lines.filter((l) => l.new != null).map((l) => l.new);
    const add = s.lines.filter((l) => l.sign === "+").length, del = s.lines.filter((l) => l.sign === "-").length;
    const ck = `${olds[0] ?? "x"}:${news[0] ?? "x"}`;
    const chunk = { ck, rows, lines: s.lines, context: s.context ?? "", add, del, n: add || del ? changes.length : -1,
      range: { o: olds.length ? [olds[0], olds[olds.length - 1]] : null, n: news.length ? [news[0], news[news.length - 1]] : null } };
    const shut = folded.has(ck);
    if (add || del) changes.push(items.length);
    items.push({ kind: "head", key: `h:${ck}`, h: HEAD_H + (shut ? SPACE : 0), chunk, shut });
    y += HEAD_H + (shut ? SPACE : 0);
    if (shut) continue;
    // The change map: runs of changed rows, by kind (modified / added / removed).
    const bodyTop = y;
    let run = null;
    rows.forEach((r, i) => {
      const kind = split
        ? (r.left?.sign === "-" && r.right?.sign === "+" ? "mod" : r.right?.sign === "+" ? "add" : r.left?.sign === "-" ? "del" : null)
        : (r.sign === "+" ? "add" : r.sign === "-" ? "del" : null);
      if (kind && run && run.kind === kind && run.end === i) run.end = i + 1;
      else if (kind) { run = { kind, start: i, end: i + 1, item: items.length - 1, change: chunk.n }; marks.push(run); }
      else run = null;
    });
    for (const mk of marks) if (mk.item === items.length - 1 && mk.y == null) { mk.y = bodyTop + mk.start * rowH; mk.h = (mk.end - mk.start) * rowH; }
    const h = rows.length * rowH + 1 + SPACE;
    items.push({ kind: "body", key: `b:${ck}`, h, chunk });
    y += h;
  }
  return { items, marks, changes, total: Math.max(1, y) };
}

// ── Drawing ───────────────────────────────────────────────────────────────────────────────

/** The word ranges for every changed line of a chunk, keyed by line object. */
function wordsFor(lines) {
  const map = new Map();
  for (let i = 0; i < lines.length; ) {
    if (lines[i].sign === " ") { i++; continue; }
    const dels = [], adds = [];
    while (i < lines.length && lines[i].sign === "-") dels.push(lines[i++]);
    while (i < lines.length && lines[i].sign === "+") adds.push(lines[i++]);
    for (let k = 0; k < Math.min(dels.length, adds.length); k++) {
      const w = wordRanges(dels[k].code, adds[k].code);
      if (w) { map.set(dels[k], w.a); map.set(adds[k], w.b); }
    }
  }
  return map;
}

/** Diagonal stripes where one side has no line (drawn wide and clipped to the cell). */
function filler(P, h, wide = true) {
  const box = div().relative().overflow_hidden().h(h).flex_none().bg(P.filler).when(wide, (e) => e.min_w_full());
  if (!wide) return box;
  const p = PathBuilder.stroke(1);
  for (let x = -h; x < STRIPES_W; x += 9) p.move_to(x, h).line_to(x + h, 0);
  return box.child(globalThis.window.paint_path(p.build(), P.stripe).absolute().left(0).top(0).w(STRIPES_W).h(h));
}

function gutterCell(P, n, sign, rowH) {
  const del = sign === "-", add = sign === "+";
  return h_flex().h(rowH).flex_none().items_center()
    .when(del, (e) => e.bg(P.delGut)).when(add, (e) => e.bg(P.addGut))
    .child(div().w(3).h_full().flex_none().when(del, (e) => e.bg(P.delBar)).when(add, (e) => e.bg(P.addBar)))
    .child(div().w(GUT_W - 19).flex_none().pr(6).text_right().text_color(del ? P.delNum : add ? P.addNum : P.num).child(n == null ? "" : String(n)))
    .child(div().w(16).flex_none().font_weight(700).text_color(del ? P.delNum : P.addNum).child(del ? "−" : add ? "+" : ""));
}

function codeRow(P, line, words, rowH) {
  const del = line.sign === "-", add = line.sign === "+";
  return h_flex().h(rowH).min_w_full().flex_none().items_center().pl(10).pr(20).whitespace_nowrap()
    .when(del, (e) => e.bg(P.delRow).hover((s) => s.bg(P.delHover)))
    .when(add, (e) => e.bg(P.addRow).hover((s) => s.bg(P.addHover)))
    .when(!del && !add, (e) => e.hover((s) => s.bg(P.ctxHover)))
    .children(codeLine(P, line.code, words.get(line), del ? "del" : "add"));
}

/** One side of a change (split): its gutter, and its code, which scrolls sideways. Runs of rows
 *  with no line on this side become one striped block. */
function side(P, rows, which, id, words, rowH) {
  const gut = [], code = [];
  for (let k = 0; k < rows.length; ) {
    if (!rows[k][which]) {
      let j = k;
      while (j < rows.length && !rows[j][which]) j++;
      gut.push(filler(P, (j - k) * rowH, false).w(GUT_W));
      code.push(filler(P, (j - k) * rowH));
      k = j;
      continue;
    }
    const l = rows[k][which];
    gut.push(gutterCell(P, which === "left" ? l.old : l.new, l.sign, rowH));
    code.push(codeRow(P, l, words, rowH));
    k++;
  }
  return h_flex().flex_1().min_w(0).items_start()
    .child(v_flex().flex_none().w(GUT_W).children(gut))
    .child(div().id(id).flex_1().min_w(0).overflow_x_scrollbar().child(v_flex().flex_none().min_w_full().children(code)));
}

function headItem(c, P, it, { current, count }) {
  const ch = it.chunk, r = ch.range, shut = it.shut, changed = ch.n >= 0;
  const border = current ? A(c.pink, 0.8) : c.w(0.1);
  const rangeTxt = `@@ ${r.o ? `−${r.o[0]},${r.o[1] - r.o[0] + 1}` : "−0,0"} ${r.n ? `+${r.n[0]},${r.n[1] - r.n[0] + 1}` : "+0,0"} @@`;
  const where = r.n ? `lines ${r.n[0]}–${r.n[1]}` : r.o ? `old lines ${r.o[0]}–${r.o[1]}` : "";
  return div().h(it.h).w_full().px(16).child(
    h_flex().h(HEAD_H).px(10).gap(10).items_center().cursor_pointer()
      .bg(current ? A(c.pink, 0.1) : c.w(0.04)).hover((s) => s.bg(current ? A(c.pink, 0.15) : c.w(0.07)))
      .rounded_t(10).border_t(1).border_l(1).border_r(1).border_color(border)
      .when(shut, (e) => e.rounded_b(10).border_b(1))
      .when(!shut, (e) => e.border_b(1).border_color(border))
      .child(ic(shut ? "chevron-right" : "chevron-down", 14, c.fg2))
      .when(changed, (e) => e.child(h_flex().flex_none().h(20).px(8).items_center().rounded(6)
        .bg(current ? c.pink : A(c.pink, 0.16)).text_size(11).font_weight(600).text_color(current ? "#ffffff" : c.pink)
        .child(`Change ${ch.n + 1} of ${count}`)))
      .child(div().flex_none().font_family(F.mono).text_size(11.5).text_color(A(c.fg3, 0.9)).child(rangeTxt))
      .when(Boolean(ch.context), (e) => e.child(div().min_w(0).truncate().font_family(F.mono).text_size(11.5).text_color(c.info).child(ch.context.trim())))
      .child(div().ml_auto().flex_none().text_size(11).text_color(c.fg3).child(shut ? `${where} · folded, click to open` : where))
      .when(ch.add > 0, (e) => e.child(div().flex_none().font_family(F.mono).text_size(11.5).font_weight(600).text_color(c.success).child(`+${ch.add}`)))
      .when(ch.del > 0, (e) => e.child(div().flex_none().font_family(F.mono).text_size(11.5).font_weight(600).text_color(c.error).child(`−${ch.del}`))));
}

function bodyItem(c, P, it, { current, split, path, rowH, font }) {
  const ch = it.chunk, words = wordsFor(ch.lines);
  const border = current ? A(c.pink, 0.8) : c.w(0.1);
  let body;
  if (split) {
    body = h_flex().w_full().items_start()
      .child(side(P, ch.rows, "left", `dl:${path}:${ch.ck}`, words, rowH))
      .child(div().w(1).flex_none().h(ch.rows.length * rowH).bg(c.w(0.1)))
      .child(side(P, ch.rows, "right", `dr:${path}:${ch.ck}`, words, rowH));
  } else {
    body = h_flex().w_full().items_start()
      .child(v_flex().flex_none().w(GUT_W + 40).children(ch.rows.map((l) => {
        const del = l.sign === "-", add = l.sign === "+";
        return h_flex().h(rowH).items_center().when(del, (e) => e.bg(P.delGut)).when(add, (e) => e.bg(P.addGut))
          .child(div().w(3).h_full().flex_none().when(del, (e) => e.bg(P.delBar)).when(add, (e) => e.bg(P.addBar)))
          .child(div().w(37).flex_none().pr(6).text_right().text_color(del ? P.delNum : P.num).child(l.old == null ? "" : String(l.old)))
          .child(div().w(GUT_W - 19).flex_none().pr(6).text_right().text_color(add ? P.addNum : P.num).child(l.new == null ? "" : String(l.new)))
          .child(div().w(16).flex_none().font_weight(700).text_color(del ? P.delNum : P.addNum).child(del ? "−" : add ? "+" : ""));
      })))
      .child(div().id(`du:${path}:${ch.ck}`).flex_1().min_w(0).overflow_x_scrollbar()
        .child(v_flex().flex_none().min_w_full().children(ch.rows.map((l) => codeRow(P, l, words, rowH)))));
  }
  return div().h(it.h).w_full().px(16).child(
    v_flex().h(it.h - SPACE).rounded_b(10).border_l(1).border_r(1).border_b(1).border_color(border).bg(c.term).overflow_hidden()
      .font_family(F.mono).text_size(font)
      .child(body));
}

function gapItem(c, it, loading, tooLong) {
  const g = it.gap;
  return div().h(it.h).w_full().px(16).child(
    h_flex().h(GAP_H).px(14).gap(10).items_center().rounded(10).border(1).border_color(c.w(0.08)).bg(c.w(0.025))
      .text_size(12).text_color(c.fg3).cursor_pointer().hover((s) => s.bg(A(c.info, 0.1)).border_color(A(c.info, 0.45)).text_color(c.fg))
      .child(ic("unfold-vertical", 14, c.info))
      .child(div().flex_none().font_weight(500).child(`${g.n} unchanged line${g.n === 1 ? "" : "s"}`))
      .child(div().text_color(A(c.fg3, 0.8)).child(loading ? "opening…" : tooLong ? "the whole file is too long to open" : "click to show")));
}

/** The diff body: the list, its scrollbar, and the change map beside it. */
function diffBody(c, { id, layout, split, path, handle, loading, tooLong, current, onItem, onMark, viewH, onSize, rowH, font }) {
  const P = palette(c);
  const { items, marks, changes } = layout;
  const total = Math.max(layout.total, viewH - 12, 1);
  const curItem = changes[current];
  const isCur = (it) => it.chunk && it.chunk.n === current && it.chunk.n >= 0;
  const list = v_virtual_list(id, items.length, items.map((x) => x.h), (i) => items[i].key,
    (range) => items.slice(range.start, range.end).map((it) =>
      it.kind === "gap" ? gapItem(c, it, loading, tooLong)
        : it.kind === "head" ? headItem(c, P, it, { current: isCur(it), count: changes.length })
        : bodyItem(c, P, it, { current: isCur(it), split, path, rowH, font })));
  const tone = { add: c.success, del: c.error, mod: c.warning };
  const map = div().w(14).flex_none().h_full().relative().bg(c.w(0.025)).border_l(1).border_color(c.lineSoft)
    .children(marks.map((m, i) => div().id(`dm-${i}`).absolute().left(m.change === current ? 1 : 3).right(m.change === current ? 1 : 3)
      .top(`${((m.y / total) * 100).toFixed(3)}%`).h(`${Math.max(0.35, (m.h / total) * 100).toFixed(3)}%`).min_h(3).rounded(1)
      .bg(A(tone[m.kind], m.change === current ? 1 : 0.7)).cursor_pointer().hover((s) => s.bg(tone[m.kind]))
      .tooltip(`Change ${m.change + 1}: ${m.kind === "add" ? "added" : m.kind === "del" ? "removed" : "changed"} lines`)
      .on_click((_e, cx) => onMark(m.change, cx))));
  void curItem;
  return h_flex().id(`${id}:body`).flex_1().min_h(0).w_full()
    .on_size_change((size, cx) => onSize(size.height, cx))
    .child(div().relative().flex_1().min_w(0).h_full().pt(12)
      .child(list.track_scroll(handle).size_full().on_item_click((key, cx) => onItem(key, cx)))
      .child(div().absolute().top(0).right(0).bottom(0).w(10).child(Scrollbar.vertical(id))))
    .child(map);
}

// ── The screen: file bar, column labels, body ──────────────────────────────────────────────

/** One diff screen's own state: which gaps are open, which changes are folded, the current
 *  change, its list's scroll handle. Made in a view's init (the handle needs it). */
export class DiffScreen {
  constructor() {
    try { this.list = VirtualListScrollHandle.new(); } catch { this.list = null; }
    this.open = new Map();     // path -> opened gap keys ("all": every one)
    this.folded = new Map();   // path -> changes folded away (chunk keys)
    this.nav = new Map();      // path -> current change index
    this.bodyH = 0;
    this.last = null;          // what the last render showed, for the keys
  }

  go(i, cx) {
    const s = this.last;
    if (!s?.layout || !s.layout.changes.length) return;
    const k = clampN(i, 0, s.layout.changes.length - 1);
    this.nav.set(s.f.path, k);
    try { this.list?.scroll_to_item(s.layout.changes[k], "top"); } catch {}
    cx.notify();
  }

  toggleFold(ck, cx) {
    const s = this.last;
    if (!s) return;
    const set = new Set(this.folded.get(s.f.path) ?? []);
    set.has(ck) ? set.delete(ck) : set.add(ck);
    this.folded.set(s.f.path, set);
    cx.notify();
  }

  expandAll(cx) {
    const s = this.last;
    if (!s) return;
    this.open.set(s.f.path, this.open.get(s.f.path)?.has("all") ? new Set() : new Set(["all"]));
    cx.notify();
  }

  file(step) {
    const s = this.last;
    if (!s) return;
    const i = s.d.files.findIndex((x) => x.path === s.f.path) + step;
    if (i >= 0 && i < s.d.files.length) selectFile(s.d.root, s.d.files[i].path);
  }

  /** The keys, for the view whose focus has the diff. True when it used the key. */
  key(e, cx) {
    const s = this.last;
    if (!s) return false;
    const k = (e.key ?? "").toLowerCase(), ch = e.key_char ?? "";
    if (e.modifiers?.control || e.modifiers?.platform || e.modifiers?.alt) return false;
    const at = this.nav.get(s.f.path) ?? 0;
    if (k === "down" || k === "j") this.go(at + 1, cx);
    else if (k === "up" || k === "k") this.go(at - 1, cx);
    else if (k === "right" || k === "n") this.file(1);
    else if (k === "left" || k === "p") this.file(-1);
    else if (k === "u") setShared("mcu2.diffView", s.split ? "unified" : "split");
    else if (k === "e") this.expandAll(cx);
    else if (k === "r") setReview(s.d.root, s.f.path, reviewOf(s.d.root, s.f.path) === "reviewed" ? "none" : "reviewed");
    else if (k === "c") { const it = s.layout?.items[s.layout.changes[at]]; if (it) this.toggleFold(it.chunk.ck, cx); }
    else if (ch === "+" || ch === "=") setShared("mcu2.diffFont", Math.min(15.5, diffFont() + 1));
    else if (ch === "-" || ch === "_") setShared("mcu2.diffFont", Math.max(11, diffFont() - 1));
    else return false;
    return true;
  }

  /** The whole screen for file `f` of the change set `d`. `zoomed`: in the full-screen viewer
   *  (its button closes it then: `onClose`). */
  render(c, d, f, cx, { zoomed = false, onClose = null } = {}) {
    const { dir, name } = splitPath(f.path);
    const st = FILE_STATUS[f.status];
    const rv = reviewOf(d.root, f.path);
    const wantSplit = (shared("mcu2.diffView") ?? "split") === "split";
    const split = wantSplit && (f.status === "modified" || f.status === "renamed");
    const font = diffFont(), rowH = rowHOf(font);
    const entry = diffOf(cx, f);
    const open = this.open.get(f.path) ?? new Set();
    const whole = open.size ? wholeDiffOf(cx, f) : null;
    const wholeDiff = whole && !whole.loading && !whole.error && whole.diff && !whole.diff.truncated ? whole.diff : null;
    const tooLong = Boolean(whole?.diff?.truncated);
    const ready = entry && !entry.loading && !entry.error && entry.diff && entry.diff.hunks.length && !entry.diff.binary;
    const layout = ready ? layoutDiff(entry.diff, wholeDiff, tooLong ? new Set() : open, split, this.folded.get(f.path) ?? new Set(), rowH) : null;
    const nChanges = layout?.changes.length ?? 0;
    const at = Math.min(this.nav.get(f.path) ?? 0, Math.max(0, nChanges - 1));
    this.last = { d, f, layout, split };
    const files = d.files, fi = files.findIndex((x) => x.path === f.path);
    const allOpen = open.has("all");

    const navBtn = (id, icon, label, on, enabled) => div().id(id).size(30).flex_none().flex().items_center().justify_center().rounded(8)
      .text_color(enabled ? c.fg2 : c.w(0.18)).when(enabled, (e) => e.cursor_pointer().hover((s) => s.bg(c.w(0.08)).text_color(c.fg)).on_click(on))
      .tooltip(label).child(ic(icon, 16));
    const group = (...kids) => h_flex().flex_none().gap(1).items_center().p(2).rounded(10).bg(c.w(0.045)).border(1).border_color(c.w(0.06)).children(kids);

    const fileBar = h_flex().h(60).flex_none().px(16).gap(12).items_center().border_b(1).border_color(c.lineSoft).bg(c.w(0.015))
      .child(group(
        navBtn("lens-file-prev", "chevron-left", "Previous file (← or P)", () => this.file(-1), fi > 0),
        navBtn("lens-file-next", "chevron-right", "Next file (→ or N)", () => this.file(1), fi >= 0 && fi < files.length - 1)))
      .child(badge(c, toneOf(c, st.tone), st.label))
      .child(v_flex().min_w(0).flex_1().gap(3)
        .child(h_flex().min_w(0).font_family(F.mono).text_size(14)
          .when(Boolean(dir), (e) => e.child(div().min_w(0).truncate().text_color(c.fg3).child(`${dir}/`)))
          .child(div().flex_none().font_weight(600).text_color(c.fg).child(name)))
        .child(h_flex().gap(8).items_center().text_size(11.5).text_color(c.fg3)
          .child(plusMinus(c, f.add, f.del, 11.5)).child(blocks(c, f.add, f.del))
          .when(Boolean(f.oldPath), (e) => e.child(div().truncate().child(`renamed from ${f.oldPath}`)))
          .child(div().child(`file ${fi + 1} of ${files.length}`))))
      .when(nChanges > 0, (e) => e.child(group(
        navBtn("lens-chg-prev", "chevron-up", "Previous change (↑ or K)", (_e, cx) => this.go(at - 1, cx), at > 0),
        div().px(6).text_size(12.5).font_weight(600).text_color(c.fg).font_family(F.mono).child(`${at + 1} / ${nChanges}`),
        navBtn("lens-chg-next", "chevron-down", "Next change (↓ or J)", (_e, cx) => this.go(at + 1, cx), at < nChanges - 1))))
      .when(ready && f.status !== "added" && f.status !== "deleted", (e) => e.child(button(c, "lens-diff-expand", allOpen ? "primary" : "secondary",
        [ic("unfold-vertical", 13), allOpen ? "Whole file" : "Expand all"], (_e, cx) => this.expandAll(cx))))
      .child(group(
        navBtn("lens-font-dn", "minus", "Smaller text (−)", () => setShared("mcu2.diffFont", Math.max(11, font - 1)), font > 11),
        div().px(2).text_size(11.5).text_color(c.fg2).child("Aa"),
        navBtn("lens-font-up", "plus", "Bigger text (+)", () => setShared("mcu2.diffFont", Math.min(15.5, font + 1)), font < 15.5)))
      .child(button(c, "lens-rv-menu", "secondary", [ic(REVIEW[rv].icon, 13, rv === "none" ? c.fg3 : rv === "reviewed" ? c.success : rv === "question" ? c.cyan : c.warning), ic("chevron-down", 12, c.fg3)],
        () => openOverlay({ mod: "mcu-studio", kind: "popup", width: 248, frame: "none", props: { role: "review", reviewMenu: true, root: d.root, path: f.path } })))
      .child(button(c, "lens-rv-done", "primary", [ic("check", 13), rv === "reviewed" ? "Reviewed" : "Mark reviewed"], () => setReview(d.root, f.path, "reviewed"), { disabled: rv === "reviewed" }))
      .when(f.status !== "deleted" && !d.on, (e) => e.child(iconButton(c, "lens-open-file", "external-link", () => exec(window()?.platform === "macos" ? "open" : "xdg-open", [`${d.root}/${f.path}`]), { label: "Open in its default app" })))
      .child(iconButton(c, "lens-diff-zoom", zoomed ? "minimize-2" : "maximize-2", () => (zoomed ? onClose?.() : openDiffZoom()), { label: zoomed ? "Exit full screen (Esc)" : "Full screen" }));

    // Over a split diff: which side is which.
    const labels = split && layout ? h_flex().h(30).flex_none().px(16).items_center().border_b(1).border_color(c.lineSoft).bg(c.w(0.02))
      .text_size(11.5).font_weight(600).text_color(c.fg2)
      .child(h_flex().flex_1().gap(8).items_center().child(div().w(3).h(14).rounded(2).bg(c.error)).child("Before")
        .child(div().font_weight(400).font_family(F.mono).text_color(c.fg3).child(d.hasHead ? `HEAD${f.oldPath ? ` · ${splitPath(f.oldPath).name}` : ""}` : "empty")))
      .child(h_flex().flex_1().pl(8).gap(8).items_center().child(div().w(3).h(14).rounded(2).bg(c.success)).child("After")
        .child(div().font_weight(400).font_family(F.mono).text_color(c.fg3).child("working tree")))
      .child(div().w(14).flex_none())
      : null;

    let body;
    if (!entry || entry.loading) body = v_flex().p(20).child(skeleton(c, 4));
    else if (entry.error) body = div().p(20).text_size(13).text_color(c.error).child(entry.error);
    else if (entry.diff.binary || (!entry.diff.hunks.length && f.binary)) body = div().p(20).text_size(13).text_color(c.fg3).child("Binary file: no text diff to show.");
    else if (!entry.diff.hunks.length) body = div().p(20).text_size(13).text_color(c.fg3).child(f.status === "renamed" ? "Renamed without content changes." : "No text changes (mode or whitespace only).");
    else {
      const notes = [];
      if (wantSplit && !split) notes.push(`${f.status === "added" ? "New file" : "Deleted file"}: shown as one column.`);
      if (tooLong) notes.push("This file is too long to show whole: showing its changes only.");
      if (entry.diff.truncated) notes.push("This diff is very large; only its first 1,500 lines are shown.");
      body = v_flex().flex_1().min_h(0)
        .when(notes.length > 0, (e) => e.child(div().px(16).pt(10).text_size(11.5).text_color(c.fg3).child(notes.join(" "))))
        .child(diffBody(c, {
          id: `lens-diff:${zoomed ? "z" : "i"}:${f.path}:${split ? "s" : "u"}:${wholeDiff ? "w" : "c"}:${rowH}`,
          layout, split, path: f.path, handle: this.list, loading: Boolean(whole?.loading), tooLong, current: at, rowH, font,
          viewH: this.bodyH,
          onSize: (h, cx) => { const v = h / zoom(); if (Math.abs(this.bodyH - v) > 2) { this.bodyH = v; cx.notify(); } },
          onItem: (key, cx) => {
            if (key.startsWith("gap:")) {
              if (tooLong) return;
              const set = new Set(this.open.get(f.path) ?? []);
              set.add(key);
              this.open.set(f.path, set);
              cx.notify();
            } else if (key.startsWith("h:")) this.toggleFold(key.slice(2), cx);
            else if (key.startsWith("b:")) {
              const it = layout.items.find((x) => x.key === key);
              if (it && it.chunk.n >= 0) { this.nav.set(f.path, it.chunk.n); cx.notify(); }
            }
          },
          onMark: (change, cx) => this.go(change, cx),
        }));
    }
    return v_flex().flex_1().min_w(0).min_h(0).h_full()
      .child(fileBar)
      .when(Boolean(labels), (e) => e.child(labels))
      .child(body);
  }
}

/** GitHub-style blocks for a file's share of added and removed lines. */
export function blocks(c, add, del) {
  const total = add + del, g = total ? Math.round((5 * add) / total) : 0, r = total ? Math.min(5 - g, Math.round((5 * del) / total)) : 0;
  return h_flex().gap(2).flex_none().children([...Array(5)].map((_, i) =>
    div().size(8).rounded(2).bg(i < g ? c.success : i < g + r ? c.error : c.w(0.12))));
}
