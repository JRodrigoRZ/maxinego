import React, { useEffect, useRef, useState } from 'react';
import {
  Store as StoreIcon,
  ShieldCheck,
  ArrowLeft,
  LogOut,
  ExternalLink,
  Home,
  Palette,
  ShoppingBag,
  Users,
  Tag,
  TrendingUp,
  Clock,
  Truck,
  CalendarClock,
  Share2,
  CircleDot,
  CreditCard,
  Package,
  Layers,
  Sparkles,
  ShieldAlert,
  Menu,
  X,
  Key,
  Ellipsis,
  HelpCircle,
  Gift,
  Stethoscope,
  Megaphone,
  MessageCircle,
  Link2,
} from 'lucide-react';
import { StorePicker } from './StorePicker';
import { StoreSession, useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { Store, StoreAdminTab } from '../types';
import { resolveStoreById, storeAccess } from '../lib/multiTenantService';
import { getStorePlan } from '../lib/storeAdminService';

// Subcomponentes del Panel Admin de Tienda (Módulo 4)
import { ChangePasswordModal } from './storeadmin/ChangePasswordModal';
import { adminCatalogLabel, InicioResumen } from './storeadmin/InicioResumen';
import { MiTiendaPerfil } from './storeadmin/MiTiendaPerfil';
import { StoreSettingsNav } from './storeadmin/StoreSettingsNav';
import { MiTiendaApariencia } from './storeadmin/MiTiendaApariencia';
import { MiTiendaHorarios } from './storeadmin/MiTiendaHorarios';
import { MiTiendaEnvios } from './storeadmin/MiTiendaEnvios';
import { MiTiendaProgramados } from './storeadmin/MiTiendaProgramados';
import { MiTiendaPagos } from './storeadmin/MiTiendaPagos';
import { useAdminPWA } from '../lib/pwaTenantService';
import { StoreAdminPWAInstallButton } from './storeadmin/StoreAdminPWAInstallButton';
import { MiTiendaContacto } from './storeadmin/MiTiendaContacto';
import { CatalogoProductos } from './storeadmin/CatalogoProductos';
import { MaxiNegoLogo } from './common/MaxiNegoLogo';
import { CatalogoCategorias } from './storeadmin/CatalogoCategorias';
import { CatalogoConfigEspecifica } from './storeadmin/CatalogoConfigEspecifica';
import { StoreAdminPedidos } from './storeadmin/StoreAdminPedidos';
import { StoreAdminClientes } from './storeadmin/StoreAdminClientes';
import { canViewSalud } from '../lib/saludAgenda';
import { canViewCustomerDirectory } from '../lib/customerDirectory';
import {fetchCrmPilotAvailability} from '../lib/crmPilotControl';
import {fetchConversaAvailability} from '../lib/conversaPilot';
import {inventoryAvailability} from '../lib/generalInventory';
import {fetchConnectAvailability} from '../lib/connectPilot';
import { MODULE_LAB_ID, NO_STORE_MODULES, fetchStoreModules, type StoreModules } from '../lib/storeModules';
import { StoreAdminPromociones } from './storeadmin/StoreAdminPromociones';
import { StoreAdminEstadisticas } from './storeadmin/StoreAdminEstadisticas';
import { StoreSubscription } from './SubscriptionLedger';
import { ThemeToggle } from './ThemeToggle';
import { PANEL_PUSH_PILOT_SLUG } from '../lib/panelPushPilot';
import { TIRCE_TRIAL_SLUG } from '../lib/panelTirceTrial';
import { TircePushTrial } from './storeadmin/TircePushTrial';
import { StoreWebPush } from './storeadmin/StoreWebPush';
import { StoreAlertSound } from './storeadmin/StoreAlertSound';

const StoreAdminReferidos = React.lazy(() => import('./storeadmin/StoreAdminReferidos').then(m => ({default:m.StoreAdminReferidos})));
const StoreAdminReferidosLive = React.lazy(() => import('./storeadmin/StoreAdminReferidosLive').then(m => ({default:m.StoreAdminReferidosLive})));
const StoreAdminSalud = React.lazy(() => import('./storeadmin/StoreAdminSalud').then(m => ({default:m.StoreAdminSalud})));
const StoreAdminBillar = React.lazy(() => import('./storeadmin/StoreAdminBillar').then(m => ({default:m.StoreAdminBillar})));
const StoreAdminConversa = React.lazy(() => import('./storeadmin/StoreAdminConversa').then(m => ({default:m.StoreAdminConversa})));
const StoreAdminConnect=React.lazy(()=>import('./storeadmin/StoreAdminConnect').then(m=>({default:m.StoreAdminConnect})));
const StoreAdminCrmMarketing = React.lazy(() => import('./storeadmin/StoreAdminCrmMarketing').then(m => ({default:m.StoreAdminCrmMarketing})));
const StoreAdminInventory=React.lazy(()=>import('./storeadmin/StoreAdminInventory').then(m=>({default:m.StoreAdminInventory})));
const StoreAdminFideliza = React.lazy(() => import('./storeadmin/StoreAdminFideliza').then(m => ({default:m.StoreAdminFideliza})));

interface StoreAdminAreaProps {
  tenantId?: string;
  initialStore?: Store;
  onBack?: () => void;
}

export const StoreAdminArea: React.FC<StoreAdminAreaProps> = props => {
  const { user, isLoading, signOut } = useAuth();
  const { navigate } = useRouter();
  const id = props.tenantId;
  if (isLoading) return <p role="status" className="p-8 text-center">Verificando acceso…</p>;
  const panel = <StorePanel key={user?.id + '/' + id} {...props} />;
  if (user?.profile !== 'store_admin' || !user.memberships || user.memberships.length < 2) return panel;

  if (!id) {
    return <StorePicker memberships={user.memberships} navigate={navigate} signOut={signOut} />;
  }
  const denied = (
    <div role="alert" className="mx-auto my-10 max-w-md p-6 text-center">
      <p>No se pudo confirmar tu acceso a esta tienda.</p>
      <button type="button" className="mt-4 text-blue-600 underline" onClick={() => navigate('/admin')}>Volver a mis tiendas</button>
    </div>
  );
  if (!storeAccess(user, id)) return denied;
  return <StoreSession key={user.id + '/' + id} tenantId={id} denied={denied}>{panel}</StoreSession>;
};

const StorePanel: React.FC<StoreAdminAreaProps> = ({
  tenantId,
  initialStore,
  onBack,
}) => {
  const { user, signOut, isLoading } = useAuth();
  const { navigate } = useRouter();

  const [activeTab, setActiveTab] = useState<StoreAdminTab>('inicio_resumen');
  const [store, setStore] = useState<Store | null>(initialStore || user?.store || null);
  const [loading, setLoading] = useState<boolean>(!initialStore && !user?.store);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const menuDialog = useRef<HTMLDialogElement>(null);
  const accountMenu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const dialog = menuDialog.current;
    if (!dialog) return;
    if (mobileMenuOpen && !dialog.open) dialog.showModal();
    if (!mobileMenuOpen && dialog.open) dialog.close();
    if (!mobileMenuOpen) return;
    const desktop = window.matchMedia('(min-width: 1024px)');
    const closeOnDesktop = () => { if (desktop.matches) setMobileMenuOpen(false); };
    desktop.addEventListener('change', closeOnDesktop);
    closeOnDesktop();
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, [mobileMenuOpen]);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState<boolean>(false);

  // El contexto del panel ya contiene el vínculo seleccionado.
  const activeTenantId =
    user?.profile === 'superadmin' ? (tenantId || user?.tenantId) : user?.tenantId;

  // Las autorizaciones se consultan al servidor y no se guardan en caché local.
  const [inventoryState,setInventoryState]=useState<{tenant:string;user:string;enabled:boolean}|null>(null);
  useEffect(()=>{
    if(!activeTenantId||!user?.id||store?.id!==activeTenantId||store.store_type!=='general'){setInventoryState(null);return;}
    const tenant=activeTenantId,uid=user.id;let req:AbortController|undefined;
    const refresh=()=>{req?.abort();const c=new AbortController();req=c;inventoryAvailability(tenant,c.signal).then(enabled=>{if(!c.signal.aborted)setInventoryState({tenant,user:uid,enabled})}).catch(()=>{if(!c.signal.aborted)setInventoryState(null)})};
    refresh();window.addEventListener('focus',refresh);return()=>{req?.abort();window.removeEventListener('focus',refresh)};
  },[activeTenantId,user?.id,store?.id,store?.store_type]);
  const [crmAvailability,setCrmAvailability]=useState<{tenant:string;user:string;enabled:boolean}|null>(null);
  useEffect(()=>{
    if(activeTenantId!==MODULE_LAB_ID||!user?.id){setCrmAvailability(null);return;}
    const tenant=activeTenantId,uid=user.id;let req:AbortController|undefined;
    const refresh=()=>{req?.abort();const c=new AbortController();req=c;fetchCrmPilotAvailability(tenant,c.signal).then(enabled=>{if(!c.signal.aborted)setCrmAvailability({tenant,user:uid,enabled})}).catch(()=>{if(!c.signal.aborted)setCrmAvailability(null)})};
    refresh();window.addEventListener('focus',refresh);const interval=window.setInterval(refresh,30000);
    return()=>{req?.abort();window.removeEventListener('focus',refresh);window.clearInterval(interval)};
  },[activeTenantId,user?.id]);
  const [conversaAvailability,setConversaAvailability]=useState<{tenant:string;user:string;enabled:boolean}|null>(null);
  useEffect(()=>{
    if(activeTenantId!==MODULE_LAB_ID||!user?.id){setConversaAvailability(null);return;}
    const tenant=activeTenantId,uid=user.id;let req:AbortController|undefined;
    const refresh=()=>{req?.abort();const c=new AbortController();req=c;fetchConversaAvailability(tenant,c.signal).then(enabled=>{if(!c.signal.aborted)setConversaAvailability({tenant,user:uid,enabled})}).catch(()=>{if(!c.signal.aborted)setConversaAvailability(null)})};
    refresh();window.addEventListener('focus',refresh);const interval=window.setInterval(refresh,30000);
    return()=>{req?.abort();window.removeEventListener('focus',refresh);window.clearInterval(interval)};
  },[activeTenantId,user?.id]);
  const [connectAvailability,setConnectAvailability]=useState<{tenant:string;user:string;enabled:boolean}|null>(null);
  useEffect(()=>{
    if(activeTenantId!==MODULE_LAB_ID||!user?.id){setConnectAvailability(null);return;}
    const tenant=activeTenantId,uid=user.id;let req:AbortController|undefined;
    const refresh=()=>{req?.abort();const c=new AbortController();req=c;fetchConnectAvailability(tenant,c.signal).then(enabled=>{if(!c.signal.aborted)setConnectAvailability({tenant,user:uid,enabled})}).catch(()=>{if(!c.signal.aborted)setConnectAvailability(null)})};
    refresh();window.addEventListener('focus',refresh);const interval=window.setInterval(refresh,30000);
    return()=>{req?.abort();window.removeEventListener('focus',refresh);window.clearInterval(interval)};
  },[activeTenantId,user?.id]);
  const [moduleState,setModuleState]=useState<{tenant:string,user:string,values:StoreModules}|null>(null);
  useEffect(()=>{
    if(!activeTenantId||!user?.id){setModuleState(null);return;}
    const tenant=activeTenantId,uid=user.id;let req:AbortController|undefined;
    const refresh=()=>{req?.abort();const c=new AbortController();req=c;fetchStoreModules(tenant,c.signal).then(values=>{if(!c.signal.aborted)setModuleState({tenant,user:uid,values})}).catch(()=>{if(!c.signal.aborted)setModuleState(null)})};
    refresh();window.addEventListener('focus',refresh);return()=>{req?.abort();window.removeEventListener('focus',refresh)};
  },[activeTenantId,user?.id]);

  useEffect(() => {
    let cancelled = false;
    if (activeTenantId) {
      if (!store || store.id !== activeTenantId) {
        setLoading(true);
        setStore(initialStore && initialStore.id === activeTenantId ? initialStore : null);
      }
      resolveStoreById(activeTenantId)
        .then((s) => {
          if (!cancelled && s) setStore(s);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else {
      setStore(null);
      setLoading(false);
    }
    return () => {
      cancelled = true;
    };
  }, [activeTenantId]);

  // Inyección reactiva del manifiesto PWA específico para la administración de este comercio
  useAdminPWA(
    store
      ? {
          tenantId: store.id,
          storeName: store.name,
          description: store.description,
        }
      : null
  );

  // Si la sesión aún está cargando o resolviendo el perfil, mostrar estado de carga limpio
  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] space-y-3">
        <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-slate-400 font-medium">
          Verificando credenciales de acceso al comercio...
        </p>
      </div>
    );
  }

  // Guardia de Seguridad Interna Multi-Tenant
  const isAuthorized =
    user &&
    (user.profile === 'superadmin' ||
      ((user.profile === 'store_admin' || !!user.tenantId) && (!tenantId || user.tenantId === tenantId)));

  if (!isAuthorized) {
    return (
      <div className="max-w-xl mx-auto p-6 sm:p-8 rounded-2xl bg-slate-900 border border-slate-800 text-center space-y-4 shadow-xl my-8">
        <div className="w-14 h-14 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400 mx-auto">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h2 className="text-lg sm:text-xl font-bold text-white">
          Acceso Restringido
        </h2>
        <p className="text-xs text-slate-300 leading-relaxed">
          No tienes permisos para acceder a la administración de este comercio. Por favor verifica tus credenciales de acceso o regresa a la página principal.
        </p>
        <button
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Regresar a MAXINEGO</span>
        </button>
      </div>
    );
  }

  if (!activeTenantId && user?.profile === 'superadmin') {
    return (
      <div className="max-w-xl mx-auto p-6 sm:p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-4 shadow-sm my-10">
        <div className="w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/40 flex items-center justify-center text-blue-600 dark:text-blue-400 mx-auto">
          <StoreIcon className="w-8 h-8" />
        </div>
        <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
          Seleccionar Tienda a Administrar
        </h2>
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          Como SuperAdmin Global, puedes administrar cualquier comercio existente accediendo desde la sección de <strong>Gestión de Tiendas</strong>.
        </p>
        <button
          onClick={() => navigate('/superadmin')}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition cursor-pointer shadow-xs"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Ir a Gestión de Tiendas</span>
        </button>
      </div>
    );
  }

  if (!loading && !store) {
    return (
      <div role="alert" className="p-8 text-center">
        No se pudo cargar la tienda.
        <button type="button" className="ml-2 underline" onClick={() => navigate((user?.memberships?.length ?? 0) > 1 ? '/admin' : '/')}>Volver</button>
      </div>
    );
  }
  if (loading || !store) {
    return (
      <div className="w-full py-20 flex flex-col items-center justify-center space-y-3">
        <div className="w-9 h-9 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">Cargando administración del comercio...</p>
      </div>
    );
  }

  const currentStore = store;
  const planInfo = getStorePlan(currentStore);
  const hasAgenda = currentStore.store_type === 'servicios' || currentStore.store_type === 'salud';
  const healthAgendaAccess=currentStore.store_type==='salud'&&currentStore.status==='activo'&&user?.profile==='store_admin'&&user?.tenantId===currentStore.id&&user?.storeRole==='admin';
  const catalogLabel = adminCatalogLabel(currentStore.store_type);
  const canReport = user?.profile === 'store_admin' && user.tenantId === currentStore.id && user.storeRole === 'admin';

  const modules = moduleState?.tenant===currentStore.id&&moduleState.user===user?.id?moduleState.values:NO_STORE_MODULES;
  const isLab=currentStore.id===MODULE_LAB_ID;
  const mayManageModules=canViewCustomerDirectory(user,currentStore.id,true);
  const canViewInventory=currentStore.store_type==='general'&&mayManageModules&&inventoryState?.tenant===currentStore.id&&inventoryState?.user===user?.id&&inventoryState?.enabled===true;
  const canViewCustomers=mayManageModules&&modules.clientes;
  const canViewFideliza=canViewCustomers&&modules.fideliza;
  const canViewCrm=canViewCustomers&&isLab&&crmAvailability?.tenant===currentStore.id&&crmAvailability?.user===user?.id&&crmAvailability?.enabled===true;
  const canViewConversa=isLab&&mayManageModules&&conversaAvailability?.tenant===currentStore.id&&conversaAvailability?.user===user?.id&&conversaAvailability?.enabled===true;
  const canViewConnect=isLab&&mayManageModules&&connectAvailability?.tenant===currentStore.id&&connectAvailability?.user===user?.id&&connectAvailability?.enabled===true;
  const canViewBillar=mayManageModules&&modules.billar;
  const canViewHealth=canViewSalud(user,currentStore);
  const canViewReferidos=mayManageModules&&modules.referidos;

  // Navegación jerárquica con grupos
  const isMiTiendaGroup = activeTab.startsWith('tienda_');
  const isCatalogoGroup = activeTab.startsWith('catalogo_') && !(hasAgenda && activeTab === 'catalogo_config_especifica');

  // Definición canónica de las opciones del menú
  const navMenuItems = [
    {
      id: 'inicio_resumen' as StoreAdminTab,
      label: 'Inicio',
      icon: Home,
      isActive: activeTab === 'inicio_resumen',
      onClick: () => {
        setActiveTab('inicio_resumen');
        setMobileMenuOpen(false);
      },
    },
    ...(canViewBillar&&currentStore.store_type==='billar' ? [{id:'billar' as StoreAdminTab,label:'Sala y reservas',icon:CircleDot,isActive:activeTab==='billar',onClick:()=>{setActiveTab('billar');setMobileMenuOpen(false);}}] : []),
    ...(hasAgenda ? [{
      id: 'catalogo_config_especifica' as StoreAdminTab,
      label: currentStore.store_type==='salud'&&!healthAgendaAccess?'Configurar agenda':'Agenda',
      icon: CalendarClock,
      isActive: activeTab === 'catalogo_config_especifica',
      onClick: () => { setActiveTab('catalogo_config_especifica'); setMobileMenuOpen(false); },
    }] : []),
    {
      id: 'tienda_perfil' as StoreAdminTab,
      label: 'Mi Tienda',
      icon: StoreIcon,
      isActive: isMiTiendaGroup,
      onClick: () => {
        if (!isMiTiendaGroup) setActiveTab('tienda_perfil');
        setMobileMenuOpen(false);
      },
    },
    {
      id: 'catalogo_productos' as StoreAdminTab,
      label: catalogLabel,
      icon: Package,
      isActive: isCatalogoGroup,
      onClick: () => {
        if (!isCatalogoGroup) setActiveTab('catalogo_productos');
        setMobileMenuOpen(false);
      },
    },
    {
      id: 'pedidos' as StoreAdminTab,
      label: 'Pedidos',
      icon: ShoppingBag,
      isActive: activeTab === 'pedidos',
      onClick: () => {
        setActiveTab('pedidos');
        setMobileMenuOpen(false);
      },
    },
    ...(canViewInventory ? [{id:'inventario' as StoreAdminTab,label:'Inventario',icon:Package,isActive:activeTab==='inventario',onClick:()=>{setActiveTab('inventario');setMobileMenuOpen(false);}}] : []),
    ...(canViewCustomers ? [{
      id: 'clientes' as StoreAdminTab,
      label: 'Clientes',
      icon: Users,
      isActive: activeTab === 'clientes',
      onClick: () => { setActiveTab('clientes'); setMobileMenuOpen(false); },
    }] : []),
    ...(canViewBillar&&currentStore.store_type!=='billar' ? [{id:'billar' as StoreAdminTab,label:isLab?'Billar (piloto)':'Billar',icon:CircleDot,isActive:activeTab==='billar',onClick:()=>{setActiveTab('billar');setMobileMenuOpen(false);}}] : []),
    ...(canViewHealth ? [{id:'salud' as StoreAdminTab,label:'Salud (piloto)',icon:Stethoscope,isActive:activeTab==='salud',onClick:()=>{setActiveTab('salud');setMobileMenuOpen(false);}}] : []),
    ...(canViewReferidos ? [{id: 'referidos' as StoreAdminTab,label:'Mis referidos',icon:Share2,isActive:activeTab==='referidos',onClick:()=>{setActiveTab('referidos');setMobileMenuOpen(false);}}] : []),
    ...(canViewConversa ? [{id:'conversa' as StoreAdminTab,label:'Conversa (piloto)',icon:MessageCircle,isActive:activeTab==='conversa',onClick:()=>{setActiveTab('conversa');setMobileMenuOpen(false);}}] : []),
    ...(canViewConnect ? [{id:'connect' as StoreAdminTab,label:'Connect (piloto)',icon:Link2,isActive:activeTab==='connect',onClick:()=>{setActiveTab('connect');setMobileMenuOpen(false);}}] : []),
    ...(canViewCrm ? [{id: 'crm' as StoreAdminTab,label:'CRM y Marketing',icon:Megaphone,isActive:activeTab==='crm',onClick:()=>{setActiveTab('crm');setMobileMenuOpen(false);}}] : []),
    ...(canViewFideliza ? [{id: 'fideliza' as StoreAdminTab,label:'Fideliza',icon:Gift,isActive:activeTab==='fideliza',onClick:()=>{setActiveTab('fideliza');setMobileMenuOpen(false);}}] : []),
    {
      id: 'promociones' as StoreAdminTab,
      label: 'Promociones',
      icon: Tag,
      isActive: activeTab === 'promociones',
      onClick: () => {
        setActiveTab('promociones');
        setMobileMenuOpen(false);
      },
    },
    {
      id: 'estadisticas' as StoreAdminTab,
      label: 'Estadísticas',
      icon: TrendingUp,
      isActive: activeTab === 'estadisticas',
      onClick: () => {
        setActiveTab('estadisticas');
        setMobileMenuOpen(false);
      },
    },
    ...(canReport ? [{
      id: 'suscripcion' as StoreAdminTab,
      label: 'Mi suscripción',
      icon: CreditCard,
      isActive: activeTab === 'suscripcion',
      onClick: () => {
        setActiveTab('suscripcion');
        setMobileMenuOpen(false);
      },
    }] : []),
  ];

  const renderSidebarContent = () => (
    <div className="flex min-h-0 flex-col h-full select-none bg-[#101B32]">
      {/* Top: Identidad del Comercio */}
      <div className="px-4 pt-4 pb-3 sm:px-5 sm:pt-6 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-[#3B82F6] text-white font-extrabold text-sm flex items-center justify-center flex-shrink-0 shadow-sm">
            {currentStore.name.slice(0, 2).toUpperCase()}
          </div>
          <div className="mt-3">
            <h2 className="text-base font-bold text-[#F8FAFC] tracking-tight leading-tight break-words">
              {currentStore.name}
            </h2>
            <p className="text-xs text-[#B8C6DA] font-medium mt-0.5">
              Panel de Administración
            </p>
          </div>
        </div>

        {/* Botón cerrar en drawer móvil */}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden min-h-11 min-w-11 flex shrink-0 items-center justify-center p-2 rounded-lg text-[#B8C6DA] hover:text-[#F8FAFC] hover:bg-[#17243D]"
          aria-label="Cerrar menú"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navegación Principal Estructural */}
      <nav aria-label="Panel del comercio" className="flex-1 min-h-0 px-3 py-2 space-y-1 overflow-y-auto overscroll-contain">
        {navMenuItems.map((item) => {
          const Icon = item.icon;

          return (
            <div key={item.id} className="space-y-0.5">
              <button
                type="button"
                onClick={item.onClick}
                aria-current={item.isActive ? 'page' : undefined}
                className={`w-full flex min-h-11 items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  item.isActive
                    ? 'bg-[#3B82F6] text-white shadow-xs'
                    : 'text-[#B8C6DA] hover:text-[#F8FAFC] hover:bg-[#17243D]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 flex-shrink-0" />
                  <span className="truncate">{item.label}</span>
                </div>
              </button>
            </div>
          );
        })}
      </nav>

      {/* Enlaces de Acción Inferior */}
      <div className="px-3 py-2 border-t border-[#263653] space-y-0.5">
        <button
          type="button"
          onClick={() => {
            if (typeof window !== 'undefined') {
              window.open('https://wa.me/59163527099?text=Hola%2C%20necesito%20ayuda%20con%20mi%20panel%20de%20MAXINEGO', '_blank', 'noopener,noreferrer');
            }
          }}
          className="w-full flex min-h-11 items-center gap-3 px-3.5 py-2 rounded-xl text-xs font-medium text-[#B8C6DA] hover:text-[#F8FAFC] hover:bg-[#17243D] transition cursor-pointer"
        >
          <HelpCircle className="w-4 h-4 text-[#B8C6DA]" />
          <span>Ayuda</span>
        </button>


      </div>

      {/* Identidad de MaxiNego, sin la denominación ni versión anteriores. */}
      <div className="flex shrink-0 items-center gap-2 px-4 py-3 border-t border-[#263653] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <MaxiNegoLogo size={24} />
        <span className="text-sm font-bold text-[#F8FAFC]">MaxiNego</span>
      </div>
    </div>
  );

  return (
    <div className="merchant-panel min-h-dvh flex w-full min-w-0 bg-[#F5F8FC] dark:bg-[#080F20] text-[#14213D] dark:text-[#F8FAFC] transition-colors">
      {/* 1. SIDEBAR ESTRUCTURAL OSCURO (Desktop) */}
      <aside className="w-60 flex-shrink-0 hidden lg:flex flex-col bg-[#101B32] border-r border-[#263653] text-[#B8C6DA] h-dvh sticky top-0">
        {renderSidebarContent()}
      </aside>

      <dialog
        ref={menuDialog}
        aria-label="Menú del comercio"
        onClose={() => setMobileMenuOpen(false)}
        className="fixed inset-y-0 left-0 m-0 h-dvh max-h-dvh w-64 max-w-[92vw] bg-[#101B32] text-[#B8C6DA] backdrop:bg-black/60"
      >
        {renderSidebarContent()}
      </dialog>

      {/* 2. ÁREA PRINCIPAL ADMINISTRATIVA */}
      <div className="flex-1 flex flex-col min-w-0 min-h-dvh">
        {/* CABECERA ADMINISTRATIVA */}
        <header className="min-h-14 sm:min-h-16 px-2.5 sm:px-5 lg:px-6 py-1.5 bg-white dark:bg-[#101B32] border-b border-[#DEE7F2] dark:border-[#263653] flex flex-col items-stretch lg:flex-row lg:items-center justify-between gap-1.5 sm:gap-3 sticky top-0 z-20 shadow-2xs">
          {/* Lado izquierdo: Toggle móvil + Identidad del Comercio */}
          <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0 lg:flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl min-w-11 min-h-11 shrink-0 text-[#475569] dark:text-[#B8C6DA] hover:bg-[#EEF4FF] dark:hover:bg-[#17243D] cursor-pointer"
              aria-label="Abrir menú"
              aria-haspopup="dialog"
              aria-expanded={mobileMenuOpen}
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Avatar Iniciales */}
            <div className="hidden w-9 h-9 rounded-xl bg-[#1769FF] dark:bg-[#3B82F6] sm:flex items-center justify-center text-white font-extrabold text-sm sm:text-base flex-shrink-0 shadow-2xs">
              {currentStore.name.slice(0, 2).toUpperCase()}
            </div>

            {/* Nombre y Badges Superiores */}
            <div className="min-w-0">
              <div className="flex flex-col sm:flex-row sm:items-center sm:gap-2">
                <h1 title={currentStore.name} className="text-sm sm:text-base font-extrabold text-[#14213D] dark:text-[#F8FAFC] truncate">
                  {currentStore.name}
                </h1>
                <span className="w-fit text-xs sm:text-[10px] font-semibold capitalize text-[#475569] dark:text-[#B8C6DA]">
                  {currentStore.store_type}
                </span>
                <span className="hidden sm:inline-block shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#EEF4FF] text-[#475569] border border-[#DEE7F2] dark:bg-[#17243D] dark:text-[#B8C6DA] dark:border-[#263653]">
                  Plan {planInfo.toUpperCase()}
                </span>
              </div>
              <p className="text-[11px] text-[#475569] dark:text-[#B8C6DA] mt-0.5 truncate hidden sm:block">
                Panel de Administración
              </p>
            </div>
          </div>

          {/* Lado derecho: Acciones de Cabecera (Instalar Panel, Ver Tienda, Salir, ThemeToggle) */}
          <div className="merchant-toolbar flex min-w-0 flex-wrap items-center justify-end gap-1 sm:gap-2 lg:shrink-0 lg:flex-nowrap border-t border-[#DEE7F2] pt-1 dark:border-[#263653] lg:border-0 lg:pt-0">
            {(user?.memberships?.length ?? 0) > 1 && (
              <button type="button" title="Cambiar de tienda" aria-label="Cambiar de tienda"
                className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white"
                onClick={() => navigate('/admin')}>
                <StoreIcon className="h-4 w-4" />
                <span className="hidden sm:inline">Cambiar tienda</span>
              </button>
            )}
            <StoreAdminPWAInstallButton
              storeName={currentStore.name}
              tenantId={currentStore.id}
              className="max-sm:!px-2 max-sm:[&>span]:hidden"
            />

            {currentStore.slug && (currentStore.store_type!=='salud'||currentStore.status==='activo') && (
              <button
                type="button"
                onClick={() => navigate(`/tienda/${currentStore.slug}`)}
                className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-[#EEF4FF] hover:bg-[#DEE7F2] text-[#1769FF] dark:bg-[#17243D] dark:hover:bg-[#1E2D4A] dark:text-[#3B82F6] border border-[#DEE7F2] dark:border-[#263653] text-xs font-semibold transition cursor-pointer shadow-2xs"
                title="Abrir vitrina de la tienda"
                aria-label="Ver tienda"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Ver Tienda</span>
              </button>
            )}

            <details ref={accountMenu} className="static lg:relative"
              onKeyDown={event => {
                if (event.key === 'Escape' && accountMenu.current?.open) {
                  accountMenu.current.open = false;
                  accountMenu.current.querySelector('summary')?.focus();
                }
              }}>
              <summary aria-label="Opciones de cuenta" className="flex min-h-11 min-w-11 list-none cursor-pointer items-center justify-center rounded-xl border border-[#DEE7F2] bg-white hover:bg-[#EEF4FF] dark:border-[#263653] dark:bg-[#17243D] [&::-webkit-details-marker]:hidden">
                <Ellipsis aria-hidden="true" className="size-5" />
              </summary>
              <div className="absolute right-2 lg:right-0 top-full z-30 mt-1 grid w-44 rounded-xl border border-[#DEE7F2] bg-white p-1 shadow-lg dark:border-[#263653] dark:bg-[#101B32]">
                <button type="button" id="btn-header-cambiar-password" className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-[#EEF4FF] dark:hover:bg-[#17243D]"
                  onClick={() => { if (accountMenu.current) accountMenu.current.open = false; setIsChangePasswordOpen(true); }}>
                  <Key aria-hidden="true" className="size-4" />Contraseña
                </button>
                <button type="button" className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-[#EEF4FF] dark:hover:bg-[#17243D]" onClick={() => signOut()}>
                  <LogOut aria-hidden="true" className="size-4" />Cerrar sesión
                </button>
              </div>
            </details>

            {user.id && (user.profile === 'superadmin' || (user.profile === 'store_admin' && user.tenantId === currentStore.id)) && (
              <><StoreAlertSound key={'sound/' + user.id + '/' + currentStore.id} accountId={user.id} tenantId={currentStore.id} agenda={hasAgenda} />
                {(currentStore.slug === PANEL_PUSH_PILOT_SLUG || (user.profile === 'superadmin' && currentStore.slug === TIRCE_TRIAL_SLUG && import.meta.env.VITE_PANEL_PUSH_TIRCE_PILOT === '1')) && <StoreWebPush key={'push/' + user.id + '/' + currentStore.id} tenantId={currentStore.id} configured={import.meta.env.VITE_PANEL_PUSH_UI === '1'} />}</>
            )}
            {user.profile === 'superadmin' && currentStore.slug === TIRCE_TRIAL_SLUG &&
              import.meta.env.VITE_PANEL_PUSH_TIRCE_PILOT === '1' && <TircePushTrial tenant={currentStore.id} />}
            <ThemeToggle />
          </div>
        </header>

        {/* CUERPO DEL PANEL ADMINISTRATIVO */}
        <main className="flex-1 min-w-0 p-2.5 sm:p-4 lg:p-5 w-full max-w-6xl mx-auto space-y-3 sm:space-y-3.5 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {/* Banner de SuperAdmin cuando está administrando una tienda seleccionada */}
          {(onBack || user?.profile === 'superadmin') && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 sm:p-3 rounded-xl bg-[#EEF4FF] dark:bg-[#17243D] border border-[#DEE7F2] dark:border-[#263653] text-[#14213D] dark:text-[#F8FAFC] text-xs shadow-2xs">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#1769FF] dark:text-[#3B82F6] flex-shrink-0" />
                <span>
                  Sesión SuperAdmin: Administrando <strong>{currentStore.name}</strong>.
                </span>
              </div>
              <button
                type="button"
                onClick={onBack ? onBack : () => navigate('/superadmin')}
                className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-0 px-2.5 py-1 rounded-lg bg-[#1769FF] hover:bg-blue-700 dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] text-white text-xs font-semibold transition cursor-pointer shadow-xs whitespace-nowrap self-start sm:self-auto"
              >
                <ArrowLeft className="w-3 h-3" />
                <span>Cambiar de Tienda</span>
              </button>
            </div>
          )}

          {/* Un solo menú para configurar la tienda, idéntico en escritorio y móvil. */}
          {isMiTiendaGroup && <StoreSettingsNav activeTab={activeTab} onNavigate={setActiveTab} />}

          {/* Una sola navegación del catálogo, sin duplicar el menú lateral. */}
          {isCatalogoGroup && (
            <nav aria-label="Opciones del catálogo" className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5 p-2 rounded-xl bg-white dark:bg-[#101B32] border border-[#DEE7F2] dark:border-[#263653]">
              {([
                { id: 'catalogo_productos', label: hasAgenda ? (currentStore.store_type==='salud'?'Consultas y productos':'Servicios y productos') : catalogLabel, Icon: Package },
                { id: 'catalogo_categorias', label: 'Categorías', Icon: Layers },
                ...(!hasAgenda ? [{ id: 'catalogo_config_especifica', label: 'Ajustes del catálogo', Icon: Sparkles }] : []),
              ] as { id: StoreAdminTab; label: string; Icon: typeof Package }[]).map(({ id, label, Icon }) => (
                <button key={id} type="button" aria-current={activeTab === id ? 'page' : undefined}
                  onClick={() => setActiveTab(id)}
                  className={'min-w-0 min-h-11 flex items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold ' +
                    (activeTab === id ? 'bg-blue-600 text-white' : 'text-[#475569] bg-slate-50 dark:bg-[#17243D] dark:text-[#B8C6DA] hover:bg-blue-50 dark:hover:bg-[#263653]')}>
                  <Icon className="size-4 shrink-0" aria-hidden />{label}
                </button>
              ))}
            </nav>
          )}

          {/* SUPERFICIE DE CONTENIDO ACTIVO */}
          {activeTab === 'inicio_resumen' ? (
            <InicioResumen key={currentStore.id} store={currentStore} onNavigateTab={setActiveTab} showBillar={canViewBillar} healthAgendaAccess={healthAgendaAccess} />
          ) : (
            <div
              key={currentStore.id}
              className="min-w-0 bg-white dark:bg-[#101B32] border border-[#DEE7F2] dark:border-[#263653] rounded-2xl sm:rounded-3xl p-3 sm:p-5 lg:p-6 shadow-2xs transition-colors"
            >
              {/* MI TIENDA */}
              {activeTab === 'tienda_perfil' && <MiTiendaPerfil store={currentStore} />}
              {activeTab === 'tienda_apariencia' && <MiTiendaApariencia key={currentStore.id + ':' + planInfo} store={currentStore} />}
              {activeTab === 'tienda_horarios' && <MiTiendaHorarios store={currentStore} />}
              {activeTab === 'tienda_envios' && <MiTiendaEnvios store={currentStore} />}
              {activeTab === 'tienda_programados' && <MiTiendaProgramados store={currentStore} />}
              {activeTab === 'tienda_pagos' && <MiTiendaPagos store={currentStore} />}
              {activeTab === 'tienda_contacto' && <MiTiendaContacto store={currentStore} />}

              {/* CATÁLOGO */}
              {activeTab === 'catalogo_productos' && <CatalogoProductos store={currentStore} />}
              {activeTab === 'catalogo_categorias' && <CatalogoCategorias store={currentStore} />}
              {activeTab === 'catalogo_config_especifica' && (
                <CatalogoConfigEspecifica store={currentStore} healthAgendaAccess={healthAgendaAccess} />
              )}

              {/* PEDIDOS */}
              {activeTab === 'pedidos' && <StoreAdminPedidos key={currentStore.id} store={currentStore} />}

              {activeTab === 'inventario' && (canViewInventory?<React.Suspense fallback={<p role="status">Cargando inventario…</p>}><StoreAdminInventory key={user?.id+':'+currentStore.id} tenantId={currentStore.id}/></React.Suspense>:<p role="status">Inventario no habilitado o acceso pendiente.</p>)}
              {activeTab === 'clientes' && canViewCustomers && user && <React.Fragment key={user.id + ':' + currentStore.id}><StoreAdminClientes store={currentStore} userId={user.id} fidelizaEnabled={canViewFideliza} /></React.Fragment>}

              {activeTab === 'connect' && !canViewConnect && <p role="status" className="p-6 text-slate-500">Connect no disponible o acceso pendiente de verificar.</p>}
              {activeTab === 'connect' && canViewConnect && user && <React.Suspense fallback={<p role="status" className="p-6 text-center">Cargando Connect…</p>}><StoreAdminConnect key={user.id+':'+currentStore.id} tenantId={currentStore.id} userId={user.id}/></React.Suspense>}
              {activeTab === 'conversa' && !canViewConversa && <p role="status" className="p-6 text-slate-500">Conversa no disponible o acceso pendiente de verificar.</p>}
              {activeTab === 'conversa' && canViewConversa && user && <React.Suspense fallback={<p role="status" className="p-6 text-center">Cargando Conversa…</p>}><StoreAdminConversa key={user.id+':'+currentStore.id} tenantId={currentStore.id} userId={user.id}/></React.Suspense>}
              {activeTab === 'crm' && !canViewCrm && <p role="status" className="p-6 text-slate-500">CRM pausado o acceso pendiente de verificar.</p>}
              {activeTab === 'crm' && canViewCrm && user && <React.Suspense fallback={<p role="status" className="p-6 text-center">Cargando CRM…</p>}><StoreAdminCrmMarketing key={user.id+':'+currentStore.id} store={currentStore} userId={user.id}/></React.Suspense>}
              {activeTab === 'fideliza' && canViewFideliza && user && <React.Suspense fallback={<p role="status" className="p-6 text-center">Cargando Fideliza…</p>}><StoreAdminFideliza key={user.id+':'+currentStore.id} store={currentStore} userId={user.id}/></React.Suspense>}

              {activeTab === 'salud' && canViewHealth && user && <React.Suspense fallback={<p role="status" className="p-6 text-center">Cargando Salud…</p>}><StoreAdminSalud key={user.id+':'+currentStore.id} store={currentStore} userId={user.id}/></React.Suspense>}

              {activeTab === 'billar' && canViewBillar && user && <React.Suspense fallback={<p role="status" className="p-6 text-center">Cargando Billar…</p>}><StoreAdminBillar key={user.id+':'+currentStore.id} store={currentStore} userId={user.id}/></React.Suspense>}

              {activeTab === 'referidos' && canViewReferidos && user && <React.Suspense fallback={<p role="status" className="p-6 text-center">Cargando Referidos…</p>}>{isLab?<StoreAdminReferidos key={user.id+':'+currentStore.id} store={currentStore} userId={user.id}/>:<StoreAdminReferidosLive key={user.id+':'+currentStore.id} store={currentStore} userId={user.id}/>}</React.Suspense>}

              {/* PROMOCIONES */}
              {activeTab === 'promociones' && <StoreAdminPromociones store={currentStore} />}

              {activeTab === 'suscripcion' && canReport && (
                <React.Fragment key={currentStore.id}>
                  <StoreSubscription tenantId={currentStore.id} plan={planInfo} />
                </React.Fragment>
              )}

              {/* ESTADÍSTICAS */}
              {activeTab === 'estadisticas' && <StoreAdminEstadisticas store={currentStore} />}
            </div>
          )}
        </main>

        {/* Modal de Cambio Seguro de Contraseña */}
        <ChangePasswordModal
          isOpen={isChangePasswordOpen}
          onClose={() => setIsChangePasswordOpen(false)}
        />
      </div>
    </div>
  );
};
