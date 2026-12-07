import { agents, exec, hc, panes, spaces, terminals, window } from "herdr";
import { READ } from "./git.js";
import { isConflict, isStaged, isUnstaged, parseStatus } from "./gitsync.js";

export function briefingModel() {
  const projects = spaces();
  const owners = new Map(projects.flatMap(project => project.tabs.map(tab => [tab.id, {project,tab}])));
  const allAgents = agents();
  const byPane = new Map(allAgents.map(agent => [agent.pane,agent]));
  const nodes = panes().filter(pane => pane.terminal && owners.has(pane.tab)).map(pane => {
    const {project,tab}=owners.get(pane.tab);
    return {pane,project,tab,agent:byPane.get(pane.pane)};
  });
  const attention = allAgents.filter(agent => agent.status==="blocked" || agent.status==="done")
    .sort((a,b) => Number(b.status==="blocked")-Number(a.status==="blocked") || b.seq-a.seq);
  return {projects,nodes,attention,active:projects.find(project=>project.active)};
}

/** Read only numeric PIDs and listening addresses from lsof's field format. */
export function parseListeners(text) {
  const records = new Map();
  let pid=0, name="", family="";
  for (const line of text.split("\n")) {
    const field=line[0], value=line.slice(1);
    if (field==="p") { pid=/^\d+$/.test(value)?Number(value):0; name=""; family=""; }
    else if (field==="c") name=value.trim();
    else if (field==="f") family="";
    else if (field==="t") family=value;
    else if (field==="n" && pid>0 && name && !value.includes("->")) {
      const match=/^(.+):(\d+)$/.exec(value);
      if (!match) continue;
      const port=Number(match[2]), host=match[1];
      if (port<1 || port>65535) continue;
      records.set(`${pid}|${family}|${value}`,{pid,name,family,host,port,address:value});
    }
  }
  return [...records.values()];
}

export function parseParents(text) {
  const parents=new Map();
  for(const line of text.split("\n")){
    const match=/^\s*(\d+)\s+(\d+)\s*$/.exec(line);
    if(match && Number(match[1])>0) parents.set(Number(match[1]),Number(match[2]));
  }
  return parents;
}

/** Join only through a live PID chain, taking the nearest terminal ancestor. */
export function attachListeners(listeners, parents, terminalRoots) {
  const roots = new Map();
  for (const [address,pid] of terminalRoots) {
    if (pid>0 && parents.has(pid)) roots.set(pid,roots.has(pid)?null:address);
  }
  return listeners.map(listener=>{
    const seen=new Set();
    let pid=listener.pid;
    while(parents.has(pid) && !roots.has(pid) && !seen.has(pid)){
      seen.add(pid);
      pid=parents.get(pid);
    }
    return {...listener,terminal:roots.get(pid)??null};
  });
}

export async function collectListeners(nodes) {
  if(window()?.platform!=="macos") return {state:"unsupported",rows:[],at:0};
  const addresses=[...new Set(nodes.filter(({project})=>!project.machine)
    .map(({pane})=>pane.terminal).filter(address=>typeof address==="string" && /^[a-z0-9_][a-z0-9_.-]*$/i.test(address)))];
  const known=new Map(terminals().map(terminal=>[terminal.address,terminal]));
  const roots=new Map();
  try {
    const listed=await exec("/usr/sbin/lsof",["-nP","-a","-iTCP","-sTCP:LISTEN","-Fpcftn"],{timeout:4000});
    const rows=parseListeners(listed.stdout??"");
    if(listed.code!==0 && (listed.code!==1 || (listed.stderr??"").trim()) && !rows.length){
      return {state:"unavailable",rows:[],at:Date.now()};
    }
    if(!rows.length || !addresses.length) {
      return {state:"ready",rows:rows.map(row=>({...row,terminal:null})),at:Date.now()};
    }
    for (const address of addresses) {
      const terminal=known.get(address);
      const pid=Number(terminal?.pid);
      if (terminal?.state!=="finished" && Number.isSafeInteger(pid) && pid>0) roots.set(address,pid);
    }
    const unresolved=addresses.filter(address=>!roots.has(address) && known.get(address)?.state!=="finished");
    // Work in small batches. A large fleet still shows its native agent/pane nodes immediately.
    const resolve=async()=>{
      for(let i=0;i<Math.min(unresolved.length,16);i+=4) {
        await Promise.all(unresolved.slice(i,i+4).map(async address=>{
          try {
            const r=await hc(["get",address,"--json"]);
            const pid=Number(JSON.parse(r.stdout)?.pid);
            if(r.code===0 && Number.isSafeInteger(pid) && pid>0) roots.set(address,pid);
          } catch {}
        }));
      }
    };
    await resolve();
    const process=await exec("/bin/ps",["-axo","pid=,ppid="],{timeout:3000});
    if(process.code!==0) return {state:"unavailable",rows:rows.map(row=>({...row,terminal:null})),at:Date.now()};
    return {state:roots.size<addresses.length?"partial":"ready",
      rows:attachListeners(rows,parseParents(process.stdout),roots),at:Date.now()};
  }catch{
    return {state:"unavailable",rows:[],at:Date.now()};
  }
}

export function browserURL(listener) {
  if(!Number.isInteger(listener.port) || listener.port<1 || listener.port>65535) return null;
  const ipv6=listener.host==="[::1]" || (["*","[::]"].includes(listener.host) && listener.family==="IPv6");
  const ipv4=listener.host==="127.0.0.1" || listener.host==="0.0.0.0" || (listener.host==="*" && listener.family==="IPv4");
  return ipv6 || ipv4 ? `http://${ipv6?"[::1]":"127.0.0.1"}:${listener.port}/` : null;
}

export async function openLocalWeb(listener) {
  const url=browserURL(listener);
  if(!url) return "This listener has no loopback address to open.";
  try {
    const result=await exec("/usr/bin/curl",[
      "-q","--noproxy","*","--head","--max-time","2","--silent","--output","/dev/null","--write-out","%{http_code}",url,
    ],{timeout:3000});
    if(result.code!==0 || !/^[1-5]\d{2}$/.test(result.stdout.trim())) return "No HTTP response. Open the terminal to inspect this listener.";
    const opened=await exec("/usr/bin/open",[url],{timeout:3500});
    return opened.code===0 ? null : "Herdr couldn’t open the browser.";
  }catch{ return "Herdr couldn’t open the local server."; }
}

export async function reviewWorkspace(context) {
  if (!context?.cwd) return {state:"no-folder"};
  if (context.on) return {state:"remote"};
  try {
    const r=await exec("git",[...READ,"status","--porcelain=v2","--branch","-z","--untracked-files=normal"],
      {cwd:context.cwd,timeout:4500});
    if(r.code!==0) return {state:/not a git repository/i.test(r.stderr??"")?"not-repo":"unavailable"};
    const st=parseStatus(r.stdout);
    return {state:"ready",branch:st.head,upstream:st.upstream,ahead:st.ahead,behind:st.behind,
      changed:st.files.length,staged:st.files.filter(isStaged).length,
      unstaged:st.files.filter(isUnstaged).length,conflicts:st.files.filter(isConflict).length,at:Date.now()};
  }catch{ return {state:"unavailable"}; }
}
