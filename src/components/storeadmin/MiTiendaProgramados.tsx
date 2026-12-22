import React, { useState, useEffect } from 'react';
import { validDeliverySlot } from '../../lib/checkoutOptions';
import {
  CalendarClock,
  Clock,
  Calendar,
  Plus,
  Trash2,
  CheckCircle2,
  Save,
  Info,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { Store, StoreScheduledOrdersSettings } from '../../types';
import {
  getCachedStoreScheduledOrders,
  readCheckoutSetting,
  saveStoreScheduledOrders,
} from '../../lib/storeAdminService';

interface MiTiendaProgramadosProps {
  store: Store;
}

export const MiTiendaProgramados: React.FC<MiTiendaProgramadosProps> = ({ store }) =>
  <SettingsEditor key={store.id} store={store} />;

const SettingsEditor: React.FC<MiTiendaProgramadosProps> = ({ store }) => {
  const [scheduled, setScheduled] = useState<StoreScheduledOrdersSettings>(() =>
    getCachedStoreScheduledOrders(store.id)
  );
  const [newSlotInput, setNewSlotInput] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadingError, setLoadingError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const [version, setVersion] = useState('');
  const [reload, setReload] = useState(0);
  const locked = !version || isLoading || isSaving;
  const retry = () => {
    setVersion('');
    setIsLoading(true);
    setSaveError(null);
    setSavedSuccess(false);
    setNewSlotInput('');
    setReload(v => v + 1);
  };
  useEffect(() => {
    let mounted = true;
    setLoadingError(null);
    readCheckoutSetting(store.id, 'scheduled_orders').then(({ value, version }) => {
      if (!mounted) return;
      setScheduled(value);
      setVersion(version);
    }).catch(() => {
      if (mounted) setLoadingError('No se pudo verificar la configuración. La edición está bloqueada hasta recuperar los datos.');
    }).finally(() => { if (mounted) setIsLoading(false); });
    return () => { mounted = false; };
  }, [store.id, reload]);


  const handleAddSlot = () => {
    const trimmed = newSlotInput.trim();
    if (!trimmed || scheduled.availableSlots.includes(trimmed)) return;
    setSavedSuccess(false);
    if (!validDeliverySlot(trimmed)) {
      setSaveError('Usa el formato 17:00 - 18:00, con una hora final posterior al inicio.');
      return;
    }
    setSaveError(null);
    setScheduled((prev) => ({
      ...prev,
      availableSlots: [...prev.availableSlots, trimmed],
    }));
    setNewSlotInput('');
  };

  const handleRemoveSlot = (index: number) => {
    setScheduled((prev) => ({
      ...prev,
      availableSlots: prev.availableSlots.filter((_, idx) => idx !== index),
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (locked) return;
    setIsSaving(true);
    setSaveError(null);
    setSavedSuccess(false);

    try {
      if (scheduled.enabled && (!scheduled.availableSlots.length || !scheduled.availableSlots.every(validDeliverySlot))) {
        setSaveError('Para activar la programación, agrega al menos una franja válida y revisa las existentes.');
        return;
      }
      const result = await saveStoreScheduledOrders(store.id, scheduled, version);
      if (result.success && result.version) {
        setVersion(result.version);
        setSavedSuccess(true);
        setTimeout(() => setSavedSuccess(false), 3000);
      } else {
        setVersion('');
        setSaveError(result.error || 'Error al persistir la configuración en el servidor.');
      }
    } catch (err: any) {
      setSaveError(err?.message || 'Error de conexión al guardar configuración.');
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) return <p role="status" className="p-4">Verificando la configuración…</p>;
  if (loadingError) return (
    <div role="alert" className="space-y-3 rounded-xl bg-amber-50 p-4 text-amber-900">
      <p>{loadingError}</p>
      <button type="button" onClick={retry} className="font-bold underline">Reintentar</button>
    </div>
  );
  return (
    <form onSubmit={handleSave} className="space-y-6">
      {!version && <div role="alert" className="rounded-xl bg-amber-50 p-4 text-amber-900">
        <p>El cambio no se confirmó. La vista puede estar desactualizada.</p>
        <button type="button" onClick={retry} className="font-bold underline">Recargar datos del servidor</button>
      </div>}
      <fieldset disabled={locked} className="min-w-0 space-y-6">
      {/* Encabezado */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#DEE7F2] dark:border-[#263653]">
        <div>
          <h2 className="text-lg font-bold text-[#14213D] dark:text-[#F8FAFC] flex items-center gap-2">
            <CalendarClock className="w-5 h-5 text-[#1769FF] dark:text-[#3B82F6]" />
            <span>Pedidos Programados y Reservas Anticipadas</span>
          </h2>
          <p className="text-xs text-[#52627A] dark:text-[#B8C6DA] mt-0.5">
            Permite a los clientes agendar entregas para fechas y horas futuras específicas
          </p>
        </div>

        <button
          type="submit"
          disabled={locked}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#1769FF] hover:bg-blue-700 dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold shadow-2xs transition cursor-pointer self-start sm:self-auto"
        >
          {isSaving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Guardando...</span>
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              <span>Guardar Configuración</span>
            </>
          )}
        </button>
      </div>



      {saveError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 dark:bg-[#2E141E] dark:border-[#F87171]/40 dark:text-[#F87171] text-xs flex items-center gap-2 animate-fadeIn">
          <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-600 dark:text-[#F87171]" />
          <span>{saveError}</span>
        </div>
      )}

      {savedSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 dark:bg-[#102A24] dark:border-[#34D399]/40 dark:text-[#34D399] text-xs flex items-center gap-2 animate-fadeIn">
          <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-600 dark:text-[#34D399]" />
          <span>Parámetros de pedidos programados actualizados correctamente en el servidor.</span>
        </div>
      )}

      {/* Activar / Desactivar Pedidos Programados */}
      <div className="p-3 sm:p-5 rounded-2xl bg-white dark:bg-[#101B32] border border-[#DEE7F2] dark:border-[#263653] space-y-4 shadow-2xs">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-bold text-[#14213D] dark:text-[#F8FAFC] uppercase tracking-wider">
              1. Habilitación de Pedidos a Futuro
            </h3>
            <p className="text-[11px] text-[#52627A] dark:text-[#B8C6DA] mt-0.5">
              Ideal para banquetes, pastelería, confección a medida o citas
            </p>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="enabledScheduled"
              checked={scheduled.enabled}
              onChange={(e) =>
                setScheduled({ ...scheduled, enabled: e.target.checked })
              }
              className="w-4 h-4 rounded text-[#1769FF] accent-[#1769FF] bg-white dark:bg-slate-800 border-[#DEE7F2] dark:border-slate-700 cursor-pointer"
            />
            <label
              htmlFor="enabledScheduled"
              className="text-xs font-bold text-[#14213D] dark:text-[#F8FAFC] cursor-pointer"
            >
              Habilitar Pedidos Programados
            </label>
          </div>
        </div>

        {scheduled.enabled && (
          <div className="pt-2 border-t border-[#DEE7F2] dark:border-[#263653] space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#52627A] dark:text-[#B8C6DA] mb-1.5 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-amber-500" />
                  <span>Anticipación Mínima Requerida (Horas)</span>
                </label>
                <input
                  type="number"
                  min="1"
                  max="72"
                  value={scheduled.minAdvanceHours}
                  onChange={(e) =>
                    setScheduled({ ...scheduled, minAdvanceHours: Number(e.target.value) })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs focus:outline-none focus:border-[#1769FF] transition shadow-2xs"
                  placeholder="Ej. 2"
                />
                <span className="text-[10px] text-[#52627A] dark:text-slate-400 mt-1 block">
                  El cliente no podrá programar con menos de estas horas de antelación.
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#52627A] dark:text-[#B8C6DA] mb-1.5 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#1769FF] dark:text-[#3B82F6]" />
                  <span>Plazo Máximo a Futuro (Días)</span>
                </label>
                <input
                  type="number"
                  min="1"
                  max="60"
                  value={scheduled.maxAdvanceDays}
                  onChange={(e) =>
                    setScheduled({ ...scheduled, maxAdvanceDays: Number(e.target.value) })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs focus:outline-none focus:border-[#1769FF] transition shadow-2xs"
                  placeholder="Ej. 7"
                />
                <span className="text-[10px] text-[#52627A] dark:text-slate-400 mt-1 block">
                  Ventana máxima hacia adelante para seleccionar fecha en el calendario.
                </span>
              </div>
            </div>

            {/* Franjas Horarias Permitidas */}
            <div className="space-y-2 pt-2">
              <label className="block text-xs font-medium text-[#52627A] dark:text-[#B8C6DA]">
                Franjas Horarias Disponibles para Entrega o Retiro
              </label>

              <div className="flex flex-wrap gap-2">
                {scheduled.availableSlots.map((slot, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-800 text-[#14213D] dark:text-slate-200 text-xs font-mono shadow-2xs"
                  >
                    <span>{slot}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveSlot(idx)}
                      className="text-[#94A3B8] hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 transition cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>

              <div className="flex items-center gap-2 max-w-sm pt-1">
                <input
                  type="text"
                  value={newSlotInput}
                  onChange={(e) => setNewSlotInput(e.target.value)}
                  placeholder="Ej. 17:00 - 18:00"
                  className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs focus:outline-none focus:border-[#1769FF] shadow-2xs"
                />
                <button
                  type="button"
                  onClick={handleAddSlot}
                  className="px-3.5 py-2 rounded-xl bg-[#1769FF] hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer transition shadow-2xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Añadir</span>
                </button>
              </div>
            </div>

            {/* Condiciones Especiales */}
            <div className="pt-2">
              <label className="block text-xs font-medium text-[#52627A] dark:text-[#B8C6DA] mb-1.5">
                Instrucciones o Condiciones Especiales para el Cliente
              </label>
              <textarea
                rows={2}
                value={scheduled.specialConditions}
                onChange={(e) =>
                  setScheduled({ ...scheduled, specialConditions: e.target.value })
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs focus:outline-none focus:border-[#1769FF] transition resize-none shadow-2xs"
                placeholder="Aclaraciones sobre anticipación, confirmación previa o penalidades..."
              />
            </div>
          </div>
        )}
      </div>
      </fieldset>
    </form>
  );
};
