import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifyFidelizaState,isModularQr} from '../src/lib/modularFideliza';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const a=id(1),p=id(2),c=id(3),s=id(4),m=id(5);
const base={workspace_id:a,simulation:true,fideliza:true,program:{goal:5,reward:'producto_demo',enabled:true,revision:id(6)},customers:[{id:p,alias:1}],cards:[{id:c,profile_id:p,goal:5,reward:'producto_demo',revoked:false,balance:1}],sources:[{id:s,card_id:c,kind:'venta_demo',reference:'LAB-M1D-123456',verified:true,cancelled:false,used:true,reversed:false}],movements:[{id:m,card_id:c,kind:'stamp',delta:1,source_id:s,reversed:false,at:'2026-12-26T00:00:00Z'}]};
test('M1D only accepts verified simulated records from the requested workspace',()=>{
 assert.equal(verifyFidelizaState(base,a).cards[0].balance,1);
 assert.throws(()=>verifyFidelizaState(base,id(99)));
 for(const change of [{simulation:false},{fideliza:false},{cards:[{...base.cards[0],profile_id:id(99)}]},{sources:[{...base.sources[0],reference:'REAL-123'}]},{cards:[{...base.cards[0],balance:-1}]}])assert.throws(()=>verifyFidelizaState({...base,...change},a));
 assert.throws(()=>verifyFidelizaState({...base,customers:[base.customers[0],base.customers[0]]},a));
 assert.equal(verifyFidelizaState({...base,fideliza:false,program:null,cards:[],sources:[],movements:[]},a).customers.length,1);
});
test('standalone QR namespace never accepts legacy store QR or URL',()=>{
 assert.equal(isModularQr('MXF-M1D:'+'a'.repeat(64)),true);
 for(const v of ['MXF1:'+'a'.repeat(64),'MXF-M1D:'+'a'.repeat(63),'https://www.maxinego.app/tienda/demo','MXF-M1D:'+'G'.repeat(64)])assert.equal(isModularQr(v),false);
});
test('separate admin preview and independent workspace share single actual panel, no real contact inputs',()=>{
 const ui=readFileSync(new URL('../src/components/ModularFidelizaPanel.tsx',import.meta.url),'utf8');
 assert.match(ui,/Simulación privada/);assert.match(ui,/no es una integración/);assert.match(ui,/Canjear recompensa ficticia/);assert.match(ui,/Revertir/);
 assert.doesNotMatch(ui,/localStorage|sessionStorage|type="email"|type="tel"/);
 const admin=readFileSync(new URL('../src/components/superadmin/SuperAdminModularWorkspaces.tsx',import.meta.url),'utf8');
 assert.match(admin,/Probar Clientes\/Fideliza M1D/);assert.match(admin,/workspace=\{w.id\} admin/);
 const member=readFileSync(new URL('../src/components/ModularWorkspacePanel.tsx',import.meta.url),'utf8');assert.match(member,/workspace=\{verified.workspace.id\}/);
});
