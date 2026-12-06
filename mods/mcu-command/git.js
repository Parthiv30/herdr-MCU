import { exec, focused, spaces } from "herdr";
const readFlags=["--no-optional-locks","-c","core.fsmonitor=false"];
export function location() {
  const focus=focused();
  const space=spaces().find(s=>s.id===focus?.space);
  const cwd=focus?.cwd||space?.folder;
  return cwd?{cwd,on:space?.machine??undefined,key:JSON.stringify([space?.machine??null,cwd])}:null;
}
export const git=(repo,args,read=false)=>exec("git",[...(read?readFlags:[]),...args],{cwd:repo.root??repo.cwd,on:repo.on,timeout:read?5000:20000});

export async function snapshot(loc){
  const root=await git(loc,["rev-parse","--show-toplevel"],true);
  if(root.code!==0)return null;
  const repo={...loc,root:root.stdout.replace(/\r?\n$/,"")};
  const result=await git(repo,["status","--porcelain=v1","-b","-z","--no-renames","--untracked-files=normal"],true);
  if(result.code!==0)throw Error(result.stderr||"Git status unavailable");
  const [heading,...files]=result.stdout.split("\0");
  return {...repo,heading:heading.slice(3),files:files.filter(Boolean).map(line=>({index:line[0],work:line[1],path:line.slice(3)}))};
}
export const actions={
  stage:{title:"Stage file",args:path=>["--literal-pathspecs","add","--",path]},
  unstage:{title:"Unstage file",args:path=>["--literal-pathspecs","restore","--staged","--",path]},
  all:{title:"Stage all changes",args:()=>["add","-A"]},
  commit:{title:"Commit staged changes",args:message=>["commit","-m",message]},
  fetch:{title:"Fetch from remote",args:()=>["fetch","--no-recurse-submodules"]},
  pull:{title:"Pull (fast-forward only)",args:()=>["pull","--ff-only","--no-recurse-submodules"]},
  push:{title:"Push current branch",args:()=>["push","--no-force"]},
  stash:{title:"Stash tracked changes",args:()=>["stash","push"]},
  stashApply:{title:"Apply latest stash",args:()=>["stash","apply","stash@{0}"]},
  switch:{title:"Switch to an existing local branch",args:branch=>["switch","--no-guess","--",branch]},
  branch:{title:"Create and switch to branch",args:branch=>["switch","-c",branch]},
  discard:{title:"Discard unstaged tracked changes",args:path=>["--literal-pathspecs","restore","--worktree","--",path]}
};
