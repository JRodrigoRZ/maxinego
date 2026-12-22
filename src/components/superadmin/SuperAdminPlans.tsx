import React, { useState } from 'react';
import {
  CreditCard,
  Check,
  X,
  Sparkles,
  Zap,
  Smartphone,
  Palette,
  Globe,
  SunMoon,
  Tag,
} from 'lucide-react';
import { MAXINEGO_PLANS } from '../../lib/superadminService';
import { PlanBillingCycle } from '../../types';
import { OFFER_PRICES, type OfferPlan, type OfferPeriod } from '../../lib/commercialInquiry';

const PERIODS: Record<PlanBillingCycle, {months: OfferPeriod; paidMonths: number; label: string; benefit: string}> = {
  mensual: {months: 1, paidMonths: 1, label: 'Mensual', benefit: 'Sin bonificación'},
  semestral: {months: 6, paidMonths: 5, label: 'Semestral', benefit: '1 mes bonificado'},
  anual: {months: 12, paidMonths: 10, label: 'Anual', benefit: '2 meses bonificados'},
};
const average = new Intl.NumberFormat('es-BO', {minimumFractionDigits: 2, maximumFractionDigits: 2});

export function planPricing(plan: OfferPlan, cycle: PlanBillingCycle) {
  const period = PERIODS[cycle];
  const total = OFFER_PRICES[plan][period.months];
  return { ...period, total, monthlyAverage: total / period.months, savings: OFFER_PRICES[plan][1] * period.months - total };
}

export function PlanPrice({plan, cycle}: {plan: OfferPlan; cycle: PlanBillingCycle}) {
  const price = planPricing(plan, cycle);
  return <div className="mb-6 min-w-0 rounded-2xl border border-slate-800 bg-slate-950/70 p-3 sm:p-4">
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <strong className="text-3xl font-extrabold tabular-nums text-white">Bs {price.total}</strong>
      <span className="text-xs text-slate-300">/ {price.months === 1 ? 'mes' : price.months + ' meses'}</span>
    </div>
    {price.months > 1 ? <div className="mt-2 space-y-1 text-xs">
      <p className="font-semibold text-emerald-300">{price.benefit}: recibís {price.months} meses y pagás {price.paidMonths}.</p>
      <p className="text-slate-300">Ahorro: Bs {price.savings} · Equivale a Bs {average.format(price.monthlyAverage)}/mes.</p>
    </div> : <p className="mt-2 text-xs text-slate-300">Importe del período mensual.</p>}
    <p className="mt-1 text-xs text-slate-400">Pago y renovación manual.</p>
  </div>;
}

