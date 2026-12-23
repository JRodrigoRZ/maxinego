import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Store as StoreIcon,
  ShoppingBag,
  Utensils,
  CircleDot,
  Sparkles,
  ArrowRight,
  UserCheck,
  CheckCircle2,
  MessageCircle,
  Compass,
  ChevronDown,
  Shirt,
  Briefcase,
  HelpCircle,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { getPublicStores } from '../lib/multiTenantService';
import type { Store } from '../types';
import { loadInquiryChoice, saveInquiryChoice, type InquiryChoice } from '../lib/commercialInquiry';
import { ContactSection } from './ContactSection';
import { DashboardShowcaseSection } from './landing/DashboardShowcaseSection';
import { ThreeStepsDemoSection } from './landing/ThreeStepsDemoSection';
import { HeroDemoScreen } from './landing/HeroDemoScreen';
import { DemoSpotlight } from './landing/DemoSpotlight';
import { MotionToggle, useMotionPreference } from './landing/MotionToggle';
import { AgenteMaxShowcaseSection } from './landing/AgenteMaxShowcaseSection';
import { PlanesPreciosSection } from './landing/PlanesPreciosSection';
import { StoreDirectoryRail } from './landing/StoreDirectoryRail';
import { CommercialMaxWidget } from './landing/CommercialMaxWidget';
import { trackCommercialEvent } from '../lib/commercialTrackingService';

interface StoreCardMetadata {
  icon: React.ElementType;
  cat: string;
  badge: string;
  accentBg: string;
  accentBorder: string;
  accentText: string;
  iconBg: string;
  iconColor: string;
}

const getCardMetadata = (store: { slug?: string; store_type?: string; name?: string }): StoreCardMetadata => {
  const identifier = `${store.slug || ''} ${store.store_type || ''} ${store.name || ''}`.toLowerCase();

  if (store.store_type === 'billar') return {
    icon: CircleDot, cat: 'Billar', badge: 'Salón de billar',
    accentBg: 'bg-emerald-50 dark:bg-emerald-950/60',
    accentBorder: 'border-emerald-200 dark:border-emerald-700/60',
    accentText: 'text-emerald-700 dark:text-emerald-300',
    iconBg: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300',
    iconColor: 'text-emerald-700 dark:text-emerald-300',
  };

  // Vertical restaurante / gastronomía
  if (identifier.includes('roma') || identifier.includes('restaurante') || identifier.includes('gastronom')) {
    return {
      icon: Utensils,
      cat: 'Gastronomía & Restaurante',
      badge: 'Menú & Delivery',
      accentBg: 'bg-amber-50 dark:bg-amber-950/60',
      accentBorder: 'border-amber-200 dark:border-amber-700/60',
      accentText: 'text-amber-700 dark:text-amber-300',
      iconBg: 'bg-amber-100 text-amber-700 dark:bg-amber-950/80 dark:text-amber-300 dark:border dark:border-amber-700/50',
      iconColor: 'text-amber-700 dark:text-amber-300',
    };
  }

  // Vertical moda / boutique
  if (identifier.includes('milano') || identifier.includes('moda') || identifier.includes('boutique') || identifier.includes('ropa')) {
    return {
      icon: Shirt,
      cat: 'Moda & Boutique',
      badge: 'Colección & Calzado',
      accentBg: 'bg-rose-50 dark:bg-rose-950/60',
      accentBorder: 'border-rose-200 dark:border-rose-700/60',
      accentText: 'text-rose-700 dark:text-rose-300',
      iconBg: 'bg-rose-100 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300 dark:border dark:border-rose-700/50',
      iconColor: 'text-rose-700 dark:text-rose-300',
    };
  }

  // Vertical servicios profesionales / bienestar
  if (identifier.includes('zenit') || identifier.includes('spa') || identifier.includes('servicio') || identifier.includes('salud')) {
    return {
      icon: Sparkles,
      cat: 'Servicios Profesionales',
      badge: 'Citas & Atención',
      accentBg: 'bg-teal-50 dark:bg-teal-950/60',
      accentBorder: 'border-teal-200 dark:border-teal-700/60',
      accentText: 'text-teal-700 dark:text-teal-300',
      iconBg: 'bg-teal-100 text-teal-700 dark:bg-teal-950/80 dark:text-teal-300 dark:border dark:border-teal-700/50',
      iconColor: 'text-teal-700 dark:text-teal-300',
    };
  }

  // Comercio general por omisión
  return {
    icon: ShoppingBag,
    cat: 'Comercio General',
    badge: 'Catálogo Activo',
    accentBg: 'bg-blue-50 dark:bg-blue-950/60',
    accentBorder: 'border-blue-200 dark:border-blue-700/60',
    accentText: 'text-blue-700 dark:text-blue-300',
    iconBg: 'bg-blue-100 text-blue-700 dark:bg-blue-950/80 dark:text-blue-300 dark:border dark:border-blue-700/50',
    iconColor: 'text-blue-700 dark:text-blue-300',
  };
};

/**
 * Componente de logotipo oficial y auténtico para comercios en la vitrina.
 * Utiliza el logo oficial registrado en Supabase o el recurso auténtico local,
 * garantizando proporciones intactas, fondo nítido y visibilidad de alto contraste
 * en modo claro y modo oscuro.
 */
