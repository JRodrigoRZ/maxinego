import React,{useEffect,useRef,useState} from 'react';
import {Camera,ImageUp,ScanLine,X} from 'lucide-react';
import {parseFidelizaQr} from '../../lib/fidelizaVisits';
type Decoder=typeof import('jsqr')['default'];
async function decodeImage(source:CanvasImageSource,width:number,height:number,decoder:Decoder,limit:number){
 if(!width||!height||width>16000||height>16000)return null;
 const scale=Math.min(1,limit/Math.max(width,height));
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
 const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return null;
 ctx.drawImage(source,0,0,canvas.width,canvas.height);
 const img=ctx.getImageData(0,0,canvas.width,canvas.height);
 return decoder(img.data,img.width,img.height,{inversionAttempts:'attemptBoth'})?.data??null;
}
const btn='min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold disabled:opacity-50 flex-1';
export function FidelizaQrReader({disabled,onToken,parseCode=parseFidelizaQr,placeholder="MXF1:…"}:{disabled:boolean;onToken:(token:string)=>void;parseCode?:(code:string)=>string;placeholder?:string}){
 const [camera,setCamera]=useState(false),[working,setWorking]=useState(false),[manual,setManual]=useState(''),[error,setError]=useState('');
 const video=useRef<HTMLVideoElement>(null), tracks=useRef<MediaStream|null>(null),frame=useRef(0),generation=useRef(0);
 const active=useRef(true);
 const stop=()=>{generation.current++;cancelAnimationFrame(frame.current);tracks.current?.getTracks().forEach(t=>t.stop());tracks.current=null;if(video.current)video.current.srcObject=null;};
 useEffect(()=>{active.current=true;return()=>{active.current=false;stop()}},[]);
 useEffect(()=>{if(disabled){stop();setCamera(false);setWorking(false);setManual('')}},[disabled]);
 const accept=(code:string)=>{
   try{const token=parseCode(code);stop();setCamera(false);setWorking(false);setManual('');setError('');onToken(token);return true}
   catch{setError('El QR no corresponde a MaxiNego Fideliza.');return false}
 };
 async function start(){
   if(disabled||working||camera)return;
   setError('');setWorking(true);setCamera(true);
   const seq=++generation.current;
   try{
     if(!navigator.mediaDevices?.getUserMedia)throw Error('Cámara no disponible.');
     const decoder=(await import('jsqr')).default;
     if(!active.current||generation.current!==seq)return;
     const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280}},audio:false});
     if(!active.current||generation.current!==seq){stream.getTracks().forEach(t=>t.stop());return}
     tracks.current=stream;
     const v=video.current;if(!v)throw Error('Cámara no disponible.');
     v.srcObject=stream;await v.play();setWorking(false);
     let last=0;
     const scan=async(t:number)=>{
       if(!active.current||generation.current!==seq)return;
       if(t-last>=300&&v.readyState>=2){last=t;
         try{const result=await decodeImage(v,v.videoWidth,v.videoHeight,decoder,760);
           if(result&&active.current&&generation.current===seq&&accept(result))return;
         }catch{if(active.current&&generation.current===seq)setError('No se pudo leer la cámara. Podés cargar una imagen.')}
       }
       if(active.current&&generation.current===seq)frame.current=requestAnimationFrame(scan);
     };
     frame.current=requestAnimationFrame(scan);
   }catch{
     if(active.current&&generation.current===seq){stop();setCamera(false);setWorking(false);setError('No pudimos acceder a la cámara. Revisá permisos o cargá la imagen del QR.')}
   }
 }
 async function fromFile(file:File|undefined){
   if(!file||disabled||working)return;
   stop();setCamera(false);setWorking(true);setError('');
   if(file.size>8*1024*1024||!file.type.startsWith('image/')){setWorking(false);setError('Elegí una imagen de hasta 8 MB.');return}
   const seq=++generation.current;const url=URL.createObjectURL(file);
   try{
     const decoder=(await import('jsqr')).default;
     const image=new Image();image.src=url;await image.decode();
     const result=await decodeImage(image,image.naturalWidth,image.naturalHeight,decoder,1400);
     if(active.current&&generation.current===seq){if(!result)setError('No encontramos un QR legible en esta imagen.');else accept(result);}
   }catch{if(active.current&&generation.current===seq)setError('No se pudo leer la imagen.')}
   finally{URL.revokeObjectURL(url);if(active.current&&generation.current===seq)setWorking(false)}
 }
 return <div className="space-y-3">
   <div className="flex flex-wrap gap-2">
     <button type="button" className={btn} disabled={disabled||working||camera} onClick={()=>void start()}><Camera className="inline size-4 mr-1" aria-hidden/>Abrir cámara</button>
     <label className={btn+' cursor-pointer text-center '+(disabled||working?'opacity-50 pointer-events-none':'')}><ImageUp className="inline size-4 mr-1" aria-hidden/>Cargar QR<input className="sr-only" aria-label="Cargar imagen QR" type="file" accept="image/*" disabled={disabled||working} onChange={e=>{const file=e.target.files?.[0];e.target.value='';void fromFile(file)}}/></label>
   </div>
   <div className={camera?'space-y-2':'hidden'}><video ref={video} autoPlay muted playsInline className="w-full max-h-56 rounded-lg bg-black object-contain" aria-label="Vista previa de cámara"/><button type="button" className={btn+' w-full'} onClick={()=>{stop();setCamera(false);setWorking(false)}}><X className="inline size-4" aria-hidden/>Cerrar cámara</button></div>
   <form className="space-y-2" onSubmit={e=>{e.preventDefault();accept(manual)}}>
     <label className="block text-sm font-medium">Código QR (alternativa manual)<input type="password" value={manual} onChange={e=>setManual(e.target.value)} autoComplete="off" spellCheck={false} placeholder={placeholder} disabled={disabled||working} className="w-full min-h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 mt-1 text-sm"/></label>
     <button className={btn+' w-full'} disabled={disabled||working||!manual.trim()}><ScanLine className="inline size-4 mr-1" aria-hidden/>Identificar tarjeta</button>
   </form>
   {working&&<p role="status" className="text-sm text-slate-500">Preparando lector QR…</p>}
   {error&&<p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
   <p className="text-xs text-slate-500 dark:text-slate-400">La cámara y las imágenes se procesan en este dispositivo; no se suben a MaxiNego.</p>
 </div>
}
