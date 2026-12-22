import { type FC, useEffect, useRef, useState } from 'react';
import { Smartphone } from 'lucide-react';
import { supabase } from '../../lib/supabase';

type PushStatus = { enabled: boolean; publicKey: string };
async function request(tenant: string, action: string, subscription: PushSubscription | null, signal?: AbortSignal): Promise<PushStatus> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error('Iniciá sesión nuevamente para cambiar los avisos.');
  const value = subscription?.toJSON();
  const response = await fetch('/api/notifications/panel', {
    method: 'POST', signal, cache: 'no-store',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session.access_token },
    body: JSON.stringify({ tenant, action, endpoint: subscription?.endpoint, p256dh: value?.keys?.p256dh, auth: value?.keys?.auth }),
  });
  if (!response.ok) throw new Error(response.status === 503 ? 'Web Push no está disponible ahora.' : 'No se pudo cambiar Web Push. Volvé a intentar.');
  return response.json();
}

const browserSupportsPush = () => window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export const StoreWebPush: FC<{ tenantId: string; configured: boolean }> = ({ tenantId, configured }) => {
  const initial = !configured
    ? 'Web Push todavía no está habilitado en el servidor para el Laboratorio.'
    : browserSupportsPush()
    ? 'Comprobando Web Push…'
    : 'Web Push no está disponible en este navegador. En iPhone, abrí el panel desde su ícono en la pantalla de inicio.';
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(initial);
  const [open, setOpen] = useState(false);
  const registration = useRef<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    if (!configured || !browserSupportsPush()) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      controller.abort();
      setMessage('Web Push no está listo en este navegador. Recargá el panel para volver a revisar.');
    }, 9000);
    void (async () => {
      try {
        const ready = await navigator.serviceWorker.ready;
        if (controller.signal.aborted) return;
        const subscription = await ready.pushManager.getSubscription();
        const next = await request(tenantId, 'status', subscription, controller.signal);
        if (controller.signal.aborted) return;
        registration.current = ready;
        setStatus(next);
        setMessage(Notification.permission === 'denied'
          ? 'Permití notificaciones para MaxiNego en los ajustes del navegador.'
          : next.enabled ? 'Activo en este dispositivo. Podés recibir avisos con el panel cerrado.'
          : 'Recibí avisos en este dispositivo aunque cierres el panel.');
      } catch (error) {
        if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : 'Web Push no disponible.');
      } finally { clearTimeout(timeout); }
    })();
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [configured, tenantId]);

  async function toggle() {
    const ready = registration.current;
    if (!ready || !status || busy) return;
    setBusy(true);
    let created: PushSubscription | null = null;
    let sent = false;
    try {
      if (!status.enabled && await Notification.requestPermission() !== 'granted') {
        setMessage('No se activó Web Push. Revisá los permisos de notificaciones.');
        return;
      }
      let sub = await ready.pushManager.getSubscription();
      if (!sub && !status.enabled) {
        const key = Uint8Array.from(atob(status.publicKey.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
        sub = created = await ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      }
      const next = await request(tenantId, status.enabled ? 'disable' : 'enable', sub, AbortSignal.timeout(9000));
      sent = true;
      setStatus(next);
      setMessage(next.enabled ? 'Web Push activado. El sonido del panel se controla por separado.' : 'Web Push desactivado para este comercio en este dispositivo.');
    } catch (error) {
      if (created && !sent) void created.unsubscribe().catch(() => {});
      setMessage(error instanceof Error ? error.message : 'No se pudo cambiar Web Push.');
    } finally { setBusy(false); }
  }

  return <div className="static lg:relative">
    <button type="button" aria-label="Web Push" title="Web Push" aria-expanded={open} onClick={() => setOpen(!open)}
      className="inline-flex min-h-11 min-w-9 items-center justify-center rounded-xl border border-[#DEE7F2] bg-white text-[#173259] hover:bg-[#EEF4FF] dark:border-[#263653] dark:bg-[#17243D] dark:text-[#DFEAFC]">
      <Smartphone aria-hidden="true" className={status?.enabled ? 'size-4 text-blue-600 dark:text-blue-300' : 'size-4'} />
    </button>
    {open && <div className="absolute right-2 lg:right-0 top-full z-20 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-[#DEE7F2] bg-white p-3 text-[#173259] shadow-lg dark:border-[#263653] dark:bg-[#17243D] dark:text-[#DFEAFC]">
      <p className="text-sm font-semibold">Notificaciones Web Push</p>
      <p role="status" className="my-2 text-xs">{message}</p>
      {status && <button type="button" role="switch" aria-checked={status.enabled} aria-label="Web Push en este dispositivo"
        className="min-h-11 w-full rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
        disabled={busy || (!status.enabled && Notification.permission === 'denied')} onClick={() => void toggle()}>
        {status.enabled ? 'Desactivar Web Push' : 'Activar Web Push'}
      </button>}
    </div>}
  </div>;
};
