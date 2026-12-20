import React, { useCallback, useEffect, useRef, useState } from 'react';

type ReadState = 'loading' | 'ready' | 'error';

// Una lista anterior permite consultar datos, pero no comprobar si un registro aún existe.
export function useCatalogList<T>(
  tenantId: string, cached: (id: string) => T[],
  fetchRows: (id: string, signal?: AbortSignal) => Promise<T[]>,
  period = ''
) {
  const [owner, setOwner] = useState(tenantId);
  const [items, setItems] = useState<T[]>(() => tenantId ? cached(tenantId) : []);
  const [state, setState] = useState<ReadState>('loading');
  const reading = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    if (!tenantId) return;
    reading.current?.abort();
    const request = new AbortController();
    reading.current = request;
    setState('loading');
    const fail = () => {
      if (request.signal.aborted) return;
      request.abort();
      setState('error');
    };
    const timeout = window.setTimeout(fail, 45000);
    window.addEventListener('offline', fail);
    try {
      const rows = await fetchRows(tenantId, request.signal);
      if (request.signal.aborted) return;
      setItems(rows);
      setState('ready');
      return rows;
    } catch {
      fail();
    } finally {
      window.clearTimeout(timeout);
      window.removeEventListener('offline', fail);
    }
  }, [tenantId, fetchRows]);

  useEffect(() => {
    setOwner(tenantId);
    setItems(tenantId ? cached(tenantId) : []);
    setState('loading');
    void reload();
    return () => reading.current?.abort();
  }, [tenantId, cached, reload, period]);

  const status = owner === tenantId ? state : 'loading';
  return { items: owner === tenantId ? items : [], setItems, status, ready: status === 'ready', reload };
}

export function CatalogNotice({ label, source, showCopy = true }: {
  label: string;
  source: { status: ReadState; items: readonly unknown[]; reload: () => Promise<unknown> };
  showCopy?: boolean;
}) {
  if (source.status === 'ready') return null;
  const error = source.status === 'error';
  return (
    <div role={error ? 'alert' : 'status'}
      className="my-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
      <span>
        {error ? 'No se pudo verificar la lista de ' + label + '.' : 'Actualizando ' + label + '…'}
        {showCopy && source.items.length > 0 && ' Se muestra una copia anterior.'}
      </span>
      {error && <button type="button" className="font-semibold underline" onClick={() => void source.reload()}>
        Reintentar
      </button>}
    </div>
  );
}

// Una segunda lectura permite indicar el estado actual sin atribuirse el borrado.
export function deletionStatus(
  rows: { id: string }[] | undefined, id: string, reason?: string
) {
  const message = reason || 'No se pudo confirmar la eliminación.';
  if (!rows) return message + ' No se pudo comprobar el estado actual.';
  return message + (rows.some(row => row.id === id)
    ? ' El registro sigue en la lista.' : ' El registro ya no figura en la lista.');
}
