// Articulated figures are painted in logical pixels. The shoulder, elbow, emitter and
// moving target share the same coordinate system as the memory track.
import { div, PathBuilder, Background } from "gpui-kit";
import { settings, shared, layout, run } from "herdr";
import { find } from "./kit.js";
import { armorLayers } from "./armor.js";
import { MEM, memUsed } from "./perf.js";

export const figures = {
  iron:    {name:"Iron Man", style:"repulsor", metal:"#a52e30", trim:"#efb858", light:"#94f7ff"},
  thor:    {name:"Thor", style:"hammer", metal:"#416685", trim:"#c4d1db", light:"#9bd8ff"},
  strange: {name:"Doctor Strange", style:"spell", metal:"#263e5d", trim:"#bf4542", light:"#ffb35e"},
  panther: {name:"Black Panther", style:"kinetic", metal:"#282535", trim:"#a191c5", light:"#c295ff"},
  hulk:    {name:"Hulk", style:"brace", metal:"#59824b", trim:"#466740", light:"#a7e881"},
  captain: {name:"Captain America", style:"shield", metal:"#2c496b", trim:"#b14a50", light:"#e3edf8"},
  loki:    {name:"Loki", style:"rune", metal:"#245d49", trim:"#cbad65", light:"#a0efbb"}
};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const chosen=()=>shared("mcu2.hero")??"spider";
export const artOn=()=>shared("mcu2.art")!==false&&!shared("mcu2.focus");
export const meterHero=()=>artOn()?figures[chosen()]??null:null;
const figureScale = 1.4;
const stageHeight = 112;
export const stage=()=>meterHero()?stageHeight:0;
export function fitFooter(){
  const h=244+stage(),actual=find(layout(),"sidebar-footer")?.size?.px;
  if(actual!=null&&h!==actual)run("layout.resize",{id:"sidebar-footer",px:h});
}
export const flameState=()=>({t:0,last:0,fill:null});
export const flameFill=fx=>fx.fill??Math.round(memUsed()*100);
export function flameTick(fx,size){
  if(!size||!MEM.total)return false;
  const now=Date.now(),dt=clamp((now-(fx.last||now))/1000,0,.075);
  fx.last=now; fx.t+=dt;
  const next=Math.round(memUsed()*100);
  fx.fill=next+(flameFill(fx)-next)*Math.exp(-dt*7);
  return true;
}

function localPose(width,pct,time,style){
  const end=[(18+(width-36)*pct/100)/figureScale,(stageHeight+36)/figureScale];
  const hip=[width/figureScale-38,53];
  const recoil=(1+pct/100)*Math.pow(.5+.5*Math.sin(time*6),7);
  const lift=style==="hammer"?6*Math.sin(time*2.2):1.8*Math.sin(time*1.9)-recoil;
  const shoulder=[hip[0]-6,hip[1]-27+lift*.2];
  const aim=Math.atan2(end[1]-shoulder[1],end[0]-shoulder[0]);
  const wrist=style==="hammer"?[shoulder[0]-16,shoulder[1]-17+lift]:
    [shoulder[0]+Math.cos(aim)*28,shoulder[1]+Math.sin(aim)*28+lift];
  const dx=wrist[0]-shoulder[0],dy=wrist[1]-shoulder[1],d=Math.hypot(dx,dy);
  const bend=Math.sqrt(Math.max(0,17*17-d*d/4));
  const elbow=[(shoulder[0]+wrist[0])/2+dy/d*bend,(shoulder[1]+wrist[1])/2-dx/d*bend];
  const emitter=style==="hammer"?[wrist[0]-4,wrist[1]-14]:wrist;
  return {end,hip,shoulder,wrist,elbow,emitter};
}

