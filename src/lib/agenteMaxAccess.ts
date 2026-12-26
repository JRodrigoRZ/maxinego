import { normalizePlanId } from './storePlan.js';

type ChatStore = { id: string; store_type?: string|null; plan_id?: unknown; status?: string | null };

// Frozen legacy snapshot at the approved transition. Store UUID fingerprints
// keep this policy independent of editable dates, slugs and billing periods.
const LEGACY_STORE_FINGERPRINTS: ReadonlySet<string> = new Set([
  '107529ce671e1fadb655b6da684b2379f0e16eaac117bd68ef20d8ca628378c9',
  '282c4b0ada9b8d53f89d343d8d0490afba2963a6bd06fe194581415ae3daaaeb',
  '4fc928b92a637c77499df2f6cd95990f8b1cca266a445db06fcd8889b1dd6874',
  '571b9c699b17063c8bd844c68b5b48c342206ded4a48d62f2bea4dccb850773b',
  '5e83b67533312d2dad9082d2a9fcbbf6f79755ff819e8c0591236ca476ebea52',
  '625871951f09e92796dd045f3d1f0f7cc6a96070582b85c6734b49f90fa6f0f6',
  '6302bfd6faa3c8fd36ee36665a57f69f28fd66c2b298a89ad9aeeca4c8700689',
  '71db4a39261da46286fe359c4e40d3098fa84fef1f165ff844bde4ceb6f703e2',
  '84df490f0bda4bae0f59b53f9af06ff15a848ddabc8c46b6d82b1d6df67d65da',
  '9631672af864f239ae6a1c23d8fa6bd22f8497696ab3292fef23637ce0a45ac3',
  '9665687b2bedb0e030678ae0d5f3e4f51e64a179fdd95a62c00d396b1a2861bd',
  'a0f929ced22d9acb6a1e8db9977b46a013a82658c42210f2bbebf23298f28990',
  'b9c8370c8ffe53d16391ef97cbb17498f34c208b340c21104f4c37760d5f1667',
  'c077a7ee3a64ce77196fa9e807abed3e9e7124e060e40ca5c0d0ada61fc3cc30',
  'c7fa10bc0361a461dcdd017f7ba76d2d9caf8ae3ce7f5810bee7afda824e6f5d',
  'f19c878de0f479c1316511b5732fcaa88ecf9e5a22530d400793ed675176eeb0',
]);

export function canUseAgenteMaxPro(store: ChatStore): boolean {
  return store.store_type!=='salud' && (store.status === 'activo' || store.status === 'prueba') && normalizePlanId(store.plan_id) === 'pro';
}

export async function canUseAgenteMax(
  store: ChatStore,
  legacyFingerprints: ReadonlySet<string> = LEGACY_STORE_FINGERPRINTS,
): Promise<boolean> {
  if (store.store_type==='salud') return false;
  if (canUseAgenteMaxPro(store)) return true;
  if (store.status !== 'activo' && store.status !== 'prueba') return false;
  const id = store.id.trim().toLowerCase();
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return false;
  if (!globalThis.crypto?.subtle) return false;
  try {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(id));
    const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    return legacyFingerprints.has(key);
  } catch {
    return false;
  }
}
