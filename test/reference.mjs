import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
import path from "node:path";
import vm from "node:vm";
import {fileURLToPath} from "node:url";
import {execFileSync} from "node:child_process";

const root=fileURLToPath(new URL("../mods/mcu-studio/",import.meta.url));
const types=readFileSync(path.join(process.env.HOME,".config/herdr-app/herdr.d.ts"),"utf8");
const registry=new Map(), settings=new Map();
const app={active:true,visible:true,platform:"macos"};
const viewProps={};
const live = { agents: [], spaces: [], panes: [], terminals: [] };
let stubExec;
let liveLayout, nativeThemeName = "mcu-spider", postponeTheme = false;
const palettes = Object.fromEntries(["spider","doom","modi","neutral"].map(hero=>{
  const name="mcu-"+hero;
  return [name,JSON.parse(readFileSync(new URL(`../themes/${name}.json`,import.meta.url))).colors];
}));
const actions=[];
const overlays=[];
let now=1000,zoom=1;
class Clock extends Date {static now(){return now;}}
const proxy=(type="div",data={})=>{
  const item={type,data,children:[],events:{}};
  const self=new Proxy(item,{get(obj,key){
    if(["type","data","events","items"].includes(key))return key==="items"?obj.children:obj[key];
    if(key==="add_polygon")return (pts)=>{assert(pts.flat().every(Number.isFinite));item.data.points=pts;return self;};
    if(["move_to","line_to","cubic_bezier_to","close"].includes(key))return (...coords)=>{
      assert(coords.every(v=>Number.isFinite(v)||typeof v==="string"));
      (item.data.segments??=[]).push([key,...coords]);return self;
    };
    if(key==="build")return ()=>item.data;
    if(key==="when")return (cond,fn)=>cond?fn(self):self;
    if(key==="child")return el=>{obj.children.push(el);return self;};
    if(key==="children")return els=>{obj.children.push(...els);return self;};
    if(typeof key==="string"&&key.startsWith("on_"))return (...args)=>{obj.events[key]=args.at(-1);return self;};
    return (...args)=>{obj.data[key]=args[0];return self;};
  }});
  return self;
};
const paint=(p,color)=>proxy("paint",{path:p,color});
const env=vm.createContext({Date:Clock,console,window:{paint_path:paint}});
const native={
  Popup:{new:(_id,trigger)=>proxy().child(trigger)}, View:class{}, div:proxy, h_flex:proxy,v_flex:proxy,image:src=>proxy("image",{src}),svg:proxy,
  PathBuilder:{fill:()=>proxy("path"),stroke:()=>proxy("path")},
  Background:{linear_gradient:(...args)=>args},
  theme:()=>new Proxy(palettes[nativeThemeName],{get:(colors,key)=>colors[key]??"#666666"}),settings:()=>({zoom}),window:()=>app,
  checking:()=>false,props:()=>viewProps,layout:()=>liveLayout?structuredClone(liveLayout):{},shared:key=>settings.get(key),
  run:(command,args)=>{actions.push({command,args});if(command==="app.theme"&&!postponeTheme)nativeThemeName=args.name;},
  openOverlay:spec=>overlays.push({spec}),closeOverlay:id=>overlays.push({id}),
  agents:()=>live.agents,spaces:()=>live.spaces,panes:()=>live.panes,terminals:()=>live.terminals,
  setShared:(k,v)=>settings.set(k,v),exec:async(cmd,args)=>{
    const stub=stubExec?.(cmd,args);if(stub)return stub;
    try{return {code:0,stdout:execFileSync(cmd,args,{encoding:"utf8",stdio:["ignore","pipe","pipe"]})};}
    catch{return {code:1,stdout:""};}
  }
};
const names=new Map;
function moduleFor(file){
  if(registry.has(file))return registry.get(file);
  const code=readFileSync(file,"utf8");
  for(const m of code.matchAll(/import\s*\{([^}]+)\}\s*from\s*"(gpui-kit|gpui-base|herdr)"/g)){
    if(!names.has(m[2]))names.set(m[2],new Set);
    for(const ent of m[1].split(",")){
      const key=ent.trim().split(/\s+as\s+/)[0];names.get(m[2]).add(key);
      if(m[2]==="herdr")assert.match(types,new RegExp("\\b"+key+"\\b"));
    }
  }
  const body=new vm.SourceTextModule(code,{context:env,identifier:file});
  registry.set(file,body);
  for(const dep of body.dependencySpecifiers)if(dep.startsWith("."))moduleFor(path.resolve(path.dirname(file),dep));
  return body;
}
const entry=moduleFor(path.join(root,"main.js"));
for(const [name,symbols] of names){
  registry.set(name,new vm.SyntheticModule([...symbols],function(){
    for(const s of symbols)this.setExport(s,native[s]??(()=>[]));
  },{context:env}));
}
await entry.link((name,ref)=>registry.get(name.startsWith(".")?path.resolve(path.dirname(ref.identifier),name):name));
await entry.evaluate();
const mod=name=>registry.get(path.join(root,name+".js")).namespace;
const memory=mod("memory"),perf=mod("perf");
assert(await memory.sampleMem(),"Mac VM sample");
assert(perf.MEM.total>0&&perf.memUsed()>0&&perf.memUsed()<1);
const spider=mod("spidey");
const ctx={notify(){},stop_propagation(){}};
function find(el,pred){
  if(!el||typeof el!=="object")return;
  if(pred(el))return el;
  for(const node of el.items??[]){const match=find(node,pred);if(match)return match;}
}
for(const z of [1,1.5]){
  zoom=z;
  for(const width of [200,340]){
    const sp=spider.spideyState(),view={sp};
    sp.size={width:width*z,height:244*z};sp.fill=50;
    perf.MEM.avail=perf.MEM.total*.5;
    const rig=spider.hanging(view);
    const actor=find(rig,el=>el.data?.id==="spidey");
    const anchor=find(rig,el=>el.data?.id==="spidey-rig");
    assert.equal(anchor.data.left,width/2);
    const dragRoot=spider.followDrag(proxy(),view);
    actor.events.on_mouse_down({position:{x:100,y:100},local_position:{x:12*z,y:10*z}},ctx);
    now+=32;
    dragRoot.events.on_window_mouse_move({position:{x:165,y:160},local_position:{x:(width/2+32)*z,y:98*z},pressed_button:"left"},ctx);
    assert(sp.drag.moved&&sp.th>0);
    dragRoot.events.on_window_mouse_up({},ctx);
    assert(sp.drag===null&&sp.om!==0);
    const angle=sp.th;
    for(let i=0;i<65;i++){now+=33;spider.spideyTick(sp);}
    assert(Number.isFinite(sp.l)&&Math.abs(angle-sp.th)>.05);
    perf.MEM.avail=perf.MEM.total*.25;
    for(let i=0;i<75;i++){now+=33;spider.spideyTick(sp);}
    assert.equal(spider.shownFill(sp),75);
    const newRig=find(spider.hanging(view),el=>el.data?.id==="spidey-rig");
    assert.equal(newRig.data.left,18+(width-36)*.75);
    assert(existsSync(path.join(root,actor.items[0].data.src.replace("mods/mcu-studio/",""))));
  }
}
// Even an outward fling at the ends of the meter must stay inside the sidebar.
zoom=1;
for(const fill of [0,1,98,100]){
  perf.MEM.avail=perf.MEM.total*(1-fill/100);
  const sp=spider.spideyState();
  Object.assign(sp,{size:{width:240,height:244},fill,l:38,om:5,th:(fill>50?1:-1)*Math.PI/3});
  for(let i=0;i<40;i++){
    now+=33;spider.spideyTick(sp);
    const rig=spider.hanging({sp});
    const origin=find(rig,el=>el.data?.id==="spidey-rig").data.left;
    const box=find(rig,el=>el.data?.id==="spidey").data;
    assert(origin+box.left>=0 && origin+box.left+box.w<=240,"character crosses a sidebar wall");
  }
}
const picker=mod("makda"),kit=mod("kit"),effect=mod("darindx");
kit.restoreCharacterPreset();
assert.equal(kit.character(),"makda");
assert.equal(kit.makdaNum("meter.who",0),1);
assert.equal(kit.makdaNum("panels.size",0),140);
assert.equal(kit.makdaNum("panels.room",0),96);
assert.equal(kit.makdaNum("godi.ring.speed",0),40);
assert.equal(kit.makdaNum("godi.ring.glow",0),100);
assert.equal(kit.makdaNum("darindx.ring.speed",0),260);
assert.equal(mod("appearance").appearanceOn("entrance","makda"),true);
assert.equal(mod("appearance").appearanceOn("entrance","darindx"),true);
assert.equal(kit.makdaOn("panels"),false);
assert.deepEqual(Array.from(picker.CHARACTERS,c=>c.name),["Spider-Man","Dr. Doom","Modi"]);
for(const character of ["godi","darindx"]){
  picker.setCharacter(character);
  assert(kit.makdaOn(character+".meter"));assert(!kit.makdaOn("meter"));
  assert.equal(mod("usage").barTheme().head.includes(character+"/"),true);
  for(const width of [190,340])for(const scale of [1,1.5])for(const fill of [0,22,50,100]){
    zoom=scale;
    const fx=effect.flameState(),size={width:width*scale,height:400*scale};
    perf.MEM.avail=perf.MEM.total*(1-fill/100);fx.fill=fill;
    for(let i=0;i<3;i++){now+=34;effect.flameTick(fx,size);}
    const scene=effect.flameView(fx,size);
    const art=find(scene,el=>el.data?.src?.includes(character+"/figure-"));
    assert(art);
    assert(existsSync(path.join(root,art.data.src.replace("mods/mcu-studio/",""))));
    if(character==="darindx"){
      const core=find(scene,el=>el.data?.id==="doom-beam-core");
      const {FIG}=mod("darindx-art");
      assert.equal(art.data.src,`mods/mcu-studio/darindx/${FIG.file}`);
      assert.equal(art.data.left + FIG.w, width-14);
      assert.equal(FIG.handX,24);
      const points=Array.from(core.data.path.segments,point=>Array.from(point));
      assert.deepEqual(points,[
        ["move_to",art.data.left+FIG.handX,art.data.top+FIG.handY],
        ["line_to",18+(width-36)*fill/100,36+effect.stage()]
      ]);
    }
  }
  zoom=1;
  picker.setAllMakda(false);assert.equal(effect.meterHero(),null);
  picker.setAllMakda(true);assert(effect.meterHero());
}
picker.setCharacter("makda");assert(!kit.makdaOn("panels"));
const popup=new picker.MakdaPanel();
popup.init({}, {timer:{every(){}}});
const control=(id)=>find(popup.render(),el=>el.data?.id===id);
assert(control("pp-makda-game.chai-sw"));
control("pp-set-meter.who-0").events.on_click();assert(!spider.isDuo());
control("pp-set-meter.who-1").events.on_click();assert(spider.isDuo());
control("pp-makda-panels-sw").events.on_click();assert(kit.makdaOn("panels"));
for(const key of ["panels.size","panels.room","panels.sense","panels.over"])assert(control("pp-set-"+key));
control("pp-makda-panels-sw").events.on_click();assert(!kit.makdaOn("panels"));
picker.setCharacter("godi");
for(const key of ["godi.ring.move","godi.ring.speed","godi.ring.glow"])assert(control("pp-set-"+key));
picker.setCharacter("makda");
for(const key of ["makdi","spidey"]){
  const sp=spider.spideyState(),view={sp};sp.size={width:280,height:244};sp.fill=60;
  const rig=spider.hanging(view), actor=find(rig,e=>e.data?.id===key);
  assert(actor);
  const src=actor.items[0].data.src.replace("mods/mcu-studio/","");
  assert(existsSync(path.join(root,src)));
  actor.events.on_mouse_down({position:{x:100,y:90},local_position:{x:10,y:16}},ctx);
  const tracked=spider.followDrag(proxy(),view);now+=32;
  tracked.events.on_window_mouse_move({position:{x:154,y:150},local_position:{x:154,y:150},pressed_button:"left"},ctx);
  tracked.events.on_window_mouse_up({},ctx);assert.equal(sp.drag,null);
  const before=sp.th2;now+=35;spider.spideyTick(sp);assert.notEqual(before,sp.th2);
}
picker.setMakdaNum("meter.who",0);assert(!spider.isDuo());
kit.restoreCharacterPreset();assert.equal(kit.character(),"makda");assert.equal(kit.makdaNum("meter.who",1),0);
for(const frames of [mod("makdi-frames").HER,mod("makdi-frames").HIM]){
  for(const [file] of Object.values(frames))assert(existsSync(path.join(root,"makdi",file)));
}
// Reject a drag that swaps the decoded image or exposes a neighboring pose.
function crop(actor){
  assert(actor && Object.hasOwn(actor.data,"overflow_hidden"),"missing clip around the actor");
  const {left,top,w,h,src}=actor.items[0].data;
  assert(src.includes("/swing-sheets/"));
  assert(left<=0 && top<=0 && actor.data.w-left<=w+.001 && actor.data.h-top<=h+.001);
  return {source:src,offset:[left,top].join(",")};
}
function checkDragFrames(frames){
  assert.equal(new Set(frames.map(f=>f.source)).size,1,"image changed during drag");
  assert(new Set(frames.map(f=>f.offset)).size>1,"pose did not change during drag");
}
for(const duo of [0,1]){
  picker.setMakdaNum("meter.who",duo);
  for(const id of duo?["spidey","makdi"]:["spidey"]){
    const sp=spider.spideyState(),view={sp};sp.size={width:300,height:244};sp.fill=50;
    const actor=()=>find(spider.hanging(view),e=>e.data?.id===id);
    const poses=[crop(actor())],events=spider.followDrag(proxy(),view).events;
    actor().events.on_mouse_down({position:{x:150,y:96},local_position:{x:12,y:17}},ctx);
    for(const x of [225,62,232,90,157]){
      now+=16;events.on_window_mouse_move({pressed_button:"left",position:{x,y:115},local_position:{x,y:115}},ctx);
      poses.push(crop(actor()));
    }
    events.on_window_mouse_up({},ctx);
    for(let i=0;i<15;i++){now+=33;spider.spideyTick(sp);poses.push(crop(actor()));}
    checkDragFrames(poses);
  }
}
const center=mod("hang");picker.setMakda("panels",true);
for(const over of [0,1])for(const size of [54,101,140]){
  picker.setMakdaNum("panels.over",over);picker.setMakdaNum("panels.size",size);
  const h=center.hangState(),view={hang:h};
  h.t=1;h.size={width:1000,height:300};
  const actor=()=>find(over?center.hangOverView(view):center.hanging(view).him,e=>e.data?.id==="hang-spidey");
  const poses=[crop(actor())],events=center.hangDrag(proxy(),view).events;
  actor().events.on_mouse_down({position:{x:500,y:90},local_position:{x:20,y:20}},ctx);
  for(const x of [780,230,860,300,530]){
    now+=33;events.on_window_mouse_move({pressed_button:"left",position:{x,y:100},local_position:{x,y:100}},ctx);
    center.hangTick(h,over?"over":"bar");poses.push(crop(actor()));
  }
  events.on_window_mouse_up({},ctx);
  for(let i=0;i<20;i++){now+=33;center.hangTick(h,over?"over":"bar");poses.push(crop(actor()));}
  checkDragFrames(poses);
}
console.log("PASS: stable image across drag reversals and release, meter solo/duo, three center sizes, inline and overlay");
const layout=JSON.parse(readFileSync(new URL("../layouts/mcu-command.json",import.meta.url)));
assert(layout.children.find(node=>node.id==="chai-break").hidden);
console.log("PASS: native module graph, macOS sample, solo and duo pointer physics, all original characters, effects, switches, presets and asset paths");

