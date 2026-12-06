import { View, div, image } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { appHome, closeOverlay, exec, focused, layout, openOverlay, props, run, setShared, shared, theme, window } from "herdr";
import { characters } from "./characters.js";
import { capacity, gb, listeners, memory, processes } from "./system.js";
import { actions, git, location, snapshot } from "./git.js";

const mod="mcu-command";
const pref=(key,fallback)=>shared("mcu.pref."+key)??fallback;
const overlay=(part,width,height)=>openOverlay({mod,props:{part},kind:"dialog",width,height});
const choice=()=>characters[pref("character","spider")]??characters.spider;
const label=(text,color)=>div().text_color(color).child(text);
const heading=text=>div().font_semibold().text_color(theme().foreground).child(text);
function button(id,text,click){
  const t=theme();
  return div().id(id).flex_none().cursor_pointer().px(7).py(4).rounded(5).bg(t.surface)
    .border_1().border_color(t.border).hover(s=>s.border_color(t.accent).bg(t.selected))
    .on_click(click).child(text);
}
function card(title,...items){
  const t=theme();
  return v_flex().flex_none().gap(6).p(9).rounded(8).bg(t.surface).border_1().border_color(t.border)
    .child(heading(title)).children(items);
}
function row(a,b){
  const t=theme();
  return h_flex().gap(6).justify_between().child(label(a,t.muted)).child(label(b,t.foreground));
}
function box(id){
  return v_flex().id(id).size_full().min_w(0).min_h(0).text_size(12).bg(theme().chrome).text_color(theme().foreground);
}
function node(id,part=layout()){
  if(part?.id===id)return part;
  for(const child of part?.children??[]){
    const found=node(id,child);
    if(found)return found;
  }
  return null;
}
const trans={duration:440,easing:"ease-in-out"};
const historyLine=(values,total)=>values.map(bytes=>"▁▂▃▄▅▆▇█"[Math.min(7,Math.max(0,Math.floor(bytes/total*8)))]).join("");
const conflict=new Set(["DD","AU","UD","UA","DU","AA","UU"]);
const clean=text=>String(text??"").replace(/[\x00-\x08\x0b-\x1f\x7f]/g,"").trim().slice(0,700);
const gitEffect=(kind,arg)=>kind==="commit" ? clean(arg) : String(arg??"");

export default class CommandCenter extends View{
  init(_,cx){
    this.part=props()?.part??"settings";
    this.tab="status";
    this.width=0;
    this.repo=null;
    this.loading=false;
    this.activeRequest=0;
    this.input=InputState.new({placeholder:"Commit message or branch name"});
    if(this.part==="memory"||this.part==="ports"){
      this.search=InputState.new({placeholder:"Search by process, PID or port"});
      this.search.on("change",(_event,cx)=>cx.notify());
    }
    if(this.part==="system"||this.part==="memory"){
      this.refreshMemory(cx);
      cx.timer.every(3500,cx=>this.refreshMemory(cx));
    }
    if(this.part==="right"){
      cx.timer.every(1000,cx=>{
        if(!this.visible())return;
        if(this.tab==="git")this.refreshGit(cx);
        else {
          if(pref("clock","on")==="on"&&!shared("mcu.focus"))cx.notify();
          this.refreshUsage(cx);
        }
      });
    }
    if(this.part==="ports")this.refreshPorts(cx);
    if(this.part==="memory")this.refreshProcesses(cx);
    if(this.part==="system"&&window()?.visible)cx.spawn(async cx=>{
      try {
        const r=await exec("/usr/bin/defaults",["read","com.apple.universalaccess","reduceMotion"],{timeout:1500});
        this.reduceMotion=r.code===0&&["1","true","yes"].includes(r.stdout.trim().toLowerCase());
      } catch(_err) { this.reduceMotion=false; }
      cx.notify();
    });
    if(this.part==="right"||this.part==="settings")this.ports=[];
  }

  visible(){
    if(!window()?.visible)return false;
    if(this.part==="system")return this.width>=120&&!node("mcu-system")?.hidden&&!node("sidebar")?.hidden;
    if(this.part==="right")return !node("mcu-right")?.hidden;
    return true;
  }

