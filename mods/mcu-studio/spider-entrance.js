import { Background, div, image, PathBuilder } from "gpui-kit";
import { A, ROOT } from "./kit.js";
import { EntranceView } from "./entrance-view.js";
import { SWING } from "./spider-entrance-art.js";

const ART = `${ROOT}/spidey/entrance-comic.png`;
const SHOT = 0.12, LATCH = 0.55, FINALE = 2.55, FINISH = 5.05;
const SILK = "#f0f5ff", BLUE = "#96bbff", RED = "#f94057";
const clamp = (v) => Math.max(0, Math.min(1, v));
const segment = (t, a, b) => clamp((t - a) / (b - a));
const smooth = (t, a, b) => {
  const u = segment(t,a,b);
  return u*u*(3-2*u);
};
const mix = (a,b,u) => a + (b-a)*u;

export class SpiderEntrance extends EntranceView {
  role = "spider-entrance";
  duration = FINISH;
  assets = [ART];

  swing(t, anchor) {
    const W = this.width, H = this.height;
    const phase = smooth(t,LATCH,2.88);
    const angle = mix(80,8,phase) * Math.PI/180;
    const hand = [anchor[0]-W*0.99*Math.sin(angle), anchor[1]+H*0.63*Math.cos(angle)];
    const direction = Math.atan2(anchor[1]-hand[1],anchor[0]-hand[0]);
    const illustratedWeb = Math.atan2(-193,133);
    const rotation = (direction-illustratedWeb) * 180/Math.PI;
    const index = Math.round((rotation-SWING.minAngle)/SWING.step);
    const frame = SWING.frames[Math.max(0,Math.min(SWING.frames.length-1,index))];
    const height = Math.min(H*mix(0.34,0.86,phase), W*0.87);
    const scale = height/SWING.poseHeight;
    const webTip = [hand[0]+frame[6]*scale,hand[1]+frame[7]*scale];
    return {hand,webTip,frame,scale};
  }

  scene(t) {
    const W = this.width, H = this.height;
    const alpha = smooth(t,0,0.22) * (1-smooth(t,4.57,FINISH));
    const anchor = [W*0.94,H*0.065];
    const swing = this.swing(t,anchor);
    const at = (path,color) => globalThis.window.paint_path(path,color).absolute().left(0).top(0).w(W).h(H);
    const rect = PathBuilder.fill().move_to(0,0).line_to(W,0).line_to(W,H).line_to(0,H).close().build();
    const nodes = [at(rect,Background.linear_gradient(138,A("#070707",0.95*alpha),A("#111111",0.94*alpha)))];
    const strike = (from,to,opacity) => {
      const line = (w) => PathBuilder.stroke(w).move_to(...from).line_to(...to).build();
      nodes.push(at(line(7),A(BLUE,opacity*0.28)), at(line(2.4),A(SILK,opacity)));
    };
    if (t > SHOT && t < LATCH) {
      const p = segment(t,SHOT,LATCH);
      strike(swing.hand,[mix(swing.hand[0],anchor[0],p),mix(swing.hand[1],anchor[1],p)],alpha);
    }

    const swingAlpha = smooth(t,LATCH,LATCH+0.15) * (1-smooth(t,2.53,3.03));
    if (t >= LATCH && swingAlpha > 0) {
      const flash = 1-smooth(t,LATCH+0.04,LATCH+0.38);
      const streaks = PathBuilder.stroke(1.3);
      for(let i=0;i<16;i++) {
        const lane = (i+0.4)/16;
        const x = W*(lane*0.86+0.08);
        const y = (H*(0.82+lane*0.91) + t*(220+i*16))%(H*1.2)-H*0.1;
        const length = Math.min(W,H)*(0.035+0.055*Math.sin(i*8.4)**2);
        streaks.move_to(x,y).line_to(x+length*0.82,y-length*0.5);
      }
      nodes.push(at(streaks.build(),A(BLUE,swingAlpha*0.27)));

      const knot = PathBuilder.stroke(1.15);
      const radius = Math.min(W,H)*(0.052+0.022*flash);
      for (let i=0;i<8;i++) {
        const a=i*Math.PI/4;
        const x=anchor[0]+radius*Math.cos(a), y=anchor[1]+radius*Math.sin(a);
        knot.move_to(...anchor).line_to(x,y);
        const b=a+Math.PI/4;
        for(const r of [0.26,0.51,0.76]) {
          knot.move_to(mix(anchor[0],x,r),mix(anchor[1],y,r))
            .line_to(anchor[0]+radius*r*Math.cos(b),anchor[1]+radius*r*Math.sin(b));
        }
      }
      nodes.push(at(knot.build(),A(SILK,swingAlpha*(0.58+0.35*flash))));
      strike(anchor,swing.webTip,swingAlpha);
      const [x,y,w,h,px,py] = swing.frame, scale = swing.scale;
      nodes.push(div().id("spider-entrance-swing").absolute().overflow_hidden()
        .left(swing.hand[0]-px*scale).top(swing.hand[1]-py*scale).w(w*scale).h(h*scale)
        .opacity(swingAlpha)
        .child(image(ART).absolute().left(-x*scale).top(-y*scale).w(SWING.width*scale).h(SWING.height*scale)));
    }

    if (t >= FINALE) {
      const q = smooth(t,FINALE,FINALE+0.28);
      const quoteAlpha = q * (1-smooth(t,4.45,FINISH));
      const flash = smooth(t,FINALE,FINALE+0.08)*(1-smooth(t,FINALE+0.08,FINALE+0.36));
      nodes.push(at(rect,A("#080808",0.82*quoteAlpha)));
      if (flash > 0) nodes.push(at(rect,Background.linear_gradient(125,A(BLUE,0.25*flash),A(RED,0.32*flash))));
      nodes.push(this.quote(t,quoteAlpha,q,at));
    }
    return nodes;
  }

  quote(t, alpha, settle, at) {
    const W=this.width, H=this.height, x=W/2, y=H/2;
    const size=Math.min(94,W*0.108,H*0.13)*(1.14-0.14*settle);
    const railWidth=Math.min(W*0.68,size*7)*(0.2+0.8*settle);
    const rails=PathBuilder.stroke(1.4);
    for (const side of [-1,1]) {
      const lineY=y+side*size*1.26;
      const inner=x+side*railWidth*0.08, outer=x+side*railWidth/2;
      rails.move_to(x-side*railWidth/2,lineY).line_to(outer,lineY);
      rails.move_to(inner,lineY+side*5).line_to(outer,lineY+side*5);
    }
    const first=A(SILK, alpha), last=A("#ff6277",alpha*smooth(t,FINALE+0.14,FINALE+0.4));
    return div().id("spider-entrance-quote").absolute().left(0).top(0).size_full()
      .child(at(rails.build(),A(BLUE,alpha*0.7)))
      .child(div().absolute().left(0).top(y-size*1.14).w(W)
        .flex().flex_col().items_center().gap(size*0.025)
        .font_family("Helvetica Neue").font_weight(800).italic().line_height(0.98)
        .child(div().text_size(size*0.82).text_color(first).child("With great power"))
        .child(div().text_size(size*0.43).text_color(A(BLUE,alpha)).child("comes great"))
        .child(div().text_size(size).text_color(last).child("responsibility")));
  }
}
