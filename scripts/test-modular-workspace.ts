import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {decodeWorkspace,decodeWorkspacePage,WORKSPACE_MODULES,type Workspace} from '../src/lib/modularWorkspace';
const id='10000000-0000-4000-8000-000000000010';
const base={id,revision:id,name:'Piloto M1B Fideliza',mode:'modules_only',status:'draft',pilot_only:true,created_at:'2026-12-26T00:00:00Z',has_store:false,operational:false,billable:false,assigned:['fideliza'],clientes_included:true};
test('private workspace must explicitly deny storefront, operations, and billing',()=>{
 assert.equal(decodeWorkspace(base).mode,'modules_only');
 for(const change of [{has_store:true},{operational:true},{billable:true},{pilot_only:false},{mode:'store'},{revision:'bad'},{id:'bad'}])assert.throws(()=>decodeWorkspace({...base,...change}));
 assert.throws(()=>decodeWorkspace({...base,assigned:['billar'],clientes_included:false}));
 assert.throws(()=>decodeWorkspace({...base,assigned:['fideliza','fideliza']}));
 assert.throws(()=>decodeWorkspace({...base,clientes_included:false}));
 assert.equal(decodeWorkspace({...base,assigned:['connect','conversa'],clientes_included:false}).clientes_included,false);
 assert.equal(decodeWorkspacePage({total:1,items:[base]}).items.length,1);
 assert.throws(()=>decodeWorkspacePage({total:1,items:Array(21).fill(base)}));
});
test('M1B catalog separates five modules, not store rubros or future expansions',()=>{
 assert.deepEqual(WORKSPACE_MODULES.map(m=>m.id),['fideliza','referidos','crm','conversa','connect']);
});
test('SuperAdmin preview exposes individual administrative rights only, no payment or store activation',async()=>{
 const {ModularWorkspaceCard}=await import('../src/components/superadmin/SuperAdminModularWorkspaces');
 const props={w:decodeWorkspace(base),busy:false,onAssign:()=>{},onState:()=>{},onAudit:()=>{}};
 const html=renderToStaticMarkup(createElement(ModularWorkspaceCard,props));
 assert.match(html,/Sin escaparate/);assert.match(html,/Derecho registrado · no operativo/);assert.match(html,/No hay plan, cobro ni cuenta de usuario/);
 assert.match(html,/MaxiNego Connect/);assert.match(html,/Marcar configuración lista/);
 assert.doesNotMatch(html,/Activar tienda|Pagar plan|<form/);
 const suspended=renderToStaticMarkup(createElement(ModularWorkspaceCard,{...props,w:{...props.w,status:'suspended'} as Workspace}));
 assert.match(suspended,/Reanudar borrador/);assert.doesNotMatch(suspended,/Marcar configuración lista/);
 assert.match(suspended,/disabled=""[^>]*>Retirar derecho/);
});
