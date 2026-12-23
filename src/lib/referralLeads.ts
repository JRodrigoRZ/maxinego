import {REFERRAL_CODE} from './referralInvitation';
export const referralFixtures=Object.fromEntries(['Café Nube','Taller Brújula','Estudio Lima','Comercio Horizonte','Almacén Viento','Estudio Coral','Tienda Naranja','Taller Río','Peluquería Sol','Bazar Luna','Café Trébol','Servicios Faro'].map((n,i)=>['LAB-REF-'+String(i+1).padStart(2,'0'),n])) as Record<string,string>;
export const fixtureValid=(v:unknown):v is string=>typeof v==='string'&&Object.hasOwn(referralFixtures,v);
export const rejectionReasons={no_pago:'Sin pago',no_alta:'Sin activación',duplicado:'Duplicado',otro:'Otro motivo'} as const;
export type RejectionReason=keyof typeof rejectionReasons;
export type ReferralLead={fixture_key:string;plan:'basic'|'pro';status:'pending'|'validated'|'rejected';revision:string;requested_at:string;reviewed_at:string|null;rejection_reason:RejectionReason|null};
export type ReferralLeadState={invitation_issued:boolean;can_review:boolean;leads:ReferralLead[]};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const timestamp=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const reasonValid=(v:unknown):v is RejectionReason=>typeof v==='string'&&Object.hasOwn(rejectionReasons,v);
export function parseReferralDraft(value:string){
 const parts=value.trim().split('|');
 if(parts.length!==3||!REFERRAL_CODE.test(parts[0])||!fixtureValid(parts[1])||!['basic','pro'].includes(parts[2]))throw Error('Copiá la referencia completa de la invitación de prueba.');
 return {code:parts[0],fixture_key:parts[1],plan:parts[2] as 'basic'|'pro'};
}
export function verifyReferralLeads(data:unknown):ReferralLeadState{
 const v=data as ReferralLeadState;
 if(!v||typeof v.invitation_issued!=='boolean'||typeof v.can_review!=='boolean'||!Array.isArray(v.leads)||v.leads.length>12||(!v.invitation_issued&&v.leads.length))throw Error('No se pudo verificar el seguimiento.');
 const seen=new Set<string>();
 const leads=v.leads.map(r=>{
   if(!r||!fixtureValid(r.fixture_key)||seen.has(r.fixture_key)||!['basic','pro'].includes(r.plan)||!uuid(r.revision)||!timestamp(r.requested_at)
     ||!['pending','validated','rejected'].includes(r.status)
     ||(r.status==='pending'?r.reviewed_at!==null:!timestamp(r.reviewed_at))
     ||(r.status==='rejected'?!reasonValid(r.rejection_reason):r.rejection_reason!==null))throw Error('Solicitud no válida.');
   seen.add(r.fixture_key);
   return {fixture_key:r.fixture_key,plan:r.plan,status:r.status,revision:r.revision,requested_at:r.requested_at,reviewed_at:r.reviewed_at,rejection_reason:r.rejection_reason};
 });
 return {invitation_issued:v.invitation_issued,can_review:v.can_review,leads};
}
