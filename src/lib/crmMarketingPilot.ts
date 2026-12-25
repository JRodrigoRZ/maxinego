import { bookingClock } from './bookingTime';
import { isCustomerDirectoryPilot, type CustomerEntry } from './customerDirectory';
import { whatsappNumber } from './orderContact';
export const CRM_MARKETING_PILOT_EVIDENCE='pilot_simulation_v1';
export type CrmDecision='granted'|'revoked';
export type CrmConsentEvent={id:string;position:number;tenant_id:string;profile_id:string;contact_hash:string;channel:'whatsapp';purpose:'marketing';evidence:typeof CRM_MARKETING_PILOT_EVIDENCE;decision:CrmDecision;recorded_at:string};
export type CrmConsentState='simulated_granted'|'simulated_revoked'|'pending'|'no_profile'|'invalid_phone'|'shared_phone';
export type CrmAudience={entry:CustomerEntry;contactHash:string;state:CrmConsentState;latest:CrmConsentEvent|null;lastCompletedOrderRequest:string|null;daysSinceCompletedRequest:number|null;newThisMonth:boolean;repeatPurchases:boolean};
export type CrmSegment='all'|'new'|'repeated'|'vip'|'winback'|'eligible';
export const CRM_SEGMENTS:ReadonlyArray<{key:CrmSegment;label:string;help:string}>=[
 {key:'all',label:'Toda la cartera',help:'Pedidos y fichas manuales'},
 {key:'new',label:'Nuevos del mes',help:'Primer registro o pedido este mes'},
 {key:'repeated',label:'Compradores recurrentes',help:'2 pedidos completados solicitados en 90 días'},
 {key:'vip',label:'VIP',help:'Etiqueta interna de Clientes'},
 {key:'winback',label:'Recuperación (30 días)',help:'Último pedido hoy completado solicitado hace 30 días o más'},
 {key:'eligible',label:'Permiso simulado',help:'Contacto único y permiso ficticio vigente'},
];
const civil=(day:string)=>Date.parse(day+'T00:00:00Z')/86400000;
export async function crmContactHash(tenant:string,phone:string) {
 const normalized=whatsappNumber(phone);
 if(!normalized)return '';
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('crm-marketing-pilot-v1\n'+tenant+'\n'+normalized));
 return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
export async function buildCrmAudience(tenant:string,entries:readonly CustomerEntry[],events:readonly CrmConsentEvent[],now=Date.now()):Promise<CrmAudience[]>{
 if(!isCustomerDirectoryPilot(tenant))throw Error('CRM disponible solo en el Laboratorio.');
 const latest=new Map<string,CrmConsentEvent>(),positions=new Set<number>();
 for(const e of events){
  if(e.tenant_id!==tenant||e.channel!=='whatsapp'||e.purpose!=='marketing'||e.evidence!==CRM_MARKETING_PILOT_EVIDENCE||
    !Number.isSafeInteger(e.position)||e.position<1||positions.has(e.position)||!['granted','revoked'].includes(e.decision)||
    !/^[0-9a-f]{64}$/.test(e.contact_hash)||!Number.isFinite(Date.parse(e.recorded_at)))throw Error('Consentimiento de prueba no verificable.');
  positions.add(e.position);
  if(!latest.has(e.profile_id)||latest.get(e.profile_id)!.position<e.position)latest.set(e.profile_id,e);
 }
 const count=new Map<string,number>();
 for(const c of entries){
  if(c.operations.some(o=>o.tenant_id!==tenant||o.kind!=='order')||c.profile&&c.profile.tenant_id!==tenant)throw Error('Cartera comercial no válida.');
  const phone=whatsappNumber(c.phone);if(phone)count.set(phone,(count.get(phone)??0)+1);
 }
 const today=bookingClock(now).today,todayNum=civil(today);
 return Promise.all(entries.map(async c=>{
  const phone=whatsappNumber(c.phone), contactHash=await crmContactHash(tenant,c.phone);
  const event=c.profile?latest.get(c.profile.id)??null:null;
  let state:CrmConsentState=!phone?'invalid_phone':(count.get(phone)??0)>1?'shared_phone':!c.profile||c.identity==='unmatched'?'no_profile':'pending';
  if(state==='pending'&&event?.contact_hash===contactHash)state=event.decision==='granted'?'simulated_granted':'simulated_revoked';
  // La base no tiene una fecha de transición a completado. No simularla con updated_at.
  const dates=c.operations.filter(o=>o.kind==='order'&&o.status==='completado'&&Date.parse(o.created_at)<=now)
    .map(o=>bookingClock(Date.parse(o.created_at)).today).sort();
  const last=dates.at(-1)??null;
  return {entry:c,contactHash,state,latest:event,lastCompletedOrderRequest:last,daysSinceCompletedRequest:last?todayNum-civil(last):null,
    newThisMonth:c.firstDay.startsWith(today.slice(0,7)),repeatPurchases:dates.filter(d=>todayNum-civil(d)<90).length>=2};
 }));
}
export function matchesCrmSegment(row:CrmAudience,segment:CrmSegment) {
 switch(segment){
  case 'new':return row.newThisMonth;
  case 'repeated':return row.repeatPurchases;
  case 'vip':return row.entry.profile?.tags.includes('VIP')===true;
  case 'winback':return row.daysSinceCompletedRequest!==null&&row.daysSinceCompletedRequest>=30;
  case 'eligible':return row.state==='simulated_granted';
  default:return true;
 }
}