  refreshMemory(cx){
    if(this.loading||!this.visible())return;
    this.loading=true;
    cx.spawn(async cx=>{
      try{
        const [metrics,host]=await Promise.all([memory(),capacity()]);
        this.metrics={...metrics,...host};
        this.error=null;
      }catch(err){this.error=clean(err);}
      finally{this.loading=false;cx.notify();}
    });
  }

  refreshProcesses(cx){
    if(this.procLoading||!this.visible())return;
    this.procLoading=true;
    cx.spawn(async cx=>{
      const [inventory,ports]=await Promise.allSettled([processes(),listeners()]);
      this.processes=inventory.status==="fulfilled"?inventory.value:null;
      this.processError=inventory.status==="rejected"?clean(inventory.reason):null;
      this.ports=ports.status==="fulfilled"?ports.value:[];
      this.procLoading=false;
      cx.notify();
    });
  }

  searchControl(t){
    return div().h(28).px(5).rounded(4).border_1().border_color(t.border)
      .child(Input.new(this.search).h_full().text_size(12).text_color(t.foreground));
  }

  refreshPorts(cx){
    if(this.loading||!this.visible())return;
    this.loading=true;
    cx.spawn(async cx=>{
      try{this.ports=await listeners();this.error=null;}
      catch(err){this.error=clean(err);}
      finally{this.loading=false;cx.notify();}
    });
  }

  refreshGit(cx,force=false){
    if(!this.visible()||this.tab!=="git"||this.busy)return;
    const loc=location();
    if(!loc){
      if(this.repo||this.requestKey){this.repo=null;this.requestKey=null;this.activeRequest++;this.loading=false;cx.notify();}
      return;
    }
    const changed=loc.key!==this.requestKey;
    if(!changed&&(this.loading||(!force&&Date.now()-this.lastGit<10000)))return;
    if(changed){this.repo=null;this.pending=null;this.error=null;this.diff=null;}
    this.requestKey=loc.key;
    this.lastGit=Date.now();
    this.loading=true;
    const request=++this.activeRequest;
    cx.spawn(async cx=>{
      try{
        const next=await snapshot(loc);
        if(request===this.activeRequest&&loc.key===location()?.key)this.repo=next;
      }catch(err){if(request===this.activeRequest)this.error=clean(err);}
      finally{if(request===this.activeRequest){this.loading=false;cx.notify();}}
    });
  }

  confirm(kind,arg,cx){
    if(this.busy||this.loading||!this.repo||this.repo.key!==location()?.key)return;
    if(["commit","switch","branch"].includes(kind)&&(!arg?.trim()||arg.includes("\0")))return;
    if(kind==="branch"&&(arg.startsWith("-")||arg.startsWith("@{")))return;
    this.pending={kind,arg:gitEffect(kind,arg),repo:this.repo};
    this.error=null;
    cx.notify();
  }

  applyGit(cx){
    const pending=this.pending;
    if(!pending||this.busy||pending.repo.key!==location()?.key)return;
    this.pending=null;
    this.busy=true;
    cx.notify();
    cx.spawn(async cx=>{
      try{
        const loc=location();
        if(!loc)throw Error("No active repository.");
        const live=await snapshot(loc);
        if(!live||live.root!==pending.repo.root||live.key!==pending.repo.key||live.heading!==pending.repo.heading||location()?.key!==live.key)throw Error("The active repository or branch changed. Review the action again.");
        const pathAction=["discard","stage","unstage"].includes(pending.kind);
        if(pathAction&&!live.files.some(file=>file.path===pending.arg&&!conflict.has(file.index+file.work)))throw Error("The file status changed. Refresh and review the action again.");
        if(pending.kind==="all"&&live.files.some(file=>conflict.has(file.index+file.work)))throw Error("Resolve unmerged files before staging all.");
        if(pending.kind==="commit"&&!live.files.some(file=>file.index!==" "&&file.index!=="?"))throw Error("Stage changes before committing.");
        if(pending.kind==="discard"){
          if(!this.pendingDiscardValidated(live,pending.arg))throw Error("The tracked file is no longer eligible for discard.");
          const latest=await this.readDiff(live,pending.arg);
          if(!this.diff||this.diff.path!==pending.arg||this.diff.staged||latest!==this.diff.content||!latest.startsWith("diff --git ")||latest.includes("\nBinary files "))throw Error("The diff changed or is unavailable. Review it before discarding.");
        }
        const result=await git(live,actions[pending.kind].args(pending.arg));
        if(result.code!==0)throw Error(result.stderr||result.stdout||"Git action failed");
        this.error=actions[pending.kind].title+" completed.";
        if(pending.kind==="commit")this.input.set_value("");
        this.diff=null;
      }catch(err){this.error=clean(err);}
      finally{this.busy=false;this.lastGit=0;this.refreshGit(cx,true);cx.notify();}
    });
  }