const {DoomEntrance}=mod("doom-entrance");
const {playPendingEntrance}=mod("takeoff");
settings.set("layout","mcu-command");
postponeTheme=true;
nativeThemeName="mcu-spider";
perf.MEM.pressure=false;
settings.set("mcu2.character","makda");
viewProps.overlay="character-picker";
const doomTile=find(popup.render(),el=>el.data?.id==="pp-char-darindx");
doomTile.events.on_click();
assert.equal(overlays.at(-1).id,"character-picker");
assert(actions.some(a=>a.command==="app.theme"&&a.args.name==="mcu-doom"));
now+=270;playPendingEntrance();
assert.equal(overlays.at(-1).id,"character-picker");
nativeThemeName="mcu-doom";
app.active=false;playPendingEntrance();
assert.equal(overlays.at(-1).id,"character-picker");
app.active=true;playPendingEntrance();
assert.equal(overlays.at(-2).id,"character-picker");
const spec=overlays.at(-1).spec;
assert.equal(spec.props.role,"doom-entrance");
assert.equal(spec.width,1);
assert.equal(spec.height,1);
const before=overlays.length;
picker.setCharacter("darindx");
playPendingEntrance();assert.equal(overlays.length,before);
settings.set("mcu2.reduceMotion",true);
picker.setCharacter("makda");
picker.setCharacter("darindx");
playPendingEntrance();assert.equal(overlays.length,before);
settings.delete("mcu2.reduceMotion");

