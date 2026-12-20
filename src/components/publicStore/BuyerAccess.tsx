import React, { useState } from 'react';
import { LogIn, UserRound } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';

type Mode = 'closed' | 'login' | 'register' | 'reset';

export function BuyerAccess({ onEditing, history = false, disabled = false }: {
  onEditing?: (open: boolean) => void; history?: boolean; disabled?: boolean;
}) {
  const { user, isLoading, signInWithPassword, resetPasswordForEmail } = useAuth();
  const [mode, setMode] = useState<Mode>('closed');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  function change(next: Mode) {
    setMode(next);
    onEditing?.(next !== 'closed');
    setMessage('');
    setError('');
    setPassword('');
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || disabled || isLoading) return;
    const address = email.trim();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (mode === 'register') {
        const { data, error } = await supabase.auth.signUp({
          email: address, password, options: { emailRedirectTo: window.location.origin + window.location.pathname },
        });
        if (error) {
          setError('No se pudo completar el registro. Revisa tus datos o intenta iniciar sesión si ya tienes una cuenta.');
          return;
        }
        change(data.session ? 'closed' : 'login');
        if (!data.session) setMessage('Revisa tu correo para confirmar la cuenta y luego inicia sesión. Si ya tienes cuenta, usa tu contraseña.');
      } else if (mode === 'reset') {
        const result = await resetPasswordForEmail(address);
        if (!result.success) throw new Error();
        change('login');
        setMessage('Si la cuenta existe, recibirás un enlace para cambiar tu contraseña.');
      } else {
        const result = await signInWithPassword(address, password);
        if (!result.success) {
          setError('No se pudo iniciar sesión. Revisa tus datos y confirma tu correo si se te solicitó.');
          return;
        }
        change('closed');
      }
    } catch {
      setError('No se pudo conectar con tu cuenta. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  const link = 'rounded py-1 font-semibold underline underline-offset-2 disabled:opacity-50';
  const input = 'mt-1 w-full rounded-lg border border-stone-300 bg-white p-2.5 text-sm dark:border-stone-600 dark:bg-stone-900';
  const action = mode === 'register' ? 'Crear cuenta' : mode === 'reset' ? 'Enviar enlace' : 'Iniciar sesión';
  return (
    <section aria-label="Cuenta de comprador" className="mb-3 space-y-2 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3 text-xs leading-relaxed text-indigo-950 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-100">
      {user && !isLoading ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2"><UserRound className="size-4 shrink-0" />
            <span className="break-all">{history ? 'Mi cuenta' : 'Se guardará en tu cuenta'} · {user.email}</span>
          </span>
          {history && <button type="button" className={link} disabled={busy} onClick={async () => {
            setBusy(true);
            try {
              const { error } = await supabase.auth.signOut({ scope: 'local' });
              if (error) throw error;
              change('closed');
              setEmail('');
            } catch { setError('No se pudo cerrar la sesión. Inténtalo de nuevo.'); }
            finally { setBusy(false); }
          }}>Cerrar sesión aquí</button>}
        </div>
      ) : isLoading ? <p role="status">Comprobando tu sesión…</p> : mode === 'closed' ? (
        <>
          <p className="font-semibold">Consulta tus pedidos y citas desde cualquier dispositivo</p>
          <p>Inicia sesión antes de confirmar. Como invitado, el comprobante solo se guarda en este navegador.</p>
          <div className="flex flex-wrap gap-4">
            <button type="button" className={link} disabled={disabled} onClick={() => change('login')}>Iniciar sesión</button>
            <button type="button" className={link} disabled={disabled} onClick={() => change('register')}>Crear cuenta</button>
          </div>
        </>
      ) : (
        <form className="space-y-2" onSubmit={submit}>
          <label className="block">Correo electrónico
            <input type="email" autoComplete="email" value={email} required className={input} onChange={e => setEmail(e.target.value)} />
          </label>
          {mode !== 'reset' && <label className="block">Contraseña{mode === 'register' ? ' (mínimo 8 caracteres)' : ''}
            <input type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              minLength={mode === 'register' ? 8 : undefined} value={password} required className={input} onChange={e => setPassword(e.target.value)} />
          </label>}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <button type="submit" disabled={busy || disabled} className="inline-flex items-center gap-2 rounded-lg bg-indigo-700 px-3 py-2 font-semibold text-white disabled:opacity-60">
              <LogIn className="size-4" />{busy ? 'Un momento…' : action}
            </button>
            {mode === 'login' && <button type="button" disabled={busy} className={link} onClick={() => change('reset')}>Olvidé mi contraseña</button>}
            <button type="button" disabled={busy} className={link} onClick={() => change('closed')}>Seguir como invitado</button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="text-rose-700 dark:text-rose-300">{error}</p>}
      {message && !user && <p role="status">{message}</p>}
    </section>
  );
}
