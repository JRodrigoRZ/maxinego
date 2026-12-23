import { whatsappNumber } from '../../../lib/orderContact';
import { productPricing } from '../../../lib/productPricing';
import { History, MessageCircle, ShoppingBag, MapPin, Clock, Facebook, Instagram, Youtube, Video } from 'lucide-react';
import React,{useEffect,useRef,useState} from 'react';
import {SUSHIBILL_ID,isSushiBillCoverage} from '../../../lib/sushiBillCatalog';
export {SUSHIBILL_ID} from '../../../lib/sushiBillCatalog';
import {calculateScheduleStatus} from '../../../lib/storeAdminService';
import {useBookingClock} from '../../../lib/useBookingClock';
import type { Category, Product, Store, StoreProfileSettings, StoreScheduleDay, StoreShippingSettings } from '../../../types';
import sushiIllustration from './roll.svg';
import './sushibill.css';

export const isSushiBill = (store: Store) =>
  store.id === SUSHIBILL_ID && store.slug === 'sushibill' &&
  store.status === 'activo' && store.store_type === 'restaurante' &&
  import.meta.env.VITE_DISABLE_SUSHIBILL_CUSTOM_VIEW !== 'true';

const sections = [
  { key: 'bandejas', name: 'Bandejas personales', tab: 'Bandejas', label: 'Sushi a tu gusto', hint: '10 piezas' },
  { key: 'combos', name: 'Combos', tab: 'Combos', label: 'Para compartir', hint: '20 a 60 piezas' },
  { key: 'extras', name: 'Extras', tab: 'Extras', label: 'Para acompañar', hint: '' },
] as const;
const normalize = (value: string) => value.trim().toLocaleLowerCase('es');
const money = (price: number) => 'Bs ' + new Intl.NumberFormat('es-BO', {
  maximumFractionDigits: 2,
}).format(price);

export const sushiBillMenu = (products: Product[], categories: Category[]) => {
  const categoryName = new Map(categories.filter(c => c.tenant_id === SUSHIBILL_ID && c.status === 'activo')
    .map(c => [c.id, normalize(c.name)]));
  const items = products
    .filter(p => p.tenant_id === SUSHIBILL_ID && p.status === 'activo' && p.is_available)
    .sort((a, b) => (Number(a.attributes?.sushiBillMenuOrder) || 999) -
      (Number(b.attributes?.sushiBillMenuOrder) || 999) || a.name.localeCompare(b.name, 'es'));
  const named = new Set<string>(sections.map(s => normalize(s.name)));
  return [
    ...sections.map(s => ({ ...s, items: items.filter(p => categoryName.get(p.category_id ?? '') === normalize(s.name)) })),
    { key: 'otras', name: 'Más de la carta', tab: 'Más', label: 'También disponible', hint: '',
      items: items.filter(p => !named.has(categoryName.get(p.category_id ?? '') ?? '')) },
  ].filter(s => s.items.length > 0);
};

interface Props {
  products: Product[];
  categories: Category[];
  logo?: string | null;
  whatsapp?: string | null;
  cartCount: number;
  onCart: () => void;
  onOrders: () => void;
  onProduct: (product: Product) => void;
  profile?:StoreProfileSettings;
  schedule?:StoreScheduleDay[];
  shipping?:StoreShippingSettings;
  banners?:React.ReactNode;
  stories?:React.ReactNode;
  highlights?:React.ReactNode;
  promotions?:React.ReactNode;
  location?:React.ReactNode;
  install?:React.ReactNode;
}

const go = (key: string) => document.getElementById(key)?.scrollIntoView({ block: 'start', behavior: 'auto' });

