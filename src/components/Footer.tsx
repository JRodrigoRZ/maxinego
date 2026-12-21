import React from 'react';
import { ShieldCheck, Smartphone, Globe } from 'lucide-react';
import { MaxiNegoLogo } from './common/MaxiNegoLogo';

export const Footer: React.FC = () => {
  return (
    <footer
      id="maxinego-main-footer"
      className="w-full border-t border-slate-200 dark:border-[#1a2744] bg-white dark:bg-[#080d1a] py-8 px-4 sm:px-6 lg:px-8 text-xs text-slate-500 dark:text-slate-400 mt-12 transition-colors"
    >
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <MaxiNegoLogo size={28} />
          <div>
            <p className="text-slate-900 dark:text-slate-200 font-semibold text-xs">
              MAXINEGO — Plataforma para Comercios y Negocios Locales
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Comercio electrónico y gestión integral para tiendas en Bolivia
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-4 text-xs">
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 font-medium">
            <ShieldCheck className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
            <span>Conexión Segura & Datos Protegidos</span>
          </span>
          <span className="text-slate-300 dark:text-slate-700 select-none">•</span>
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 font-medium">
            <Globe className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
            <span>Web Responsive</span>
          </span>
          <span className="text-slate-300 dark:text-slate-700 select-none">•</span>
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 font-medium">
            <Smartphone className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
            <span>PWA Instalable</span>
          </span>
        </div>
      </div>
      <nav aria-label="Información legal" className="mx-auto mt-4 flex max-w-7xl flex-wrap justify-center gap-x-4 sm:gap-x-6 gap-y-1 sm:gap-y-2">
        <a className="inline-flex min-h-11 items-center px-1 sm:min-h-0 sm:px-0 underline underline-offset-4" href="/terminos-y-condiciones">Términos y Condiciones</a>
        <a className="inline-flex min-h-11 items-center px-1 sm:min-h-0 sm:px-0 underline underline-offset-4" href="/privacidad">Política de Privacidad</a>
      </nav>
    </footer>
  );
};
