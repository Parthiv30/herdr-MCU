"""Copy versioned customization files into the existing Herdr Desktop profile."""
import hashlib
import json
from pathlib import Path


source = Path(__file__).resolve().parent
profile = Path.home() / ".config/herdr-app"
receipt = source / ".local-install.json"
if not profile.is_dir():
    raise SystemExit("Herdr Desktop profile not found")

paths = [Path("layouts/mcu-command.json")]
paths.extend(p.relative_to(source) for p in sorted((source / "themes").glob("mcu-*.json")))
paths.extend(p.relative_to(source) for p in sorted((source / "mods/mcu-command").rglob("*"))
             if p.is_file() and "__pycache__" not in p.parts)
old = json.loads(receipt.read_text()) if receipt.exists() else {}
new = {}
updates = []
for rel in paths:
    origin, destination = source / rel, profile / rel
    if any(p.is_symlink() for p in [destination, *destination.parents] if p != Path.home()):
        raise SystemExit(f"Cannot install into a symlinked path: {rel}")
    data = origin.read_bytes()
    key = str(rel)
    new[key] = hashlib.sha256(data).hexdigest()
    if destination.exists():
        actual = hashlib.sha256(destination.read_bytes()).hexdigest()
        if actual == new[key]:
            continue
        if actual != old.get(key):
            raise SystemExit(f"Existing customization differs. Review before updating: {rel}")
    updates.append((destination, data))
for destination, data in updates:
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_name("." + destination.name + ".mcu-install")
    with temporary.open("xb") as file:
        file.write(data)
    temporary.replace(destination)
receipt.write_text(json.dumps(new, indent=2) + "\n")
print(f"Installed {len(updates)} customization files under {profile}")
