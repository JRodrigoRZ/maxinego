import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DEMO_WORKSPACES, evaluateModuleContract, PACKAGE_KEYS, type Workspace} from '../docs/prototypes/modular-core-1a';
const resolve=(w:Workspace)=>evaluateModuleContract(w,{role:'admin',workspaceId:w.id});
const keys=(w:Workspace)=>resolve(w).tools.map(t=>t.key);
test('Fideliza independiente incorpora Clientes y no exige tienda ni plan',()=>{
 const w=DEMO_WORKSPACES[0]; assert.equal(resolve(w).publicStore,false);
 assert.deepEqual(keys(w),['inicio','mis_modulos','clientes','fideliza']);
});
test('Connect y Conversa independientes sin acceso comercial real',()=>{
 const w=DEMO_WORKSPACES[1];assert.deepEqual(keys(w),['inicio','mis_modulos','conversa','connect']);
 assert.equal(resolve(w).publicStore,false);
 assert.equal(resolve(w).tools.filter(t=>['conversa','connect'].includes(t.key)).every(t=>t.status==='piloto'),true);
});
test('Tienda completa preserva herramientas, Basic no concede Agente Max',()=>{
 const w=DEMO_WORKSPACES[2];assert.equal(resolve(w).publicStore,true);
 for(const key of ['tienda','catalogo','pedidos','fideliza','clientes','agente_max'])assert(keys(w).includes(key as never));
 assert(!keys({...w,storePlan:'basic'}).includes('agente_max'));
});
test('Ocultar escaparate no desactiva herramientas privadas del comercio',()=>{
 const w={...DEMO_WORKSPACES[2],storePublished:false};assert.equal(resolve(w).publicStore,false);assert(keys(w).includes('tienda'));assert(keys(w).includes('fideliza'));
});
test('Una selección de módulos no convierte cuenta independiente en tienda ni agenda',()=>{
 const w={...DEMO_WORKSPACES[0],rubro:'servicios' as const,storePublished:true,storePlan:'pro' as const,entitlements:PACKAGE_KEYS};
 assert.equal(resolve(w).publicStore,false);for(const k of ['tienda','pedidos','agenda','agente_max','marketplace','envios'])assert(!keys(w).includes(k as never));
});
test('Un comercio suspendido no conserva operaciones ni escaparate público',()=>{
 const w={...DEMO_WORKSPACES[2],status:'suspended' as const};assert.equal(resolve(w).publicStore,false);assert.deepEqual(keys(w),['inicio','mis_modulos']);
});
test('Autorización de actor restringida por workspace',()=>{
 const w=DEMO_WORKSPACES[0];for(const actor of [{role:'admin' as const,workspaceId:'otro'},{role:'visitor' as const,workspaceId:w.id}]){
 assert.deepEqual(evaluateModuleContract(w,actor),{authorized:false,publicStore:false,tools:[]});
 }
 assert.equal(evaluateModuleContract(w,{role:'superadmin',workspaceId:'cualquiera'}).authorized,true);
});
test('Billar es rubro y no se obtiene comprando otro módulo',()=>{
 const w=DEMO_WORKSPACES[2];assert(keys({...w,rubro:'billar'}).includes('billar'));assert(!keys(w).includes('billar'));
});
test('Salud sigue piloto y no se obtiene desde comercio de otro rubro',()=>{
 const w=DEMO_WORKSPACES[2];assert(!keys(w).includes('salud'));
 assert.equal(resolve({...w,rubro:'salud'}).tools.find(t=>t.key==='salud')?.status,'piloto');
});
test('Los módulos futuros no aparecen como operativos',()=>{
 const w={...DEMO_WORKSPACES[2],entitlements:PACKAGE_KEYS};
 for(const k of ['gastronomia','marketplace','envios'])assert.equal(resolve(w).tools.find(t=>t.key===k)?.status,'pendiente');
});
test('Sin plan tienda ni permiso tienda no se concede vitrina',()=>{
 const w=DEMO_WORKSPACES[2];assert.equal(resolve({...w,storePlan:null}).publicStore,false);
 assert.equal(resolve({...w,entitlements:['fideliza']}).publicStore,false);
});
