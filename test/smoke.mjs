import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";

const folder = new URL("../mods/mcu-command/", import.meta.url);
const gitRoot = mkdtempSync(join(tmpdir(), "herdr-mcu-test-"));
const execute = (program, args, opts = {}) => {
  try {
    return { code:0, stdout:execFileSync(program,args,{cwd:opts.cwd,encoding:"utf8",stdio:["ignore","pipe","pipe"]}), stderr:"" };
  } catch(error) {
    return {code:error.status??1,stdout:error.stdout??"",stderr:error.stderr??String(error)};
  }
};
const native = new Proxy({}, { get:(_,property)=> property==="then" ? undefined :
  (...args)=>{if(property==="when"&&args[0])args[1](native);return native;} });
const state = new Map();
const model = {part:"settings"};
const layout = JSON.parse(readFileSync(new URL("../layouts/mcu-command.json",import.meta.url)));
const colors=JSON.parse(readFileSync(new URL("../themes/mcu-spider.json",import.meta.url)));
const context = vm.createContext({
  View: class {},
  div:()=>native,h_flex:()=>native,v_flex:()=>native,image:()=>native,
  Input:{new:()=>native},InputState:{new:()=>({on(){},value(){return "";},set_value(){}})},
  capacityStub:undefined,
  appHome:()=>gitRoot, closeOverlay(){},openOverlay(){},run(){},
  exec:execute,focused:()=>({space:"test",cwd:gitRoot}),spaces:()=>[{id:"test"}],
  layout:()=>layout,props:()=>model,window:()=>({visible:true}),
  theme:()=>({...colors.colors,foreground:colors.foreground}),
  shared:key=>state.get(key),setShared:(key,value)=>state.set(key,value)
});
for(const name of ["characters.js","system.js","git.js","main.js"]){
  let source=readFileSync(new URL(name,folder),"utf8").replace(/^import .*;\n/gm,"").replace(/^export default /gm,"").replace(/^export /gm,"");
  if(name==="system.js")source=source.replace("const run =","const systemRun =").replace(/\brun\("/g,'systemRun("');
  vm.runInContext(source,context,{filename:name});
}
const ctx={notify(){},timer:{every(){}},spawn(fn){Promise.resolve(fn(ctx)).catch(()=>{});}};
context.testContext=ctx;
for(const part of ["settings","header","system","right","memory","ports"]){
  model.part=part;
  vm.runInContext('var view=new CommandCenter(); view.init(null,testContext); view.render(testContext);',context);
}
const git = args => {
  const result=execute("git",args,{cwd:gitRoot});
  assert.equal(result.code,0,result.stderr);
  return result.stdout;
};
git(["init","-q","-b","main"]);
git(["config","user.email","local@example.invalid"]);
git(["config","user.name","Local test"]);
const weird=":(glob)*.txt";
writeFileSync(join(gitRoot,weird),"first\n");
const loc=vm.runInContext("location()",context);
const read=vm.runInContext("snapshot",context);
const actions=vm.runInContext("actions",context);
let repo=await read(loc);
assert.equal(repo.files[0].path,weird);
git(actions.stage.args(weird));
repo=await read(loc);
assert.equal(repo.files[0].index,"A");
git(actions.commit.args("fixture commit"));
writeFileSync(join(gitRoot,weird),"second\n");
git(actions.stage.args(weird));
git(actions.unstage.args(weird));
repo=await read(loc);
assert.equal(repo.files[0].work,"M");
assert.equal(repo.files[0].index," ");
git(actions.branch.args("test-branch"));
git(actions.switch.args("main"));
repo=await read(loc);
assert.match(repo.heading,/^main/);
const vis=vm.runInContext("CommandCenter",context);
const right=new vis();
model.part="right";right.init(null,ctx);right.tab="git";right.repo=repo;
assert.equal(right.render(ctx),native);
for(const name of readdirSync(new URL("../themes/",import.meta.url))){
  const theme=JSON.parse(readFileSync(new URL("../themes/"+name,import.meta.url)));
  assert.equal(theme.ansi.length,16);
}
const nodes = node => [node,...(node.children??[]).flatMap(nodes)];
assert.ok(nodes(layout).some(n=>n.id==="changes"&&n.content.mod==="mcu-studio"));
assert.ok(nodes(layout).some(n=>n.id==="build-term"&&n.content.tab==="active"));
console.log("PASS: six mod entry points, layout, palettes, literal-path staging, commit, unstage, branch creation and switching");