export const SuperAdminPlans: React.FC = () => {
  const [cycle, setCycle] = useState<PlanBillingCycle>('mensual');

  return (
    <div className="space-y-6">
      {/* Encabezado y Selector de Ciclo de Facturación */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-800">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-white flex flex-wrap items-center gap-2">
            <span>Planes de MAXINEGO</span>
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
              2 Planes Oficiales
            </span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Estructura de precios definida para comercios: Basic (Bs {OFFER_PRICES.basic[1]}/mes) y Pro (Bs {OFFER_PRICES.pro[1]}/mes).
          </p>
        </div>

        {/* Selector de Modalidad */}
        <div className="grid w-full min-w-0 grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1 text-xs sm:w-auto" aria-label="Modalidad del plan">
          {(Object.keys(PERIODS) as PlanBillingCycle[]).map(key=><button type="button" key={key} aria-pressed={cycle===key} onClick={()=>setCycle(key)}
            className={'flex min-h-11 min-w-0 flex-col items-center justify-center rounded-lg px-1.5 py-1 font-semibold transition sm:px-3 '+(cycle===key?'bg-indigo-600 text-white':'text-slate-300 hover:bg-slate-800')}>
            {PERIODS[key].label}
            {key!=='mensual'&&<span className="text-[10px] leading-snug text-emerald-200">{PERIODS[key].benefit}</span>}
          </button>)}
        </div>
      </div>

      {/* Grid de los 2 Planes */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Plan 1: BASIC */}
        <div className="rounded-3xl bg-slate-900/90 border border-slate-800 p-3 sm:p-6 flex flex-col justify-between relative overflow-hidden shadow-xl">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
                  Plan Inicial
                </span>
                <h3 className="text-2xl font-extrabold text-white">Basic</h3>
              </div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                Esencial
              </span>
            </div>

            <p className="text-xs text-slate-400 mb-6 leading-relaxed">
              {MAXINEGO_PLANS[0].description}
            </p>

            {/* Precios */}
            <PlanPrice plan="basic" cycle={cycle}/>

            {/* Lista de características y restricciones */}
            <div className="space-y-4 text-xs">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block mb-2">
                  Incluye:
                </span>
                <ul className="space-y-2">
                  <li className="flex items-center gap-2 text-slate-300">
                    <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                    <span>Funciones básicas de catálogo y administración</span>
                  </li>
                  <li className="flex items-center gap-2 text-slate-300">
                    <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                    <span>PWA instalable en móviles y PC</span>
                  </li>
                  <li className="flex items-center gap-2 text-slate-300">
                    <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                    <span>Tema claro / oscuro integrado</span>
                  </li>
                  <li className="flex items-center gap-2 text-slate-300">
                    <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                    <span>Acceso a tienda pública por slug</span>
                  </li>
                </ul>
              </div>

              <div className="pt-3 border-t border-slate-800/80">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-2">
                  Restricciones del Plan Basic:
                </span>
                <ul className="space-y-2">
                  <li className="flex items-center gap-2 text-slate-500">
                    <X className="w-4 h-4 text-slate-600 flex-shrink-0" />
                    <span>Sin personalización avanzada</span>
                  </li>
                  <li className="flex items-center gap-2 text-slate-500">
                    <X className="w-4 h-4 text-slate-600 flex-shrink-0" />
                    <span>Sin colores personalizados de marca</span>
                  </li>
                  <li className="flex items-center gap-2 text-slate-500">
                    <X className="w-4 h-4 text-slate-600 flex-shrink-0" />
                    <span>Sin dominio propio</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-800 text-[11px] text-slate-400 flex items-center justify-between">
            <span>Tarifa oficial aprobada</span>
            <span className="font-mono text-white">Bs {OFFER_PRICES.basic[1]} / mes base</span>
          </div>
        </div>

        {/* Plan 2: PRO */}
        <div className="rounded-3xl bg-gradient-to-br from-indigo-950/60 via-slate-900 to-slate-950 border border-indigo-500/40 p-3 sm:p-6 flex flex-col justify-between relative overflow-hidden shadow-2xl">
          <div className="absolute top-0 right-0 -mr-12 -mt-12 w-48 h-48 rounded-full bg-indigo-500/10 blur-2xl pointer-events-none" />

          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <span className="text-xs font-bold text-indigo-400 uppercase tracking-wider block">
                  Plan Completo
                </span>
                <h3 className="text-2xl font-extrabold text-white">Pro</h3>
              </div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-indigo-400" /> Recomendado
              </span>
            </div>

            <p className="text-xs text-slate-400 mb-6 leading-relaxed">
              {MAXINEGO_PLANS[1].description}
            </p>

            {/* Precios */}
            <PlanPrice plan="pro" cycle={cycle}/>

            {/* Lista de características del Plan Pro */}
            <div className="space-y-4 text-xs">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-400 block mb-2">
                  Todo lo incluido en Basic, más:
                </span>
                <ul className="space-y-2">
                  <li className="flex items-center gap-2 text-slate-200">
                    <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                    <span className="font-semibold text-white">Personalización avanzada</span>
                  </li>
                  <li className="flex items-center gap-2 text-slate-200">
                    <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                    <span className="font-semibold text-white">Colores de marca y estilo corporativo</span>
                  </li>
                  <li className="flex items-center gap-2 text-slate-200">
                    <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                    <span className="font-semibold text-white">Soporte para dominio propio</span>
                  </li>
                  <li className="flex items-center gap-2 text-slate-200">
                    <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                    <span>Mayor personalización visual en catálogo</span>
                  </li>
                  <li className="flex items-center gap-2 text-slate-200">
                    <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                    <span>PWA instalable (Web App móvil y escritorio)</span>
                  </li>
                  <li className="flex items-center gap-2 text-slate-200">
                    <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                    <span>Tema claro / oscuro integrado</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-indigo-500/20 text-[11px] text-slate-400 flex items-center justify-between">
            <span>Tarifa oficial aprobada</span>
            <span className="font-mono text-indigo-300">Bs {OFFER_PRICES.pro[1]} / mes base</span>
          </div>
        </div>
      </div>

      {/* Tabla comparativa de descuentos aprobados */}
      <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-3 flex items-center gap-1.5">
          <Tag className="w-4 h-4 text-indigo-400" />
          <span>Esquema de Descuentos Aprobado</span>
        </h4>
        <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
          {(Object.keys(PERIODS) as PlanBillingCycle[]).map(key=>{
            const basic=planPricing('basic',key),pro=planPricing('pro',key);
            return <div key={key} className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <span className="block text-xs text-slate-400">{basic.label} ({basic.months} {basic.months===1?'mes':'meses'})</span>
              <strong className="mt-1 block text-emerald-300">{basic.benefit}</strong>
              <span className="mt-1 block text-slate-300">Basic: Bs {basic.total} | Pro: Bs {pro.total}</span>
            </div>;
          })}
        </div>
      </div>
    </div>
  );
};
