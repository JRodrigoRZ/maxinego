/**
 * Contrato de diseño M1A. SOLO prototipo con datos ficticios.
 * No es autorización de producción ni se importa desde src/ o api/.
 * Un backend deberá construir el snapshot autenticado y volver a validar
 * cada operación; la interfaz nunca puede conceder un derecho.
 */
export const PACKAGE_KEYS = ['tienda','fideliza','referidos','crm','conversa','connect','gastronomia','marketplace','envios'] as const;
export type PackageKey = typeof PACKAGE_KEYS[number];
export type WorkspaceMode = 'storefront'|'modules_only';
export type Lifecycle = 'active'|'trial'|'suspended';
export type Rubro = 'general'|'restaurante'|'moda'|'servicios'|'billar'|'salud';
export type Offer = 'basic'|'pro';
export type Workspace = {
 id:string; mode:WorkspaceMode; status:Lifecycle; rubro:Rubro;
 storePlan:Offer|null; storePublished:boolean; entitlements:readonly PackageKey[];
};
export type Actor = {workspaceId:string; role:'admin'|'superadmin'|'visitor'};
export type ToolKey = 'inicio'|'mis_modulos'|'tienda'|'catalogo'|'pedidos'|'agenda'|'promociones'|'estadisticas'|'clientes'|'fideliza'|'referidos'|'crm'|'conversa'|'connect'|'agente_max'|'billar'|'salud'|'gastronomia'|'marketplace'|'envios';
export type ToolStatus = 'propuesta'|'piloto'|'pendiente';
export type Tool = {key:ToolKey; label:string; status:ToolStatus; note?:string};
const app = (key:ToolKey,label:string,note?:string):Tool=>({key,label,status:'propuesta',note});
const pilot = (key:ToolKey,label:string,note:string):Tool=>({key,label,status:'piloto',note});
const pending = (key:ToolKey,label:string,note:string):Tool=>({key,label,status:'pendiente',note});
export function evaluateModuleContract(workspace:Workspace,actor:Actor){
 const authorized=actor.role==='superadmin'||(actor.role==='admin'&&actor.workspaceId===workspace.id);
 if(!authorized)return {authorized:false,publicStore:false,tools:[] as Tool[]};
 const tools:Tool[]=[app('inicio','Inicio'),app('mis_modulos','Mis módulos')];
 if(workspace.status!=='active'&&workspace.status!=='trial')return {authorized:true,publicStore:false,tools};
 const flags=new Set(workspace.entitlements);
 // "Tienda" is independent from the legacy plan name. Both are required.
 const store=workspace.mode==='storefront'&&flags.has('tienda')&&(workspace.storePlan==='basic'||workspace.storePlan==='pro');
 if(store){
  tools.push(app('tienda','Mi tienda'),app('catalogo','Catálogo'),app('pedidos','Pedidos'),app('promociones','Promociones'),app('estadisticas','Estadísticas'));
  if(workspace.rubro==='servicios')tools.push(app('agenda','Agenda'));
  if(workspace.storePlan==='pro')tools.push(app('agente_max','Agente Max','Exclusivo Pro'));
  if(workspace.rubro==='billar')tools.push(app('billar','Sala y reservas'));
  if(workspace.rubro==='salud')tools.push(pilot('salud','Salud','Expedientes no habilitados para pacientes reales'));
  if(flags.has('gastronomia')&&workspace.rubro==='restaurante')tools.push(pending('gastronomia','Gastronomía Pro','Pendiente de desarrollo'));
  if(flags.has('marketplace'))tools.push(pending('marketplace','Marketplace','Pendiente de desarrollo'));
  if(flags.has('envios'))tools.push(pending('envios','Envíos y Driver','Pendiente de desarrollo'));
 }
 // Clients is a prerequisite, included in the proposed Fideliza or CRM bundle.
 // It does not imply store access or a customer login.
 if(flags.has('fideliza')||flags.has('crm'))tools.push(app('clientes','Clientes','Cartera por negocio'));
 if(flags.has('fideliza'))tools.push(app('fideliza','Fideliza',store?'Sellos por operaciones verificadas':'Requiere registro/canje de operaciones externas verificadas'));
 if(flags.has('referidos'))tools.push(app('referidos','Referidos'));
 if(flags.has('crm'))tools.push(pilot('crm','CRM y Marketing','Disponible solo como piloto actualmente'));
 if(flags.has('conversa'))tools.push(pilot('conversa','Conversa','Sin envíos reales'));
 if(flags.has('connect'))tools.push(pilot('connect','Connect','Meta: verificación empresarial y revisión pendientes'));
 return {authorized,publicStore:store&&workspace.storePublished,tools};
}
export const DEMO_WORKSPACES:readonly Workspace[]=[
 {id:'demo-fideliza',mode:'modules_only',status:'active',rubro:'general',storePlan:null,storePublished:false,entitlements:['fideliza']},
 {id:'demo-connect',mode:'modules_only',status:'active',rubro:'general',storePlan:null,storePublished:false,entitlements:['connect','conversa']},
 {id:'demo-tienda',mode:'storefront',status:'active',rubro:'restaurante',storePlan:'pro',storePublished:true,entitlements:['tienda','fideliza','crm','referidos']},
];
