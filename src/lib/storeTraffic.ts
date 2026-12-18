// Clave aleatoria de corta duración por comercio. Nunca se usa para autenticación.
const WINDOW_MS = 30 * 60 * 1000;
type Visit = { id: string; start: number };
const memory = new Map<string, Visit>();

function visit(tenantId: string, create: boolean): Visit | null {
  const key = 'maxinego_traffic_v1_' + tenantId;
  const now = Date.now();
  let previous: Visit | undefined;
  try {
    const stored = localStorage.getItem(key);
    previous = stored ? JSON.parse(stored) : memory.get(key);
  } catch { previous = memory.get(key); }
  if (previous && typeof previous.id === 'string' && /^[a-f0-9-]{36}$/i.test(previous.id) &&
      Number.isFinite(previous.start) && now >= previous.start && now - previous.start < WINDOW_MS) return previous;
  if (!create) return null;
  const next = { id: crypto.randomUUID(), start: now };
  try { localStorage.setItem(key, JSON.stringify(next)); } catch { memory.set(key, next); }
  return next;
}

export async function recordTraffic(tenantId: string, productId?: string, receiptId?: string): Promise<void> {
  // Las métricas nunca bloquean el catálogo, el pago ni las reservas.
  try {
    const session = visit(tenantId, !receiptId);
    if (!session) return;
    await fetch('/api/commercial/events', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      credentials: 'omit', keepalive: true, referrerPolicy: 'no-referrer',
      body: JSON.stringify({ type: 'store_session', tenantId, sessionId: session.id, productId, receiptId }),
    });
  } catch { /* Sin conexión no se inventan datos ni se reenvían sesiones caducadas. */ }
}
