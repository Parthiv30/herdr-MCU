import { div, PathBuilder } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, checking, closeOverlay, openOverlay, panes, props, run, settings, spaces } from "herdr";
import { appearance, character } from "./appearance.js";
import { activeContext, showPanel } from "./ctx.js";
import { A, C, F, agentGlyph, badge, button, emblem, ic, iconButton, sectionTitle, segmented, statusOf, stop } from "./kit.js";
import { briefingModel, browserURL, collectListeners, openLocalWeb, reviewWorkspace } from "./briefing-data.js";

export const openBriefing = () => openOverlay({
  mod:"mcu-studio", kind:"dialog", frame:"none", width:0.86, height:0.83, props:{role:"briefing"},
});
const tabs = [{id:"overview",label:"Overview"},{id:"map",label:"Workspace Map"}];
const plural = (n,word) => `${n} ${word}${n===1?"":"s"}`;
const contextKey = ctx => JSON.stringify([ctx.on,ctx.cwd]);
const localTime = ms => new Date(ms).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"});
const muted = (c,text) => div().text_size(12).text_color(c.fg3).child(text);
const title = (c,text,size=14) => div().min_w(0).truncate().text_size(size).font_weight(650).text_color(c.fg).child(text);
const card = c => v_flex().min_w(0).p(12).gap(8).rounded(10).bg(c.raised).border(1).border_color(c.lineSoft);

function close() {
  const overlay=props()?.overlay;
  if (overlay) closeOverlay(overlay);
}

function jumpToAgent(address) {
  if (!agents().some(a=>a.address===address)) return;
  close();
  run("layout.select",{stack:"workbench",child:"build"});
  run("agent.focus",{terminal:address});
}

function jumpToPane(pane,project) {
  if (!panes().some(p=>p.pane===pane.pane && p.terminal===pane.terminal)) return;
  if (!spaces().some(s=>s.id===project.id && s.tabs.some(t=>t.id===pane.tab))) return;
  close();
  run("space.select",{id:project.id});
  run("tab.select",{id:pane.tab});
  run("layout.select",{stack:"workbench",child:"build"});
  run("pane.focus",{pane:pane.pane});
}

function rail(c) {
  const W=38,H=28,Y=H/2;
  const art=PathBuilder.stroke(1.2).move_to(0,Y).line_to(W,Y);
  const who=character();
  if (who==="makda") {
    art.move_to(3,6).line_to(33,Y).move_to(3,22).line_to(33,Y);
    art.move_to(12,9).line_to(12,19);
  } else if (who==="darindx") {
    art.move_to(8,Y-3).line_to(30,Y-3);
    art.move_to(16,Y).line_to(20,Y-5).line_to(24,Y).line_to(20,Y+5).close();
  } else {
    art.move_to(1,Y+3).line_to(31,Y+3);
    art.move_to(32,Y-3).line_to(37,Y).line_to(32,Y+3);
  }
  return globalThis.window.paint_path(art.build(),A(c.pink,0.78)).w(W).h(H).flex_none();
}

function agentRow(c,a) {
  const st=statusOf(c,a.status);
  return h_flex().id(`briefing-agent-${a.address}`).min_w(0).gap(10).items_center()
    .p(10).rounded(8).bg(c.surface).border(1).border_color(A(st.color,0.3)).cursor_pointer()
    .hover(s=>s.bg(c.selected)).on_mouse_down("left",stop).on_click(()=>jumpToAgent(a.address))
    .child(agentGlyph(c,a.program,19,c.secondary))
    .child(v_flex().flex_1().min_w(0).gap(3)
      .child(title(c,a.pane_name||a.program?.name||"Agent"))
      .child(div().truncate().text_size(11).text_color(c.fg3).child([a.space_name,a.tab_name].filter(Boolean).join(" · "))))
    .child(badge(c,st.color,a.status==="blocked"?"Needs input":"Ready to review"))
    .child(ic("arrow-right",14,c.fg3));
}

export class Briefing {
  init(_p,cx) {
    this.tab="overview";
    this.project=null;
    this.width=0;
    this.snapshot={state:"loading",rows:[],at:0};
    this.repository={state:"loading"};
    this.refreshing=false;
    this.webBusy=null;
    this.notice=null;
    this.closed=false;
    if (!checking()) this.refresh(cx);
  }

  close() {this.closed=true;}

  refresh(cx) {
    if (this.refreshing) return;
    const model=briefingModel(), ctx=activeContext();
    this.refreshing=true;
    this.notice=null;
    this.repoKey=contextKey(ctx);
    this.repository={state:"loading"};
    cx.notify();
    cx.spawn(async inner=>{
      try {
        await Promise.all([
          collectListeners(model.nodes).then(snapshot=>{
            if(this.closed) return;
            this.snapshot=snapshot;
            inner.notify();
          }),
          reviewWorkspace(ctx).then(repository=>{
            if(this.closed) return;
            this.repository=repository;
            inner.notify();
          }),
        ]);
      } finally {
        this.refreshing=false;
        if(!this.closed) inner.notify();
      }
    });
  }

