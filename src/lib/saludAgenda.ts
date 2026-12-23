import {validBookingDate} from './bookingTime';
import {canViewCustomerDirectory} from './customerDirectory';
import type {AuthenticatedUser,Store} from '../types';

export const SALUD_LAB_ID='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12';
export const saludSpecialties={
 nut:{area:'Nutrición',service:'Consulta nutricional',professional:'Dra. Alba Demo',duration:45,price:100},
 den:{area:'Odontología',service:'Valoración dental',professional:'Dr. Bruno Demo',duration:30,price:120},
 med:{area:'Medicina',service:'Consulta médica',professional:'Dra. Clara Demo',duration:30,price:150},
 est:{area:'Estética médica',service:'Valoración estética médica',professional:'Dr. Diego Demo',duration:45,price:130},
} as const;
export type SaludSpecialty=keyof typeof saludSpecialties;
export const saludKeys=Object.keys(saludSpecialties) as SaludSpecialty[];
export const saludStatuses={pending:'Pendiente',confirmed:'Confirmada',arrived:'En recepción',attended:'Atendida',absent:'No asistió',rejected:'Rechazada'} as const;
export type SaludStatus=keyof typeof saludStatuses;
export type SaludMode='reception'|'professional';
export type SaludAppointment={id:string;revision:string;patient_no:number;specialty:SaludSpecialty;date:string;start_minute:number;duration_minutes:number;status:SaludStatus;identity_verified:boolean};
export type SaludState={today:string;appointments:SaludAppointment[]};
export function canViewSalud(user:AuthenticatedUser|null,store:Pick<Store,'id'|'status'>){
 return store.id===SALUD_LAB_ID&&store.status==='inactivo'&&canViewCustomerDirectory(user,store.id,true);
}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
export const saludDay=(day:string,offset:number)=>new Date(Date.parse(day+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10);
export const saludDateLabel=(day:string)=>new Intl.DateTimeFormat('es-BO',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));
export const saludTime=(n:number)=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
export const saludName=(n:number)=>'Paciente Demo '+String(n).padStart(3,'0');
export const saludWeekday=(d:string)=>validBookingDate(d)&&![0,6].includes(new Date(d+'T12:00:00Z').getUTCDay());
export const saludBookable=(d:string,today:string)=>saludWeekday(d)&&d>=today&&d<=saludDay(today,30);
export function saludTimeValid(key:SaludSpecialty,minute:number){
 const duration=saludSpecialties[key]?.duration;
 return !!duration&&Number.isInteger(minute)&&minute%30===0&&((minute>=540&&minute+duration<=720)||(minute>=840&&minute+duration<=1080));
}
export function saludSlots(state:SaludState,key:SaludSpecialty,date:string,except?:string){
 if(!saludBookable(date,state.today))return [];
 const result:{minute:number;available:boolean}[]=[];
 for(let minute=540;minute<1080;minute+=30)if(saludTimeValid(key,minute)){
  const duration=saludSpecialties[key].duration;
  result.push({minute,available:!state.appointments.some(r=>r.id!==except&&r.specialty===key&&r.date===date&&r.status!=='rejected'&&minute<r.start_minute+r.duration_minutes&&minute+duration>r.start_minute)});
 }
 return result;
}
export function saludActions(a:SaludAppointment,mode:SaludMode):SaludStatus[]{
 if(mode==='reception'&&a.status==='pending')return ['confirmed','rejected'];
 if(mode==='professional'&&a.status==='pending')return ['confirmed'];
 if(mode==='reception'&&a.status==='confirmed')return ['arrived','absent'];
 if(mode==='professional'&&a.status==='arrived'&&a.identity_verified)return ['attended'];
 return [];
}
export const saludCanReschedule=(a:SaludAppointment,mode:SaludMode)=>mode==='reception'&&['pending','confirmed'].includes(a.status);
export function saludTimeline(rows:readonly SaludAppointment[],keys:readonly SaludSpecialty[],start:number,end:number,status:SaludStatus|'all'='all'){
 return rows.filter(r=>keys.includes(r.specialty)&&r.status!=='rejected'&&r.start_minute>=start&&r.start_minute+r.duration_minutes<=end)
  .map(r=>({appointment:r,column:keys.indexOf(r.specialty)+2,row:(r.start_minute-start)/15+2,span:r.duration_minutes/15,dim:status!=='all'&&r.status!==status}));
}
export function decodeSaludState(raw:unknown):SaludState{
 if(!raw||typeof raw!=='object')throw Error('Agenda de Salud no verificada.');
 const x=raw as SaludState;
 if(!validBookingDate(x.today)||!Array.isArray(x.appointments)||x.appointments.length>250)throw Error('Agenda de Salud no verificada.');
 const ids=new Set<string>(),patients=new Set<number>();
 const appointments=x.appointments.map(a=>{
  if(!a||!uuid(a.id)||!uuid(a.revision)||ids.has(a.id)||!Number.isInteger(a.patient_no)||a.patient_no<=0||patients.has(a.patient_no)||!saludKeys.includes(a.specialty)||a.duration_minutes!==saludSpecialties[a.specialty].duration||!saludWeekday(a.date)||!saludTimeValid(a.specialty,a.start_minute)||!Object.hasOwn(saludStatuses,a.status)||typeof a.identity_verified!=='boolean'||a.identity_verified!==(['arrived','attended'].includes(a.status)))throw Error('Cita de prueba no válida.');
  ids.add(a.id);patients.add(a.patient_no);
  return {id:a.id,revision:a.revision,patient_no:a.patient_no,specialty:a.specialty,date:a.date,start_minute:a.start_minute,duration_minutes:a.duration_minutes,status:a.status,identity_verified:a.identity_verified};
 });
 return {today:x.today,appointments};
}
