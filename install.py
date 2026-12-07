"""Install the native MCU mods and activate the versioned layout on disk."""
import argparse
from datetime import datetime
import hashlib
import json
from pathlib import Path
import tempfile

parser = argparse.ArgumentParser()
parser.add_argument("--migrate-layout", action="store_true",
                    help="Back up the installed first-generation MCU layout before upgrading it")
parser.add_argument("--briefing-shortcut", action="store_true",
                    help="Add Cmd-Shift-J for MCU Briefing in the mcu-command layout")
args = parser.parse_args()
source = Path(__file__).resolve().parent
profile = Path.home() / ".config/herdr-app"
receipt = source / ".local-install.json"
if not profile.is_dir():
    raise SystemExit("Herdr Desktop profile not found")

paths = []
for mod in ("mcu-command", "mcu-chai", "mcu-studio"):
    paths.extend(p.relative_to(source) for p in sorted((source / "mods" / mod).rglob("*"))
                 if p.is_file() and "__pycache__" not in p.parts)
paths.extend(p.relative_to(source) for p in sorted((source / "themes").glob("mcu-*.json")))
paths.extend([Path("layouts/mcu-command.svg"), Path("layouts/mcu-command.json")])
old = json.loads(receipt.read_text()) if receipt.exists() else {}
digest = lambda data: hashlib.sha256(data).hexdigest()
new, updates, previous = {}, [], {}
for rel in paths:
    file = profile / rel
    if any(p.is_symlink() for p in (file, *file.parents)):
        raise SystemExit(f"Symlinked destination: {rel}")
    encoded = (source / rel).read_bytes()
    key = str(rel)
    new[key] = digest(encoded)
    present = file.read_bytes() if file.exists() else None
    previous[rel] = present
    if encoded == present:
        continue
    if (key == "layouts/mcu-command.json" and present is not None
            and new[key] == old.get(key) and b'"mcu-studio"' in present):
        # Herdr persists choices such as the theme and pane widths in the layout.
        continue
    if present is not None and digest(present) != old.get(key):
        migrating = args.migrate_layout and key == "layouts/mcu-command.json" and key in old
        if not migrating or b'"mcu-header"' not in present or b'"mcu-system"' not in present:
            raise SystemExit(f"Existing customization differs. Review: {rel}")
    updates.append(rel)

shortcut_file = profile / "keys.json"
shortcut_edit = None
if args.briefing_shortcut and not shortcut_file.is_symlink():
    try:
        original = shortcut_file.read_bytes() if shortcut_file.exists() else None
        bindings = json.loads(original) if original is not None else {}
        section = "layout:mcu-command"
        shortcut = "cmd-shift-j"
        command = "mcu-studio.briefing"
        active_scopes = ("global", "terminal", section)
        occupied = [bindings.get(scope, {}).get(shortcut) for scope in active_scopes]
        if bindings.get(section, {}).get(shortcut) == command:
            print("MCU Briefing shortcut is already installed.")
        elif any(value is not None for value in occupied):
            print("Cmd-Shift-J already has a binding. MCU Briefing is available in the palette.")
        else:
            bindings.setdefault(section, {})[shortcut] = command
            shortcut_edit = (original, (json.dumps(bindings, indent=2, ensure_ascii=False) + "\n").encode())
    except (AttributeError, OSError, ValueError):
        print("The local keymap could not be merged. MCU Briefing is available in the palette.")


def atomic_write(file, data):
    file.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=file.parent, prefix="."+file.name, delete=False) as temp:
        temp.write(data)
        staged = Path(temp.name)
    staged.replace(file)

if updates or shortcut_edit:
    backup = source / ".local-backups" / datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    for rel in updates:
        if previous[rel] is not None:
            atomic_write(backup / rel, previous[rel])
    if receipt.exists():
        atomic_write(backup / receipt.name, receipt.read_bytes())
    if shortcut_edit and shortcut_edit[0] is not None:
        atomic_write(backup / shortcut_file.name, shortcut_edit[0])
    print(f"Previous MCU files: {backup}")
    # Expose a complete mod, including its place:none manifest, in one directory rename.
    for mod in ("mcu-command", "mcu-chai", "mcu-studio"):
        group = Path("mods") / mod
        if not (profile / group).exists():
            (profile / group).parent.mkdir(exist_ok=True)
            with tempfile.TemporaryDirectory(dir=profile,prefix=".mcu-stage-") as staging:
                sub = Path(staging) / mod
                for rel in updates:
                    if group in rel.parents:
                        atomic_write(sub / rel.relative_to(group), (source / rel).read_bytes())
                if (profile / group).exists():
                    raise SystemExit(f"Mod appeared during installation: {mod}")
                sub.rename(profile / group)
    for rel in updates:
        file = profile / rel
        current = file.read_bytes() if file.exists() else None
        data = (source / rel).read_bytes()
        if current == data:
            continue
        if current != previous[rel]:
            raise SystemExit(f"File changed during installation: {rel}")
        atomic_write(file, data)
    atomic_write(receipt, (json.dumps(new, indent=2)+"\n").encode())
if shortcut_edit:
    current = shortcut_file.read_bytes() if shortcut_file.is_file() else None
    if shortcut_file.is_symlink() or current != shortcut_edit[0]:
        raise SystemExit("Keymap changed during installation. MCU Briefing is available in the palette.")
    atomic_write(shortcut_file, shortcut_edit[1])
    print("Added Cmd-Shift-J for MCU Briefing in the MCU layout.")
print(f"Installed {len(updates)} customization files under {profile}")
