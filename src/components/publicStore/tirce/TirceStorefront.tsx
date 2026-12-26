import { productPricing } from '../../../lib/productPricing';
import { useEffect } from 'react';
import { ArrowDown, ArrowUpRight, CalendarDays, Check, Clock3 } from 'lucide-react';
import type { Product, ProfessionalItem } from '../../../types';
import { isTirceServiceBookable, tirceContact, tirceHours, tircePrice } from './model';
import hero from './tirce-hero.webp';
import './tirce.css';

interface Props {
  tenantId: string;
  services: Product[];
  professionals: ProfessionalItem[];
  whatsapp: string;
  onBook: (serviceId: string) => void;
  onHistory?: () => void;
  onViewPanel?: () => void;
}

export function TirceStorefront({ tenantId, services, professionals, whatsapp, onBook, onHistory, onViewPanel }: Props) {
  const contact = tirceContact(whatsapp);
  const activeProfessionals = professionals.filter((p) => p.tenant_id === tenantId && p.isActive &&
    services.some((service) => p.serviceIds?.includes(service.id)));
  const lead = services.find((service) => isTirceServiceBookable(service, activeProfessionals));
  const staffName = activeProfessionals.length === 1 ? activeProfessionals[0].name : null;

  useEffect(() => {
    const scrollToSharedService = () => {
      const match = window.location.hash.match(/^#prod-([a-z0-9-]+)$/i);
      if (match && services.some((service) => service.id === match[1])) {
        document.getElementById('prod-' + match[1])?.scrollIntoView();
      }
    };
    scrollToSharedService();
    window.addEventListener('hashchange', scrollToSharedService);
    return () => window.removeEventListener('hashchange', scrollToSharedService);
  }, [services]);


  return (
    <article className="tirce-page" data-storefront="tirce-custom">
      <header className="tirce-bar tirce-wrap">
        <button type="button" className="tirce-wordmark" aria-label="Tirce: volver al inicio"
          onClick={() => document.getElementById('tirce-inicio')?.scrollIntoView()}>
          Tirce<span aria-hidden="true">.</span>
        </button>
        <div className="tirce-bar-actions">
          {onViewPanel && <button type="button" className="tirce-text-button" onClick={onViewPanel}>Panel</button>}
          {onHistory ? <button type="button" className="tirce-text-button" onClick={onHistory}>Mis citas</button> : contact && <a className="tirce-text-button" href={'https://wa.me/'+contact+'?text='+encodeURIComponent('Hola, quisiera consultar mi cita.')} target="_blank" rel="noopener noreferrer">Consultar cita</a>}
        </div>
      </header>

      <section id="tirce-inicio" className="tirce-hero tirce-wrap" aria-labelledby="tirce-title">
        <div className="tirce-hero-copy">
          <p className="tirce-kicker">Consulta nutricional</p>
          <h1 id="tirce-title">Tu consulta nutricional, <em>a tu ritmo.</em></h1>
          {staffName && <p className="tirce-intro">Con {staffName}</p>}
          <p className="tirce-detail">Revisá tus hábitos, definí objetivos y recibí acompañamiento para dar seguimiento a tu progreso.</p>
          <div className="tirce-hero-actions">
            {lead ? (
              <button type="button" className="tirce-cta" onClick={() => onBook(lead.id)}>
                Solicitar cita <ArrowUpRight aria-hidden="true" size={18} />
              </button>
            ) : (
              <button type="button" className="tirce-cta" onClick={() => document.getElementById('tirce-servicios')?.scrollIntoView()}>
                Ver consultas <ArrowDown aria-hidden="true" size={18} />
              </button>
            )}
            {lead && <span className="tirce-subtle">Con confirmación de la profesional</span>}
          </div>
        </div>
        <div className="tirce-hero-art">
          <img src={hero} alt="" width="1000" height="1000" fetchPriority="high" />
          <span aria-hidden="true" />
        </div>
      </section>

      <section id="tirce-servicios" className="tirce-services tirce-wrap" aria-labelledby="tirce-service-title">
        <p className="tirce-kicker">La consulta</p>
        <h2 id="tirce-service-title">Un espacio para vos.</h2>
        {services.length ? services.map((service) => {
          const duration = Number(service.attributes?.duration_minutes);
          const price = tircePrice(productPricing(service).price);
          const bookable = isTirceServiceBookable(service, activeProfessionals);
          return (
            <article className="tirce-service" id={'prod-' + service.id} key={service.id}>
              <div>
                <h3>{service.name}</h3>
                {service.description && <p>{service.description}</p>}
              </div>
              <div className="tirce-service-aside">
                {price && <strong>{price}</strong>}
                {duration > 0 && Number.isFinite(duration) && <span><Clock3 size={17} aria-hidden="true" /> {duration} min</span>}
                {bookable ? <button type="button" className="tirce-text-button" onClick={() => onBook(service.id)}>Solicitar cita <ArrowUpRight size={17} aria-hidden="true" /></button> :
                  <span>Sin agenda disponible por ahora</span>}
              </div>
            </article>
          );
        }) : <p className="tirce-detail">No hay consultas publicadas en este momento.</p>}
      </section>

      <section className="tirce-how" aria-labelledby="tirce-how-title">
        <div className="tirce-wrap">
          <p className="tirce-kicker">Cómo funciona</p>
          <h2 id="tirce-how-title">Dos pasos para solicitar tu cita.</h2>
          <ol className="tirce-steps">
            <li><CalendarDays size={24} aria-hidden="true" /><div><strong>Elegí un horario</strong><p>Seleccioná una opción disponible y enviá tu solicitud.</p></div></li>
            <li><Check size={24} aria-hidden="true" /><div><strong>Esperá la confirmación</strong><p>La solicitud queda pendiente hasta que la profesional la confirme.</p></div></li>
          </ol>
        </div>
      </section>

      <footer className="tirce-footer">
        <div className="tirce-wrap tirce-footer-inner">
          <div><p className="tirce-wordmark">Tirce<span aria-hidden="true">.</span></p><p>Atención con cita previa</p></div>
          <div>{activeProfessionals.map((person) => {
            const hours = tirceHours(person.schedule);
            return hours.length > 0 && <div key={person.id} className="tirce-footer-hours">
              {activeProfessionals.length > 1 && <strong>{person.name}</strong>}
              {hours.map((hour) => <p key={hour}>{hour}</p>)}
            </div>;
          })}</div>
          {contact && <a className="tirce-footer-contact" href={'https://wa.me/' + contact} target="_blank" rel="noreferrer">WhatsApp de Tirce <ArrowUpRight size={16} aria-hidden="true" /></a>}
        </div>
      </footer>
    </article>
  );
}
