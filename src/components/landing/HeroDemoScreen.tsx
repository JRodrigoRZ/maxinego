import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Lock } from 'lucide-react';
import { DEMO_STOREFRONTS } from './demoStorefronts';
import './heroDemoScreen.css';

const total = DEMO_STOREFRONTS.length;
const controls = 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-500 dark:text-slate-200 dark:hover:bg-slate-800';

type Pending = { index: number; phase: 'loading' | 'fading'; manual: boolean };
type Screen = { index: number; pending: Pending | null; failed: number[]; announcement: string };

const complete = (screen: Screen, target: number): Screen => {
  const pending = screen.pending;
  if (!pending || pending.index !== target) return screen;
  return {
    ...screen,
    index: target,
    pending: null,
    announcement: pending.manual ? `${DEMO_STOREFRONTS[target][1]}, demo ${target + 1} de ${total}` : '',
  };
};

const fail = (screen: Screen, target: number): Screen => {
  if (screen.pending?.index !== target || screen.pending.phase !== 'loading') return screen;
  return {
    ...screen,
    pending: null,
    failed: [...screen.failed, target],
    announcement: screen.pending.manual ? 'Esta captura no está disponible. Podés pasar a otra demo.' : '',
  };
};

const queue = (screen: Screen, offset: number, manual: boolean): Screen => {
  if (screen.pending) return screen;
  // If one capture fails, keep the current one and skip the unavailable file.
  for (let step = 1; step < total; step++) {
    const next = (screen.index + offset * step + total) % total;
    if (!screen.failed.includes(next)) {
      return { ...screen, pending: { index: next, phase: 'loading', manual } };
    }
  }
  return screen;
};

export function HeroDemoScreen({ paused, reduced }: { paused: boolean; reduced: boolean }) {
  const region = useRef<HTMLElement>(null);
  const holdUntil = useRef(0);
  const [inView, setInView] = useState(false);
  const [screen, setScreen] = useState<Screen>({ index: 0, pending: null, failed: [], announcement: '' });
  const { index, pending, announcement } = screen;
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
      setScreen(value => queue(value, 1, false));
    }, 4500);
    return () => window.clearInterval(timer);
  }, [paused, reduced, inView]);

  useEffect(() => {
    if (!pending) return;
    if (pending.phase === 'fading' && reduced) {
      setScreen(value => complete(value, pending.index));
      return;
    }
    // Ensure a stalled image or a suspended animation cannot lock the controls.
    const timeout = window.setTimeout(() => {
      if (pending.phase === 'loading') setScreen(value => fail(value, pending.index));
      else setScreen(value => complete(value, pending.index));
    }, pending.phase === 'loading' ? 8000 : 680);
    return () => window.clearTimeout(timeout);
  }, [pending, reduced]);

  const hold = () => { holdUntil.current = performance.now() + 6000; };
  const move = (offset: number) => {
    hold();
    setScreen(value => queue(value, offset, true));
  };

  const reveal = async (image: HTMLImageElement, target: number) => {
    try {
      await image.decode();
    } catch {
      setScreen(value => fail(value, target));
      return;
    }
    setScreen(value => {
      if (value.pending?.index !== target || value.pending.phase !== 'loading') return value;
      if (reduced) return complete(value, target);
      return { ...value, pending: { ...value.pending, phase: 'fading' } };
    });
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
      <div data-hero-capture={slug} aria-live="off" className="relative aspect-[52/33] w-full overflow-hidden bg-[#101d32]">
        {/* Reuse the already decoded incoming node as the next base. Leave the
            current image opaque underneath for the entire crossfade. */}
        {(pending ? [index, pending.index] : [index]).map(captureIndex => {
          const [captureSlug, captureName] = DEMO_STOREFRONTS[captureIndex];
          const incoming = captureIndex !== index;
          return (
            <img key={captureSlug} src={`/assets/demo-screens/${captureSlug}.webp`}
              alt={incoming ? '' : `Captura de la página de inicio de ${captureName}`}
              aria-hidden={incoming || undefined} width={832} height={528}
              loading="eager"
              fetchPriority={captureIndex === 0 && !incoming ? 'high' : 'auto'}
              decoding="async"
              data-hero-capture-layer={incoming ? pending?.phase : 'visible'}
              className="hero-demo-screen__capture absolute inset-0 h-full w-full object-cover"
              onLoad={incoming ? event => { void reveal(event.currentTarget, captureIndex); } : undefined}
              onError={incoming ? () => setScreen(value => fail(value, captureIndex)) : undefined}
              onAnimationEnd={incoming && pending?.phase === 'fading'
                ? () => setScreen(value => complete(value, captureIndex)) : undefined}
            />
          );
        })}
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 px-3 py-1 text-xs text-slate-700 dark:text-slate-200">
        <span className="flex min-w-0 flex-1 items-center gap-1.5"><strong className="truncate font-semibold">{name}</strong><span className="shrink-0 text-slate-500 dark:text-slate-400">{index + 1}/{total}</span></span>
        <a href={url} aria-label={`Abrir demo de ${name}`} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-2 font-bold text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-cyan-200">
          Abrir demo <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
        <div className="flex shrink-0 items-center">
          <button type="button" aria-label="Demo anterior" aria-disabled={!!pending} className={controls} onClick={() => move(-1)}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></button>
          <button type="button" aria-label="Demo siguiente" aria-disabled={!!pending} className={controls} onClick={() => move(1)}><ChevronRight className="h-4 w-4" aria-hidden="true" /></button>
        </div>
        <span className="sr-only" role="status">{announcement}</span>
      </div>
    </section>
  );
}
