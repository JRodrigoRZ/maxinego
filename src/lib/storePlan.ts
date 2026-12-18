import type { PlanId, Store } from '../types';

export const PLAN_NAMES: Record<PlanId, string> = { free: 'Free', basic: 'Basic', pro: 'Pro' };

export function normalizePlanId(value: unknown): PlanId | null {
  const id = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return id === 'pro' || id === 'basic' || id === 'free' ? id : null;
}

type PlanSource = Pick<Store, 'plan_id'> & {
  plan?: unknown;
  subscription?: { planId?: unknown };
};

// Las tiendas anteriores a plan_id conservan el comportamiento Basic, sin actualizar filas.
// Los alias antiguos solo se usan si la columna no forma parte del objeto.
export function getStorePlan(store: PlanSource | null | undefined): PlanId {
  if (!store) return 'basic';
  if (store.plan_id !== undefined) return normalizePlanId(store.plan_id) ?? 'basic';
  return normalizePlanId(store.plan) ?? normalizePlanId(store.subscription?.planId) ?? 'basic';
}
