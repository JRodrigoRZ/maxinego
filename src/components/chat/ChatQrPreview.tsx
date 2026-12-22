import React, {useEffect,useRef,useState} from 'react';
import {readCheckoutSetting} from '../../lib/storeAdminService';
import {qrImageTarget} from '../../lib/agenteMaxReplies';
import {readQrImage,saveQrImage} from '../../lib/qrDownload';

type VerifiedQr={url:string;target:string;version:string};

// El servidor autoriza únicamente la vista del QR de este comercio. La imagen
// se obtiene aparte, con una lectura fresca, nunca desde texto generado por IA.
export function ChatQrPreview({tenantId,storeName,services,onReady}:{tenantId:string;storeName:string;services:boolean;onReady?:()=>void}) {
  const [image,setImage]=useState<VerifiedQr|null>(null);
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const url=useRef<string|null>(null);
  const generation=useRef(0);
  const active=useRef<AbortController|null>(null);
  const locked=useRef(false);
  const expiry=useRef<number|undefined>(undefined);
  function clearImage() {
    if(url.current)URL.revokeObjectURL(url.current);
    url.current=null;
    window.clearTimeout(expiry.current);
    setImage(null);
  }
  function invalidate(message:string) {
    generation.current++;active.current?.abort();locked.current=false;
    clearImage();setBusy(false);setNotice(message);
  }
  async function load(download=false) {
    if(locked.current)return;
    locked.current=true;setBusy(true);setNotice('');
    const run=++generation.current;
    const controller=new AbortController();active.current=controller;
    const timeout=window.setTimeout(()=>controller.abort(),15000);
    try {
      const current=await readCheckoutSetting(tenantId,'payment_settings');
      if(run!==generation.current||controller.signal.aborted)return;
      const target=qrImageTarget(current.value);
      if(!target||!['activo','prueba'].includes(current.status)) {
        invalidate('El QR ya no está disponible. Consultá con el comercio.');return;
      }
      if(download&&(!image||image.version!==current.version||image.target!==target)){
        invalidate('El QR cambió. Volvé a verificar antes de descargar.');return;
      }
      const file=await readQrImage(target,fetch,controller.signal);
      if(run!==generation.current||controller.signal.aborted)return;
      if(download){
        saveQrImage(file.blob,file.extension,'comercio');
        setNotice('QR descargado. El pago no se ha realizado ni confirmado.');
      }else{
        clearImage();
        url.current=URL.createObjectURL(file.blob);
        setImage({url:url.current,target,version:current.version});
        expiry.current=window.setTimeout(()=>invalidate('Verificá el QR nuevamente para ver el código vigente.'),60000);
      }
    }catch{
      if(run===generation.current)invalidate('No pude verificar la imagen del QR. Reintentá o consultá al comercio.');
    }finally{
      window.clearTimeout(timeout);
      if(run===generation.current){locked.current=false;setBusy(false);}
    }
  }
  useEffect(()=>{
    void load();
    const reset=()=>invalidate('Verificá el QR nuevamente para ver el código vigente.');
    document.addEventListener('visibilitychange',reset);
    window.addEventListener('pagehide',reset);
    return ()=>{
      generation.current++;active.current?.abort();locked.current=false;
      if(url.current)URL.revokeObjectURL(url.current);
      url.current=null;window.clearTimeout(expiry.current);
      document.removeEventListener('visibilitychange',reset);window.removeEventListener('pagehide',reset);
    };
  },[tenantId]);
  return <section aria-label="QR del comercio" className="mt-2 space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-2 text-center dark:border-stone-700 dark:bg-stone-900">
    {image?<><img src={image.url} alt={'QR de '+storeName} className="mx-auto w-full max-w-40 rounded-lg bg-white p-2" onLoad={onReady} onError={()=>invalidate('No se pudo mostrar el QR. Reintentá.')}/>
      <button type="button" disabled={busy} onClick={()=>void load(true)} className="min-h-10 w-full rounded-lg border border-blue-500 font-semibold text-blue-700 disabled:opacity-50 dark:text-blue-300">{busy?'Verificando…':'Descargar QR'}</button>
    </>:<button type="button" disabled={busy} onClick={()=>void load()} className="min-h-10 w-full rounded-lg border border-blue-500 font-semibold text-blue-700 disabled:opacity-50 dark:text-blue-300">{busy?'Verificando QR…':'Ver QR vigente'}</button>}
    <p className="text-[11px] text-stone-600 dark:text-stone-300">{services?'Coordiná el importe con el profesional antes de pagar.':'Vista previa. Confirmá tu pedido y el importe antes de pagar.'}</p>
    {notice&&<p role="status" className="text-[11px]">{notice}</p>}
  </section>;
}