  pendingDiscardValidated(repo,path){
    return repo.files.some(file=>file.path===path&&file.work==="M"&&!conflict.has(file.index+file.work));
  }

  async readDiff(repo,path,staged=false){
    const r=await git(repo,["--literal-pathspecs","diff",...(staged?["--cached"]:[]),"--no-color","--no-ext-diff","--no-textconv","--",path],true);
    if(r.code!==0)throw Error(r.stderr||"Diff unavailable");
    if(r.stdout.length>50000)throw Error("This diff exceeds the inline preview limit. Open Herdr Changes for the full diff.");
    return r.stdout;
  }

  showDiff(file,staged,cx){
    const repo=this.repo;
    this.diff=null;
    cx.spawn(async cx=>{
      try{
        const content=await this.readDiff(repo,file.path,staged);
        if(this.repo?.key===repo.key&&location()?.key===repo.key)this.diff={path:file.path,content,staged};
      }catch(err){this.error=clean(err);}
      cx.notify();
    });
  }

  select(id,cx){
    const current=layout();
    if(!characters[id]||!node("mcu-header",current))return;
    const name="mcu-"+id;
    run("layout.set",{layout:{...current,theme:{light:name,dark:name}}});
    setShared("mcu.pref.character",id);
    setShared("mcu.character",id);
    cx.notify();
  }

  restore(){
    run("layout.switch",{name:"main"});
    if(props()?.overlay)closeOverlay(props().overlay);
  }

  toggleFocus(cx){
    const enabled=!shared("mcu.focus");
    const ornaments=["sidebar-lists","sidebar-footer"];
    if(enabled){
      setShared("mcu.focus.restore", {
        hidden:ornaments.map(id=>Boolean(node(id)?.hidden)),
        left:node("sidebar")?.size?.px??268,
        right:node("mcu-right")?.size?.px??285
      });
      for(const id of ornaments)run("layout.hide",{id});
      run("layout.resize",{id:"sidebar",px:198});
      run("layout.resize",{id:"mcu-right",px:214});
    }else{
      const old=shared("mcu.focus.restore");
      ornaments.forEach((id,i)=>run(old?.hidden?.[i]?"layout.hide":"layout.show",{id}));
      run("layout.resize",{id:"sidebar",px:old?.left??268});
      run("layout.resize",{id:"mcu-right",px:old?.right??285});
    }
    setShared("mcu.focus",enabled);
    cx.notify();
  }

