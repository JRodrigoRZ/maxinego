const band = document.querySelector('.moto-bayer');
const stamp = band.getContext('2d');
if (stamp) {
 const bayer = [0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
 const data = stamp.createImageData(band.width,band.height);
 for(let y=0;y<band.height;y++) for(let x=0;x<band.width;x++) {
  const warm=(x/(band.width-1))**1.4*16>bayer[(y%4)*4+x%4];
  data.data.set(warm?[255,112,62,255]:[21,23,27,255],4*(y*band.width+x));
 }
 stamp.putImageData(data,0,0);
}
const canvas=document.querySelector('.moto-dots');
const hero=canvas.parentElement;
const ctx=canvas.getContext('2d');
if(ctx){
 const motion=matchMedia('(prefers-reduced-motion: reduce)');
 let w=0,h=0,px=0,py=0, strength=0, target=0, frame=0;
 function paint(){
  frame=0;
  ctx.clearRect(0,0,w,h);
  if(!w||!h)return;
  strength=motion.matches?0:strength+(target-strength)*.23;
  if(Math.abs(target-strength)<.015)strength=target;
  for(let y=15;y<h;y+=24) for(let x=15;x<w;x+=24){
   const near=Math.max(0,1-Math.hypot(x-px,y-py)/112)*strength;
   ctx.fillStyle='rgba(255,112,62,'+(.15+near*.62)+')';
   ctx.beginPath();
   ctx.arc(x,y,1+near*2.55,0,Math.PI*2);
   ctx.fill();
  }
  if(!motion.matches&&strength!==target)frame=requestAnimationFrame(paint);
 }
 const queue=()=>{if(!frame)frame=requestAnimationFrame(paint)};
 function resize(){
  const rect=hero.getBoundingClientRect();
  w=Math.round(rect.width);h=Math.round(rect.height);
  const scale=Math.min(window.devicePixelRatio||1,2);
  canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  ctx.setTransform(scale,0,0,scale,0,0);queue();
 }
 const track=e=>{
  if(motion.matches||(e.pointerType==='touch'&&e.type==='pointermove'&&!e.buttons))return;
  const r=hero.getBoundingClientRect();
  px=e.clientX-r.left;py=e.clientY-r.top;target=1;queue();
 };
 const leave=()=>{target=0;queue()};
 new ResizeObserver(resize).observe(hero);
 hero.addEventListener('pointermove',track,{passive:true});
 hero.addEventListener('pointerdown',track,{passive:true});
 hero.addEventListener('pointerleave',leave,{passive:true});
 hero.addEventListener('pointercancel',leave,{passive:true});
 hero.addEventListener('pointerup',e=>{if(e.pointerType!=='mouse')leave()},{passive:true});
 motion.addEventListener('change',()=>{strength=0;target=0;queue()});
}
