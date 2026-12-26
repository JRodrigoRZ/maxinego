import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  Store as StoreIcon,
  Users,
  CreditCard,
  TrendingUp,
  Activity,
  Settings,
  ArrowLeft,
  LogOut,
  ShieldAlert,
  Handshake,
  Megaphone,
  MessageCircle,
  Link2,
  Layers,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { SuperAdminSection } from '../types';
import { fetchSuperAdminStores } from '../lib/superadminService';
import { SuperAdminDashboard, type PaymentQueue } from './superadmin/SuperAdminDashboard';
import { SuperAdminStores } from './superadmin/SuperAdminStores';
import { SuperAdminUsers } from './superadmin/SuperAdminUsers';
import { SuperAdminPlans } from './superadmin/SuperAdminPlans';
import { SuperAdminSubscriptions } from './superadmin/SuperAdminSubscriptions';
import { SuperAdminActivity } from './superadmin/SuperAdminActivity';
import { SuperAdminSettings } from './superadmin/SuperAdminSettings';
import { ThemeToggle } from './ThemeToggle';
import { MaxiNegoLogo } from './common/MaxiNegoLogo';

const SuperAdminReferrals = React.lazy(()=>import('./superadmin/SuperAdminReferrals').then(m=>({default:m.SuperAdminReferrals})));

const SuperAdminCrmControl=React.lazy(()=>import('./superadmin/SuperAdminCrmControl').then(m=>({default:m.SuperAdminCrmControl})));

const SuperAdminConversaControl=React.lazy(()=>import('./superadmin/SuperAdminConversaControl').then(m=>({default:m.SuperAdminConversaControl})));

const SuperAdminModularWorkspaces=React.lazy(()=>import('./superadmin/SuperAdminModularWorkspaces').then(m=>({default:m.SuperAdminModularWorkspaces})));

const SuperAdminConnectControl=React.lazy(()=>import('./superadmin/SuperAdminConnectControl').then(m=>({default:m.SuperAdminConnectControl})));

interface MenuTabItem {
  id: SuperAdminSection;
  label: string;
  icon: React.ElementType;
}

const MENU_ITEMS: MenuTabItem[] = [
  { id: 'dashboard', label: 'Inicio', icon: LayoutDashboard },
  { id: 'comercios', label: 'Comercios', icon: StoreIcon },
  { id: 'espacios', label: 'Espacios de módulos', icon: Layers },
  { id: 'usuarios', label: 'Usuarios', icon: Users },
  { id: 'planes', label: 'Planes', icon: CreditCard },
  { id: 'suscripciones', label: 'Pagos y suscripciones', icon: TrendingUp },
  { id: 'referidos', label: 'Referidos (piloto)', icon: Handshake },
  { id: 'crm', label: 'CRM (piloto)', icon: Megaphone },
  { id: 'conversa', label: 'Conversa (piloto)', icon: MessageCircle },
  { id: 'connect', label: 'Connect (piloto)', icon: Link2 },
  { id: 'actividad', label: 'Actividad', icon: Activity },
  { id: 'configuracion', label: 'Configuración', icon: Settings },
];

