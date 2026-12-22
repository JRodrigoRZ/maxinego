import React from 'react';
import {MapPin, ExternalLink} from 'lucide-react';
import {chatMapLinks,type ChatLocation} from '../../lib/chatLocation';

export function ChatLocationCard({location,storeName}:{location:ChatLocation;storeName:string}) {
  const links=chatMapLinks(location);
  if(!links)return null;
  return <section aria-label="Ubicación del comercio" className="mt-2 overflow-hidden rounded-xl border border-stone-200 bg-stone-50 dark:border-stone-700 dark:bg-stone-900">
    <div className="flex items-start gap-2 p-2">
      <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-rose-500" aria-hidden="true"/>
      <div className="min-w-0">
        <strong className="block">{storeName}</strong>
        {location.address&&<span className="block break-words">{location.address}</span>}
        {location.reference&&<span className="block text-[11px] opacity-80">Referencia: {location.reference}</span>}
      </div>
    </div>
    {links.embedUrl&&<iframe title={'Mapa de '+storeName} src={links.embedUrl} loading="lazy" className="h-36 w-full border-0 bg-stone-100" referrerPolicy="no-referrer"/>}
    {!links.exact&&<p className="px-2 pt-2 text-[10px] text-stone-600 dark:text-stone-300">Ubicación publicada por el comercio. Verificá la dirección en el mapa.</p>}
    <a href={links.mapsUrl} target="_blank" rel="noopener noreferrer" className="m-2 flex min-h-10 items-center justify-center gap-1 rounded-lg bg-blue-700 px-2 text-center text-white font-semibold no-underline">
      <MapPin className="h-4 w-4" aria-hidden="true"/> Abrir en Google Maps <ExternalLink className="h-3.5 w-3.5" aria-hidden="true"/>
    </a>
  </section>;
}