export function pose(width,pct,time,style){
  const result=localPose(width,pct,time,style);
  return Object.fromEntries(Object.entries(result).map(([joint,p])=>[joint,p.map(n=>n*figureScale)]));
}
function polygon(pts,color,w,h,shade){
  const path=PathBuilder.fill().add_polygon(pts,true).build();
  return globalThis.window.paint_path(path,shade?Background.linear_gradient(145,shade,color):color)
    .absolute().top(0).left(0).w(w).h(h);
}
function oval(x,y,rx,ry){
  return Array.from({length:16},(_,i)=>[x+rx*Math.cos(i*Math.PI/8),y+ry*Math.sin(i*Math.PI/8)]);
}
function segment(a,b,r1,r2=r1){
  const dx=b[0]-a[0],dy=b[1]-a[1],d=Math.hypot(dx,dy)||1,x=-dy/d,y=dx/d;
  return [[a[0]+x*r1,a[1]+y*r1],[b[0]+x*r2,b[1]+y*r2],[b[0]-x*r2,b[1]-y*r2],[a[0]-x*r1,a[1]-y*r1]];
}
export function flameView(fx,size){
  const hero=meterHero();
  if(!hero||!size||!MEM.total)return null;
  const w=size.width/(settings()?.zoom||1),h=stageHeight+45;
  const {style,metal,trim,light}=hero;
  const {end,hip,shoulder,wrist,elbow,emitter}=localPose(w,flameFill(fx),fx.t,style);
  const [x,y]=hip,parts=[];
  const draw=(pts,color,shade)=>parts.push(polygon(pts.map(([x,y])=>[x*figureScale,y*figureScale]),color,w,h,shade));
  const rod=(a,b,r,s,color,shade)=>draw(segment(a,b,r,s),color,shade);
  const disk=(a,rx,ry,color,shade)=>draw(oval(...a,rx,ry),color,shade);
  // A short support under the hip keeps the figure above the labels.
  rod([x-12,y+4],[x+12,y+4],1.4,1.4,metal,trim);
  rod([x+8,y+5],[x+8,(stageHeight+2)/figureScale],1.2,1.2,metal);
  // Seated hip, articulated knees and greaves sit on the memory card's top lip.
  const knee=[x-20,y+1],ankle=[x-18,y+19];
  rod([x+4,y-2],[x+11,y+9],5,4,metal,trim);
  rod([x+11,y+9],[x+10,y+23],4,3,metal,trim);
  rod(hip,knee,7,5,metal,trim);rod(knee,ankle,4.5,3,metal,trim);
  rod(ankle,[ankle[0]-7,ankle[1]+1],3,2,metal,trim);
  const head=[shoulder[0]-1,shoulder[1]-10];
  if(style==="spell"||style==="hammer"||style==="rune")draw([[x-9,y-29],[x+6,y-28],[x+18,y+2],[x+7,y+10],[x+4,y-1]],trim,metal);
  draw([[x-12,y-26],[x-8,y-33],[x+3,y-30],[x+7,y-22],[x+4,y-7],[x+7,y],[x-6,y+1],[x-9,y-9]],metal,trim);
  for(let i=0;i<3;i++)rod([x-7,y-13+i*4],[x+3,y-12+i*4],.9,.6,"#242938");
  disk(head,6.2,8.1,metal,trim);
  if(style==="repulsor"){
    // Overlapping cuirass plates and specular edges keep the silhouette legible at sidebar scale.
    draw([[x-12,y-26],[x-8,y-32],[x-4,y-28],[x+3,y-29],[x+6,y-24],[x+1,y-18],[x-6,y-19],[x-10,y-17]],"#781d20","#ef7661");
    draw([[x-11,y-24],[x-8,y-27],[x-4,y-24],[x-6,y-21],[x-10,y-20]],"#903e2c","#ffd591");
    rod([x+3,y-28],[x+5,y-21],1.5,1,"#b56e41","#f9d4a2");
    draw([[x-6,y-7],[x+3,y-8],[x+6,y-2],[x+2,y+2],[x-6,y]],"#6c2022","#e76d4e");
    disk(knee,5,4,"#74312a","#f4c078");
    draw([[knee[0]-4,knee[1]+4],[knee[0]+1,knee[1]+2],[ankle[0]+3,ankle[1]-3],[ankle[0]-2,ankle[1]]],"#5f2729","#df695b");
    draw([[head[0]-6,head[1]-4],[head[0]-4,head[1]-8],[head[0]+2,head[1]-9],[head[0]+5,head[1]-5],[head[0]+2,head[1]-2]],"#75242a","#f28b6e");
    draw([[head[0]-6,head[1]-4],[head[0]+2,head[1]-4],[head[0]+3,head[1]+1],[head[0]-1,head[1]+6],[head[0]-5,head[1]+4]],"#b28141","#ffe3a3");
    rod([head[0]-6,head[1]],[head[0]-1,head[1]+.3],.8,.6,light);
    disk([x-7,y-23],3.3,3.3,"#303843");disk([x-7,y-23],2.4,2.4,light,"#ffffff");
  }else if(style==="kinetic"||style==="rune"){
    for(const k of [-1,1])draw([[head[0]+k*5,head[1]-2],[head[0]+k*7,head[1]-(style==="rune"?16:11)],[head[0]+k,head[1]-6]],trim,metal);
  }else{
    draw([[head[0]-5,head[1]-2],[head[0]+2,head[1]-1],[head[0]+1,head[1]+5],[head[0]-4,head[1]+4]],style==="brace"?"#89a962":"#ca9f83",trim);
  }
  disk(shoulder,5.2,5.5,metal,trim);rod(shoulder,elbow,4.5,3.4,metal,trim);
  disk(elbow,3.3,3.3,"#414552");rod(elbow,wrist,4.1,2.8,metal,trim);disk(wrist,3,3,trim);
  if(style==="repulsor"){
    const forearm=[elbow[0]+(wrist[0]-elbow[0])*.28,elbow[1]+(wrist[1]-elbow[1])*.28];
    rod(forearm,wrist,3.7,2.1,"#8e2828","#ffc481");
    disk(shoulder,5.4,4.4,"#791f29","#ff987a");
    for(let i=0;i<3;i++)rod([wrist[0]-1,wrist[1]-i],[wrist[0]-4+i*.4,wrist[1]-1-i],.65,.4,trim);
  }
  if(style==="hammer"){
    rod(wrist,emitter,1.7,1.7,"#a27a51");rod([emitter[0]-5,emitter[1]+2],[emitter[0]+5,emitter[1]-2],4.5,4.5,"#8697ad","#e9f6ff");
  }
  if(style==="repulsor"){
    parts.push(...armorLayers({end,hip,shoulder,wrist,elbow,emitter},fx.t,figureScale));
    disk([x-6,y-23],2.2,2.2,light,"#ffffff");
  }
  const path=[emitter];
  for(let i=1;i<8;i++){
    const f=i/8;
    const wiggle=style==="hammer"?Math.sin(i*3.4+Math.floor(fx.t*8))*4:Math.sin(f*Math.PI)*Math.sin(f*6+fx.t*3)*1.7;
    path.push([emitter[0]+(end[0]-emitter[0])*f,emitter[1]+(end[1]-emitter[1])*f+wiggle]);
  }
  path.push(end);
  if(style==="shield"||style==="spell"||style==="kinetic"||style==="rune"){
    const radius=style==="shield"?9:6+Math.sin(fx.t*3);
    for(const [r,col] of [[radius,trim],[radius*.78,metal],[radius*.47,light]])disk(wrist,r,r,col);
  }
  const charge=.65+flameFill(fx)/100;
  if(style!=="brace"){
    for(let i=1;i<path.length;i++)rod(path[i-1],path[i],2.8*charge,2.2*charge,light+"48");
    for(let i=1;i<path.length;i++)rod(path[i-1],path[i],1.1,.7,light);
    const progress=(fx.t*1.6)%1;
    const pos=progress*(path.length-1),i=Math.floor(pos),f=pos-i;
    const p=path[i],q=path[Math.min(i+1,path.length-1)];
    disk([p[0]+(q[0]-p[0])*f,p[1]+(q[1]-p[1])*f],2.4,1.8,"#ffffff");
  }else{
    rod(wrist,end,2.1,3.7,light+"96");
  }
  disk(emitter,2,2,"#f5ffff");disk(end,2.5,2.1,light);
  return div().absolute().left(0).top(0).size(0).children(parts);
}
