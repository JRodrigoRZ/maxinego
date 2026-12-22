const PLATFORM_ORIGIN = 'https://www.maxinego.app';

const SUSHIBILL_SHARE = {
  storeId: 'b5acd910-fdbf-4b3e-aec6-7c8ffc65fb4f',
  slug: 'sushibill',
  title: 'SushiBill | Bandejas y combos de sushi',
  description: 'Elegí rolls, bandejas personales y combos de SushiBill. Mirá la carta en MaxiNego y pedí por WhatsApp.',
  imageUrl: `${PLATFORM_ORIGIN}/assets/share/sushibill-v1.jpg`,
  imageAlt: 'SushiBill: ilustración de un roll con el texto Sushi a tu gusto.',
} as const;

const TIRCE_SHARE = {
  storeId: '9e371582-a1a4-4bcf-bc8a-f389906c51a8',
  slug: 'tirce',
  title: 'Tirce | Valoración y seguimiento nutricional',
  description: 'Conocé la consulta nutricional de Tirce con Jacqueline Gutiérrez Quiroga y solicitá tu cita en MaxiNego.',
  imageUrl: `${PLATFORM_ORIGIN}/assets/share/tirce-v1.jpg`,
  imageAlt: 'Tirce: Tu consulta nutricional. Imagen de una manzana verde con hojas y una cinta métrica.',
} as const;

const STORE_SOCIAL_CARDS = [SUSHIBILL_SHARE, TIRCE_SHARE] as const;

export interface StoreSeoMetadata {
  storeName: string;
  title: string;
  description: string;
  canonicalUrl: string;
  imageUrl: string | null;
  socialCard?: (typeof STORE_SOCIAL_CARDS)[number];
}

export type StoreSeoFailureKind = 'not_found' | 'query_error';

interface PublicStoreRow {
  id?: unknown;
  name?: unknown;
  slug?: unknown;
  logo_url?: unknown;
  profile?: unknown;
}

interface StoreSeoFetchOptions {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  fetchImpl?: typeof fetch;
}

const STORE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  return normalized || null;
}