// Selecting the active tile can also replay the enabled entrance.
find(popup.render(),el=>el.data?.id==="pp-char-darindx").events.on_click();
now+=160;playPendingEntrance();
assert.equal(overlays.at(-1).spec.props.role,"doom-entrance");
const beforeModi=overlays.length;

// A late theme response must not prevent Modi's entrance from playing.
picker.setCharacter("godi");
now+=300;playPendingEntrance();assert.equal(overlays.length,beforeModi);
now+=360;playPendingEntrance();assert.equal(overlays.at(-1).spec.props.role,"takeoff");
playPendingEntrance();assert.equal(overlays.length,beforeModi+1);
postponeTheme=false;

let cancelled=0;
const entranceCtx={...ctx,timer:{every(interval){assert.equal(interval,33);return {cancel(){cancelled++;}};}}};
const entrance=new DoomEntrance();
viewProps.overlay="doom-overlay";
entrance.init(viewProps,entranceCtx);
entrance.render().events.on_size_change({width:1200,height:800},ctx);
const sprite=el=>el.data?.src?.endsWith("/darindx/entrance.png");
const intro=find(entrance.render(),sprite);
assert(existsSync(path.join(root,intro.data.src.replace("mods/mcu-studio/",""))));
now+=1900;
const climax=entrance.render();
const art=find(climax,sprite);
assert(art.data.top<intro.data.top && art.data.opacity>0.9);
assert(find(climax,el=>el.data?.id==="doom-entrance-title"));
assert(find(climax,el=>el.data?.path?.segments?.some(([op])=>op==="cubic_bezier_to")));
assert(find(climax,el=>typeof el.data?.color==="string" && el.data.color.startsWith("#ceffc1")));
const finale=el=>el.data?.id==="doom-finale";
assert(!find(climax,finale));
now+=1400;
const departure=entrance.render();
assert(find(departure,finale));
assert(find(departure,sprite).data.opacity<art.data.opacity);
now+=500;
const held=find(entrance.render(),finale);
assert(find(held,el=>el.items?.includes("Hell Answers")));
assert(find(held,el=>el.items?.includes("to me")));
entrance.tick(ctx);
assert.equal(cancelled,0);
now+=1000;entrance.tick(ctx);
assert.equal(overlays.at(-1).id,"doom-overlay");
assert.equal(cancelled,1);

