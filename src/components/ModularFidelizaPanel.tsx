import React,{useEffect,useRef,useState} from 'react';
import QRCode from 'qrcode';
import {FidelizaQrReader} from './storeadmin/FidelizaQrReader';
import {QrCode,Users,RefreshCw,Gift} from 'lucide-react';
import {readModularFideliza,mutateModularFideliza,isModularQr,MODULAR_REWARDS,type FidelizaState,type Reward,type Card} from '../lib/modularFideliza';
const box='rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900 space-y-3 min-w-0';
const button='min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold dark:border-slate-600 disabled:opacity-40';
const primary=button+' bg-blue-600 text-white border-blue-600';
const input='min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 dark:bg-slate-950 dark:border-slate-700';
const parseModularQr=(raw:string)=>{const x=raw.trim();if(!isModularQr(x))throw Error('QR independiente inválido');return x};
export function ModularFidelizaPanel({workspace,admin=false}:{key?:string;workspace:string;admin?:boolean}){
 const [data,setData]=useState<FidelizaState|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[goal,setGoal]=useState(5),[reward,setReward]=useState<Reward>('producto_demo'),[enabled,setEnabled]=useState(true),[qr,setQr]=useState(''),[qrImage,setQrImage]=useState(''),[matched,setMatched]=useState<string|null>(null),[consent,setConsent]=useState(false),[identity,setIdentity]=useState(false),[sourceKind,setSourceKind]=useState<'venta_demo'|'servicio_demo'>('venta_demo'),[ref,setRef]=useState('');
 const inFlight=useRef(false),controller=useRef<AbortController|null>(null),request=useRef<{key:string;id:string}|null>(null);
 const read=async(signal:AbortSignal)=>{const d=await readModularFideliza(workspace,admin,signal);if(signal.aborted)return;setData(d);setGoal(d.program?.goal??5);setReward(d.program?.reward??'producto_demo');setEnabled(d.program?.enabled??true)};
 async function run(op?:string,payload:Record<string,unknown>={}){
  if(inFlight.current)return;inFlight.current=true;setBusy(true);setNotice('');const c=new AbortController();controller.current?.abort();controller.current=c;
  try{
   if(op){const r=await mutateModularFideliza(workspace,admin,op,payload,c.signal);if(c.signal.aborted)return;
    if(r.qr&&r.card_id){setQr(r.qr);setMatched(r.card_id);setQrImage(await QRCode.toDataURL(r.qr,{width:220,margin:2}));setIdentity(false)}
    else if(op==='lookup'){setMatched(r.card_id??null);setIdentity(false)}
    else if(op==='revoke'){setQr('');setMatched(null);setQrImage('');setIdentity(false)}
    else if(op==='register_source'){setRef('');setIdentity(false)}
    else if(['stamp','redeem','reverse'].includes(op)){request.current=null;setIdentity(false)}
    if(op==='issue')setConsent(false);setNotice(r.replayed?'Movimiento ya registrado, sin duplicar.':'Operación ficticia registrada.');
   }
   await read(c.signal);
  }catch(e){if(!c.signal.aborted){setNotice((e as Error).message);if(op==='lookup'){setMatched(null);setIdentity(false)}try{await read(c.signal)}catch{setData(null);setQr('');setQrImage('');setMatched(null);setIdentity(false)}}}
  finally{if(controller.current===c){inFlight.current=false;setBusy(false)}}
 }
 useEffect(()=>{inFlight.current=false;setData(null);setQr('');setQrImage('');setMatched(null);setIdentity(false);void run();return()=>controller.current?.abort()},[workspace,admin]);
 const card:Card|undefined=data?.cards.find(c=>c.id===matched&&!c.revoked);
 const action=(op:string,payload:Record<string,unknown>)=>void run(op,payload);
 function movement(op:'stamp'|'redeem'|'reverse',extra:Record<string,unknown>={}){if(!identity||!card||!isModularQr(qr))return;const key=JSON.stringify([op,card.id,extra]);if(request.current?.key!==key)request.current={key,id:crypto.randomUUID()};action(op,{...extra,qr,identity_checked:true,operation_id:request.current.id})}
 return <section className="space-y-3">
  <header className={box}><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-extrabold flex items-center gap-2"><Gift className="size-5 text-blue-600"/>{data?.fideliza?'Fideliza y Clientes · M1D':'Clientes · M1D'}</h2><button className={button} disabled={busy} onClick={()=>void run()}><RefreshCw className="size-4 inline"/> Actualizar</button></div><p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-950">Simulación privada: solo clientes, ventas y servicios ficticios. No registra compras reales, no envía mensajes ni modifica tiendas. La verificación simula una comprobación externa, no es una integración con caja o reservas.</p></header>
  {notice&&<p className={box+' text-sm'} role="status">{notice}</p>}{busy&&<p role="status">Consultando piloto…</p>}
  {data&&<>
   <div className={box}><h3 className="font-bold flex gap-2 items-center"><Users className="size-5"/>Clientes ({data.customers.length})</h3><button className={primary} disabled={busy||data.customers.length>=200} onClick={()=>action('customer',{profile_id:crypto.randomUUID()})}>Crear cliente ficticio</button>
   {data.fideliza&&<label className="flex gap-2 text-xs"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>Confirmo consentimiento de ejemplo para emitir tarjeta de prueba.</label>}
   {!data.customers.length&&<p className="text-sm">Aún no hay clientes de prueba.</p>}
   {data.customers.map(p=>{const c=data.cards.find(c=>c.profile_id===p.id);return <div key={p.id} className="border rounded-lg p-3 flex flex-wrap justify-between gap-2 items-center"><div><b className="text-sm">Cliente ficticio {String(p.alias).padStart(3,'0')}</b>{c&&<p className="text-xs">{c.revoked?'Tarjeta revocada':c.balance+' sellos · meta '+c.goal}</p>}</div>{data.fideliza&&(!c?<button className={button} disabled={busy||!consent||!data.program?.enabled} onClick={()=>action('issue',{profile_id:p.id,consent:true})}>Emitir QR</button>:!c.revoked&&<div className="flex gap-2 flex-wrap"><button className={button} disabled={busy||!data.program?.enabled} onClick={()=>action('rotate',{card_id:c.id})}>Renovar QR</button><button className={button} disabled={busy} onClick={()=>{if(window.confirm('¿Revocar esta tarjeta ficticia? El QR dejará de funcionar.'))action('revoke',{card_id:c.id})}}>Revocar tarjeta</button></div>)}</div>})}</div>
   {data.fideliza&&<>
    <div className={box}><h3 className="font-bold">Programa de sellos</h3><p className="text-xs">Los cambios de meta o recompensa se aplican solo a tarjetas nuevas.</p><div className="grid gap-2 sm:grid-cols-2"><label className="text-sm">Meta de sellos<select className={input} value={goal} onChange={e=>setGoal(+e.target.value)}>{Array.from({length:9},(_,i)=>i+2).map(i=><option key={i}>{i}</option>)}</select></label><label className="text-sm">Recompensa de prueba<select className={input} value={reward} onChange={e=>setReward(e.target.value as Reward)}>{Object.entries(MODULAR_REWARDS).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label></div><label className="flex gap-2 text-sm"><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/>Habilitar simulación</label><button className={primary} disabled={busy} onClick={()=>action('configure',{goal,reward,enabled,revision:data.program?.revision??null})}>Guardar programa ficticio</button></div>
    <div className={box}><h3 className="font-bold flex items-center gap-2"><QrCode className="size-5"/>Identificación QR</h3>{qrImage&&<div className="flex flex-col items-center gap-2"><img alt="QR ficticio de fidelización" width={180} height={180} src={qrImage}/><button className={button} onClick={()=>void navigator.clipboard.writeText(qr)}>Copiar código ficticio</button></div>}<FidelizaQrReader disabled={busy||!data.program?.enabled} placeholder="MXF-M1D:…" parseCode={parseModularQr} onToken={code=>{setQr(code);setMatched(null);setIdentity(false);setQrImage('');action('lookup',{qr:code})}}/>
     {card&&data.program?.enabled&&<><p className="text-sm font-bold">Tarjeta verificada · {card.balance}/{card.goal} sellos · {MODULAR_REWARDS[card.reward]}</p><div className="flex gap-1 flex-wrap">{Array.from({length:card.goal},(_,i)=><span key={i} className={'size-7 rounded-full border grid place-content-center text-xs '+(i<Math.min(card.balance,card.goal)?'bg-blue-600 text-white':'')}>{i+1}</span>)}</div>
      <div className="grid gap-2 sm:grid-cols-2"><label className="text-sm">Operación ficticia<select className={input} value={sourceKind} onChange={e=>setSourceKind(e.target.value as typeof sourceKind)}><option value="venta_demo">Venta completada (demo)</option><option value="servicio_demo">Servicio realizado (demo)</option></select></label><label className="text-sm">Referencia LAB-M1D (6 dígitos)<input className={input} inputMode="numeric" value={ref} maxLength={6} onChange={e=>setRef(e.target.value.replace(/[^0-9]/g,''))}/></label></div><button className={button} disabled={busy||!/^\d{6}$/.test(ref)} onClick={()=>action('register_source',{qr,kind:sourceKind,reference:'LAB-M1D-'+ref})}>Registrar operación ficticia</button>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={identity} onChange={e=>setIdentity(e.target.checked)}/>Confirmo identidad y operación simulada.</label>
      {data.sources.filter(s=>s.card_id===card.id).map(s=><div key={s.id} className="rounded-lg border p-3 space-y-2 text-sm"><b>{s.reference} · {s.kind==='venta_demo'?'Venta':'Servicio'}</b><p>{s.cancelled?'Cancelada':s.reversed?'Sello revertido':s.used?'Sello registrado':s.verified?'Verificada (demo)':'Pendiente de verificar'}</p><div className="flex flex-wrap gap-2">{!s.cancelled&&!s.verified&&<button className={button} disabled={busy||!identity} onClick={()=>{action('verify_source',{qr,source_id:s.id,verified_demo:true});setIdentity(false)}}>Verificar operación demo</button>}{s.verified&&!s.used&&!s.cancelled&&<button className={primary} disabled={busy||!identity} onClick={()=>movement('stamp',{source_id:s.id})}>Otorgar sello</button>}{!s.cancelled&&(!s.used||s.reversed)&&<button className={button} disabled={busy} onClick={()=>action('cancel_source',{qr,source_id:s.id})}>Cancelar operación</button>}</div></div>)}
      <button className={primary} disabled={busy||!identity||card.balance<card.goal} onClick={()=>movement('redeem')}>Canjear recompensa ficticia</button>
      <h4 className="font-bold">Movimientos de la tarjeta</h4>{data.movements.filter(m=>m.card_id===card.id).map(m=><div key={m.id} className="flex flex-wrap justify-between items-center gap-2 border rounded-lg p-3 text-sm"><span>{m.kind==='stamp'?'Sello':m.kind==='redeem'?'Canje':'Reversión'} · {m.delta>0?'+':''}{m.delta}{m.reversed?' · revertido':''}</span>{!m.reversed&&m.kind!=='reverse'&&<button className={button} disabled={busy||!identity} onClick={()=>movement('reverse',{movement_id:m.id})}>Revertir</button>}</div>)}
     </>}
    </div>
   </>}
  </>}
 </section>
}