export function SuperAdminNavigation({activeSection,onSelect}:{
  activeSection:SuperAdminSection;onSelect:(section:SuperAdminSection)=>void
}) {
  return <nav aria-label="Menú del SuperAdmin" className="min-w-0 rounded-xl border border-slate-200 bg-white p-2 shadow-sm dark:border-slate-800 dark:bg-slate-900">
    <label className="flex items-center gap-2 lg:hidden">
      <span className="shrink-0 text-xs font-bold text-slate-600 dark:text-slate-300">Sección</span>
      <select aria-label="Sección del SuperAdmin" className="min-h-11 min-w-0 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-2 text-base font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" value={activeSection} onChange={e=>onSelect(e.target.value as SuperAdminSection)}>
        {MENU_ITEMS.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
    </label>
    <div className="hidden flex-wrap gap-1 lg:flex">
      {MENU_ITEMS.map(item=>{
        const Icon=item.icon;
        const active=activeSection===item.id;
        return <button type="button" key={item.id} aria-current={active?'page':undefined} onClick={()=>onSelect(item.id)}
          className={'inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-xs font-semibold transition '+(active?'bg-blue-600 text-white':'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800')}>
          <Icon className="size-4 shrink-0" aria-hidden/>{item.label}
        </button>;
      })}
    </div>
  </nav>;
}

export function SuperAdminHeader({email,onPortal,onSignOut}:{email:string;onPortal:()=>void;onSignOut:()=>void}) {
  return (
      <header className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900 sm:p-3">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <MaxiNegoLogo size={36} />
          <div className="min-w-0">
            <h1 className="text-sm font-bold leading-tight text-slate-900 dark:text-white sm:text-base">MaxiNego | SuperAdmin</h1>
            <p title={email} className="truncate text-xs text-slate-600 dark:text-slate-400">{email}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" onClick={onPortal} title="Volver al portal" aria-label="Volver al portal principal" className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 text-slate-700 dark:border-slate-700 dark:text-slate-300"><ArrowLeft className="size-4" aria-hidden/><span className="hidden sm:inline text-xs font-semibold">Portal</span></button>
          <ThemeToggle className="!min-h-11 !min-w-11"/>
          <button type="button" onClick={onSignOut} title="Cerrar sesión" aria-label="Cerrar sesión" className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 text-slate-700 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300"><LogOut className="size-4" aria-hidden/><span className="hidden sm:inline text-xs font-semibold">Salir</span></button>
        </div>
      </header>
  );
}

export const SuperAdminArea: React.FC = () => {
  const { user, signOut } = useAuth();
  const { navigate } = useRouter();
  const [activeSection, setActiveSection] = useState<SuperAdminSection>('dashboard');
  const [initialQueue,setInitialQueue] = useState<PaymentQueue|undefined>();
  function selectSection(section:SuperAdminSection,queue?:PaymentQueue) {
    setInitialQueue(queue);
    setActiveSection(section);
    window.scrollTo({top:0,behavior:'instant'});
  }

  // Sincronización canónica inicial al ingresar al área SuperAdmin
  useEffect(() => {
    if (user?.profile !== 'superadmin') return;
    fetchSuperAdminStores().catch((err) => {
      console.warn('[MAXINEGO SuperAdmin] Error en sincronización inicial:', err);
    });
  }, [user?.profile]);

  // Guardia de Seguridad Interna: Disponible ÚNICAMENTE para SuperAdmin Global
  if (!user || user.profile !== 'superadmin') {
    return (
      <div className="max-w-xl mx-auto p-6 sm:p-8 rounded-2xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/50 text-center space-y-4 shadow-sm">
        <div className="w-14 h-14 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/40 flex items-center justify-center text-rose-600 dark:text-rose-400 mx-auto">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
          Acceso Restringido al SuperAdmin Global
        </h2>
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          Este panel está reservado exclusivamente para usuarios con el perfil de <strong>SuperAdmin Global</strong>.
          Los administradores de comercios y usuarios públicos tienen restringido el acceso.
        </p>
        <button
          onClick={() => navigate('/')}
          className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition cursor-pointer shadow-xs"
        >
          Volver al Portal Principal
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl space-y-3 px-2 py-3 sm:px-5 sm:py-4">
      <SuperAdminHeader email={user.email} onPortal={()=>navigate('/')} onSignOut={()=>signOut()}/>
      <div className="sticky top-0 z-30 bg-slate-50 py-1 dark:bg-[#080d1a]">
        <SuperAdminNavigation activeSection={activeSection} onSelect={selectSection}/>
      </div>

      {/* Contenido Dinámico de la Sección Seleccionada */}
      <section className={(activeSection==='dashboard'||activeSection==='referidos'||activeSection==='crm'||activeSection==='conversa'||activeSection==='connect'||activeSection==='espacios')?'min-w-0':'min-w-0 rounded-2xl bg-slate-900 border border-slate-800 p-2.5 sm:p-4 shadow-xs text-slate-100'}>
        {activeSection === 'dashboard' && (
          <SuperAdminDashboard onNavigateSection={selectSection} />
        )}

        {activeSection === 'comercios' && <SuperAdminStores />}
        {activeSection === 'espacios' && <React.Suspense fallback={<p role="status">Cargando espacios de módulos…</p>}><SuperAdminModularWorkspaces key={user.id}/></React.Suspense>}

        {activeSection === 'usuarios' && <SuperAdminUsers />}

        {activeSection === 'planes' && <SuperAdminPlans />}

        {activeSection === 'suscripciones' && <SuperAdminSubscriptions key={initialQueue??'all'} initialQueue={initialQueue} />}

        {activeSection === 'referidos' && <React.Suspense fallback={<p role="status">Cargando Referidos…</p>}><SuperAdminReferrals /></React.Suspense>}

        {activeSection === 'crm' && <React.Suspense fallback={<p role="status">Cargando control CRM…</p>}><SuperAdminCrmControl key={user.id}/></React.Suspense>}

        {activeSection === 'conversa' && <React.Suspense fallback={<p role="status">Cargando control Conversa…</p>}><SuperAdminConversaControl key={user.id}/></React.Suspense>}

        {activeSection === 'connect' && <React.Suspense fallback={<p role="status">Cargando control Connect…</p>}><SuperAdminConnectControl key={user.id}/></React.Suspense>}

        {activeSection === 'actividad' && <SuperAdminActivity />}

        {activeSection === 'configuracion' && <SuperAdminSettings />}
      </section>
    </div>
  );
};
