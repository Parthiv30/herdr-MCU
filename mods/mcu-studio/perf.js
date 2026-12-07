// Herdr MCU: keep Herdr light on a laptop whose own projects already use most of its memory.
//
// Every redraw repaints the whole window and every poll runs on the UI thread, so:
// - Lite mode is ON by default (no always-on animations, polls about half as often).
//   `lens.lite` (shared, persisted): "on" (default) | "auto" | "off". Auto = on for low-end
//   machines (4 or fewer cores, or under 8 GB). Palette: "Lens: Lite mode …".
// - The window isn't focused → every poll runs 3× less often. (On Wayland, Herdr's `visible`
//   stays true when the window is covered, so `active` is the signal that actually changes.)
// - Memory pressure (system RAM in use ≥ 85%, until it falls under 75%): lite mode is forced,
//   Build shows the plain terminal and session logs aren't read. See `pressure()`.

import { exec, shared, setShared, window } from "herdr";

export const LITE_MODES = ["on", "auto", "off"];
export const liteSetting = () => (LITE_MODES.includes(shared("mcu2.lite")) ? shared("mcu2.lite") : "on");
export function setLite(m) {
  if (LITE_MODES.includes(m) && shared("mcu2.lite") !== m) setShared("mcu2.lite", m);
}

/** True when Herdr MCU should run light. Cheap: a couple of shared() reads. */
export function lite() {
  if (MEM.pressure) return true;
  const m = liteSetting();
  return m === "on" || (m === "auto" && shared("mcu2.lowEnd") === true);
}

/** The window is on screen but another app has the focus. */
const away = () => window()?.active === false;

/** How much slower polls run now: ×2 in lite mode, ×3 more while the window isn't focused. */
export const slowdown = () => (lite() ? 2 : 1) * (away() ? 3 : 1);

/** Polls: skip a tick unless it's every `n`th one (lite) — and every 3rd of those while away. */
export function skipTick(tick, n = 2) {
  const k = (lite() ? n : 1) * (away() ? 3 : 1);
  return k > 1 && tick % k !== 0;
}
/** A refresh age, stretched by `slowdown()`. */
export const age = (ms) => ms * slowdown();

/** Detects a low-end machine (macOS: sysctl, Linux: nproc and /proc/meminfo). Runs once. */
let detected = false;
export async function detectLowEnd() {
  if (detected) return;
  detected = true;
  const script = 'if [ "$(uname)" = Darwin ]; then sysctl -n hw.ncpu hw.memsize; '
    + 'else nproc 2>/dev/null || echo 0; awk \'/^MemTotal:/ { print $2 * 1024 }\' /proc/meminfo 2>/dev/null || echo 0; fi';
  try {
    const r = await exec("sh", ["-c", script], { timeout: 5000 });
    const [cores, mem] = r.stdout.trim().split(/\s+/).map(Number);
    if (!cores && !mem) return;
    const low = (cores > 0 && cores <= 4) || (mem > 0 && mem < 7.5 * 2 ** 30);
    if (shared("mcu2.lowEnd") !== low) setShared("mcu2.lowEnd", low);
  } catch {}
}

// ── Memory ───────────────────────────────────────────────────────────────────
// Module scope: one copy (the sidebar footer) samples, every copy reads. Nothing is broadcast
// through shared state, so other views don't redraw when the figure moves.

export const PRESSURE_ON = 0.85;
export const PRESSURE_OFF = 0.75;
export const MEM = { total: 0, avail: 0, swapTotal: 0, swapFree: 0, at: 0, pressure: false, since: 0 };

/** Fraction of RAM in use (0..1), from MemAvailable like `free` does. */
export const memUsed = () => (MEM.total ? 1 - MEM.avail / MEM.total : 0);
export const pressure = () => MEM.pressure;

/** Parses /proc/meminfo (kB). Returns true when pressure turned on or off. */
export function takeMeminfo(text) {
  const kb = (k) => Number(new RegExp(`^${k}:\\s+(\\d+)`, "m").exec(text)?.[1] ?? 0) * 1024;
  MEM.total = kb("MemTotal");
  MEM.avail = kb("MemAvailable");
  MEM.swapTotal = kb("SwapTotal");
  MEM.swapFree = kb("SwapFree");
  MEM.at = Date.now();
  if (!MEM.total) return false;
  const used = memUsed();
  const was = MEM.pressure;
  if (!was && used >= PRESSURE_ON) MEM.pressure = true;
  else if (was && used < PRESSURE_OFF) MEM.pressure = false;
  if (MEM.pressure !== was) MEM.since = Date.now();
  return MEM.pressure !== was;
}

/** "1.4 GB" / "620 MB" from bytes. */
export function bytes(n) {
  if (!(n > 0)) return "0 MB";
  if (n >= 2 ** 30) return `${(n / 2 ** 30).toFixed(n >= 10 * 2 ** 30 ? 0 : 1)} GB`;
  if (n < 2 ** 20) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${Math.round(n / 2 ** 20)} MB`;
}
