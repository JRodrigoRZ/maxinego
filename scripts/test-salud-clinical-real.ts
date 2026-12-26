import {test} from 'node:test';
import assert from 'node:assert/strict';
import {realClinicalCall,parseRealProfile,emptyBody,clinicalSpecialties,type RealClinicalClient} from '../src/lib/saludClinicalReal';
const id='00000000-0000-4000-8000-000000000001',tenant='00000000-0000-4000-8000-000000000002';
test('real clinical roles do not inherit commercial identity or pilot role',()=>{
 assert.equal(parseRealProfile({user_id:id,role:'professional',specialty:'nut',privacy_version:'TEST-1'}).role,'professional');
 assert.throws(()=>parseRealProfile({user_id:id,role:'superadmin',specialty:null,privacy_version:'TEST-1'}));
 assert.throws(()=>parseRealProfile({user_id:id,role:'reception',specialty:'den',privacy_version:'TEST-1'}));
 assert.throws(()=>parseRealProfile({user_id:id,role:'professional',specialty:'nut',privacy_version:''}));
 assert.throws(()=>parseRealProfile({user_id:id,role:'reception',specialty:null,privacy_version:'TEST-1',solo_practice:true}));
 assert.throws(()=>parseRealProfile({user_id:id,role:'professional',specialty:'nut',privacy_version:'TEST-1',solo_practice:'true'}));
});
test('real clinical body is empty for each validated specialty, not synthetic selectable diagnoses',()=>{
 for(const s of Object.keys(clinicalSpecialties) as Array<keyof typeof clinicalSpecialties>){const body=emptyBody(s);assert.equal(body.specialty,s);assert.equal(body.reason,'');assert.equal(body.assessment,'');assert.equal(body.plan,'');}
});
test('real RPC uses explicit centre only and rejects denied responses',async()=>{
 const calls:unknown[]=[];const client={rpc:(m:string,a:unknown)=>{calls.push({m,a});return Promise.resolve({data:{ok:true,data:[]},error:null})}} as unknown as RealClinicalClient;
 await realClinicalCall(client,tenant,'list',null,{query:'Ficticio'});
 assert.deepEqual(calls,[{m:'salud_clinical_records',a:{p_centre:tenant,p_patient:null,p_operation:'list',p_input:{query:'Ficticio'}}}]);
 await assert.rejects(()=>realClinicalCall(client,'invalid','list'));
 await assert.rejects(()=>realClinicalCall({rpc:()=>Promise.resolve({data:{ok:false},error:null})} as unknown as RealClinicalClient,tenant,'list'));
});
test('login and workspaces render without clinical content; registration restricted to reception or an approved solo professional',async()=>{
 const React=await import('react'),{renderToStaticMarkup}=await import('react-dom/server');
 const {RealSaludRecordsPanel,RealClinicalWorkspace}=await import('../src/components/storeadmin/RealSaludRecordsPanel');
 const login=renderToStaticMarkup(React.createElement(RealSaludRecordsPanel,{centreId:tenant}));
 assert.match(login,/Acceso clínico/);assert.doesNotMatch(login,/Registrar paciente/);
 for(const [role,specialty] of [['reception',null],['professional','nut']] as const){
  const html=renderToStaticMarkup(React.createElement(RealClinicalWorkspace,{centreId:tenant,client:{} as RealClinicalClient,profile:{user_id:id,role,specialty,privacy_version:'TEST-1'},onExit:()=>{}}));
  assert.match(html,/Sin fichas autorizadas/);
  if(role==='reception')assert.match(html,/Registrar paciente/);else assert.doesNotMatch(html,/Registrar paciente/);
 }
 const solo=renderToStaticMarkup(React.createElement(RealClinicalWorkspace,{centreId:tenant,client:{} as RealClinicalClient,profile:{user_id:id,role:'professional',specialty:'nut',privacy_version:'TEST-1',solo_practice:true},onExit:()=>{}}));
 assert.match(solo,/consulta unipersonal/);assert.match(solo,/Registrar paciente/);assert.match(solo,/Responsable: tu cuenta clínica individual/);assert.doesNotMatch(solo,/Profesional responsable<select/);
});

