import React, { useCallback, useEffect, useRef, useState } from 'react';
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

function readSoundPreference(key: string) {
  try { return window.localStorage.getItem(key) === 'on'; } catch { return false; }
}

function writeSoundPreference(key: string, on: boolean) {
  try {
    if (on) window.localStorage.setItem(key, 'on');
    else window.localStorage.removeItem(key);
  } catch { /* Sound still works for the current panel if storage is blocked. */ }
}

export const StoreAlertSound: React.FC<{ accountId: string; tenantId: string; agenda: boolean }> = ({ accountId, tenantId, agenda }) => {
  const preferenceKey = 'maxinego:panel-sound:v1:' + encodeURIComponent(accountId) + '/' + encodeURIComponent(tenantId);
  const [preferred, setPreferred] = useState(() => readSoundPreference(preferenceKey));
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [notice, setNotice] = useState('');
  const [activating, setActivating] = useState(false);
  const context = useRef<AudioContext | null>(null);
  const attempt = useRef(0);
  const enabled = startedAt !== null;
  const session = useRef(createAlertDelivery());

  const closeAudio = useCallback(() => {
    ++attempt.current;
    const old = context.current;
    context.current = null;
    void old?.close().catch(() => {});
  }, []);

  const activate = useCallback(async (restore: boolean) => {
    closeAudio();
    const generation = attempt.current;
    setActivating(true);
    let timer: number | undefined;
    try {
      const audio = new AudioContext();
      context.current = audio;
      // A browser may leave resume() pending until the next gesture. Do not
      // leave the reactivation control disabled in that case.
      const resumed = await Promise.race([
        audio.resume().then(() => audio.state === 'running'),
        new Promise<boolean>(resolve => { timer = window.setTimeout(() => resolve(false), 900); }),
      ]);
      if (attempt.current !== generation) return;
      if (!resumed || audio.state !== 'running') throw new Error('Sound permission needs a gesture');
      session.current = createAlertDelivery();
      setStartedAt(Date.now());
      setNotice(restore ? '' : 'Sonido activado. Se guarda la preferencia en este navegador.');
    } catch {
      if (attempt.current !== generation) return;
      const failed = context.current;
      context.current = null;
      void failed?.close().catch(() => {});
      setStartedAt(null);
      setNotice('Tu preferencia está guardada. Tocá «Reactivar sonido» para que el navegador pueda reproducirlo.');
    } finally {
      if (timer !== undefined) window.clearTimeout(timer);
      if (attempt.current === generation) setActivating(false);
    }
  }, [closeAudio]);

  const turnOff = useCallback(() => {
    closeAudio();
    setActivating(false);
    setStartedAt(null);
    setPreferred(false);
    setNotice('Sonido desactivado.');
  }, [closeAudio]);

  useEffect(() => {
    if (readSoundPreference(preferenceKey)) void activate(true);
    const sync = (event: StorageEvent) => {
      if (event.key !== preferenceKey) return;
      if (event.newValue === 'on') {
        setPreferred(true);
        void activate(true);
      } else turnOff();
    };
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener('storage', sync); closeAudio(); };
  }, [activate, closeAudio, preferenceKey, turnOff]);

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
        if (!audio || audio.state !== 'running') {
          closeAudio();
          setStartedAt(null);
          setNotice('El navegador pausó el sonido. Tocá «Reactivar sonido».');
          return;
        }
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
  }, [tenantId, agenda, startedAt, closeAudio]);

  const forget = () => {
    writeSoundPreference(preferenceKey, false);
    turnOff();
  };
  const label = enabled ? 'Desactivar sonido' : preferred ? 'Reactivar sonido' : 'Activar sonido';
  const toggle = () => {
    if (enabled) { forget(); return; }
    writeSoundPreference(preferenceKey, true);
    setPreferred(true);
    void activate(false);
  };

  return <>
    <button type="button" aria-label={label}
      title={label} disabled={activating} onClick={toggle}
      className="inline-flex min-h-11 min-w-9 items-center justify-center rounded-xl border border-[#DEE7F2] bg-white text-[#173259] hover:bg-[#EEF4FF] dark:border-[#263653] dark:bg-[#17243D] dark:text-[#DFEAFC]">
      {enabled ? <Bell aria-hidden="true" className="size-4 text-blue-600 dark:text-blue-300" /> : <BellOff aria-hidden="true" className={preferred ? 'size-4 text-amber-600 dark:text-amber-300' : 'size-4'} />}
    </button>
    <div role="status" aria-live="polite" className={notice ? 'pointer-events-none fixed bottom-3 left-3 right-3 z-30 mx-auto w-fit max-w-[calc(100%-1.5rem)] rounded-xl border border-[#263653] bg-[#101B32] px-3 py-2 text-xs text-white' : 'sr-only'}>
      {notice && <><span>{notice}</span>{preferred && !enabled && !activating && <button type="button" onClick={forget} className="pointer-events-auto ml-2 min-h-8 px-2 underline">No recordar</button>}<button type="button" aria-label="Cerrar aviso" onClick={() => setNotice('')} className="pointer-events-auto ml-2 min-h-8 px-2 underline">Cerrar</button></>}
    </div>
  </>;
};
