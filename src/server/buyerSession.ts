import type { SupabaseClient } from '@supabase/supabase-js';

// La identidad no se deduce del teléfono, el correo ni un identificador del formulario.
export async function verifyBuyer(client: SupabaseClient, authorization: unknown, required: boolean) {
  if (authorization == null && !required) return { ok: true, id: null } as const;
  const match = typeof authorization === 'string' && /^Bearer ([^\s,]+)$/i.exec(authorization);
  if (match) {
    try {
      const { data, error } = await client.auth.getUser(match[1]);
      if (!error && data.user?.id && !data.user.is_anonymous) return { ok: true, id: data.user.id } as const;
    } catch {
      // Si la sesión no se puede verificar, no continuar como invitado.
    }
  }
  return { ok: false, error: 'No se pudo verificar tu cuenta. Vuelve a iniciar sesión antes de continuar.' } as const;
}
