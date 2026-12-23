import {SALUD_LAB_ID,saludSpecialties,type SaludSpecialty} from './saludAgenda';
import {createClinicalPilotClient} from './supabase';
export type ClinicalClient=ReturnType<typeof createClinicalPilotClient>;
export type ClinicalRole={user_id:string;role:'professional'|'reception';specialty:SaludSpecialty|null;aal:'aal1'|'aal2'};
export type RecordCard={id:string;code:string;owner_id:string;verified_at:string|null;consent_at:string|null;specialty:SaludSpecialty;access:'owner'|'reception'|'referral'};
export type Intake={id:string;code:string;specialty:SaludSpecialty;date:string};
export type ClinicalBody={reason:string;background:string;assessment:string;plan:string;specialty:SaludSpecialty;detail:string};
export type ClosedEntry={id:string;author_id:string;closed_at:string;body:ClinicalBody;addenda:{id:string;body:string;created_at:string}[]};
export type Draft={id:string;revision:number;body:ClinicalBody;updated_at:string};
export type ClinicalRecord={access:'owner';patient:{id:string;code:string};closed:ClosedEntry[];drafts:Draft[]}|{access:'referral';patient:{id:string;code:string};grants:{id:string;expires_at:string;entries:ClosedEntry[]}[]};
export type Grant={id:string;recipient_id:string;expires_at:string;revoked_at:string|null;purpose:string;granted_at:string};
export type CopyStatus={id:string;requested_at:string;prepared_at:string|null;delivered_at:string|null};
export type ClinicalAudit={id:number;actor_id:string;action:string;allowed:boolean;created_at:string};
export type Recipient={id:string;specialty:SaludSpecialty};
export const detailOptions:Record<SaludSpecialty,readonly string[]>={
 nut:['Antropometría simulada','Seguimiento alimentario de ejemplo'],
 den:['Odontograma de ejemplo','Seguimiento dental simulado'],
 med:['Anamnesis simulada','Control médico de ejemplo'],
 est:['Valoración estética simulada','Control estético de ejemplo'],
};
export const bodyOptions={reason:['Consulta de ejemplo','Control de ejemplo'],background:['Antecedente simulado','Sin antecedente simulado'],assessment:['Valoración de ejemplo','Seguimiento de ejemplo'],plan:['Plan simulado','Control simulado']} as const;
export function sampleBody(specialty:SaludSpecialty):ClinicalBody{return {specialty,detail:detailOptions[specialty][0],reason:bodyOptions.reason[0],background:bodyOptions.background[0],assessment:bodyOptions.assessment[0],plan:bodyOptions.plan[0]}}
export const specialtyTitle=(value:SaludSpecialty)=>saludSpecialties[value]?.area??'Especialidad de prueba';
const actions=['profile','list','intakes','directory','register','verify_identity','record_consent','open','create_draft','save_draft','close','addendum','refer','revoke','referrals','request_copy','prepare_copy','read_copy','deliver_copy','copy_status','audit'] as const;
export type ClinicalAction=typeof actions[number];
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
export function decodeClinicalRole(value:unknown):ClinicalRole {
 const p=value as ClinicalRole|null;
 if(!p||!uuid(p.user_id)||!['aal1','aal2'].includes(p.aal)||!['professional','reception'].includes(p.role)||
 (p.role==='professional'?!p.specialty||!Object.hasOwn(detailOptions,p.specialty):p.specialty!==null))throw Error('Acceso de prueba no verificado.');
 return p;
}
export function decodeClinicalCards(value:unknown):RecordCard[]{
 if(!Array.isArray(value)||value.length>250||value.some(p=>!p||!uuid(p.id)||!uuid(p.owner_id)||!/^SAL-DEMO-\d{3}$/.test(p.code)||!Object.hasOwn(detailOptions,p.specialty)||!['owner','reception','referral'].includes(p.access)))throw Error('Listado no verificado.');
 return value;
}
export async function clinicalCall<T>(client:ClinicalClient,action:ClinicalAction,patientId:string|null=null,input:Record<string,unknown>={},signal?:AbortSignal):Promise<T>{
 if(!actions.includes(action)||(patientId!==null&&!uuid(patientId)))throw Error('Solicitud no válida.');
 let request=client.rpc('salud_1b_pilot',{centre_id:SALUD_LAB_ID,patient_id:patientId,operation:action,input});
 if(signal)request=request.abortSignal(signal);
 const {data,error}=await request;signal?.throwIfAborted();
 if(error||!data||typeof data!=='object'||data.ok!==true)throw Error('Acceso denegado o cambio no confirmado. Verificá tu cuenta y actualizá.');
 return data.data as T;
}
export function referralEntries(record:ClinicalRecord,now=Date.now()):ClosedEntry[]{
 if(record.access==='owner')return record.closed;
 const unique=new Map<string,ClosedEntry>();
 for(const grant of record.grants)if(Date.parse(grant.expires_at)>now)for(const e of grant.entries){
   const old=unique.get(e.id); if(!old||e.addenda.length>old.addenda.length)unique.set(e.id,e);
 }
 return [...unique.values()];
}
