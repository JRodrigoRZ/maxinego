import React, { useEffect, useRef, useState } from 'react';
import type { StorePaymentSettings } from '../../types';
import { checkoutPayments } from '../../lib/checkoutOptions';
import { readCheckoutSetting } from '../../lib/storeAdminService';
import {readQrImage,saveQrImage} from '../../lib/qrDownload';

type Method = 'qr' | 'transferencia';
type Props = {
  tenantId: string; method: Method; version: string; initial: StorePaymentSettings;
  total: number; canSend: boolean; pending: boolean; orderNumber?:string;
};

function destination(value: StorePaymentSettings, method: Method) {
  if (!checkoutPayments(value).includes(method)) return '';
  if (method === 'qr') {
    const url = value.qrImageUrl?.trim() || '';
    return /^(https:\/\/|data:image\/)/i.test(url) ? url : '';
  }
  const bank = value.bankDetails;
  return bank?.accountNumber?.trim() ? JSON.stringify([bank.bankName, bank.accountNumber, bank.accountHolder]) : '';
}

// Nunca montar instrucciones desde la caché del formulario. La orden ya tiene comprobante.
export function PaymentInstructions({ tenantId, method, version, initial, total, canSend, pending, orderNumber }: Props) {
  const [visible, setVisible] = useState<StorePaymentSettings | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const expected = useRef({ version, target: destination(initial, method) });
  const sequence = useRef(0);
  const downloadLock=useRef(false);
  const downloadController=useRef<AbortController|null>(null);
  useEffect(()=>()=>{sequence.current++;downloadController.current?.abort();},[]);

  function hide() {
    sequence.current++;
    downloadController.current?.abort();
    setVisible(null);
    setBusy(false);
  }

  useEffect(() => {
    const reset = () => { hide(); setNotice('Vuelve a verificar el destino antes de pagar.'); };
    document.addEventListener('visibilitychange', reset);
    window.addEventListener('pagehide', reset);
    const timer = visible ? setTimeout(reset, 60000) : undefined;
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', reset);
      window.removeEventListener('pagehide', reset);
    };
  }, [visible]);

  async function verify() {
    const run = ++sequence.current;
    setVisible(null);
    setNotice('');
    setBusy(true);
    try {
      const current = await readCheckoutSetting(tenantId, 'payment_settings');
      if (sequence.current !== run) return;
      const target = destination(current.value, method);
      if (!target || !['activo', 'prueba'].includes(current.status)) {
        setNotice('Este método ya no está disponible o está incompleto. No pagues. Consulta al comercio con tu referencia.');
        return;
      }
      if (current.version !== expected.current.version || target !== expected.current.target) {
        expected.current = { version: current.version, target };
        setNotice('La configuración cambió. Descarta los datos anteriores y verifica nuevamente el destino actual.');
        return;
      }
      setVisible(current.value);
    } catch {
      if (run === sequence.current) setNotice('No se pudo verificar el destino. No pagues todavía. Reintenta sin crear otro pedido.');
    } finally {
      if (run === sequence.current) setBusy(false);
    }
  }

  // Confirmar un pedido con QR ya es una elección explícita del método. Consultar
  // automáticamente una vez el destino vigente; cambios y errores aún exigen reintento.
  useEffect(()=>{
    if(method==='qr'&&pending&&total>0&&orderNumber&&version)void verify();
  },[tenantId,method,pending,total,orderNumber,version]);

  async function download() {
    if(method!=='qr'||!visible||busy||downloadLock.current||!pending||total<=0)return;
    downloadLock.current=true;setBusy(true);setNotice('');
    const run=++sequence.current;
    const controller=new AbortController();downloadController.current=controller;
    const timeout=window.setTimeout(()=>controller.abort(),15000);
    try {
      let current;
      try {current=await readCheckoutSetting(tenantId,'payment_settings');}
      catch {if(run===sequence.current){hide();setNotice('No se pudo verificar el QR actual. No pagues todavía.');}return;}
      if(run!==sequence.current||controller.signal.aborted)return;
      const target=destination(current.value,'qr');
      if (!target||!['activo','prueba'].includes(current.status)||current.version!==expected.current.version||target!==expected.current.target||target!==destination(visible,'qr')) {
        hide();expected.current={version:current.version,target};
        setNotice('La configuración cambió. Descarta el QR anterior y verifica nuevamente el destino actual.');return;
      }
      const image=await readQrImage(target,fetch,controller.signal);
      if(run!==sequence.current||controller.signal.aborted)return;
      saveQrImage(image.blob,image.extension,orderNumber);
      setNotice('Descarga iniciada. El pago sigue pendiente de verificación.');
    } catch {
      if(run===sequence.current)setNotice('No se pudo descargar la imagen. Puedes mantener pulsado el QR visible para guardarlo; verifica el beneficiario antes de pagar.');
    } finally {
      window.clearTimeout(timeout);downloadLock.current=false;
      if(run===sequence.current)setBusy(false);
    }
  }
  if (!pending || total <= 0) return <p>Consulta el estado del pedido antes de realizar cualquier pago.</p>;
  return (
    <section className="space-y-2 rounded-xl border border-blue-200 p-3 text-sm dark:border-blue-900/70" aria-live="polite">
      {visible ? <>
        {method === 'qr' ? (
          <div className="space-y-2 text-center">
            <img className="mx-auto w-full max-w-56 rounded-xl bg-white p-2" src={visible.qrImageUrl!}
              alt="QR de pago del comercio" onError={() => { hide(); setNotice('No se pudo cargar el QR. Reintenta.'); }} />
            <strong className="block text-lg font-bold">Paga Bs {total.toFixed(2)}</strong>
            <button type="button" disabled={busy} onClick={()=>void download()} className="min-h-11 w-full rounded-xl border border-blue-500 px-3 font-bold text-blue-700 disabled:opacity-50 dark:text-blue-300">{busy?'Verificando QR…':'Descargar QR'}</button>
            <p className="text-xs text-stone-600 dark:text-stone-300">Verifica beneficiario e importe en tu banco. Si ya pagaste, no repitas el pago.</p>
            {notice && <p role="status" className="text-xs font-semibold">{notice}</p>}
          </div>
        ) : (
          <div className="break-words space-y-1">
            <strong>Pago de Bs {total.toFixed(2)}</strong>
            <p>{visible.bankDetails?.bankName}</p>
            <p>Cuenta {visible.bankDetails?.accountNumber}</p>
            <p>{visible.bankDetails?.accountHolder}</p>
            <p className="text-xs">Verifica beneficiario e importe. Si ya pagaste, no repitas el pago.</p>
            {notice&&<p role="alert" className="font-semibold">{notice}</p>}
          </div>
        )}
        {(!canSend||method==='transferencia')&&<p className="text-xs">{canSend?'Adjunta el comprobante al compartir el pedido por WhatsApp.':'Conserva el comprobante para coordinar con el comercio.'}</p>}
      </> : (
        <>
          {notice&&<p role="alert" className="text-xs font-semibold">{notice}</p>}
          {busy&&method==='qr'?<p role="status" className="min-h-11 text-center font-semibold">Verificando el QR del comercio…</p>:
            <button type="button" disabled={busy} onClick={verify} className="min-h-11 w-full rounded-xl bg-blue-700 px-4 py-2 font-bold text-white">
              {busy?'Verificando…':method==='qr'?'Verificar y ver QR':'Verificar y ver cuenta'}
            </button>}
          <p className="text-xs">Total del pedido: Bs {total.toFixed(2)}. No pagues hasta verificar el destino.</p>
        </>
      )}
    </section>
  );
}
