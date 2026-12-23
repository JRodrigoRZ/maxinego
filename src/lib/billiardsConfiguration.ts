export const BILLIARDS_PILOT_ID='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12';
export const isBilliardsPilot=(id:string)=>id===BILLIARDS_PILOT_ID;
export const billiardsDays=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
export type BilliardsDay={day:number;enabled:boolean;open:number;close:number};
export type BilliardsTable={id:string;table_no:number;name:string;rate_cents:number;enabled:boolean};
export type BilliardsConfiguration={schedule:BilliardsDay[];revision:string;updated_at:string};
export type BilliardsState={config:BilliardsConfiguration|null;tables:BilliardsTable[]};
export type BilliardsTableInput={name:string;rate_cents:number;enabled:boolean};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const int=(v:unknown,lo:number,hi:number):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=lo&&v<=hi;
export function validateWeek(v:unknown):BilliardsDay[]{
 if(!Array.isArray(v)||v.length!==7)throw Error('Configurá los siete días.');
 const rows=v.map((r,i)=>{
  if(!r||typeof r!=='object'||r.day!==i||typeof r.enabled!=='boolean'||!int(r.open,0,1425)||!int(r.close,r.open+15,r.open+1440)||r.open%15||r.close%15)throw Error('Verificá apertura, cierre y día siguiente de '+billiardsDays[i]+'.');
  return {day:i,enabled:r.enabled,open:r.open,close:r.close};
 });
 for(let i=0;i<7;i++){const a=rows[i],b=rows[(i+1)%7];if(a.enabled&&b.enabled&&a.close>1440+b.open)throw Error('El horario de '+billiardsDays[i]+' se superpone con '+billiardsDays[(i+1)%7]+'.')}
 return rows;
}
export function validateTable(v:unknown):BilliardsTableInput{
 const t=v as BilliardsTableInput;
 if(!t||typeof t.name!=='string'||typeof t.enabled!=='boolean'||!int(t.rate_cents,100,100000))throw Error('La tarifa debe estar entre Bs 1 y Bs 1000.');
 const name=t.name.trim();
 if(name.length<2||name.length>40||/[\x00-\x1f\x7f]/.test(name))throw Error('Ingresá un nombre de mesa válido.');
 return {name,rate_cents:t.rate_cents,enabled:t.enabled};
}
export function centsFromBs(s:string){
 const normalized=s.trim().replace(',','.');
 if(!/^\d{1,4}(\.\d{1,2})?$/.test(normalized))throw Error('Ingresá un importe válido, con hasta dos decimales.');
 const cents=Math.round(Number(normalized)*100);
 if(!int(cents,100,100000))throw Error('La tarifa debe estar entre Bs 1 y Bs 1000.');
 return cents;
}
export function verifyBilliardsState(value:unknown):BilliardsState{
 const v=value as BilliardsState;
 if(!v||!Array.isArray(v.tables)||v.tables.length>12)throw Error('No se pudo verificar la configuración.');
 if(v.config===null&&v.tables.length===0)return {config:null,tables:[]};
 if(!v.config||!uuid(v.config.revision)||typeof v.config.updated_at!=='string'||!Number.isFinite(Date.parse(v.config.updated_at)))throw Error('Configuración no válida.');
 const ids=new Set<string>(),nos=new Set<number>(),names=new Set<string>();
 const tables=v.tables.map(t=>{
  if(!t||!uuid(t.id)||ids.has(t.id)||!int(t.table_no,1,12)||nos.has(t.table_no))throw Error('Mesa no válida.');
  const input=validateTable(t),key=input.name.toLowerCase();
  if(names.has(key))throw Error('Nombre de mesa duplicado.');
  ids.add(t.id);nos.add(t.table_no);names.add(key);
  return {id:t.id,table_no:t.table_no,...input};
 }).sort((a,b)=>a.table_no-b.table_no);
 return {config:{schedule:validateWeek(v.config.schedule),revision:v.config.revision,updated_at:v.config.updated_at},tables};
}
export const formatBilliardsTime=(m:number)=>String(Math.floor(m/60)%24).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
export const formatBilliardsRate=(c:number)=>'Bs '+(c/100).toLocaleString('es-BO',{minimumFractionDigits:2,maximumFractionDigits:2});
