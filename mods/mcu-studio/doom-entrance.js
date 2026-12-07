import { Background, div, image, PathBuilder } from "gpui-kit";
import { EntranceView } from "./entrance-view.js";
import { A, ROOT } from "./kit.js";

const ART = `${ROOT}/darindx/entrance.png`;
const ASPECT = 410 / 470;
const DURATION = 4.8;
const FINALE = 3.18;
const GREEN = "#68f04e", MINT = "#ceffc1", DEEP = "#1e7237";
const TAU = 2 * Math.PI;
const clamp = (n) => Math.min(1, Math.max(0, n));
const segment = (t, from, to) => clamp((t - from) / (to - from));
const ease = (n) => n * n * (3 - 2 * n);
const fade = (t, a, b, c, d) => ease(segment(t, a, b)) * (1 - ease(segment(t, c, d)));

function ellipse(path, x, y, rx, ry, start = 0, end = TAU) {
  const steps = Math.ceil((end - start) * 8);
  for (let i = 0; i <= steps; i++) {
    const angle = start + (end - start) * i / steps;
    const px = x + rx * Math.cos(angle), py = y + ry * Math.sin(angle);
    if (i === 0) path.move_to(px, py);
    else path.line_to(px, py);
  }
  return path;
}

const unit = (seed) => {
  const n = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return n - Math.floor(n);
};

function lightning(path, start, end, seed) {
  const dx = end[0] - start[0], dy = end[1] - start[1], length = Math.hypot(dx, dy) || 1;
  const nx = -dy / length, ny = dx / length;
  const points = [start];
  for (let i = 1; i < 8; i++) {
    const u = i / 8;
    const offset = (unit(seed + i) - 0.5) * Math.min(length * 0.18, 44);
    points.push([start[0] + dx * u + nx * offset, start[1] + dy * u + ny * offset]);
  }
  points.push(end);
  path.move_to(...points[0]);
  for (const point of points.slice(1)) path.line_to(...point);
  for (const i of [2, 4]) {
    const [x,y] = points[i], sign = i === 2 ? 1 : -1;
    path.move_to(x,y);
    path.line_to(x + dx*0.09 + nx*length*0.11*sign, y + dy*0.09 + ny*length*0.11*sign);
    path.line_to(x + dx*0.24 + nx*length*0.16*sign, y + dy*0.24 + ny*length*0.16*sign);
  }
}

function flames(t, cx, floor, spread, height, front) {
  const path = PathBuilder.fill();
  const count = front ? 13 : 23;
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1);
    const phase = (t * (front ? 1.9 : 1.3) + unit(i+57)) % 1;
    const scale = Math.sin(Math.PI * phase) ** 0.8;
    const x = cx + (u * 2 - 1) * spread;
    const y = floor + Math.cos((u - 0.5) * Math.PI) * (front ? 10 : -12);
    const h = height * scale * (0.35 + 0.65 * unit(i+9));
    const w = Math.max(2, spread / count * (0.8 + 0.7 * scale));
    const lean = w * 1.6 * Math.sin(t*8+i);
    path.move_to(x-w, y)
      .cubic_bezier_to(x+lean, y-h, x-w*1.8, y-h*0.28, x+lean+w*0.55, y-h*0.54)
      .cubic_bezier_to(x+w, y, x+lean-w*0.5, y-h*0.25, x+w*1.4, y-h*0.19)
      .close();
  }
  return path.build();
}

export class DoomEntrance extends EntranceView {
  role = "doom-entrance";
  duration = DURATION;
  assets = [ART];

