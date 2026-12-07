---
name: herdr-mcu
description: Install, review, verify, or update the personal Herdr MCU Edition customization for Herdr Desktop on macOS. Use for the native MCU layout, saved character settings, Spider-Man and Gwen Stacy, Dr. Doom and Modi, MCU Briefing, Workspace Map, memory and Codex panels, the Git inspector, or switching back to stock Herdr.
---

# Herdr MCU Edition

Keep this entire repository together as the skill folder. The layout, themes, JavaScript modules and artwork are runtime assets.

1. Read [README.md](README.md) for compatibility, controls and rollback. The customization targets the native custom profile in `~/.config/herdr-app` and was developed against Herdr Desktop 0.1.20.
2. For a preview, open [review/index.html](review/index.html) locally. It uses demonstration data and supports theme switching and dragging the Spider-Man and Gwen Stacy meter rig.
3. When asked to install, run `python3 install.py` from this skill folder. Use `python3 install.py --briefing-shortcut` when restoring the saved ⌘⇧J shortcut too. If the installer reports a conflicting customization, inspect the conflict and preserve existing preferences. Select **MCU Command** in Herdr's layout picker. The [portable preset](mods/mcu-studio/character-preset.js) is applied the first time the MCU layout initializes in a profile. Subsequent changes are saved by Herdr.
4. For updates, use the existing modules and native layout. After changing the meter rigs or preset, regenerate the offline bundle with `python3 review/build-rigs.py`. Run the checks in the README and distinguish native verification from simulated checks.
5. To switch back, use **Workspace options → Original Herdr**. Installer backups and receipts are local to this checkout. Use the README's rollback steps if a previous MCU release is needed.

Keep Herdr binaries, terminal sessions and unrelated settings intact. Keep authenticated usage, session history, workspace paths and machine-specific profile files local. Use the included character artwork for personal use.
