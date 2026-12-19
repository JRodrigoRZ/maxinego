import React from 'react';
import {
  Store as StoreIcon,
  Users,
  CreditCard,
  TrendingUp,
  Activity,
  CheckCircle2,
  AlertCircle,
  Clock,
  Ban,
  ArrowUpRight,
  ShieldCheck,
  Package,
  ShoppingBag,
  Loader2,
} from 'lucide-react';
import { ActivityNotice, ActivityValue, useActivitySummary } from './ActivitySummary';
import { useUserDirectory } from './useUserDirectory';
import { useVerifiedSummary } from '../SubscriptionBadges';
import { useBookingClock } from '../../lib/useBookingClock';
import { countPaymentTerms } from '../../lib/subscriptionStatus';
import { SuperAdminSection } from '../../types';

interface SuperAdminDashboardProps {
  onNavigateSection: (section: SuperAdminSection) => void;
}

export const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({
  onNavigateSection,
}) => {
  const { stores, metrics, isLoading, warning, retry } = useActivitySummary();
  const directory = useUserDirectory();
  const counts = directory.data?.summary;
  const payments = useVerifiedSummary();
  const { today } = useBookingClock();
  const terms = isLoading || payments.loading || payments.error
    ? null : countPaymentTerms(stores, payments.renewals, today);

  if (!isLoading && !metrics.activity.storesSynced) {
    return <ActivityNotice warning={warning} retry={retry} />;
  }

  return (
    <div className="space-y-6">
      {/* Encabezado del Dashboard */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-800">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <span>Resumen Global de la Plataforma</span>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
              MAXINEGO Core
            </span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Monitoreo en tiempo real de comercios, usuarios, planes, suscripciones y actividad.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400 bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-800 self-start sm:self-auto">
          {isLoading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 text-indigo-400 animate-spin" />
              <span>Sincronizando con Supabase...</span>
            </>
          ) : warning ? (
            <span className="text-amber-300">Información incompleta</span>
          ) : (
            <>
              <Activity className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
              <span>Estado general: <strong className="text-emerald-400">Operativo</strong></span>
            </>
          )}
        </div>
      </div>

      <ActivityNotice warning={warning} retry={retry} />

      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
            <StoreIcon className="w-3.5 h-3.5 text-indigo-400" />
            <span>Comercios Registrados</span>
          </h3>
          <button
            onClick={() => onNavigateSection('comercios')}
            className="text-xs text-indigo-400 hover:text-indigo-300 font-medium inline-flex items-center gap-1 transition cursor-pointer"
          >
            <span>Ver listado completo</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {/* Total Comercios */}
          <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-800 flex flex-col justify-between">
            <span className="text-[11px] text-slate-400 font-medium">Total Comercios</span>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl font-black text-white">{metrics.stores.total}</span>
              <span className="text-[10px] text-slate-400 bg-slate-800 px-1.5 py-0.5 rounded">100%</span>
            </div>
          </div>

          {/* Activos */}
          <div className="p-4 rounded-xl bg-emerald-950/20 border border-emerald-800/40 flex flex-col justify-between">
            <span className="text-[11px] text-emerald-300 font-medium flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3 text-emerald-400" /> Activos
            </span>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl font-black text-emerald-400">{metrics.stores.activos}</span>
              <span className="text-[10px] text-emerald-400/80 font-mono">
                {metrics.stores.total > 0
                  ? Math.round((metrics.stores.activos / metrics.stores.total) * 100)
                  : 0}%
              </span>
            </div>
          </div>

          {/* En Prueba */}
          <div className="p-4 rounded-xl bg-cyan-950/20 border border-cyan-800/40 flex flex-col justify-between">
            <span className="text-[11px] text-cyan-300 font-medium flex items-center gap-1">
              <Clock className="w-3 h-3 text-cyan-400" /> En Prueba
            </span>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl font-black text-cyan-400">{metrics.stores.prueba}</span>
              <span className="text-[10px] text-cyan-400/80 font-mono">Trial</span>
            </div>
          </div>

          {/* Inactivos */}
          <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 flex flex-col justify-between">
            <span className="text-[11px] text-slate-400 font-medium flex items-center gap-1">
              <AlertCircle className="w-3 h-3 text-amber-400" /> Inactivos
            </span>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl font-black text-slate-300">{metrics.stores.inactivos}</span>
              <span className="text-[10px] text-amber-400/80 font-mono">Pausados</span>
            </div>
          </div>

          {/* Suspendidos */}
          <div className="p-4 rounded-xl bg-rose-950/20 border border-rose-800/40 flex flex-col justify-between col-span-2 sm:col-span-1">
            <span className="text-[11px] text-rose-300 font-medium flex items-center gap-1">
              <Ban className="w-3 h-3 text-rose-400" /> Suspendidos
            </span>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl font-black text-rose-400">{metrics.stores.suspendidos}</span>
              <span className="text-[10px] text-rose-400/80 font-mono">Bloqueo</span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Grid de Usuarios, Planes y Suscripciones */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Tarjeta de Usuarios */}
        <div className="p-5 rounded-2xl bg-slate-900/80 border border-slate-800 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-indigo-400">
                <Users className="w-4 h-4" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Cuentas
                </h3>
              </div>
              <span className="text-xl font-bold text-white">{counts?.all ?? '—'}</span>
            </div>
            {directory.loading ? (
              <p role="status" className="text-xs text-slate-400">Consultando cuentas…</p>
            ) : !counts ? (
              <div role="alert" className="text-xs text-amber-300">
                No se pudieron consultar las cuentas.{' '}
                <button className="underline" onClick={directory.retry}>Reintentar</button>
              </div>
            ) : (
              <div className="space-y-2 text-xs text-slate-300">
                <p className="text-slate-400">{counts.withActiveRole} con rol activo. Una cuenta puede tener varios roles.</p>
                <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/70 p-2">
                  <span className="flex items-center gap-1.5"><ShieldCheck className="size-3.5 text-indigo-400" /> Superadministración</span>
                  <strong className="text-indigo-300">{counts.superadmin}</strong>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/70 p-2">
                  <span className="flex items-center gap-1.5"><StoreIcon className="size-3.5 text-cyan-400" /> Administradores</span>
                  <strong className="text-cyan-300">{counts.admin}</strong>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/70 p-2">
                  <span className="flex items-center gap-1.5"><Users className="size-3.5 text-sky-400" /> Personal</span>
                  <strong className="text-sky-300">{counts.staff}</strong>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/70 p-2">
                  <span className="flex items-center gap-1.5"><ShoppingBag className="size-3.5 text-emerald-400" /> Perfil de cliente público</span>
                  <strong className="text-emerald-300">{counts.public_client}</strong>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={() => onNavigateSection('usuarios')}
            className="mt-4 pt-3 border-t border-slate-800 text-xs text-indigo-400 hover:text-indigo-300 font-medium inline-flex items-center justify-between w-full transition cursor-pointer"
          >
            <span>Ver directorio de usuarios</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Tarjeta de Planes */}
        <div className="p-5 rounded-2xl bg-slate-900/80 border border-slate-800 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-cyan-400">
                <CreditCard className="w-4 h-4" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Planes
                </h3>
              </div>
              <span className="text-xl font-bold text-white">{metrics.plans.total} Planes</span>
            </div>
            <p className="text-xs text-slate-400 mb-3">
              Estructura tarifaria de la plataforma:
            </p>

            <div className="space-y-2 text-xs">
              <div className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800/60 flex items-center justify-between">
                <div>
                  <span className="font-bold text-white block">Plan Basic</span>
                  <span className="text-[11px] text-slate-400">Funciones esenciales</span>
                </div>
                <span className="font-bold text-cyan-300 font-mono">Bs 49/mes</span>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800/60 flex items-center justify-between">
                <div>
                  <span className="font-bold text-white block">Plan Pro</span>
                  <span className="text-[11px] text-slate-400">Personalización + Dominio</span>
                </div>
                <span className="font-bold text-indigo-300 font-mono">Bs 99/mes</span>
              </div>
            </div>
          </div>

          <button
            onClick={() => onNavigateSection('planes')}
            className="mt-4 pt-3 border-t border-slate-800 text-xs text-cyan-400 hover:text-cyan-300 font-medium inline-flex items-center justify-between w-full transition cursor-pointer"
          >
            <span>Ver detalles y descuentos</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Tarjeta de Suscripciones */}
        <div className="p-5 rounded-2xl bg-slate-900/80 border border-slate-800 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-emerald-400">
                <TrendingUp className="w-4 h-4" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Suscripciones
                </h3>
              </div>
              <span className="text-xl font-bold text-white">{isLoading ? '…' : metrics.subscriptions.total}</span>
            </div>
            <p className="text-xs text-slate-400 mb-3">
              Estado de la tienda y vigencia del último pago verificado.
            </p>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between p-2 rounded-lg bg-emerald-950/20 border border-emerald-800/40">
                <span className="text-emerald-300">Activas</span>
                <span className="font-bold text-emerald-400">{isLoading ? '…' : metrics.subscriptions.activas}</span>
              </div>

              <div className="flex items-center justify-between p-2 rounded-lg bg-cyan-950/20 border border-cyan-800/40">
                <span className="text-cyan-300">En prueba</span>
                <span className="font-bold text-cyan-400">{isLoading ? '…' : metrics.subscriptions.prueba}</span>
              </div>

              <div className="flex items-center justify-between p-2 rounded-lg bg-slate-950/70 border border-slate-800/60">
                <span className="text-slate-400">Suspendidas</span>
                <span className="font-bold text-rose-400">{isLoading ? '…' : metrics.subscriptions.suspendidas}</span>
              </div>
              <div className="flex items-center justify-between p-2 rounded-lg bg-slate-950/70 border border-slate-800/60">
                <span className="text-slate-400">Inactivas</span>
                <span className="font-bold text-slate-300">{isLoading ? '…' : metrics.subscriptions.inactivas}</span>
              </div>
              <div className="space-y-1 border-t border-slate-700 pt-2 text-slate-300">
                {terms ? (
                  <>
                    <div className="flex justify-between"><span>Pago vigente</span><strong>{terms.vigente}</strong></div>
                    <div className="flex justify-between"><span>Periodo vencido</span><strong>{terms.vencido}</strong></div>
                    <div className="flex justify-between"><span>Sin pago verificado</span><strong>{terms.sin_pago}</strong></div>
                  </>
                ) : payments.error ? (
                  <ActivityNotice warning="No se pudo consultar la vigencia de los pagos." retry={payments.retry} />
                ) : <span>Consultando pagos…</span>}
              </div>
            </div>
          </div>

          <button
            onClick={() => onNavigateSection('suscripciones')}
            className="mt-4 pt-3 border-t border-slate-800 text-xs text-emerald-400 hover:text-emerald-300 font-medium inline-flex items-center justify-between w-full transition cursor-pointer"
          >
            <span>Ver historial de suscripciones</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 3. Estado de Actividad General */}
      <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-800">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
              <Activity className="w-4 h-4 text-indigo-400" />
              <span>Actividad General de la Plataforma</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Última actividad registrada: <span className="text-white font-medium">{isLoading ? '…' : metrics.activity.ultimaActividadGeneral}</span>
            </p>
          </div>

          <button
            onClick={() => onNavigateSection('actividad')}
            className="self-start sm:self-auto text-xs text-indigo-400 hover:text-indigo-300 font-medium inline-flex items-center gap-1 transition cursor-pointer"
          >
            <span>Ver desglose por comercio</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800">
            <span className="text-[11px] text-slate-400 block mb-1">Visitas Totales</span>
            <span className="text-xl sm:text-2xl font-extrabold text-white">
              <ActivityValue value={metrics.activity.totalVisitas} loading={isLoading} />
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800">
            <span className="text-[11px] text-slate-400 block mb-1">Pedidos Realizados</span>
            <span className="text-xl sm:text-2xl font-extrabold text-cyan-400">
              <ActivityValue value={metrics.activity.totalPedidos} loading={isLoading} />
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800">
            <span className="text-[11px] text-slate-400 block mb-1">Productos Registrados</span>
            <span className="text-xl sm:text-2xl font-extrabold text-indigo-400">
              <ActivityValue value={metrics.activity.totalProductos} loading={isLoading} />
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800">
            <span className="text-[11px] text-slate-400 block mb-1">Importe de pedidos completados</span>
            <span className="text-xl sm:text-2xl font-extrabold text-emerald-400 font-mono">
              <ActivityValue value={metrics.activity.totalVentasBs} loading={isLoading} money />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
