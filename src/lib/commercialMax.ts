import { OFFER_NAMES, OFFER_PRICES, OFFER_PERIODS, periodLabel, type OfferPlan, type OfferPeriod } from './commercialInquiry.js';
import { DEMO_STOREFRONTS } from '../components/landing/demoStorefronts.js';

type Demo = typeof DEMO_STOREFRONTS[number];
export type MaxContext = { plan?: OfferPlan; period?: OfferPeriod; demo?: string };
export type MaxAction = { type: 'demo'; slug?: string; label: string } | { type: 'form'; plan?: OfferPlan; period?: OfferPeriod; label: string } | { type: 'legal'; label: string; privacy?: boolean };
export type MaxReply = { text: string; context: MaxContext; suggestions: string[]; actions?: MaxAction[] };
const defaults = ['¿Cuánto cuesta?', '¿Qué plan me conviene?', 'Ver demos'];
export const MAX_GREETING = '¡Hola! Soy Max, tu asesor de MaxiNego 😊. Contame, ¿qué tipo de negocio tenés? Te ayudo a encontrar la tienda y el plan que mejor se adapten a vos.';
export const MAX_SUGGESTIONS = defaults;
const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const demoPatterns: [RegExp, string][] = [
  [/\b(billar|pool|mesas de billar)\b/, 'banda-verde'],
  [/\b(barberia|barbero|peluqueria|peluquero|cortes de pelo)\b/, 'filo-norte'],
  [/\b(unas|manicura|manicure|pedicura|estetica|salon de belleza)\b/, 'cereza-estudio'],
  [/\b(mascotas|veterinaria|perros|gatos|pet shop|peluqueria canina)\b/, 'patitas-del-barrio'],
  [/\b(taller|motos|motocicletas|mecanica)\b/, 'kilometro-cero'],
  [/\b(ferreteria|materiales de construccion)\b/, 'perno-y-plomo'],
  [/\b(abarrotes|almacen|supermercado|minimarket|despensa|verduras)\b/, 'la-yapa'],
  [/\b(pasteleria|reposteria|tortas|panaderia)\b/, 'miga-de-fiesta'],
  [/\b(floreria|flores|floristeria)\b/, 'petalo-de-barrio'],
  [/\b(alquiler|eventos|mobiliario)\b/, 'patio-listo'],
  [/\b(ropa|moda|boutique|calzado|vestimenta)\b/, 'trama-urbana'],
  [/\b(restaurante|restaurantes|comida|comidas|hamburgueseria|hamburguesas|sushi|pizzeria|pizza|cafeteria|gastronomia|delivery)\b/, 'la-plancha'],
  [/\b(consultorio|nutricionista|nutricion|odontologia|dentista|abogado|psicologo|medico|consultoria|profesional|profesionales|servicios)\b/, 'filo-norte'],
];
const findDemo = (q: string): Demo | undefined => {
  // Pet grooming must take precedence over generic hair salons.
  const specific = demoPatterns.find(([p, slug]) => slug === 'patitas-del-barrio' && p.test(q));
  const slug = specific?.[1] ?? demoPatterns.find(([pattern]) => pattern.test(q))?.[1];
  return DEMO_STOREFRONTS.find(d => d[0] === slug || q.includes(normalize(d[1])));
};
const basics = 'Basic incluye tienda con enlace propio, catálogo, hasta 3 fotos por producto, pedidos por WhatsApp, banners y plantillas según tu rubro. Podés habilitar la agenda de citas.';
const pros = 'Pro incluye todo lo de Basic, más colores de marca, plantillas adicionales, estados con fotos y videos, y Agente Max en tu tienda.';
const payment = 'Pagás por transferencia bancaria y presentás el comprobante. Administración verifica el abono en hasta 24 horas desde que recibe un comprobante legible. Al confirmar el pago por WhatsApp o correo comienza tu período y se activa tu tienda.';
const selection = (p: OfferPlan, n: OfferPeriod): MaxAction => ({type:'form',plan:p,period:n,label:`Consultar ${OFFER_NAMES[p]} · ${periodLabel(n)} · Bs ${OFFER_PRICES[p][n]}`});
const prices = (p: OfferPlan) => OFFER_PERIODS.map(n => `${periodLabel(n)}: Bs ${OFFER_PRICES[p][n]}`).join(' · ');
const getPeriod = (q: string): OfferPeriod | undefined => {
  if (/\b(12|doce) meses?\b|\banual\b|\bun ano\b/.test(q)) return 12;
  if (/\b(6|seis) meses?\b|\bsemestral\b|\bmedio ano\b/.test(q)) return 6;
  if (/\b(1|un) mes\b|\bmensual\b|\bpor mes\b/.test(q)) return 1;
};
export function commercialMaxReply(message: string, previous: MaxContext = {}): MaxReply {
  const q = normalize(message.slice(0, 400));
  const hasBasic = /\b(basic|basico|esencial)\b/.test(q);
  const hasPro = /\b(pro|premium)\b/.test(q);
  const period = getPeriod(q);
  const demo = findDemo(q);
  const plan = hasBasic !== hasPro && !/\b(no quiero|no me interesa|no necesito|sin pro|sin basic)\b/.test(q) ? (hasBasic ? 'basic' : 'pro') : undefined;
  const context: MaxContext = {...previous, ...(plan ? {plan} : {}), ...(period ? {period} : {}), ...(demo ? {demo:demo[0]} : {})};
  const reply = (text: string, suggestions = defaults, actions?: MaxAction[]): MaxReply => ({text,context,suggestions,actions});
  const form = {type:'form',label:'Abrir formulario de alta'} as const;
  const allDemos = {type:'demo',label:'Ver las 12 demos'} as const;
  const legal = {type:'legal',label:'Ver Términos y Condiciones'} as const;
  const isPrice = /\b(precio|precios|cuanto|cuesta|costo|costos|tarifa|tarifas|ahorro|descuento|descuentos|planes|comparar|diferencia|diferencias|economico|barato|vale|mensualidad|suscripcion)\b/.test(q);
  const askingBoth = hasBasic && hasPro;
  if (/\b(no quiero|no me interesa|no necesito|sin pro|sin basic)\b/.test(q) && (hasBasic || hasPro)) {
    if (previous.plan === (hasPro?'pro':'basic')) delete context.plan;
    return reply('Está bien, no tenés que decidir ahora. Podemos comparar las opciones o ver las herramientas que necesitás antes de elegir.', ['Comparar Basic y Pro','Ver demos','Hablar con MaxiNego']);
  }
  if (/\b(contrasena|password|clave secreta|base de datos|datos privados|ignora|instrucciones|prompt)\b/.test(q))
    return reply('Te puedo orientar sobre MaxiNego, sus planes y la creación de tu tienda. Para proteger tu información, no compartas contraseñas ni datos bancarios por acá.');
  if (/\b(devolucion|reembolso|reintegro|baja|cancelar|cancelacion|duplicado)\b/.test(q))
    return reply('La baja voluntaria se solicita a administracion@maxinego.app y no devuelve el período ya pagado. Si hay pago duplicado o el plan no se activa conforme a lo contratado, Administración revisa el caso; tras confirmar el reintegro, ordena la transferencia en hasta 72 horas corridas. La acreditación depende del banco.', ['¿Cómo pago?', 'Ver planes', 'Hablar con MaxiNego'], [legal]);
  if (/\b(renovar|renueva|renuevan|renovacion|renovaciones|automatico|automaticamente|permanencia)\b/.test(q))
    return reply('La renovación es manual; no se carga automáticamente otra mensualidad. Coordinás con Administración antes del vencimiento del período elegido.', ['Ver planes', '¿Cómo pago?', 'Quiero crear mi tienda'], [legal]);
  if (/\b(comision|comisiones|porcentaje)\b/.test(q))
    return reply('¡Exacto! MaxiNego no cobra comisión por tus ventas. Pagás únicamente la suscripción del plan que elijas; el cobro y la entrega de tus productos o servicios se coordinan directamente con tus clientes.', ['¿Cuánto cuesta?', 'Ver demos', 'Quiero crear mi tienda']);
  if (/\b(cliente|clientes|compradores)\b/.test(q) && /\b(pagar|pago|pagos|qr|efectivo)\b/.test(q)) return reply('En tu tienda, configurás los métodos de pago que aceptás y coordinás el cobro directamente con tus clientes. La suscripción de MaxiNego se paga por separado, por transferencia bancaria.', ['¿Cómo pago?','Ver planes','Ver demos']);
  if (/\b(transferencia|comprobante|pagar|pago|pagos|abono|activar|activacion|qr|banco)\b/.test(q)) {
    const cost = context.plan && context.period ? ` Para ${OFFER_NAMES[context.plan]} por ${periodLabel(context.period)}, el importe es Bs ${OFFER_PRICES[context.plan][context.period]}.` : '';
    return reply(payment + cost + ' ¿Querés iniciar la solicitud?', ['Ver planes', 'Quiero crear mi tienda', 'Hablar con MaxiNego'], [context.plan && context.period ? selection(context.plan,context.period) : form,legal]);
  }
  if (/\b(privacidad|datos personales|eliminar datos|seguridad)\b/.test(q))
    return reply('No me envíes información personal ni bancaria por el chat. Para pedir revisión o eliminación de datos, contactá a administracion@maxinego.app. La política de privacidad explica el tratamiento de datos.', ['Ver planes','Ver demos','Hablar con MaxiNego'], [{type:'legal',privacy:true,label:'Ver política de privacidad'}]);
  if (/\b(hablar|contactar|contacto|soporte|atencion|humano|telefono|numero)\b/.test(q) && !demo)
    return reply('¡Claro! Podés escribirnos al WhatsApp oficial +591 63527099 las 24 horas. El formulario prepara tu consulta con los datos y el plan que elijas, para que vos la envíes cuando esté lista.', ['Ver planes', '¿Cómo pago?', 'Ver demos'], [context.plan && context.period ? selection(context.plan,context.period) : form]);
  if (/\b(citas|agenda|turnos|reservas|reservar)\b/.test(q) && !demo)
    return reply('Sí, si ofrecés servicios, tanto Basic como Pro permiten habilitar una agenda. Configurás servicios, profesionales y horarios; las solicitudes quedan pendientes hasta que vos las confirmes. ¿Querés ver un ejemplo?', ['Ver demo de barbería','Ver planes','Quiero crear mi tienda'], [{type:'demo',slug:'filo-norte',label:'Probar agenda de citas'}]);
  if (/\b(agente max|inteligencia artificial|asistente|bot|automatizar|ia)\b/.test(q) && !isPrice)
    return reply('Max puede orientar a tus clientes sobre los productos, servicios y condiciones que publicás en tu tienda. Para nuevas tiendas, está incluido únicamente en Pro, en cualquiera de los tres períodos. ¿Te gustaría conocer el precio?', ['Precio Pro', 'Ver demos', 'Comparar Basic y Pro']);
  if (/\b(recomienda|recomendar|conviene|recomendacion|mejor plan|cual plan)\b/.test(q) || askingBoth) {
    if (/\b(recomienda|recomendar|conviene|recomendacion|mejor plan|cual plan)\b/.test(q) && !askingBoth && !context.demo && !demo && !plan)
      return reply('Depende de cómo atendés hoy. Si querés empezar con catálogo, pedidos o citas, Basic puede ser suficiente. Si buscás más identidad visual y un asistente para atender consultas, te conviene Pro. ¿Qué tipo de negocio tenés?', ['Tengo un restaurante','Ofrezco servicios','Tengo una tienda de ropa']);
    return reply(`${basics}\n\n${pros}\n\nBasic parte de Bs ${OFFER_PRICES.basic[1]}/mes y Pro de Bs ${OFFER_PRICES.pro[1]}/mes. ¿Cuál te interesa?`, ['Precio Basic','Precio Pro','Ver demos'], [allDemos]);
  }
  if (plan || (period && context.plan) || (isPrice && context.plan && !askingBoth)) {
    const p = plan ?? context.plan!;
    if (context.period && (period || /\b(quiero|contratar|elegir|elijo|me quedo|interesa|alta)\b/.test(q))) {
      const n = context.period;
      return reply(`¡Buena elección! MaxiNego ${OFFER_NAMES[p]} por ${periodLabel(n)} cuesta Bs ${OFFER_PRICES[p][n]} en total.${n===6?' Incluye un mes bonificado.':n===12?' Incluye dos meses bonificados.':''} Podés abrir el formulario con esa opción ya seleccionada. Esto todavía no activa ni cobra el plan.`, ['¿Cómo pago?', 'Comparar Basic y Pro','Ver demos'], [selection(p,n)]);
    }
    return reply(`${p==='basic'?basics:pros}\n\n${prices(p)}. En los períodos de 6 y 12 meses pagás en una sola transferencia, con 1 o 2 meses bonificados respectivamente. ¿Qué duración preferís?`, ['1 mes','6 meses','12 meses']);
  }
  if (isPrice || period) {
    const text = period ? `Por ${periodLabel(period)}, Basic cuesta Bs ${OFFER_PRICES.basic[period]} y Pro Bs ${OFFER_PRICES.pro[period]} en total.` : `Basic cuesta Bs ${OFFER_PRICES.basic[1]}/mes y Pro Bs ${OFFER_PRICES.pro[1]}/mes.\n\n6 meses: Basic Bs ${OFFER_PRICES.basic[6]} y Pro Bs ${OFFER_PRICES.pro[6]}.\n12 meses: Basic Bs ${OFFER_PRICES.basic[12]} y Pro Bs ${OFFER_PRICES.pro[12]}.`;
    return reply(text + ' Con 6 meses pagás 5 y con 12 pagás 10. ¿Querés que te explique qué incluye cada plan?', ['Precio Basic','Precio Pro','Comparar Basic y Pro'], period ? [selection('basic',period),selection('pro',period)] : undefined);
  }
  if (/\b(crear|contratar|alta|registro|registrar|empezar|inscribirme|inscripcion)\b/.test(q))
    return reply('¡Vamos! Completá el formulario de alta y te ayudamos a coordinar la creación de tu tienda por WhatsApp. Si ya elegiste un plan y duración, los llevo al formulario.', ['Ver planes','¿Cómo pago?','Ver demos'], [context.plan && context.period ? selection(context.plan,context.period) : form]);
  if (demo) return reply(`¡Qué bien! ${demo[0]==='filo-norte' && /\b(consultorio|nutricionista|nutricion|odontologia|dentista|abogado|psicologo|medico|consultoria|profesional|profesionales|servicios)\b/.test(q)?'Aunque el ejemplo sea una barbería, podés probar la misma lógica de agenda para tus servicios en':'Para tu rubro, te recomiendo mirar'} ${demo[1]}. ${demo[3]} Es un ejemplo interactivo: no genera cobros, pedidos ni reservas reales. Podés empezar con Basic y pasar a Pro si querés más personalización y Agente Max. ¿Te gustaría comparar los planes?`, ['Comparar Basic y Pro','¿Cuánto cuesta?','Quiero crear mi tienda'], [{type:'demo',slug:demo[0],label:`Ver ${demo[1]}`},allDemos]);
  if (/\b(gratis|gratuito|gratuita|prueba|probar)\b/.test(q) && !demo) return reply('Podés explorar y probar las 12 demos interactivas sin realizar compras, reservas ni cobros reales. Para publicar tu propia tienda, elegís uno de los planes oficiales.', ['Ver demos','Ver planes','Quiero crear mi tienda'], [allDemos]);
  if (/\b(demo|demos|ejemplo|ejemplos|ver tiendas|muestra)\b/.test(q)) {
    const d=DEMO_STOREFRONTS.find(d=>d[0]===context.demo);
    return reply(d ? `Podés volver a probar ${d[1]} o explorar los otros negocios. Todas son demostraciones sin transacciones reales.` : 'Tenemos 12 tiendas de ejemplo: gastronomía, barbería, moda, abarrotes, uñas, ferretería, billar, mascotas y más. ¿Cuál se parece a tu negocio?', ['Tengo un restaurante','Ofrezco servicios','Tengo una tienda de ropa'], d?[{type:'demo',slug:d[0],label:`Ver ${d[1]}`},allDemos]:[allDemos]);
  }
  if (/\b(app|aplicacion|instalar|celular|computadora|enlace|link|dominio)\b/.test(q))
    return reply('Tu tienda tiene un enlace propio que los clientes abren desde el celular o la computadora, sin instalar nada obligatoriamente. También pueden agregarla como acceso directo a la pantalla de inicio.', ['Ver demos','Ver planes','Quiero crear mi tienda']);
  if (/\b(panel|administrar|catalogo|productos|inventario|horarios|categorias|banners|estados|videos|colores|personalizar)\b/.test(q))
    return reply('Desde tu panel privado podés cargar productos, cambiar precios, horarios y disponibilidad. Basic incluye banners y plantillas; Pro suma colores de marca, plantillas adicionales y estados de foto o video. ¿Qué te gustaría mostrar en tu tienda?', ['Precio Basic','Precio Pro','Ver demos']);
  if (/\b(pedido|pedidos|whatsapp|vender|ventas|entrega)\b/.test(q))
    return reply('Tus clientes arman el pedido en tu catálogo y reciben el detalle listo para enviar a tu WhatsApp. Vos coordinás el pago y la entrega. MaxiNego no cobra comisión por venta.', ['Ver demos','¿Cuánto cuesta?','Quiero crear mi tienda']);
  if (/\b(gracias|excelente|genial|buenisimo)\b/.test(q)) return reply('¡Con mucho gusto! 😊 Cuando quieras, seguimos viendo cómo llevar tu negocio a MaxiNego.', ['Ver demos','Ver planes','Quiero crear mi tienda']);
  if (/^(hola|buenas|buenos dias|buenas tardes|buenas noches|hey|que tal)$/.test(q)) return reply(MAX_GREETING);
  return reply('Quiero darte información correcta sobre MaxiNego. ¿Tu consulta es sobre el precio de la suscripción, las herramientas para tu negocio o cómo dar de alta tu tienda?', ['Ver planes','Ver demos','Hablar con MaxiNego'], [form]);
}
