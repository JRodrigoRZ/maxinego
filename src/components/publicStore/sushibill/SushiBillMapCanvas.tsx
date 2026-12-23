import React,{useEffect,useRef,useState} from 'react';
import {Map as LibreMap,Marker,NavigationControl,AttributionControl,setWorkerUrl,type StyleSpecification} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import inter from '@fontsource/inter/files/inter-latin-400-normal.woff2?url';
import rawStyle from './sushibill-map-style.json';

// Use the published module unchanged; re-minifying it corrupts worker internals.
setWorkerUrl(workerUrl);
function style():StyleSpecification{
 return {...structuredClone(rawStyle),'font-faces':{'Inter':new URL(inter,window.location.origin).href}} as StyleSpecification;
}
type Props={coordinates:[number,number];photo:string;storeName:string;onMarker:()=>void;onFailure:()=>void};
export function SushiBillMapCanvas({coordinates,photo,storeName,onMarker,onFailure}:Props){
 const root=useRef<HTMLDivElement>(null),callbacks=useRef({onMarker,onFailure});callbacks.current={onMarker,onFailure};
 const [loaded,setLoaded]=useState(false);
 const [lng,lat]=coordinates;
 useEffect(()=>{
  if(!root.current)return;let map:LibreMap|undefined,marker:Marker|undefined,observer:ResizeObserver|undefined,disposed=false,ready=false;
  const fail=()=>{if(!disposed)callbacks.current.onFailure()};
  let timeout:ReturnType<typeof setTimeout>|undefined;
  try{
   map=new LibreMap({container:root.current,style:style(),center:[lng,lat],zoom:15.7,minZoom:10,maxZoom:19,attributionControl:false,cooperativeGestures:true,dragRotate:false,pitchWithRotate:false,scrollZoom:false,
    locale:{'NavigationControl.ZoomIn':'Acercar','NavigationControl.ZoomOut':'Alejar','NavigationControl.ResetBearing':'Orientar al norte','CooperativeGesturesHandler.WindowsHelpText':'Usá Ctrl + desplazamiento para ampliar','CooperativeGesturesHandler.MacHelpText':'Usá ⌘ + desplazamiento para ampliar','CooperativeGesturesHandler.MobileHelpText':'Usá dos dedos para mover el mapa'}});
   map.touchZoomRotate.disableRotation();
   map.addControl(new NavigationControl({showCompass:false}),'top-right');
   // Attribution remains expanded at every screen width.
   map.addControl(new AttributionControl({compact:false}),'bottom-left');
   const pin=document.createElement('button');pin.type='button';pin.className='sbill-map-marker';pin.setAttribute('aria-label','Ver dirección y horario de '+storeName);pin.title='Ver dirección y horario';
   const icon=document.createElement('span');icon.className='sbill-map-bounce';const img=document.createElement('img');img.src=photo;img.alt='';img.width=56;img.height=56;img.onerror=()=>{if(!img.src.endsWith('/assets/stores/sushibill-logo.webp'))img.src='/assets/stores/sushibill-logo.webp'};icon.append(img);pin.append(icon);
   pin.addEventListener('click',()=>callbacks.current.onMarker());
   map.once('load',()=>{if(disposed||!map)return;marker=new Marker({element:pin,anchor:'bottom'}).setLngLat([lng,lat]).addTo(map);ready=true;setLoaded(true);if(timeout)clearTimeout(timeout)});
   // A missing or failed source must not leave a blank map. Minor errors after first render don't remove it.
   map.on('error',()=>{if(!ready&&map&&!map.isStyleLoaded())fail()});
   map.on('webglcontextlost',fail);
   timeout=setTimeout(()=>{if(!ready)fail()},16000);
   if(typeof ResizeObserver!=='undefined'){observer=new ResizeObserver(()=>map?.resize());observer.observe(root.current);}
  }catch{fail()}
  return()=>{disposed=true;if(timeout)clearTimeout(timeout);observer?.disconnect();marker?.remove();map?.remove()};
 },[lng,lat,photo,storeName]);
 return <div ref={root} className="sbill-map-canvas" data-map-loaded={loaded?'true':'false'} aria-label={'Mapa interactivo de '+storeName}/>;
}
