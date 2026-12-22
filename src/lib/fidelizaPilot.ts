import {fidelizaPreparation} from './customerProfiles';
import type {CustomerEntry} from './customerDirectory';
export const FIDELIZA_THEMES=['indigo','ocean','coral'] as const;
export type FidelizaTheme=typeof FIDELIZA_THEMES[number];
export type ProgramInput={goal:number;reward:string;theme:FidelizaTheme;enabled:boolean};
export type FidelizaProgram=ProgramInput & {revision:string};
export type FidelizaCard={id:string;profile_id:string;goal:number;reward:string;theme:FidelizaTheme;consent_at:string;revision:string;revoked_at:string|null};
export type FidelizaState={program:FidelizaProgram|null;cards:FidelizaCard[]};
export type IssuedCard=Pick<FidelizaCard,'id'|'goal'|'reward'|'theme'|'revision'>&{token:string};
export const initialProgram:ProgramInput={goal:5,reward:'',theme:'indigo',enabled:false};
export const themeColors:Record<FidelizaTheme,[string,string]>={indigo:['#28368e','#6142b6'],ocean:['#134f55','#17695e'],coral:['#902b36','#a14c34']};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid=(value:unknown):value is string=>typeof value==='string'&&uuid.test(value);
const isDate=(value:unknown):value is string=>typeof value==='string'&&Number.isFinite(Date.parse(value));
export function validateProgram(input:ProgramInput):ProgramInput{
  const reward=input.reward.trim();
  if(!Number.isInteger(input.goal)||input.goal<2||input.goal>10||reward.length<3||reward.length>100||
     !FIDELIZA_THEMES.includes(input.theme)||typeof input.enabled!=='boolean')throw Error('Ingresá entre 2 y 10 sellos y una recompensa de 3 a 100 caracteres.');
  return {...input,reward};
}
export function canIssueFor(entry:CustomerEntry|undefined){
  return !!entry?.profile&&isUuid(entry.profile.id)&&fidelizaPreparation(entry)==='prepared';
}
const validRules=(r:any)=>r&&Number.isInteger(r.goal)&&r.goal>=2&&r.goal<=10&&typeof r.reward==='string'&&r.reward.trim().length>=3&&r.reward.length<=100&&FIDELIZA_THEMES.includes(r.theme);
export function verifyPilotState(value:unknown):FidelizaState{
  const data=value as FidelizaState;
  if(!data||!Array.isArray(data.cards)||data.cards.length>5000||data.program!==null&&(!validRules(data.program)||typeof data.program.enabled!=='boolean'||!isUuid(data.program.revision)))throw Error('No se pudo verificar el programa.');
  const ids=new Set<string>(),profiles=new Set<string>();
  for(const c of data.cards){
    if(!validRules(c)||!isUuid(c.id)||!isUuid(c.profile_id)||!isUuid(c.revision)||!isDate(c.consent_at)||c.revoked_at!==null&&!isDate(c.revoked_at)||ids.has(c.id)||profiles.has(c.profile_id))throw Error('No se pudieron verificar las tarjetas.');
    ids.add(c.id);profiles.add(c.profile_id);
  }
  if(!data.program&&data.cards.length)throw Error('No se pudo verificar el programa.');
  return {program:data.program,cards:data.cards};
}
export function verifyIssuedCard(value:unknown):IssuedCard{
  const r=value as IssuedCard;
  if(!validRules(r)||!isUuid(r.id)||!isUuid(r.revision)||typeof r.token!=='string'||!/^[0-9a-f]{64}$/.test(r.token))throw Error('No se confirmó la emisión. Actualizá antes de reemitir.');
  return {id:r.id,revision:r.revision,goal:r.goal,reward:r.reward,theme:r.theme,token:r.token};
}
export function qrPayload(token:string){
  if(!/^[0-9a-f]{64}$/.test(token))throw Error('Credencial inválida.');
  return 'MXF1:'+token;
}
