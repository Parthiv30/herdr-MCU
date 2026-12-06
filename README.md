# Herdr MCU Edition

This customization targets Herdr Desktop 0.1.20 on macOS. It ships a separate layout, one native GPUI mod, eight dark theme files and eight small original raster figures.

## Activate

Run the included installer with the existing Python 3 installation. In Herdr, open the command palette and switch to **Herdr MCU Edition**. The built-in layout cycle is Control–Shift–L unless your key map overrides it. Select a character in the header or in MCU Settings. The right rail has **Status** and **Git** tabs. Return to the standard layout from **MCU Settings → Return to Herdr**.

The installer adds dedicated paths under ~/.config/herdr-app. It leaves the stock layouts, keys, binaries, and sessions alone. If a file already exists and differs from the last install, it stops before writing. Herdr may change the installed MCU layout as it saves theme and resize choices. Keep or export those choices before replacing a locally edited layout.

## Git

The Git tab reads the focused workspace repository. It supports status, staged and working-tree diffs, stage, unstage, stage all, commit staged changes, fetch, fast-forward pull, push, tracked stash, apply latest stash, switch and create branch. Tracked-file discard requires first viewing an eligible text diff, then confirming. Each mutation is scoped to the repository and branch shown in the confirmation. Use **Herdr Changes** for a larger diff view, or **Git terminal** for advanced workflows such as conflict resolution or history editing.

## Monitoring and animation

RAM shows a documented estimate using macOS physical VM counters. File-backed cache is displayed separately. Process memory is resident size and may overlap across processes. Port inventory shows the sockets visible to the invoking user. Process and port dialogs are read-only in this build. Battery, disk, CPU and pressure can be unavailable when a system interface is restricted. Only the visible system panel and memory dialog sample RAM, with shared short-lived caching.

The native meter tracks the sampled endpoint. The figures use generated concept art, cropped to 152 × 152 device pixels. Theme effects and the one-second clock can be turned off. Focus reduces sidebar widths and hides the workspace lists and decorative layers. The mod checks the macOS reduced-motion preference at panel setup.

Codex monitoring is opt-in. It queries the installed CLI through stdio at most once every five minutes while Status is visible. Claude displays availability only until a supported status-line bridge is configured. This build does not add a resident service or telemetry.

## Verification

Run `node test/smoke.mjs` for simulated GPUI entry-point checks and Git commands against a disposable repository. Native launch renders and live account quota data require verification in the logged-in macOS desktop environment.
