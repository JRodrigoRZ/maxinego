import React,{useEffect,useRef,useState} from 'react';
import {MapPin,Clock,Navigation,RefreshCw,X} from 'lucide-react';
import type {StoreLocationSettings,StoreScheduleDay} from '../../../types';
import {sushiMapCoordinates,sushiMapHours,sushiMapLink} from '../../../lib/sushiBillMap';
import './sushibill-map.css';
const Canvas=React.lazy(()=>import('./SushiBillMapCanvas').then(m=>({default:m.SushiBillMapCanvas})));
class MapBoundary extends React.Component<{children:React.ReactNode;onFailure:()=>void},{failed:boolean}>{
 declare readonly props:{children:React.ReactNode;onFailure:()=>void};
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true}}
 componentDidCatch(){this.props.onFailure()}
 render(){return this.state.failed?null:this.props.children}
}
type Props={storeName:string;storeAddress?:string;location:StoreLocationSettings;logo?:string|null;schedule:StoreScheduleDay[];photo?:string|null};
export function SushiBillLocation({storeName,storeAddress,location,logo,schedule,photo}:Props){
 const coord=sushiMapCoordinates(location);
 const address=location.displayAddress||storeAddress||location.query;
 const hours=sushiMapHours(schedule);
 const link=sushiMapLink(location);
 const markerPhoto=photo||logo||'/assets/stores/sushibill-logo.webp';
 const host=useRef<HTMLDivElement>(null),closeRef=useRef<HTMLButtonElement>(null);
 const [near,setNear]=useState(false),[failed,setFailed]=useState(false),[open,setOpen]=useState(false),[attempt,setAttempt]=useState(0);
 useEffect(()=>{if(near||!host.current)return;if(typeof IntersectionObserver==='undefined'){setNear(true);return}const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setNear(true);observer.disconnect()}},{rootMargin:'160px'});observer.observe(host.current);return()=>observer.disconnect()},[near]);
 useEffect(()=>{if(open)closeRef.current?.focus()},[open]);
 const closeCard=()=>{setOpen(false);host.current?.querySelector<HTMLButtonElement>('.sbill-map-marker')?.focus()};
 return <section id="sbill-contact-location" aria-label={'Ubicación de '+storeName} className="sbill-map-section">
  <div className="sbill-map-heading"><div><p className="sbill-eyebrow">Ubicación y contacto</p><h2>Encontranos.</h2><p className="sbill-map-address"><MapPin size={17}/>{address}</p></div><a className="sbill-map-directions" href={link} target="_blank" rel="noopener noreferrer"><Navigation size={17}/>Cómo llegar</a></div>
  <div ref={host} className="sbill-map-frame">
   {coord&&!failed&&near?<MapBoundary key={attempt} onFailure={()=>setFailed(true)}><React.Suspense fallback={<div className="sbill-map-wait" role="status">Cargando mapa…</div>}><Canvas coordinates={coord} photo={markerPhoto} storeName={storeName} onMarker={()=>setOpen(true)} onFailure={()=>setFailed(true)}/></React.Suspense></MapBoundary>:
   <div className="sbill-map-wait"><MapPin size={26}/><p>{!coord?'Consultá la dirección de nuestro local.':failed?'No se pudo cargar el mapa interactivo.':'Cargando mapa…'}</p>{failed&&<button type="button" onClick={()=>{setFailed(false);setAttempt(a=>a+1)}}><RefreshCw size={16}/> Reintentar mapa</button>}<a href={link} target="_blank" rel="noopener noreferrer">Abrir ubicación</a></div>}
   {open&&coord&&!failed&&<div className="sbill-map-card" role="region" aria-label="Dirección y horarios de atención" onKeyDown={e=>{if(e.key==='Escape')closeCard()}}>
    <button ref={closeRef} className="sbill-map-close" type="button" aria-label="Cerrar tarjeta" onClick={closeCard}><X size={19}/></button>
    <strong>{storeName}</strong><p><MapPin size={16}/>{address}</p>{location.referenceNotes&&<small>{location.referenceNotes}</small>}
    {hours.length>0&&<div className="sbill-map-hours"><Clock size={16}/><div>{hours.map(h=><span key={h}>{h}</span>)}</div></div>}
    <a href={link} target="_blank" rel="noopener noreferrer">Cómo llegar <Navigation size={14}/></a>
   </div>}
  </div>
  {hours.length>0&&<p className="sbill-map-hours-under"><Clock size={16}/>{hours.join(' · ')}</p>}
 </section>
}
