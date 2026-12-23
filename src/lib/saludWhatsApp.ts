import {saludName,saludSpecialties,saludTime,type SaludAppointment} from './saludAgenda';
export type SaludWhatsAppKind='request'|'confirmation';
export type SaludWhatsAppDraft={kind:SaludWhatsAppKind;recipient:string;message:string;reference:string};
/** Piloto: solo texto administrativo para identidades ficticias. No teléfonos, enlaces ni envío. */
export function saludWhatsAppDraft(a:SaludAppointment,kind:SaludWhatsAppKind):SaludWhatsAppDraft|null{
 if((kind==='request'&&a.status!=='pending')||(kind==='confirmation'&&a.status!=='confirmed'))return null;
 const reference='CITA-DEMO-'+String(a.patient_no).padStart(3,'0');
 const date=a.date.split('-').reverse().join('/');
 const time=saludTime(a.start_minute);
 const message=kind==='request'
   ? `Hola, solicité una cita para el ${date} a las ${time} (hora de Bolivia). Referencia: ${reference}. Quedo pendiente de tu confirmación. Gracias.`
   : `Hola, tu cita está confirmada para el ${date} a las ${time} (hora de Bolivia). Referencia: ${reference}. Si necesitás reprogramar, por favor avisame. ¡Te esperamos!`;
 return {kind,recipient:kind==='request'?saludSpecialties[a.specialty].professional:saludName(a.patient_no),message,reference};
}
