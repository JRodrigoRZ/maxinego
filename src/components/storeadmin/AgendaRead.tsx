import React, { useEffect, useState } from 'react';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';

export type AgendaReadStatus = 'loading' | 'ready' | 'error';

export function useAgendaList<T extends { tenant_id: string }>(
  tenantId: string,
  cached: (id: string) => T[],
  fetchRows: (id: string, signal?: AbortSignal) => Promise<T[]>
) {
  const [items, setItems] = useState<T[]>(() =>
    tenantId ? cached(tenantId).filter(item => item.tenant_id === tenantId) : []
  );
  const [status, setStatus] = useState<AgendaReadStatus>('loading');
  const [attempt, setAttempt] = useState(0);

  function retry() {
    setStatus('loading');
    setAttempt(previous => previous + 1);
  }

  useEffect(() => {
    if (!tenantId) return;
    const request = new AbortController();
    const fail = () => {
      request.abort();
      setStatus('error');
    };
    const timeout = window.setTimeout(fail, 20000);
    window.addEventListener('offline', fail);
    fetchRows(tenantId, request.signal).then(rows => {
      if (request.signal.aborted) return;
      setItems(rows);
      setStatus('ready');
    }).catch(() => {
      if (!request.signal.aborted) setStatus('error');
    }).finally(() => window.clearTimeout(timeout));

    return () => {
      request.abort();
      window.clearTimeout(timeout);
      window.removeEventListener('offline', fail);
    };
  }, [tenantId, fetchRows, attempt]);

  return { items, setItems, retry, status, ready: status === 'ready' };
}

interface NoticeProps {
  label: 'citas' | 'bloqueos' | 'profesionales';
  source: { status: AgendaReadStatus; items: readonly unknown[]; retry: () => void };
}

export function AgendaReadNotice({ label, source }: NoticeProps) {
  if (source.status === 'ready') return null;
  const failed = source.status === 'error';
  return (
    <div role={failed ? 'alert' : 'status'}
      className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-200">
      {failed ? <AlertCircle aria-hidden className="size-4 shrink-0" /> :
        <Loader2 aria-hidden className="size-4 shrink-0 animate-spin" />}
      <div className="min-w-40 flex-1">
        <strong>{failed ? 'No se pudieron verificar los datos de ' + label + '.' : 'Verificando ' + label + '…'}</strong>
        {source.items.length > 0 && <p>La copia anterior puede estar desactualizada. Solo puedes consultarla.</p>}
      </div>
      {failed && (
        <button type="button" onClick={source.retry}
          className="inline-flex items-center gap-1.5 rounded-lg border border-current px-3 py-2 font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/40">
          <RefreshCw aria-hidden className="size-3.5" /> Reintentar {label}
        </button>
      )}
    </div>
  );
}

export function AgendaAvailability({ sources, children }: {
  sources: { status: AgendaReadStatus; retry: () => void }[];
  children: React.ReactNode;
}) {
  if (sources.every(source => source.status === 'ready')) return <>{children}</>;
  const failed = sources.filter(source => source.status === 'error');
  return (
    <div role="status" className="rounded-xl bg-slate-50 p-4 text-sm text-slate-700 dark:bg-slate-900 dark:text-slate-200">
      <p className="font-semibold">Disponibilidad sin verificar</p>
      <p className="mt-1 text-xs">Los turnos se mostrarán cuando se comprueben los horarios, las citas y los bloqueos.</p>
      {failed.length > 0 && (
        <button type="button" className="mt-3 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          onClick={() => failed.forEach(source => source.retry())}>
          <RefreshCw aria-hidden className="size-3.5" /> Reintentar verificación
        </button>
      )}
    </div>
  );
}