  motionBar(value){
    const t=theme(),c=choice(),id=pref("character","spider");
    const footprint=Math.max(0,this.width-34);
    const end=Math.max(0,Math.min(footprint,footprint*value));
    const showArt=pref("art","on")==="on"&&!shared("mcu.focus")&&Boolean(characters[id]);
    const animate=pref("motion","on")==="on"&&!this.reduceMotion&&this.visible();
    const attach=div().id("meter-anchor").absolute().left(end).top(6).w(42).h(62)
      .when(animate,el=>el.transition("left",trans));
    if(showArt){
      const size=60;
      const pose={spider:[.50,17],iron:[.39,12],strange:[.77,12],thor:[.36,13],panther:[.52,11],hulk:[.48,9],captain:[.54,9],loki:[.63,12]}[id];
      const left=-size*pose[0],top=pose[1];
      const ray=div().absolute().left(0).top(0).w(id==="iron"||id==="thor"?2:1).h(top+3).bg(c.colors[5])
        .when(animate&&id==="iron",el=>el.loop("opacity",{from:.28,to:1,period:940}));
      const pulse=div().absolute().left(-5).top(-5).size(11).rounded_full().border_1().border_color(c.colors[4]);
      const actor=div().absolute().top(top).left(left).size(size)
        .when(animate&&id==="spider",el=>el.loop("left",{from:left-2,to:left+2,period:2200}))
        .when(animate&&id==="iron",el=>el.loop("top",{from:top,to:top+2,period:1700}))
        .when(animate&&id==="hulk",el=>el.loop("top",{from:top,to:top+3,period:800}))
        .child(image(`mods/${mod}/art/${id}.png`).size(size));
      attach.child(ray).child(actor);
      switch(id){
        case "thor":
          attach.child(label("ϟ",c.colors[5]).absolute().left(-4).top(-4).text_size(16)
            .when(animate,el=>el.loop("opacity",{from:.28,to:1,period:650})));
          break;
        case "strange":
          attach.child(pulse).child(div().absolute().left(-9).top(-9).size(19).rounded_full().border_1().border_color(c.colors[5])
            .when(animate,el=>el.loop("opacity",{from:.24,to:.9,period:2000})));
          break;
        case "loki":
          attach.child(label("· ⋄ ·",c.colors[4]).absolute().left(3).top(-3)
            .when(animate,el=>el.loop("top",{from:-4,to:7,period:1250})));
          break;
        case "panther":
          attach.child(div().absolute().left(-9).top(0).w(17).h(4).bg(c.colors[4])
            .when(animate,el=>el.loop("opacity",{from:.15,to:1,period:940})));
          break;
        case "captain":
          attach.child(pulse).child(label("★",c.colors[5]).absolute().left(-3).top(-7).text_size(10)
            .when(animate,el=>el.loop("opacity",{from:.4,to:1,period:1500})));
          break;
        case "hulk":
          attach.child(label("▰",c.colors[4]).absolute().left(-5).top(-7).text_size(11)
            .when(animate,el=>el.loop("opacity",{from:.4,to:1,period:800})));
          break;
      }
    }
    return div().relative().h(showArt?83:15).w_full().flex_none()
      .child(div().absolute().top(4).left(0).right(0).h(6).rounded_full().bg(t.border))
      .child(div().id("meter-fill").absolute().top(4).left(0).h(6).w(end).rounded_full().bg(t.accent)
        .when(animate,el=>el.transition("width",trans))).child(attach);
  }

  system(cx){
    shared("mcu.character");
    const t=theme(),m=this.metrics;
    const result=box("system-size").overflow_hidden().p(7).gap(6).on_size_change((size,cx)=>{
      const previous=this.width;
      if(previous===size.width)return;
      this.width=size.width;
      if(previous<120&&this.width>=120)this.refreshMemory(cx);
      cx.notify();
    });
    if(this.width>0&&this.width<120)return result;
    const value=m?.total?Math.min(1,m.used/m.total):null;
    return result.child(card("MEMORY",
      row(value==null?"Sampling…":Math.round(value*100)+"% used",m?.total?gb(m.used)+" / "+gb(m.total):""),
      this.motionBar(value??0),
      row("Pressure",m?.pressure??"Unavailable"),
      ...(!shared("mcu.focus")?[row("CPU / Battery", (m?.cpu??"—")+" / "+(m?.battery??"—"))]:[]),
      h_flex().gap(6).child(button("inspect","Details",()=>overlay("memory",570,615))).child(button("ports","Ports",()=>overlay("ports",580,460)))))
      .when(!shared("mcu.focus"),el=>el.child(card(choice().assistant,
        label(m?.pressure==="Critical"?"Critical memory pressure detected.":m?.pressure==="Warning"?"Memory pressure is elevated.":m?.pressure==="Normal"?"Memory pressure is normal.":"Awaiting memory pressure data.",t.muted))))
      .when(Boolean(this.error),el=>el.child(label(this.error,t.muted)));
  }

