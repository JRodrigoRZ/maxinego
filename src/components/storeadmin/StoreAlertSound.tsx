import React, { useEffect, useRef, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { ALERT_CHECK_MS, createAlertDelivery, readRecentAdminAlerts, type AlertKind } from '../../lib/adminAlertEvents';

const toneSteps: Record<AlertKind, number[]> = { order: [620, 820], appointment: [820, 620] };

function playTones(audio: AudioContext, kinds: AlertKind[]) {
  for (const [index, kind] of kinds.entries()) {
    for (const [step, frequency] of toneSteps[kind].entries()) {
      const at = audio.currentTime + 0.025 + index * 0.42 + step * 0.14;
      const voice = audio.createOscillator();
      const volume = audio.createGain();
      voice.frequency.value = frequency;
      volume.gain.setValueAtTime(0, at);
      volume.gain.linearRampToValueAtTime(0.10, at + 0.015);
      volume.gain.exponentialRampToValueAtTime(0.001, at + 0.12);
      voice.connect(volume).connect(audio.destination);
      voice.onended = () => { voice.disconnect(); volume.disconnect(); };
      voice.start(at);
      voice.stop(at + 0.13);
    }
  }
}

export const StoreAlertSound: React.FC<{ tenantId: string; agenda: boolean }> = ({ tenantId, agenda }) => {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [notice, setNotice] = useState('');
  const [activating, setActivating] = useState(false);
  const context = useRef<AudioContext | null>(null);
  const enabled = startedAt !== null;
  const session = useRef(createAlertDelivery());

  useEffect(() => () => { void context.current?.close().catch(() => {}); context.current = null; }, []);

  useEffect(() => {
    if (startedAt === null) return;
    let ended = false;
    let request: AbortController | null = null;
    const check = async () => {
      if (ended || request || document.visibilityState !== 'visible' || !document.hasFocus() || !navigator.onLine) return;
      const current = new AbortController();
      request = current;
      const timeout = window.setTimeout(() => current.abort(), 10_000);
      try {
        const rows = await readRecentAdminAlerts(tenantId, agenda, startedAt, current.signal);
        if (ended || current.signal.aborted || document.visibilityState !== 'visible' || !document.hasFocus()) return;
        const audio = context.current;
        if (!audio || audio.state !== 'running') { setNotice('El navegador pausó el sonido. Desactivalo y volvé a activarlo.'); return; }
        const kinds = session.current(rows, startedAt, Date.now());
        if (kinds.length) {
          playTones(audio, kinds);
          setNotice(kinds.length === 2 ? 'Ingresaron pedidos y solicitudes de cita.' : kinds[0] === 'order' ? 'Ingresó un pedido.' : 'Ingresó una solicitud de cita.');
        }
      } catch {
        if (!ended && document.visibilityState === 'visible') setNotice('No se pudieron revisar los avisos. Se reintentará automáticamente.');
      } finally {
        window.clearTimeout(timeout);
        request = null;
      }
    };
    const interval = window.setInterval(() => void check(), ALERT_CHECK_MS);
    const refresh = () => void check();
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      ended = true;
      request?.abort();
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [tenantId, agenda, startedAt]);

  const toggle = async () => {
    if (enabled) {
      setStartedAt(null);
      setNotice('Sonido desactivado.');
      const old = context.current;
      context.current = null;
      await old?.close().catch(() => {});
      return;
    }
    setActivating(true);
    const requestedAt = Date.now();
    try {
      const audio = new AudioContext();
      context.current = audio;
      await audio.resume();
      if (context.current !== audio) return;
      if (audio.state !== 'running') throw new Error('Audio no disponible');
      session.current = createAlertDelivery();
      setStartedAt(requestedAt);
      setNotice('Sonido activado en esta pestaña mientras el panel esté visible y enfocado.');
    } catch {
      const old = context.current;
      context.current = null;
      void old?.close().catch(() => {});
      setNotice('No se pudo activar el sonido en este navegador.');
    } finally {
      setActivating(false);
    }
  };

  return <>
    <button type="button" aria-label={enabled ? 'Desactivar sonido' : 'Activar sonido'}
      title={enabled ? 'Desactivar sonido' : 'Activar sonido'} disabled={activating} onClick={() => void toggle()}
      className="inline-flex min-h-11 min-w-9 items-center justify-center rounded-xl border border-[#DEE7F2] bg-white text-[#173259] hover:bg-[#EEF4FF] dark:border-[#263653] dark:bg-[#17243D] dark:text-[#DFEAFC]">
      {enabled ? <Bell aria-hidden="true" className="size-4 text-blue-600 dark:text-blue-300" /> : <BellOff aria-hidden="true" className="size-4" />}
    </button>
    <div role="status" aria-live="polite" className={notice ? 'pointer-events-none fixed bottom-3 left-3 right-3 z-30 mx-auto w-fit max-w-[calc(100%-1.5rem)] rounded-xl border border-[#263653] bg-[#101B32] px-3 py-2 text-xs text-white' : 'sr-only'}>
      {notice && <><span>{notice}</span><button type="button" aria-label="Cerrar aviso" onClick={() => setNotice('')} className="pointer-events-auto ml-2 min-h-8 px-2 underline">Cerrar</button></>}
    </div>
  </>;
};
