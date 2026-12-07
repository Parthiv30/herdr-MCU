"""Expose the native meter rigs to the offline design review without a web server."""
import json
import re
from pathlib import Path

out = Path(__file__).resolve().parent
src = out.parent / "mods" / "mcu-studio"
parts = ["const rigModules = {...reviewHost};"]
for name in ["swing-sheets", "swing-image", "spidey-frames", "makdi-frames", "character-preset", "appearance", "darindx-art", "godi-art", "spidey", "darindx"]:
    code = (src / (name + ".js")).read_text()
    exports = re.findall(r"^export (?:const|function) (\w+)", code, re.M)
    def adapt(match):
        bindings, dep = match.groups()
        return 'const {' + bindings.replace(' as ', ': ') + '} = rigModules["' + dep + '"];'
    code = re.sub(r'^import \{(.+?)\} from "([^"]+)";', adapt, code, flags=re.M)
    code = re.sub(r"^export ", "", code, flags=re.M)
    parts.append(f'rigModules["./{name}.js"] = (() => {{\n{code}\nreturn {{{", ".join(exports)}}};\n}})();')
palettes = {name: json.loads((out.parent / "themes" / f"mcu-{name}.json").read_text())
            for name in ("spider", "doom", "modi", "neutral")}
parts.append("const reviewPalettes = " + json.dumps(palettes, separators=(",", ":")) + ";")
(out / "rigs.js").write_text("\n".join(parts))
