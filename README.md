# Herdr MCU Edition

## Use as a skill

Keep the full repository in a skill folder named `herdr-mcu`. [SKILL.md](SKILL.md) is the entry point. To restore the MCU customization and its layout-scoped briefing shortcut on a Mac with Herdr Desktop already configured, run `python3 install.py --briefing-shortcut` from that folder and select **MCU Command** in Herdr. To leave the local keymap as-is, run `python3 install.py`.

This package includes the native layout, themes, character and entrance effects, memory and usage panels, Git controls, Briefing, Workspace Map and Chai Break. It captures the 285 px sidebar and 48 px workspace mode bar. Account credentials, quota values, project details, terminal history, unrelated preferences and local backups stay on the original machine.

## Review the interaction

Open the native MCU picker using the sparkle beside search, the agent logo in Session, or the command palette. Choose **Spider-Man → On the memory meter → With Gwen Stacy** for the double pendulum. Drag either Spider-Man or Gwen Stacy, then release. Choose **Spider-Man** in the same row for the solo version.

The picker also restores **Dr. Doom**, **Modi**, the per-character master switches, the side-panel spider and its Size, Room, Spidey Sense and overlay controls, the plan-usage character effects, and Modi's terminal ring. The take-off can be replayed through the command palette. Chai Break is available under Games and starts hidden.

The one-time preset restores Spider-Man with Gwen Stacy on the memory meter, keeps the side-panel spider off, and preserves its size, room, overlay and Spidey Sense preferences for when it is enabled. It restores the character meter and usage switches, Doom and Spider-Man entrances, the Doom ring speed, Modi's moving ring at 40 px/s and 100% brightness, and the artwork, motion, Codex usage and session history toggles. Changes made in Herdr persist after import.

[Open the offline memory-meter review](review/index.html) for sample data and pointer interaction. The complete character settings, game, ring animation and take-off are in the native picker.

## MCU Briefing

Open **MCU Briefing** with the activity icon in the Herdr toolbar or **⌘⇧J** in the MCU layout. The command palette also has **Herdr MCU: Briefing**. The overview groups agents waiting for input and agents that finished while you were away. Click a row to return to its terminal. The Git card shows a read-only snapshot of the active local checkout and opens the native Git panel.

The **Workspace Map** lists terminal panes for each workspace and shows TCP listeners linked through local process ancestry. Jump to the owning pane or use the browser button to check HTTP on loopback before opening it. Herdr reads agent state live and samples ports and Git on open or Refresh. The shortcut can be added during installation with `python3 install.py --briefing-shortcut`.

## Native design and installed files

The installed target is Herdr Desktop 0.1.20 on macOS. The desktop is a Rust GPUI client. Its runtime accepts JSON layouts, themes and JavaScript mods through the installed gpui-kit and Herdr APIs. Herdr Core owns the running terminals. The custom layout embeds the active native tab and panes. The HTML review is a separate local design artifact. [Official Herdr repository](https://github.com/herdrdev/herdr-app)

The GujjuCoder export supplied for this project provided the Patelpad layout, memory card, Spider-Man rig and panel code. The custom layout uses its Projects and Crew sidebar, Build, Changes and Activity workspace, and Session, Files and Git inspector. The original MCU character art and animations come from the personal export. The Linux RAM collector has been adapted for macOS. Use the supplied art for personal review. Distribution rights for character assets have not been verified.

| Path | Purpose |
| --- | --- |
| layouts/mcu-command.json and .svg | Native window layout and layout-picker icon |
| mods/mcu-studio/ | Reference-derived native panels, character rigs, Git and memory UI |
| mods/mcu-chai/ | Optional Chai Break game and Modi artwork |
| mods/mcu-command/ | Monitoring detail dialogs and optional Codex adapter from the earlier customization |
| themes/mcu-*.json | Eight native dark character palettes |
| review/ | Offline interactive sample and pose study |
| test/ | Module, interaction, local RAM sampling and disposable-repository checks |
| install.py | Per-file checksums, backups and installation into the custom profile |

The profile is under ~/.config/herdr-app. The character control is beside search and is also available as **Herdr MCU: Characters (Spider-Man, Gwen Stacy, Dr. Doom, Modi)** in the command palette. Select **Original Herdr** in the **Workspace options** palette command to return to the stock layout. The previous customized layout and theme were saved under .local-backups/20261206-193529-365993 before migration. To restore that specific version later, switch to the stock layout first, save a copy of the current MCU files, and restore the backed-up layout and theme to their matching custom-profile paths. The first-generation native mod remains available for that layout. Git commit 2336def records the previous project source.

## Integration boundaries and next steps for approval

1. Review Spider-Man, With Gwen Stacy, Dr. Doom and Modi at your normal sidebar width.
2. Check the mod inside the logged-in Herdr window. Exercise terminal shortcuts, pane resizing, workspace switching and restart recovery. Compare idle and active CPU and resident memory with stock Herdr under the same workload. Record the impact of animation, hidden widgets and agent panels separately.
3. Compare the RAM estimate against macOS Activity Monitor under several workloads. The estimate uses anonymous pages less purgeable pages, plus wired pages and the physical pages occupied by the compressor. File-backed cache stays out of that sum. Process resident sizes can overlap. Detailed port and process controls in the existing monitoring dialog are read-only.
4. Verify authenticated quota availability and provider-reported reset times in the native session. The Codex adapter uses the installed CLI app-server protocol. Claude needs an available status-line data source. The review percentages are fixed examples. [Codex app-server](https://learn.chatgpt.com/docs/app-server)
5. Exercise the reference Git inspector in a disposable repository, including dirty branches, conflicts, detached HEAD, failed remotes and cancelled operations. Its panels include changes, commits, branches, stashes and history. Complete VS Code Git feature parity and native confirmation behavior still need validation.

## Verification

Run the following commands from this folder using the existing Node installation.

```sh
node test/smoke.mjs
node --experimental-vm-modules test/reference.mjs
node test/offline-review.mjs
```

The reference suite reads the installed API declarations, samples macOS VM statistics and drives simulated GPUI pointer events. The offline suite uses a simulated drawing context. The PNG is a pose study generated from native drawing data. Native screenshots, GUI input, account quota accuracy and idle memory overhead still require a desktop session accessible to the test runner.
