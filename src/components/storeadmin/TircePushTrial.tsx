import { useState } from 'react';
import { supabase } from '../../lib/supabase';

async function currentWorker(reg: ServiceWorkerRegistration): Promise<boolean> {
  if (!reg.active) return false;
  const channel = new MessageChannel();
  return new Promise(resolve => {
    const done = (ok: boolean) => { clearTimeout(timeout); channel.port1.close(); resolve(ok); };
    const timeout = window.setTimeout(() => done(false), 1800);
    channel.port1.onmessage = event => done(event.data === 'tirce-push-trial-v1');
    reg.active?.postMessage({ type: 'maxinego-tirce-push-trial-probe' }, [channel.port2]);
  });
}

export function TircePushTrial({ tenant }: { tenant: string }) {
  const [busy, setBusy] = useState(false);
  const [used, setUsed] = useState(false);
  const [status, setStatus] = useState('');

  async function run() {
    if (busy || used) return;
    setBusy(true);
    try {
      if (!('Notification' in window) || Notification.permission !== 'granted' || !navigator.serviceWorker) {
        setStatus('Usá el navegador donde activaste Web Push en el Laboratorio.');
        return;
      }
      const reg = await navigator.serviceWorker.getRegistration('/');
      if (!reg || !await currentWorker(reg)) {
        void reg?.update().catch(() => {});
        setStatus('El navegador todavía no cargó la prueba. Recargá y volvé a intentar.');
        return;
      }
      const sub = await reg.pushManager.getSubscription();
      const { data } = await supabase.auth.getSession();
      if (!sub || !data.session) {
        setStatus('Entrá como SuperAdmin desde el navegador que registraste en el Laboratorio.');
        return;
      }
      const pending = fetch('/api/notifications/panel', {
        method: 'POST', cache: 'no-store', keepalive: true,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session.access_token },
        body: JSON.stringify({ action: 'tirce_trial', tenant, endpoint: sub.endpoint }),
      });
      setStatus('Cerrá esta pestaña ahora. El aviso de prueba se intenta enviar en 8 segundos.');
      const response = await pending;
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 409) setUsed(true);
        setStatus(result.error || 'No se pudo iniciar la prueba.');
        return;
      }
      setUsed(true);
      setStatus(result.accepted ? 'Google aceptó el aviso de prueba.' : 'El proveedor no aceptó el aviso. No se hizo otro intento.');
    } catch {
      setStatus('No se pudo comprobar el envío. No repitás la prueba hasta verificarlo.');
    } finally { setBusy(false); }
  }

  return <div>
    <button type="button" disabled={busy || used}
      aria-label="Enviar aviso de prueba de Tirce" onClick={() => void run()}
      className="min-h-11 rounded-lg border border-[#DEE7F2] bg-white px-2 text-xs font-semibold text-[#173259] disabled:opacity-60 dark:border-[#263653] dark:bg-[#17243D] dark:text-[#DFEAFC]">
      Probar aviso
    </button>
    <span role="status" className={status ? 'fixed bottom-4 left-4 right-4 z-40 mx-auto w-fit max-w-[calc(100%-2rem)] rounded-lg bg-[#101B32] px-3 py-2 text-sm text-white' : 'sr-only'}>{status}</span>
  </div>;
}
