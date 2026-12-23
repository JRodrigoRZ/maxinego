import {fixtureValid} from './referralLeads';
export type ReferralCredit={id:string;months:1;created_at:string;applied_at:string|null;sources:string[]};
export type ReferralCreditState={can_review:boolean;valid_count:number;unused_count:number;next_group:string[];credits:ReferralCredit[]};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const date=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=12;
const group=(v:unknown):v is string[]=>Array.isArray(v)&&v.length<=3&&v.every(fixtureValid)&&new Set(v).size===v.length;
export function verifyReferralCredits(value:unknown):ReferralCreditState{
 const d=value as ReferralCreditState;
 if(!d||typeof d.can_review!=='boolean'||!count(d.valid_count)||!count(d.unused_count)||d.unused_count>d.valid_count||!group(d.next_group)
   ||d.next_group.length!==Math.min(3,d.unused_count)||!Array.isArray(d.credits)||d.credits.length>4)throw Error('No se pudo verificar los créditos.');
 const ids=new Set<string>(),sources=new Set<string>();
 const credits=d.credits.map(c=>{
   if(!c||!uuid(c.id)||ids.has(c.id)||c.months!==1||!date(c.created_at)||(c.applied_at!==null&&!date(c.applied_at))
      ||!group(c.sources)||c.sources.length!==3||c.sources.some(s=>sources.has(s)))throw Error('Crédito no válido.');
   ids.add(c.id);for(const s of c.sources)sources.add(s);
   return {id:c.id,months:c.months,created_at:c.created_at,applied_at:c.applied_at,sources:c.sources};
 });
 if(d.next_group.some(s=>sources.has(s))||sources.size+d.unused_count!==d.valid_count)throw Error('El resumen de créditos no coincide.');
 return {can_review:d.can_review,valid_count:d.valid_count,unused_count:d.unused_count,next_group:d.next_group,credits};
}
export function validateCreditGroup(sources:string[]){
 if(!group(sources)||sources.length!==3)throw Error('Se requieren tres altas distintas.');
 return sources;
}
