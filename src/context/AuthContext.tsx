import React, { createContext, useContext, useEffect, useState } from 'react';
import { supabase,passwordRecovery } from '../lib/supabase';
import {PASSWORD_RECOVERY_REDIRECT,type RecoveryStatus} from '../lib/passwordRecovery';
import { AuthenticatedUser, MaxinegoProfile } from '../types';
import { resolveUserProfile, selectStore } from '../lib/multiTenantService';

const SESSION_STORAGE_KEY = 'centralbo_auth_session';

interface AuthContextType {
  user: AuthenticatedUser | null;
  profile: MaxinegoProfile;
  isLoading: boolean;
  error: string | null;
  isPasswordRecovery: boolean;
  recoveryStatus: RecoveryStatus;
  setIsPasswordRecovery: (isRecovery: boolean) => void;
  signInWithPassword: (
    email: string,
    password: string
  ) => Promise<{ success: boolean; error?: string; user?: AuthenticatedUser }>;
  updatePassword: (
    newPassword: string, recoveryOnly?: boolean
  ) => Promise<{ success: boolean; error?: string }>;
  cancelPasswordRecovery: () => Promise<void>;
  resetPasswordForEmail: (
    email: string
  ) => Promise<{ success: boolean; error?: string }>;
  switchDemoProfile: (type: 'superadmin' | 'adminRoma' | 'adminMilano' | 'adminZenit' | 'adminLosAndes' | 'public') => void;
  signOut: () => Promise<void>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [recoveryStatus,setRecoveryStatus]=useState<RecoveryStatus>(passwordRecovery.getStatus);
  const isPasswordRecovery=recoveryStatus==='verified';
  useEffect(()=>{const unsub=passwordRecovery.subscribe(()=>setRecoveryStatus(passwordRecovery.getStatus()));setRecoveryStatus(passwordRecovery.getStatus());return unsub},[]);
  const setIsPasswordRecovery=(value:boolean)=>{if(!value)passwordRecovery.clear()};


