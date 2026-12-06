import { exec } from "herdr";

const run = (program, args) => exec(program, args, {timeout:3500});

async function sampleMemory() {
  const vm = await run("/usr/bin/vm_stat", []);
  if (vm.code !== 0) throw Error("VM statistics unavailable");
  const page = Number(vm.stdout.match(/page size of (\d+)/)?.[1]);
  const pages = label => {
    const value = vm.stdout.split("\n").find(line => line.startsWith(label+":"));
    return value ? Number(value.split(":")[1].trim().replace(/\.$/,"")) : 0;
  };
  if (!page) throw Error("VM page size unavailable");
  const wired = pages("Pages wired down")*page;
  const compressed = pages("Pages occupied by compressor")*page;
  const app = Math.max(0,pages("Anonymous pages")-pages("Pages purgeable"))*page;
  const cached = pages("File-backed pages")*page;
  return { used: wired+compressed+app, wired, compressed, app, cached };
}

let lastSample;
let lastSampleAt=0;
let inProgress;
const history=[];
export function memory(){
  if(lastSample&&Date.now()-lastSampleAt<2500)return Promise.resolve(lastSample);
  if(!inProgress)inProgress=sampleMemory().then(value=>{
    lastSampleAt=Date.now();
    history.push(value.used);
    if(history.length>36)history.shift();
    lastSample={...value,history:[...history]};
    return lastSample;
  }).finally(()=>{inProgress=null;});
  return inProgress;
}

let system;
let checkedAt = 0;
export async function capacity() {
  if(system && Date.now()-checkedAt<15000)return system;
  const [ram,swap,pressure,battery,disk,cpu] = await Promise.all([
    run("/usr/bin/memory_pressure",["-Q"]),
    run("/usr/sbin/sysctl",["-n","vm.swapusage"]),
    run("/usr/sbin/sysctl",["-n","kern.memorystatus_vm_pressure_level"]),
    run("/usr/bin/pmset",["-g","batt"]),
    run("/bin/df",["-Pk","/"]),
    run("/usr/sbin/iostat",["-C","-c","2","-w","1"])
  ]);
  const total=Number(ram.stdout.match(/system has (\d+)/i)?.[1]);
  const state=pressure.code===0?({1:"Normal",2:"Warning",4:"Critical"}[pressure.stdout.trim()]??"Unavailable"):"Unavailable";
  const idle=Number(cpu.stdout.trim().split("\n").at(-1)?.trim().split(/\s+/).at(-1));
  const cpuPercent=cpu.code===0&&cpu.stdout.trim()&&idle>=0&&idle<=100?(100-idle)+"%":undefined;
  const batteryLine=battery.stdout.match(/(\d+%); ([^;]+);/);
  const diskFree=Number(disk.stdout.trim().split("\n").at(-1)?.trim().split(/\s+/)[3])*1024;
  system={total,cpu:cpuPercent,battery:batteryLine?.[1],diskFree,swap:swap.stdout.match(/used = (\S+)/)?.[1]??"Unavailable",pressure:state};
  if(total)checkedAt=Date.now();
  return system;
}

export async function listeners() {
  const results=await Promise.all([
    run("/usr/sbin/lsof",["-nP","-iTCP","-sTCP:LISTEN","-Fpcn"]),
    run("/usr/sbin/lsof",["-nP","-iUDP","-Fpcn"])
  ]);
  const rows=[];
  for(const [i,result] of results.entries()){
    let pid="",name="";
    for(const line of result.stdout.split("\n")){
      if(line.startsWith("p")){pid=line.slice(1);name="";}
      if(line.startsWith("c"))name=line.slice(1);
      if(line.startsWith("n")&&pid&&name&&!line.includes("->")&&/:\d+$/.test(line)){
        const address=line.slice(1),protocol=i?"UDP":"TCP";
        if(!rows.some(r=>r.pid===pid&&r.address===address&&r.protocol===protocol))rows.push({pid,name,address,protocol});
      }
    }
  }
  return rows;
}

export const gb = value => Number.isFinite(value) ? (value/1073741824).toFixed(1)+" GB" : "Unavailable";

export async function processes() {
  const result=await run("/bin/ps",["-axo","pid=,user=,rss=,pcpu=,state=,comm="]);
  if(result.code!==0)throw Error("Process inventory unavailable");
  return result.stdout.split("\n").flatMap(line=>{
    const m=line.match(/^\s*(\d+)\s+(\S+)\s+(\d+)\s+([\d.]+)\s+(\S+)\s+(.+)$/);
    if(!m)return [];
    const [,pid,owner,rss,cpu,state,path]=m;
    return [{pid,owner,rss:Number(rss)*1024,cpu:Number(cpu),state,name:path.split("/").pop()??path}];
  });
}
