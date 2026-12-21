import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Lock } from 'lucide-react';
import { DEMO_STOREFRONTS } from './demoStorefronts';

const total = DEMO_STOREFRONTS.length;
const controls = 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-500 dark:text-slate-200 dark:hover:bg-slate-800';

export function HeroDemoScreen({ paused, reduced }: { paused: boolean; reduced: boolean }) {
  const region = useRef<HTMLElement>(null);
  const holdUntil = useRef(0);
  const [inView, setInView] = useState(false);
  const [index, setIndex] = useState(0);
  const [announcement, setAnnouncement] = useState('');
  const [slug, name] = DEMO_STOREFRONTS[index];
  const url = `/demos/${slug}`;

  useEffect(() => {
    const element = region.current;
    if (!element || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.45 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (paused || reduced || !inView) return;
    const canHover = window.matchMedia('(hover: hover)');
    const timer = window.setInterval(() => {
      const el = region.current;
      if (document.hidden || performance.now() < holdUntil.current ||
        el?.matches(':focus-within, :active') || (canHover.matches && el?.matches(':hover'))) return;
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

  return (
    <section ref={region} aria-label="Capturas de las tiendas de demostración" onTouchStart={hold} onTouchEnd={hold}
      className="bg-slate-100 dark:bg-[#080D1A]">
      <div className="flex min-w-0 items-center gap-2.5 border-b border-slate-200/90 px-3 py-2.5 dark:border-slate-800/90">
        <div aria-hidden="true" className="flex shrink-0 items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f56]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#ffbd2e]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#27c93f]" />
        </div>
        <span className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-700 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-300">
          <Lock className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <span className="truncate">maxinego.app{url}</span>
        </span>
        <span className="shrink-0 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-800 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200">Vista de ejemplo</span>
      </div>
      {!reduced && (
        <a href="#control-movimiento-portada" className="sr-only focus:not-sr-only focus:mx-3 focus:mt-2 focus:inline-block focus:text-sm focus:underline">
          Ir al control de movimiento de la portada
        </a>
      )}
      <div data-hero-capture={slug} aria-live="off" className="relative aspect-[52/33] w-full overflow-hidden bg-slate-950">
        <img key={slug} src={`/assets/demo-screens/${slug}.webp`}
          alt={`Captura de la página de inicio de ${name}`} width={832} height={528}
          loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 px-3 py-1 text-xs text-slate-700 dark:text-slate-200">
        <span className="flex min-w-0 flex-1 items-center gap-1.5"><strong className="truncate font-semibold">{name}</strong><span className="shrink-0 text-slate-500 dark:text-slate-400">{index + 1}/{total}</span></span>
        <a href={url} aria-label={`Abrir demo de ${name}`} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-2 font-bold text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-cyan-200">
          Abrir demo <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
        <div className="flex shrink-0 items-center">
          <button type="button" aria-label="Demo anterior" className={controls} onClick={() => move(-1)}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></button>
          <button type="button" aria-label="Demo siguiente" className={controls} onClick={() => move(1)}><ChevronRight className="h-4 w-4" aria-hidden="true" /></button>
        </div>
        <span className="sr-only" role="status">{announcement}</span>
      </div>
    </section>
  );
}