function normalizeStoreImageUrl(value: unknown): string | null {
  const rawUrl = nonEmptyString(value);
  if (!rawUrl) return null;

  try {
    const imageUrl = new URL(rawUrl, PLATFORM_ORIGIN);
    if (!['http:', 'https:'].includes(imageUrl.protocol)) return null;
    if (imageUrl.username || imageUrl.password) return null;
    return imageUrl.href;
  } catch {
    return null;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function replaceHeadElement(html: string, pattern: RegExp, replacement: string): string {
  if (pattern.test(html)) {
    return html.replace(pattern, () => replacement);
  }

  return html.replace(/<\/head>/i, () => `  ${replacement}\n</head>`);
}

export async function fetchPublicStoreSeoMetadata(
  rawSlug: string,
  options: StoreSeoFetchOptions = {}
): Promise<StoreSeoMetadata | null> {
  const slug = rawSlug.trim().toLowerCase();
  if (!STORE_SLUG_PATTERN.test(slug)) return null;

  const supabaseUrl = options.supabaseUrl || process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseAnonKey =
    options.supabaseAnonKey ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Faltan las variables públicas de Supabase para generar el SEO de la tienda.');
  }

  const endpoint = new URL('/rest/v1/stores', supabaseUrl);
  endpoint.searchParams.set('select', 'id,name,slug,logo_url,profile');
  endpoint.searchParams.set('slug', `eq.${slug}`);
  endpoint.searchParams.set('status', 'in.(activo,prueba)');
  endpoint.searchParams.set('limit', '1');

  const fetchImpl = options.fetchImpl || fetch;
  const response = await fetchImpl(endpoint, {
    headers: {
      Accept: 'application/json',
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${supabaseAnonKey}`,
    },
  });

  if (!response.ok) {
    throw new Error(`Supabase respondió con estado ${response.status} al consultar el SEO de la tienda.`);
  }

  const payload: unknown = await response.json();
  if (!Array.isArray(payload) || payload.length === 0) return null;

  const row = payload[0] as PublicStoreRow;
  const name = nonEmptyString(row.name);
  const resolvedSlug = nonEmptyString(row.slug);
  if (!name || !resolvedSlug || !STORE_SLUG_PATTERN.test(resolvedSlug)) return null;

  const profile = row.profile && typeof row.profile === 'object'
    ? (row.profile as Record<string, unknown>)
    : {};
  const description =
    nonEmptyString(profile.description) || `Tienda oficial de ${name} en MAXINEGO`;

  const socialCard = STORE_SOCIAL_CARDS.find(card =>
    row.id === card.storeId && resolvedSlug === card.slug && slug === resolvedSlug
  );

  return {
    storeName: name,
    title: `${name} — MAXINEGO`,
    description: socialCard?.description || description,
    canonicalUrl: `${PLATFORM_ORIGIN}/tienda/${encodeURIComponent(resolvedSlug)}`,
    imageUrl: normalizeStoreImageUrl(row.logo_url),
    ...(socialCard ? { socialCard } : {}),
  };
}

export function injectStoreSeoMetadata(html: string, metadata: StoreSeoMetadata): string {
  const title = escapeHtml(metadata.title);
  const description = escapeHtml(metadata.description);
  const canonicalUrl = escapeHtml(metadata.canonicalUrl);

  let renderedHtml = replaceHeadElement(
    html,
    /<title\b[^>]*>[\s\S]*?<\/title>/i,
    `<title>${title}</title>`
  );
  renderedHtml = replaceHeadElement(
    renderedHtml,
    /<meta\b(?=[^>]*\bname=["']description["'])[^>]*>/i,
    `<meta name="description" content="${description}" />`
  );
  renderedHtml = replaceHeadElement(
    renderedHtml,
    /<link\b(?=[^>]*\brel=["']canonical["'])[^>]*>/i,
    `<link rel="canonical" href="${canonicalUrl}" />`
  );
  renderedHtml = replaceStoreSchema(renderedHtml, metadata);
  if (metadata.socialCard) {
    return injectStoreSocialCard(renderedHtml, metadata.socialCard, metadata.canonicalUrl);
  }

  // Generic storefronts also need their own social card, not inherited
  // marketing copy or incorrect dimensions for a merchant's image.
  const cardImage = metadata.imageUrl || `${PLATFORM_ORIGIN}/pwa-512x512.png`;
  const cardAlt = metadata.imageUrl ? metadata.storeName : 'MAXINEGO';
  const fields = [
    ['property', 'og:title', metadata.title],
    ['property', 'og:description', metadata.description],
    ['property', 'og:url', metadata.canonicalUrl],
    ['property', 'og:image', cardImage],
    ['property', 'og:image:alt', cardAlt],
    ['name', 'twitter:card', 'summary_large_image'],
    ['name', 'twitter:url', metadata.canonicalUrl],
    ['name', 'twitter:title', metadata.title],
    ['name', 'twitter:description', metadata.description],
    ['name', 'twitter:image', cardImage],
    ['name', 'twitter:image:alt', cardAlt],
  ] as const;
  return injectSocialFields(renderedHtml, fields, [
    'og:image:type', 'og:image:width', 'og:image:height',
  ]);
}

// The home WebApplication and plan prices describe MaxiNego, not the shop.
// Escape '<' in raw script text to prevent untrusted merchant copy ending it.
const JSON_LD_SCRIPT = /\s*<script\b(?=[^>]*\btype=["']application\/ld\+json["'])[^>]*>[\s\S]*?<\/script>/gi;
function replaceStoreSchema(html: string, metadata: StoreSeoMetadata): string {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': metadata.canonicalUrl + '#webpage',
    url: metadata.canonicalUrl,
    name: metadata.socialCard?.title || metadata.title,
    description: metadata.description,
    inLanguage: 'es-BO',
    about: {
      '@type': 'Organization',
      name: metadata.storeName,
      url: metadata.canonicalUrl,
      ...(metadata.imageUrl ? { logo: metadata.imageUrl } : {}),
    },
    ...(metadata.socialCard?.imageUrl || metadata.imageUrl
      ? { image: metadata.socialCard?.imageUrl || metadata.imageUrl }
      : {}),
  };
  const serialized = JSON.stringify(data).replace(/</g, '\\u003c');
  return html.replace(JSON_LD_SCRIPT, '').replace(/<\/head>/i, () =>
    `  <script type="application/ld+json">${serialized}</script>\n</head>`
  );
}

function injectStoreSocialCard(
  html: string,
  card: NonNullable<StoreSeoMetadata['socialCard']>,
  canonicalUrl: string
): string {
  const fields = [
    ['property', 'og:title', card.title],
    ['property', 'og:description', card.description],
    ['property', 'og:url', canonicalUrl],
    ['property', 'og:image', card.imageUrl],
    ['property', 'og:image:type', 'image/jpeg'],
    ['property', 'og:image:width', '1200'],
    ['property', 'og:image:height', '630'],
    ['property', 'og:image:alt', card.imageAlt],
    ['name', 'twitter:card', 'summary_large_image'],
    ['name', 'twitter:url', canonicalUrl],
    ['name', 'twitter:title', card.title],
    ['name', 'twitter:description', card.description],
    ['name', 'twitter:image', card.imageUrl],
    ['name', 'twitter:image:alt', card.imageAlt],
  ] as const;
  return injectSocialFields(html, fields);
}

function injectSocialFields(
  html: string,
  fields: readonly (readonly [string, string, string])[],
  removeKeys: readonly string[] = [],
): string {
  const keys = new Set<string>([...fields.map(([, key]) => key), ...removeKeys]);
  const tags = fields.map(([attribute, key, value]) =>
    `    <meta ${attribute}="${key}" content="${escapeHtml(value)}" />`
  ).join('\n');

  return html.replace(/(<head\b[^>]*>)([\s\S]*?)(<\/head>)/i, (_, open, head: string, close) => {
    const remaining = head.replace(/\s*<meta\b[^>]*>/gi, (tag) => {
      const key = tag.match(/\s(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
      return key && keys.has(key) ? '' : tag;
    });
    const anchor = /(^[ \t]*<meta\b(?=[^>]*\bproperty=["']og:type["'])[^>]*>)/im;
    const content = anchor.test(remaining)
      ? remaining.replace(anchor, (tag) => `${tag}\n${tags}`)
      : `${remaining.trimEnd()}\n${tags}\n`;
    return `${open}${content}${close}`;
  });
}

export function injectStoreSeoFailureMetadata(
  html: string,
  failureKind: StoreSeoFailureKind
): string {
  const title = failureKind === 'not_found'
    ? 'Tienda no encontrada — MAXINEGO'
    : 'Tienda temporalmente no disponible — MAXINEGO';
  const description = failureKind === 'not_found'
    ? 'La tienda solicitada no existe o no está disponible en MAXINEGO.'
    : 'No se pudo consultar la tienda en este momento. Inténtalo de nuevo más tarde.';
  const escapedTitle = escapeHtml(title);
  const escapedDescription = escapeHtml(description);

  let renderedHtml = replaceHeadElement(
    html,
    /<title\b[^>]*>[\s\S]*?<\/title>/i,
    `<title>${escapedTitle}</title>`
  );
  renderedHtml = replaceHeadElement(
    renderedHtml,
    /<meta\b(?=[^>]*\bname=["']description["'])[^>]*>/i,
    `<meta name="description" content="${escapedDescription}" />`
  );
  renderedHtml = replaceHeadElement(
    renderedHtml,
    /<meta\b(?=[^>]*\bproperty=["']og:title["'])[^>]*>/i,
    `<meta property="og:title" content="${escapedTitle}" />`
  );
  renderedHtml = replaceHeadElement(
    renderedHtml,
    /<meta\b(?=[^>]*\bproperty=["']og:description["'])[^>]*>/i,
    `<meta property="og:description" content="${escapedDescription}" />`
  );
  renderedHtml = replaceHeadElement(
    renderedHtml,
    /<meta\b(?=[^>]*\bname=["']twitter:title["'])[^>]*>/i,
    `<meta name="twitter:title" content="${escapedTitle}" />`
  );
  renderedHtml = replaceHeadElement(
    renderedHtml,
    /<meta\b(?=[^>]*\bname=["']twitter:description["'])[^>]*>/i,
    `<meta name="twitter:description" content="${escapedDescription}" />`
  );
  renderedHtml = replaceHeadElement(
    renderedHtml,
    /<meta\b(?=[^>]*\bname=["']robots["'])[^>]*>/i,
    '<meta name="robots" content="noindex, nofollow" />'
  );

  return renderedHtml
    .replace(/\s*<link\b(?=[^>]*\brel=["']canonical["'])[^>]*>/gi, '')
    .replace(/\s*<meta\b(?=[^>]*\bproperty=["']og:url["'])[^>]*>/gi, '')
    .replace(/\s*<meta\b(?=[^>]*\bproperty=["']og:image(?::[^"']+)?["'])[^>]*>/gi, '')
    .replace(/\s*<meta\b(?=[^>]*\bname=["']twitter:(?:url|image|image:alt)["'])[^>]*>/gi, '')
    .replace(JSON_LD_SCRIPT, '');
}
