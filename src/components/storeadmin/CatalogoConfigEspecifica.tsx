import { isFutureSlot, validBookingDate, validBookingTime } from '../../lib/bookingTime';
import { CatalogNotice, useCatalogList } from '../CatalogRead';
import { staffForService } from '../../lib/serviceAssignments';
import { productPricing } from '../../lib/productPricing';
import {healthConfirmationWhatsApp} from '../../lib/appointmentWhatsApp';
import { appointmentEmail } from '../../lib/appointmentReceipt';
import React, { useState, useEffect } from 'react';
import { useBookingClock } from '../../lib/useBookingClock';
import { AgendaAvailability, AgendaReadNotice, useAgendaList } from './AgendaRead';
import { agendaRequestCounts, filterAgendaRequests, type AgendaView, type AppointmentFilter } from '../../lib/agendaWorkspace';
import {
  Sparkles,
  ChefHat,
  Shirt,
  UserCheck,
  Calendar,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Plus,
  Trash2,
  Save,
  Lock,
  Phone,
  Mail,
  User,
  Scissors,
  Check,
  Ban,
  CheckSquare,
  Square,
  ShieldCheck,
  Layers,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';
import {
  Store,
  RestaurantSettings,
  FashionSettings,
  GeneralSettings,
  ProfessionalItem,
  ProfessionalDaySchedule,
  ProfessionalAgendaSlot,
  ReservedTimeSlot,
  Product,
} from '../../types';
import {
  getRestaurantSettings,
  fetchRestaurantSettings,
  saveRestaurantSettings,
  getFashionSettings,
  fetchFashionSettings,
  saveFashionSettings,
  getGeneralSettings,
  fetchGeneralSettings,
  saveGeneralSettings,
  getStoreProfessionals,
  fetchAgendaProfessionals,
  createStoreProfessional,
  updateStoreProfessional,
  deleteStoreProfessional,
  getStoreReservedTimeSlots,
  fetchStoreAppointmentBlocks,
  createStoreAppointmentBlock,
  deleteStoreAppointmentBlock,
  getStoreAppointments,
  fetchStoreAppointments,
  noCachedHealthAppointments, fetchHealthAppointments,
  updateAppointmentStatus,
  getStoreProducts,
  fetchStoreProducts,
  agendaEntries, validProfessionalSchedule, getServiceDurationMinutes,
  createDefaultProfessionalSchedule,
} from '../../lib/storeAdminService';

interface CatalogoConfigEspecificaProps {
  store: Store;
  healthAgendaAccess?: boolean;
}

export const CatalogoConfigEspecifica: React.FC<CatalogoConfigEspecificaProps> = ({ store,healthAgendaAccess=false }) => (
  <CatalogoPorComercio key={store.id + '/' + store.store_type+'/'+healthAgendaAccess} store={store} healthAgendaAccess={healthAgendaAccess} />
);

const CatalogoPorComercio: React.FC<CatalogoConfigEspecificaProps> = ({ store,healthAgendaAccess=false }) => {
  const health=store.store_type==='salud';
  const healthPrivate=health&&!healthAgendaAccess;
  const [notification, setNotification] = useState<{ message: string; error: boolean } | null>(null);
  const showNotification = (message: string, error = false) => setNotification({ message, error });
  useEffect(() => {
    if (!notification || notification.error) return;
    const timer = setTimeout(() => setNotification(null), 3500);
    return () => clearTimeout(timer);
  }, [notification]);

  const [savingAgenda, setSavingAgenda] = useState(false);
  async function saveAgenda<T>(action: () => Promise<T>) {
    setSavingAgenda(true);
    setNotification(null);
    try {
      return await action();
    } finally {
      setSavingAgenda(false);
    }
  }

  // --------------------------------------------------------------------------
  // 1. VERTICAL SERVICIOS (Profesionales, Disponibilidad, Citas, Bloqueos)
  // --------------------------------------------------------------------------
  // Las copias locales sirven para consulta, nunca para certificar un turno libre.
  const agendaId = (store.store_type === 'servicios' || store.store_type === 'salud') ? store.id : '';
  const catalog = useCatalogList(agendaId, getStoreProducts, fetchStoreProducts);
  const services = catalog.items.filter(p => p.attributes?.is_service !== false);
  const staff = useAgendaList(agendaId, getStoreProfessionals, fetchAgendaProfessionals);
  const blocks = useAgendaList(agendaId, getStoreReservedTimeSlots, fetchStoreAppointmentBlocks);
  const requests = useAgendaList(agendaId, health?noCachedHealthAppointments:getStoreAppointments, health?fetchHealthAppointments:fetchStoreAppointments);
  const { items: professionals, setItems: setProfessionals } = staff;
  const { items: reservedSlots, setItems: setReservedSlots } = blocks;
  const { items: appointments, setItems: setAppointments } = requests;
  const agendaReady = staff.ready && blocks.ready && requests.ready;
  const [agendaView,setAgendaView] = useState<AgendaView>(healthPrivate?'staff':'requests');
  const [requestFilter,setRequestFilter] = useState<AppointmentFilter>('pending');
  const [requestLimit,setRequestLimit] = useState(12);
  const [requestsToday,setRequestsToday] = useState(false);
  const [onlyOccupied,setOnlyOccupied] = useState(true);
  const changeRequestFilter=(filter:AppointmentFilter)=>{setRequestFilter(filter);setRequestsToday(false);setRequestLimit(12)};


  // Configuración de catálogo independiente de las lecturas de agenda.
  useEffect(() => {
    let mounted = true;
    if (store.store_type === 'restaurante') {
      fetchRestaurantSettings(store.id).then((remoteRest) => {
        if (mounted && remoteRest) {
          setRestaurant(remoteRest);
        }
      });
    } else if (store.store_type === 'moda') {
      fetchFashionSettings(store.id).then((remoteFash) => {
        if (mounted && remoteFash) {
          setFashion(remoteFash);
        }
      });
    } else if ((store.store_type === 'general' || store.store_type === 'billar')) {
      fetchGeneralSettings(store.id).then((remoteGen) => {
        if (mounted && remoteGen) {
          setGeneral(remoteGen);
        }
      });
    }

    return () => {
      mounted = false;
    };
  }, [store.id, store.store_type]);

  // Profesional seleccionado para gestionar su agenda y disponibilidad
  const [selectedProfId, setSelectedProfId] = useState<string>(() => professionals[0]?.id || '');
  const currentProf = professionals.find((p) => p.id === selectedProfId) || professionals[0];
  // Daily consultation must not discard another professional's unsaved schedule.
  const [calendarProfId,setCalendarProfId]=useState('');
  const calendarProf=professionals.find(p=>p.id===calendarProfId) || professionals[0];
  useEffect(() => {
    setSelectedProfId(previous =>
      professionals.some(prof => prof.id === previous) ? previous : professionals[0]?.id || ''
    );
  }, [professionals]);

  // Estado local para editar horarios diferenciados por día del profesional
  const [editingSchedule, setEditingSchedule] = useState<ProfessionalDaySchedule[]>(() => {
    return currentProf?.schedule || createDefaultProfessionalSchedule();
  });

  // Estado local para editar servicios que puede realizar este profesional
  const [editingServiceIds, setEditingServiceIds] = useState<string[]>(() => {
    return currentProf?.serviceIds || [];
  });

  // Fecha para visualizar la agenda diaria del profesional
  const clock = useBookingClock();
  const { today: todayStr, tomorrow: tomorrowStr } = clock;
  const requestCounts = requests.ready ? agendaRequestCounts(appointments,todayStr) : null;
  const requestScope = requestsToday ? appointments.filter(a=>a.date===todayStr) : appointments;
  const scopedCounts = requests.ready ? agendaRequestCounts(requestScope,todayStr) : null;
  const filteredRequests = filterAgendaRequests(requestScope,requestFilter);
  const upcoming = requests.ready && currentProf ? appointments.filter(a =>
    a.professionalId === currentProf.id && a.status !== 'rejected' && a.status !== 'rechazada' &&
    isFutureSlot(a.date, a.time, clock)
  ).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)) : [];
  const [agendaDate, setAgendaDate] = useState<string>(todayStr);

  // Estados para nuevo profesional
  const [isAddingProf, setIsAddingProf] = useState(false);
  const [newProfName, setNewProfName] = useState('');
  const [newProfSpecialty, setNewProfSpecialty] = useState('');
  const [newProfPhone, setNewProfPhone] = useState('');

  // Sincronizar editor cuando cambia el profesional seleccionado
  useEffect(() => {
    if (currentProf) {
      setEditingSchedule(
        currentProf.schedule && currentProf.schedule.length === 7
          ? currentProf.schedule
          : createDefaultProfessionalSchedule()
      );
      setEditingServiceIds(currentProf.serviceIds || []);
      setBlockProfId(currentProf.id);
    }
  }, [selectedProfId, currentProf]);

  // Estados para nuevo bloqueo manual de horario (ej. citas externas para evitar doble reserva)
  const [blockProfId, setBlockProfId] = useState(currentProf?.id || professionals[0]?.id || '');
  const [blockDate, setBlockDate] = useState(todayStr);
  const [blockTime, setBlockTime] = useState('11:00');
  const [blockReason, setBlockReason] = useState('Cita Externa en Domicilio');

  const handleAddProfessional = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staff.ready || !newProfName.trim()) return;

    const defaultSchedule = createDefaultProfessionalSchedule([1, 2, 3, 4, 5], '09:00', '18:00', '13:00');
    // Los servicios se habilitan cuando el comercio los selecciona en la agenda.

    const res = await saveAgenda(() => createStoreProfessional(store.id, {
      name: newProfName.trim(),
      specialty: newProfSpecialty.trim() || 'Especialista',
      phone: newProfPhone.trim() || '',
      avatarUrl: '',
      isActive: true,
      serviceIds: [],
      schedule: defaultSchedule,
    }));

    if (res.success && res.professional) {
      const updated = [...professionals.filter((p) => p.id !== res.professional!.id), res.professional];
      setProfessionals(updated);
      setSelectedProfId(res.professional.id);
      setNewProfName('');
      setNewProfSpecialty('');
      setNewProfPhone('');
      setIsAddingProf(false);
      showNotification(`Selecciona los servicios que atiende ${res.professional.name} y guarda su agenda.`);
    } else {
      showNotification(res.error || 'Error al añadir profesional.', true);
    }
  };

  const handleToggleProfActive = async (id: string) => {
    if (!staff.ready || !catalog.ready) return;
    const target = professionals.find((p) => p.id === id);
    if (!target || !target.updated_at) {
      showNotification('Actualiza los profesionales antes de cambiar su estado.', true);
      return;
    }
    const newActive = !target.isActive;
    if (!newActive && !confirmScheduleChange({ ...target, isActive: false })) return;
    const res = await saveAgenda(() => updateStoreProfessional(store.id, id, {
      isActive: newActive, updated_at: target.updated_at,
    }));
    if (!res.success || !res.professional) {
      if (res.stale) staff.retry();
      showNotification(res.error || 'No se pudo actualizar el profesional.', true);
      return;
    }
    setProfessionals(prev => prev.map(p => p.id === id ? res.professional! : p));
  };

  const hasHistory = (id: string) => appointments.some(a => a.professionalId === id) ||
    reservedSlots.some(b => b.professionalId === id);

  const handleDeleteProf = async (id: string) => {
    if (hasHistory(id) || professionals.find(p => p.id === id)?.isActive) return;
    if (!agendaReady) return;
    if (professionals.length <= 1) {
      alert('Debe existir al menos un profesional en el establecimiento.');
      return;
    }
    if (window.confirm('¿Eliminar definitivamente este profesional desactivado sin citas ni bloqueos?')) {
      const res = await saveAgenda(() => deleteStoreProfessional(store.id, id));
      if (!res.success) {
        showNotification('No se pudo eliminar. Actualiza la agenda y comprueba si tiene citas o bloqueos.', true);
        staff.retry(); blocks.retry(); requests.retry();
        return;
      }
      const updated = professionals.filter((p) => p.id !== id);
      setProfessionals(updated);
      if (selectedProfId === id) {
        setSelectedProfId(updated[0]?.id || '');
      }
      showNotification('Profesional eliminado.');
    }
  };

  // Actualizar un día específico en el horario del profesional
  const handleScheduleDayChange = (
    dayOfWeek: number,
    field: 'isOpen' | 'startTime' | 'endTime',
    value: boolean | string
  ) => {
    setEditingSchedule((prev) =>
      prev.map((d) => (d.dayOfWeek === dayOfWeek ? { ...d, [field]: value } : d))
    );
  };

  // Habilitar o deshabilitar un servicio para el profesional
  const handleToggleServiceForProf = (serviceId: string) => {
    setEditingServiceIds((prev) =>
      prev.includes(serviceId)
        ? prev.filter((id) => id !== serviceId)
        : [...prev, serviceId]
    );
  };

  const confirmScheduleChange = (next: ProfessionalItem) => {
    const updated = professionals.map(person => person.id === next.id ? next : person);
    const affected = services.filter(service => service.status === 'activo' && service.is_available &&
      staffForService(service, professionals).length && !staffForService(service, updated).length);
    return !affected.length || window.confirm(
      affected.map(service => '«' + service.name + '»').join(', ') +
      (affected.length === 1 ? ' quedará' : ' quedarán') +
      ' sin reservas en línea. Las citas existentes se conservarán. ¿Quieres continuar?'
    );
  };

  // Guardar configuración de disponibilidad, horarios por día y servicios
  const handleSaveProfAvailability = async () => {
    if (!staff.ready || !catalog.ready || !currentProf) return;
    if (!validProfessionalSchedule(editingSchedule)) {
      showNotification('Revisa los días abiertos. La hora de inicio debe ser válida y anterior a la hora de fin.', true);
      return;
    }
    // Conservar las asignaciones ajenas a la lista visible, incluso si la consulta fue parcial.
    const visible = new Set(services.map(service => service.id));
    const serviceIds = [...new Set([...editingServiceIds, ...currentProf.serviceIds.filter(id => !visible.has(id))])];
    if (!confirmScheduleChange({ ...currentProf, schedule: editingSchedule, serviceIds })) return;
    const res = await saveAgenda(() => updateStoreProfessional(store.id, currentProf.id, {
      updated_at: currentProf.updated_at,
      schedule: editingSchedule,
      serviceIds,
    }, { professional: currentProf, products: catalog.items }));

    if (res.success && res.professional) {
      const updated = professionals.map((p) =>
        p.id === currentProf.id ? res.professional! : p
      );
      setProfessionals(updated);
      showNotification(`Agenda y servicios de ${currentProf.name} actualizados.`);
    } else {
      if (res.stale) staff.retry();
      showNotification(res.error || 'Error al guardar cambios.', true);
    }
  };

  const saveBlock = (slot: ReservedTimeSlot) => saveAgenda(async () => {
    const result = await createStoreAppointmentBlock(store.id, slot);
    if (result.conflict) {
      // Otra sesión pudo reservar la franja mientras el panel estaba abierto.
      requests.retry();
      blocks.retry();
    }
    return result;
  });

  const handleAddReservedSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agendaReady || !currentProf) return;
    if (!validBookingDate(blockDate) || !validBookingTime(blockTime) || !blockProfId) {
      showNotification('Selecciona profesional, fecha y hora del bloqueo.', true);
      return;
    }
    const newSlot: ReservedTimeSlot = {
      id: crypto.randomUUID(),
      tenant_id: store.id,
      professionalId: blockProfId,
      date: blockDate,
      time: blockTime,
      durationMinutes: 60,
      reason: blockReason.trim() || 'Bloqueo Manual / Cita Externa',
      isExternal: true,
    };

    const res = await saveBlock(newSlot);
    if (res.success && res.block) {
      setReservedSlots((prev) => [res.block!, ...prev.filter((s) => s.id !== res.block!.id)]);
      showNotification(
        `Horario ${blockTime} el ${blockDate} bloqueado correctamente para evitar doble reserva.`
      );
    } else {
      showNotification(res.error || 'Error al guardar el bloqueo de horario.', true);
    }
  };

  // Bloqueo rápido de una franja directamente desde la grilla de turnos
  const handleQuickBlockSlot = async (time: string) => {
    if (!agendaReady || !calendarProf) return;
    const newSlot: ReservedTimeSlot = {
      id: crypto.randomUUID(),
      tenant_id: store.id,
      professionalId: calendarProf.id,
      date: agendaDate,
      time,
      durationMinutes: agendaDuration,
      reason: 'Cita Externa / Bloqueo Manual',
      isExternal: true,
    };
    const res = await saveBlock(newSlot);
    if (res.success && res.block) {
      setReservedSlots((prev) => [res.block!, ...prev.filter((s) => s.id !== res.block!.id)]);
      showNotification(`Horario ${time} marcado como no disponible para ${calendarProf.name}.`);
    } else {
      showNotification(res.error || 'Error al guardar el bloqueo de horario.', true);
    }
  };

  const handleRemoveReservedSlot = async (id: string) => {
    if (!blocks.ready) return;
    const res = await saveAgenda(() => deleteStoreAppointmentBlock(store.id, id));
    if (!res.success) {
      showNotification(res.error || 'No se pudo actualizar la agenda.', true);
      return;
    }
    setReservedSlots((prev) => prev.filter((s) => s.id !== id));
    showNotification('Bloqueo de horario liberado.');
  };

  const handleUpdateAppointmentStatus = async (
    id: string,
    newStatus: 'confirmed' | 'rejected'
  ) => {
    if (!requests.ready || (newStatus === 'confirmed' && !agendaReady) || (health&&appointments.find(a=>a.id===id)?.healthConsentVersion!=='SALUD-AGENDA-1')) return;
    const res = await saveAgenda(() => updateAppointmentStatus(store.id, id, newStatus,!health));
    if (!res.success) {
      showNotification(res.error || 'No se pudo actualizar la agenda.', true);
      return;
    }
    setAppointments((prev) =>
      prev.map((a) => (a.id === id ? { ...a, status: newStatus } : a))
    );
    showNotification(
      `Cita ${newStatus === 'confirmed' ? 'confirmada' : 'rechazada'} por el profesional.`
    );
  };

  // Calcular turnos en tiempo real para la agenda del profesional en la fecha seleccionada
  const [agendaServiceId, setAgendaServiceId] = useState('');
  const assigned = services.filter(s => calendarProf?.serviceIds.includes(s.id) &&
    s.is_available && s.status === 'activo');
  const selectedService = assigned.find(s => s.id === agendaServiceId) ?? assigned[0];
  const agendaDuration = selectedService ? getServiceDurationMinutes(selectedService) : 60;
  const currentProfSlots: ProfessionalAgendaSlot[] = agendaReady && calendarProf
    ? agendaEntries(store.id, calendarProf, agendaDate, agendaDuration, reservedSlots, appointments)
        .filter(slot => slot.status !== 'disponible' || isFutureSlot(agendaDate, slot.time, clock))
    : [];

  // --------------------------------------------------------------------------
  // 2. VERTICAL RESTAURANTE
  // --------------------------------------------------------------------------
  const [restaurant, setRestaurant] = useState<RestaurantSettings>(() =>
    getRestaurantSettings(store.id)
  );

  const handleSaveRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await saveRestaurantSettings(store.id, restaurant);
    if (res.success) {
      showNotification('Ajustes gastronómicos guardados.');
    } else {
      showNotification(res.error || 'Error al guardar ajustes gastronómicos.', true);
    }
  };

  // --------------------------------------------------------------------------
  // 3. VERTICAL MODA
  // --------------------------------------------------------------------------
  const [fashion, setFashion] = useState<FashionSettings>(() =>
    getFashionSettings(store.id)
  );

  const handleSaveFashion = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await saveFashionSettings(store.id, fashion);
    if (res.success) {
      showNotification('Ajustes de moda y guía de tallas guardados.');
    } else {
      showNotification(res.error || 'Error al guardar ajustes de moda.', true);
    }
  };

  // --------------------------------------------------------------------------
  // 4. VERTICAL GENERAL
  // --------------------------------------------------------------------------
  const [general, setGeneral] = useState<GeneralSettings>(() =>
    getGeneralSettings(store.id)
  );

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await saveGeneralSettings(store.id, general);
    if (res.success) {
      showNotification('Ajustes generales del catálogo guardados.');
    } else {
      showNotification(res.error || 'Error al guardar ajustes generales.', true);
    }
  };

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#DEE7F2] dark:border-slate-800">
        <div>
          <h2 className="text-lg font-bold text-[#14213D] dark:text-white flex items-center gap-2">
            {(store.store_type === 'servicios' || store.store_type === 'salud') ? <Calendar className="w-5 h-5 text-[#1769FF] dark:text-indigo-400" /> : <Sparkles className="w-5 h-5 text-[#1769FF] dark:text-indigo-400" />}
            <span>{(store.store_type === 'servicios' || store.store_type === 'salud') ? 'Agenda y citas' : 'Configuración Específica de Catálogo'}</span>
          </h2>
          <p className="text-xs text-[#52627A] dark:text-slate-400 mt-0.5">
            {(store.store_type === 'servicios' || store.store_type === 'salud') ? 'Atendé solicitudes y organizá la disponibilidad de tus profesionales.' : <>
              Configuración adaptada para el modelo de negocio:{' '}
              <strong className="text-[#1769FF] dark:text-indigo-300 uppercase">{store.store_type}</strong>
            </>}
          </p>
        </div>
      </div>

      {notification && (
        <div role={notification.error ? 'alert' : 'status'}
          className={`fixed bottom-6 inset-x-4 mx-auto max-w-md z-[100] p-4 rounded-xl shadow-xl text-sm flex items-center gap-2 ${notification.error ? 'bg-red-50 text-red-900' : 'bg-emerald-50 text-emerald-900'}`}>
          {notification.error ? <AlertCircle className="w-5 shrink-0" /> : <CheckCircle2 className="w-5 shrink-0" />}
          <span>{notification.message}</span>
          <button type="button" className="ml-auto p-2" onClick={() => setNotification(null)}>Cerrar</button>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SECCIÓN ESPECIAL: TIENDA DE SERVICIOS                                */}
      {/* ==================================================================== */}
      {(store.store_type === 'servicios' || store.store_type === 'salud') && (
        <fieldset disabled={savingAgenda} aria-busy={savingAgenda} className="min-w-0 space-y-6">
          <div className="space-y-3">
            {health&&<p className="rounded-xl bg-amber-50 dark:bg-amber-950/40 p-3 text-sm text-amber-900 dark:text-amber-200">{healthPrivate?'Preparación privada o cuenta de configuración. No se admiten pacientes ni datos clínicos.':'Agenda administrativa real. No registres diagnósticos, notas clínicas ni expedientes.'}</p>}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Resumen de agenda">
              {[
                {label:'Solicitudes pendientes',value:requestCounts?.pending,action:()=>{changeRequestFilter('pending');setAgendaView('requests')}},
                {label:'Confirmadas hoy',value:requestCounts?.today,action:()=>{changeRequestFilter('confirmed');setRequestsToday(true);setAgendaView('requests')}},
                {label:'Profesionales activos',value:staff.ready?professionals.filter(p=>p.isActive).length:undefined,action:()=>setAgendaView('staff')},
                {label:'Bloqueos registrados',value:blocks.ready?reservedSlots.length:undefined,action:()=>setAgendaView('blocks')},
              ].filter((_,index)=>!healthPrivate||index>=2).map(item=><button type="button" key={item.label} onClick={item.action} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 text-left dark:border-slate-700 dark:bg-slate-900">
                <span className="block text-xs text-slate-600 dark:text-slate-300">{item.label}</span><strong className="block text-xl font-extrabold mt-1">{item.value ?? '—'}</strong>
              </button>)}
            </div>
            <nav aria-label="Vistas de agenda" className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 dark:border-slate-700 dark:bg-slate-900">
              {([{id:'requests',label:'Solicitudes',Icon:UserCheck},{id:'daily',label:'Agenda diaria',Icon:Calendar},{id:'staff',label:'Profesionales y horarios',Icon:User},{id:'blocks',label:'Bloqueos',Icon:Lock}] as const).filter(({id})=>!healthPrivate||id==='staff'||id==='blocks').map(({id,label,Icon})=>
                <button key={id} type="button" aria-pressed={agendaView===id} onClick={()=>setAgendaView(id)}
                  className={'flex min-h-12 min-w-0 items-center justify-center gap-1.5 rounded-lg px-2 text-xs sm:text-sm font-semibold text-center '+(agendaView===id?'bg-blue-600 text-white':'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800')}>
                  <Icon className="size-4 shrink-0" aria-hidden/>{label}
                </button>)}
            </nav>
          </div>
          <section hidden={agendaView!=='requests'} aria-label="Solicitudes de citas" className="space-y-3">
          {/* 5. Solicitudes de Citas Generales de Clientes */}
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-950/60 border border-[#DEE7F2] dark:border-slate-800 shadow-2xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-bold text-[#14213D] dark:text-slate-300 uppercase tracking-wider flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-[#1769FF] dark:text-indigo-400" />
                  <span>Solicitudes de citas</span>
                </h3>
                <p className="text-[11px] text-[#52627A] dark:text-slate-400 mt-0.5">
                  Revisa las solicitudes nuevas. Confirma o rechaza desde aquí.
                </p>
              </div>

              {requests.ready && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#EEF4FF] text-[#1769FF] border border-blue-100 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30">
                {appointments.filter((a) => a.status === 'pendiente' || a.status === 'pending').length} Pendientes
              </span>}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar solicitudes">
                {([
                  ['pending','Pendientes'],['confirmed','Confirmadas'],['rejected','Rechazadas'],['all','Todas']
                ] as const).map(([key,label])=><button key={key} type="button" aria-pressed={requestFilter===key}
                  onClick={()=>changeRequestFilter(key)} className={'min-h-11 rounded-xl px-3 text-xs font-semibold border '+(requestFilter===key?'bg-blue-600 border-blue-600 text-white':'border-slate-200 dark:border-slate-700')}>
                  {label}{scopedCounts ? ' ('+(key==='all'?requestScope.length:scopedCounts[key])+')':''}
                </button>)}
              </div>
              <button type="button" aria-pressed={requestsToday} onClick={()=>{setRequestsToday(v=>!v);setRequestLimit(12)}} className={'min-h-11 rounded-xl px-3 text-xs font-semibold border '+(requestsToday?'bg-blue-600 border-blue-600 text-white':'border-slate-200 dark:border-slate-700')}>Solo hoy</button>
              <button type="button" disabled={requests.status==='loading'} onClick={()=>requests.retry()} className="min-h-11 inline-flex items-center gap-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-50"><RefreshCw className="size-4" aria-hidden/>Actualizar citas</button>
            </div>
            <AgendaReadNotice label="citas" source={requests} />
            {!agendaReady && <AgendaAvailability sources={[staff,requests,blocks]}>{null}</AgendaAvailability>}
            <div className="space-y-2.5">
              {requests.ready && filteredRequests.length === 0 ? (
                <p className="text-sm text-[#52627A] dark:text-slate-400 py-3">
                  {requestsToday?'No hay citas de hoy con este filtro.':requestFilter==='pending'?'No hay solicitudes pendientes.':requestFilter==='all'?'No hay solicitudes de citas registradas aún.':'No hay citas en este estado.'}
                </p>
              ) : (
                filteredRequests.slice(0,requestLimit).map((apt) => (
                  <div
                    key={apt.id}
                    className={`p-3 rounded-xl border flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-2xs ${
                      apt.status === 'pendiente' || apt.status === 'pending'
                        ? 'bg-amber-50/70 border-amber-200 dark:bg-amber-950/20 dark:border-amber-500/40'
                        : apt.status === 'confirmada' || apt.status === 'confirmed'
                        ? 'bg-emerald-50/70 border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-500/30'
                        : 'bg-rose-50/70 border-rose-200 dark:bg-rose-950/20 dark:border-rose-500/30'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-[#14213D] dark:text-white">
                          {apt.serviceName}
                          {apt.durationMinutes ? ` (${apt.durationMinutes} min)` : ''}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md uppercase border ${
                            apt.status === 'pending' || apt.status === 'pendiente'
                              ? 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40'
                              : apt.status === 'confirmed' || apt.status === 'confirmada'
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/40'
                              : 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/40'
                          }`}
                        >
                          {apt.status === 'confirmed' || apt.status === 'confirmada'
                            ? 'Confirmada'
                            : apt.status === 'rejected' || apt.status === 'rechazada'
                            ? 'Rechazada'
                            : 'Pendiente'}
                        </span>
                      </div>

                      <div className="text-xs text-[#52627A] dark:text-slate-300 flex items-center gap-4 flex-wrap">
                        <span className="flex items-center gap-1 font-mono">
                          <Clock className="w-3.5 h-3.5 text-[#1769FF] dark:text-indigo-400" />
                          <span>Fecha: {apt.date} a las {apt.time}</span>
                        </span>
                        <span className="flex items-center gap-1">
                          <User className="w-3.5 h-3.5 text-[#52627A] dark:text-slate-400" />
                          <span>Profesional: <strong className="text-[#14213D] dark:text-white">{apt.professionalName}</strong></span>
                        </span>
                      </div>

                      <div className="text-[11px] text-[#52627A] dark:text-slate-400 flex items-center gap-x-3 gap-y-1 flex-wrap break-words">
                        <span>Cliente: <strong className="text-[#14213D] dark:text-slate-200">{apt.customerName}</strong></span>
                        <span>Tel: <strong className="text-emerald-600 dark:text-emerald-400">{apt.customerPhone}</strong></span>
                        <span className="inline-flex min-w-0 items-center gap-1 break-all">
                          <Mail aria-hidden className="size-3.5 shrink-0" />
                          {appointmentEmail(apt.customerEmail) || 'Sin correo registrado'}
                        </span>
                      </div>

                      {!health && apt.notes && (
                        <details className="text-xs text-[#52627A] dark:text-slate-400">
                          <summary className="cursor-pointer font-semibold">Ver nota de la solicitud</summary>
                          <p className="mt-1 whitespace-pre-wrap break-words">{apt.notes}</p>
                        </details>
                      )}
                    </div>

                    {/* Acciones para el Profesional */}
                    <div className="flex flex-wrap items-center gap-2 md:shrink-0 md:self-auto">
                      {staff.ready && apt.status!=='rejected' && apt.status!=='rechazada' && professionals.some(p=>p.id===apt.professionalId) && <button type="button"
                        className="min-h-11 rounded-xl border border-slate-200 px-3 text-xs font-semibold dark:border-slate-700"
                        onClick={()=>{setCalendarProfId(apt.professionalId);setAgendaDate(apt.date);setOnlyOccupied(true);setAgendaView('daily')}}>Ver turno</button>}
                      {health&&healthAgendaAccess&&apt.healthConsentVersion==='SALUD-AGENDA-1'&&healthConfirmationWhatsApp(apt.customerPhone,apt)&&<a className="min-h-11 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white" href={healthConfirmationWhatsApp(apt.customerPhone,apt)!} target="_blank" rel="noopener noreferrer">Avisar confirmación por WhatsApp</a>}
                      {health&&apt.healthConsentVersion!=='SALUD-AGENDA-1'?<span className="text-xs font-medium text-slate-600 dark:text-slate-300">Historial previo · solo lectura</span>:!requests.ready ? (
                      <span className="text-xs font-medium text-amber-800 dark:text-amber-300">Estado sin verificar</span>
                    ) : apt.status === 'pending' || apt.status === 'pendiente' ? (
                        <>
                          <button
                            type="button"
                          disabled={!agendaReady}
                          title={!agendaReady ? 'Verifica la agenda antes de confirmar' : undefined}
                            onClick={() => handleUpdateAppointmentStatus(apt.id, 'confirmed')}
                            className="inline-flex min-h-11 items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-2xs"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Confirmar Cita</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateAppointmentStatus(apt.id, 'rejected')}
                            className="inline-flex min-h-11 items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-600/20 dark:hover:bg-rose-600/30 dark:text-rose-300 dark:border-rose-500/40 text-xs font-semibold transition cursor-pointer shadow-2xs"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>Rechazar</span>
                          </button>
                        </>
                      ) : (
                        <span className="text-xs text-[#52627A] dark:text-slate-400 italic">
                          {apt.status === 'confirmed' || apt.status === 'confirmada' ? 'Cita Agendada' : 'Cita Desestimada'}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
            {filteredRequests.length>requestLimit && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span>Mostrando {requestLimit} de {filteredRequests.length}{requests.ready?'':' (sin verificar)'}</span>
              <button type="button" className="min-h-11 rounded-lg border px-3 font-semibold" onClick={()=>setRequestLimit(n=>n+12)}>Mostrar más citas</button>
            </div>}
          </div>
          </section>
          <section hidden={agendaView!=='daily'} aria-label="Agenda diaria" className="space-y-3">
          {/* 3. Agenda diaria por profesional */}
          {!calendarProf && !staff.ready && (
            <AgendaAvailability sources={[staff, requests, blocks]}>{null}</AgendaAvailability>
          )}
          {!calendarProf && staff.ready && <p className="rounded-xl border border-dashed p-4 text-sm">No hay profesionales registrados. <button type="button" onClick={()=>setAgendaView('staff')} className="underline font-semibold">Configurar profesionales</button></p>}
          {calendarProf && (
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-950/60 border border-[#DEE7F2] dark:border-slate-800 shadow-2xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-[#DEE7F2] dark:border-slate-800">
                <div>
                  <h3 className="text-xs font-bold text-[#1769FF] dark:text-indigo-300 uppercase tracking-wider flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#1769FF] dark:text-indigo-400" />
                    <span>Agenda diaria de {calendarProf.name}</span>
                  </h3>
                  <p className="text-[11px] text-[#52627A] dark:text-slate-400 mt-0.5">
                  Consulta los turnos de la fecha seleccionada y gestiona las solicitudes.
                  </p>
                </div>

                {/* Selector de fecha de agenda */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAgendaDate(todayStr)}
                    className={`min-h-11 px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                      agendaDate === todayStr
                        ? 'bg-[#1769FF] text-white border-[#1769FF] dark:bg-indigo-600 dark:border-indigo-500 shadow-2xs'
                        : 'bg-white text-[#52627A] border-[#DEE7F2] hover:bg-[#F8FAFC] dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700 dark:hover:border-slate-600'
                    }`}
                  >
                    Hoy
                  </button>
                  <button
                    type="button"
                    onClick={() => setAgendaDate(tomorrowStr)}
                    className={`min-h-11 px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                      agendaDate === tomorrowStr
                        ? 'bg-[#1769FF] text-white border-[#1769FF] dark:bg-indigo-600 dark:border-indigo-500 shadow-2xs'
                        : 'bg-white text-[#52627A] border-[#DEE7F2] hover:bg-[#F8FAFC] dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700 dark:hover:border-slate-600'
                    }`}
                  >
                    Mañana
                  </button>
                  <input
                    type="date" aria-label="Fecha de la agenda"
                    value={agendaDate}
                    onChange={(e) => e.target.value && setAgendaDate(e.target.value)}
                    className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs font-mono focus:outline-none focus:border-[#1769FF]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-2">
                <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-semibold">Profesional
                  <select aria-label="Profesional de la agenda" value={calendarProf.id} onChange={e=>setCalendarProfId(e.target.value)} className="min-h-11 min-w-0 max-w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900">
                    {professionals.map(p=><option key={p.id} value={p.id}>{p.name}{p.isActive ? '' : ' (Pausado)'}</option>)}
                  </select>
                </label>
                <button type="button" onClick={()=>{setBlockProfId(calendarProf.id);setBlockDate(agendaDate);setAgendaView('blocks')}} className="min-h-11 rounded-xl border border-slate-200 px-3 text-xs font-semibold dark:border-slate-700">Gestionar bloqueos</button>
              </div>
              <CatalogNotice label="servicios" source={catalog} />
              <AgendaAvailability sources={[staff, requests, blocks, {status:catalog.status,retry:()=>void catalog.reload()}]}>
              {assigned.length ? (
                <label className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                  Servicio para calcular turnos
                  <select className="max-w-full rounded-lg border bg-white p-2 dark:bg-slate-900"
                    value={selectedService?.id} onChange={e => setAgendaServiceId(e.target.value)}>
                    {assigned.map(s => <option key={s.id} value={s.id}>
                      {s.name} · {getServiceDurationMinutes(s)} min
                    </option>)}
                  </select>
                </label>
              ) : <p className="text-xs">Sin servicio activo asignado. Vista de referencia de 60 minutos para bloqueos.</p>}
                {/* Leyenda de Estados Obligatorios */}
                <div className="flex items-center gap-4 flex-wrap text-[11px] p-2.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-900/60 border border-[#DEE7F2] dark:border-slate-800">
                  <span className="text-[#52627A] dark:text-slate-400 font-semibold">Estados de Agenda:</span>
                  <span className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span>
                    <strong>Disponible</strong> ({currentProfSlots.filter((s) => s.status === 'disponible').length})
                  </span>
                  <span className="flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block"></span>
                    <strong>Pendiente</strong> ({currentProfSlots.filter((s) => s.status === 'pendiente').length})
                  </span>
                  <span className="flex items-center gap-1.5 text-[#1769FF] dark:text-blue-300">
                    <span className="w-2.5 h-2.5 rounded-full bg-blue-500 inline-block"></span>
                    <strong>Confirmada</strong> ({currentProfSlots.filter((s) => s.status === 'confirmada').length})
                  </span>
                  <span className="flex items-center gap-1.5 text-rose-700 dark:text-rose-300">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block"></span>
                    <strong>Bloqueada / Externa</strong> ({currentProfSlots.filter((s) => s.status === 'bloqueada').length})
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2" aria-label="Filtrar turnos">
                  {[false,true].map(occupied=><button type="button" key={String(occupied)} aria-pressed={onlyOccupied===occupied}
                    onClick={()=>setOnlyOccupied(occupied)} className={'min-h-10 rounded-xl px-3 text-xs font-semibold border '+(onlyOccupied===occupied?'bg-blue-600 text-white border-blue-600':'border-slate-200 dark:border-slate-700')}>
                    {occupied?'Citas y bloqueos':'Todos los turnos'}
                  </button>)}
                </div>
                {/* Grilla interactiva de turnos de la agenda */}
                {currentProfSlots.length === 0 ? (
                  <div className="p-6 rounded-xl bg-[#F8FAFC] dark:bg-slate-900/40 border border-dashed border-[#DEE7F2] dark:border-slate-800 text-center space-y-1">
                    <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                      No hay turnos configurados para {calendarProf.name} en esta fecha ({agendaDate})
                    </p>
                    <p className="text-[11px] text-[#52627A] dark:text-slate-400">
                      Verifica que el día de la semana esté habilitado en la sección "Disponibilidad y Horarios".
                    </p>
                  </div>
                ) : onlyOccupied && currentProfSlots.every(s=>s.status==='disponible') ? (
                  <div className="p-4 text-sm text-slate-600 dark:text-slate-300 rounded-xl border border-dashed"><p>No hay citas ni bloqueos en esta fecha.</p>
                    <button type="button" className="mt-2 min-h-10 underline font-semibold" onClick={()=>setOnlyOccupied(false)}>Ver turnos disponibles</button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {currentProfSlots.filter(s=>!onlyOccupied || s.status!=='disponible').map((slot) => {
                      const isAvailable = slot.status === 'disponible';
                      const isPending = slot.status === 'pendiente';
                      const isConfirmed = slot.status === 'confirmada';
                      const isBlocked = slot.status === 'bloqueada';

                      return (
                        <div
                      key={slot.appointment?.id ?? slot.reservedSlot?.id ?? slot.time}
                          className={`p-3 rounded-xl border flex flex-col justify-between gap-2 transition shadow-2xs ${
                            isAvailable
                              ? 'bg-[#F8FAFC] dark:bg-slate-900/70 border-emerald-200 dark:border-emerald-500/30'
                              : isPending
                              ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-500/50'
                              : isConfirmed
                              ? 'bg-blue-50/70 dark:bg-blue-950/25 border-blue-200 dark:border-blue-500/40'
                              : 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-200 dark:border-rose-500/30'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-sm font-bold text-[#14213D] dark:text-white">
                              {slot.time}
                            </span>
                            <span
                              className={`text-[9px] font-bold px-2 py-0.5 rounded uppercase tracking-wider border ${
                                isAvailable
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/40'
                                  : isPending
                                  ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40'
                                  : isConfirmed
                                  ? 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-500/20 dark:text-blue-300 dark:border-blue-500/40'
                                  : 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/40'
                              }`}
                            >
                              {slot.status === 'bloqueada'
                                ? slot.reason?.includes('Externa')
                                  ? 'Cita Externa'
                                  : 'Bloqueado'
                                : slot.status}
                            </span>
                          </div>

                          {/* Detalles del turno según estado */}
                          <div className="text-[11px] min-h-[32px]">
                            {isAvailable && (
                              <p className="text-[#52627A] dark:text-slate-400">
                                Turno libre para solicitudes de clientes desde la tienda.
                              </p>
                            )}

                            {isPending && slot.appointment && (!health||slot.appointment.healthConsentVersion==='SALUD-AGENDA-1') && (
                              <div className="space-y-0.5 text-amber-900 dark:text-amber-200">
                                <p className="font-semibold text-[#14213D] dark:text-white truncate">
                                  {slot.appointment.customerName}
                                </p>
                                <p className="text-[10px] text-amber-800 dark:text-amber-300/90 truncate">
                                  {slot.appointment.serviceName} • Tel: {slot.appointment.customerPhone}
                                </p>
                              </div>
                            )}

                            {isConfirmed && slot.appointment && (
                              <div className="space-y-0.5 text-blue-900 dark:text-blue-200">
                                <p className="font-semibold text-[#14213D] dark:text-white truncate">
                                  {slot.appointment.customerName}
                                </p>
                                <p className="text-[10px] text-blue-800 dark:text-blue-300/90 truncate">
                                  {slot.appointment.serviceName} • Confirmada
                                </p>
                              </div>
                            )}

                            {isBlocked && (
                              <div className="space-y-0.5 text-rose-800 dark:text-rose-300">
                                <p className="text-[10px] text-[#52627A] dark:text-slate-300 truncate">
                                  Motivo: {slot.reason || 'Bloqueo manual'}
                                </p>
                                <p className="text-[9px] text-rose-600 dark:text-rose-400">
                                  No visible ni solicitante en tienda pública
                                </p>
                              </div>
                            )}
                          </div>

                          {/* Acciones para el turno */}
                          <div className="pt-2 border-t border-[#DEE7F2] dark:border-slate-800/80 flex items-center justify-end gap-1.5">
                            {isAvailable && (
                              <button
                                type="button"
                                onClick={() => handleQuickBlockSlot(slot.time)}
                                className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-600/20 dark:hover:bg-rose-600/30 dark:text-rose-300 dark:border-rose-500/30 text-[10px] font-semibold flex items-center gap-1 transition cursor-pointer shadow-2xs"
                                title="Bloquear este horario para citas externas"
                              >
                                <Lock className="w-3 h-3" />
                                <span>+ Cita Externa / Bloqueo</span>
                              </button>
                            )}

                            {isPending && slot.appointment && (!health||slot.appointment.healthConsentVersion==='SALUD-AGENDA-1') && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdateAppointmentStatus(slot.appointment!.id, 'confirmed')
                                  }
                                  className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold flex items-center gap-1 transition cursor-pointer shadow-2xs"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>Confirmar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdateAppointmentStatus(slot.appointment!.id, 'rejected')
                                  }
                                  className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-600/20 dark:hover:bg-rose-600/30 dark:text-rose-300 dark:border-rose-500/30 text-[10px] font-semibold flex items-center gap-1 transition cursor-pointer shadow-2xs"
                                >
                                  <Ban className="w-3 h-3" />
                                  <span>Rechazar</span>
                                </button>
                              </>
                            )}

                            {isBlocked && slot.reservedSlot?.professionalId === calendarProf.id && (
                              <button
                                type="button"
                                onClick={() => handleRemoveReservedSlot(slot.reservedSlot!.id)}
                                className="px-2 py-1 rounded-lg bg-white hover:bg-slate-50 text-[#52627A] border border-[#DEE7F2] dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 text-[10px] font-semibold flex items-center gap-1 transition cursor-pointer shadow-2xs"
                              >
                                <span>Liberar bloqueo de las {slot.reservedSlot.time}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </AgendaAvailability>
            </div>
          )}

          </section>
          <section hidden={agendaView!=='staff'} aria-label="Profesionales y horarios" className="space-y-3">
          {/* 1. Profesionales del Establecimiento */}
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-950/60 border border-[#DEE7F2] dark:border-slate-800 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-[#14213D] dark:text-slate-300 uppercase tracking-wider flex items-center gap-2">
                  <User className="w-4 h-4 text-[#1769FF] dark:text-indigo-400" />
                  <span>Profesionales del establecimiento</span>
                </h3>
                <p className="text-[11px] text-[#52627A] dark:text-slate-400 mt-0.5">
                  Selecciona un profesional para configurar su agenda individual, horarios por día y servicios
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-[#52627A] dark:text-slate-400 font-mono">
                  {staff.ready && <>{professionals.length} registrados</>}
                </span>
                <button type="button" disabled={!staff.ready} onClick={staff.retry}
                  className="text-xs underline" title="Descartar cambios pendientes y volver a leer la agenda">
                  Actualizar profesionales
                </button>
                <button
                  type="button"
                  disabled={!staff.ready}
                  onClick={() => setIsAddingProf(!isAddingProf)}
                  className="px-3 py-1.5 rounded-xl bg-[#EEF4FF] dark:bg-indigo-600/20 border border-blue-100 dark:border-indigo-500/40 text-[#1769FF] dark:text-indigo-300 hover:bg-[#DEE7F2] dark:hover:bg-indigo-600/30 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer shadow-2xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isAddingProf ? 'Cancelar' : 'Nuevo Profesional'}</span>
                </button>
              </div>
            </div>

            {/* Formulario para añadir nuevo profesional */}
            <CatalogNotice label="servicios" source={catalog} />
            <AgendaReadNotice label="profesionales" source={staff} />

            {staff.ready && isAddingProf && (
              <form
                onSubmit={handleAddProfessional}
                className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-900/90 border border-[#DEE7F2] dark:border-indigo-500/30 space-y-3 animate-fadeIn"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-[#1769FF] dark:text-indigo-300">
                  <Plus className="w-4 h-4" />
                  <span>Registrar Nuevo Profesional en MAXINEGO</span>
                </div>
                <p className="text-xs">Después de guardarlo, selecciona los servicios que atenderá en su agenda.</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    required
                    placeholder="Nombre completo..."
                    value={newProfName}
                    onChange={(e) => setNewProfName(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-white dark:bg-slate-950 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs focus:outline-none focus:border-[#1769FF]"
                  />
                  <input
                    type="text"
                    placeholder="Especialidad (ej. Fisioterapia, Barbería)..."
                    value={newProfSpecialty}
                    onChange={(e) => setNewProfSpecialty(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-white dark:bg-slate-950 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs focus:outline-none focus:border-[#1769FF]"
                  />
                  <input
                    type="text"
                    placeholder="Teléfono móvil / WhatsApp..."
                    value={newProfPhone}
                    onChange={(e) => setNewProfPhone(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-white dark:bg-slate-950 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs focus:outline-none focus:border-[#1769FF]"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsAddingProf(false)}
                    className="px-3 py-1.5 rounded-xl text-[#52627A] hover:text-[#14213D] dark:text-slate-400 dark:hover:text-white text-xs"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-xl bg-[#1769FF] hover:bg-blue-700 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer shadow-2xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Guardar Profesional</span>
                  </button>
                </div>
              </form>
            )}

            {/* Selector de pestañas de profesionales */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 pt-1">
              {professionals.map((prof) => {
                const isSelected = selectedProfId === prof.id;
                return (
                  <div
                    key={prof.id}
                    onClick={() => setSelectedProfId(prof.id)}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer relative flex flex-col justify-between gap-2 shadow-2xs ${
                      isSelected
                        ? 'bg-[#EEF4FF] dark:bg-indigo-600/15 border-[#1769FF] dark:border-indigo-500 ring-1 ring-[#1769FF]/50'
                        : 'bg-[#F8FAFC] dark:bg-slate-900/60 border-[#DEE7F2] dark:border-slate-800 hover:border-blue-200 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-white dark:bg-slate-800 border border-[#DEE7F2] dark:border-slate-700 flex items-center justify-center text-[#1769FF] dark:text-indigo-400 font-bold text-xs shrink-0 shadow-2xs">
                          {prof.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-xs text-[#14213D] dark:text-white truncate">{prof.name}</p>
                          <p className="text-[10px] text-[#52627A] dark:text-slate-400 truncate">{prof.specialty}</p>
                        </div>
                      </div>
                      <span
                        className={`text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0 border ${
                          prof.isActive
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                            : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                        }`}
                      >
                        {prof.isActive ? 'Activo' : 'Pausado'}
                      </span>
                    </div>

                    <div className="text-[10px] text-[#52627A] dark:text-slate-400 border-t border-[#DEE7F2] dark:border-slate-800/80 pt-2 flex items-center justify-between">
                      <span className="truncate">
                        {prof.workDays && prof.workDays.length > 0
                          ? `${prof.workDays.length} días: ${prof.workDays.slice(0, 3).join(', ')}${prof.workDays.length > 3 ? '...' : ''}`
                          : 'Sin días asignados'}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={!staff.ready || !catalog.ready}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleProfActive(prof.id);
                          }}
                          className="text-[10px] text-[#52627A] hover:text-[#14213D] dark:text-slate-400 dark:hover:text-white px-1.5 py-0.5 rounded bg-white hover:bg-slate-50 dark:bg-slate-800 border border-[#DEE7F2] dark:border-transparent cursor-pointer"
                            title="Desactivar o activar sin borrar citas ni bloqueos"
                        >
                            {prof.isActive ? 'Desactivar' : 'Activar'}
                        </button>
                          {!prof.isActive && agendaReady && !hasHistory(prof.id) && professionals.length > 1 && <button
                          type="button"
                          disabled={!agendaReady}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteProf(prof.id);
                          }}
                          className="text-rose-600 hover:text-rose-700 dark:text-rose-400 dark:hover:text-rose-300 p-0.5 cursor-pointer"
                          title={agendaReady ? 'Eliminar profesional' : 'Verifica la agenda para eliminar un profesional'}
                        >
                          <Trash2 className="w-3 h-3" />
                          </button>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 2. CONFIGURACIÓN INDIVIDUAL DE DISPONIBILIDAD Y SERVICIOS */}
          {staff.ready && catalog.ready && currentProf && (
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-950/60 border border-[#DEE7F2] dark:border-slate-800 shadow-2xs space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[#DEE7F2] dark:border-slate-800">
                <div>
                  <h3 className="text-xs font-bold text-[#1769FF] dark:text-indigo-300 uppercase tracking-wider flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[#1769FF] dark:text-indigo-400" />
                    <span>Disponibilidad y horarios de {currentProf.name}</span>
                  </h3>
                  <p className="text-[11px] text-[#52627A] dark:text-slate-400 mt-0.5">
                    Define los días de atención, hora de inicio, hora de fin y horarios diferenciados por día
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleSaveProfAvailability}
                  className="px-4 py-2 rounded-xl bg-[#1769FF] hover:bg-blue-700 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer self-start sm:self-auto shadow-2xs"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Guardar Disponibilidad</span>
                </button>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300">
                Desactivar conserva las citas y los bloqueos. Solo se puede eliminar un profesional desactivado sin historial.
              </p>
              {upcoming.length > 0 && (
                <details className="text-sm text-slate-700 dark:text-slate-200">
                  <summary className="cursor-pointer font-semibold">Próximas citas de {currentProf.name} ({upcoming.length})</summary>
                  <ul className="max-h-40 overflow-y-auto">
                    {upcoming.map(a => <li key={a.id}>
                      <button type="button" className="py-1 underline" onClick={() => {setCalendarProfId(a.professionalId);setAgendaDate(a.date);setAgendaView('daily')}}>
                        {a.date} · {a.time} · {a.serviceName}
                      </button>
                    </li>)}
                  </ul>
                </details>
              )}
              {currentProf.scheduleNeedsReview && <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">
                Revisa el horario incompleto de este profesional. Los días ausentes se muestran cerrados. Comprueba cada día antes de guardar.
              </p>}
              {!validProfessionalSchedule(editingSchedule) && <p role="alert" className="text-xs text-red-600 dark:text-red-300">
                Revisa el inicio y el fin de cada día abierto. La hora final debe ser posterior al inicio.
              </p>}
              {/* Grilla de Días de Atención y Horarios Diferenciados */}
              <div className="space-y-2">
                <label className="text-[11px] font-bold text-[#14213D] dark:text-slate-300 uppercase tracking-wider block">
                  Días y Horarios de Atención Individuales
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2">
                  {editingSchedule.map((day) => (
                    <div
                      key={day.dayOfWeek}
                      className={`p-3 rounded-xl border flex flex-col justify-between transition shadow-2xs ${
                        day.isOpen
                          ? 'bg-[#F8FAFC] dark:bg-slate-900/90 border-[#DEE7F2] dark:border-slate-700'
                          : 'bg-slate-50 dark:bg-slate-950/40 border-[#DEE7F2] dark:border-slate-900 opacity-60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 pb-2 border-b border-[#DEE7F2] dark:border-slate-800">
                        <span className="font-bold text-xs text-[#14213D] dark:text-white">
                          {day.dayName}
                        </span>
                        <label className="relative inline-flex items-center cursor-pointer">
                          <input
                            type="checkbox"
                            checked={day.isOpen}
                            onChange={(e) =>
                              handleScheduleDayChange(day.dayOfWeek, 'isOpen', e.target.checked)
                            }
                            className="sr-only peer"
                          />
                          <div className="w-7 h-4 bg-slate-300 dark:bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-emerald-600"></div>
                        </label>
                      </div>

                      {day.isOpen ? (
                        <div className="space-y-2 pt-2 text-[11px]">
                          <div>
                            <span className="text-[10px] text-[#52627A] dark:text-slate-400 block mb-0.5">Inicio:</span>
                            <input
                              type="time"
                              value={day.startTime}
                              onChange={(e) =>
                                handleScheduleDayChange(day.dayOfWeek, 'startTime', e.target.value)
                              }
                              className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-950 border border-[#DEE7F2] dark:border-slate-800 text-[#14213D] dark:text-white font-mono text-xs focus:outline-none focus:border-[#1769FF]"
                            />
                          </div>
                          <div>
                            <span className="text-[10px] text-[#52627A] dark:text-slate-400 block mb-0.5">Fin:</span>
                            <input
                              type="time"
                              value={day.endTime}
                              onChange={(e) =>
                                handleScheduleDayChange(day.dayOfWeek, 'endTime', e.target.value)
                              }
                              className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-950 border border-[#DEE7F2] dark:border-slate-800 text-[#14213D] dark:text-white font-mono text-xs focus:outline-none focus:border-[#1769FF]"
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="py-5 text-center text-[10px] text-[#94A3B8] dark:text-slate-500 italic">
                          No atiende
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Servicios que puede realizar este profesional */}
              <div className="space-y-2 pt-2 border-t border-[#DEE7F2] dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="text-[11px] font-bold text-[#14213D] dark:text-slate-300 uppercase tracking-wider block">
                      Servicios que puede realizar {currentProf.name}
                    </label>
                    <p className="text-[11px] text-[#52627A] dark:text-slate-400">
                      El cliente solo podrá solicitar cita con este profesional para los servicios seleccionados
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingServiceIds(services.map((s) => s.id))}
                      className="text-[10px] text-[#1769FF] dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Todos
                    </button>
                    <span className="text-[#DEE7F2] dark:text-slate-600">•</span>
                    <button
                      type="button"
                      onClick={() => setEditingServiceIds([])}
                      className="text-[10px] text-[#52627A] dark:text-slate-400 hover:underline cursor-pointer"
                    >
                      Ninguno
                    </button>
                  </div>
                </div>

                {services.length === 0 ? (
                  <p className="text-xs text-[#52627A] dark:text-slate-400 italic p-3 bg-[#F8FAFC] dark:bg-slate-900/60 rounded-xl border border-[#DEE7F2] dark:border-slate-800">
                    No hay servicios creados en la tienda. Puedes crearlos en la pestaña de Productos.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 pt-1">
                    {services.map((srv) => {
                      const isAssigned = editingServiceIds.includes(srv.id);
                      return (
                        <button
                          key={srv.id}
                          type="button"
                          onClick={() => handleToggleServiceForProf(srv.id)}
                          className={`p-2.5 rounded-xl border text-left transition flex items-center justify-between gap-2 cursor-pointer shadow-2xs ${
                            isAssigned
                              ? 'bg-[#EEF4FF] dark:bg-indigo-600/15 border-[#1769FF] dark:border-indigo-500 text-[#14213D] dark:text-white'
                              : 'bg-[#F8FAFC] dark:bg-slate-900/60 border-[#DEE7F2] dark:border-slate-800 text-[#52627A] dark:text-slate-400 hover:border-blue-200 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold truncate">{srv.name}</p>
                            <p className="text-[10px] text-[#52627A] dark:text-slate-400">
                              Bs. {productPricing(srv).price} • {Number(srv.attributes?.duration_minutes) || 60} min
                            </p>
                          </div>
                          {isAssigned ? (
                            <CheckSquare className="w-4 h-4 text-[#1769FF] dark:text-indigo-400 shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-[#94A3B8] dark:text-slate-600 shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Reglas de Servicio y Políticas CentralBo */}
          <details className="p-3 rounded-xl bg-[#EEF4FF] dark:bg-indigo-950/40 border border-blue-100 dark:border-indigo-500/30 text-xs text-[#14213D] dark:text-indigo-200 space-y-2 shadow-2xs">
            <summary className="cursor-pointer flex items-center gap-2 font-bold text-[#1769FF] dark:text-indigo-300">
              <UserCheck className="w-4 h-4" />
              <span>Reglas de las citas</span>
            </summary>
            <ul className="list-disc list-inside space-y-1 text-[#52627A] dark:text-slate-300 text-[11px]">
              <li>
                <strong>Citas no automáticas:</strong> Toda solicitud ingresa como{' '}
                <span className="text-amber-600 dark:text-amber-400 font-bold">Pendiente</span>. El profesional
                a cargo debe confirmarla o rechazarla manualmente.
              </li>
              <li>
                <strong>Anticipación estricta:</strong> Solo se permiten citas para el{' '}
                <strong>mismo día</strong> o el <strong>día siguiente</strong> para evitar
                ausencias.
              </li>
              <li>
                <strong>Bloqueo preventivo:</strong> Los profesionales pueden bloquear
                horarios manuales (ej. citas externas, traslados) para evitar doble reserva.
              </li>
              <li>
                <strong>Privacidad:</strong> No se solicitan ni almacenan historias clínicas o
                antecedentes médicos.
              </li>
            </ul>
          </details>

          </section>
          <section hidden={agendaView!=='blocks'} aria-label="Bloqueos y citas externas" className="space-y-3">
          {/* 4. BLOQUEO MANUAL Y REGISTRO DE CITAS EXTERNAS */}
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-950/60 border border-[#DEE7F2] dark:border-slate-800 shadow-2xs space-y-4">
            <div>
              <h3 className="text-xs font-bold text-[#14213D] dark:text-slate-300 uppercase tracking-wider flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                <span>Bloqueos y citas externas</span>
              </h3>
              <p className="text-[11px] text-[#52627A] dark:text-slate-400 mt-0.5">
                Cada bloqueo manual dura 60 minutos. Si cruza la medianoche también ocupará el día siguiente.
              </p>
            </div>

            <AgendaReadNotice label="bloqueos" source={blocks} />
            {!agendaReady && <AgendaAvailability sources={[staff,requests,blocks]}>{null}</AgendaAvailability>}
            <form
              onSubmit={handleAddReservedSlot}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 p-3 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-800"
            >
              <select aria-label="Profesional del bloqueo"
                value={blockProfId}
                onChange={(e) => setBlockProfId(e.target.value)}
                className="px-3 py-2 rounded-xl bg-white dark:bg-slate-950 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs focus:outline-none focus:border-[#1769FF]"
              >
                {professionals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>

              <input
                      type="date" required aria-label="Fecha del bloqueo"
                value={blockDate}
                onChange={(e) => setBlockDate(e.target.value)}
                className="px-3 py-2 rounded-xl bg-white dark:bg-slate-950 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs font-mono focus:outline-none focus:border-[#1769FF]"
              />

              <input
                      type="time" required aria-label="Hora del bloqueo"
                value={blockTime}
                onChange={(e) => setBlockTime(e.target.value)}
                className="px-3 py-2 rounded-xl bg-white dark:bg-slate-950 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs font-mono focus:outline-none focus:border-[#1769FF]"
              />

              <input
                type="text"
                value={blockReason}
                onChange={(e) => setBlockReason(e.target.value)}
                placeholder="Motivo (ej. Cita externa, traslado)..."
                className="px-3 py-2 rounded-xl bg-white dark:bg-slate-950 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs focus:outline-none focus:border-[#1769FF]"
              />

              <button
                type="submit"
                disabled={!agendaReady || !currentProf}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-2xs"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Bloquear Horario</span>
              </button>
            </form>

            <div className="space-y-2 pt-1">
              {blocks.ready && reservedSlots.length === 0 ? (
                <p className="text-xs text-[#52627A] dark:text-slate-500 italic">No hay bloqueos manuales activos.</p>
              ) : (
                reservedSlots.map((slot) => {
                  const prof = professionals.find((p) => p.id === slot.professionalId);
                  return (
                    <div
                      key={slot.id}
                      className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-slate-900/60 border border-[#DEE7F2] dark:border-slate-800 flex items-center justify-between text-xs shadow-2xs"
                    >
                      <div className="flex flex-wrap min-w-0 items-center gap-2">
                        <span className="font-mono text-amber-700 dark:text-amber-400 font-bold">
                          {slot.date} @ {slot.time}
                          {!blocks.ready && <span className="ml-2 text-amber-700 dark:text-amber-300">Sin verificar</span>}
                        </span>
                        <span className="text-[#14213D] dark:text-white font-semibold">
                          {prof?.name || 'Profesional'}
                        </span>
                        <span className="text-[#52627A] dark:text-slate-400 text-[11px]">
                          ({slot.reason})
                        </span>
                      </div>

                      <button
                        type="button"
                      disabled={!blocks.ready}
                        onClick={() => handleRemoveReservedSlot(slot.id)}
                        className="text-[#52627A] hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 p-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        title="Desbloquear horario"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          </section>
        </fieldset>
      )}

      {/* ==================================================================== */}
      {/* SECCIÓN RESTAURANTE                                                 */}
      {/* ==================================================================== */}
      {store.store_type === 'restaurante' && (
        <form
          onSubmit={handleSaveRestaurant}
          className="p-5 rounded-2xl bg-white dark:bg-slate-950/60 border border-[#DEE7F2] dark:border-slate-800 shadow-2xs space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-[#14213D] dark:text-slate-300 uppercase tracking-wider flex items-center gap-2">
              <ChefHat className="w-4 h-4 text-amber-500 dark:text-amber-400" />
              <span>Opciones Gastronómicas de Pedido</span>
            </h3>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#1769FF] hover:bg-blue-700 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Guardar</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#14213D] dark:text-white">Consumo en Salón</span>
              <input
                type="checkbox"
                checked={restaurant.allowDineIn}
                onChange={(e) =>
                  setRestaurant({ ...restaurant, allowDineIn: e.target.checked })
                }
                className="w-4 h-4 rounded text-[#1769FF] dark:text-indigo-600 border-[#DEE7F2] dark:border-slate-700 bg-white dark:bg-slate-800 focus:ring-[#1769FF] cursor-pointer"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#14213D] dark:text-white">Retiro en Local (Pickup)</span>
              <input
                type="checkbox"
                checked={restaurant.allowPickup}
                onChange={(e) =>
                  setRestaurant({ ...restaurant, allowPickup: e.target.checked })
                }
                className="w-4 h-4 rounded text-[#1769FF] dark:text-indigo-600 border-[#DEE7F2] dark:border-slate-700 bg-white dark:bg-slate-800 focus:ring-[#1769FF] cursor-pointer"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#14213D] dark:text-white">Notas para Cocina</span>
              <input
                type="checkbox"
                checked={restaurant.allowKitchenNotes}
                onChange={(e) =>
                  setRestaurant({ ...restaurant, allowKitchenNotes: e.target.checked })
                }
                className="w-4 h-4 rounded text-[#1769FF] dark:text-indigo-600 border-[#DEE7F2] dark:border-slate-700 bg-white dark:bg-slate-800 focus:ring-[#1769FF] cursor-pointer"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-xs font-medium text-[#52627A] dark:text-slate-300 mb-1.5">
                Tiempo Estimado de Preparación (Minutos)
              </label>
              <input
                type="number"
                min="5"
                max="180"
                value={restaurant.avgPrepTimeMinutes}
                onChange={(e) =>
                  setRestaurant({
                    ...restaurant,
                    avgPrepTimeMinutes: Number(e.target.value),
                  })
                }
                className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs focus:outline-none focus:border-[#1769FF]"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-800 flex items-center justify-between self-end">
              <div>
                <span className="text-xs font-semibold text-[#14213D] dark:text-white block">
                  Envío Directo a WhatsApp
                </span>
                <span className="text-[11px] text-[#52627A] dark:text-slate-400">
                  Transfiere el pedido formateado al chat de cocina
                </span>
              </div>
              <input
                type="checkbox"
                checked={restaurant.whatsappDirectOrders}
                onChange={(e) =>
                  setRestaurant({
                    ...restaurant,
                    whatsappDirectOrders: e.target.checked,
                  })
                }
                className="w-4 h-4 rounded text-emerald-600 dark:text-emerald-500 border-[#DEE7F2] dark:border-slate-700 bg-white dark:bg-slate-800 focus:ring-emerald-500 cursor-pointer"
              />
            </div>
          </div>
        </form>
      )}

      {/* ==================================================================== */}
      {/* SECCIÓN MODA                                                        */}
      {/* ==================================================================== */}
      {store.store_type === 'moda' && (
        <form
          onSubmit={handleSaveFashion}
          className="p-5 rounded-2xl bg-white dark:bg-slate-950/60 border border-[#DEE7F2] dark:border-slate-800 shadow-2xs space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-[#14213D] dark:text-slate-300 uppercase tracking-wider flex items-center gap-2">
              <Shirt className="w-4 h-4 text-pink-500 dark:text-pink-400" />
              <span>Configuración de Moda y Prendas</span>
            </h3>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#1769FF] hover:bg-blue-700 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Guardar</span>
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#52627A] dark:text-slate-300 mb-1.5">
              Política de Cambios y Devoluciones
            </label>
            <textarea
              rows={3}
              value={fashion.exchangePolicy}
              onChange={(e) =>
                setFashion({ ...fashion, exchangePolicy: e.target.value })
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs resize-none focus:outline-none focus:border-[#1769FF]"
            />
          </div>

          {/* Tabla de Guía de Tallas Estándar */}
          <div className="space-y-2 pt-2">
            <label className="block text-xs font-bold text-[#14213D] dark:text-slate-300">
              Tabla de Medidas / Guía de Tallas
            </label>
            <div className="overflow-x-auto rounded-xl border border-[#DEE7F2] dark:border-slate-800">
              <table className="w-full text-xs text-left text-[#14213D] dark:text-slate-300">
                <thead className="bg-[#F8FAFC] dark:bg-slate-900 text-[#52627A] dark:text-slate-400 text-[11px] uppercase font-mono border-b border-[#DEE7F2] dark:border-slate-800">
                  <tr>
                    <th className="p-2.5">Talla</th>
                    <th className="p-2.5">Pecho</th>
                    <th className="p-2.5">Cintura</th>
                    <th className="p-2.5">Cadera</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DEE7F2] dark:divide-slate-800 bg-white dark:bg-slate-950/40">
                  {fashion.sizeGuide.map((sg, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/50">
                      <td className="p-2.5 font-bold text-[#14213D] dark:text-white font-mono">{sg.size}</td>
                      <td className="p-2.5 text-[#52627A] dark:text-slate-300">{sg.chest}</td>
                      <td className="p-2.5 text-[#52627A] dark:text-slate-300">{sg.waist}</td>
                      <td className="p-2.5 text-[#52627A] dark:text-slate-300">{sg.hips}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </form>
      )}

      {/* ==================================================================== */}
      {/* SECCIÓN GENERAL                                                     */}
      {/* ==================================================================== */}
      {(store.store_type === 'general' || store.store_type === 'billar') && (
        <form
          onSubmit={handleSaveGeneral}
          className="p-5 rounded-2xl bg-white dark:bg-slate-950/60 border border-[#DEE7F2] dark:border-slate-800 shadow-2xs space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-[#14213D] dark:text-slate-300 uppercase tracking-wider">
              Diseño de Catálogo General
            </h3>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#1769FF] hover:bg-blue-700 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Guardar</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#52627A] dark:text-slate-300 mb-1.5">
                Disposición Visual de Productos
              </label>
              <select
                value={general.catalogLayout}
                onChange={(e) =>
                  setGeneral({
                    ...general,
                    catalogLayout: e.target.value as 'grid' | 'list',
                  })
                }
                className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs focus:outline-none focus:border-[#1769FF]"
              >
                <option value="grid">Cuadrícula Visual (Grid)</option>
                <option value="list">Lista Compacta de Supermercado</option>
              </select>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-800 flex items-center justify-between self-end">
              <span className="text-xs font-semibold text-[#14213D] dark:text-white">
                Mostrar Insignia de Existencias (Stock)
              </span>
              <input
                type="checkbox"
                checked={general.showStockBadges}
                onChange={(e) =>
                  setGeneral({ ...general, showStockBadges: e.target.checked })
                }
                className="w-4 h-4 rounded text-[#1769FF] dark:text-indigo-600 border-[#DEE7F2] dark:border-slate-700 bg-white dark:bg-slate-800 focus:ring-[#1769FF] cursor-pointer"
              />
            </div>
          </div>
        </form>
      )}
    </div>
  );
};