function StoreCardLogo({ store }: { store: Store }) {
  const localAsset = useMemo(() => {
    const slug = (store.slug || '').toLowerCase();
    const name = (store.name || '').toLowerCase();
    if (slug.includes('sushi') || name.includes('sushi')) {
      return '/assets/stores/sushibill-logo.webp';
    }
    if (slug.includes('gloria') || name.includes('gloria')) {
      return '/assets/stores/tienda-gloria-logo.png';
    }
    return null;
  }, [store.slug, store.name]);

  const candidateUrl = (store.logo_url && store.logo_url.trim()) || localAsset;
  const [currentSrc, setCurrentSrc] = useState<string | null>(candidateUrl);
  const [hasFailed, setHasFailed] = useState<boolean>(!candidateUrl);

  useEffect(() => {
    const nextUrl = (store.logo_url && store.logo_url.trim()) || localAsset;
    setCurrentSrc(nextUrl);
    setHasFailed(!nextUrl);
  }, [store.logo_url, localAsset]);

  const handleImageError = () => {
    if (currentSrc !== localAsset && localAsset) {
      setCurrentSrc(localAsset);
    } else {
      setHasFailed(true);
    }
  };

  if (!hasFailed && currentSrc) {
    return (
      <div className="w-10 h-10 rounded-lg bg-white border border-slate-200/90 dark:border-slate-700/70 shadow-xs overflow-hidden flex items-center justify-center p-1 shrink-0">
        <img
          src={currentSrc}
          alt={`Logotipo oficial de ${store.name}`}
          width={40}
          height={40}
          decoding="async"
          className="w-full h-full object-contain"
          onError={handleImageError}
          loading="lazy"
        />
      </div>
    );
  }

  return (
    <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-blue-600 via-indigo-600 to-blue-700 text-white font-black text-base flex items-center justify-center shadow-md shrink-0">
      {store.name.slice(0, 2).toUpperCase()}
    </div>
  );
}

/**
 * Avatar SVG exclusivo de Agente Max
 * Representa al robot asistente con el emblema MN en el pecho y visor digital cian.
 */
function AgenteMaxAvatar({ className = 'w-11 h-11' }: { className?: string }) {
  return (
    <div className={`relative ${className} shrink-0`}>
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full drop-shadow-md"
      >
        {/* Antena con luz cian pulsante */}
        <circle cx="32" cy="7" r="3" fill="#38BDF8" />
        <path d="M32 10V17" stroke="#94A3B8" strokeWidth="2.5" strokeLinecap="round" />
        
        {/* Auriculares / Orejeras */}
        <rect x="7" y="27" width="5" height="12" rx="2.5" fill="#38BDF8" />
        <rect x="52" y="27" width="5" height="12" rx="2.5" fill="#38BDF8" />
        
        {/* Cabeza metálica blanca redondeada */}
        <rect x="11" y="16" width="42" height="33" rx="14" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.5" />
        
        {/* Visor digital oscuro */}
        <rect x="16" y="22" width="32" height="18" rx="8" fill="#0B132B" />
        
        {/* Ojos cian expresivos y brillantes */}
        <circle cx="25" cy="30" r="3" fill="#38BDF8" />
        <circle cx="26" cy="29" r="1" fill="#FFFFFF" />
        <circle cx="39" cy="30" r="3" fill="#38BDF8" />
        <circle cx="40" cy="29" r="1" fill="#FFFFFF" />
        
        {/* Sonrisa digital sutil */}
        <path d="M29 35.5C30.5 36.8 33.5 36.8 35 35.5" stroke="#38BDF8" strokeWidth="1.5" strokeLinecap="round" />
        
        {/* Torso / Base con el logotipo de MAXINEGO (MN) */}
        <path d="M19 49C19 49 22 59 32 59C42 59 45 49 45 49H19Z" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1.2" />
        <text
          x="32"
          y="56.5"
          textAnchor="middle"
          fill="#2563EB"
          fontSize="6.5"
          fontWeight="900"
          fontFamily="system-ui, -apple-system, sans-serif"
          letterSpacing="-0.5"
        >
          MN
        </text>
      </svg>
      {/* Indicador de conexión en vivo */}
      <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-400 border-2 border-white dark:border-slate-900 shadow-sm" />
    </div>
  );
}

