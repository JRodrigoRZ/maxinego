// Solo usar el punto publicado por el comercio, nunca una ubicación sugerida por IA.
export type ChatLocation={query:string;address:string;reference:string;latitude?:number;longitude?:number};
function label(value:unknown,max=300) {
  return typeof value==='string'?value.replace(/[<>\r\n\t]/g,' ').trim().slice(0,max):'';
}
function coordinates(lat:unknown,lng:unknown) {
  return typeof lat==='number'&&Number.isFinite(lat)&&Math.abs(lat)<=90&&typeof lng==='number'&&Number.isFinite(lng)&&Math.abs(lng)<=180;
}
function googleMapsUrl(raw:string):string {
  try {
    const u=new URL(raw);
    if(u.protocol!=='https:'||u.username||u.password||u.port)return '';
    if(u.hostname==='maps.app.goo.gl'&&u.pathname.length>1)return u.href;
    if(u.hostname==='goo.gl'&&u.pathname.startsWith('/maps/'))return u.href;
    if(['www.google.com','google.com','maps.google.com'].includes(u.hostname)&&(/^\/maps(?:\/|$)/.test(u.pathname)))return u.href;
  }catch{}
  return '';
}
export function chatLocation(profile:unknown):ChatLocation|null {
  const p=profile as Record<string,any>|null;
  const l=p?.location;
  if(!l||l.isConfigured!==true)return null;
  const query=label(l.query);
  const exact=coordinates(l.latitude,l.longitude);
  const target=exact?l.latitude+','+l.longitude:query;
  if(!target||(/^https?:\/\//i.test(target)&&!googleMapsUrl(target)))return null;
  return {query:target,address:label(l.displayAddress)||label(p?.address)||(!/^https?:\/\//i.test(target)?target:''),reference:label(l.referenceNotes),...(exact?{latitude:l.latitude,longitude:l.longitude}:{})};
}
export function chatMapLinks(location:ChatLocation) {
  const safe=chatLocation({location:{isConfigured:true,...location,displayAddress:location.address,referenceNotes:location.reference}});
  if(!safe)return null;
  if(/^https?:\/\//i.test(safe.query)) {
    const link=googleMapsUrl(safe.query);
    return link?{mapsUrl:link,embedUrl:'',exact:false}:null;
  }
  const q=encodeURIComponent(safe.query);
  return {mapsUrl:'https://www.google.com/maps/search/?api=1&query='+q,embedUrl:'https://maps.google.com/maps?q='+q+'&z=16&output=embed',exact:coordinates(safe.latitude,safe.longitude)};
}
export function locationQuestion(text:string) {
  const q=text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  return /\b(?:ubicacion|ubicad[oa]s?|direccion|google maps|ubicame|como llegar|donde (?:esta(?:n)?|quedan?|se encuentra(?:n)?|se ubica(?:n)?|puedo encontrarlos|los encuentro|estan ubicados)|pin (?:del|de la) (?:local|tienda|negocio))\b/.test(q)&&!/\b(?:mi direccion|mi ubicacion|mi domicilio|direccion de entrega)\b/.test(q);
}
