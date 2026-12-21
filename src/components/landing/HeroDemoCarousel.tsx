import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Compass } from 'lucide-react';
import { DEMO_STOREFRONTS } from './demoStorefronts';

const total = DEMO_STOREFRONTS.length;

export function HeroDemoCarousel({ paused, reduced }: { paused: boolean; reduced: boolean }) {
  const region = useRef<HTMLElement>(null);
  const holdUntil = useRef(0);
  const [inView, setInView] = useState(false);
  const [index, setIndex] = useState(0);
  const [announcement, setAnnouncement] = useState('');
  const [slug, name, category, description, art, background, accent] = DEMO_STOREFRONTS[index];

  useEffect(() => {
    const element = region.current;
    if (!element || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.4 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (paused || reduced || !inView) return;
    const canHover = window.matchMedia('(hover: hover)');
    const timer = window.setInterval(() => {
      const element = region.current;
      if (document.hidden || performance.now() < holdUntil.current ||
          element?.matches(':focus-within, :active') || (canHover.matches && element?.matches(':hover'))) return;
      setIndex(value => (value + 1) % total);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [paused, reduced, inView]);

  const hold = () => { holdUntil.current = performance.now() + 6000; };
  const move = (offset: number) => {
    hold();
    const next = (index + offset + total) % total;
    setIndex(next);
    setAnnouncement(`${DEMO_STOREFRONTS[next][1]}, demo ${next + 1} de ${total}`);
  };

  const control = 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:border-blue-400 hover:text-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-cyan-400';

  return (
    <section ref={region} aria-label="Tiendas de demostración en el inicio" onTouchStart={hold} onTouchEnd={hold}
      className="min-w-0 bg-white dark:bg-[#0B1222]">
      <div className="flex min-w-0 items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-[#080D1A] sm:px-4">
        <p className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-800 dark:text-cyan-200">
          <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
          Tiendas de demostración
        </p>
        <span className="shrink-0 rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-bold text-blue-900 dark:bg-blue-950 dark:text-blue-100">
          Demo {index + 1} de {total}
        </span>
      </div>
      {!reduced && (
        <a href="#control-movimiento-portada" className="sr-only focus:not-sr-only focus:mx-3 focus:mt-2 focus:inline-block focus:text-sm focus:underline">
          Ir al control de movimiento de la portada
        </a>
      )}
      <article data-hero-demo={slug} aria-live="off"
        className="grid min-w-0 grid-cols-[minmax(76px,0.75fr)_minmax(0,1.55fr)] gap-3 p-3 sm:gap-4 sm:p-4 md:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] md:items-center md:p-5">
        <div className="relative flex h-[105px] min-w-0 items-center justify-center overflow-hidden rounded-xl p-2.5 sm:h-[150px] md:h-[230px] md:p-4"
          style={{ backgroundColor: background, boxShadow: `inset 0 0 0 1px ${accent}66` }} aria-hidden="true">
          {art.includes('#')
            ? <svg className="h-full w-full" viewBox="0 0 360 310"><use href={`/demos/${slug}/${art}`} /></svg>
            : <img src={`/demos/${slug}/${art}`} alt="" decoding="async" className="h-full w-full object-contain" />}
        </div>
        <div className="flex min-w-0 flex-col items-start justify-center">
          <p className="text-xs font-bold text-blue-700 dark:text-cyan-200">{category}</p>
          <h2 className="mt-1 text-base font-extrabold leading-tight text-slate-950 dark:text-white md:text-2xl xl:text-3xl">{name}</h2>
          <p className="mt-2 hidden min-h-[3.2em] text-sm leading-snug text-slate-600 dark:text-slate-300 sm:block">{description}</p>
          <a href={`/demos/${slug}`} aria-label={`Probar demo de ${name}`} className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 md:mt-3 md:text-sm">
            Probar demo <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </a>
        </div>
      </article>
      <div className="flex min-w-0 items-center justify-between gap-2 border-t border-slate-200 px-3 py-1.5 dark:border-slate-800 sm:px-4">
        <p className="text-[11px] font-medium leading-snug text-slate-600 dark:text-slate-300">Ejemplos ficticios, sin pedidos ni reservas reales.</p>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" className={control} aria-label="Demo anterior" onClick={() => move(-1)}><ArrowLeft className="h-4 w-4" aria-hidden="true" /></button>
          <button type="button" className={control} aria-label="Demo siguiente" onClick={() => move(1)}><ArrowRight className="h-4 w-4" aria-hidden="true" /></button>
        </div>
        <span className="sr-only" role="status">{announcement}</span>
      </div>
    </section>
  );
}
