import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CreditCard, Store, User, X } from 'lucide-react';
import { createSuperAdminStore, type CreateStoreInput } from '../../lib/superadminService';
import { ALTA_STEPS, initialStoreDraft, storeSlug, validateStoreDraft } from '../../lib/storeOnboarding';
import { OFFER_NAMES, OFFER_PRICES, type OfferPlan } from '../../lib/commercialInquiry';
import type { DirectStoreOwnerCredentials, SuperAdminStoreRecord } from '../../types';

type Props = { onClose: () => void; onCreated: (store: SuperAdminStoreRecord, credentials: DirectStoreOwnerCredentials) => void };
const field = 'block w-full min-w-0 min-h-11 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-base text-white placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-indigo-400';
const rubros = { general:'Comercio general', restaurante:'Restaurante / Gastronomía', moda:'Moda', servicios:'Servicios profesionales', billar:'Billar', salud:'Salud' } as const;
const stateNames = { inactivo:'Inactivo, por activar', activo:'Activo', prueba:'En prueba', suspendido:'Suspendido' };

export function CreateStoreWizard({onClose,onCreated}:Props) {
  const ref=useRef<HTMLDialogElement>(null);
  const submitLock=useRef(false);
  const slugEdited=useRef(false);
  const bodyRef=useRef<HTMLDivElement>(null);
  const [draft,setDraft]=useState(initialStoreDraft);
  const [step,setStep]=useState(0);
  const [errors,setErrors]=useState<Record<string,string>>({});
  const [saving,setSaving]=useState(false);
  const [serverError,setServerError]=useState('');
  const [confirmPublication,setConfirmPublication]=useState(false);
  useEffect(()=>{const dialog=ref.current;dialog?.showModal();return()=>{dialog?.close();}},[]);
  useEffect(()=>{bodyRef.current?.scrollTo({top:0});if(step>0)bodyRef.current?.querySelector<HTMLElement>('h3')?.focus({preventScroll:true});},[step]);

  const change=<K extends keyof CreateStoreInput>(key:K,value:CreateStoreInput[K])=>{
    setDraft(prev=>({...prev,[key]:value,...(key==='store_type'&&value==='salud'?{status:'inactivo' as const}:{})}));
    setErrors(prev=>({...prev,[key]:''}));
    if(key==='status'||key==='store_type')setConfirmPublication(false);
    setServerError('');
  };
  const close=()=>{if(!submitLock.current)onClose();};
  const submit=async(e:React.FormEvent)=>{
    e.preventDefault();
    if(submitLock.current)return;
    const problems=validateStoreDraft(draft,step,confirmPublication);
    setErrors(problems);
    if(Object.keys(problems).length){
      if(step===2 && (problems.name||problems.slug||problems.store_type))setStep(0);
      else if(step===2 && (problems.ownerName||problems.ownerEmail||problems.ownerPhone))setStep(1);
      return;
    }
    if(step<2){setStep(s=>s+1);return;}
    submitLock.current=true;setSaving(true);setServerError('');
    try {
      const {store,credentials}=await createSuperAdminStore({...draft,slug:storeSlug(draft.slug?.trim()||draft.name)});
      onCreated(store,credentials);
    } catch(err) {
      setServerError(err instanceof Error?err.message:'No se pudo registrar el comercio.');
    } finally {submitLock.current=false;setSaving(false);}
  };
  const error=(name:string)=>errors[name]?<p id={'alta-error-'+name} className="mt-1 text-xs text-rose-300" role="alert">{errors[name]}</p>:null;
  const a11y=(name:string)=>({'aria-invalid':!!errors[name],'aria-describedby':errors[name]?'alta-error-'+name:undefined});
  const selectedPlan=draft.planId==='pro'?'pro':'basic';
  return <dialog ref={ref} id="modal-crear-comercio" aria-labelledby="alta-title"
    onCancel={e=>{e.preventDefault();close();}}
    className="fixed inset-0 m-auto w-[calc(100%-1rem)] max-w-xl max-h-[calc(100dvh-1rem)] rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl backdrop:bg-slate-950/80">
    <form onSubmit={submit} noValidate className="flex max-h-[calc(100dvh-1rem)] min-w-0 flex-col">
      <header className="shrink-0 border-b border-slate-700 px-4 pt-4 pb-3 sm:px-6">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="min-w-0"><h2 id="alta-title" className="text-lg font-bold">Alta de comercio</h2><p className="text-sm text-slate-300">Paso {step+1} de 3</p></div>
          <button type="button" aria-label="Cerrar alta" disabled={saving} onClick={close} className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-slate-800 disabled:opacity-50"><X className="size-5"/></button>
        </div>
        <ol aria-label="Progreso del alta" className="mt-3 grid grid-cols-3 gap-1.5">
          {ALTA_STEPS.map((name,i)=><li key={name} aria-current={i===step?'step':undefined} className={'min-w-0 rounded-lg border px-1.5 py-2 text-center text-xs font-semibold '+(step===i?'bg-indigo-600 border-indigo-500 text-white':i<step?'border-emerald-700 text-emerald-300':'border-slate-700 text-slate-400')}><span className="block">{i<step?<Check className="mx-auto size-4"/>:i+1}</span>{name}</li>)}
        </ol>
      </header>
      <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
        <fieldset disabled={saving} className="min-w-0 space-y-4">
        {step===0 && <>
          <h3 tabIndex={-1} className="flex items-center gap-2 text-base font-bold"><Store className="size-5 text-indigo-300"/>Datos del negocio</h3>
          <div><label htmlFor="create-store-name" className="mb-1 block text-sm font-semibold">Nombre del comercio *</label><input autoFocus id="create-store-name" value={draft.name} onChange={e=>{const name=e.target.value;setDraft(prev=>({...prev,name,slug:slugEdited.current?prev.slug:storeSlug(name)}));setErrors(prev=>({...prev,name:'',slug:''}));}} {...a11y('name')} placeholder="Ej. Taller El Motor" className={field}/>{error('name')}</div>
          <div><label htmlFor="create-store-type" className="mb-1 block text-sm font-semibold">Rubro *</label><select id="create-store-type" value={draft.store_type} onChange={e=>change('store_type',e.target.value as CreateStoreInput['store_type'])} className={field}>{Object.entries(rubros).map(([v,l])=><option value={v} key={v}>{l}</option>)}</select>{error('store_type')}{draft.store_type==='billar'&&<p className="mt-2 text-xs text-slate-400">Incluye gestión interna de mesas, reservas, partidas y consumos al activar Basic o Pro. No requiere habilitar otro módulo.</p>}{draft.store_type==='salud'&&<p className="mt-2 text-xs text-amber-300">Configuración privada de servicios de salud. Expedientes clínicos y citas reales no habilitados; el piloto permanece aislado.</p>}</div>
          <div><label htmlFor="create-store-slug" className="mb-1 block text-sm font-semibold">Enlace de la tienda</label><input id="create-store-slug" value={draft.slug??''} onChange={e=>{slugEdited.current=true;change('slug',e.target.value);}} {...a11y('slug')} className={field} placeholder="taller-el-motor"/>{error('slug')}<p className="mt-2 break-all text-xs text-indigo-300">{draft.store_type==='salud'?'Enlace reservado (no publicado): ':''}maxinego.app/tienda/{storeSlug(draft.slug||draft.name)||'tu-comercio'}</p><p className="mt-1 text-xs text-slate-400">El sistema asignará un enlace único si este ya existe.</p></div>
        </>}
        {step===1 && <>
          <h3 tabIndex={-1} className="flex items-center gap-2 text-base font-bold"><User className="size-5 text-indigo-300"/>Cuenta del administrador</h3>
          <p className="text-sm text-slate-300">Se creará una cuenta nueva vinculada únicamente a este comercio. Un correo ya registrado no se vincula automáticamente.</p>
          <div><label htmlFor="create-owner-name" className="mb-1 block text-sm font-semibold">Nombre del responsable *</label><input id="create-owner-name" autoComplete="name" value={draft.ownerName} onChange={e=>change('ownerName',e.target.value)} {...a11y('ownerName')} className={field}/>{error('ownerName')}</div>
          <div><label htmlFor="create-owner-email" className="mb-1 block text-sm font-semibold">Correo para ingresar *</label><input id="create-owner-email" type="email" autoComplete="email" value={draft.ownerEmail} onChange={e=>change('ownerEmail',e.target.value)} {...a11y('ownerEmail')} className={field}/>{error('ownerEmail')}</div>
          <div><label htmlFor="create-owner-phone" className="mb-1 block text-sm font-semibold">Teléfono / WhatsApp *</label><input id="create-owner-phone" type="tel" autoComplete="tel" value={draft.ownerPhone} onChange={e=>change('ownerPhone',e.target.value)} {...a11y('ownerPhone')} className={field}/>{error('ownerPhone')}<p className="mt-1 text-xs text-slate-400">Contacto privado del responsable, no es el WhatsApp público de la tienda.</p></div>
        </>}
        {step===2 && <>
          <h3 tabIndex={-1} className="flex items-center gap-2 text-base font-bold"><CreditCard className="size-5 text-indigo-300"/>Plan y confirmación</h3>
          <fieldset className="min-w-0"><legend className="mb-2 text-sm font-semibold">Plan elegido *</legend><div className="grid grid-cols-2 gap-2">
            {(['basic','pro'] as OfferPlan[]).map(plan=><label key={plan} className={'min-w-0 cursor-pointer rounded-xl border p-3 '+(draft.planId===plan?'border-indigo-400 bg-indigo-950/70':'border-slate-700 bg-slate-950')}><span className="flex items-center gap-2"><input type="radio" name="alta-plan" value={plan} checked={draft.planId===plan} onChange={()=>change('planId',plan)}/><strong>{OFFER_NAMES[plan]}</strong></span><span className="mt-2 block text-sm font-bold">Bs {OFFER_PRICES[plan][1]}/mes</span><span className="mt-1 block text-xs text-slate-300">{draft.store_type==='salud'?'Preparación privada, sin cobro ni activación':plan==='pro'?'Incluye Agente Max':'Catálogo y agenda de citas'}</span></label>)}
          </div>{error('planId')}</fieldset>
          <div className="min-w-0 rounded-xl border border-slate-700 bg-slate-950 p-3">
            <label htmlFor="create-store-status" className="mb-1 block text-sm font-semibold">Estado inicial</label>
            <select id="create-store-status" value={draft.status} onChange={e=>change('status',e.target.value as CreateStoreInput['status'])} className={field}>
              <option value="inactivo">Inactivo (recomendado)</option>{draft.store_type!=='salud'&&<><option value="prueba">En prueba (publicar manualmente)</option><option value="activo">Activo (excepción manual)</option></>}
            </select>{error('status')}
            <p className="mt-2 text-xs text-slate-300">{draft.store_type==='salud'?'Preparación privada. La publicación y las citas reales requieren una validación posterior.':draft.status==='inactivo'?'El administrador podrá preparar su tienda sin publicarla. Activala desde Comercios cuando hayas verificado el pago.':draft.status==='prueba'?'La tienda quedará visible en modo prueba. No hay un vencimiento automático configurado.':'La tienda quedará visible inmediatamente. Esta acción no registra ni verifica un pago.'}</p>
            {draft.status!=='inactivo'&&<label className="mt-3 flex min-h-11 items-start gap-2 rounded-lg border border-amber-500/50 bg-amber-950/40 p-3 text-xs text-amber-200"><input type="checkbox" checked={confirmPublication} onChange={e=>{setConfirmPublication(e.target.checked);setErrors(prev=>({...prev,confirm:''}));}} className="mt-0.5 size-5 shrink-0"/><span>Confirmo que quiero publicar este comercio ahora como excepción administrativa, sin registrar un pago en este paso.</span></label>}{error('confirm')}
          </div>
          <dl className="min-w-0 space-y-2 rounded-xl border border-slate-700 p-3 text-sm">
            {[[ 'Comercio',draft.name ],['Rubro',rubros[draft.store_type]],['Enlace solicitado','/'+storeSlug(draft.slug||draft.name)],['Administrador',draft.ownerName],['Correo',draft.ownerEmail],['Contacto',draft.ownerPhone],['Plan',OFFER_NAMES[selectedPlan]],['Estado inicial',stateNames[draft.status]]].map(([label,value])=><div key={label} className="grid min-w-0 grid-cols-[minmax(5rem,0.8fr)_minmax(0,1.2fr)] gap-2"><dt className="text-slate-400">{label}</dt><dd className="min-w-0 break-words font-semibold">{value}</dd></div>)}
          </dl><p className="text-xs text-slate-400">El período pagado se inicia al confirmar el pago. El registro del comercio no genera un cobro.</p>
        </>}
        </fieldset>
      </div>
      <footer className="grid grid-cols-2 shrink-0 gap-2 border-t border-slate-700 p-3 sm:px-6">
        {serverError&&<p role="alert" className="col-span-2 break-words rounded-xl border border-rose-500/50 bg-rose-950/40 p-3 text-sm text-rose-200">{serverError}</p>}
        <button type="button" disabled={saving} onClick={()=>{if(step===0)close();else{setStep(s=>s-1);setErrors({});setServerError('');}}} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-slate-800 text-sm font-semibold disabled:opacity-50">{step===0?'Cancelar':<><ArrowLeft className="size-4"/>Atrás</>}</button>
        <button id={step===2?'submit-crear-comercio':undefined} type="submit" disabled={saving} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-bold text-white disabled:opacity-50">{step<2?<>Continuar <ArrowRight className="size-4"/></>:saving?'Creando comercio…':draft.status==='inactivo'?'Crear comercio':'Crear y publicar'}</button>
      </footer>
    </form>
  </dialog>;
}
