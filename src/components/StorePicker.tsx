import React from 'react';
import { ChevronRight, Store as StoreIcon } from 'lucide-react';
import type { StoreAccess } from '../types';

export function StorePicker({ memberships, navigate, signOut }: {
  memberships: StoreAccess[];
  navigate: (path: string) => void;
  signOut: () => void;
}) {
  return (
    <section className="mx-auto my-10 w-full max-w-lg px-5">
      <h1 className="text-2xl font-bold">Elige una tienda</h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Puedes cambiar de tienda desde el panel.</p>
      <div className="my-6 space-y-3">
        {memberships.map(link => (
          <button key={link.tenantId} type="button" onClick={() => navigate('/admin/' + link.tenantId)}
            className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left text-slate-900 hover:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            <StoreIcon className="shrink-0 text-blue-500" />
            <span className="min-w-0 flex-1">
              <strong className="block break-words">{link.store?.name || 'Tienda'}</strong>
              <span className="text-xs text-slate-500 dark:text-slate-300">
                {link.store?.slug || link.tenantId.slice(0, 8)} · {link.role === 'admin' ? 'Administrador' : 'Personal'}
              </span>
            </span>
            <ChevronRight className="shrink-0" />
          </button>
        ))}
      </div>
      <div className="flex justify-between text-sm font-semibold">
        <button type="button" onClick={() => navigate('/')}>Volver al inicio</button>
        <button type="button" onClick={() => signOut()}>Cerrar sesión</button>
      </div>
    </section>
  );
}