  details(){
    const m=this.metrics;
    const t=theme();
    const body=box("memory").p(12).gap(6);
    if(!m)return body.child(label(this.error??"Reading memory statistics…",theme().muted));
    return body.child(card("Memory breakdown",
      row("Physical memory",gb(m.total||NaN)),row("Used · estimate",gb(m.used)),row("Available · estimate",gb(m.total?Math.max(0,m.total-m.used):NaN)),
      row("App · estimate",gb(m.app)),row("Wired",gb(m.wired)),row("Compressed physical storage",gb(m.compressed)),
      row("File-backed cache indicator",gb(m.cached)),row("Swap used",m.swap),row("Memory pressure",m.pressure),row("Battery",m.battery??"Unavailable"),row("Disk free",gb(m.diskFree)),
      row("Recent samples",m.total?historyLine(m.history??[],m.total):"Unavailable")))
      .child(h_flex().gap(5).items_center().child(heading("Processes"))
        .child(button("proc-refresh","Refresh",(_e,cx)=>this.refreshProcesses(cx)))
        .child(button("proc-sort","Sort: "+(this.sort==="cpu"?"CPU":"Memory"),(_e,cx)=>{this.sort=this.sort==="cpu"?"mem":"cpu";cx.notify();})))
      .child(this.searchControl(t))
      .child(div().id("proc-list").flex_1().min_h(0).overflow_y_scrollbar().child(v_flex().gap(3)
        .when(Boolean(this.processError),el=>el.child(label(this.processError,t.muted)))
        .children((this.processes??[]).map(p=>({...p,ports:(this.ports??[]).filter(r=>r.pid===p.pid).map(r=>r.address.split(":").pop()).filter((value,i,items)=>items.indexOf(value)===i).join(", ")}))
          .filter(p=>[p.name,p.pid,p.owner,p.ports].join(" ").toLowerCase().includes(this.search.value().toLowerCase()))
          .sort((a,b)=>this.sort==="cpu"?b.cpu-a.cpu:b.rss-a.rss).slice(0,100)
          .map(p=>card(clean(p.name),row("PID "+p.pid+" · "+p.owner+" · "+p.state,gb(p.rss)+" · "+p.cpu+"% CPU"),
            ...(p.ports?[label("Ports "+p.ports,t.muted)]:[]))))));
  }

  portView(){
    const t=theme();
    return box("ports").p(12).gap(7)
      .child(h_flex().gap(8).child(heading("Local listeners")).child(button("refresh-ports","Refresh",(_e,cx)=>this.refreshPorts(cx))))
      .child(label(this.error??(this.loading?"Reading sockets…":"TCP listeners and bound UDP sockets visible to Herdr"),t.muted))
      .child(this.searchControl(t))
      .child(div().id("port-scroll").flex_1().min_h(0).overflow_y_scrollbar().child(v_flex().gap(4).children((this.ports??[]).filter(r=>[r.name,r.pid,r.address,r.protocol].join(" ").toLowerCase().includes(this.search.value().toLowerCase())).slice(0,250).map(r=>
        row(r.protocol+"  "+r.address,r.name+" · PID "+r.pid)))));
  }

  refreshUsage(cx){
    if(!this.visible()||this.quotaLoading||pref("codex","off")!=="on"||Date.now()-(this.quotaAttempt??0)<300000)return;
    this.quotaAttempt=Date.now();
    this.quotaLoading=true;
    cx.spawn(async cx=>{
      try{
        const r=await exec("/opt/homebrew/bin/python3",[appHome()+"/mods/mcu-command/codex_usage.py"],{timeout:11000});
        this.quota=r.code===0?JSON.parse(r.stdout):{state:"Provider unavailable"};
        this.quotaAt=Date.now();
      }catch(_err){this.quota={state:"Provider unavailable"};}
      finally{this.quotaLoading=false;cx.notify();}
    });
  }

  quotaCard(c,t){
    const enabled=pref("codex","off")==="on";
    const snapshot=enabled?this.quota:null;
    const rows=(snapshot?.windows??[]).filter(w=>!w.reset||w.reset*1000>Date.now());
    return card(c.icon+"  Codex",
      label(snapshot?.state??(enabled?"Awaiting usage snapshot":"Monitoring off"),t.muted),
      ...(rows.length?rows.map((w,i)=>{
        const name=w.minutes ? (w.minutes%1440===0?w.minutes/1440+"-day":w.minutes%60===0?w.minutes/60+"-hour":w.minutes+"-minute") : "Window "+(i+1);
        const remaining=100-w.used;
        const seconds=w.reset?Math.max(0,Math.floor((w.reset*1000-Date.now())/1000)):null;
        const color=remaining<=10?"#ff8798":remaining<=30?"#ffca85":t.accent;
        return v_flex().gap(3).child(row(name,remaining.toFixed(1)+"% left"))
          .child(div().h(4).w_full().bg(t.border).rounded_full().child(div().h_full().w(this.rightWidth?Math.max(0,this.rightWidth-38)*remaining/100:0).bg(color).rounded_full()))
          .child(label(seconds===null?"Reset unavailable":new Date(w.reset*1000).toLocaleString()+" · "+Math.floor(seconds/3600)+"h "+Math.floor(seconds/60)%60+"m",t.muted));
      }):[label("Usage unavailable",t.foreground)]),
      ...(snapshot&&this.quotaAt?[label("Last checked "+new Date(this.quotaAt).toLocaleTimeString(),t.muted)]:[]));
  }

