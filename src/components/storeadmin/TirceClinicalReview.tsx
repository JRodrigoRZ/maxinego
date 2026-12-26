import React,{useState} from 'react';
import {TIRCE_PRIVACY_VERSION} from '../../lib/tirceClinicalRelease';
export function TirceClinicalReview({busy,onApprove,onExit}:{busy:boolean;onApprove:()=>void;onExit:()=>void}){
 const [review,setReview]=useState(false);
 return <section className="rounded-xl border bg-white dark:bg-slate-900 max-w-lg mx-auto p-4 space-y-4" aria-labelledby="tirce-review-title">
 <h1 className="text-xl font-bold" id="tirce-review-title">Tirce · revisión clínica y privacidad</h1>
 <p className="text-sm">La cuenta ya está validada. Los expedientes todavía están bloqueados. No apruebes esta revisión hasta haber comprobado el protocolo con el asesor correspondiente.</p>
 <p className="text-sm font-semibold">Protocolo {TIRCE_PRIVACY_VERSION}</p>
 <ul className="list-disc pl-5 space-y-2 text-sm">
  <li>Uso individual y confidencial de la cuenta de la profesional habilitada, con doble factor.</li>
  <li>Verificación presencial de identidad del paciente y consentimiento informado documentado antes de registrar datos clínicos.</li>
  <li>Conservación y entrega segura de copias conforme al procedimiento aplicable; no enviar expedientes por WhatsApp ni incorporarlos a marketing o inteligencia artificial.</li>
  <li>Revisión de los requisitos y límites del sistema con asesoría local. Documentos, firmas, formularios y registros exigidos que aún no soporte MaxiNego se conservarán por el procedimiento aprobado de Tirce.</li>
  <li>Respaldo cifrado, custodia de claves y procedimiento de incidente, recuperación y corrección de registros; detener el uso ante una falla de confidencialidad.</li>
 </ul>
 <label className="flex gap-2 text-sm"><input type="checkbox" checked={review} onChange={e=>setReview(e.target.checked)}/>Soy la profesional responsable y confirmo que revisé y aprobé este protocolo, la información al paciente y las obligaciones aplicables con el asesor correspondiente.</label>
 <button className="min-h-11 bg-blue-600 text-white rounded-lg px-3 py-2 w-full disabled:opacity-50" disabled={busy||!review} onClick={onApprove}>Registrar mi aprobación clínica</button>
 <button className="min-h-11 rounded-lg border px-3 w-full" disabled={busy} onClick={onExit}>Ver panel de demostración sin aprobar</button>
 </section>
}
