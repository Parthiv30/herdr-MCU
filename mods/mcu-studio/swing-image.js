// The caller clips this image to the pose's original bounds. Its source and
// dimensions stay constant through a swing, including nonadjacent pose changes.
import { image } from "gpui-kit";
import { ROOT } from "./kit.js";
import { sheets } from "./swing-sheets.js";

export function swingImage(family, file, scale = 1) {
  const series = file.substring(file.lastIndexOf("/") + 1).charAt(0);
  const name = family + "-" + series;
  const sheet = sheets[name];
  const [x, y] = sheet.offsets[file];
  return image(ROOT + "/swing-sheets/" + name + ".png").absolute()
    .left(-x * scale).top(-y * scale).w(sheet.width * scale).h(sheet.height * scale);
}
