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
function layout(){
 layer.replaceChildren();
 if(motion.matches)return;
 // Batch scattered stars into independent phases instead of animating 2,418 nodes.
 const groups=Array.from({length:64},()=>[]);
 let seed=947;
 for(let x=1;x<1600;x+=26)for(let y=1;y<1000;y+=26){
  seed=(Math.imul(1664525,seed)+1013904223)>>>0;
  groups[seed>>>26].push('M'+x+' '+y+'h.01');
 }
 groups.forEach((dots,i)=>{
  const stars=document.createElementNS(layer.namespaceURI,'path');
  stars.setAttribute('d',dots.join(''));
  stars.setAttribute('stroke',i%3?'#c6f4ff':'#75cbff');
  stars.setAttribute('stroke-linecap','round');
  stars.setAttribute('fill','none');
  layer.append(stars);
  const duration=4200+(i*937)%4800;
  stars.animate([{opacity:.05,strokeWidth:'1.3px'}, {offset:.38,opacity:.12,strokeWidth:'1.5px'},
   {offset:.5,opacity:i%4?.62:1,strokeWidth:i%4?'2.2px':'3.4px'},
   {offset:.66,opacity:.09,strokeWidth:'1.5px'},{opacity:.05,strokeWidth:'1.3px'}],
   {duration,delay:-duration*i/64,iterations:Infinity,easing:'ease-in-out'});
 });
 for(const [i,path] of routes.entries()){
  const line=(color,size,opacity)=>{
   const p=document.createElementNS(layer.namespaceURI,'path');
   for(const [key,value] of Object.entries({d:path,fill:'none',stroke:color,'stroke-width':size,'stroke-opacity':opacity,'stroke-linecap':'round'}))p.setAttribute(key,value);
   layer.append(p);return p;
  };
  const length=line('#4eccff',.8,.11).getTotalLength();
  const duration=(length+155)/255,delay=-duration*((i*.618+.31)%1);
  for(const [tail,color,size,opacity] of [[124,'#007aff',6,.16],[96,'#008cff',2,.55],[54,'#00d9ff',2,.92],[23,'#6dfaff',3,1],[6,'white',4,1]]){
   const p=line(color,size,opacity);
   p.setAttribute('stroke-dasharray',tail+' '+(length+400));
   p.animate([{strokeDashoffset:String(tail+10)},{strokeDashoffset:String(tail-length-145)}],
    {duration:duration*1000/0.85,delay:delay*1000/0.85,iterations:Infinity,easing:'linear'});
  }
 }
}
layout();

motion.addEventListener('change',layout);
