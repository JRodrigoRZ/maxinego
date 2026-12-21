import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import './storeDirectoryRail.css';

type Shop = { id: string; name: string; slug: string | null };

export function StoreDirectoryRail<T extends Shop>({
  stores,
  category,
  logo,
  onOpen,
}: {
  stores: T[];
  category: (store: T) => string;
  logo: (store: T) => ReactNode;
  onOpen: (store: T, event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const original = useRef<HTMLUListElement>(null);
  const manualUntil = useRef(0);
  const [reducedMotion, setReducedMotion] = useState(true);
  const [paused, setPaused] = useState(false);
  const [distance, setDistance] = useState(0);
  const canMove = stores.length > 1 && !reducedMotion;

  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(preference.matches);
    update();
    preference.addEventListener('change', update);
    return () => preference.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const group = original.current;
    if (!group) return;
    const update = () => setDistance(group.getBoundingClientRect().width);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(group);
    return () => observer.disconnect();
  }, [stores]);

  useEffect(() => {
    if (!canMove || paused || distance <= 0 || !viewport.current) return;
    const rail = viewport.current;
    let position = rail.scrollLeft;
    let applied = position;
    let frame = 0;
    let previous = 0;
    const supportsHover = window.matchMedia('(hover: hover)');
    const tick = (now: number) => {
      const elapsed = previous ? Math.min(50, now - previous) : 0;
      previous = now;
      // Respetar el teclado y el desplazamiento manual sin llevarse la tarjeta seleccionada.
      if (now >= manualUntil.current && !rail.matches(':focus-within, :active') && !(supportsHover.matches && rail.matches(':hover'))) {
        if (rail.scrollLeft !== applied) position = rail.scrollLeft;
        position = (position + elapsed * 0.034) % distance;
        rail.scrollLeft = position;
        applied = rail.scrollLeft;
      }
      frame = window.requestAnimationFrame(tick);
    };
    const observer = new IntersectionObserver(([entry]) => {
      window.cancelAnimationFrame(frame);
      previous = 0;
      if (entry.isIntersecting) frame = window.requestAnimationFrame(tick);
    });
    observer.observe(rail);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [canMove, paused, distance, stores]);

  const hold = () => { manualUntil.current = performance.now() + 3000; };
  const renderStore = (store: T, copy: boolean) => (
    <li key={store.id} className="store-directory-rail__slot">
      <a
        href={`/tienda/${encodeURIComponent(store.slug ?? '')}`}
        aria-label={`Abrir tienda de ${store.name}`}
        title={store.name}
        tabIndex={copy ? -1 : undefined}
        onMouseDown={copy ? event => { if (event.button === 0) event.preventDefault(); } : undefined}
        onClick={event => onOpen(store, event)}
        className="store-directory-rail__card group border border-slate-200 bg-white text-slate-900 hover:border-blue-400 dark:border-[#233657] dark:bg-[#0c152a] dark:text-white dark:hover:border-blue-500 focus-visible:outline-blue-500"
      >
        <span aria-hidden="true" className="store-directory-rail__logo">{logo(store)}</span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-bold">{store.name}</span>
          <span className="block truncate text-xs text-slate-600 dark:text-slate-300">{category(store)}</span>
        </span>
      </a>
    </li>
  );

  return (
    <div className="min-w-0">
      <div
        ref={viewport}
        className="store-directory-rail__viewport"
        style={canMove && distance > 0 ? { maxWidth: distance } : undefined}
        onTouchStart={hold}
        onTouchMove={hold}
        onTouchEnd={hold}
        onWheel={hold}
      >
        <div className="store-directory-rail__track">
          <ul ref={original} aria-label="Tiendas de la vitrina" className="store-directory-rail__group">
            {stores.map(store => renderStore(store, false))}
          </ul>
          {canMove && (
            <ul aria-hidden="true" className="store-directory-rail__group">
              {stores.map(store => renderStore(store, true))}
            </ul>
          )}
        </div>
      </div>
      {canMove && (
        <button
          type="button"
          onClick={() => setPaused(value => !value)}
          className="min-h-11 px-1 text-xs font-semibold text-slate-600 underline underline-offset-4 hover:text-blue-700 dark:text-slate-300 dark:hover:text-white"
        >
          {paused ? 'Reanudar movimiento' : 'Pausar movimiento'}
        </button>
      )}
    </div>
  );
}