  openListener(listener,cx) {
    if(this.webBusy) return;
    this.notice=null;
    this.webBusy=listener.port;
    cx.notify();
    cx.spawn(async inner=>{
      const failure=await openLocalWeb(listener);
      if(this.closed) return;
      this.webBusy=null;
      this.notice=failure;
      inner.notify();
    });
  }

  repoCard(c) {
    const context=activeContext();
    const state=contextKey(context)===this.repoKey ? this.repository : {state:"moved"};
    const descriptions={
      loading:"Reading local Git status…", remote:"Open Git to inspect this remote workspace.",
      "no-folder":"No project folder is selected.", "not-repo":"The active folder isn’t a Git repository.",
      unavailable:"Git status is unavailable.", moved:"The active project changed. Refresh to update Git status.",
    };
    const totals=state.state==="ready" && [
      [plural(state.staged,"staged item"),c.success],
      [plural(state.unstaged,"worktree item"),c.info],
      ...(state.conflicts?[[plural(state.conflicts,"conflict"),c.warning]]:[]),
      ...(state.upstream?[[`↑${state.ahead}  ↓${state.behind}`,c.fg2]]:[]),
    ];
    return card(c).flex_1()
      .child(sectionTitle(c,"Git review",button(c,"briefing-git","secondary",["Open Git",ic("arrow-right",12)],()=>{
        close();
        showPanel("changes");
      })))
      .when(Boolean(totals),e=>e
        .child(title(c,state.branch==="(detached)"?"Detached HEAD":state.branch||"Current repository"))
        .child(h_flex().gap(6).flex_wrap().children(totals.map(([text,color])=>badge(c,color,text)))))
      .when(!totals,e=>e.child(muted(c,descriptions[state.state])));
  }

  portSummary(c) {
    const data=this.snapshot;
    const count=new Set(data.rows.filter(row=>row.terminal).map(r=>`${r.terminal}|${r.port}`)).size;
    const detail=count ? plural(count,"listener")+" linked to Herdr terminals"
      : data.state==="loading" ? "Mapping local listeners…"
      : data.state==="unavailable" ? "The local port scan is unavailable."
      : data.state==="unsupported" ? "Local port mapping is available on macOS."
      : "No local listeners are linked to a terminal.";
    return card(c).flex_1()
      .child(sectionTitle(c,"Development servers",button(c,"briefing-map-link","secondary",["View map",ic("arrow-right",12)],(_e,cx)=>{
        this.tab="map";
        cx.notify();
      })))
      .child(title(c,detail,13))
      .when(Boolean(data.at),e=>e.child(muted(c,`Checked ${localTime(data.at)}`)));
  }

  overview(c,model) {
    const blocked=model.attention.filter(a=>a.status==="blocked").length;
    const done=model.attention.length-blocked;
    const summary=blocked ? `${plural(blocked,"agent")} need${blocked===1?"s":""} your input`
      : done ? `${plural(done,"agent")} finished` : "You're caught up";
    const led=blocked ? c.warning : done ? c.info : c.success;
    const lower=this.width>=710?h_flex():v_flex();
    return v_flex().gap(15)
      .child(card(c).p(16).border_color(A(led,0.3))
        .child(h_flex().gap(11).items_center().child(ic(blocked?"circle-alert":done?"activity":"check",20,led))
          .child(title(c,summary,22)))
        .child(h_flex().gap(6).flex_wrap()
          .child(badge(c,c.fg2,plural(model.projects.length,"workspace")))
          .child(badge(c,c.fg2,plural(model.nodes.length,"terminal")))
          .when(blocked>0 && done>0,e=>e.child(badge(c,c.info,`${done} finished`)))))
      .when(model.attention.length>0,e=>e.child(v_flex().gap(7)
        .child(sectionTitle(c,"Attention queue"))
        .children(model.attention.map(agent=>agentRow(c,agent)))))
      .child(lower.gap(10).child(this.repoCard(c)).child(this.portSummary(c)));
  }

