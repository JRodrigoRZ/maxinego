import { whatsappNumber } from '../../lib/orderContact';
import React, { useState, useEffect, useRef } from 'react';
import {
  Share2,
  MessageCircle,
  Instagram,
  Facebook,
  Video,
  Youtube,
  ExternalLink,
  CheckCircle2,
  Save,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { Store, StoreProfileSettings } from '../../types';
import {
  getStoreProfile,
  fetchEditableStoreProfile,
  saveStoreProfile,
} from '../../lib/storeAdminService';

interface MiTiendaContactoProps {
  store: Store;
}

export const MiTiendaContacto: React.FC<MiTiendaContactoProps> = ({ store }) => {
  // 1. Carga inicial rápida desde caché local existente
  const [profile, setProfile] = useState<StoreProfileSettings>(() =>
    getStoreProfile(store.id)
  );

  // Referencia para resguardar la base canónica completa de Supabase
  const remoteProfileRef = useRef<StoreProfileSettings | null>(null);
  const saveLock = useRef(false);

  // Estados de interfaz
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [savedSuccess, setSavedSuccess] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loadingError, setLoadingError] = useState<string | null>(null);

  // 2. Consulta asíncrona a Supabase para sincronizar con la fuente canónica
  useEffect(() => {
    let mounted = true;
    setIsLoading(true);
    setLoadingError(null);

    remoteProfileRef.current = null;
    fetchEditableStoreProfile(store.id)
      .then((remoteProfile) => {
        if (mounted && remoteProfile) {
          remoteProfileRef.current = remoteProfile;
          setProfile(remoteProfile);
        }
      })
      .catch((err) => {
        console.warn('[MiTiendaContacto] Error al sincronizar con Supabase:', err);
        if (mounted) {
          setLoadingError('No se pudo verificar el contacto. La información local es solo una referencia; no se puede guardar hasta recuperar la conexión.');
        }
      })
      .finally(() => {
        if (mounted) {
          setIsLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [store.id]);

  // 3. Guardado seguro asíncrono con protección contra sobrescritura
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remoteProfileRef.current || saveLock.current) return;
    saveLock.current = true;

    setIsSaving(true);
    setSavedSuccess(false);
    setSaveError(null);

    try {
      const result = await saveStoreProfile(store.id, profile, remoteProfileRef.current,
        ['phone','whatsapp','email','instagram','facebook','tiktok','youtube']);
      if (result.success) {
        setProfile(result.profile);
        remoteProfileRef.current = result.profile;
        setSavedSuccess(true);
        setTimeout(() => setSavedSuccess(false), 4000);
      } else {
        setSaveError(result.error || 'No se pudieron guardar los canales de contacto en Supabase.');
      }
    } catch (err: any) {
      setSaveError(err?.message || 'Error inesperado al guardar canales de contacto.');
    } finally {
      saveLock.current = false;
      setIsSaving(false);
    }
  };

  const openTestLink = (url: string | undefined, type: 'whatsapp' | 'instagram' | 'facebook' | 'tiktok' | 'youtube') => {
    if (!url) return;
    let finalUrl = url;
    if (type === 'whatsapp') {
      const cleanNumber = whatsappNumber(url);
      if (!cleanNumber) {
        setSaveError('Revisa el número de WhatsApp antes de probar el enlace.');
        return;
      }
      finalUrl = `https://wa.me/${cleanNumber}`;
    } else if (type === 'instagram') {
      const handle = url.replace('@', '').trim();
      finalUrl = url.startsWith('http') ? url : `https://instagram.com/${handle}`;
    } else if (type === 'tiktok') {
      const handle = url.replace('@', '').trim();
      finalUrl = url.startsWith('http') ? url : `https://tiktok.com/@${handle}`;
    } else if (!url.startsWith('http')) {
      finalUrl = `https://${url}`;
    }
    window.open(finalUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      {loadingError && <div role="alert" className="rounded-xl border border-amber-400 p-3 text-sm">
        {loadingError} <button type="button" className="underline" onClick={() => window.location.reload()}>Volver a cargar</button>
      </div>}
      {saveError?.includes('otro dispositivo') && <div role="alert" className="rounded-xl border border-amber-400 p-3 text-sm">
        Hay cambios de otra sesión. <button type="button" className="underline" onClick={() => window.location.reload()}>Recargar datos (descarta cambios sin guardar)</button>
      </div>}
      <fieldset disabled={isLoading || !!loadingError || isSaving} aria-busy={isLoading || isSaving} className="min-w-0 space-y-6">
      {/* Encabezado */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#DEE7F2] dark:border-[#263653]">
        <div>
          <h2 className="text-lg font-bold text-[#14213D] dark:text-[#F8FAFC] flex items-center gap-2">
            <Share2 className="w-5 h-5 text-[#1769FF] dark:text-[#3B82F6]" />
            <span>Contacto y redes</span>
            {isLoading && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EEF4FF] text-[10px] text-[#1769FF] font-normal border border-[#DEE7F2] dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700">
                <Loader2 className="w-3 h-3 animate-spin text-[#1769FF] dark:text-indigo-400" />
                <span>Sincronizando...</span>
              </span>
            )}
          </h2>
          <p className="text-xs text-[#52627A] dark:text-[#B8C6DA] mt-0.5">
            Gestioná todos los datos de contacto público y comprobá los enlaces.
          </p>
        </div>

        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#1769FF] hover:bg-blue-700 dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold shadow-2xs transition cursor-pointer self-start sm:self-auto"
        >
          {isSaving ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Save className="w-4 h-4" />
          )}
          <span>{isSaving ? 'Guardando...' : 'Guardar Canales'}</span>
        </button>
      </div>

      {savedSuccess && (
        <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 dark:bg-[#102A24] dark:border-[#34D399]/40 dark:text-[#34D399] text-xs flex items-center gap-2 animate-fadeIn">
          <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-600 dark:text-[#34D399]" />
          <span>Canales de contacto actualizados correctamente en Supabase.</span>
        </div>
      )}

      {saveError && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 dark:bg-[#2E141E] dark:border-[#F87171]/40 dark:text-[#F87171] text-xs flex items-center gap-2 animate-fadeIn">
          <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-600 dark:text-[#F87171]" />
          <span>{saveError}</span>
        </div>
      )}

      {/* WhatsApp (Canal Crítico de Ventas en Bolivia) */}
      <div className="p-3 sm:p-5 rounded-2xl bg-emerald-50/70 border border-emerald-200 dark:bg-slate-950/60 dark:border-emerald-500/30 space-y-4 shadow-2xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400 flex items-center justify-center">
              <MessageCircle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#14213D] dark:text-white">Datos de contacto público</h3>
              <p className="text-[11px] text-[#52627A] dark:text-slate-400">WhatsApp, teléfono y correo que verán tus clientes.</p>
            </div>
          </div>

          {profile.whatsapp && (
            <button
              type="button"
              onClick={() => openTestLink(profile.whatsapp, 'whatsapp')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 text-white dark:bg-emerald-600/20 dark:text-emerald-300 border border-emerald-600 dark:border-emerald-500/40 hover:bg-emerald-700 dark:hover:bg-emerald-600/30 text-xs font-semibold transition cursor-pointer shadow-2xs"
            >
              <span>Abrir WhatsApp</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div>
            <label className="block text-xs font-medium text-[#52627A] dark:text-slate-300 mb-1.5">
              Número con código de país
            </label>
            <input
              type="tel"
              value={profile.whatsapp || ''}
              onChange={(e) => setProfile({ ...profile, whatsapp: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-slate-700 text-[#14213D] dark:text-white text-xs font-mono focus:outline-none focus:border-emerald-500 transition shadow-2xs"
              placeholder="+591 71023456"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#52627A] dark:text-slate-300 mb-1.5">
              Teléfono fijo o móvil
            </label>
            <input
              type="tel"
              value={profile.phone || ''}
              onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs font-mono focus:outline-none focus:border-[#1769FF] transition shadow-2xs"
              placeholder="+591 2 2789012"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="store-public-email" className="block text-xs font-medium text-[#52627A] dark:text-slate-300 mb-1.5">Correo electrónico público</label>
            <input id="store-public-email" type="email" value={profile.email || ''}
              onChange={e=>setProfile({...profile,email:e.target.value})}
              className="w-full min-h-11 px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-sm focus:outline-none focus:border-blue-500"
              placeholder="contacto@mitienda.bo" />
          </div>
        </div>
      </div>

      {/* Redes Sociales Principales */}
      <div className="p-3 sm:p-5 rounded-2xl bg-white dark:bg-slate-950/60 border border-[#DEE7F2] dark:border-slate-800 space-y-4 shadow-2xs">
        <h3 className="text-xs font-bold text-[#14213D] dark:text-slate-300 uppercase tracking-wider">
          Redes Sociales Oficiales
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Instagram */}
          <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-800 space-y-2 shadow-2xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Instagram className="w-4 h-4 text-pink-600 dark:text-pink-400" />
                <span className="text-xs font-bold text-[#14213D] dark:text-white">Instagram</span>
              </div>
              {profile.socials?.instagram && (
                <button
                  type="button"
                  onClick={() => openTestLink(profile.socials.instagram, 'instagram')}
                  className="text-pink-600 dark:text-pink-400 hover:text-pink-700 dark:hover:text-pink-300 text-xs font-semibold inline-flex min-h-10 items-center gap-1 cursor-pointer"
                >
                  <span>Abrir</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              )}
            </div>
            <input
              type="text"
              value={profile.socials?.instagram || ''}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  socials: { ...(profile.socials || {}), instagram: e.target.value },
                })
              }
              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs focus:outline-none focus:border-pink-500 shadow-2xs"
              placeholder="@usuario_instagram"
            />
          </div>

          {/* Facebook */}
          <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-800 space-y-2 shadow-2xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Facebook className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span className="text-xs font-bold text-[#14213D] dark:text-white">Facebook</span>
              </div>
              {profile.socials?.facebook && (
                <button
                  type="button"
                  onClick={() => openTestLink(profile.socials.facebook, 'facebook')}
                  className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 text-xs font-semibold inline-flex min-h-10 items-center gap-1 cursor-pointer"
                >
                  <span>Abrir</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              )}
            </div>
            <input
              type="text"
              value={profile.socials?.facebook || ''}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  socials: { ...(profile.socials || {}), facebook: e.target.value },
                })
              }
              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs focus:outline-none focus:border-blue-500 shadow-2xs"
              placeholder="NombrePaginaFacebook"
            />
          </div>

          {/* TikTok */}
          <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-800 space-y-2 shadow-2xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Video className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                <span className="text-xs font-bold text-[#14213D] dark:text-white">TikTok</span>
              </div>
              {profile.socials?.tiktok && (
                <button
                  type="button"
                  onClick={() => openTestLink(profile.socials.tiktok, 'tiktok')}
                  className="text-cyan-600 dark:text-cyan-400 hover:text-cyan-700 dark:hover:text-cyan-300 text-xs font-semibold inline-flex min-h-10 items-center gap-1 cursor-pointer"
                >
                  <span>Abrir</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              )}
            </div>
            <input
              type="text"
              value={profile.socials?.tiktok || ''}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  socials: { ...(profile.socials || {}), tiktok: e.target.value },
                })
              }
              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs focus:outline-none focus:border-cyan-500 shadow-2xs"
              placeholder="@usuario_tiktok"
            />
          </div>

          {/* YouTube */}
          <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-800 space-y-2 shadow-2xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Youtube className="w-4 h-4 text-rose-600 dark:text-rose-500" />
                <span className="text-xs font-bold text-[#14213D] dark:text-white">Canal de YouTube</span>
              </div>
              {profile.socials?.youtube && (
                <button
                  type="button"
                  onClick={() => openTestLink(profile.socials.youtube, 'youtube')}
                  className="text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 text-xs font-semibold inline-flex min-h-10 items-center gap-1 cursor-pointer"
                >
                  <span>Abrir</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              )}
            </div>
            <input
              type="text"
              value={profile.socials?.youtube || ''}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  socials: { ...(profile.socials || {}), youtube: e.target.value },
                })
              }
              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs focus:outline-none focus:border-rose-500 shadow-2xs"
              placeholder="https://youtube.com/@micanal"
            />
          </div>
        </div>
      </div>
      </fieldset>
    </form>
  );
};
