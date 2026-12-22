import type { StoreProfileSettings, StoreLocationSettings } from '../types';
import { supabase } from './supabase';

type Row = { id: string; name: string; logo_url: string | null; updated_at: string; profile: Record<string, unknown> | null };
const fields = ['name', 'logoUrl', 'description', 'address', 'phone', 'whatsapp', 'email', 'attentionInfo', 'location',
  'instagram', 'facebook', 'tiktok', 'youtube'] as const;
export type ProfileField = typeof fields[number];
const socialFields = ['instagram', 'facebook', 'tiktok', 'youtube'] as const;
const columns = 'id,name,logo_url,updated_at,profile';
const errorText = 'No se pudo verificar el perfil en el servidor. Revisa tu conexión y vuelve a cargar los datos.';
const conflictText = 'El perfil cambió en otro dispositivo. Revisa los datos actualizados antes de volver a guardar.';
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown) => typeof v === 'string' ? v : '';

function checkedRow(data: unknown, id: string): Row {
  if (!isRecord(data) || data.id !== id || typeof data.name !== 'string' ||
      typeof data.updated_at !== 'string' || !data.updated_at ||
      (data.logo_url !== null && typeof data.logo_url !== 'string') ||
      (data.profile !== null && !isRecord(data.profile))) throw new Error(errorText);
  return data as Row;
}

function asProfile(row: Row): StoreProfileSettings {
  const profile = row.profile ?? {};
  const socials = isRecord(profile.socials) ? profile.socials : {};
  return {
    name: row.name, logoUrl: str(row.logo_url), description: str(profile.description), address: str(profile.address),
    phone: str(profile.phone), whatsapp: str(profile.whatsapp), email: str(profile.email), attentionInfo: str(profile.attentionInfo),
    socials: { instagram: str(socials.instagram), facebook: str(socials.facebook), tiktok: str(socials.tiktok),
      youtube: str(socials.youtube), whatsapp: str(socials.whatsapp) },
    location: isRecord(profile.location) && profile.location.isConfigured === true
      ? profile.location as unknown as StoreLocationSettings : undefined,
  };
}

async function readRow(id: string): Promise<Row> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw new Error(errorText);
  const {data,error} = await supabase.from('stores').select(columns).eq('id',id).maybeSingle();
  if (error) throw new Error(errorText);
  return checkedRow(data,id);
}

export async function fetchEditableStoreProfile(id: string): Promise<StoreProfileSettings> {
  return asProfile(await readRow(id));
}

function value(profile: StoreProfileSettings, field: ProfileField): unknown {
  if (socialFields.includes(field as typeof socialFields[number])) return profile.socials[field as typeof socialFields[number]] || '';
  if (field === 'name' || field === 'logoUrl') return profile[field].trim();
  if (field === 'location') return profile.location?.isConfigured ? profile.location : undefined;
  return profile[field as 'description' | 'address' | 'phone' | 'whatsapp' | 'email' | 'attentionInfo'] || '';
}

function stable(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stable);
  if (isRecord(v)) return Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])]));
  return v;
}
const equal = (a: unknown,b: unknown) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));

type SaveResult = { success: true; profile: StoreProfileSettings; error?: never } | { success: false; error: string; profile?: never };

// Merge only fields deliberately edited since the last verified read. Different
// fields can be edited on different devices; same-field conflicts are rejected.
// The stores.updated_at trigger also protects intervening writes between read and update.
export async function persistStoreProfile(id: string, draft: StoreProfileSettings, baseline: StoreProfileSettings | null,
    only: readonly ProfileField[] = fields): Promise<SaveResult> {
  if (!baseline) return {success:false,error:errorText};
  if (!draft.name.trim()) return {success:false,error:'El nombre del comercio es obligatorio.'};
  try {
    const edited = only.filter(field=>!equal(value(draft,field),value(baseline,field)));
    const row = await readRow(id);
    const current = asProfile(row);
    if (edited.some(field=>!equal(value(current,field),value(baseline,field)) &&
      !equal(value(current,field),value(draft,field)))) return {success:false,error:conflictText};
    const changes = edited.filter(field=>!equal(value(current,field),value(draft,field)));
    if (!changes.length) return {success:true,profile:current};

    const raw: Record<string, unknown> = {...row.profile};
    const payload: Record<string, unknown> = {};
    let profileChanged = false;
    for (const field of changes) {
      const next = value(draft,field);
      if (field === 'name') payload.name = next;
      else if (field === 'logoUrl') payload.logo_url = next || null;
      else if (socialFields.includes(field as typeof socialFields[number])) {
        raw.socials = {...(isRecord(raw.socials) ? raw.socials : {}),[field]: next};
        profileChanged = true;
      } else {
        if (field === 'location' && next === undefined) delete raw.location;
        else raw[field] = next;
        // Keep both representations of the official WhatsApp in sync only
        // when the merchant actually edits that number.
        if (field === 'whatsapp') raw.socials = {...(isRecord(raw.socials) ? raw.socials : {}),whatsapp:next};
        profileChanged = true;
      }
    }
    if (profileChanged) payload.profile = raw;
    const {data,error} = await supabase.from('stores').update(payload)
      .eq('id',id).eq('updated_at',row.updated_at).select(columns).maybeSingle();
    if (error) return {success:false,error:errorText};
    if (!data) return {success:false,error:'No se aplicó el cambio. El perfil pudo cambiar en otro dispositivo o tus permisos cambiaron. Revisa los datos actualizados antes de volver a guardar.'};
    const confirmed = asProfile(checkedRow(data,id));
    if (changes.some(field=>!equal(value(confirmed,field),value(draft,field)))) return {success:false,error:errorText};
    return {success:true,profile:confirmed};
  } catch {
    return {success:false,error:errorText};
  }
}
