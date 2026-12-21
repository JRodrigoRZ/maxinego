import { useState } from 'react';
import { ArrowRight, CalendarDays, Check, ChevronDown, ClipboardList, Lock, RotateCcw, ShoppingBag, Store } from 'lucide-react';

const orderLines = [
  { name: 'Doble Plancha', amount: 36 },
  { name: 'Cheddar extra', amount: 4 },
  { name: 'Entrega', amount: 10 },
] as const;
const total = orderLines.reduce((sum, item) => sum + item.amount, 0);
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500';
const secondary = `inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-cyan-500 dark:hover:text-cyan-100 ${focus}`;

export function DashboardShowcaseSection() {
  const [details, setDetails] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const status = preparing ? 'En preparación' : 'Pendiente';

  function advance() {
    if (preparing) return;
    setPreparing(true);
    setAnnouncement('El pedido de ejemplo pasó a En preparación. No se avisó a ningún cliente.');
  }

  function reset() {
    setPreparing(false);
    setDetails(false);
    setAnnouncement('Pedido de ejemplo reiniciado. Estado: Pendiente.');
  }

  return (
    <section id="conoce-tu-panel" aria-labelledby="titulo-panel-demostracion" className="w-full scroll-mt-24 space-y-4 md:space-y-6">
      <header className="max-w-3xl space-y-2">
        <p className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-blue-700 dark:text-cyan-300">
          <ClipboardList className="h-4 w-4" aria-hidden="true" /> Panel de ejemplo
        </p>
        <h2 id="titulo-panel-demostracion" className="text-2xl font-extrabold tracking-tight text-[#14213D] dark:text-white sm:text-3xl lg:text-4xl">
          Así administrás tu negocio
        </h2>
        <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300 sm:text-base">
          Mirá qué pasa cuando llega un pedido. Revisá lo que pidió el cliente y pasalo a preparación desde el panel.
        </p>
      </header>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-sm dark:border-[#293955] dark:bg-[#0c1528]">
        <div className="hidden items-center gap-4 border-b border-slate-200 bg-white px-5 py-3 dark:border-slate-800 dark:bg-[#101a2e] md:flex">
          <div className="flex shrink-0 gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f56]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#ffbd2e]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#27c93f]" />
          </div>
          <p className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
            <Lock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-300" aria-hidden="true" />
            MaxiNego / Panel de comercio
          </p>
          <span className="ml-auto rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-800 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200">Simulación</span>
        </div>

        <div className="grid md:grid-cols-[minmax(185px,0.8fr)_minmax(0,2fr)]">
          <aside className="hidden border-r border-slate-200 bg-white/60 px-5 py-5 dark:border-slate-800 dark:bg-[#0f192d] md:block lg:px-6">
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-700 text-white">
                <Store className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-extrabold leading-tight text-[#14213D] dark:text-white">La Plancha Burger</p>
                <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">Comercio ficticio</p>
              </div>
            </div>
            <div className="my-5 border-t border-slate-200 dark:border-slate-800" />
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Recorrido del pedido</p>
            <ol className="mt-3 space-y-3">
              <li className="flex items-center gap-2.5 text-sm font-medium text-slate-700 dark:text-slate-200">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200"><Check className="h-3.5 w-3.5" aria-hidden="true" /></span>
                Pedido recibido
              </li>
              <li className="flex items-center gap-2.5 text-sm font-medium text-slate-700 dark:text-slate-200">
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border ${preparing ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' : 'border-slate-300 bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'}`}>
                  {preparing ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : '2'}
                </span>
                En preparación
              </li>
            </ol>
          </aside>

          <div className="min-w-0 p-3.5 sm:p-5 lg:p-6">
            <div className="mb-3 flex items-center gap-2.5 md:hidden">
              <Store className="h-5 w-5 shrink-0 text-blue-700 dark:text-cyan-300" aria-hidden="true" />
              <p className="text-sm font-extrabold text-[#14213D] dark:text-white">La Plancha Burger</p>
            </div>
            <article aria-labelledby="pedido-demo-titulo" className="min-w-0 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-[#2a3a56] dark:bg-[#111e34] sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-blue-100 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200" aria-hidden="true"><ShoppingBag className="h-4 w-4" /></span>
                  <div className="min-w-0">
                    <h3 id="pedido-demo-titulo" className="text-base font-extrabold leading-tight text-[#14213D] dark:text-white sm:text-lg">Pedido de ejemplo</h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">DEMO-01 · Entrega</p>
                  </div>
                </div>
                <span data-panel-demo-status className={`inline-flex min-h-6 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-bold ${preparing ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200'}`}>
                  {preparing && <Check className="h-3.5 w-3.5" aria-hidden="true" />}{status}
                </span>
              </div>

              <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2.5 dark:bg-slate-950/60">
                <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">Total del pedido</span>
                <strong className="shrink-0 text-lg font-extrabold tabular-nums text-[#14213D] dark:text-blue-200">Bs {total}</strong>
              </div>

              <dl id="panel-demo-detalle" hidden={!details} className="mt-2 divide-y divide-slate-100 text-sm dark:divide-slate-800">
                {orderLines.map(item => (
                  <div key={item.name} className="flex justify-between gap-3 px-1 py-2.5">
                    <dt className="text-slate-700 dark:text-slate-200">{item.name}</dt>
                    <dd className="shrink-0 font-semibold tabular-nums text-slate-900 dark:text-slate-100">Bs {item.amount}</dd>
                  </div>
                ))}
              </dl>

              <div className="mt-3 grid gap-2 min-[450px]:flex min-[450px]:flex-wrap">
                <button type="button" aria-controls="panel-demo-detalle" aria-expanded={details} onClick={() => setDetails(value => !value)} className={secondary}>
                  {details ? 'Ocultar detalle' : 'Ver detalle'}
                  <ChevronDown className={`h-4 w-4 ${details ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>
                <button type="button" aria-disabled={preparing} onClick={advance}
                  className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-bold ${preparing ? 'cursor-default bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' : 'bg-blue-700 text-white hover:bg-blue-800'} ${focus}`}>
                  {preparing ? <><Check className="h-4 w-4" aria-hidden="true" /> Estado actualizado</> : <>Pasar a En preparación <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" /></>}
                </button>
                {preparing && (
                  <button type="button" onClick={reset} className={secondary}>
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Reiniciar ejemplo
                  </button>
                )}
              </div>
              <span className="sr-only" role="status">{announcement}</span>
            </article>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">Es una simulación. No se guarda ningún pedido ni se envían avisos.</p>
          </div>
        </div>
      </div>

      <a href="/demos/filo-norte#servicios" className={`inline-flex min-h-11 items-center gap-2 rounded-md px-1 text-sm font-semibold text-blue-700 underline-offset-4 hover:underline dark:text-blue-200 ${focus}`}>
        <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" /> Ver agenda de ejemplo
        <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
      </a>
    </section>
  );
}
