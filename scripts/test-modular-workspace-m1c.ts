import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync} from 'node:fs';
import {decodeWorkspace,isModularPilotEmail} from '../src/lib/modularWorkspace';
import {ModularPilotContent} from '../src/components/ModularWorkspacePanel';
const id='10000000-0000-4000-8000-000000000010';
const base={id,revision:id,name:'Piloto M1B Fideliza',mode:'modules_only',status:'configured',pilot_only:true,created_at:'2026-12-26T00:00:00Z',has_store:false,operational:false,billable:false,assigned:['fideliza'],clientes_included:true};
test('independent member panel only exposes assigned tools with no execution or storefront',()=>{
 const html=renderToStaticMarkup(createElement(ModularPilotContent,{workspace:decodeWorkspace(base)}));
 assert.match(html,/MaxiNego Fideliza/);assert.match(html,/Clientes/);assert.match(html,/sin tienda digital/);assert.doesNotMatch(html,/MaxiNego Connect|MaxiNego Conversa|MaxiNego Referidos|MaxiNego CRM|<form|<button/);
 const meta=renderToStaticMarkup(createElement(ModularPilotContent,{workspace:decodeWorkspace({...base,assigned:['connect','conversa'],clientes_included:false})}));
 assert.match(meta,/MaxiNego Connect/);assert.match(meta,/MaxiNego Conversa/);assert.doesNotMatch(meta,/MaxiNego Fideliza|Clientes|<button/);
});
test('pilot email is navigation hint only and not a store role',()=>{
 assert.equal(isModularPilotEmail('m1c-'+'a'.repeat(32)+'@example.invalid'),true);
 for(const x of ['admin@example.com','m1c-test@example.invalid','m1c-'+'a'.repeat(32)+'@real.com'])assert.equal(isModularPilotEmail(x),false);
 const source=readFileSync(new URL('../src/lib/modularWorkspace.ts',import.meta.url),'utf8');assert.match(source,/rpc\('modular_my_workspace'\)/);
 const router=readFileSync(new URL('../src/context/RouterContext.tsx',import.meta.url),'utf8');assert.match(router,/cleanPath==='\/mis-modulos'/);assert.match(router,/redirect:'\/mis-modulos'/);
});
test('pilot provisioning requires existing authenticated SuperAdmin and preflight before creating Auth user',()=>{
 const endpoint=readFileSync(new URL('../api/superadmin/create-store-owner.ts',import.meta.url),'utf8');
 assert.ok(endpoint.indexOf('authData.user.id.toLowerCase()')<endpoint.indexOf("body.operation === 'modular_pilot_account'"));
 const source=readFileSync(new URL('../src/server/modularPilotAccount.ts',import.meta.url),'utf8');
 assert.ok(source.indexOf("p_action:'preflight'")<source.indexOf('auth.admin.createUser'));
 assert.match(source,/mx_modular_pilot_workspace:id/);assert.match(source,/randomBytes\(24\)/);assert.doesNotMatch(source,/\.from\('stores'\)|sendEmail|inviteUserByEmail/);
});