  status(){
    const t=theme(),c=choice(),focus=focused();
    return v_flex().gap(7)
      .when(pref("clock","on")==="on"&&!shared("mcu.focus"), el=>el.child(card("Local time",
        label(new Date().toLocaleTimeString(),t.accent),label(new Date().toDateString(),t.muted))))
      .child(this.quotaCard(c,t))
      .when(pref("claude","off")==="on",el=>el.child(card("Claude Code",label("Awaiting configured status-line provider",t.muted))))
      .when(!shared("mcu.focus"),el=>el.child(card("Workspace",label(focus?.cwd??"No active working directory",t.muted))));
  }

  gitView(){
    const t=theme(), r=this.repo;
    const body=v_flex().gap(7);
    if(this.error)body.child(label(this.error,t.accent));
    if(!r||r.key!==location()?.key)return body.child(label(this.loading?"Reading repository…":"No Git repository selected.",t.muted));
    const staged=r.files.filter(f=>f.index!==" "&&f.index!=="?");
    const unstaged=r.files.filter(f=>f.work!==" ");
    const action=(id,title,arg)=>button("git-"+id,title,(_e,cx)=>this.confirm(id,arg,cx));
    const input=()=>this.input.value().trim();
    const toolbar=h_flex().gap(4).flex_wrap().children([
      button("git-refresh","Refresh",(_e,cx)=>this.refreshGit(cx,true)),
      action("fetch","Fetch"),action("pull","Pull"),action("push","Push"),action("stash","Stash"),action("stashApply","Apply stash"),
      button("git-terminal","Git terminal",()=>run("tab.new",{name:"Git",folder:r.root})),
      button("stock-diff","Herdr Changes",()=>{run("layout.show",{id:"panel"});run("layout.select",{stack:"panel-body",child:"changes"});})
    ]);
    if(this.pending){
      const p=this.pending;
      body.child(card("Confirm "+actions[p.kind].title,
        label(p.repo.root,t.muted),
        label(clean(p.arg)||(p.kind==="commit"?"Commit the current staged changes.":"Applies to the active repository."),t.foreground),
        ...(p.kind==="discard"?[label("Git will replace this file’s unstaged changes with the index version.",t.accent)]:[]),
        h_flex().gap(5).child(button("git-apply","Confirm",(_e,cx)=>this.applyGit(cx)))
          .child(button("git-cancel","Cancel",(_e,cx)=>{this.pending=null;cx.notify();}))));
    }
    body.child(card(r.root.split("/").pop()||r.root,label(r.heading,t.muted),toolbar,
      div().h(30).px(5).rounded(4).border_1().border_color(t.border).child(Input.new(this.input).h_full().text_size(12).text_color(t.foreground)),
      h_flex().gap(4).flex_wrap()
        .child(button("git-commit","Commit",(_e,cx)=>this.confirm("commit",input(),cx)))
        .child(button("git-switch","Switch",(_e,cx)=>this.confirm("switch",input(),cx)))
        .child(button("git-branch","New branch",(_e,cx)=>this.confirm("branch",input(),cx)))));
    if(this.busy)body.child(label("Running Git action…",t.muted));
    for(const [items,isStaged] of [[staged,true],[unstaged,false]]){
      const list=items.slice(0,150).map((f,i)=>{
        const blocked=conflict.has(f.index+f.work);
        return h_flex().gap(5).justify_between()
          .child(label((isStaged?f.index:f.work)+" "+clean(f.path),t.foreground).min_w(0).truncate())
          .child(h_flex().gap(3).when(f.index!=="?", el=>el.child(button("diff-"+isStaged+i,"Diff",(_e,cx)=>this.showDiff(f,isStaged,cx))))
            .when(!blocked, el=>el.child(button("stage-"+isStaged+i,isStaged?"−":"+",(_e,cx)=>this.confirm(isStaged?"unstage":"stage",f.path,cx)))));
      });
      body.child(card((isStaged?"Staged":"Changes")+" · "+items.length,
        ...(!isStaged&&items.length&&!items.some(f=>conflict.has(f.index+f.work))?[action("all","Stage all")]:[]),
        ...list,...(items.length>150?[label("Showing the first 150 paths.",t.muted)]:[])));
    }
    if(this.diff){
      const d=this.diff;
      const eligible=!d.staged&&this.pendingDiscardValidated(r,d.path)&&d.content.startsWith("diff --git ")&&!d.content.includes("\nBinary files ");
      body.child(card(clean(d.path),label(d.staged?"Staged diff":"Working tree diff",t.muted),
        ...(eligible?[action("discard","Discard changes",d.path)]:[]),
        label(d.content.slice(0,4500)||"No textual diff",t.foreground).text_size(10)));
    }
    return body;
  }

