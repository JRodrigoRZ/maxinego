import { useState } from 'react';
import { ArrowRight, Bot, ChevronRight } from 'lucide-react';
import { AgenteMaxAvatar } from '../common/AgenteMaxAvatar';

const questions = [
  { label: '¿Cuánto cuesta la Doble Plancha?', answer: 'La Doble Plancha cuesta Bs 36. Podés sumar cheddar por Bs 4.' },
  { label: '¿Qué trae el combo?', answer: 'El Combo Plancha trae La Clásica, papas crocantes y gaseosa por Bs 46.' },
  { label: '¿Puedo retirar mi pedido?', answer: 'Sí. En esta tienda de ejemplo, el retiro es gratis y la entrega cuesta Bs 10.' },
] as const;

export function AgenteMaxShowcaseSection() {
  const [selected, setSelected] = useState(0);
  const question = questions[selected];

  return (
    <section id="agente-max" aria-labelledby="agente-max-title" className="w-full scroll-mt-24 space-y-4 md:space-y-6">
      <header className="max-w-3xl space-y-2">
        <p className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-blue-700 dark:text-cyan-300">
          <Bot className="h-4 w-4" aria-hidden="true" /> Asistente para tus clientes
        </p>
        <h2 id="agente-max-title" className="text-2xl font-extrabold tracking-tight text-[#14213D] dark:text-white sm:text-3xl lg:text-4xl">
          Así responde Agente Max en tu tienda
        </h2>
      </header>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-[#293955] dark:bg-[#0c1528]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-[#101a2e] sm:px-5">
          <p className="text-sm font-extrabold text-[#14213D] dark:text-white">La Plancha Burger</p>
          <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-800 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200">Conversación de ejemplo</span>
        </div>
        <div className="grid min-w-0 gap-4 p-3.5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)] md:gap-5 sm:p-5 lg:p-6">
          <div>
            <p id="agente-max-questions" className="mb-2 text-sm font-bold text-[#14213D] dark:text-white">Elegí una pregunta</p>
            <div role="group" aria-labelledby="agente-max-questions" className="flex flex-col gap-2">
              {questions.map(({ label }, index) => (
                <button key={label} type="button" aria-pressed={selected === index} aria-controls="agente-max-conversation" onClick={() => setSelected(index)}
                  className={`flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 ${selected === index ? 'border-blue-700 bg-blue-700 text-white hover:bg-blue-800 dark:border-blue-700 dark:bg-blue-800 dark:hover:bg-blue-700' : 'border-slate-200 bg-white text-slate-800 hover:border-blue-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'}`}>
                  {label}<ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" />
                </button>
              ))}
            </div>
          </div>
          <div id="agente-max-conversation" aria-live="polite" aria-atomic="true" className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#2a3a56] dark:bg-[#111e34] sm:p-4">
            <p className="ml-auto w-fit max-w-[92%] rounded-xl rounded-tr-none bg-blue-100 px-3 py-2 text-sm leading-relaxed text-blue-950 dark:bg-blue-950 dark:text-blue-100">{question.label}</p>
            <div className="flex items-start gap-2.5">
              <div aria-hidden="true"><AgenteMaxAvatar className="h-9 w-9" showStatusDot={false} /></div>
              <div className="min-w-0 rounded-xl rounded-tl-none border border-slate-200 bg-white px-3 py-2 text-sm leading-relaxed text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200">
                <p className="mb-1 text-xs font-semibold text-blue-800 dark:text-blue-300">Agente Max · Respuesta de ejemplo</p>
                <p>{question.answer}</p>
              </div>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-slate-200 px-4 py-2.5 dark:border-slate-800 sm:px-5">
          <a href="/demos/la-plancha#menu" className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-blue-700 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 dark:text-blue-200">
            Ver menú de ejemplo <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </a>
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">Para nuevas tiendas, incluido en Pro</p>
        </div>
      </div>
      <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">Orienta con la información publicada por el comercio. No registra pedidos, no confirma citas y no cobra.</p>
    </section>
  );
}
