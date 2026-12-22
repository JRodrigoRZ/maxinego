import React, { useEffect, useRef, useState } from 'react';
import type { SuperAdminStoreRecord } from '../../types';
import { useVerifiedSummary } from '../SubscriptionBadges';
import { useBookingClock } from '../../lib/useBookingClock';
import { paymentTerm, paymentLabels } from '../../lib/subscriptionStatus';

export function ConfirmStoreActivation({store,busy,error,onClose,onConfirm}:{
  store:SuperAdminStoreRecord;busy:boolean;error:string;onClose:()=>void;onConfirm:()=>void;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const payments=useVerifiedSummary();
  const {today}=useBookingClock();
  const [manual,setManual]=useState(false);
  const state=!payments.loading&&!payments.error?paymentTerm(payments.renewals.get(store.id)?.renewal_on,today):null;
  useEffect(()=>{const node=dialog.current;node?.showModal();return()=>node?.close();},[]);
  return <dialog ref={dialog} aria-labelledby="activation-title" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}
    className="fixed inset-0 m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-md overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 text-white shadow-2xl backdrop:bg-slate-950/80">
    <h3 id="activation-title" className="break-words text-lg font-bold">Activar {store.name}</h3>
    <p className="mt-2 text-sm text-slate-300">La tienda quedará visible para los clientes. El cambio de estado no registra un pago ni inicia un nuevo período pagado.</p>
    <div role="status" className="mt-3 rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm">
      <strong>Estado del pago: </strong>{payments.loading?'Consultando…':state?paymentLabels[state]:'No se pudo verificar'}
    </div>
    {payments.error&&<button type="button" onClick={()=>{setManual(false);payments.retry();}} className="mt-2 min-h-11 text-sm font-semibold text-indigo-300 underline">Reintentar consulta</button>}
    {state!=='vigente'&&!payments.loading&&<label className="mt-3 flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-950/40 p-3 text-sm text-amber-200"><input className="mt-1 size-5 shrink-0" type="checkbox" checked={manual} onChange={e=>setManual(e.target.checked)}/><span>Confirmo una activación manual excepcional. No se registra un pago ni se inicia un período pagado.</span></label>}
    {error&&<p role="alert" className="mt-3 break-words rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-sm text-rose-200">{error}</p>}
    <div className="mt-4 grid grid-cols-2 gap-2">
      <button type="button" disabled={busy} onClick={onClose} className="min-h-11 rounded-xl bg-slate-800 px-3 text-sm font-semibold">Cancelar</button>
      <button type="button" disabled={busy||payments.loading||(state!=='vigente'&&!manual)} onClick={onConfirm} className="min-h-11 rounded-xl bg-emerald-700 px-3 text-sm font-bold disabled:opacity-50">{busy?'Activando…':'Confirmar activación'}</button>
    </div>
  </dialog>;
}
