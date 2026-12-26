import {createClinicalRealClient} from './supabase';
export type RealClinicalClient=ReturnType<typeof createClinicalRealClient>;
export type Specialty='nut'|'den'|'med'|'est';
export type RealProfile={user_id:string;role:'reception'|'professional';specialty:Specialty|null;privacy_version:string;solo_practice?:boolean};
export type Patient={id:string;full_name:string;birth_date:string;owner_id:string;verified_at:string;consent_at:string|null;access:'reception'|'owner'|'referral'};
export type StaffDirectory={id:string;professional_id:string;name:string;specialty:Specialty};
export type Body={reason:string;background:string;assessment:string;plan:string;detail:string;specialty:Specialty};
export type Consultation={id:string;author_id:string;revision:number;body:Body;updated_at:string;closed_at:string|null;addenda:{id:string;body:string;created_at:string}[]};
export type SnapshotEntry=Pick<Consultation,'id'|'author_id'|'body'|'closed_at'|'addenda'>;
export type Visit={appointment_id:string;arrived_at:string;attended_at:string|null};
export type Referral={id:string;recipient_id:string;expires_at:string;revoked_at:string|null;purpose:string};
export type CopyStatus={id:string;requested_at:string;prepared_at:string|null;delivered_at:string|null};
export type Intake={id:string;customer_name:string;date:string;start_time:string;owner_id:string};
export type RecordView={access:'owner';patient:{id:string;full_name:string;birth_date:string;consent_at:string;consent_version:string};consultations:Consultation[];visits:Visit[];page:number;total_consultations:number}|{access:'referral';patient:{id:string;full_name:string;birth_date:string};grants:{id:string;expires_at:string;entries:SnapshotEntry[]}[]};
export const clinicalSpecialties:Record<Specialty,string>={nut:'Nutrición',den:'Odontología',med:'Medicina',est:'Estética médica'};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export const emptyBody=(specialty:Specialty):Body=>({reason:'',background:'',assessment:'',plan:'',detail:'',specialty});
export type RealClinicalAction='profile'|'directory'|'list'|'register'|'record_consent'|'open'|'create_draft'|'save_draft'|'close'|'addendum'|'intakes'|'link_visit'|'attend'|'refer'|'revoke'|'referrals'|'request_copy'|'prepare_copy'|'read_copy'|'deliver_copy'|'copy_status';
export function parseRealProfile(value:unknown):RealProfile{const x=value as RealProfile|null;if(!x||!uuid(x.user_id)||!['reception','professional'].includes(x.role)||typeof x.privacy_version!=='string'||!x.privacy_version.trim()||(x.solo_practice!==undefined&&typeof x.solo_practice!=='boolean')||(x.role==='reception'?x.specialty!==null||x.solo_practice===true:!x.specialty||!Object.hasOwn(clinicalSpecialties,x.specialty)))throw Error('Acceso clínico no confirmado');return x}
export async function realClinicalCall<T>(client:RealClinicalClient,centre:string,operation:RealClinicalAction,patient:string|null=null,input:Record<string,unknown>={},signal?:AbortSignal):Promise<T>{
 if(!uuid(centre)||(patient!==null&&!uuid(patient)))throw Error('Solicitud no válida');
 let req=client.rpc('salud_clinical_records',{p_centre:centre,p_patient:patient,p_operation:operation,p_input:input});if(signal)req=req.abortSignal(signal);
 const {data,error}=await req;signal?.throwIfAborted();
 if(error||!data||data.ok!==true)throw Error('Acceso denegado o cambio no confirmado');
 return data.data as T;
}
