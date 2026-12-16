// Coordinates match the fixed 1600 × 1000 mesh and its 26-unit dot pattern.
const workspace=document.querySelector('.main');
const layer=document.createElementNS('http://www.w3.org/2000/svg','svg');
layer.setAttribute('aria-hidden','true');
layer.classList.add('fleet-trails');
workspace.prepend(layer);
const motion=matchMedia('(prefers-reduced-motion: reduce)');
layer.setAttribute('viewBox','0 0 1600 1000');
layer.setAttribute('preserveAspectRatio','none');
const routes=[
 'M0 91L246 152 443 332 712 196 978 316 1190 139 1520 62 1600 5',
 'M0 550L70 413 246 152 495 0',
 'M124 0L246 152 736 0 906 84 978 316 1260 542 1600 647',
 'M1600 202L1412 294 1190 139 906 84 604 128 246 152 0 147',
 'M1300 0L1190 139 1020 0',
 'M1450 0L1520 62 1412 294 1260 542 1284 843 919 1000',
 'M0 320L70 413 443 332 594 509 893 656 1284 843 1600 954',
 'M1600 547L1412 294 1520 62 1190 139 853 218',
 'M0 750L258 608 443 332 246 152 24 18',
 'M0 972L161 864 538 768 594 509 712 196 443 332',
 'M919 1000L893 656 978 316 712 196 594 509 443 332 70 413',
 'M1600 647L1284 843 1455 1000',
 'M363 1000L538 768 893 656 1260 542 978 316',
 'M0 750L161 864 258 608 538 768 363 1000 161 864 -40 1000',
 'M1600 157L1420 115 1190 139 978 316 893 656 594 509',
 'M70 413L258 608 161 864 0 972',
 'M1596 16L1578 241 1593 469 1576 710 1594 988'
];
// Animate only small individual marks. The mesh stays static.
function dot(x,y,r,fill){
 const c=document.createElementNS(layer.namespaceURI,'circle');
 for(const [name,value] of Object.entries({cx:x,cy:y,r,fill}))c.setAttribute(name,value);
 layer.append(c);
 return c;
}
let generation=0;
function layout(){
 const current=++generation;
 layer.getAnimations({subtree:true}).forEach(animation=>animation.cancel());
 layer.replaceChildren();
 if(motion.matches||document.hidden)return;
 for(let i=0;i<12;i++){
  const star=dot(1+26*((17*i+9)%61),1+26*((11*i+5)%38),1.4,'#bceeff');
  star.animate([{opacity:.05},{opacity:.05,offset:.6},{opacity:.75,offset:.8},{opacity:.05}],
   {duration:9000+300*i,delay:-i*1871,iterations:Infinity,easing:'ease-in-out'});
 }
 function trace(index){
  if(current!==generation)return;
  const points=[...routes[index].matchAll(/(-?\d+) (\d+)/g)].map(m=>[+m[1],+m[2]]);
  let length=0;
  const frames=points.map(([x,y],i)=>{
   if(i)length+=Math.hypot(x-points[i-1][0],y-points[i-1][1]);
   return {transform:'translate('+x+'px,'+y+'px)',offset:length};
  });
  frames.forEach(frame=>frame.offset/=length);
  const duration=length/85*1000;
  const group=document.createElementNS(layer.namespaceURI,'g');
  layer.append(group);
  const animations=[];
  for(let j=0;j<16;j++){
   const c=dot(0,0,j===0?2.6:1.9-j*.065,j===0?'white':'#54eaff');
   group.append(c);
   c.style.opacity=String((1-j/16)**2);
   c.animate(frames,{duration,delay:j*35,fill:'both'});
   animations.push(c.animate([{opacity:0},{opacity:+c.style.opacity,offset:.05},{opacity:+c.style.opacity,offset:.94},{opacity:0}],{duration,delay:j*35,fill:'both'}));
  }
  animations.at(-1).onfinish=()=>{
   group.remove();
   trace((index+7)%routes.length);
  };
 }
 trace(3);
 trace(6);
}
layout();
motion.addEventListener('change',layout);
document.addEventListener('visibilitychange',layout);
