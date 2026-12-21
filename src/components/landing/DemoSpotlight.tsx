import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowRight, Compass } from 'lucide-react';
import { useMotionPreference } from './MotionToggle';
import './demoSpotlight.css';

const items = [
  ['la-plancha', 'La Plancha Burger', 'Gastronomía', 'Armá un pedido con extras y mirá cómo cambia el total.', 'burger.svg', '#512322', '#fb7c55'],
  ['filo-norte', 'Filo Norte Barbería', 'Barbería', 'Elegí un servicio, un profesional y un turno.', 'chair.svg', '#283944', '#e4b582'],
  ['trama-urbana', 'Trama Urbana', 'Moda', 'Compará tallas y colores antes de armar tu bolsa.', 'garments.svg#jacket', '#323a2c', '#abd479'],
  ['banda-verde', 'Banda Verde', 'Billar', 'Probá una reserva de mesa que cruza medianoche.', 'billar.svg', '#1e3e33', '#5edb9a'],
  ['la-yapa', 'La Yapa', 'Almacén', 'Armá tu compra y compará retiro y entrega.', 'hero.svg', '#3b4226', '#dacc67'],
  ['cereza-estudio', 'Cereza Estudio', 'Uñas y belleza', 'Reservá una manicura o elegí esmaltes.', 'cereza.svg', '#512c3b', '#fa739e'],
  ['perno-y-plomo', 'Perno y Plomo', 'Ferretería', 'Cotizá materiales por unidad, caja o metro.', 'workbench.svg', '#3e3631', '#ff9e64'],
  ['patitas-del-barrio', 'Patitas del Barrio', 'Mascotas', 'Comprá accesorios o agendá baño y corte.', 'hero.svg', '#372b50', '#ba9dff'],
  ['miga-de-fiesta', 'Miga de Fiesta', 'Pastelería', 'Personalizá una torta y elegí una fecha con cupo.', 'torta.svg', '#483345', '#ffabd5'],
  ['kilometro-cero', 'Kilómetro 0', 'Taller de motos', 'Simulá una revisión o un pedido de cotización.', 'moto.svg', '#353744', '#f5ac64'],
  ['petalo-de-barrio', 'Pétalo de Barrio', 'Floristería', 'Elegí un ramo, una dedicatoria y cuándo entregarlo.', 'flores.svg', '#443246', '#f1a5ca'],
  ['patio-listo', 'Patio Listo', 'Alquiler para eventos', 'Elegí fechas y consultá disponibilidad de mobiliario.', 'patio.svg', '#263c36', '#79d9bc'],
] as const;

export function DemoSpotlight({ paused }: { paused: boolean }) {
  const section = useRef<HTMLElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const holdUntil = useRef(0);
  const [visible, setVisible] = useState(false);
  const [index, setIndex] = useState(0);
  const [wide, setWide] = useState(false);
  const reduced = useMotionPreference();
  const step = wide ? 2 : 1;

  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const update = () => setWide(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const node = section.current;
    if (!node || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(([entry]) => { setVisible(entry.isIntersecting); }, { threshold: 0.45 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (paused || reduced || !visible) return;
    const hover = window.matchMedia('(hover: hover)');
    const timer = window.setInterval(() => {
      const cards = track.current;
      if (document.hidden || performance.now() < holdUntil.current ||
          cards?.matches(':focus-within, :active') || (hover.matches && cards?.matches(':hover'))) return;
      setIndex(i => ((step === 2 ? i - i % 2 : i) + step) % items.length);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [paused, reduced, step, visible]);

  const start = wide ? index - index % 2 : index;
  const current = items.slice(start, start + step);
  const hold = () => { holdUntil.current = performance.now() + 4500; };

  return (
    <section ref={section} id="asi-se-ve-tu-tienda" aria-labelledby="demo-destacada-titulo"
      className="w-full scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-7 dark:border-[#24324e] dark:bg-[#0c152a]">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div>
          <p className="text-xs font-bold text-blue-700 dark:text-blue-300">Demostraciones interactivas</p>
          <h2 id="demo-destacada-titulo" className="mt-2 text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white sm:text-3xl lg:text-4xl">
            Mirá cómo se vería tu negocio en MaxiNego
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-300 sm:text-base">
            Un menú con pedidos por WhatsApp, una tienda de ropa con tallas y colores o una barbería con agenda. Probá el ejemplo que más se parezca a tu negocio.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a href="/demos" className="group inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-200/90 bg-white px-4 py-2.5 text-sm font-semibold text-[#14213D] shadow-xs hover:border-slate-300 hover:bg-slate-50 hover:text-[#1769FF] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 dark:border-slate-700/80 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:border-slate-500/80 dark:hover:bg-slate-800/90 dark:hover:text-white">
            <Compass aria-hidden="true" className="h-4 w-4 shrink-0 text-[#1769FF] dark:text-cyan-400 motion-safe:transition-transform motion-safe:group-hover:rotate-45" />
            <span>Ver las 12 demos</span>
          </a>
        </div>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">Las demos no generan pedidos, citas ni cobros reales.</p>
      {!reduced && (
        <a href="#control-movimiento-portada" className="sr-only focus:not-sr-only focus:inline-block focus:mt-2 focus:text-sm focus:underline">
          Ir al control de movimiento de la portada
        </a>
      )}
      <div ref={track} onTouchStart={hold} onTouchEnd={hold} aria-live="off"
        className="demo-spotlight__grid mt-3 grid gap-3 lg:mt-5 lg:grid-cols-2">
        {current.map(([slug, name, rubro, copy, art, color, accent]) => (
          <article key={slug} data-demo-spotlight={slug} style={{ '--demo-accent': accent } as CSSProperties} className="demo-spotlight__card overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-[#263653] dark:bg-[#101c33]">
            <div className="min-w-0 p-3 sm:p-4">
              <p className="text-xs font-semibold text-blue-700 dark:text-blue-300">{rubro}</p>
              <h3 className="mt-1 text-base font-extrabold leading-snug text-slate-950 dark:text-white sm:text-lg">{name}</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300 sm:text-sm">{copy}</p>
              <a href={`/demos/${slug}`} aria-label={`Probar ${name}`}
                className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 sm:text-sm">
                Probar demo <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </a>
            </div>
            <span className="demo-spotlight__art" style={{ backgroundColor: color }} aria-hidden="true">
              {art.includes('#') ? (
                <svg className="h-full w-full" viewBox="0 0 360 310"><use href={`/demos/${slug}/${art}`} /></svg>
              ) : <img src={`/demos/${slug}/${art}`} decoding="async" alt="" />}
            </span>
          </article>
        ))}
      </div>
    </section>
  );
}