const skipped=new DoomEntrance();
skipped.init(viewProps,entranceCtx);
skipped.render().events.on_mouse_down({},ctx);
assert.equal(cancelled,2);
assert.equal(overlays.at(-1).id,"doom-overlay");
const hidden=new DoomEntrance();
hidden.init(viewProps,entranceCtx);
app.visible=false;hidden.tick(ctx);app.visible=true;
assert.equal(cancelled,3);
const stalled=new DoomEntrance();
stalled.init(viewProps,entranceCtx);
now+=1100;stalled.tick(ctx);
assert.equal(cancelled,4);
console.log("PASS: Dr. Doom selection opens the full-window scene, animation renders, reduced motion skips it, and timer and overlay close");

const {SpiderEntrance}=mod("spider-entrance");
settings.set("mcu2.character","darindx");
viewProps.overlay="character-picker";
find(popup.render(),el=>el.data?.id==="pp-char-makda").events.on_click();
now+=160;playPendingEntrance();
assert.equal(overlays.at(-2).id,"character-picker");
assert.equal(overlays.at(-1).spec.props.role,"spider-entrance");
const spiderEntrance=new SpiderEntrance();
viewProps.overlay="spider-overlay";
spiderEntrance.init(viewProps,entranceCtx);
for (const [width,height] of [[500,900],[1200,800],[1800,650]]) {
  spiderEntrance.render().events.on_size_change({width,height},ctx);
  const anchor=[width*0.94,height*0.065];
  const line=el=>el.data?.path?.segments?.length===2;
  const shot=find({items:spiderEntrance.scene(0.36)},line);
  const shotTip=shot.data.path.segments[1];
  assert(shotTip[1]<anchor[0] && shotTip[1]>spiderEntrance.swing(0.36,anchor).hand[0]);
  const xs=[], assetSources=new Set();
  for(const time of [0.57,0.96,1.41,1.8,2.08]){
    const scene={items:spiderEntrance.scene(time)};
    const silk=find(scene,line);
    const [start,end]=silk.data.path.segments;
    const pose=spiderEntrance.swing(time,anchor);
    assert.deepEqual(Array.from(start),["move_to",...anchor]);
    assert.deepEqual(Array.from(end),["line_to",...pose.webTip]);
    const actor=find(scene,el=>el.data?.id==="spider-entrance-swing");
    const {w,h,left,top,src}=actor.items[0].data;
    assert(actor.data.w-left<=w+0.001 && actor.data.h-top<=h+0.001);
    assetSources.add(src);
    xs.push(pose.hand[0]);
  }
  assert.equal(assetSources.size,1);
  assert(xs.every((x,i)=>i===0||x>xs[i-1]));
  const quote=el=>el.data?.id==="spider-entrance-quote";
  assert(!find({items:spiderEntrance.scene(2.3)},quote));
  const finale=find({items:spiderEntrance.scene(3.2)},quote);
  for(const line of ["With great power","comes great","responsibility"])assert(find(finale,el=>el.items?.includes(line)));
  assert(!find({items:spiderEntrance.scene(3.2)},el=>el.data?.id==="spider-entrance-swing"));
  for(const asset of spiderEntrance.assets)assert(existsSync(path.join(root,asset.replace("mods/mcu-studio/",""))));
}
now+=5100;spiderEntrance.tick(ctx);
assert.equal(cancelled,5);
assert.equal(overlays.at(-1).id,"spider-overlay");
console.log("PASS: Spider-Man selection, corner shot, joined web, moving sprite, quote reveal, and automatic close");