export const PortalHome: React.FC = () => {
  const { user, profile, signOut } = useAuth();
  const { navigate } = useRouter();
  const [stores, setStores] = useState<Store[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [landingMotionPaused, setLandingMotionPaused] = useState(false);
  const reduceLandingMotion = useMotionPreference();
  const [inquiryChoice, setInquiryChoice] = useState(loadInquiryChoice);
  const updateInquiryChoice = (choice: InquiryChoice) => {
    setInquiryChoice(choice);
    // Do not let an old shared-link selection override edits on refresh.
    const url = new URL(window.location.href);
    if (url.searchParams.has('plan') || url.searchParams.has('periodo')) {
      url.searchParams.delete('plan');
      url.searchParams.delete('periodo');
      window.history.replaceState(window.history.state, '', url);
    }
  };
  useEffect(() => {
    saveInquiryChoice(inquiryChoice);
  }, [inquiryChoice]);
  useEffect(() => {
    let mounted = true;
    setIsLoading(true);
    getPublicStores()
      .then((data) => {
        if (mounted) {
          setStores(data);
          setIsLoading(false);
        }
      })
      .catch((err) => {
        console.warn('[CentralBo PortalHome] Error al cargar comercios:', err);
        if (mounted) {
          setStores([]);
          setIsLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, []);

  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  // Escuchar hash en la URL para desplazamiento suave a secciones (ej. #faq, #carrusel-comercios, etc.)
  useEffect(() => {
    const handleHashNavigation = () => {
      const hash = window.location.hash.replace(/^#\/?/, '');
      if (hash) {
        const el = document.getElementById(hash);
        if (el) {
          if (hash === 'formulario-contacto') {
            // The home route is lazy; focus and jump after its form has mounted.
            el.focus({ preventScroll: true });
            el.scrollIntoView({ behavior: 'instant', block: 'start' });
          } else {
            setTimeout(() => {
              el.scrollIntoView({ behavior: 'smooth' });
            }, 150);
          }
        }
      }
    };

    handleHashNavigation();
    window.addEventListener('hashchange', handleHashNavigation);
    return () => window.removeEventListener('hashchange', handleHashNavigation);
  }, []);

  // The directory above the form changes height after loading. Re-align only
  // when the form still has focus and the visitor hasn't started interacting.
  const formAnchorUserMoved = useRef(false);
  useEffect(() => {
    if (isLoading) {
      const cancel = () => { formAnchorUserMoved.current = true; };
      const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
      events.forEach(event => window.addEventListener(event, cancel, { passive: true }));
      return () => events.forEach(event => window.removeEventListener(event, cancel));
    }

    if (window.location.hash !== '#formulario-contacto' || formAnchorUserMoved.current) return;
    const frame = window.requestAnimationFrame(() => {
      const formCard = document.getElementById('formulario-contacto');
      if (formCard && document.activeElement === formCard && window.location.hash === '#formulario-contacto') {
        formCard.scrollIntoView({ behavior: 'instant', block: 'start' });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isLoading]);

  const [mockupHighlightZone, setMockupHighlightZone] = useState<'brand' | 'whatsapp' | 'commission' | null>(null);

  const handleCreateStore = (origin: string = 'hero_cta') => {
    trackCommercialEvent('click_crear_mi_tienda', { origin });
    const contactSection = document.getElementById('formulario-contacto');
    if (contactSection) {
      contactSection.focus({ preventScroll: true });
      contactSection.scrollIntoView({ behavior: reduceLandingMotion ? 'instant' : 'smooth', block: 'start' });
      window.history.replaceState(window.history.state, '', '#formulario-contacto');
    } else if (user) {
      if (profile === 'store_admin' && user.tenantId) {
        navigate(`/admin/${user.tenantId}`);
      } else {
        navigate('/admin');
      }
    } else {
      navigate('/login');
    }
  };

  return (
    <main id="main-content" tabIndex={-1} className="w-full space-y-8 sm:space-y-16 lg:space-y-20 focus:outline-none">
      {/* ========================================================================= */}
      {/* 1. HERO — "Tu comercio local, ahora en digital."                           */}
      {/* ========================================================================= */}
      <section
        id="hero-section"
        className="w-full relative rounded-3xl sm:rounded-[2.5rem] overflow-hidden bg-[#F4F8FF] dark:bg-gradient-to-b dark:from-[#080d1f] dark:via-[#050916] dark:to-[#03050d] border border-blue-100/90 dark:border-blue-900/35 shadow-xl shadow-blue-900/5 dark:shadow-2xl p-4 sm:p-8 md:p-10 lg:p-12 xl:p-14 text-slate-900 dark:text-white transition-colors"
      >
        {/* Luces y Halos Ambientales: Atenuados y suaves en modo claro, intensos de neón en modo oscuro */}
        <div className="absolute -top-32 -left-32 w-96 h-96 bg-blue-400/10 dark:bg-cyan-500/20 rounded-full blur-[110px] pointer-events-none" />
        <div className="absolute top-1/4 -right-20 w-[600px] h-[600px] bg-indigo-400/10 dark:bg-blue-600/25 rounded-full blur-[130px] pointer-events-none" />
        <div className="absolute -bottom-24 left-1/4 w-80 h-80 bg-violet-400/10 dark:bg-purple-600/15 rounded-full blur-[110px] pointer-events-none" />
        <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-blue-500/[0.02] to-indigo-500/[0.03] dark:via-cyan-500/[0.03] dark:to-blue-500/[0.05] pointer-events-none" />

        {/* Textura de puntos sutil: apenas perceptible en modo claro, cibernética en modo oscuro */}
        <div
          className="absolute inset-0 opacity-40 dark:opacity-100 pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(rgba(37, 99, 235, 0.12) 1px, transparent 1px)',
            backgroundSize: '32px 32px',
          }}
        />

        {/* Estilos específicos y animaciones sutiles encapsuladas para el Hero */}
        <style>{`
          @keyframes heroFadeUp {
            from {
              opacity: 0;
              transform: translateY(12px);
            }
            to {
              opacity: 1;
              transform: translateY(0);
            }
          }

          @keyframes heroGleamSweep {
            0%, 70% {
              background-position: -200% center;
            }
            100% {
              background-position: 200% center;
            }
          }

          @keyframes heroCtaSheen {
            0%, 75% {
              transform: translateX(-160%) skewX(-20deg);
            }
            85%, 100% {
              transform: translateX(260%) skewX(-20deg);
            }
          }

          @keyframes floatSlow {
            0%, 100% {
              transform: translateY(0px);
            }
            50% {
              transform: translateY(-8px);
            }
          }

          .hero-anim-item-1 { animation: heroFadeUp 0.45s cubic-bezier(0.16, 1, 0.3, 1) 0.05s both; }
          .hero-anim-item-2 { animation: heroFadeUp 0.45s cubic-bezier(0.16, 1, 0.3, 1) 0.15s both; }
          .hero-anim-item-3 { animation: heroFadeUp 0.45s cubic-bezier(0.16, 1, 0.3, 1) 0.25s both; }
          .hero-anim-item-4 { animation: heroFadeUp 0.45s cubic-bezier(0.16, 1, 0.3, 1) 0.35s both; }
          .hero-anim-item-5 { animation: heroFadeUp 0.45s cubic-bezier(0.16, 1, 0.3, 1) 0.45s both; }
          .hero-anim-mockup { animation: heroFadeUp 0.55s cubic-bezier(0.16, 1, 0.3, 1) 0.35s both; }

          .hero-gradient-text-gleam {
            background-image: linear-gradient(110deg, #1769ff 0%, #2563eb 30%, #7c3aed 60%, #1769ff 100%);
            background-size: 250% 100%;
            animation: heroGleamSweep 8s ease-in-out infinite;
          }
          :is(.dark .hero-gradient-text-gleam) {
            background-image: linear-gradient(110deg, #38bdf8 0%, #60a5fa 30%, #a78bfa 60%, #38bdf8 100%);
          }

          .hero-cta-sheen-sweep {
            animation: heroCtaSheen 7s ease-in-out infinite;
          }

          @media (prefers-reduced-motion: reduce) {
            .hero-anim-item-1,
            .hero-anim-item-2,
            .hero-anim-item-3,
            .hero-anim-item-4,
            .hero-anim-item-5,
            .hero-anim-mockup,
            .hero-gradient-text-gleam,
            .hero-cta-sheen-sweep {
              animation: none !important;
              opacity: 1 !important;
              transform: none !important;
            }
          }
        `}</style>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 sm:gap-12 lg:gap-10 xl:gap-14 items-center relative z-10">
          {/* Columna Izquierda: Mensaje Comercial Claro, Directo y de Gran Escala */}
          <div className="lg:col-span-6 space-y-4 sm:space-y-7 text-left">
            {/* 1. Distintivo de identidad / Kicker elegante */}
            <div className="hero-anim-item-1 hidden sm:inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-blue-50/90 dark:bg-blue-950/70 border border-blue-200/80 dark:border-cyan-400/35 text-blue-700 dark:text-cyan-300 text-xs font-semibold tracking-wide shadow-2xs dark:shadow-[0_0_15px_rgba(34,211,238,0.2)] backdrop-blur-md">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-600 dark:bg-cyan-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-600 dark:bg-cyan-400" />
              </span>
              <span className="flex items-center gap-1.5 font-bold">
                <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-400" />
                Plataforma para comercios y negocios locales
              </span>
            </div>

            {/* 2. Titular Principal (Máximo contraste y legibilidad inmediata en Modo Claro y Modo Oscuro) */}
            <h1 className="hero-anim-item-2 text-[1.75rem] min-[390px]:text-3xl sm:text-4xl lg:text-5xl xl:text-[3.25rem] font-black tracking-tight text-[#14213D] dark:text-white leading-[1.12]">
              Tu negocio con{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#1769FF] via-[#2563EB] to-[#7C3AED] dark:from-cyan-400 dark:via-blue-400 dark:to-indigo-300 dark:drop-shadow-[0_0_25px_rgba(56,189,248,0.35)]">
                tienda digital propia,
              </span>{' '}
              pedidos por WhatsApp y agenda de citas.
            </h1>

            {/* 3. Subtítulo (Legible, nítido y balanceado) */}
            <p className="hero-anim-item-3 text-base sm:text-lg text-[#475569] dark:text-slate-300 leading-relaxed font-normal max-w-xl">
              Publicá tus productos o servicios con tu marca y compartí tu enlace. Tus clientes pueden enviarte pedidos por WhatsApp o solicitar una cita si activás la agenda.
            </p>

            {/* 4. Botones de Acción (CTAs Principales de Alto Contraste) */}
            <div className="hero-anim-item-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5 pt-1">
              <button
                type="button"
                onClick={handleCreateStore}
                className="group relative overflow-hidden inline-flex items-center justify-center gap-2.5 px-7 py-3.5 sm:py-4 rounded-xl bg-[#1769FF] hover:bg-[#0f5adb] active:bg-[#0d4ec2] text-white text-sm sm:text-base font-bold shadow-[0_4px_16px_rgba(23,105,255,0.28)] hover:shadow-[0_6px_22px_rgba(23,105,255,0.38)] active:scale-[0.98] transition-all duration-200 cursor-pointer min-h-[48px] dark:bg-gradient-to-r dark:from-blue-600 dark:via-blue-500 dark:to-cyan-500 dark:hover:from-blue-500 dark:hover:to-cyan-400 dark:shadow-[0_0_25px_rgba(37,99,235,0.45)] dark:hover:shadow-[0_0_35px_rgba(34,211,238,0.6)]"
              >
                <StoreIcon className="w-4 h-4 shrink-0" />
                <span>Crear mi tienda</span>
                <ArrowRight className="w-4 h-4 shrink-0 transition-transform duration-200 group-hover:translate-x-1" />
                <span className="hero-cta-sheen-sweep absolute inset-y-0 w-16 bg-gradient-to-r from-transparent via-white/30 to-transparent pointer-events-none" />
              </button>

              <a
                href="/demos"
                className="group inline-flex items-center justify-center gap-2 px-6 py-3.5 sm:py-4 rounded-xl bg-white hover:bg-slate-50 text-[#14213D] hover:text-[#1769FF] text-sm sm:text-base font-semibold border border-slate-200/90 hover:border-slate-300 shadow-xs backdrop-blur-md transition-all duration-200 cursor-pointer min-h-[48px] dark:bg-slate-900/70 dark:hover:bg-slate-800/90 dark:text-slate-200 dark:hover:text-white dark:border-slate-700/80 dark:hover:border-slate-500/80"
              >
                <Compass className="w-4 h-4 text-[#1769FF] dark:text-cyan-400 transition-transform duration-300 group-hover:rotate-45 shrink-0" />
                <span>Ver demos</span>
              </a>
            </div>

            {/* 5. Pilares de valor comercial interactivos con el mockup */}
            <div className="hero-anim-item-5 hidden sm:block pt-3 border-t border-slate-200/80 dark:border-slate-800/80">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
                {/* Pilar 1: Marca propia */}
                <div
                  onMouseEnter={() => setMockupHighlightZone('brand')}
                  onMouseLeave={() => setMockupHighlightZone(null)}
                  className={`group p-3 rounded-xl border transition-all duration-200 cursor-default ${
                    mockupHighlightZone === 'brand'
                      ? 'bg-blue-50/90 border-[#1769FF] ring-1 ring-[#1769FF]/50 shadow-sm dark:bg-blue-950/80 dark:border-cyan-400/80 dark:shadow-[0_0_15px_rgba(34,211,238,0.25)] dark:ring-cyan-400/60'
                      : 'bg-white border-slate-200/90 hover:border-blue-200 shadow-xs dark:bg-slate-900/60 dark:border-slate-800/80 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1.5">
                    <div
                      className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                        mockupHighlightZone === 'brand'
                          ? 'bg-[#1769FF] text-white dark:bg-cyan-500 dark:text-slate-950'
                          : 'bg-blue-50 text-[#1769FF] border border-blue-100 dark:bg-blue-900/50 dark:text-cyan-400 dark:border-blue-700/50'
                      }`}
                    >
                      <StoreIcon className="w-3.5 h-3.5" />
                    </div>
                    <h3 className="text-xs font-bold text-[#14213D] dark:text-white leading-tight">
                      Tu marca propia
                    </h3>
                  </div>
                  <p className="text-[11px] text-[#475569] dark:text-slate-400 leading-snug">
                    Logotipo, identidad visual y enlace web exclusivo para tu negocio.
                  </p>
                </div>

                {/* Pilar 2: Pedidos por WhatsApp */}
                <div
                  onMouseEnter={() => setMockupHighlightZone('whatsapp')}
                  onMouseLeave={() => setMockupHighlightZone(null)}
                  className={`group p-3 rounded-xl border transition-all duration-200 cursor-default ${
                    mockupHighlightZone === 'whatsapp'
                      ? 'bg-emerald-50/90 border-emerald-400/80 ring-1 ring-emerald-400/60 shadow-sm dark:bg-emerald-950/80 dark:border-emerald-400/80 dark:shadow-[0_0_15px_rgba(52,211,153,0.25)] dark:ring-emerald-400/60'
                      : 'bg-white border-slate-200/90 hover:border-emerald-200 shadow-xs dark:bg-slate-900/60 dark:border-slate-800/80 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1.5">
                    <div
                      className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                        mockupHighlightZone === 'whatsapp'
                          ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                          : 'bg-emerald-50 text-emerald-600 border border-emerald-100 dark:bg-emerald-900/50 dark:text-emerald-400 dark:border-emerald-700/50'
                      }`}
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                    </div>
                    <h3 className="text-xs font-bold text-[#14213D] dark:text-white leading-tight">
                      Pedidos por WhatsApp
                    </h3>
                  </div>
                  <p className="text-[11px] text-[#475569] dark:text-slate-400 leading-snug">
                    Tu cliente revisa el detalle y el total antes de enviarte el pedido.
                  </p>
                </div>

                {/* Pilar 3: Venta directa sin comisiones */}
                <div
                  onMouseEnter={() => setMockupHighlightZone('commission')}
                  onMouseLeave={() => setMockupHighlightZone(null)}
                  className={`group p-3 rounded-xl border transition-all duration-200 cursor-default ${
                    mockupHighlightZone === 'commission'
                      ? 'bg-purple-50/90 border-[#7C3AED] ring-1 ring-[#7C3AED]/50 shadow-sm dark:bg-blue-950/80 dark:border-cyan-400/80 dark:shadow-[0_0_15px_rgba(34,211,238,0.25)] dark:ring-cyan-400/60'
                      : 'bg-white border-slate-200/90 hover:border-purple-200 shadow-xs dark:bg-slate-900/60 dark:border-slate-800/80 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1.5">
                    <div
                      className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                        mockupHighlightZone === 'commission'
                          ? 'bg-[#7C3AED] text-white dark:bg-cyan-500 dark:text-slate-950'
                          : 'bg-purple-50 text-[#7C3AED] border border-purple-100 dark:bg-blue-900/50 dark:text-cyan-400 dark:border-blue-700/50'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    </div>
                    <h3 className="text-xs font-bold text-[#14213D] dark:text-white leading-tight">
                      Sin comisiones
                    </h3>
                  </div>
                  <p className="text-[11px] text-[#475569] dark:text-slate-400 leading-snug">
                    MaxiNego no cobra un porcentaje de tus ventas. El plan se contrata por separado.
                  </p>
                </div>
              </div>
            </div>

            {/* Chip de sesión activa si existe usuario */}
            {user && (
              <div className="p-3 rounded-xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 text-xs shadow-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <UserCheck className="w-4 h-4 text-[#1769FF] dark:text-cyan-400 shrink-0" />
                  <span className="text-slate-500 dark:text-slate-400">Conectado como:</span>
                  <span className="font-semibold text-[#14213D] dark:text-white truncate">{user.email}</span>
                </div>
                <div className="flex items-center gap-2">
                  {profile === 'store_admin' && (
                    <button
                      onClick={() => navigate('/admin')}
                      className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 transition cursor-pointer"
                    >
                      {user.tenantId ? 'Ir a mi tienda' : 'Elegir tienda'}
                    </button>
                  )}
                  <button
                    onClick={() => signOut()}
                    className="text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white transition cursor-pointer"
                  >
                    Salir
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Columna Derecha: Mockup de Computadora Portátil / Laptop con Badges Flotantes */}
          <div
            className="hidden md:block lg:col-span-6 relative hero-anim-mockup w-full max-w-xl mx-auto lg:max-w-none pt-4 pb-20 lg:pt-0"
          >
            {/* Halo ambiental suave y difuso detrás de la laptop */}
            <div className="absolute -inset-4 bg-gradient-to-tr from-blue-400/15 via-indigo-400/10 to-violet-400/15 dark:from-cyan-500/20 dark:via-blue-600/25 dark:to-purple-600/20 rounded-3xl blur-2xl pointer-events-none opacity-70 dark:opacity-80" />

            {/* ================================================================= */}
            {/* BADGE FLOTANTE 1 (Superior Derecho): Notificación WhatsApp        */}
            {/* ================================================================= */}
            <div className="absolute -top-4 -right-2 sm:-top-5 sm:-right-4 z-20 pointer-events-none bg-white/95 dark:bg-[#0D1527]/95 backdrop-blur-xl border border-emerald-200/90 dark:border-emerald-500/30 rounded-2xl p-2.5 sm:p-3 shadow-[0_10px_25px_rgba(16,185,129,0.12)] dark:shadow-[0_16px_35px_rgba(0,0,0,0.7),0_0_15px_rgba(16,185,129,0.15)] flex items-center gap-3 animate-[floatSlow_6s_ease-in-out_infinite]">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400 flex items-center justify-center border border-emerald-200 dark:border-emerald-500/40 shrink-0 shadow-xs">
                <MessageCircle className="w-5 h-5" />
              </div>
              <div className="text-left min-w-0 pr-1">
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                  <span>Pedidos en tiempo real</span>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400 animate-pulse" />
                </div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  Directo a tu WhatsApp
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  Notificación instantánea
                </div>
              </div>
            </div>

            {/* ================================================================= */}
            {/* BADGE FLOTANTE 2 (Lateral Izquierdo): 0% Comisiones              */}
            {/* ================================================================= */}
            <div className="absolute top-[48%] -left-4 lg:-left-7 z-20 pointer-events-none hidden sm:flex bg-white/95 dark:bg-[#0D1527]/95 backdrop-blur-xl border border-blue-200/90 dark:border-cyan-500/30 rounded-2xl p-2.5 sm:p-3 shadow-[0_10px_25px_rgba(20,33,61,0.08)] dark:shadow-[0_16px_35px_rgba(0,0,0,0.7),0_0_15px_rgba(6,182,212,0.15)] items-center gap-2.5 animate-[floatSlow_7s_ease-in-out_infinite_1s]">
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#1769FF] border border-blue-200 dark:bg-cyan-500/20 dark:text-cyan-400 dark:border-cyan-500/40 flex items-center justify-center shrink-0">
                <Zap className="w-4 h-4" />
              </div>
              <div className="text-left">
                <div className="text-xs font-bold text-[#14213D] dark:text-white leading-tight">
                  0% Comisiones
                </div>
                <div className="text-[10px] text-[#1769FF] dark:text-cyan-300 font-medium">
                  100% de tus ventas es tuyo
                </div>
              </div>
            </div>

            {/* ================================================================= */}
            {/* HARDWARE MOCKUP: Computadora Portátil / Laptop                     */}
            {/* ================================================================= */}
            <div className="relative">
              {/* Tapa Superior / Bisel de la Pantalla */}
              <div className="relative rounded-t-2xl sm:rounded-t-3xl bg-slate-100 dark:bg-[#0B1120] border-2 border-slate-300/80 dark:border-slate-700/80 shadow-2xl dark:shadow-[0_25px_60px_rgba(0,0,0,0.85)] dark:ring-1 dark:ring-white/10 overflow-hidden transition-colors">
                {/* Cámara Web en el centro del marco superior */}
                <div className="w-2 h-2 rounded-full bg-slate-400 dark:bg-slate-800 ring-1 ring-slate-300 dark:ring-slate-700 mx-auto mt-1.5 mb-1" />

                <HeroDemoScreen paused={landingMotionPaused} reduced={reduceLandingMotion} />
              </div>

              {/* Chasis Base de la Computadora Portátil (Keyboard deck & lip) */}
              <div className="relative h-3.5 sm:h-4 bg-gradient-to-b from-slate-200 via-slate-300 to-slate-400 dark:from-slate-700 dark:via-slate-800 dark:to-slate-900 rounded-b-xl border-t border-slate-300 dark:border-slate-700/80 shadow-[0_16px_35px_rgba(20,33,61,0.12)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.85)] transition-colors">
                {/* Muesca central para apertura de tapa */}
                <div className="w-20 sm:w-24 h-1.5 mx-auto bg-slate-400/80 dark:bg-slate-900 rounded-b-sm border-b border-slate-300 dark:border-slate-700/60" />
              </div>

              {/* ================================================================= */}
              {/* BADGE FLOTANTE 3 (Inferior Derecho): Agente Max Asistente IA     */}
              {/* ================================================================= */}
              <div className="absolute -bottom-20 -right-2 sm:-right-4 z-20 pointer-events-none bg-white/95 dark:bg-[#0D1527]/95 backdrop-blur-xl border border-blue-100 dark:border-blue-500/30 rounded-2xl p-3 sm:p-3.5 shadow-[0_16px_35px_rgba(20,33,61,0.12)] dark:shadow-[0_16px_40px_rgba(0,0,0,0.7),0_0_20px_rgba(59,130,246,0.2)] flex items-center gap-3 sm:gap-3.5 max-w-[280px] sm:max-w-xs animate-[floatSlow_8s_ease-in-out_infinite_2s]">
                <AgenteMaxAvatar className="w-11 h-11 sm:w-12 sm:h-12" />
                <div className="text-left min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-black text-[#14213D] dark:text-white truncate">
                      Conoce a Agente Max
                    </span>
                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-gradient-to-r from-blue-600 to-indigo-600 dark:from-blue-500 dark:to-cyan-400 text-white dark:text-slate-950 uppercase shadow-2xs">
                      IA
                    </span>
                  </div>
                  <p className="text-[11px] text-[#475569] dark:text-slate-300 leading-tight mt-0.5">
                    Ayudá a tus clientes a resolver dudas sobre lo que publicás en tu tienda.
                  </p>
                  <div className="flex items-center gap-1.5 mt-1 text-[10px] text-[#1769FF] dark:text-cyan-400 font-semibold">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400" />
                    <span>En nuevas tiendas, exclusivo de Pro</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Divisor Visual Sutil */}
      <div className="hidden sm:block w-full h-px bg-slate-200/70 dark:bg-[#16223b]" />

      {/* ========================================================================= */}
      {/* BLOQUE 1: ¿QUÉ ES MAXINEGO?                                               */}
      {/* Propósito comercial claro, sin repetir WhatsApp/0% comisiones del Hero     */}
      {/* ========================================================================= */}
      <ThreeStepsDemoSection />

      <DemoSpotlight paused={landingMotionPaused} />

      <div id="capacidades" className="scroll-mt-24">
        <DashboardShowcaseSection />
      </div>

      <AgenteMaxShowcaseSection />

      {/* Divisor Visual Sutil */}
      <div className="hidden sm:block w-full h-px bg-slate-200/70 dark:bg-[#16223b]" />

      {/* ========================================================================= */}
      {/* MÓDULO 6: PLANES, PRECIOS Y COMPARACIÓN COMERCIAL                          */}
      {/* MAXINEGO BASIC y PRO: duraciones, precios y ahorros oficiales              */}
      {/* ========================================================================= */}
      <PlanesPreciosSection choice={inquiryChoice} onChoiceChange={updateInquiryChoice} />

      {/* Divisor Visual Sutil */}
      <div className="hidden sm:block w-full h-px bg-slate-200/70 dark:bg-[#16223b]" />

      {/* ========================================================================= */}
      {/* BLOQUE 4: COMERCIOS EN MAXINEGO                                           */}
      {/* Vitrina unificada de comercios: mantiene todos los comercios reales,       */}
      {/* enlaces y movimiento, sin filtros por rubro.            */}
      {/* ========================================================================= */}
      <section
        id="carrusel-comercios"
        className="w-full space-y-2.5 md:space-y-4 scroll-mt-20"
      >
        {/* Anclas de compatibilidad para enlaces del Navbar y botones */}
        <div id="descubre-tiendas" className="scroll-mt-20" />
        <div id="comercios" className="scroll-mt-20" />

        {/* Encabezado comercial de la vitrina con explicación de tiendas independientes */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="max-w-3xl space-y-2">
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Comercios en MAXINEGO
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Explorá negocios locales. Cada comercio tiene su propio catálogo y atiende sus pedidos.
            </p>
          </div>

          <div className="flex items-center gap-1.5 self-start sm:self-auto">
          <span className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/50 self-start sm:self-auto shadow-2xs shrink-0">
            {isLoading ? 'Cargando comercios…' : `${stores.length} ${stores.length === 1 ? 'comercio activo' : 'comercios activos'}`}
          </span>
            {!reduceLandingMotion && (
              <MotionToggle
                id="control-movimiento-portada"
                paused={landingMotionPaused}
                subject="demos y tiendas"
                onToggle={() => setLandingMotionPaused(value => !value)}
              />
            )}
          </div>
        </div>

        {/* Listado de Tarjetas de Comercios */}
        {isLoading ? (
          <div className="flex max-w-full gap-3 overflow-hidden py-1" aria-label="Cargando comercios" role="status">
            {[1, 2, 3, 4, 5].map(i => (
              <div key={i} aria-hidden="true" className="h-[70px] w-48 shrink-0 rounded-xl border border-slate-200 bg-white dark:border-[#233657] dark:bg-[#0c152a] sm:w-56" />
            ))}
          </div>
        ) : stores.length === 0 ? (
          <div className="p-12 text-center rounded-2xl bg-white dark:bg-[#0d162b] border border-slate-200 dark:border-[#1c2a47] space-y-3">
            <StoreIcon className="w-12 h-12 text-slate-400 mx-auto" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              No hay comercios disponibles por el momento
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-300 max-w-md mx-auto">
              Sé el primer negocio en abrir su tienda online en MAXINEGO y llega a nuevos clientes.
            </p>
            <button
              type="button"
              onClick={() => handleCreateStore('vitrina_empty_state')}
              className="mt-2 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer shadow-xs transition"
            >
              <StoreIcon className="w-3.5 h-3.5" />
              <span>Crear mi tienda</span>
            </button>
          </div>
        ) : (
            <StoreDirectoryRail<Store>
              stores={stores}
              paused={landingMotionPaused}
              category={store => getCardMetadata(store).cat}
              logo={store => <StoreCardLogo store={store} />}
              onOpen={(store, event) => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.defaultPrevented || !store.slug) return;
                event.preventDefault();
                trackCommercialEvent('click_ver_tienda_catalogo', {
                  storeSlug: store.slug,
                  storeName: store.name,
                  origin: 'vitrina_card',
                });
                navigate(`/tienda/${store.slug}`);
              }}
            />
        )}
      </section>

      {/* Divisor Visual Sutil */}
      <div className="hidden sm:block w-full h-px bg-slate-200/70 dark:bg-[#16223b]" />

      {/* ========================================================================= */}
      {/* BLOQUE 5: PREGUNTAS FRECUENTES (FAQ)                                      */}
      {/* Preguntas comerciales y condiciones de activación                        */}
      {/* ========================================================================= */}
      <section id="faq" className="w-full space-y-3 md:space-y-8 scroll-mt-20">
        <div className="max-w-2xl space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-800/60 text-blue-700 dark:text-blue-300 text-xs font-bold uppercase tracking-wider">
            <HelpCircle className="w-3.5 h-3.5" />
            <span>Preguntas Frecuentes</span>
          </div>
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Respuestas a tus dudas sobre MAXINEGO
          </h2>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
            Conoce cómo funciona la plataforma, cómo publicar tu comercio local y cómo gestionar tus pedidos de manera ágil y directa.
          </p>
        </div>

        {/* Lista de Acordeón FAQ */}
        <div className="space-y-3 max-w-4xl">
          {[
            {
              q: '¿Qué es MAXINEGO y para qué tipo de negocios está pensado?',
              a: 'MAXINEGO es una plataforma desarrollada en Bolivia para que comercios locales, restaurantes, boutiques de moda, proveedores de servicios y emprendimientos puedan tener su propia vitrina digital, exhibir sus catálogos con fotos y precios, recibir pedidos por WhatsApp y, si habilitan su agenda, gestionar solicitudes de cita.',
            },
            {
              q: '¿MAXINEGO cobra comisiones o porcentajes por las ventas realizadas?',
              a: 'No. En MAXINEGO no cobramos ningún tipo de comisión sobre las ventas de tu negocio. El 100% del valor de cada producto o servicio vendido te pertenece. El plan de MaxiNego se paga por separado. El pago del pedido y la entrega se coordinan directamente con el comercio.',
            },
            {
              q: '¿Cómo reciben los comercios los pedidos de los clientes?',
              a: 'Cuando un cliente arma su compra en el catálogo online de tu comercio y presiona "Pedir ahora", el sistema genera automáticamente un mensaje ordenado con el detalle exacto de productos, cantidades, precios y total a pagar listo para que el cliente lo envíe al WhatsApp del comercio. Si ofrecés citas, el cliente elige un horario desde la agenda y la solicitud queda pendiente hasta que el negocio la confirme.',
            },
            {
              q: '¿Mis clientes necesitan descargar alguna app para ver mi catálogo o comprar?',
              a: 'No necesitan instalar ninguna aplicación obligatoria. Tu comercio cuenta con una dirección web propia (por ejemplo maxinego.app/tienda/tu-negocio) que abre al instante en cualquier teléfono o computadora. Además, gracias a su tecnología PWA, si tus clientes recurrentes lo desean, pueden añadirla como acceso directo en la pantalla de su teléfono con un solo toque.',
            },
            {
              q: '¿Puedo personalizar los horarios, categorías y disponibilidad de mis productos?',
              a: 'Sí. Cada comercio dispone de un panel de administración privado donde puedes cargar o pausar productos, modificar precios, definir horarios de atención, configurar zonas de entrega y actualizar las formas de pago aceptadas en cualquier momento.',
            },
            {
              q: '¿Cómo puedo solicitar la creación de mi tienda en MAXINEGO?',
              a: 'Abrí el formulario de alta, completá los datos de tu negocio y prepará una consulta por WhatsApp. Podés escribirnos las 24 horas, todos los días.',
            },
            {
              q: '¿Cómo pago y cuándo se activa mi tienda?',
              a: 'Pagás por transferencia bancaria y presentás el comprobante. MaxiNego verifica el abono en hasta 24 horas desde que recibe un comprobante legible. Si falta información o el pago no se puede confirmar, te avisamos. Una vez verificado, Administración confirma el pago por WhatsApp o correo electrónico e informa el inicio y el vencimiento del período. El período empieza el día de la confirmación, no el día de la transferencia. En el alta inicial, tu tienda queda en línea cuando Administración confirma el pago.',
              legal: true,
            },
          ].map((faq, index) => {
            const isOpen = openFaqIndex === index;
            return (
              <div
                key={index}
                className={`rounded-2xl border transition-all duration-200 overflow-hidden ${
                  isOpen
                    ? 'bg-white dark:bg-[#0d162b] border-blue-300 dark:border-blue-600/70 shadow-xs'
                    : 'bg-white/80 dark:bg-[#0d162b]/80 border-slate-200/80 dark:border-[#1c2a47] hover:border-slate-300 dark:hover:border-[#2b3c61]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setOpenFaqIndex(isOpen ? null : index)}
                  className="w-full p-5 sm:p-6 text-left flex items-center justify-between gap-4 cursor-pointer select-none"
                  aria-expanded={isOpen}
                >
                  <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug">
                    {faq.q}
                  </span>
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-200 ${
                      isOpen
                        ? 'rotate-180 bg-blue-50 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400'
                        : 'bg-slate-100 dark:bg-[#16223b] text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <ChevronDown className="w-4 h-4" />
                  </div>
                </button>

                {isOpen && (
                  <div className="px-5 pb-5 sm:px-6 sm:pb-6 pt-0 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed border-t border-slate-100 dark:border-[#16223b] mt-1 pt-3">
                    {faq.a}
                    {faq.legal && (
                      <> Consultá los <a className="underline underline-offset-2" href="/terminos-y-condiciones">Términos y Condiciones</a>.</>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Divisor Visual Sutil */}
      <div className="hidden sm:block w-full h-px bg-slate-200/70 dark:bg-[#16223b]" />

      {/* ========================================================================= */}
      {/* BLOQUE 6: CIERRE COMERCIAL Y CONTACTO                                     */}
      {/* Formulario íntegro de contacto con WhatsApp oficial y llamada clara a la acción */}
      {/* ========================================================================= */}
      <ContactSection choice={inquiryChoice} onChoiceChange={updateInquiryChoice} />
      <CommercialMaxWidget motionPaused={landingMotionPaused || reduceLandingMotion} onOpenForm={choice => {
        if (choice) updateInquiryChoice(choice);
        handleCreateStore('agente_max_comercial');
      }} />
    </main>
  );
};
