import { image } from "gpui-kit";

const dir="mods/mcu-studio/armor";
const centered=(name,p,size,k)=>image(dir+"/"+name+".png").absolute().left((p[0]-size/2)*k).top((p[1]-size/2)*k).size(size*k);
const segment=(name,a,b,size,k)=>{
  const angle=Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI;
  const frame=((Math.round(angle/10)*10)%360+360)%360;
  return centered(name+"-"+frame,a,size,k);
};

// Each texture has its joint at the center. Angles come from the live skeleton,
// so only the currently visible pose of each joint is requested.
export function armorLayers(p,time,k){
  const [x,y]=p.hip,knee=[x-21,y+1],ankle=[x-18,y+19],rearKnee=[x+11,y+9];
  return [
    segment("thigh",[x+3,y-2],rearKnee,56,k),
    segment("shin",rearKnee,[x+10,y+26],52,k),
    segment("thigh",p.hip,knee,56,k),
    segment("shin",knee,ankle,52,k),
    centered("chest",[x-3,y-15],47,k),
    centered("helmet",[x-5,y-39+Math.sin(time*1.9)*.55],27,k),
    segment("upper",p.shoulder,p.elbow,50,k),
    segment("fore",p.elbow,p.wrist,48,k)
  ];
}