const appearance=mod("appearance"), {FrameStrip}=mod("frame");
liveLayout=structuredClone(layout);
settings.set("layout","mcu-command");
const sidebar=kit.find(liveLayout,"sidebar");
sidebar.size.px=271;
const stack=kit.find(liveLayout,"panel-body");
stack.active="changes";
for(const [id,name,file] of [
  ["makda","mcu-spider","spider-emblem.png"],
  ["darindx","mcu-doom","doom-emblem.png"],
  ["godi","mcu-modi","project-lotus.svg"],
]){
  settings.set("mcu2.character",id);
  appearance.applyAppearance();
  assert.equal(nativeThemeName,name);
  assert.equal(liveLayout.theme.dark,"mcu-spider");
  const palette=JSON.parse(readFileSync(new URL(`../themes/${name}.json`,import.meta.url)));
  assert.equal(palette.ansi.length,16);
  const surfaces=["canvas","chrome","surface","popover","raised","hover","selected","border","input"];
  for(const key of surfaces){
    const channel=palette.colors[key].slice(1,3);
    assert.equal(palette.colors[key],"#"+channel.repeat(3));
    assert(Number.parseInt(channel,16)<64);
  }
  assert.equal(palette.colors.accent,appearance.appearance().accent);
  const badge=find(kit.emblem("project",28),node=>node.data?.src?.endsWith(file));
  assert(badge && existsSync(path.join(root,badge.data.src.replace("mods/mcu-studio/",""))));
  assert.equal(kit.find(liveLayout,"sidebar").size.px,271);
  assert.equal(kit.find(liveLayout,"panel-body").active,"changes");
  assert.equal(kit.find(liveLayout,"build-term").content.pane.focus.color,"accent");
  const count=actions.length;
  appearance.applyAppearance();assert.equal(actions.length,count);
}
settings.set("mcu2.character","darindx");
const controls=popup.render();
const switchFor=id=>find(controls,el=>el.data?.id===`mcu-appearance-${id}`);
switchFor("palette").events.on_click();assert.equal(nativeThemeName,"mcu-neutral");
switchFor("emblems").events.on_click();assert(kit.emblem("project",28).data.src.endsWith("/project.svg"));
settings.set("mcu2.character","makda");assert(appearance.appearanceOn("emblems"));
settings.set("mcu2.character","darindx");
settings.set("mcu2.reduceMotion",true);
for(const side of ["t","l","r","b"]){
  const frame=new FrameStrip(), horiz=side==="t"||side==="b";
  frame.init({side},entranceCtx);
  frame.sized({width:horiz?640:18,height:horiz?18:420},ctx);
  assert(find(frame.render(),el=>el.type==="paint"&&el.data.color.startsWith("#e9cb8b")));
  assert.equal(frame.tick(),false);
  picker.setMakda("darindx.ring",false);assert.equal(frame.render().items.length,0);
  picker.setMakda("darindx.ring",true);
}
settings.delete("mcu2.reduceMotion");
const frame=new FrameStrip();frame.init({side:"t"},entranceCtx);
frame.sized({width:640,height:18},ctx);
assert.equal(frame.tick(),true);assert.equal(frame.tick(),false);
now+=100;assert.equal(frame.tick(),true);
console.log("PASS: per-hero workspace themes, badges, settings, layout preservation, and four Doom ring sides");


