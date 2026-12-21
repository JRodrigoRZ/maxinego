import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react';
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
  const stopped = useRef(false);
  const stop = () => { stopped.current = true; };

  useEffect(() => {
    const rail = viewport.current;
    if (!rail || stores.length < 2 || !('IntersectionObserver' in window)) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reduce.matches) return;
    let frame = 0;
    let started: number | undefined;
    let initial = 0;
    const tick = (now: number) => {
      if (stopped.current || reduce.matches || document.hidden) {
        stopped.current = true;
        return;
      }
      started ??= now;
      const ms = Math.min(now - started, 4200);
      rail.scrollLeft = initial + ms * 0.028;
      if (ms === 4200 || rail.scrollLeft >= rail.scrollWidth - rail.clientWidth) {
        stopped.current = true;
        return;
      }
      frame = window.requestAnimationFrame(tick);
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || stopped.current) return;
      observer.disconnect();
      if (rail.scrollWidth <= rail.clientWidth) return;
      initial = rail.scrollLeft;
      frame = window.requestAnimationFrame(tick);
    }, { threshold: 0.45 });
    observer.observe(rail);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [stores.length]);

  return (
    <div
      ref={viewport}
      className="store-directory-rail__viewport"
      onFocusCapture={stop}
      onMouseEnter={stop}
      onPointerDown={stop}
      onWheel={stop}
    >
      <div className="store-directory-rail__track">
        <ul aria-label="Tiendas de la vitrina" className="store-directory-rail__group">
          {stores.map(store => (
            <li key={store.id} className="store-directory-rail__slot">
              <a
                href={`/tienda/${encodeURIComponent(store.slug ?? '')}`}
                aria-label={`Abrir tienda de ${store.name}`}
                title={store.name}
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
          ))}
        </ul>
      </div>
    </div>
  );
}
