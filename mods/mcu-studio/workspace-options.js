import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { openOverlay, closeOverlay, props, run, shared, setShared, layout } from "herdr";
import { C, button } from "./kit.js";

const enabled=id=>shared("mcu2."+id)??["art","motion"].includes(id);
export const openWorkspaceOptions=()=>openOverlay({mod:"mcu-studio",kind:"popup",width:430,height:145,props:{role:"workspace-options"}});
export function focusMode(){
  const next=!shared("mcu2.focus");
  const find=(n,id)=>n?.id===id?n:(n?.children??[]).map(c=>find(c,id)).find(Boolean);
  const ids=["sidebar-lists","panel"];
  if(next)setShared("mcu2.focusPrior",ids.map(id=>Boolean(find(layout(),id)?.hidden)));
  ids.forEach((id,i)=>run(next||shared("mcu2.focusPrior")?.[i]?"layout.hide":"layout.show",{id}));
  setShared("mcu2.focus",next);
}
export class WorkspaceOptions {
  render(){
    const c=C();
    return v_flex().size_full().p(12).gap(8).bg(c.float).text_color(c.fg)
      .child(div().font_semibold().child("Workspace options"))
      .child(h_flex().gap(6).flex_wrap().children([["art","Characters"],["motion","Motion"],["codex","Codex usage"],["sessionDetails","Session history"]].map(([id,name])=>
        button(c,id,"secondary",name+" · "+(enabled(id)?"on":"off"),()=>setShared("mcu2."+id,!enabled(id))))))
      .child(h_flex().gap(6).child(button(c,"ports","secondary","Active ports",()=>openOverlay({mod:"mcu-command",kind:"dialog",width:580,height:460,props:{part:"ports"}})))
        .child(button(c,"monitor","secondary","Developer status",()=>openOverlay({mod:"mcu-command",kind:"dialog",width:510,height:500,props:{part:"right"}})))
        .child(button(c,"stock","secondary","Original Herdr",()=>{closeOverlay(props().overlay);run("layout.switch",{name:"main"});})));
  }
}