const data=mod("briefing-data"), {Briefing,openBriefing}=mod("briefing");
const program={name:"Codex",key:"codex"};
const tab={id:"tab-1",name:"Develop",active:true};
const project={id:"workspace",active:true,name:"Herdr MCU",tabs:[tab],folder:path.join(root,"../..")};
live.spaces=[project];
live.agents=[
  {address:"t1",pane:"pane-1",tab:tab.id,program,status:"done",tab_name:tab.name,space_name:project.name,seq:12},
  {address:"t2",pane:"pane-2",tab:tab.id,program,status:"blocked",tab_name:tab.name,space_name:project.name,seq:10},
];
live.panes=[
  {pane:"pane-1",terminal:"t1",tab:tab.id,program,focused:true,cwd:project.folder},
  {pane:"pane-2",terminal:"t2",tab:tab.id,program}
];
live.terminals=[{address:"t1",pid:101},{address:"t2",pid:102}];
const localSample="p301\ncnode\nf20\ntIPv4\nn127.0.0.1:5173\nn127.0.0.1:5173\n"
  +"f21\ntIPv6\nn[::1]:5173\np404\ncdaemon\nf8\ntIPv4\nn*:5432\np505\nccurl\nf1\ntIPv4\nn127.0.0.1:9->127.0.0.1:8080";
