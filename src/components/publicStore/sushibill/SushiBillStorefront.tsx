import { productPricing } from '../../../lib/productPricing';
import { History, MessageCircle, ShoppingBag } from 'lucide-react';
import type { Category, Product, Store } from '../../../types';
import sushiIllustration from './roll.svg';
import './sushibill.css';

export const SUSHIBILL_ID = 'b5acd910-fdbf-4b3e-aec6-7c8ffc65fb4f';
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
}

const go = (key: string) => document.getElementById(key)?.scrollIntoView({ block: 'start', behavior: 'auto' });

export function SushiBillStorefront({ products, categories, logo, whatsapp, cartCount, onCart, onOrders, onProduct }: Props) {
  const groups = sushiBillMenu(products, categories);
  const extras = groups.find(group => group.key === 'extras')?.items.filter(p => p.attributes?.sushiBillCoverage === true) ?? [];
  const digits = whatsapp?.replace(/\D/g, '') ?? '';
  const number = /^\d{8}$/.test(digits) ? '591' + digits : /^591\d{8}$/.test(digits) ? digits : '';
  const local = number.slice(3);
  const wa = number ? 'https://wa.me/' + number : '';

  return <div className="sbill">
    <div className="sbill-dark">
      <header className="sbill-top sbill-wrap">
        <div className="sbill-brand">
          {logo && <img src={logo} alt="" width="35" height="35" />}
          <span>SUSHI<b>BILL</b></span>
        </div>
        <div className="sbill-utils">
          <button type="button" onClick={onOrders} aria-label="Mis pedidos" title="Mis pedidos"><History size={18} /></button>
          <button type="button" onClick={onCart} aria-label={`Ver canasta (${cartCount})`} title="Ver canasta"><ShoppingBag size={18} />{cartCount > 0 && <span>{cartCount}</span>}</button>
        </div>
      </header>
      <div className="sbill-hero sbill-wrap">
        <img className="sbill-art" src={sushiIllustration} alt="" width="320" height="320" fetchPriority="high" />
        <div className="sbill-eyebrow">Sushi · Bandejas y combos</div>
        <h1>Disfruta el amor<br />en cada <em>pieza.</em></h1>
        <p>Elegí tu roll favorito o armá<br /> un combo para compartir.</p>
        <button className="sbill-cta" type="button" onClick={() => go('sbill-carta')}>Ver la carta</button>
      </div>
    </div>
    <main className="sbill-body sbill-wrap" id="sbill-carta">
      <nav className="sbill-nav" aria-label="Secciones de la carta">
        {groups.map(s => <button type="button" key={s.key} onClick={() => go('sbill-' + s.key)}>{s.tab}</button>)}
        {wa && <button type="button" onClick={() => go('sbill-pedidos')}>WhatsApp</button>}
      </nav>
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
            {p.attributes?.sushiBillCoverage !== true &&
              <button type="button" onClick={() => onProduct(p)} aria-label={`Elegir ${p.name}`}>Elegir</button>}</div>
          </article>)}
        </div>
        {s.key === 'combos' && wa && <p className="sbill-note">Para elegir sabores y consultar las coberturas de tu combo, escribinos por <a href={wa} target="_blank" rel="noreferrer">WhatsApp</a>.</p>}
      </section>)}
    </main>
    <div className="sbill-dark">
      <footer className="sbill-wrap sbill-footer" id="sbill-pedidos">
        {wa && <div className="sbill-contact">
          <div><div className="sbill-eyebrow">Pedidos por WhatsApp</div><strong>+591 {local}</strong></div>
          <a className="sbill-cta" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={17} /> WhatsApp</a>
        </div>}
        <div className="sbill-credit"><a href="/"><strong>MaxiNego</strong><span aria-hidden="true"> · </span><span>Crea tu tienda</span></a></div>
      </footer>
    </div>
  </div>;
}