  header(){
    const t=theme(),c=choice();
    return h_flex().size_full().px(7).gap(5).items_center().bg(t.chrome).text_size(11).text_color(t.foreground)
      .child(label("HERDR",t.foreground).font_semibold())
      .child(label("MCU",t.accent).font_semibold())
      .child(div().flex_1())
      .child(button("theme",c.icon+" "+c.name,()=>overlay("settings",575,485)))
      .child(button("focus",shared("mcu.focus")?"Exit focus":"Focus",(_e,cx)=>this.toggleFocus(cx)))
      .child(button("left","System",()=>run("layout.toggle",{id:"sidebar"})))
      .child(button("right","Status / Git",()=>run("layout.toggle",{id:"mcu-right"})))
      .child(button("settings","Settings",()=>overlay("settings",575,485)));
  }

  settings(){
    const t=theme();
    const toggle=(key,title,defaultValue)=>button("pref-"+key,title+": "+pref(key,defaultValue),(_e,cx)=>{
      setShared("mcu.pref."+key,pref(key,defaultValue)==="on"?"off":"on");
      setShared("mcu.preferences",Number(shared("mcu.preferences")??0)+1);
      cx.notify();
    });
    return box("settings").p(12).gap(7)
      .child(heading("MCU Edition · Character themes"))
      .child(label("All character palettes use dark surfaces.",t.muted))
      .child(div().id("themes-scroll").flex_1().min_h(0).overflow_y_scrollbar().child(v_flex().gap(4).children(Object.entries(characters).map(([id,c])=>
        h_flex().gap(8).items_center().justify_between().p(4).bg(t.surface).rounded(4)
          .child(label(c.icon+"  "+c.name,c.colors[4]).font_semibold())
          .child(label(c.action,t.muted))
          .child(button("theme-"+id,pref("character","spider")===id?"Selected":"Apply",(_e,cx)=>this.select(id,cx)))))))
      .child(h_flex().gap(4).flex_wrap().children([toggle("motion","Animation","on"),toggle("art","Artwork","on"),toggle("clock","Clock","on"),toggle("claude","Claude","off"),toggle("codex","Codex usage","off")]))
      .child(h_flex().gap(5).flex_wrap()
        .child(button("stock-settings","Herdr settings",()=>run("app.settings")))
        .child(button("restore","Return to Herdr",()=>this.restore())));
  }

  right(){
    return box("right").p(8).gap(7).on_size_change((size,cx)=>{if(this.rightWidth===size.width)return;this.rightWidth=size.width;cx.notify();})
      .child(h_flex().gap(5)
        .child(button("status-tab","Status",(_e,cx)=>{this.tab="status";cx.notify();}))
        .child(button("git-tab","Git",(_e,cx)=>{this.tab="git";this.refreshGit(cx,true);cx.notify();}))
        .child(div().flex_1()).child(button("hide-right","›",()=>run("layout.hide",{id:"mcu-right"}))))
      .child(div().id("right-scroll-"+this.tab).flex_1().min_h(0).overflow_y_scrollbar()
        .child(this.tab==="git"?this.gitView():this.status()));
  }

  render(cx){
    shared("mcu.preferences");
    switch(this.part){
      case "system":return this.system(cx);
      case "memory":return this.details();
      case "ports":return this.portView();
      case "header":return this.header();
      case "right":return this.right();
      default:return this.settings();
    }
  }
}
