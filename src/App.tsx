import React from 'react';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider } from './context/AuthContext';
import { RouterProvider, useRouter } from './context/RouterContext';
import { usePWA } from './hooks/usePWA';
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { OfflineIndicator } from './components/OfflineIndicator';
import { UnauthorizedView } from './components/UnauthorizedView';
import { RouteBoundary, RouteSkeleton } from './components/RouteSkeleton';

const PortalHome = React.lazy(() => import('./components/PortalHome').then(m => ({ default: m.PortalHome })));
const LoginView = React.lazy(() => import('./components/LoginView').then(m => ({ default: m.LoginView })));
const PublicStoreView = React.lazy(() => import('./components/PublicStoreView').then(m => ({ default: m.PublicStoreView })));
const SuperAdminArea = React.lazy(() => import('./components/SuperAdminArea').then(m => ({ default: m.SuperAdminArea })));
const SaludRecordsPanel = React.lazy(() => import('./components/storeadmin/SaludRecordsPanel').then(m=>({default:m.SaludRecordsPanel})));
const RealSaludRecordsPanel = React.lazy(() => import('./components/storeadmin/RealSaludRecordsPanel').then(m=>({default:m.RealSaludRecordsPanel})));
const ModularWorkspacePanel=React.lazy(()=>import('./components/ModularWorkspacePanel').then(m=>({default:m.ModularWorkspacePanel})));
const StoreAdminArea = React.lazy(() => import('./components/StoreAdminArea').then(m => ({ default: m.StoreAdminArea })));

function LegalRouteFallback({ slug }: { slug: 'terminos-y-condiciones' | 'privacidad' }) {
  // El service worker anterior ya excluía todo /demos de la navegación SPA.
  const target = '/demos/legal/' + slug;
  React.useEffect(() => { window.location.replace(target); }, [target]);
  return <main className="mx-auto max-w-3xl p-6">
    <a className="text-blue-600 underline" href={target}>
      {slug === 'privacidad' ? 'Abrir Política de Privacidad' : 'Abrir Términos y Condiciones'}
    </a>
  </main>;
}

function AppContent() {
  const { currentRoute } = useRouter();
  const pwaStatus = usePWA();
  const isPublicStore = currentRoute.type === 'public_store';
  const isStoreAdmin = currentRoute.type === 'store_admin';
  const isSuperAdmin = currentRoute.type === 'superadmin';
  const isClinicalPilot = currentRoute.type === 'clinical_pilot';
  const isClinicalReal = currentRoute.type === 'clinical_real';
  const isModular=currentRoute.type==='modular_workspace';
  if (currentRoute.type === 'legal') return <LegalRouteFallback slug={currentRoute.slug} />;

  return (
    <div
      className={`min-h-screen ${
        isPublicStore
          ? 'bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 selection:bg-amber-500 selection:text-white'
          : isStoreAdmin
          ? 'bg-slate-50 dark:bg-[#080d1a] text-slate-900 dark:text-slate-100 selection:bg-blue-600 selection:text-white'
          : 'bg-slate-50 dark:bg-[#080d1a] text-slate-900 dark:text-slate-100 selection:bg-amber-500 selection:text-white'
      } flex flex-col transition-colors`}
    >
      {/* Barra de navegación superior responsive - Excluida en tienda pública y en panel administrativo */}
      {!isPublicStore && !isStoreAdmin && !isSuperAdmin && !isClinicalPilot && !isClinicalReal && !isModular && (
        <Header pwaStatus={pwaStatus} onInstallClick={pwaStatus.install} />
      )}

      {/* Alerta toast de desconexión PWA */}
      <OfflineIndicator />

      {/* Contenido Dinámico de la Ruta Multi-Tenant */}
      <main className={isSuperAdmin ? "flex-1 w-full min-w-0" : isPublicStore || isStoreAdmin ? "flex-1 w-full" : "flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 lg:py-10"}>
        <RouteBoundary key={currentRoute.type}>
          <React.Suspense fallback={<RouteSkeleton kind={isPublicStore ? 'store' : (isStoreAdmin || isSuperAdmin) ? 'dashboard' : 'page'} />}>
            {currentRoute.type === 'home' && <PortalHome />}

            {currentRoute.type === 'login' && (
              <LoginView redirectPath={currentRoute.redirect} />
            )}

            {currentRoute.type === 'public_store' && (
              <PublicStoreView key={currentRoute.slug} slug={currentRoute.slug} />
            )}

            {currentRoute.type === 'superadmin' && <SuperAdminArea />}
            {isClinicalPilot && <SaludRecordsPanel />}
            {isModular && <ModularWorkspacePanel />}
            {currentRoute.type==='clinical_real' && <RealSaludRecordsPanel key={currentRoute.centreId} centreId={currentRoute.centreId}/>}

            {currentRoute.type === 'store_admin' && (
              <StoreAdminArea tenantId={currentRoute.tenantId} />
            )}

            {currentRoute.type === 'unauthorized' && (
              <UnauthorizedView
                reason={currentRoute.reason}
                attemptedPath={currentRoute.attemptedPath}
                requiredRole={currentRoute.requiredRole}
                userTenantId={currentRoute.userTenantId}
                targetTenantId={currentRoute.targetTenantId}
              />
            )}
          </React.Suspense>
        </RouteBoundary>
      </main>

      {/* Pie de página institucional - Excluido en tienda pública y en panel administrativo */}
      {!isPublicStore && !isStoreAdmin && !isSuperAdmin && !isClinicalPilot && !isClinicalReal && !isModular && <Footer />}
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <RouterProvider>
          <AppContent />
        </RouterProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