const mapped=data.attachListeners(data.parseListeners(localSample),data.parseParents("101 1\n102 101\n301 102\n404 1"),[["t1",101],["t2",102]]);
assert.equal(mapped.length,3);
assert.equal(mapped[0].terminal,"t2");
assert.equal(mapped[1].terminal,"t2");
assert.equal(mapped[2].terminal,null);
assert.equal(data.browserURL(mapped[0]),"http://127.0.0.1:5173/");
assert.equal(data.browserURL(mapped[1]),"http://[::1]:5173/");
assert.equal(data.browserURL({...mapped[0],host:"8.8.8.8"}),null);
assert.equal(data.browserURL({...mapped[0],port:90000}),null);

const spawnQueue=[];
const uiCtx={...ctx,spawn:fn=>spawnQueue.push(fn(uiCtx))};
const requests=[];
stubExec=(cmd,args)=>{
  requests.push([cmd,...args]);
  if(cmd==="/usr/sbin/lsof")return {code:0,stdout:localSample};
  if(cmd==="/bin/ps")return {code:0,stdout:"101 1\n102 101\n301 102\n404 1"};
  if(cmd==="git")return {code:0,stdout:"# branch.head main\0# branch.upstream origin/main\0# branch.ab +2 -1\0? changes.js\0"};
  if(cmd==="/usr/bin/curl")return {code:0,stdout:"200"};
  if(cmd==="/usr/bin/open")return {code:0,stdout:""};
};
let model=data.briefingModel();
assert.equal(model.attention[0].address,"t2");
assert.equal(model.nodes[0].tab.name,"Develop");
openBriefing();assert.equal(overlays.at(-1).spec.props.role,"briefing");
viewProps.overlay="briefing";
const briefing=new Briefing();
briefing.init(viewProps,uiCtx);
await Promise.all(spawnQueue.splice(0));
assert.equal(briefing.repository.changed,1);
assert.equal(briefing.repository.ahead,2);
assert.equal(briefing.snapshot.rows.filter(l=>l.terminal==="t2").length,2);
const overview=briefing.render();
assert(find(overview,e=>e.items?.includes("1 agent needs your input")));
assert(find(overview,e=>e.items?.includes("Ready to review")));
find(overview,e=>e.data?.id==="briefing-agent-t2").events.on_click();
assert.equal(actions.at(-1).command,"agent.focus");
assert.equal(actions.at(-1).args.terminal,"t2");
briefing.tab="map";briefing.width=900;
const map=briefing.render();
assert(find(map,e=>e.items?.includes(":5173")));
assert(!find(map,e=>e.items?.includes(":5432")));
find(map,e=>e.data?.id==="briefing-pane-pane-2").events.on_click();
assert.equal(actions.at(-1).command,"pane.focus");
assert.equal(actions.at(-1).args.pane,"pane-2");
assert.equal(await data.openLocalWeb(mapped[0]),null);
assert.deepEqual(requests.at(-1),["/usr/bin/open","http://127.0.0.1:5173/"]);
assert(requests.at(-2).includes("--head"));
briefing.close();
stubExec=undefined;
console.log("PASS: Briefing attention and Git summary, verified socket ancestry, keyboard entry command, pane navigation, and loopback HTTP check");

const actualRepo=await data.reviewWorkspace({cwd:path.join(root,"../.."),on:null});
assert.equal(actualRepo.state,"ready");
const {createServer}=await import("node:net");
const listener=createServer();
let bound=false;
try {
  await new Promise((resolve,reject)=>{
    listener.once("error",reject);
    listener.listen(0,"127.0.0.1",resolve);
  });
  bound=true;
  live.terminals=[{address:"t1",pid:process.pid}];
  const sample=await data.collectListeners([model.nodes[0]]);
  const port=listener.address().port;
  assert(sample.rows.some(row=>row.port===port && row.terminal==="t1"));
  console.log("PASS: real macOS lsof and ps mapping for a disposable loopback listener, and real Git status");
} catch (error) {
  if (bound || !["EPERM","EACCES"].includes(error.code)) throw error;
  console.log("Live loopback binding denied by the environment. Git and simulated listener mapping passed.");
} finally {
  if(bound) await new Promise(resolve=>listener.close(resolve));
}
