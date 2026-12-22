import { checkoutPayments } from '../../lib/checkoutOptions';
import { whatsappNumber } from '../../lib/orderContact';
import React, { useState, useEffect, useRef } from 'react';
import {
  CreditCard,
  QrCode,
  Banknote,
  MessageCircle,
  Save,
  CheckCircle2,
  Lock,
  Building2,
  AlertCircle,
  ShieldCheck,
  Loader2,
  Upload,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Store, StorePaymentSettings } from '../../types';
import {
  getCachedStorePaymentSettings,
  readCheckoutSetting,
  saveStorePaymentSettings,
  uploadStorePaymentQr,
} from '../../lib/storeAdminService';

interface MiTiendaPagosProps {
  store: Store;
}

export const MiTiendaPagos: React.FC<MiTiendaPagosProps> = ({ store }) =>
  <SettingsEditor key={store.id} store={store} />;

const SettingsEditor: React.FC<MiTiendaPagosProps> = ({ store }) => {
  const [settings, setSettings] = useState<StorePaymentSettings>(() =>
    getCachedStorePaymentSettings(store.id)
  );
  const [profile, setProfile] = useState<{whatsapp?: string; phone?: string}>({});
  const contact = whatsappNumber(profile.whatsapp || profile.phone);
  const methods = checkoutPayments(settings);
  const [isLoading, setIsLoading] = useState(true);
  const [loadingError, setLoadingError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [isUploadingQr, setIsUploadingQr] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [qrSuccess, setQrSuccess] = useState<string | null>(null);
  const qrFileInputRef = useRef<HTMLInputElement>(null);

  const handleQrSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || locked) return;
    setSavedSuccess(false);

    setQrError(null);
    setQrSuccess(null);
    setIsUploadingQr(true);

    try {
      const result = await uploadStorePaymentQr(store.id, file);
      if (result.success && result.publicUrl) {
        const updatedSettings: StorePaymentSettings = {
          ...settings,
          qrImageUrl: result.publicUrl,
        };
        const saved = await saveStorePaymentSettings(store.id, updatedSettings, version);
        if (saved.success && saved.version) {
          setVersion(saved.version);
          setSettings(updatedSettings);
          setQrSuccess('Código QR guardado.');
        } else {
          setVersion('');
          setQrError(saved.error || 'No se pudo confirmar el QR.');
        }
      } else {
        setQrError(result.error || 'No se pudo subir la imagen del código QR.');
      }
    } catch (err: any) {
      setQrError(err?.message || 'Error inesperado al procesar la imagen del código QR.');
    } finally {
      setIsUploadingQr(false);
    }
  };

  const handleRemoveQr = async () => {
    if (locked || !settings.qrImageUrl) return;
    setSavedSuccess(false);
    setIsSaving(true);
    setQrError(null);
    setQrSuccess(null);

    const updatedSettings: StorePaymentSettings = {
      ...settings,
      qrImageUrl: null,
    };
    try {
      const saved = await saveStorePaymentSettings(store.id, updatedSettings, version);
      if (!saved.success || !saved.version) {
        setVersion('');
        setQrError(saved.error || 'No se pudo confirmar la eliminación.');
        return;
      }
      setVersion(saved.version);
      setSettings(updatedSettings);
      setQrSuccess('Código QR eliminado.');
    } finally {
      setIsSaving(false);
    }
  };

  const [version, setVersion] = useState('');
  const [reload, setReload] = useState(0);
  const locked = !version || isLoading || isSaving || isUploadingQr;
  const retry = () => {
    setVersion('');
    setIsLoading(true);
    setSaveError(null);
    setSavedSuccess(false);
    setQrError(null); setQrSuccess(null);
    setReload(v => v + 1);
  };
  useEffect(() => {
    let mounted = true;
    setLoadingError(null);
    readCheckoutSetting(store.id, 'payment_settings').then(({ value, version, contact }) => {
      if (!mounted) return;
      setProfile(contact);
      setSettings(value);
      setVersion(version);
    }).catch(() => {
      if (mounted) setLoadingError('No se pudo verificar la configuración. La edición está bloqueada hasta recuperar los datos.');
    }).finally(() => { if (mounted) setIsLoading(false); });
    return () => { mounted = false; };
  }, [store.id, reload]);


  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (locked) return;
    setQrSuccess(null);
    setQrError(null);

    setIsSaving(true);
    setSaveError(null);
    setSavedSuccess(false);

    try {
      const result = await saveStorePaymentSettings(store.id, settings, version);
      if (result.success && result.version) {
        setVersion(result.version);
        setSavedSuccess(true);
        setTimeout(() => setSavedSuccess(false), 3000);
      } else {
        setVersion('');
        setSaveError(result.error || 'Error al persistir la configuración de métodos de pago en Supabase.');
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
            <CreditCard className="w-5 h-5 text-[#1769FF] dark:text-[#3B82F6]" />
            <span>Métodos de Pago Aceptados</span>

          </h2>
          <p className="text-xs text-[#52627A] dark:text-[#B8C6DA] mt-0.5">
            Configura los métodos de pago que acepta tu comercio. Activa o desactiva individualmente cada opción.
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

      {savedSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 dark:bg-[#102A24] dark:border-[#34D399]/40 dark:text-[#34D399] text-xs flex items-center gap-2 animate-fadeIn">
          <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-600 dark:text-[#34D399]" />
          <span>Configuración de métodos de pago guardada exitosamente para {store.name}.</span>
        </div>
      )}

      {saveError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 dark:bg-[#2E141E] dark:border-[#F87171]/40 dark:text-[#F87171] text-xs flex items-center gap-2 animate-fadeIn">
          <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-600 dark:text-[#F87171]" />
          <span>{saveError}</span>
        </div>
      )}



      {/* Contacto de la tienda */}
      <div className="p-3 sm:p-5 rounded-2xl bg-emerald-50/70 border border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-500/40 space-y-3 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <MessageCircle className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-[#14213D] dark:text-white">WhatsApp de la tienda</h3>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/30">
                  <Lock className="w-2.5 h-2.5" />
              <span>{contact ? 'Disponible' : 'Sin número válido'}</span>
                </span>
              </div>
              <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80 mt-0.5">
                Contacto para coordinar pedidos y reservas
              </p>
            </div>
          </div>

          <div className="text-xs text-[#14213D] dark:text-slate-300 bg-white dark:bg-slate-900/80 px-3 py-2 rounded-xl border border-emerald-200 dark:border-emerald-500/20 shadow-2xs">
            <span className="text-[#52627A] dark:text-slate-400 text-[11px] block">Número de atención:</span>
            <span className="font-mono font-bold text-[#14213D] dark:text-white">
              {profile.whatsapp || profile.phone || 'Configura tu número en Mi Tienda > Contacto'}
            </span>
          </div>
        </div>

        <div className="pt-2 border-t border-emerald-200 dark:border-emerald-500/20 text-xs text-[#52627A] dark:text-slate-300 leading-relaxed flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <span>
            {contact ? 'El cliente podrá enviar el pedido al contacto del comercio.' : 'Sin un número válido, el cliente podrá copiar el resumen.'}
          </span>
        </div>
      </div>

      {/* MÉTODOS DE PAGO CONFIGURABLES */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#52627A] dark:text-slate-400">
            Métodos Configurables por el Comercio
          </h3>
          <span className="text-[11px] text-[#52627A] dark:text-slate-400">
            Activa o desactiva según la operativa de tu negocio
          </span>
        </div>

        {/* 1. QR SIMPLE */}
        <div className={`p-3 sm:p-5 rounded-2xl border transition shadow-2xs ${
          settings.qrSimple
            ? 'bg-white dark:bg-slate-900/90 border-[#1769FF]/50 dark:border-indigo-500/50'
            : 'bg-[#F8FAFC] dark:bg-slate-950/60 border-[#DEE7F2] dark:border-slate-800 opacity-80'
        }`}>
          <div className="flex items-start justify-between gap-2 sm:gap-4">
            <div className="min-w-0 flex items-start gap-2 sm:gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#EEF4FF] text-[#1769FF] dark:bg-indigo-500/10 dark:text-indigo-400 border border-[#DEE7F2] dark:border-indigo-500/20 flex items-center justify-center shrink-0">
                <QrCode className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-sm font-bold text-[#14213D] dark:text-white">Cobro con QR Simple</h4>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    settings.qrSimple
                      ? 'bg-[#EEF4FF] text-[#1769FF] border-[#DEE7F2] dark:bg-indigo-500/20 dark:text-indigo-300 dark:border-indigo-500/30'
                      : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400'
                  }`}>
                    {settings.qrSimple ? 'Habilitado' : 'Deshabilitado'}
                  </span>
                </div>
                <p className="text-xs text-[#52627A] dark:text-slate-400 leading-relaxed">
                  Permite a tus clientes pagar escaneando un código QR desde cualquier aplicación bancaria boliviana.
                </p>
              </div>
            </div>

            <label className="relative inline-flex min-h-11 items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={settings.qrSimple}
                onChange={(e) => setSettings({ ...settings, qrSimple: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-200 dark:bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-1/2 after:-translate-y-1/2 after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#1769FF] dark:peer-checked:bg-indigo-600"></div>
            </label>
          </div>
        </div>

        {/* 2. TRANSFERENCIA BANCARIA */}
        <div className={`p-3 sm:p-5 rounded-2xl border transition space-y-3 shadow-2xs ${
          settings.bankTransfer
            ? 'bg-white dark:bg-slate-900/90 border-cyan-500/40 dark:border-cyan-500/50'
            : 'bg-[#F8FAFC] dark:bg-slate-950/60 border-[#DEE7F2] dark:border-slate-800 opacity-80'
        }`}>
          <div className="flex items-start justify-between gap-2 sm:gap-4">
            <div className="min-w-0 flex items-start gap-2 sm:gap-3">
              <div className="w-10 h-10 rounded-xl bg-cyan-50 text-cyan-600 dark:bg-cyan-500/10 dark:text-cyan-400 border border-cyan-200 dark:border-cyan-500/20 flex items-center justify-center shrink-0">
                <Building2 className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-sm font-bold text-[#14213D] dark:text-white">Transferencia Bancaria</h4>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    settings.bankTransfer
                      ? 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-500/20 dark:text-cyan-300 dark:border-cyan-500/30'
                      : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400'
                  }`}>
                    {settings.bankTransfer ? 'Habilitado' : 'Deshabilitado'}
                  </span>
                </div>
                <p className="text-xs text-[#52627A] dark:text-slate-400 leading-relaxed">
                  Permite a tus clientes pagar mediante transferencia interbancaria directa. (Sin pasarelas automáticas ni cobro de comisiones).
                </p>
              </div>
            </div>

            <label className="relative inline-flex min-h-11 items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={settings.bankTransfer}
                onChange={(e) => setSettings({ ...settings, bankTransfer: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-200 dark:bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-1/2 after:-translate-y-1/2 after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-cyan-600"></div>
            </label>
          </div>

          {settings.bankTransfer && (
            <div className="pt-3 border-t border-[#DEE7F2] dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-[#52627A] dark:text-slate-400 mb-1">Banco (opcional)</label>
                <input
                  type="text"
                  value={settings.bankDetails?.bankName || ''}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      bankDetails: {
                        ...(settings.bankDetails || {}),
                        bankName: e.target.value,
                      },
                    })
                  }
                  placeholder="Ej: Banco BNB, BCP..."
                  className="w-full px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs focus:outline-none focus:border-cyan-500 shadow-2xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#52627A] dark:text-slate-400 mb-1">Nº de Cuenta (opcional)</label>
                <input
                  type="text"
                  value={settings.bankDetails?.accountNumber || ''}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      bankDetails: {
                        ...(settings.bankDetails || {}),
                        accountNumber: e.target.value,
                      },
                    })
                  }
                  placeholder="Ej: 150-1234567-0-1"
                  className="w-full px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs font-mono focus:outline-none focus:border-cyan-500 shadow-2xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#52627A] dark:text-slate-400 mb-1">Titular (opcional)</label>
                <input
                  type="text"
                  value={settings.bankDetails?.accountHolder || ''}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      bankDetails: {
                        ...(settings.bankDetails || {}),
                        accountHolder: e.target.value,
                      },
                    })
                  }
                  placeholder="Ej: Nombre de la Empresa o Persona"
                  className="w-full px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs focus:outline-none focus:border-cyan-500 shadow-2xs"
                />
              </div>
            </div>
          )}
        </div>

        {/* 3. EFECTIVO CONTRAENTREGA */}
        <div className={`p-3 sm:p-5 rounded-2xl border transition shadow-2xs ${
          settings.cashOnDelivery
            ? 'bg-white dark:bg-slate-900/90 border-emerald-500/40 dark:border-emerald-500/50'
            : 'bg-[#F8FAFC] dark:bg-slate-950/60 border-[#DEE7F2] dark:border-slate-800 opacity-80'
        }`}>
          <div className="flex items-start justify-between gap-2 sm:gap-4">
            <div className="min-w-0 flex items-start gap-2 sm:gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20 flex items-center justify-center shrink-0">
                <Banknote className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-sm font-bold text-[#14213D] dark:text-white">Efectivo Contraentrega</h4>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    settings.cashOnDelivery
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/30'
                      : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400'
                  }`}>
                    {settings.cashOnDelivery ? 'Habilitado' : 'Deshabilitado (Por Defecto)'}
                  </span>
                </div>
                <p className="text-xs text-[#52627A] dark:text-slate-400 leading-relaxed">
                  El cliente paga en efectivo cuando el pedido es entregado a domicilio o retirado en el local.
                </p>
                <div className="pt-1 flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300/90">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>No aparece automáticamente en el checkout; solo estará disponible para tus clientes si activas este interruptor.</span>
                </div>
              </div>
            </div>

            <label className="relative inline-flex min-h-11 items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={settings.cashOnDelivery}
                onChange={(e) => setSettings({ ...settings, cashOnDelivery: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-200 dark:bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-1/2 after:-translate-y-1/2 after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
            </label>
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* SECCIÓN DEDICADA: CÓDIGO QR PARA PAGOS (MÓDULO 1) */}
      {/* ------------------------------------------------------------------ */}
      <div className="p-3 sm:p-6 rounded-2xl bg-white dark:bg-slate-900/90 border border-[#DEE7F2] dark:border-slate-800 shadow-2xs space-y-4">
        {/* Encabezado del apartado */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#DEE7F2] dark:border-slate-800">
          <div className="min-w-0 flex items-start gap-2 sm:gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EEF4FF] text-[#1769FF] dark:bg-indigo-500/10 dark:text-indigo-400 border border-[#DEE7F2] dark:border-indigo-500/20 flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-[#14213D] dark:text-white">
                  Código QR para pagos
                </h3>
                {settings.qrImageUrl ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/30">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>QR Registrado</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700">
                    <span>Sin QR registrado</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-[#52627A] dark:text-slate-400 mt-0.5">
                Sube el código QR de tu negocio para que tus clientes puedan utilizarlo al pagar sus pedidos.
              </p>
            </div>
          </div>

          {/* Input oculto para subir archivo */}
          <input
            type="file"
            ref={qrFileInputRef}
            onChange={handleQrSelect}
            accept="image/png,image/jpeg,image/jpg,image/webp,image/svg+xml"
            className="hidden"
            aria-label="Seleccionar imagen de código QR de cobro"
          />
        </div>

        {/* Mensajes de feedback específicos del QR */}
        {qrSuccess && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 dark:bg-[#102A24] dark:border-[#34D399]/40 dark:text-[#34D399] text-xs flex items-center gap-2 animate-fadeIn">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-600 dark:text-[#34D399]" />
            <span>{qrSuccess}</span>
          </div>
        )}

        {qrError && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 dark:bg-[#2E141E] dark:border-[#F87171]/40 dark:text-[#F87171] text-xs flex items-center gap-2 animate-fadeIn">
            <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-600 dark:text-[#F87171]" />
            <span>{qrError}</span>
          </div>
        )}

        {/* ESTADO 1: SIN QR REGISTRADO */}
        {!settings.qrImageUrl ? (
          <div className="p-6 sm:p-8 rounded-xl border-2 border-dashed border-[#DEE7F2] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/40 text-center flex flex-col items-center justify-center space-y-3 transition">
            <div className="w-14 h-14 rounded-2xl bg-[#EEF4FF] dark:bg-indigo-500/10 text-[#1769FF] dark:text-indigo-400 flex items-center justify-center border border-[#DEE7F2] dark:border-indigo-500/20 shadow-2xs">
              <QrCode className="w-7 h-7" />
            </div>

            <div className="space-y-1 max-w-sm">
              <p className="text-xs font-bold text-[#14213D] dark:text-white">
                Todavía no tienes un código QR registrado
              </p>
              <p className="text-[11px] text-[#52627A] dark:text-slate-400 leading-relaxed">
                Selecciona la imagen de tu código QR de cobro bancario o billetera móvil (BNB, BCP, Banco Unión, Yape, etc.).
              </p>
            </div>

            <button
              type="button"
              disabled={isUploadingQr}
              onClick={() => qrFileInputRef.current?.click()}
              className="mt-2 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#1769FF] hover:bg-blue-700 dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] text-white text-xs font-semibold shadow-2xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isUploadingQr ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Subiendo código QR...</span>
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  <span>Subir código QR</span>
                </>
              )}
            </button>
          </div>
        ) : (
          /* ESTADO 2: CON QR REGISTRADO */
          <div className="p-4 sm:p-5 rounded-xl bg-[#F8FAFC] dark:bg-slate-950/40 border border-[#DEE7F2] dark:border-slate-800 flex flex-col md:flex-row items-center md:items-start gap-5">
            {/* Contenedor del código QR: Siempre fondo blanco interior para máximo contraste y legibilidad al escanear */}
            <div className="shrink-0 bg-white p-3 sm:p-4 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col items-center justify-center">
              <img
                src={settings.qrImageUrl}
                alt={`Código QR de cobro de ${store.name}`}
                className="w-44 h-44 sm:w-52 sm:h-52 object-contain block select-none"
              />
              <span className="text-[10px] font-mono text-slate-400 mt-2 tracking-wide uppercase">
                QR Oficial • {store.name}
              </span>
            </div>

            {/* Información y acciones */}
            <div className="flex-1 space-y-3 text-center md:text-left w-full">
              <div>
                <h4 className="text-xs font-bold text-[#14213D] dark:text-white flex items-center justify-center md:justify-start gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Código QR registrado para {store.name}</span>
                </h4>
                <p className="text-xs text-[#52627A] dark:text-slate-400 mt-1 leading-relaxed">
                  Este código QR se encuentra registrado y asociado exclusivamente a tu comercio.
                  Permanecerá disponible cada vez que ingreses a este panel.
                </p>
              </div>

              <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-800 text-[11px] text-[#52627A] dark:text-slate-400 space-y-1">
                <p className="font-semibold text-[#14213D] dark:text-slate-200">
                  ¿Necesitas cambiar tu código QR?
                </p>
                <p>
                  Si cambiaste de cuenta bancaria o necesitas renovar el código, pulsa el botón a continuación para seleccionar la nueva imagen. El QR anterior se sustituirá únicamente si la actualización es exitosa.
                </p>
              </div>

              {/* Botones de acción */}
              <div className="pt-1 flex flex-wrap items-center justify-center md:justify-start gap-2.5">
                <button
                  type="button"
                  disabled={isUploadingQr}
                  onClick={() => qrFileInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1769FF] hover:bg-blue-700 dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] text-white text-xs font-semibold shadow-2xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isUploadingQr ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Actualizando código QR...</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Actualizar código QR</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isUploadingQr}
                  onClick={handleRemoveQr}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 dark:bg-slate-800 dark:hover:bg-rose-950/40 dark:text-slate-300 dark:hover:text-rose-400 text-xs font-medium border border-slate-200 dark:border-slate-700 transition cursor-pointer disabled:opacity-50"
                  title="Eliminar este código QR de cobro"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Eliminar QR</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Resumen de configuración para el checkout */}
      <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-950/70 border border-[#DEE7F2] dark:border-slate-800 text-xs text-[#52627A] dark:text-slate-300 space-y-2 shadow-2xs">
        <h4 className="font-bold text-[#14213D] dark:text-slate-200">Vista previa al guardar</h4>
        <ul className="list-disc list-inside space-y-1 text-[#52627A] dark:text-slate-400">
          <li>
            Tus clientes solo podrán seleccionar en el checkout los métodos que tengas habilitados (
            <span className="font-semibold text-[#14213D] dark:text-slate-200">
              {[
                methods.includes('qr') && 'QR Simple',
                methods.includes('transferencia') && 'Transferencia',
                methods.includes('contra_entrega') && 'Efectivo contra entrega',
              ].filter(Boolean).join(', ') || 'Pago a coordinar con el comercio'}
            </span>
            ).
          </li>
          <li>
            {contact ? 'El cliente podrá compartir el resumen por WhatsApp.' : 'El resumen se podrá copiar sin WhatsApp.'}
          </li>
          <li>
            Esta configuración es completamente <strong className="text-[#14213D] dark:text-white">independiente y aislada</strong> para <strong className="text-[#14213D] dark:text-white">{store.name}</strong>.
          </li>
        </ul>
      </div>
      </fieldset>
    </form>
  );
};
