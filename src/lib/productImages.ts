import { supabase } from './supabase';

const bucket = 'product-images';
const filePattern = /^[a-f0-9-]{36}(_slot[12])?(_[a-f0-9-]{36})?[.](png|jpg|jpeg|webp)$/;
const fallback = new Map<string, string[]>();

type PhotoRow = {
  image_url?: unknown;
  images?: unknown;
  attributes?: { images?: unknown; gallery_images?: unknown };
};

function validPath(path: unknown, tenant: string): boolean {
  return typeof path === 'string' && /^[a-f0-9-]{36}$/.test(tenant) &&
    path.startsWith(tenant + '/') && filePattern.test(path.slice(tenant.length + 1));
}

// Solo se aceptan rutas gestionadas por esta tienda en el proyecto actual.
// Una URL externa que incluya el nombre del bucket no es un archivo nuestro.
function managedPath(value: unknown, tenant: string): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim().split(/[?#]/, 1)[0];
  if (validPath(clean, tenant)) return clean;
  if (!clean.startsWith('https://') && !clean.startsWith('http://')) return null;
  const file = clean.slice(clean.lastIndexOf('/') + 1);
  const path = tenant + '/' + file;
  if (!validPath(path, tenant)) return null;
  try {
    const { data } = supabase.storage.from(bucket).getPublicUrl(path);
    return data.publicUrl === clean ? path : null;
  } catch {
    return null;
  }
}

function paths(tenant: string, row?: PhotoRow) {
  const files = new Set<string>();
  if (!row) return files;
  const urls = [row.image_url];
  for (const group of [row.images, row.attributes?.images, row.attributes?.gallery_images]) {
    if (Array.isArray(group)) urls.push(...group);
  }
  for (const url of urls) {
    const path = managedPath(url, tenant);
    if (path) files.add(path);
  }
  return files;
}

function pending(tenant: string): string[] {
  if (fallback.has(tenant)) return fallback.get(tenant)!;
  try {
    const list = JSON.parse(localStorage.getItem('maxinego_pending_photos_' + tenant) || '[]');
    if (Array.isArray(list)) return list.filter(value => validPath(value, tenant));
  } catch { /* Almacenamiento local no disponible. */ }
  return [];
}

export function pendingPhotoCount(tenant: string) {
  return pending(tenant).length;
}

function remember(tenant: string, file: string, failed: boolean) {
  const items = new Set(pending(tenant));
  if (failed) items.add(file);
  else if (!items.delete(file)) return;
  const key = 'maxinego_pending_photos_' + tenant;
  try {
    if (items.size) localStorage.setItem(key, JSON.stringify([...items]));
    else localStorage.removeItem(key);
    fallback.delete(tenant);
  } catch {
    fallback.set(tenant, [...items]);
  }
}

// Si el guardado no se confirma, revisar las subidas nuevas solo al reintentar.
// El servidor podría haber guardado el producto aunque se perdiera la respuesta.
export function queueUnconfirmedPhotos(tenant: string, files: string[]) {
  for (const file of files) if (validPath(file, tenant)) remember(tenant, file, true);
}

async function cleanup(file: string) {
  const { data, error } = await supabase.rpc('product_image_cleanup_state', { p_path: file });
  if (error) return false;
  if (data === 'referenced' || data === 'missing') return true;
  if (data !== 'unused') return false;
  // La política de Storage vuelve a comprobar las referencias al eliminar.
  const result = await supabase.storage.from(bucket).remove([file]);
  return !result.error && Array.isArray(result.data) && result.data.length === 1 &&
    result.data[0]?.name === file;
}

async function cleanupFiles(tenant: string, files: Iterable<string>) {
  for (const file of files) {
    let done = false;
    try { done = await cleanup(file); } catch { /* Reintento desde el catálogo. */ }
    remember(tenant, file, !done);
  }
}

// Solo después de recibir la fila confirmada. La limpieza nunca convierte
// un cambio ya guardado en un error que invite a repetir la operación.
export async function retireProductPhotos(tenant: string, before: PhotoRow, after?: PhotoRow) {
  const removed = paths(tenant, before);
  for (const retained of paths(tenant, after)) removed.delete(retained);
  await cleanupFiles(tenant, removed);
}

export async function retryProductPhotos(tenant: string) {
  await cleanupFiles(tenant, pending(tenant));
}
