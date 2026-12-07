// Exercise the drawing adapter and review controls without a window server.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync,existsSync} from 'node:fs';
const files=new URL('../review/',import.meta.url);
const html=readFileSync(new URL('index.html',files),'utf8');
const nodes=new Map();
const context2d=new Proxy({}, {get:(_,key)=>key==='createLinearGradient'?()=>({addColorStop(){}}):()=>{}});
function get(id){
  if(!nodes.has(id))nodes.set(id,{
    style:{setProperty(k,v){this[k]=v}},dataset:{},clientWidth:240,clientHeight:198,classList:{toggle(){},add(){},remove(){}},
    getContext:()=>context2d,querySelectorAll:()=>[],querySelector:()=>get('selector'),addEventListener(){},
    setPointerCapture(){},getBoundingClientRect:()=>({left:0,top:0}),
    showModal(){this.open=true},close(){this.open=false}
  });
  return nodes.get(id);
}
let now=1000,cb,drawn=0;
class Clock extends Date{static now(){return now}}
class Image{
  set src(src){assert(existsSync(new URL(src,files)),src);this.complete=true;this.naturalWidth=20;drawn++}
}
const env=vm.createContext({document:{getElementById:get,documentElement:get('doc'),addEventListener(){}},
  Date:Clock,console,Image,matchMedia:()=>({matches:false}),requestAnimationFrame:fn=>{cb=fn;return 1},
  devicePixelRatio:2,ResizeObserver:class{observe(){}}});
env.window=env;
for(const [,file] of html.matchAll(/<script src="([^"]+)"/g)){
  vm.runInContext(readFileSync(new URL(file,files),'utf8'),env,{filename:file});
}
const run=code=>vm.runInContext(code,env);
const tick=()=>{now+=35;const next=cb;cb=null;next?.(now);};
tick();
assert.equal(get('percent').textContent,'62%');
assert.equal(run("demo.hero"),"makda");
assert.equal(get('doc').style['--chrome'],'#101010');
assert.equal(get('doc').style['--a'],'#fa6876');
assert(get('brand-emblem').src.endsWith('/spider-emblem.png'));
assert(!get('partner').hidden);
get('actor').onpointerdown({button:0,clientX:15,clientY:15,pointerId:1});
get('actor').onpointermove({clientX:180,clientY:105});
assert(run('sp.drag.moved'));
get('actor').onpointerup();tick();assert(run('sp.drag===null && sp.om!==0'));
for(const key of ['darindx','godi']){
  run('demo.hero='+JSON.stringify(key)+';sync()');tick();assert(get('actor').hidden);
}
assert.equal(get('doc').style['--a'],'#ffa472');
assert(get('brand-emblem').src.endsWith('/session-lotus.svg'));
run("demo.hero='darindx';sync()");
assert.equal(get('doc').style['--chrome'],'#101010');
assert.equal(get('doc').style['--a'],'#8eea71');
assert(get('brand-emblem').src.endsWith('/doom-emblem.png'));
assert.equal(get('terminal-frame').dataset.ring,'darindx');
get('themes').onclick();
assert(get('modal').innerHTML.includes('Moving sigils'));
get('controls').oninput({target:{dataset:{part:'appearance.palette'},checked:false}});
assert.equal(get('doc').style['--chrome'],'#101010');
assert.equal(get('doc').style['--a'],'#b1c8e5');
get('ram').oninput({target:{value:'85'}});
for(let i=0;i<80;i++)tick();
assert.equal(get('percent').textContent,'85%');
get('tabs').onclick({target:{tagName:'BUTTON',textContent:'Git',classList:{add(){}}}});
get('stageBtn').onclick();assert(get('panel').innerHTML.includes('Staged changes'));
get('memory').onclick();assert(get('modal').innerHTML.includes('27.2 GB'));
get('themes').onclick();assert(get('modal').innerHTML.includes('Dr. Doom'));
get('focus').onclick();assert(get('focusInfo').textContent.includes('85%'));
assert(drawn>=4);
console.log('PASS: offline review entry, referenced textures, drag and release, the exported character roster, RAM slider, Git staging, dialogs and Focus');
