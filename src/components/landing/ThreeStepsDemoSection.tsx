import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ClipboardList, MessageCircle, Package, Link2 } from 'lucide-react';
import './homeJourney.css';

const steps = [
  {
    title: 'Solicitá el alta',
    copy: 'Contanos qué vendés o qué servicios ofrecés. Te indicamos cómo contratar tu plan y activar tu tienda.',
    icon: MessageCircle,
    contact: true,
  },
  {
    title: 'Prepará tu catálogo',
    copy: 'Agregá tus productos, fotos y precios. Si ofrecés servicios, podés habilitar la agenda de citas.',
    icon: Package,
  },
  {
    title: 'Compartí tu enlace',
    copy: 'Tus clientes pueden ver tu tienda sin instalar nada y enviarte pedidos o solicitar una cita.',
    icon: Link2,
  },
];

export function ThreeStepsDemoSection() {
  const section = useRef<HTMLElement>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const node = section.current;
    if (!node || !('IntersectionObserver' in window) ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setInView(true);
        observer.disconnect();
      }
    }, { threshold: 0.25 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <section ref={section} id="como-funciona" aria-labelledby="como-funciona-titulo"
      className="home-journey w-full scroll-mt-24 space-y-5 md:space-y-8" data-flow-seen={inView}>
      <span id="que-es-maxinego" className="block scroll-mt-24" />
      <div className="space-y-2">
        <h2 id="como-funciona-titulo" className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-slate-950 dark:text-white">
          ¿Cómo activás tu tienda?
        </h2>
        <p className="max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-300 sm:text-base">
          De la primera consulta a un enlace que podés compartir con tus clientes.
        </p>
      </div>
      <div className="home-journey__steps-wrap">
        <span className="home-journey__line" aria-hidden="true"><i /></span>
        <ol className="home-journey__steps list-none">
          {steps.map(({ title, copy, icon: Icon, contact }) => (
            <li key={title} className="home-journey__step">
              <span className="home-journey__node border border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-700/90 dark:bg-[#122144] dark:text-blue-200" aria-hidden="true">
                <Icon size={19} strokeWidth={1.9} />
              </span>
              <div className="min-w-0 pb-1">
                <h3 className="text-base sm:text-lg font-bold text-slate-950 dark:text-white">{title}</h3>
                <p className="mt-1 max-w-xs text-sm leading-relaxed text-slate-600 dark:text-slate-300">{copy}</p>
                {contact && (
                  <a
                    href="#formulario-contacto"
                    className="group mt-3 inline-flex min-h-11 max-w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-700 to-indigo-700 px-3.5 py-2 text-sm font-bold text-white shadow-sm hover:from-blue-800 hover:to-indigo-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                  >
                    <ClipboardList aria-hidden="true" className="h-4 w-4 shrink-0" />
                    <span>Abrir formulario de alta</span>
                    <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
                  </a>
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function FeaturedStoreDemo() {
  return (
    <section id="asi-se-ve-tu-tienda" aria-labelledby="demo-destacada-titulo"
      className="w-full scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-7 dark:border-[#24324e] dark:bg-[#0c152a]">
      <div className="grid gap-4 sm:gap-7 md:grid-cols-[1fr_1fr] md:items-center">
        <div>
          <p className="text-xs font-bold text-blue-700 dark:text-blue-300">Demostración interactiva</p>
          <h2 id="demo-destacada-titulo" className="mt-2 text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-slate-950 dark:text-white">
            Probá una tienda antes de contratar
          </h2>
          <p className="mt-2 max-w-lg text-sm leading-relaxed text-slate-600 dark:text-slate-300 sm:text-base">
            En La Plancha Burger podés elegir un producto, agregar un extra y ver cómo cambia el total. No se envían pedidos ni se hacen cobros.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
            <a href="/demos/la-plancha" className="home-journey__demo-link inline-flex min-h-11 items-center rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 dark:bg-blue-600 dark:hover:bg-blue-500">
              Probá La Plancha
            </a>
            <a href="/demos" className="inline-flex min-h-11 items-center text-sm font-semibold text-blue-700 underline underline-offset-4 hover:text-blue-900 dark:text-blue-300 dark:hover:text-blue-100">
              Ver otras demos
            </a>
          </div>
        </div>
        <img
          src="/assets/share/demo-la-plancha-v1.jpg"
          alt="La Plancha Burger, una tienda de ejemplo de MaxiNego"
          width={1200}
          height={630}
          loading="lazy"
          decoding="async"
          className="h-auto w-full rounded-xl border border-slate-200 dark:border-[#29334a]"
        />
      </div>
    </section>
  );
}
