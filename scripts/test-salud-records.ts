import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clinicalCall,decodeClinicalCards,decodeClinicalRole,detailOptions,sampleBody,referralEntries,type ClinicalClient,type ClosedEntry,type ClinicalRecord} from '../src/lib/saludRecords';
import {SALUD_LAB_ID} from '../src/lib/saludAgenda';
const id='00000000-0000-4000-8000-000000000001';
const id2='00000000-0000-4000-8000-000000000002';
test('four distinct synthetic templates match all specialties',()=>{
 assert.deepEqual(Object.keys(detailOptions),['nut','den','med','est']);
 for(const s of ['nut','den','med','est'] as const){const v=sampleBody(s);assert.equal(v.specialty,s);assert.equal(v.detail,detailOptions[s][0]);}
});
test('role must be authenticated server response with recognized specialty',()=>{
 assert.equal(decodeClinicalRole({user_id:id,role:'professional',specialty:'med',aal:'aal2'}).specialty,'med');
 assert.equal(decodeClinicalRole({user_id:id,role:'reception',specialty:null,aal:'aal1'}).role,'reception');
 for(const role of [{user_id:id,role:'superadmin',specialty:null,aal:'aal2'},{user_id:id,role:'professional',specialty:'general',aal:'aal2'},{user_id:id,role:'reception',specialty:'nut',aal:'aal2'},{user_id:id,role:'professional',specialty:'nut',aal:'none'}])assert.throws(()=>decodeClinicalRole(role));
});
test('patient cards require synthetic identifiers and explicit access',()=>{
 const row={id,owner_id:id2,code:'SAL-DEMO-001',specialty:'nut',access:'owner'};
 assert.equal(decodeClinicalCards([row]).length,1);
 assert.throws(()=>decodeClinicalCards([{...row,code:'Nombre real'}]));
 assert.throws(()=>decodeClinicalCards([{...row,access:'superadmin'}]));
});
test('RPC always sends fixed laboratory regardless of input, never role claims',async()=>{
 const calls:unknown[]=[];
 const client={rpc:(method:string,args:unknown)=>{calls.push({method,args});return Promise.resolve({data:{ok:true,data:[]},error:null})}} as unknown as ClinicalClient;
 await clinicalCall(client,'list');
 assert.deepEqual(calls,[{method:'salud_1b_pilot',args:{centre_id:SALUD_LAB_ID,patient_id:null,operation:'list',input:{}}}]);
 await assert.rejects(()=>clinicalCall(client,'open','not-id'));
});
test('RPC denial and network failure never appear as empty success',async()=>{
 const mk=(data:unknown,error:unknown)=>({rpc:()=>Promise.resolve({data,error})}) as unknown as ClinicalClient;
 await assert.rejects(()=>clinicalCall(mk({ok:false,error:'access_denied'},null),'list'));
 await assert.rejects(()=>clinicalCall(mk(null,{message:'network'}),'list'));
});
test('only unexpired referral entries and deduplicated authorized snapshots displayed',()=>{
 const entry:ClosedEntry={id,author_id:id2,closed_at:'2026-01-01T00:00:00Z',body:sampleBody('den'),addenda:[]};
 const later={...entry,addenda:[{id:id2,body:'Aclaración ficticia',created_at:'2026-01-01T00:01:00Z'}]};
 const record:ClinicalRecord={access:'referral',patient:{id,code:'SAL-DEMO-001'},grants:[{id,expires_at:'2026-01-02T00:00:00Z',entries:[later]},{id:id2,expires_at:'2026-01-04T00:00:00Z',entries:[entry]}]};
 assert.equal(referralEntries(record,Date.parse('2026-01-03')).length,1);
 assert.equal(referralEntries(record,Date.parse('2026-01-03'))[0].addenda.length,0);
 assert.deepEqual(referralEntries(record,Date.parse('2026-01-05')),[]);
});
test('clinical login and role-specific workspace render without clinical data in initial HTML',async()=>{
 const React=await import('react');
 const {renderToStaticMarkup}=await import('react-dom/server');
 const {SaludRecordsPanel,ClinicalWorkspace}=await import('../src/components/storeadmin/SaludRecordsPanel');
 const login=renderToStaticMarkup(React.createElement(SaludRecordsPanel));
 assert.match(login,/Correo de cuenta de prueba/);
 assert.doesNotMatch(login,/SAL-DEMO-001/);
 for(const [role,specialty] of [['reception',null],['professional','est']] as const){
  const html=renderToStaticMarkup(React.createElement(ClinicalWorkspace,{client:{} as ClinicalClient,profile:{user_id:id,role,specialty,aal:'aal2'},onExit:()=>{}}));
  assert.match(html,/No hay fichas autorizadas/);
  if(role==='reception')assert.match(html,/Citas atendidas disponibles/);else assert.doesNotMatch(html,/Citas atendidas disponibles/);
 }
});