  scene(t) {
    const W = this.width, H = this.height;
    const cx = W / 2, floor = H * 0.82, range = Math.min(W, H);
    const screen = fade(t, 0, 0.42, 4.3, DURATION);
    const portal = fade(t, 0.12, 0.95, 2.95, 3.9);
    const reveal = fade(t, 0.45, 1.65, 2.95, 3.7);
    const lift = ease(segment(t, 0.42, 1.64)), depart = ease(segment(t, 2.89, 3.67));
    const height = Math.min(H*0.72, W*0.77 / ASPECT);
    const fw = height * ASPECT, fh = height;
    const top = floor - fh*lift + fh*depart*0.67 - Math.sin(t*2.4)*4*reveal;
    const art = image(ART).absolute().left(cx-fw/2).top(top).w(fw).h(fh).opacity(reveal);
    const at = (path, color) => globalThis.window.paint_path(path, color).absolute().left(0).top(0).w(W).h(H);
    const rect = (w,h) => PathBuilder.fill().move_to(0,0).line_to(w,0).line_to(w,h).line_to(0,h).close().build();
    const bed = globalThis.window.paint_path(rect(W,H), Background.linear_gradient(180, A("#070707",0.93*screen), A("#111111",0.91*screen)))
      .absolute().left(0).top(0).w(W).h(H);
    const nodes = [bed];

    const rx = Math.min(W*0.36, H*0.55) * (0.48 + 0.52*ease(segment(t,0.14,1.15)));
    const ry = rx*0.19;
    for (const [scale, opacity] of [[1.18,0.07],[1.08,0.13],[1,0.19]]) {
      const ring = ellipse(PathBuilder.fill(),cx,floor,rx*scale,ry*scale).close();
      nodes.push(at(ring.build(), A(DEEP, opacity*portal)));
    }

    const sigil = PathBuilder.stroke(1.3);
    ellipse(sigil,cx,floor,rx,ry);
    ellipse(sigil,cx,floor,rx*0.75,ry*0.75);
    for (let i = 0; i < 18; i++) {
      const a = i/18*TAU+t*0.34, b = a+0.075;
      sigil.move_to(cx+rx*0.79*Math.cos(a),floor+ry*0.79*Math.sin(a))
        .line_to(cx+rx*0.93*Math.cos(b),floor+ry*0.93*Math.sin(b))
        .line_to(cx+rx*0.89*Math.cos(b+0.1),floor+ry*0.89*Math.sin(b+0.1));
    }
    nodes.push(at(sigil.build(),A(MINT,0.66*portal)));
    for (const start of [0.52, 2.92]) {
      const u = segment(t,start,start+0.75);
      if (u <= 0 || u >= 1) continue;
      const shock = Math.min(W*0.48,H*0.66)*(0.32+0.68*ease(u));
      const wave = ellipse(PathBuilder.stroke(2),cx,floor,shock,shock*0.19);
      nodes.push(at(wave.build(),A(MINT,0.7*(1-u))));
    }

    const flare = portal*(0.82+0.18*Math.sin(t*11));
    nodes.push(at(flames(t,cx,floor,rx*1.1,range*0.26,false),Background.linear_gradient(180,A(GREEN,0.08*flare),A(DEEP,0.85*flare))));

    const arcs = fade(t,0.55,1.4,2.95,3.7);
    if (arcs > 0) {
      const beat = Math.floor(t*7);
      const glow = PathBuilder.stroke(10), core = PathBuilder.stroke(1.45);
      for (let i = 0; i < 4; i++) {
        const side = i%2 ? 1 : -1;
        const seed = beat*17+i*57;
        const launch = [cx + side*fw*(0.27+0.12*unit(seed)), top + fh*(0.26+0.16*unit(seed+2))];
        const end = [cx + side*rx*(0.75+0.5*unit(seed+4)), floor+ry*(0.9*unit(seed+6)-0.35)];
        for (const path of [glow,core]) lightning(path,launch,end,seed);
      }
      const pulse = (0.64+0.36*Math.sin(t*24)**2)*arcs;
      nodes.push(at(glow.build(),A(GREEN,0.19*pulse)), at(core.build(),A(MINT,0.89*pulse)));
    }

    // Crop the rising art at the sigil so he emerges from it with no exposed lower edge.
    nodes.push(div().absolute().left(0).top(0).w(W).h(floor+ry*0.84).overflow_hidden().child(art));
    nodes.push(at(flames(t+0.44,cx,floor+ry*0.42,rx,range*0.105,true),Background.linear_gradient(180,A(GREEN,0.7*flare),A(DEEP,0.24*flare))));

    const embers = PathBuilder.fill();
    for (let i = 0; i < 36; i++) {
      const p = (t*(0.27+unit(i+19)*0.38)+unit(i+21))%1;
      const x = cx+(unit(i+4)*2-1)*rx + Math.sin(i+t*2)*p*12;
      const y = floor - range*p*(0.18+0.34*unit(i+91));
      const r = Math.sin(Math.PI*p)*(1+1.8*unit(i+12));
      embers.move_to(x-r,y).line_to(x,y-r*2).line_to(x+r,y).line_to(x,y+r).close();
    }
    nodes.push(at(embers.build(),A(MINT,0.84*portal)));

    const title = fade(t,1.45,2.02,2.78,3.13);
    if (title > 0) {
      nodes.push(div().id("doom-entrance-title").absolute().left(0).top(H*0.89).w(W).flex().justify_center()
        .text_size(Math.max(14,Math.min(38,H*0.055,W*0.07))).font_weight(800)
        .text_color(A(MINT,title)).child("DR. DOOM"));
    }
    if (t > FINALE) nodes.push(this.finale(t, at, rect));
    return nodes;
  }

  finale(t, at, rect) {
    const W = this.width, H = this.height;
    const settle = ease(segment(t, FINALE, FINALE + 0.28));
    const alpha = fade(t, FINALE, FINALE + 0.24, 4.35, DURATION);
    const impact = fade(t, FINALE, FINALE + 0.06, FINALE + 0.08, FINALE + 0.31);
    const size = Math.min(86, W * 0.095, H * 0.14) * (1.15 - settle * 0.15);
    const middle = H / 2 + size * 0.12 * (1 - settle);
    const ruleWidth = Math.min(W * 0.82, size * 8) * (0.42 + 0.58 * settle);
    const light = A(GREEN, 0.66 * alpha);
    const rule = (top) => {
      const half = rect(ruleWidth / 2, 2);
      const halfRule = (left, from, to) => globalThis.window
        .paint_path(half, Background.linear_gradient(90, from, to))
        .absolute().left(left).top(0).w(ruleWidth / 2).h(2);
      const clear = A(GREEN, 0);
      return div().absolute().left((W - ruleWidth) / 2).top(top).w(ruleWidth).h(2)
        .child(halfRule(0, clear, light)).child(halfRule(ruleWidth / 2, light, clear));
    };
    return div().id("doom-finale").absolute().left(0).top(0).size_full()
      .child(at(rect(W,H), A("#070707", 0.82 * alpha)))
      .child(at(rect(W,H), A(GREEN, 0.17 * impact)))
      .child(rule(middle - size * 1.14))
      .child(div().absolute().left(0).top(middle - size * 0.98).w(W)
        .flex().flex_col().items_center().gap(size * 0.08)
        .font_family("Georgia").font_weight(700).line_height(1.05)
        .child(div().text_size(size).text_color(A("#eaffdf", alpha)).child("Hell Answers"))
        .child(div().text_size(size * 0.65).italic().text_color(A(MINT, alpha)).child("to me")))
      .child(rule(middle + size * 0.97));
  }
}
