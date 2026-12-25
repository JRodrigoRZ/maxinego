import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCrmCampaignReport,simulationLabel} from '../src/lib/crmCampaignReports';
import {type CrmDraft,type CrmSimulation} from '../src/lib/crmCampaignsPilot';
import {CUSTOMER_DIRECTORY_PILOT_ID as lab} from '../src/lib/customerDirectory';
const now=Date.parse('2026-12-26T03:59:00Z'); // 25/12 23:59 Bolivia
const d=(id:string,revision='new'):CrmDraft=>({id,tenant_id:lab,name:'Prueba '+id,template:'Hola {nombre}',segment:'winback',channel:'whatsapp',evidence:'pilot_simulation_v1',revision,created_at:'2026-12-01T04:00:00Z',updated_at:'2026-12-25T04:00:00Z'});
const s=(id:string,campaign_id:string,campaign_revision:string,recorded_at:string,selected_count=3):CrmSimulation=>({id,campaign_id,campaign_revision,tenant_id:lab,evidence:'pilot_simulation_v1',real_messages:0,recorded_at,selected_count});
test('período usa día civil Bolivia, no UTC ni eventos futuros',()=>{
 const report=buildCrmCampaignReport(lab,[d('a')],[s('before','a','new','2026-12-19T03:59:00Z'),s('start','a','new','2026-12-19T04:00:00Z'),s('last','a','new','2026-12-26T03:58:00Z'),s('future','a','new','2026-12-26T04:00:00Z')],[],7,now);
 assert.equal(report.today,'2026-12-25');assert.equal(report.from,'2026-12-19');assert.deepEqual(report.recent.map(x=>x.id),['last','start']);assert.equal(report.days.length,2);
});
test('selecciones acumuladas no son alcance único, revisión anterior se distingue',()=>{
 const report=buildCrmCampaignReport(lab,[d('a'),d('b')],[s('1','a','old','2026-12-24T04:30:00Z'),s('2','a','new','2026-12-25T04:30:00Z')],[],'all',now);
 assert.equal(report.draftCount,2);assert.equal(report.simulatedCampaigns,1);assert.equal(report.simulationCount,2);assert.equal(report.selections,6);assert.equal(report.earlierRevisionCount,1);assert.equal(report.activities[0].currentVersion,1);assert.equal(report.activities[1].simulations,0);assert.equal(report.realMessages,0);
 assert.match(simulationLabel(report.recent[1],d('a')),/Versión anterior.*nombre actual/);assert.equal(simulationLabel(report.recent[0],d('a')),'Prueba a');
});
test('una versión editada nunca figura como probada por un evento anterior',()=>{
 const report=buildCrmCampaignReport(lab,[d('a')],[s('1','a','old','2026-12-25T04:30:00Z')],[],30,now);
 assert.equal(report.activities[0].currentVersion,0);assert.equal(report.activities[0].simulations,1);
});
test('falla cerrado ante tenant ajeno, evento duplicado, huérfano, inválido o envío real',()=>{
 const a=d('a'), e=s('1','a','new','2026-12-25T04:30:00Z');
 assert.throws(()=>buildCrmCampaignReport('otro',[a],[e],[],30,now));
 for(const events of [[e,e],[{...e,tenant_id:'otro'}],[{...e,campaign_id:'b'}],[{...e,real_messages:1} as any],[{...e,recorded_at:'bad'}],[{...e,selected_count:0}],[{...e,selected_count:5001}]]){
  assert.throws(()=>buildCrmCampaignReport(lab,[a],events,[],30,now));
 }
 assert.throws(()=>buildCrmCampaignReport(lab,[a,a],[e],[],30,now));
});
test('panel sin datos no inventa resultados ni registros',()=>{
 const r=buildCrmCampaignReport(lab,[],[],[],90,now);
 assert.equal(r.simulationCount,0);assert.equal(r.draftCount,0);assert.equal(r.selections,0);assert.equal(r.segments.length,4);assert.deepEqual(r.currentAudience,{total:0,eligible:0,excluded:0});assert.deepEqual(r.days,[]);
});
test('renderiza el panel con estados honestos y controles de período',async()=>{
 const {createElement}=await import('react');
 const {renderToStaticMarkup}=await import('react-dom/server');
 const {CrmReportsView}=await import('../src/components/storeadmin/StoreAdminCrmReports');
 const html=renderToStaticMarkup(createElement(CrmReportsView,{tenantId:lab,data:{drafts:[d('a')],history:[s('1','a','old','2026-12-25T04:30:00Z')],rows:[],checkedAt:now},onRefresh:()=>{}}));
 for(const label of ['Seguimiento comercial','Últimos 7 días','Solo versiones anteriores','Versión anterior de Prueba a','0 mensajes reales enviados','no se pueden medir todavía'])assert.ok(html.includes(label),label);
 assert.ok(!html.includes('Enviar campaña'));
});