export function SushiBillStorefront({ products, categories, logo, whatsapp, cartCount, onCart, onOrders, onProduct, profile, schedule=[], shipping, banners, stories, highlights, promotions, location, install }: Props) {
  const groups = sushiBillMenu(products, categories);
  const extras = groups.find(group => group.key === 'extras')?.items.filter(p => isSushiBillCoverage(p.tenant_id,p)) ?? [];
  const number = whatsappNumber(whatsapp);
  const wa = number ? 'https://wa.me/' + number : '';
  const quoteUrl=wa?wa+'?text='+encodeURIComponent('Hola SushiBill, quisiera cotizar un envío a domicilio.'): '';
  const quote=shipping?.quoteByWhatsapp===true&&!shipping.offersShipping;
  const promoUrl=wa?wa+'?text='+encodeURIComponent('Hola SushiBill, quisiera consultar la promoción del banner.'): '';
  const clock=useBookingClock();
  const status=calculateScheduleStatus(schedule,clock);
  const [active,setActive]=useState('bandejas');
  const navRef=useRef<HTMLElement>(null);
  const sectionKeys=groups.map(g=>g.key).join(',');
  useEffect(()=>{
    let frame=0;
    function refresh() {
      frame=0;
      const keys=sectionKeys.split(',').filter(Boolean);
      if(!keys.length)return;
      const marker=(navRef.current?.getBoundingClientRect().height??64)+16;
      let current=keys[0];
      for(const key of keys){
        const section=document.getElementById('sbill-'+key);
        if(section&&section.getBoundingClientRect().top<=marker)current=key;
      }
      setActive(current);
    }
    function measure(){if(!frame)frame=requestAnimationFrame(refresh);}
    window.addEventListener('scroll',measure,{passive:true});
    window.addEventListener('resize',measure);
    measure();
    return()=>{window.removeEventListener('scroll',measure);window.removeEventListener('resize',measure);if(frame)cancelAnimationFrame(frame);};
  },[sectionKeys]);
  const socials=[{name:'Facebook',raw:profile?.socials?.facebook,host:'facebook.com',icon:Facebook},{name:'Instagram',raw:profile?.socials?.instagram,host:'instagram.com',icon:Instagram},{name:'TikTok',raw:profile?.socials?.tiktok,host:'tiktok.com',icon:Video},{name:'YouTube',raw:profile?.socials?.youtube,host:'youtube.com',icon:Youtube}].flatMap(s=>{
    if(!s.raw?.trim())return [];
    try {
      const url=new URL(/^https?:/i.test(s.raw)?s.raw:'https://'+s.host+'/'+(s.name==='TikTok'?'@':'')+s.raw.replace(/^@/,''));
      if(url.protocol!=='https:'||url.username||url.password||!(url.hostname===s.host||url.hostname.endsWith('.'+s.host)))return [];
      return [{...s,url:url.href}];
    }catch{return [];}
  });


  return <div className="sbill">
    <div className="sbill-dark">
      <header className="sbill-top sbill-wrap">
        <div className="sbill-brand">
          {logo && <img src={logo} alt="" width="35" height="35" />}
          <span>SUSHI<b>BILL</b></span>
        </div>
        <div className="sbill-utils">{install}
          <button type="button" onClick={onOrders} aria-label="Mis pedidos" title="Mis pedidos"><History size={18} /></button>
          <button type="button" onClick={onCart} aria-label={`Ver canasta (${cartCount})`} title="Ver canasta"><ShoppingBag size={18} />{cartCount > 0 && <span>{cartCount}</span>}</button>
        </div>
      </header>
      <div className="sbill-hero sbill-wrap">
        <img className="sbill-art" src={sushiIllustration} alt="" width="320" height="320" fetchPriority="high" />
        <div className="sbill-hero-copy">
          <div className="sbill-eyebrow">Sushi · Bandejas y combos</div>
          <h1>Disfruta el amor<br />en cada <em>pieza.</em></h1>
          <p>Elegí tu roll favorito o armá<br/> un combo para compartir.</p>
          <div className="sbill-hero-actions"><button className="sbill-cta" type="button" onClick={() => go('sbill-carta')}>Ver la carta</button>
          {quote&&quoteUrl&&<a className="sbill-outline" href={quoteUrl} target="_blank" rel="noopener noreferrer"><MessageCircle size={17}/> Cotizar envío</a>}</div>
          {!!schedule.length&&<div className="sbill-hours"><Clock size={15}/><strong>{status.statusLabel}</strong><span>{status.nextOpeningInfo}</span></div>}
        </div>
      </div>
    </div>
    <main className="sbill-body sbill-wrap" id="sbill-carta">
      <nav ref={navRef} className="sbill-nav" aria-label="Secciones de la carta">
        {groups.map(s => <button type="button" key={s.key} aria-pressed={active===s.key} onClick={() => {setActive(s.key);go('sbill-' + s.key);}}>{s.tab}</button>)}
        <button type="button" onClick={()=>go(location?'sbill-contact-location':'sbill-pedidos')}>Contacto</button>
      </nav>
      {banners&&<section className="sbill-promo" aria-label="Promociones de SushiBill">
        <div className="sbill-promo-heading"><h2>Promociones</h2></div>
        <div className="sbill-banner-area">{banners}</div>
        {promoUrl&&<a className="sbill-banner-link" href={promoUrl} target="_blank" rel="noopener noreferrer">Consultar promoción por WhatsApp <MessageCircle size={16}/></a>}
      </section>}
      {stories&&<div className="sbill-module sbill-stories">{stories}</div>}
      {promotions&&<div className="sbill-module">{promotions}</div>}
      {groups.length === 0 && <p className="sbill-empty">Por ahora no hay productos para mostrar. Consultanos por WhatsApp.</p>}
      {groups.map(s => <section id={'sbill-' + s.key} key={s.key} aria-labelledby={'sbill-title-' + s.key}>
        <div className="sbill-eyebrow">{s.label}</div>
        <div className="sbill-heading"><h2 id={'sbill-title-' + s.key}>{s.name}</h2>{s.hint && <span>{s.hint}</span>}</div>
        {s.key === 'bandejas' && extras.length > 0 && <div className="sbill-coverages">
          <strong>Personalizá tu roll</strong>
          <div>{extras.map(p => <span key={p.id}>{p.name} +{money(productPricing(p).price)}</span>)}</div>
          <small>Coberturas por cada 10 piezas. Elegilas al abrir una bandeja.</small>
        </div>}
        <div className="sbill-list">
          {s.items.map(p => <article className="sbill-product" key={p.id}>
            {p.image_url && <img src={p.image_url} alt="" width="56" height="56" loading="lazy" />}
            <div className="sbill-details"><h3>{p.name}</h3>{p.description && <p>{p.description}</p>}</div>
            <div className="sbill-price"><strong>{money(productPricing(p).price)}</strong>
            {!isSushiBillCoverage(p.tenant_id,p) &&
              <button type="button" onClick={() => onProduct(p)} aria-label={`Elegir ${p.name}`}>Elegir</button>}</div>
          </article>)}
        </div>
        {s.key === 'combos' && wa && <p className="sbill-note">Para elegir sabores y consultar las coberturas de tu combo, escribinos por <a href={wa} target="_blank" rel="noreferrer">WhatsApp</a>.</p>}
      </section>)}
      {highlights&&<div className="sbill-module sbill-highlights">{highlights}</div>}
      {location&&<div className="sbill-module sbill-location">{location}</div>}
    </main>
    <div className="sbill-dark">
      <footer className="sbill-wrap sbill-footer" id="sbill-pedidos">
        {wa && <div className="sbill-contact">
          <div><div className="sbill-eyebrow">Pedidos por WhatsApp</div><strong>+{number}</strong></div>
          <a className="sbill-cta" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={17} /> WhatsApp</a>
        </div>}
        <div className="sbill-footer-info">
          {profile?.address&&<p><MapPin size={18}/> {profile.address}</p>}
          {quote&&<p><Clock size={18}/> Envíos por WhatsApp · {shipping?.availableDays.join(', ')} · {shipping?.availableHours}</p>}
          {!!schedule.length&&<details><summary>Horarios de atención</summary><dl>{schedule.map(day=><div key={day.dayOfWeek}><dt>{day.dayName}</dt><dd>{day.isOpen?day.periods.map(p=>p.open+'–'+p.close).join(' / '):'Cerrado'}</dd></div>)}</dl></details>}
          {!!socials.length&&<nav aria-label="Redes sociales de SushiBill" className="sbill-socials">{socials.map(s=><a key={s.name} href={s.url} target="_blank" rel="noopener noreferrer"><s.icon size={18}/>{s.name}</a>)}</nav>}
        </div>
        <div className="sbill-credit"><a href="https://www.maxinego.app/"><strong>MaxiNego</strong><span aria-hidden="true"> · </span><span>Crea tu tienda</span></a></div>
      </footer>
    </div>
  </div>;
}
