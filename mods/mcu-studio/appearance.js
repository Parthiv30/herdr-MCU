import { run, shared, setShared, theme } from "herdr";

export const HERO_APPEARANCE = {
  makda: { name: "Spider-Man", theme: "mcu-spider", emblem: "brand/spider-emblem.png",
    accent: "#fa6876", secondary: "#7baaff", info: "#a1c6ff", metal: "#242424", badge: "#961b30", ring: "Web ring" },
  darindx: { name: "Dr. Doom", theme: "mcu-doom", emblem: "brand/doom-emblem.png",
    accent: "#8eea71", secondary: "#e1c07a", info: "#bce5cd", metal: "#242424", badge: "#172e21", ring: "Mystic sigil ring" },
  godi: { name: "Modi", theme: "mcu-modi", emblem: "brand/session-lotus.svg",
    accent: "#ffa472", secondary: "#87d5a6", info: "#eed1a1", metal: "#242424", badge: "#44221f", ring: "Laser ring" },
};

export const character = () => {
  const id = shared("mcu2.character");
  return Object.hasOwn(HERO_APPEARANCE,id) ? id : "makda";
};
export const appearance = () => HERO_APPEARANCE[character()];
export const appearanceOn = (option, id = character()) => shared("mcu2.appearance")?.[id]?.[option] !== false;

export function setAppearance(option, enabled) {
  const id = character(), stored = shared("mcu2.appearance") ?? {};
  setShared("mcu2.appearance", {...stored, [id]: {...stored[id], [option]:enabled}});
  if (option === "palette") applyAppearance();
}

export function appearanceApplied() {
  const accent = appearanceOn("palette") ? appearance().accent : "#b1c8e5";
  return theme()?.accent?.toLowerCase() === accent;
}

// Use Herdr's native theme picker without replacing the open layout tree.
export function applyAppearance() {
  if (shared("layout") !== "mcu-command" || appearanceApplied()) return;
  const name = appearanceOn("palette") ? appearance().theme : "mcu-neutral";
  run("app.theme", {name});
}