  listenerRow(c,listener) {
    const id=`briefing-port-${listener.pid}-${listener.family}-${listener.address}`;
    return h_flex().id(id).gap(8).items_center().min_w(0).py(4)
      .child(div().font_family(F.mono).text_size(12).text_color(c.pink).child(`:${listener.port}`))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(c.fg2)
        .tooltip(listener.address).child(listener.name))
      .when(Boolean(browserURL(listener)),e=>e.child(iconButton(c,id+"-open","arrow-up-right",(_e,cx)=>this.openListener(listener,cx),
        {label:"Check HTTP and open in browser",size:23,iconSize:12})));
  }

  map(c,model) {
    const project=model.projects.find(space=>space.id===this.project)??model.active??model.projects[0];
    if (!project) return card(c).child(title(c,"Open a workspace to see its terminal map."));
    const nodes=model.nodes.filter(node=>node.project.id===project.id);
    const attached=new Map();
    for(const row of this.snapshot.rows) {
      if(!row.terminal) continue;
      if(!attached.has(row.terminal)) attached.set(row.terminal,[]);
      attached.get(row.terminal).push(row);
    }
    const chooser=h_flex().gap(6).flex_wrap().children(model.projects.map(space=>
      button(c,`briefing-space-${space.id}`,project.id===space.id?"primary":"secondary",
        [emblem("project",15),div().max_w(155).truncate().child(space.name)],(_e,cx)=>{
          this.project=space.id;
          cx.notify();
        })));
    const room=v_flex().gap(8)
      .child(h_flex().gap(8).items_center()
        .child(emblem("project",29)).child(title(c,project.name,19))
        .child(badge(c,c.fg2,project.machine||"Local"))
        .child(badge(c,c.fg2,plural(nodes.length,"terminal"))));
    const showEdges=this.width>=690;
    return v_flex().gap(12).child(chooser).child(room)
      .children(nodes.map(({pane,project,tab,agent})=>{
        const chain=attached.get(pane.terminal)??[];
        const unique=new Map();
        for(const row of chain){
          const key=`${row.pid}|${row.port}`, previous=unique.get(key);
          if(!previous || !browserURL(previous)) unique.set(key,row);
        }
        const terminal=h_flex().id(`briefing-pane-${pane.pane}`).gap(10).items_center().rounded(9).p(9).min_w(0)
          .bg(c.raised).border(1).border_color(c.lineSoft).cursor_pointer().hover(e=>e.bg(c.selected))
          .on_mouse_down("left",stop).on_click(()=>jumpToPane(pane,project))
          .child(agentGlyph(c,pane.program,19,c.secondary))
          .child(v_flex().min_w(0).flex_1().gap(3)
            .child(title(c,pane.name||pane.program?.name||"Terminal"))
            .child(div().truncate().text_size(11).text_color(c.fg3).child(tab.name)))
          .when(Boolean(agent),e=>e.child(badge(c,statusOf(c,agent?.status).color,statusOf(c,agent?.status).label)));
        const ports=v_flex().min_w(0).p(8).rounded(9).bg(c.surface).border(1).border_color(A(c.pink,0.24))
          .children([...unique.values()].map(row=>this.listenerRow(c,row)));
        return showEdges
          ? h_flex().items_center().min_w(0).child(terminal.flex_1())
            .when(unique.size>0,e=>e.child(rail(c)).child(ports.flex_1()))
          : v_flex().gap(5).child(terminal).when(unique.size>0,e=>e.child(ports.ml(15)));
      }))
      .when(nodes.length===0,e=>e.child(muted(c,"This workspace has no terminal panes.")))
      .child(muted(c,this.mapStatus(project)));
  }

  mapStatus(project) {
    const {state,at}=this.snapshot;
    if (project.machine) return "Remote workspace. Listener mapping is local to this Mac.";
    if (this.refreshing) return "Checking local TCP listeners and terminal ancestry…";
    if (state==="unavailable" || state==="unsupported") return "Local TCP mapping is unavailable.";
    const stamp=at? ` · Checked ${localTime(at)}` : "";
    return (state==="partial" ? "Some terminal processes could not be linked" : "Connections verified from local process ancestry")+stamp;
  }

  render() {
    const c=C(), model=briefingModel(), compact=this.width>0 && this.width<540;
    return v_flex().id("mcu-briefing").size_full().min_h(0).rounded(14).overflow_hidden().bg(c.float)
      .border(1).border_color(c.lineSoft)
      .on_size_change((size,cx)=>{
        const width=size.width/(Number(settings()?.zoom)||1);
        if(this.width!==width){this.width=width;cx.notify();}
      })
      .child(h_flex().p(compact?10:15).gap(9).items_center().border_b(1).border_color(A(c.pink,0.45))
        .child(emblem("session",compact?28:36))
        .child(v_flex().flex_1().min_w(0).gap(3)
          .child(title(c,"MCU Briefing",compact?16:21))
          .when(!compact,e=>e.child(muted(c,appearance().name))))
        .child(iconButton(c,"briefing-refresh","refresh-cw",(_e,cx)=>this.refresh(cx),{label:"Refresh ports and Git status",size:31}))
        .child(iconButton(c,"briefing-close","x",close,{label:"Close briefing",size:31})))
      .child(h_flex().px(10).py(7).child(segmented(c,"briefing-tabs",tabs,this.tab,(id,cx)=>{this.tab=id;cx.notify();},{fill:false})))
      .when(Boolean(this.notice),e=>e.child(div().px(14).py(6).text_color(c.warning).text_size(12).child(this.notice)))
      .child(v_flex().id("briefing-content").flex_1().min_h(0).overflow_y_scrollbar().px(compact?10:15).pb(14)
        .child(this.tab==="map"?this.map(c,model):this.overview(c,model)));
  }
}
