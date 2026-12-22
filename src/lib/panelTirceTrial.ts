export const TIRCE_TRIAL_SLUG = 'tirce';
export const TIRCE_TRIAL_DELAY = 8000;
export const TIRCE_TRIAL_EVENT = '5d370089-070a-4228-9119-24d1436b43ae';

export function isTirceTrialOpen(value: unknown, now = Date.now()): boolean {
  if (typeof value !== 'string' || !/^\d{13}:\d{13}$/.test(value)) return false;
  const [starts, ends] = value.split(':').map(Number);
  return ends > starts && ends - starts <= 12 * 60_000 && now >= starts && now < ends;
}
