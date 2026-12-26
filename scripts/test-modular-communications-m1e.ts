import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifyCommunications,TEMPLATES} from '../src/lib/modularCommunications';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const a=id(1),p=id(2),r=id(3),c=id(4),q=id(5);
const base={workspace_id:a,simulation:true,real_sends:0,crm:true,conversa:true,connect:true,ready:true,connection:{state:'simulated',revision:id(6)},profiles:[{id:p,alias:1}],recipients:[{id:r,alias:1,profile_id:p,segment:'vip',consent:true}],campaigns:[{id:c,origin:'crm',template:'promo_demo',audience:'vip',state:'queued',pending:1,delivered:0,excluded:0}],queue:[{id:q,campaign_id:c,recipient_id:r,state:'pending'}],inbox:[],audit_count:5};
test('communication response denies non-simulated traffic, foreign workspace and invalid references',()=>{
 assert.equal(verifyCommunications(base,a).queue.length,1);assert.throws(()=>verifyCommunications(base,id(9)));
 for(const x of [{simulation:false},{real_sends:1},{ready:false},{connect:false},{crm:false},{conversa:false},{queue:[{...base.queue[0],recipient_id:id(99)}]},{recipients:[{...base.recipients[0],segment:'unknown'}]}])assert.throws(()=>verifyCommunications({...base,...x},a));
});
test('Connect-only and Conversa-only work without CRM profile access',()=>{
 const connect={...base,crm:false,conversa:false,ready:false,profiles:[],recipients:[],campaigns:[],queue:[]};assert.equal(verifyCommunications(connect,a).connect,true);
 const conversa={...base,crm:false,connect:false,ready:false,connection:null,profiles:[],recipients:[{...base.recipients[0],profile_id:null,segment:'new'}],campaigns:[{...base.campaigns[0],origin:'conversa',audience:'all',state:'draft',pending:0}],queue:[]};
 assert.equal(verifyCommunications(conversa,a).conversa,true);assert.deepEqual(Object.keys(TEMPLATES),['promo_demo','confirmacion_demo','codigo_demo']);
});
test('same independent panel in admin/member, no real provider calls or credential/phone inputs',()=>{
 const ui=readFileSync(new URL('../src/components/ModularCommunicationsPanel.tsx',import.meta.url),'utf8');
 assert.match(ui,/ninguna plantilla está aprobada por Meta/);assert.match(ui,/Mensajes reales enviados: 0/);assert.match(ui,/Simular baja/);assert.match(ui,/Simular respuesta dentro de 24 h/);assert.doesNotMatch(ui,/type="tel"|type="email"|type="password"|localStorage|graph.facebook.com/);
 const admin=readFileSync(new URL('../src/components/superadmin/SuperAdminModularWorkspaces.tsx',import.meta.url),'utf8');assert.match(admin,/Probar CRM\/Conversa\/Connect M1E/);
 const member=readFileSync(new URL('../src/components/ModularWorkspacePanel.tsx',import.meta.url),'utf8');assert.match(member,/ModularCommunicationsPanel/);
});
