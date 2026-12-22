import { bookingClock } from './bookingTime';
import { whatsappNumber } from './orderContact';
import { declaredContactKey, emptyCustomerActivity, type CustomerEntry } from './customerDirectory';

export const CUSTOMER_TAGS = ['VIP','Frecuente','Nuevo','Preferente'] as const;
export type CustomerTag = typeof CUSTOMER_TAGS[number];
export type CustomerProfile = {
  id:string; tenant_id:string; key_hash:string; manual:boolean; name:string|null; phone:string|null;
  email:string|null; tags:CustomerTag[]; revision:string; created_at:string;
};
export type ManualCustomerInput = {name:string;phone:string;email:string;tags:CustomerTag[]};
export function validateTags(tags:readonly CustomerTag[]) {
  if (!Array.isArray(tags) || tags.some(t=>!CUSTOMER_TAGS.includes(t)) || new Set(tags).size!==tags.length)
    throw new Error('Elegí etiquetas comerciales válidas.');
  return [...tags];
}
export function validateManualContact(input:ManualCustomerInput) {
  const name=input.name.trim().replace(/\s+/g,' ').normalize('NFC'), phone=whatsappNumber(input.phone);
  const email=input.email.trim().toLowerCase();
  if(name.length<2||name.length>100)throw new Error('Ingresá un nombre de 2 a 100 caracteres.');
  if(!phone)throw new Error('Ingresá un teléfono válido, con código de país si no es de Bolivia.');
  if(email&&(email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)||email.split('@').length!==2))throw new Error('El correo no es válido.');
  return {name,phone,email:email||null,tags:validateTags(input.tags),key:declaredContactKey(phone,name,email)};
}
// Hash con ámbito por comercio: no se duplica el contacto declarado en las filas de etiquetas.
export async function profileKeyHash(tenantId:string,key:string) {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(tenantId+'\n'+key));
  return [...new Uint8Array(bytes)].map(v=>v.toString(16).padStart(2,'0')).join('');
}
export async function attachCustomerProfiles(tenantId:string,entries:readonly CustomerEntry[],profiles:readonly CustomerProfile[]):Promise<CustomerEntry[]> {
  const hashEntries=await Promise.all(entries.map(async entry=>[await profileKeyHash(tenantId,entry.key),entry] as const));
  const byHash=new Map(hashEntries);
  const seen=new Set<string>();
  for(const p of profiles){
    if(p.tenant_id!==tenantId||seen.has(p.key_hash)||!/^[0-9a-f]{64}$/.test(p.key_hash)||!p.id||!p.revision||!Number.isFinite(Date.parse(p.created_at))) throw new Error('Ficha no válida.');
    seen.add(p.key_hash);
    validateTags(p.tags);
    const existing=byHash.get(p.key_hash);
    if(p.manual){
      const contact=validateManualContact({name:p.name??'',phone:p.phone??'',email:p.email??'',tags:p.tags});
      if(await profileKeyHash(tenantId,contact.key)!==p.key_hash)throw new Error('Ficha manual no válida.');
      if(existing){const manualDay=bookingClock(Date.parse(p.created_at)).today;byHash.set(p.key_hash,{...existing,firstDay:existing.firstDay<manualDay?existing.firstDay:manualDay,profile:p});}
      else byHash.set(p.key_hash,{key:contact.key,name:contact.name,phone:contact.phone,email:contact.email??'',identity:'manual',profile:p,
        operations:[],firstDay:bookingClock(Date.parse(p.created_at)).today,lastDay:'',completedOrders:0,orderAmount:0,confirmedAppointments:0,repeated:false,inactive:false,activity:emptyCustomerActivity()});
    }else if(p.name!==null||p.phone!==null||p.email!==null)throw new Error('Ficha de historial no válida.');
    else if(existing)byHash.set(p.key_hash,{...existing,profile:p});
    // Una etiqueta sin historial vigente no se convierte en una identidad nueva.
  }
  const recent=(c:CustomerEntry)=>Date.parse(c.operations[0]?.created_at??c.profile?.created_at??'');
  return [...byHash.values()].sort((a,b)=>recent(b)-recent(a)||a.key.localeCompare(b.key));
}

// 1D: disponibilidad de una ficha administrativa persistente. NO acredita
// identidad, afiliación, consentimiento, puntos ni acceso a tarjeta.
export type FidelizaPreparation = 'prepared'|'pending'|'unidentified';
export function fidelizaPreparation(entry:Pick<CustomerEntry,'identity'|'profile'>):FidelizaPreparation {
  if(entry.identity==='unmatched')return 'unidentified';
  if(entry.profile)return 'prepared';
  // Las fichas manuales existen únicamente si ya fueron persistidas.
  return entry.identity==='manual'?'unidentified':'pending';
}