  // Inicialización de sesión
  useEffect(() => {
    let mounted = true;
    let version = 0;
    let verifiedAccountId: string | null = null;
    let pending: ReturnType<typeof setTimeout> | undefined;

    async function initSession() {
      setIsLoading(true);

      try {
        // Limpieza de cualquier residuo de sesión local previa
        try {
          localStorage.removeItem(SESSION_STORAGE_KEY);
        } catch {}

        // Verificar sesión activa legítima exclusivamente desde Supabase Auth
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) {
          console.warn('[CentralBo Auth] Error al obtener sesión Supabase:', sessionError.message);
        }

        if (!mounted || version !== 0) return;
        if (data?.session?.user) {
          const resolved = await resolveUserProfile(
            data.session.user.id,
            data.session.user.email || ''
          );
          if (mounted && version === 0) {
            verifiedAccountId = resolved.id;
            setUser(resolved);
          }
        } else if (mounted) {
          setUser(null);
        }
      } catch (err: unknown) {
        console.error('[CentralBo Auth] Excepción al inicializar sesión:', err);
        if (mounted && version === 0) {
          setUser(null);
        }
      } finally {
        if (mounted && version === 0) {
          setIsLoading(false);
        }
      }
    }

    initSession();

    // 2. Suscripción a cambios en Supabase Auth (incluyendo PASSWORD_RECOVERY)
    const { data: authListener } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!mounted || !['PASSWORD_RECOVERY', 'SIGNED_IN', 'SIGNED_OUT'].includes(event)) return;
        const current = ++version;
        clearTimeout(pending);
        if (event === 'SIGNED_OUT' || !session?.user) {
          verifiedAccountId = null;
          setUser(null);
          setIsLoading(false);
          passwordRecovery.clear();
          try { localStorage.removeItem(SESSION_STORAGE_KEY); } catch {}
          return;
        }
        const { id, email } = session.user;
        // Supabase can confirm a session again on focus. Recheck the role and
        // memberships, but do not unmount the panel for the same verified user.
        const sameVerifiedAccount = event === 'SIGNED_IN' && id === verifiedAccountId;
        if (!sameVerifiedAccount) {
          verifiedAccountId = null;
          setIsLoading(true);
        }
        // Consultar los vínculos fuera de la notificación de Auth.
        pending = setTimeout(async () => {
          try {
            const resolved = await resolveUserProfile(id, email || '');
            if (!mounted || version !== current) return;
            verifiedAccountId = resolved.id;
            setUser(resolved);
          } catch {
            if (!mounted || version !== current) return;
            verifiedAccountId = null;
            setUser(null);
          } finally {
            if (mounted && version === current) setIsLoading(false);
          }
        }, 0);
      }
    );

    return () => {
      mounted = false;
      clearTimeout(pending);
      authListener.subscription.unsubscribe();
    };
  }, []);

  // Iniciar sesión con email y contraseña mediante Supabase Auth
  const signInWithPassword = async (email: string, password: string) => {
    passwordRecovery.clear();
    setIsLoading(true);
    setError(null);

    try {
      const cleanEmail = email.trim();

      // Autenticación legítima y obligatoria mediante Supabase Auth
      // Las credenciales locales en localStorage no pueden otorgar acceso administrativo
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (authError) {
        setError(authError.message);
        setIsLoading(false);
        return { success: false, error: authError.message };
      }

      if (data?.user) {
        const resolved = await resolveUserProfile(data.user.id, data.user.email || '');
        const session = await supabase.auth.getSession();
        if (session.data.session?.user.id !== data.user.id) {
          setIsLoading(false);
          return { success: false, error: 'La sesión cambió. Vuelve a iniciar sesión.' };
        }
        setUser(resolved);
        try {
          localStorage.removeItem(SESSION_STORAGE_KEY);
        } catch {}
        setIsLoading(false);
        return { success: true, user: resolved };
      }

      return { success: false, error: 'No se pudo obtener la identidad del usuario' };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error inesperado de autenticación';
      setError(message);
      setIsLoading(false);
      return { success: false, error: message };
    }
  };

  // Actualizar contraseña del usuario autenticado mediante Supabase Auth
  const updatePassword = async (
    newPassword: string, recoveryOnly=false
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      if(recoveryOnly){const {data,error}=await supabase.auth.getSession(); if(error||!passwordRecovery.isVerifiedFor(data.session))return {success:false,error:'El enlace de recuperación no es válido. Solicita uno nuevo.'};}
      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (updateError) {
        return { success: false, error: updateError.message };
      }

      passwordRecovery.clear();
      return { success: true };
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Error inesperado al actualizar la contraseña';
      return { success: false, error: message };
    }
  };

  // Solicitar enlace de recuperación de contraseña por correo mediante Supabase Auth
  const resetPasswordForEmail = async (
    email: string
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const cleanEmail = email.trim().toLowerCase();
      const redirectTo=PASSWORD_RECOVERY_REDIRECT;

      const { error: resetError } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo,
      });

      if (resetError) {
        return { success: false, error: resetError.message };
      }

      return { success: true };
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Error inesperado al solicitar restablecimiento';
      return { success: false, error: message };
    }
  };

  const cancelPasswordRecovery=async()=>{
    const {data}=await supabase.auth.getSession();
    if(passwordRecovery.isVerifiedFor(data.session))await supabase.auth.signOut({scope:'local'});
    passwordRecovery.clear();
    if(typeof window!=='undefined')window.history.replaceState(null,'','/login');
  };

  // Selector rápido de perfiles (solo permite limpiar sesión o cerrar acceso; no inyecta identidades ficticias)
  const switchDemoProfile = (
    type: 'superadmin' | 'adminRoma' | 'adminMilano' | 'adminZenit' | 'adminLosAndes' | 'public'
  ) => {
    setError(null);
    if (type === 'public') {
      setUser(null);
      try {
        localStorage.removeItem(SESSION_STORAGE_KEY);
      } catch {}
    }
  };

  // Cerrar sesión
  const signOut = async () => {
    setIsLoading(true);
    try {
      await supabase.auth.signOut();
    } catch (e) {
      console.warn('[CentralBo Auth] Advertencia durante signOut:', e);
    } finally {
      setUser(null);
      try {
        localStorage.removeItem(SESSION_STORAGE_KEY);
      } catch {}
      setIsLoading(false);
    }
  };

  const profile: MaxinegoProfile = user ? user.profile : 'public_client';

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        isLoading,
        error,
        isPasswordRecovery,
        recoveryStatus,
        setIsPasswordRecovery,
        cancelPasswordRecovery,
        signInWithPassword,
        updatePassword,
        resetPasswordForEmail,
        switchDemoProfile,
        signOut,
        clearError: () => setError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth debe ser utilizado dentro de un AuthProvider');
  }
  return context;
}

/** Solo el panel seleccionado recibe el rol y la tienda de este vínculo. */
export const StoreSession: React.FC<{
  tenantId: string; children: React.ReactNode; denied: React.ReactNode;
}> = ({ tenantId, children, denied }) => {
  const auth = useAuth();
  const user = auth.user;
  const [verified, setVerified] = useState<AuthenticatedUser | null>();
  useEffect(() => {
    let active = true;
    if (user) {
      resolveUserProfile(user.id, user.email).then(fresh => {
        if (active) setVerified(selectStore(fresh, tenantId));
      });
    }
    return () => { active = false; };
  }, [user, tenantId]);
  if (verified === undefined) return <p role="status" className="p-8 text-center">Verificando acceso a la tienda…</p>;
  if (!verified || verified.id !== user?.id || verified.tenantId !== tenantId) return <>{denied}</>;
  return <AuthContext.Provider value={{ ...auth, user: verified }}>{children}</AuthContext.Provider>;
};
