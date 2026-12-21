import React, { useEffect, useRef, useState } from 'react';
import type { StorePaymentSettings } from '../../types';
import { checkoutPayments } from '../../lib/checkoutOptions';
import { readCheckoutSetting } from '../../lib/storeAdminService';

type Method = 'qr' | 'transferencia';
type Props = {
  tenantId: string; method: Method; version: string; initial: StorePaymentSettings;
  total: number; canSend: boolean; pending: boolean;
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
export function PaymentInstructions({ tenantId, method, version, initial, total, canSend, pending }: Props) {
  const [visible, setVisible] = useState<StorePaymentSettings | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const expected = useRef({ version, target: destination(initial, method) });
  const sequence = useRef(0);

  function hide() {
    sequence.current++;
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

  if (!pending || total <= 0) return <p>Consulta el estado del pedido antes de realizar cualquier pago.</p>;
  return (
    <section className="space-y-3 rounded-xl border border-blue-200 p-4 text-sm" aria-live="polite">
      <strong>Pago de Bs {total.toFixed(2)}</strong>
      <p>Si ya pagaste, no repitas el pago. Comprueba el beneficiario y el importe en tu banco.</p>
      {notice && <p role="alert" className="font-semibold">{notice}</p>}
      {visible ? <>
        {method === 'qr' ? (
          <img className="mx-auto w-full max-w-64 rounded-xl bg-white p-2" src={visible.qrImageUrl!}
            alt="QR de pago del comercio" onError={() => { hide(); setNotice('No se pudo cargar el QR. Reintenta.'); }} />
        ) : (
          <div className="break-words">
            <p>{visible.bankDetails?.bankName}</p>
            <p>Cuenta {visible.bankDetails?.accountNumber}</p>
            <p>{visible.bankDetails?.accountHolder}</p>
          </div>
        )}
        <p>{canSend ? 'Adjunta el comprobante al compartir el pedido por WhatsApp.' : 'Conserva el comprobante para coordinar con el comercio.'}</p>
      </> : (
        <button type="button" disabled={busy} onClick={verify} className="rounded-xl bg-blue-700 px-4 py-3 font-bold text-white">
          {busy ? 'Verificando…' : method === 'qr' ? 'Verificar y ver QR' : 'Verificar y ver cuenta'}
        </button>
      )}
    </section>
  );
}
