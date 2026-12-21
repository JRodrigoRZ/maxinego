// Solo se conserva la huella y la clave de la operación. Nunca el formulario ni datos bancarios.
const memory = new Map<string, string>();
function storage() {
  try { return window.sessionStorage ?? globalThis.sessionStorage ?? globalThis.localStorage; }
  catch { try { return globalThis.sessionStorage ?? globalThis.localStorage; } catch { return undefined; } }
}

export async function pendingOrder(tenant: string, buyer: string | undefined, intent: string, proposed: string) {
  const bytes = new TextEncoder().encode(intent);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  const key = 'maxinego_pending_order_v1_' + tenant + '_' + (buyer || 'guest') + '_' + hash;
  const target = storage();
  let previous = memory.get(key);
  try { previous = target?.getItem(key) || previous; } catch { /* modo privado */ }
  const id = previous || proposed;
  memory.set(key, id);
  try { target?.setItem(key, id); } catch { /* se conserva durante la navegación */ }
  return {
    id,
    finish() {
      if (memory.get(key) === id) memory.delete(key);
      try { if (target?.getItem(key) === id) target.removeItem(key); } catch { /* sin almacenamiento */ }
    },
  };
}
