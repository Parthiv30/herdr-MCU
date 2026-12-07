// Small drawing adapter for the meter proof. Sample values live only in this page.
const demo = {hero:'godi',parts:{},numbers:{}, ram:62, focus:false, reduced:matchMedia('(prefers-reduced-motion: reduce)').matches};
function drawing(type, props={}) {
  const node={type,props,items:[],events:{}};
  let api;
  api=new Proxy(node,{get(self,key){
    if(key in self)return self[key];
    if(key==='move_to'||key==='line_to'){return (x,y)=>{(props.segments??=[]).push([key,x,y]);return api;};}
    if(key==='overflow_hidden')return ()=>{props.clip=true;return api;};
    if(key==='build')return ()=>props;
    if(key==='when')return (condition,fn)=>condition?fn(api):api;
    if(key==='child')return child=>{node.items.push(child);return api};
    if(key==='children')return children=>{node.items.push(...children);return api};
    if(key.startsWith('on_'))return (...args)=>{node.events[key]=args.at(-1);return api};
    return (...args)=>{props[key]=args[0];return api};
  }});
  return api;
}
window.paint_path=(path,color)=>drawing('path',{path,color});
const reviewHost={
  'gpui-kit':{div:()=>drawing('box'),image:src=>drawing('image',{src}),
    PathBuilder:{fill:()=>drawing('shape'),stroke:w=>drawing('line',{stroke:w})},Background:{linear_gradient:(_,a,b)=>[a,b]}},
  'gpui-base':{Popup:{new:(_,trigger)=>drawing('box').child(trigger)}},
  'herdr':{settings:()=>({zoom:1}),shared:key=>({'mcu2.hero':demo.hero,'mcu2.focus':demo.focus,'mcu2.reduceMotion':demo.reduced})[key],window:()=>({active:!document.hidden})},
  './kit.js':{ROOT:'mods/mcu-studio',A:(color,a)=>color.slice(0,7)+Math.round(a*255).toString(16).padStart(2,'0'),
    makdaOn:id=>(id.includes('.')?id.split('.')[0]:'makda')===demo.hero&&demo.parts[id]!==false,
    makdaNum:(key,fallback)=>demo.numbers[key]??fallback},
  './perf.js':{MEM:{total:32,pressure:false},memUsed:()=>demo.ram/100}
};
