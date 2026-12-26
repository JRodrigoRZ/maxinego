import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { AppRoute } from '../types';
import { useAuth } from './AuthContext';
import { storeAccess } from '../lib/multiTenantService';

interface RouterContextType {
  currentRoute: AppRoute;
  currentPath: string;
  navigate: (path: string) => void;
}

const RouterContext = createContext<RouterContextType | undefined>(undefined);

/**
 * Detecta si el hostname actual corresponde a un subdominio de tienda en producción (ej. cafedelicia.maxinego.app)
 * Reglas:
 * - Debe ser un subdominio de maxinego.app
 * - maxinego.app NO produce slug de tienda
 * - www.maxinego.app NO produce slug de tienda
 * - Entornos de desarrollo/preview (localhost, 127.0.0.1, *.run.app, *.vercel.app, etc.) devuelven null
 */
export function getStoreSlugFromHostname(): string | null {
  if (typeof window === 'undefined') return null;

  try {
    const rawHostname = window.location.hostname || '';
    const hostname = rawHostname.toLowerCase().split(':')[0].trim();
    const baseDomain = 'maxinego.app';

    // Debe ser estrictamente un subdominio de maxinego.app
    if (!hostname.endsWith(`.${baseDomain}`)) {
      return null;
    }

    // Extraer la porción anterior a .maxinego.app
    const subdomain = hostname.slice(0, -(baseDomain.length + 1)).trim();

    // Validar que no sea vacío ni 'www'
    if (!subdomain || subdomain === 'www') {
      return null;
    }

    // Si hubiera subdominios anidados (ej. promo.cafedelicia), extraer el slug correspondiente
    const parts = subdomain.split('.');
    const candidateSlug = parts[parts.length - 1];
    if (!candidateSlug || candidateSlug === 'www') {
      return null;
    }

    return candidateSlug;
  } catch {
    return null;
  }
}

/**
 * Resuelve la ruta inicial respetando el parámetro de apertura PWA (?pwa_slug=... o ?pwa_admin=...),
 * el hash de URL (#/tienda/slug), el pathname directo (/tienda/slug)
 * o el subdominio de tienda en producción (ej. cafedelicia.maxinego.app).
 */
function getInitialPath(): string {
  if (typeof window === 'undefined') return '/';

  // 1. Hash en la URL si existe (ej. #/tienda/restaurante-roma o #/admin/tenantId)
  if (window.location.hash && window.location.hash.length > 1) {
    let hash = window.location.hash.slice(1);

    // Fragmentos de recuperación o autenticación de Supabase (ej. #access_token=... o #error=... o type=recovery)
    // Se dirigen a /login para que LoginView y AuthContext procesen el estado de recuperación sin colisionar con rutas de tienda
    if (
      hash.includes('access_token=') ||
      hash.includes('type=recovery') ||
      hash.includes('error_description=')
    ) {
      return '/login';
    }

    // Solo los hashes con formato #/ruta pertenecen al router.
    // Los hashes simples (#faq, #contacto, #prod-...) son anclas del documento.
    if (hash.startsWith('/')) {
      return hash;
    }
  }

  // 2. Parámetros de apertura específicos (?pwa_slug=... o ?pwa_admin=...)
  if (window.location.search) {
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const pwaSlug = searchParams.get('pwa_slug') || searchParams.get('tienda');
      if (pwaSlug) {
        return `/tienda/${pwaSlug}`;
      }
      const pwaAdmin = searchParams.get('pwa_admin');
      if (pwaAdmin) {
        return `/admin/${pwaAdmin}`;
      }
    } catch {
      // Fallback a pathname
    }
  }

  // 3. Pathname directo (ej. /tienda/restaurante-roma)
  const pathname = window.location.pathname;
  if (pathname && pathname !== '/' && pathname !== '/index.html') {
    return pathname;
  }

  // 4. Subdominio de tienda en producción (ej. cafedelicia.maxinego.app)
  const subdomainSlug = getStoreSlugFromHostname();
  if (subdomainSlug) {
    return `/tienda/${subdomainSlug}`;
  }

  return '/';
}