test('Tirce clinical onboarding only accepts the exact site and does not open records',async()=>{
 const {tirceClinicalOnboarding,TIRCE_CLINICAL_CENTRE}=await import('../src/lib/tirceClinicalOnboarding');
 const calls:unknown[]=[];
 const client={rpc:(m:string,a:unknown)=>{calls.push({m,a});return Promise.resolve({data:{assigned:true,verified:false,locked:true},error:null})}} as unknown as RealClinicalClient;
 const result=await tirceClinicalOnboarding(client,TIRCE_CLINICAL_CENTRE,'assign','clinic@example.invalid');
 assert.deepEqual(result,{assigned:true,verified:false,locked:true});
 assert.deepEqual(calls,[{m:'tirce_clinical_onboarding',a:{p_centre:TIRCE_CLINICAL_CENTRE,p_action:'assign',p_email:'clinic@example.invalid',p_confirmation:'TIRCE-CUENTA-INDIVIDUAL-1'}}]);
 await assert.rejects(()=>tirceClinicalOnboarding(client,tenant,'verify'));
 const denied={rpc:()=>Promise.resolve({error:{code:'42501'},data:null})} as unknown as RealClinicalClient;
 await assert.rejects(()=>tirceClinicalOnboarding(denied,TIRCE_CLINICAL_CENTRE,'verify'));
});

test('successful Tirce onboarding ends at a dedicated confirmation with no login or MFA repetition',async()=>{
 const React=await import('react'),{renderToStaticMarkup}=await import('react-dom/server');
 const {ClinicalOnboardingComplete}=await import('../src/components/storeadmin/RealSaludRecordsPanel');
 const html=renderToStaticMarkup(React.createElement(ClinicalOnboardingComplete));
 assert.match(html,/Cuenta clínica validada con doble factor/);
 assert.match(html,/expedientes siguen bloqueados/);
 assert.match(html,/href="\/tienda\/tirce"/);
 assert.doesNotMatch(html,/<form|<input|<button|Registrar paciente|Nueva consulta/);
});

test('clinical release only sends explicit signed review actions for Tirce and rejects malformed evidence',async()=>{
 const {tirceClinicalRelease,TIRCE_PRIVACY_VERSION}=await import('../src/lib/tirceClinicalRelease');
 const {TIRCE_CLINICAL_CENTRE}=await import('../src/lib/tirceClinicalOnboarding');
 const calls:unknown[]=[];
 const payload={locked:true,clinical_reviewed:false,recovery_reviewed:false,privacy_reviewed:false};
 const client={rpc:(m:string,a:unknown)=>{calls.push({m,a});return Promise.resolve({data:payload,error:null})}} as unknown as RealClinicalClient;
 await assert.rejects(()=>tirceClinicalRelease(client,tenant,'open'));
 await assert.rejects(()=>tirceClinicalRelease(client,TIRCE_CLINICAL_CENTRE,'recovery_review','bad'));
 assert.equal(calls.length,0);
 await tirceClinicalRelease(client,TIRCE_CLINICAL_CENTRE,'clinical_review');
 assert.deepEqual(calls[0],{m:'tirce_clinical_release',a:{p_centre:TIRCE_CLINICAL_CENTRE,p_action:'clinical_review',p_confirmation:TIRCE_PRIVACY_VERSION,p_evidence:null}});
 await tirceClinicalRelease(client,TIRCE_CLINICAL_CENTRE,'recovery_review','a'.repeat(64));
 assert.equal(calls.length,2);
});
test('the professional review has no records and starts without approval',async()=>{
 const React=await import('react'),{renderToStaticMarkup}=await import('react-dom/server');
 const {TirceClinicalReview}=await import('../src/components/storeadmin/TirceClinicalReview');
 const html=renderToStaticMarkup(React.createElement(TirceClinicalReview,{busy:false,onApprove:()=>{},onExit:()=>{}}));
 assert.match(html,/TIRCE-SALUD-PRIV-1/);
 assert.match(html,/disabled=""[^>]*>Registrar mi aprobación clínica/);
 assert.doesNotMatch(html,/Registrar paciente|Nueva consulta/);
});

test('locked verified Tirce preview exposes demo tools, no real inputs or patient data',async()=>{
 const React=await import('react'),{renderToStaticMarkup}=await import('react-dom/server');
 const {TirceClinicalPreview}=await import('../src/components/storeadmin/TirceClinicalPreview');
 const html=renderToStaticMarkup(React.createElement(TirceClinicalPreview,{status:{locked:true,clinical_reviewed:true,privacy_reviewed:true,recovery_reviewed:false}}));
 for(const label of ['Panel clínico','Vista previa protegida','Agenda','Pacientes','Expedientes','Consultas','Copias y derivaciones','Revisión clínica: confirmada','Recuperación: pendiente','Ver agenda pública real'])assert.match(html,new RegExp(label));
 assert.doesNotMatch(html,/<input|<textarea| type="password"|Paciente real/);
 const unknown=renderToStaticMarkup(React.createElement(TirceClinicalPreview,{status:null}));
 assert.match(unknown,/Revisión clínica: sin consultar/);
});
