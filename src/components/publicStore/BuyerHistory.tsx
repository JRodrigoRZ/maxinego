import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { buyerPage, type BuyerEntry, type HistoryTab } from '../../lib/buyerHistory';

const labels: Record<string, string> = {
  pendiente: 'Pendiente', confirmada: 'Confirmada', rechazada: 'Rechazada',
  recibido: 'Recibido', pagado: 'Pagado', en_preparacion: 'En preparación',
  despachado: 'Despachado', completado: 'Completado', cancelado: 'Cancelado',
};

export const BuyerReceipt: React.FC<{ entry: BuyerEntry; tab: HistoryTab }> = ({ entry, tab }) => {
  const positive = ['pagado','completado','confirmada'].includes(entry.status);
  const negative = ['rechazada','cancelado'].includes(entry.status);
  const badge = positive ? 'bg-emerald-100 text-emerald-900' : negative ? 'bg-rose-100 text-rose-900' :
    'bg-amber-100 text-amber-950';
  return (
    <article className="space-y-2 rounded-2xl border border-stone-200 p-4 text-xs dark:border-stone-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-bold">{entry.storeName}</h4>
        <span className={'rounded-full px-2.5 py-1 font-semibold ' + badge}>{labels[entry.status]}</span>
      </div>
      {tab === 'orders' ? (
        <>
          <div className="flex flex-wrap justify-between gap-1 text-stone-600 dark:text-stone-300">
            <span>{entry.orderNumber}</span>
            <time>{new Date(entry.createdAt).toLocaleString('es-BO', { timeZone: 'America/La_Paz' })}</time>
          </div>
          <ul className="space-y-1">{entry.items?.map((item, i) =>
            <li key={i} className="flex justify-between gap-3">
              <span>{item.quantity} × {item.productName}{item.size && ' · ' + item.size}{item.color?.name && ' · ' + item.color.name}</span>
              <span className="shrink-0">Bs {(item.unitPrice * item.quantity).toFixed(2)}</span>
            </li>)}</ul>
          <div className="flex flex-wrap justify-between gap-2 border-t border-stone-200 pt-2 dark:border-stone-700">
            <span>{entry.deliveryMethod === 'pickup' ? 'Retiro en tienda' : 'Entrega a domicilio'}</span>
            <strong>Total Bs {entry.total?.toFixed(2)}</strong>
          </div>
          {entry.scheduledDate && <p>{entry.scheduledDate} · {entry.scheduledSlot}</p>}
        </>
      ) : (
        <>
          <p className="font-semibold">{entry.serviceName} · {entry.professionalName}</p>
          <p>{entry.date} a las {entry.time} · {entry.durationMinutes} min</p>
          {entry.notes && <p className="whitespace-pre-wrap break-words">{entry.notes}</p>}
        </>
      )}
    </article>
  );
};

const HistoryList: React.FC<{ buyerId: string; tenantId: string | null; tab: HistoryTab }> = ({ buyerId, tenantId, tab }) => {
  const [items, setItems] = useState<BuyerEntry[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [more, setMore] = useState(false);
  const version = useRef(0);
  async function load(previous: BuyerEntry[] = []) {
    const current = ++version.current;
    setState('loading');
    try {
      const page = await buyerPage(buyerId, tab, tenantId, previous.at(-1));
      if (current !== version.current) return;
      const next = previous.concat(page.entries);
      if (new Set(next.map(x => x.id)).size !== next.length) throw new Error('Página repetida');
      setItems(next);
      setMore(page.more);
      setState('ready');
    } catch {
      if (current === version.current) setState('error');
    }
  }
  useEffect(() => {
    void load();
    const refresh = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', refresh);
    return () => {
      ++version.current;
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [buyerId, tab, tenantId]);

  return (
    <div className="space-y-3" aria-busy={state === 'loading'}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span role="status">{state === 'loading' ? 'Consultando tu historial…' :
          state === 'error' ? 'No se pudo verificar el historial. Los datos anteriores pueden haber cambiado.' :
          'Estados actualizados de tu cuenta'}</span>
        <button type="button" disabled={state === 'loading'} className="inline-flex items-center gap-1 font-semibold disabled:opacity-50"
          onClick={() => load()}><RefreshCw className="size-3.5" />{state === 'error' ? 'Reintentar' : 'Actualizar'}</button>
      </div>
      {items.map(entry => <BuyerReceipt key={entry.id} entry={entry} tab={tab} />)}
      {state === 'ready' && !items.length && <p className="py-6 text-center text-sm">
        {tab === 'orders' ? 'No hay pedidos de tu cuenta para esta selección.' : 'No hay citas de tu cuenta para esta selección.'}
      </p>}
      {state === 'ready' && more && <button type="button" className="w-full rounded-xl border p-3 text-sm font-medium"
        onClick={() => load(items)}>Ver más</button>}
    </div>
  );
};

export const BuyerHistory: React.FC<{ buyerId: string; tenantId: string; tab: HistoryTab }> = ({ buyerId, tenantId, tab }) => {
  const [all, setAll] = useState(false);
  const scope = all ? null : tenantId;
  return (
    <section className="space-y-3 text-stone-900 dark:text-stone-100">
      <label className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
        Historial de la cuenta
        <select value={all ? 'all' : 'current'} onChange={event => setAll(event.target.value === 'all')}
          className="rounded-lg border border-stone-300 bg-white p-2 dark:border-stone-600 dark:bg-stone-900">
          <option value="current">Esta tienda</option>
          <option value="all">Todas las tiendas</option>
        </select>
      </label>
      <p className="text-xs leading-relaxed text-stone-600 dark:text-stone-400">
        Solo se incluyen compras y citas realizadas con esta cuenta. Los comprobantes de invitado se conservan en el navegador de origen.
      </p>
      <HistoryList key={[buyerId, scope, tab].join('/')} buyerId={buyerId} tenantId={scope} tab={tab} />
    </section>
  );
};
