import React from 'react';
import { Store, Palette, Settings, MapPin, Share2, Clock, Truck, CalendarClock, CreditCard } from 'lucide-react';
import type { StoreAdminTab } from '../../types';

export const STORE_SETTINGS_GROUPS = [
  { id:'identity', label:'Identidad', Icon:Store, items:[
    {id:'tienda_perfil', label:'Perfil y ubicación', Icon:MapPin},
    {id:'tienda_contacto', label:'Contacto y redes', Icon:Share2},
  ]},
  { id:'design', label:'Apariencia', Icon:Palette, items:[
    {id:'tienda_apariencia', label:'Apariencia', Icon:Palette},
  ]},
  { id:'operation', label:'Operación', Icon:Settings, items:[
    {id:'tienda_horarios', label:'Horarios', Icon:Clock},
    {id:'tienda_envios', label:'Envíos', Icon:Truck},
    {id:'tienda_programados', label:'Pedidos programados', Icon:CalendarClock},
    {id:'tienda_pagos', label:'Métodos de pago', Icon:CreditCard},
  ]},
] as const;

export function StoreSettingsNav({activeTab,onNavigate}:{activeTab:StoreAdminTab;onNavigate:(tab:StoreAdminTab)=>void}) {
  const current=STORE_SETTINGS_GROUPS.find(group=>group.items.some(item=>item.id===activeTab)) ?? STORE_SETTINGS_GROUPS[0];
  return <nav aria-label="Configuración de mi tienda" className="space-y-2 rounded-xl border border-slate-200 bg-white p-2 dark:border-[#263653] dark:bg-[#101B32]">
    <div className="grid grid-cols-3 gap-1.5">
      {STORE_SETTINGS_GROUPS.map(({id,label,Icon,items})=><button type="button" key={id} aria-pressed={current.id===id}
        onClick={()=>{if(current.id!==id)onNavigate(items[0].id)}}
        className={'min-h-11 min-w-0 flex flex-col sm:flex-row justify-center items-center gap-1 rounded-lg px-1.5 sm:px-2 text-xs sm:text-sm font-bold '+(current.id===id?'bg-blue-600 text-white':'bg-slate-50 text-slate-700 hover:bg-blue-50 dark:bg-[#17243D] dark:text-slate-200')}>
        <Icon className="size-4 shrink-0" aria-hidden/>{label}
      </button>)}
    </div>
    {current.items.length>1 && <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5" aria-label={'Opciones de '+current.label}>
      {current.items.map(({id,label,Icon})=><button key={id} type="button" aria-current={activeTab===id?'page':undefined}
        onClick={()=>onNavigate(id)} className={'min-h-11 min-w-0 flex items-center gap-1.5 rounded-lg border px-2.5 text-xs sm:text-sm font-semibold '+(activeTab===id?'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-500/40 dark:bg-blue-950 dark:text-blue-200':'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300')}>
        <Icon className="size-3.5 shrink-0" aria-hidden/>{label}
      </button>)}
    </div>}
  </nav>;
}