export const RouterProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, profile, isLoading,recoveryStatus } = useAuth();
  const [currentPath, setCurrentPath] = useState<string>(() => {
    return getInitialPath();
  });

  // Parsear la ruta actual en base a path y contexto de seguridad del usuario
  const parseRoute = useCallback((path: string): AppRoute => {
    if(recoveryStatus!=='idle')return {type:'login'};
    let effectivePath = path || '/';
    if (effectivePath.includes('#')) {
      effectivePath = effectivePath.substring(effectivePath.indexOf('#') + 1);
    }
    if (!effectivePath.startsWith('/')) {
      effectivePath = `/${effectivePath}`;
    }

    const cleanPath = effectivePath.split('?')[0] || '/';
    const parts = cleanPath.split('/').filter(Boolean);

    // Fragmentos de recuperación o autenticación de Supabase (evitar resolver como slug de tienda)
    if (
      effectivePath.includes('access_token=') ||
      effectivePath.includes('type=recovery') ||
      effectivePath.includes('error_description=')
    ) {
      return { type: 'login' };
    }

    // Si la navegación llega al shell o a un enlace antiguo con hash, no buscar una tienda.
    const [slug] = parts;
    if (parts.length === 1 && (slug === 'terminos-y-condiciones' || slug === 'privacidad')) {
      return { type: 'legal', slug };
    }

    // Clinical pilot has its own memory-only authenticated session; SQL authorizes membership.
    if (cleanPath === '/salud/expedientes') { const subdomain=getStoreSlugFromHostname(); return subdomain?{type:'public_store',slug:subdomain}:{type:'clinical_pilot'}; }
    if(parts.length===3 && parts[0]==='salud' && parts[1]==='clinica' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parts[2])) { const subdomain=getStoreSlugFromHostname(); return subdomain?{type:'public_store',slug:subdomain}:{type:'clinical_real',centreId:parts[2].toLowerCase()}; }

    if(cleanPath==='/mis-modulos'){
      const subdomain=getStoreSlugFromHostname();if(subdomain)return {type:'public_store',slug:subdomain};
      return isLoading||user?{type:'modular_workspace'}:{type:'login',redirect:'/mis-modulos'};
    }
    // 1. Ruta Inicio (o Storefront si se accede mediante subdominio de tienda)
    if (parts.length === 0 || cleanPath === '/') {
      const subdomainSlug = getStoreSlugFromHostname();
      if (subdomainSlug) {
        return { type: 'public_store', slug: subdomainSlug };
      }
      return { type: 'home' };
    }

    // 2. Ruta Login
    if (parts[0] === 'login') {
      const urlParams = new URLSearchParams(
        typeof window !== 'undefined'
          ? window.location.hash.split('?')[1] || window.location.search
          : ''
      );
      return { type: 'login', redirect: urlParams.get('redirect') || undefined };
    }

    // 3. Tienda Pública (Accesible por slug SIN requerir autenticación)
    if (parts[0] === 'tienda') {
      const slug = parts[1];
      if (!slug) {
        return { type: 'home' };
      }
      return { type: 'public_store', slug };
    }

    // Si aún está cargando la sesión, no validar restricciones para evitar parpadeos
    if (isLoading) {
      if (parts[0] === 'superadmin') return { type: 'superadmin' };
      if (parts[0] === 'admin') return { type: 'store_admin', tenantId: parts[1] };
    }

    // 4. Área SuperAdmin
    if (parts[0] === 'superadmin') {
      if (!user) {
        return { type: 'login', redirect: '/superadmin' };
      }

      if (profile !== 'superadmin') {
        return {
          type: 'unauthorized',
          reason: 'Acceso Denegado: Área restringida exclusivamente al perfil SuperAdmin Global.',
          attemptedPath: path,
          requiredRole: 'superadmin',
        };
      }

      return { type: 'superadmin' };
    }

    // 5. Área Administrador del Comercio
    if (parts[0] === 'admin') {
      if (!user) {
        return { type: 'login', redirect: path };
      }

      const targetTenantId = parts[1];

      // Caso SuperAdmin: Puede supervisar cualquier tenant
      if (profile === 'superadmin') {
        return { type: 'store_admin', tenantId: targetTenantId || user.tenantId || undefined };
      }

      if (profile === 'store_admin') {
        if (!targetTenantId && (user.memberships?.length ?? 0) > 1) {
          return { type: 'store_admin' };
        }
        const id = targetTenantId || user.tenantId;
        if (!id || !storeAccess(user, id)) {
          return {
            type: 'unauthorized',
            reason: 'Tu cuenta no tiene una asignación activa en este comercio.',
            attemptedPath: path, requiredRole: 'admin',
            userTenantId: user.tenantId, targetTenantId,
          };
        }
        return { type: 'store_admin', tenantId: id };
      }

      // Cliente público que intente entrar a admin
      return {
        type: 'unauthorized',
        reason: 'Esta cuenta no tiene asignado un comercio con rol de administrador.',
        attemptedPath: path,
        requiredRole: 'store_admin',
      };
    }

    // 6. Tienda Pública accesible por slug directo (ej. /mitienda o /restaurante-roma)
    if (parts.length === 1 && !['login', 'superadmin', 'admin', 'tienda'].includes(parts[0])) {
      return { type: 'public_store', slug: parts[0] };
    }

    return { type: 'home' };
  }, [user, profile, isLoading,recoveryStatus]);

  const [currentRoute, setCurrentRoute] = useState<AppRoute>(() => parseRoute(currentPath));

  // Escuchar cambios de hash y navegación en la ventana
  useEffect(() => {
    const handleLocationChange = () => {
      setCurrentPath(getInitialPath());
    };

    window.addEventListener('hashchange', handleLocationChange);
    window.addEventListener('popstate', handleLocationChange);
    return () => {
      window.removeEventListener('hashchange', handleLocationChange);
      window.removeEventListener('popstate', handleLocationChange);
    };
  }, []);

  // Actualizar la ruta evaluada cuando cambia la ruta o el estado de autenticación
  useEffect(() => {
    setCurrentRoute(parseRoute(currentPath));
  }, [currentPath, parseRoute]);

  const navigate = useCallback((path: string) => {
    const [routePath, sectionId] = path.split('#', 2);
    const normalizedPath = routePath || '/';
    const normalized = normalizedPath.startsWith('/') ? normalizedPath : `/${normalizedPath}`;

    if (sectionId) {
      window.history.pushState(null, '', `${normalized}#${sectionId}`);
      setCurrentPath(normalized);
      return;
    }

    window.location.hash = normalized;
    setCurrentPath(normalized);
  }, []);

  return (
    <RouterContext.Provider value={{ currentRoute, currentPath, navigate }}>
      {children}
    </RouterContext.Provider>
  );
};

export function useRouter() {
  const context = useContext(RouterContext);
  if (!context) {
    throw new Error('useRouter debe ser utilizado dentro de un RouterProvider');
  }
  return context;
}
