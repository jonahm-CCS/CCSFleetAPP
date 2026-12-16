// Keep the moving lines in the exposed gutters, even on long tables.
const workspace=document.querySelector('.main');
const layer=document.createElementNS('http://www.w3.org/2000/svg','svg');
layer.setAttribute('aria-hidden','true');
layer.classList.add('fleet-trails');
workspace.prepend(layer);
const motion=matchMedia('(prefers-reduced-motion: reduce)');
function layout(){
 const {left,width}=workspace.getBoundingClientRect();
 const h=window.innerHeight, w=width;
 const top=Math.max(0,workspace.querySelector('header').getBoundingClientRect().bottom);
 const pad=parseFloat(getComputedStyle(document.querySelector('main')).paddingLeft);
 const x=pad/2,y=top+x;
 layer.style.left=left+'px';
 layer.style.width=w+'px';
 layer.setAttribute('viewBox',`0 0 ${w} ${h}`);
 const routes=[
  [`M0 ${y} L${w*.17} ${y-5} ${w*.29} ${y+4} ${w*.59} ${y-3} ${w*.78} ${y+5} ${w} ${y-3}`,4.8,-1],
  [`M${w-x} ${h} L${w-x-4} ${h*.75} ${w-x+5} ${h*.48} ${w-x-3} ${y} ${w*.81} ${y+5}`,4.1,-2],
  [`M${x} 0 L${x+4} ${h*.28} ${x-5} ${h*.54} ${x+4} ${h*.73} ${x} ${h}`,5.2,-.6],
  [`M${w} ${y+3} L${w*.8} ${y-6} ${w*.59} ${y-3} ${w*.32} ${y+6} ${x} ${y-4}`,6.3,-4]
 ];
 layer.replaceChildren();
 for(const [path,duration,delay] of routes){
  const line=(color,size,opacity)=>{
   const p=document.createElementNS(layer.namespaceURI,'path');
   for(const [key,value] of Object.entries({d:path,fill:'none',stroke:color,'stroke-width':size,'stroke-opacity':opacity,'stroke-linecap':'round'}))p.setAttribute(key,value);
   layer.append(p);return p;
  };
  const length=line('#4eccff',1,.32).getTotalLength();
  if(motion.matches)continue;
  for(const [tail,color,size,opacity] of [[124,'#007aff',6,.16],[96,'#008cff',2,.55],[54,'#00d9ff',2,.92],[23,'#6dfaff',3,1],[6,'white',4,1]]){
   const p=line(color,size,opacity);
   p.setAttribute('stroke-dasharray',tail+' '+(length+400));
   p.animate([{strokeDashoffset:String(tail+10)},{strokeDashoffset:String(tail-length-145)}],
    {duration:duration*1000/0.85,delay:delay*1000/0.85,iterations:Infinity,easing:'linear'});
  }
 }
}
layout();
window.addEventListener('resize',layout);
motion.addEventListener('change',layout);
