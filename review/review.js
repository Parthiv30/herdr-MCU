'use strict';
const $=id=>document.getElementById(id);
const spider=rigModules['./spidey.js'],hero=rigModules['./darindx.js'];
const sp=spider.spideyState(),fx=hero.flameState(),view={sp};
const drag=spider.followDrag(drawing('box'),view);
const ctx=$('scene').getContext('2d'),images=new Map();
const inputContext={notify:schedule,stop_propagation(){}};
let actor,frame,last=0,sessionTab='Session',mode='Build',staged=false;
const preset=rigModules['./character-preset.js'].characterPreset;
demo.hero=preset.character;demo.parts={...preset.makda};
demo.numbers={"darindx.ring.glow":70,"darindx.ring.speed":180,"darindx.ring.move":1,...preset.makdaSet};
const heroes=rigModules['./appearance.js'].HERO_APPEARANCE;
const appearanceChoices={};
const appearanceOn=(key)=>appearanceChoices[demo.hero]?.[key]!==false;
const portraits={makda:'usage/head-24.png',darindx:rigModules['./darindx-art.js'].PORTRAIT,godi:'godi/head-64.png'};
const kit=reviewHost['./kit.js'];
const cast={};

function bitmap(src,x,y,w,h){
  if(!images.has(src)){
    const img=new Image();
    images.set(src,img);img.onload=schedule;img.src='../'+src;
  }
  const img=images.get(src);
  if(img.complete&&img.naturalWidth)ctx.drawImage(img,x,y,w,h);
}
function paintNode(layer,x=0,y=0,w=0,h=0){
  const p=layer.props; x+=p.left||0;y+=p.top||0;w=p.w??p.size??w;h=p.h??p.size??h;
  if(layer.type==='image'){bitmap(p.src,x,y,w,h);return;}
  if(layer.type==='path'){
    const shape=p.path,points=shape.add_polygon,segments=shape.segments;
    ctx.save();ctx.translate(x,y);ctx.beginPath();
    if(points?.length){
      points.forEach(([a,b],i)=>ctx[i?'lineTo':'moveTo'](a,b));ctx.closePath();
      if(Array.isArray(p.color)){
        const grad=ctx.createLinearGradient(0,0,Math.max(1,w),h);
        grad.addColorStop(0,p.color[0]);grad.addColorStop(1,p.color[1]);ctx.fillStyle=grad;
      }else ctx.fillStyle=p.color;
      ctx.fill();
    }else if(segments){
      const coord=(v,span)=>typeof v==='string'?parseFloat(v)*span/100:v;
      for(const [op,a,b] of segments)ctx[op==='move_to'?'moveTo':'lineTo'](coord(a,w),coord(b,h));
      ctx.lineWidth=shape.stroke||1;ctx.strokeStyle=p.color;ctx.stroke();
    }
    ctx.restore();
  }else if(p.bg&&p.size){ctx.beginPath();ctx.arc(x+w/2,y+h/2,w/2,0,Math.PI*2);ctx.fillStyle=p.bg;ctx.fill();}
  if(p.clip){ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();}
  for(const item of layer.items)paintNode(item,x,y,w,h);
  if(p.clip)ctx.restore();
}
function schedule(){if(!frame&&!document.hidden&&!demo.focus)frame=requestAnimationFrame(draw);}
function draw(time){
  frame=0;
  if(document.hidden||demo.focus)return;
  if(time-last<30){schedule();return;}
  last=time;
  const width=$('stage').clientWidth,height=$('stage').clientHeight,ratio=devicePixelRatio||1;
  const c=$('scene');
  if(c.width!==Math.round(width*ratio)||c.height!==Math.round(height*ratio)){
    c.width=Math.round(width*ratio);c.height=Math.round(height*ratio);
    c.style.width=width+'px';c.style.height=height+'px';
  }
  ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,width,height);
  sp.size={width,height};sp.still=demo.reduced;
  let shown=demo.ram;
  if(kit.makdaOn('meter')){
    spider.spideyTick(sp);shown=spider.shownFill(sp);
    const rig=spider.hanging(view);
    for(const part of rig.items){
      if(part.type==='image')continue;
      paintNode(part,rig.props.left,rig.props.top);
      const id=part.props.id==='spidey'?'actor':part.props.id==='makdi'?'partner':null;
      if(id){
        cast[id]=part;
        Object.assign($(id).style,{left:(rig.props.left+part.props.left)+'px',top:(rig.props.top+part.props.top)+'px',width:part.props.w+'px',height:part.props.h+'px'});
      }
    }
  }else if(hero.meterHero()){
    if(demo.reduced)fx.fill=demo.ram;else hero.flameTick(fx,sp.size);
    shown=hero.flameFill(fx);paintNode(hero.flameView(fx,sp.size));
  }
  $('fill').style.width=shown+'%';$('percent').textContent=Math.round(shown)+'%';
  if(!demo.reduced&&(hero.meterHero()||(kit.makdaOn('meter')&&!spider.settled(sp)&&(!sp.drag||spider.isDuo()))))schedule();
}
const pointer=e=>({position:{x:e.clientX,y:e.clientY}});
for(const id of ['actor','partner']){
const control=$(id);
control.onpointerdown=e=>{
  const actor=cast[id];
  if(e.button!==0||!actor)return;
  const r=control.getBoundingClientRect();
  actor.events.on_mouse_down({...pointer(e),local_position:{x:e.clientX-r.left,y:e.clientY-r.top}},inputContext);
  control.setPointerCapture(e.pointerId);
};
control.onpointermove=e=>{
  if(!sp.drag)return;
  const r=$('stage').getBoundingClientRect();
  drag.events.on_window_mouse_move({...pointer(e),pressed_button:'left',local_position:{x:e.clientX-r.left,y:e.clientY-r.top}},inputContext);
};
control.onpointerup=control.onpointercancel=control.onlostpointercapture=()=>{
  if(sp.drag)drag.events.on_window_mouse_up({},inputContext);
};
control.onkeydown=e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();if(id==='partner')sp.om2=2;else sp.om=2;schedule();}};
}
$('ram').oninput=e=>{demo.ram=+e.target.value;sync();};
new ResizeObserver(schedule).observe($('stage'));
document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelAnimationFrame(frame);frame=0;}else schedule();});
function sync(){
  const selected=heroes[demo.hero];
  const theme=reviewPalettes[appearanceOn('palette')?selected.theme.substring(4):'neutral'];
  const {canvas,chrome,surface,raised,border,selected:tint,accent,popover,muted}=theme.colors;
  const css={canvas,chrome,surface,raised,border,tint,a:accent,popover,muted,terminal:theme.background,secondary:selected.secondary};
  for(const [key,value] of Object.entries(css))document.documentElement.style.setProperty('--'+key,value);
  $('brand-emblem').src='../mods/mcu-studio/'+(appearanceOn('emblems')?selected.emblem:'brand/session.svg');
  $('project-emblem').src='../mods/mcu-studio/'+(appearanceOn('emblems')?(demo.hero==='godi'?'brand/project-lotus.svg':selected.emblem):'brand/project.svg');
  $('actor').hidden=!kit.makdaOn('meter');
  $('partner').hidden=$('actor').hidden||!spider.isDuo();
  $('stage').style.height=(198+hero.stage())+'px';
  $('memory').style.top=hero.stage()+'px';
  $('memory').classList.toggle('doom-meter',kit.makdaOn('darindx.meter'));
  const ring=appearanceOn('ring')&&!demo.focus&&(demo.hero==='makda'||kit.makdaOn(demo.hero+'.ring'));
  $('terminal-frame').dataset.ring=ring?demo.hero:'none';
  const alpha=demo.numbers[demo.hero+'.ring.glow']??72;
  $('terminal-frame').style.setProperty('--ring-alpha',alpha+'%');
  $('terminal-frame').classList.toggle('ring-moves',ring&&Boolean(demo.numbers[demo.hero+'.ring.move'])&&!demo.reduced);
  $('terminal-frame').style.setProperty('--ring-speed',String(500/(demo.numbers[demo.hero+'.ring.speed']??200))+'s');
  $('panel-spider').hidden=!kit.makdaOn('panels');
  $('panel-spider').style.height=demo.numbers['panels.size']+'px';
  $('panel-spider').style.top=demo.numbers['panels.room']/3+'px';
  panel();
  $('themes').textContent=selected.name+' ▾';
  $('focusInfo').textContent=demo.focus?' · RAM '+demo.ram+'% · Codex 68% left':'';
  schedule();
}
const detail=(a,b)=>'<div class="detail"><span>'+a+'</span><b>'+b+'</b></div>';
const button=(id,text)=>'<button class="outline" id="'+id+'">'+text+'</button>';
function panel(){
  if(sessionTab==='Session'){
    $('panel').innerHTML='<h2>Workspace</h2>'+detail('Project','command-center')+detail('Branch','main')+detail('Terminals','2')+'<h2>Codex usage</h2>'+detail('5-hour window','68% left')+'<div class="line"><i style="width:68%"></i></div><small>Resets 6 Dec 2026 · 18:45 IST</small>'+detail('Weekly','42% left')+'<div class="line"><i style="width:42%"></i></div><small>Resets 10 Dec 2026 · 10:30 IST</small><h2>Development ports</h2>'+detail('localhost:5173','node')+button('ports','Inspect ports');
    if(kit.makdaOn(demo.hero==='makda'?'usage':demo.hero+'.usage')){
      for(const bar of $('panel').querySelectorAll('.line i'))bar.innerHTML='<img class="quota-face" alt="" src="../mods/mcu-studio/'+(appearanceOn('emblems')?heroes[demo.hero].emblem:portraits[demo.hero])+'">';
    }
    $('ports').onclick=()=>openModal('Active ports',detail('5173 · TCP · 127.0.0.1','node · PID 4412')+detail('5432 · TCP · 127.0.0.1','postgres · PID 882')+'<p class="note">Sample processes and listeners</p>');
  }else if(sessionTab==='Files'){
    $('panel').innerHTML='<h2>command-center</h2>'+['▾  src','　 memory.ts','　 layout.ts','▸  test','　 README.md'].map(v=>'<div class="row">'+v+'</div>').join('');
  }else{
    $('panel').innerHTML='<h2>Source control</h2>'+detail('Branch','main')+detail('Remote','origin/main')+'<h2>'+(staged?'Staged changes':'Changes')+'</h2>'+detail('src/memory.ts','M')+button('stageBtn',staged?'Unstage file':'Stage file')+button('diff','View diff')+'<h2>History</h2>'+detail('a28bf7a','Tighten meter spacing')+'<p class="note">Git actions in this review affect demo state only.</p>';
    $('stageBtn').onclick=()=>{staged=!staged;panel()};
    $('diff').onclick=()=>openModal('src/memory.ts','<pre><i>@@ updateMeter</i>\n− drawBar(used)\n<b>+ drawBar(used / total)</b></pre>');
  }
}
function openModal(title,body){
  $('modal').innerHTML='<h1>'+title+'</h1>'+body;
  if(!$('dialog').open)$('dialog').showModal();
}
function showThemes(){
  const id=demo.hero;
  const cards=Object.entries(heroes).map(([key,{name,emblem}])=>'<button class="card '+(id===key?'chosen':'')+'" data-key="'+key+'"><img alt="" src="../mods/mcu-studio/'+emblem+'"><strong>'+name+'</strong></button>').join('');
  const toggle=(key,label,checked)=>'<label class="effect-option">'+label+'<input type="checkbox" data-part="'+key+'" '+(checked?'checked':'')+'></label>';
  const settings=(key,label,min,max,step)=>'<label class="effect-option">'+label+' <output>'+demo.numbers[key]+'</output><input data-number="'+key+'" type="range" value="'+demo.numbers[key]+'" min="'+min+'" max="'+max+'" step="'+step+'"></label>';
  const switchOf=(key,label)=>toggle(key,label,Boolean(demo.numbers[key]));
  const parts=id==='makda'?['meter','panels','usage']:[id+'.meter',id+'.usage',id+'.ring'];
  const labels=['On the memory meter',...(id==='makda'?['Holding the side panels','On the plan usage card']:['On the plan usage card',heroes[id].ring])];
  let controls='<h2>Appearance</h2>'+toggle('appearance.palette','Workspace palette',appearanceOn('palette'))
    +toggle('appearance.emblems','Character emblems',appearanceOn('emblems'))
    +(id==='makda'?toggle('appearance.ring','Web ring',appearanceOn('ring')):'')
    +'<h2>Effects</h2>'+toggle('all','All of '+heroes[id].name,parts.some(kit.makdaOn));
  parts.forEach((key,i)=>{
    controls+=toggle(key,labels[i],kit.makdaOn(key));
    if(!kit.makdaOn(key))return;
    if(key==='meter')controls+='<label class="effect-option">Who hangs from the meter <select id="who"><option value="0">Spider-Man</option><option value="1" '+(spider.isDuo()?'selected':'')+'>With Gwen Stacy</option></select></label>';
    if(key==='panels')controls+=switchOf('panels.sense','Spidey Sense')+switchOf('panels.over',"Over Claude Code’s text")+settings('panels.size','Size (px)',40,160,4)+settings('panels.room','Room to move (px)',0,96,4);
    if(key===id+'.ring')controls+=switchOf(key+'.move',id==='godi'?'Moving energy':'Moving sigils')+settings(key+'.speed','Speed (px/s)',40,id==='godi'?600:500,20)+settings(key+'.glow','Brightness (%)',20,100,5);
  });
  openModal('MCU','<div id="cards" class="original">'+cards+'</div><div id="controls">'+controls+'</div>');
  $('cards').onclick=e=>{const key=e.target.closest('[data-key]')?.dataset.key;if(key){demo.hero=key;sync();showThemes();}};
  $('controls').oninput=e=>{
    const el=e.target,key=el.dataset.part,num=el.dataset.number;
    if(num){demo.numbers[num]=+el.value;el.previousElementSibling.textContent=el.value;}
    else if(el.id==='who')demo.numbers['meter.who']=+el.value;
    else if(key?.startsWith('appearance.'))(appearanceChoices[id]??={})[key.split('.')[1]]=el.checked;
    else if(key==='all')parts.forEach(k=>demo.parts[k]=el.checked);
    else if(parts.includes(key))demo.parts[key]=el.checked;
    else if(key)demo.numbers[key]=Number(el.checked);
    sync();if(!num)showThemes();
  };
}
$('themes').onclick=showThemes;
$('memory').onclick=()=>openModal('Memory',detail('Physical RAM','32 GB')+detail('Used',(32*demo.ram/100).toFixed(1)+' GB')+detail('Pressure','Normal')+'<h2>Processes</h2>'+detail('Code · PID 708','802 MB')+detail('node · PID 4412 · :5173','284 MB')+detail('postgres · PID 882 · :5432','78 MB')+'<p class="note">Demonstration values. Drag the sample memory slider to move the meter attachment.</p>');
$('focus').onclick=()=>{demo.focus=!demo.focus;$('app').classList.toggle('focused',demo.focus);$('focus').textContent=demo.focus?'Exit focus':'Focus';sync();};
const modes={
  Build:'<b>command-center</b> <i>main</i>  ~\n❯ pnpm dev\n\n  <b>VITE</b>   ready in 182 ms\n\n  ➜  Local   http://localhost:5173/\n\n<i>14:26:41</i>   watching for file changes',
  Changes:'<i>Working tree</i>\n\nM  src/memory.ts\n\n@@ updateMeter\n− drawBar(used)\n<b>+ drawBar(used / total)</b>',
  Activity:'<i>Workspace activity</i>\n\n14:26  Development server ready\n14:25  Codex attached to command-center\n14:22  Switched to main'
};
function tabs(id,select){$(id).onclick=e=>{if(e.target.tagName!=='BUTTON')return;$(id).querySelector('.active').classList.remove('active');e.target.classList.add('active');select(e.target.textContent);};}
tabs('modes',v=>{$('term').innerHTML=modes[v];});tabs('tabs',v=>{sessionTab=v;panel();});
for(const [id,varName,side] of [['lg','--lw',1],['rg','--rw',-1]]){
  const grip=$(id);let start,size;
  const resize=delta=>document.documentElement.style.setProperty(varName,Math.max(160,Math.min(480,size+delta))+'px');
  const width=()=>$(id==='lg'?'left':'right').clientWidth;
  grip.onpointerdown=e=>{start=e.clientX;size=width();grip.setPointerCapture(e.pointerId);};
  grip.onpointermove=e=>{if(grip.hasPointerCapture(e.pointerId))resize((e.clientX-start)*side);};
  grip.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){size=width();resize((e.key==='ArrowLeft'?-10:10)*side);}};
}
$('term').innerHTML=modes.Build;panel();sync();
