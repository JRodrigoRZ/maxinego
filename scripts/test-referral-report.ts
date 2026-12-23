import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileReferralReport,readReferralReport} from '../src/lib/referralReport';
import type {ReferralLeadState,ReferralLead} from '../src/lib/referralLeads';
import type {ReferralCreditState} from '../src/lib/referralCredits';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
process.env.VITE_SUPABASE_URL='https://report.invalid';process.env.VITE_SUPABASE_ANON_KEY='test';
const date='2026-12-23T03:00:00Z',revision='10000000-0000-4000-8000-000000000001',id='10000000-0000-4000-8000-000000000002';
function lead(i:number,status:ReferralLead['status']='validated'):ReferralLead{
 return {fixture_key:'LAB-REF-'+String(i).padStart(2,'0'),plan:i%2===0?'pro':'basic',status,revision,requested_at:date,reviewed_at:status==='pending'?null:date,rejection_reason:status==='rejected'?'no_pago':null};
}
const leads:ReferralLeadState={can_review:true,invitation_issued:true,leads:[lead(1),lead(2),lead(3),lead(4),lead(5,'pending'),lead(6,'rejected')]};
const group=['LAB-REF-01','LAB-REF-02','LAB-REF-03'];
const credits:ReferralCreditState={can_review:true,valid_count:4,unused_count:1,next_group:['LAB-REF-04'],credits:[{id,months:1,created_at:date,applied_at:date,sources:group}]};
test('report reconciles counts, requested plans, next group and applied credits',()=>{
 const r=reconcileReferralReport(leads,credits);
 assert.deepEqual([r.pending,r.validated,r.rejected,r.basic,r.pro,r.unused,r.available,r.applied],[1,4,1,3,3,1,0,1]);
 assert.equal(r.leads[0].creditId,id);assert.equal(r.leads[3].creditId,null);
 assert.doesNotMatch(JSON.stringify(r),/revision|actor|code/i);assert.equal(r.nextGroup[0],'LAB-REF-04');
});
test('no invitation and no records is a verified empty report',()=>{
 const r=reconcileReferralReport({can_review:true,invitation_issued:false,leads:[]},{can_review:true,valid_count:0,unused_count:0,next_group:[],credits:[]});
 assert.equal(r.invitationIssued,false);assert.equal(r.leads.length,0);
});
test('only server-confirmed SuperAdmin can read the central report',()=>{
 assert.throws(()=>reconcileReferralReport({...leads,can_review:false},credits),/Solo SuperAdmin/);
 assert.throws(()=>reconcileReferralReport(leads,{...credits,can_review:false}),/Solo SuperAdmin/);
});
test('inconsistent snapshots are never shown as reconciled',()=>{
 assert.throws(()=>reconcileReferralReport({...leads,leads:leads.leads.slice(1)},credits));
 assert.throws(()=>reconcileReferralReport(leads,{...credits,next_group:['LAB-REF-05']}));
 assert.throws(()=>reconcileReferralReport(leads,{...credits,credits:[{...credits.credits[0],sources:['LAB-REF-01','LAB-REF-02','LAB-REF-06']}]}));
});
test('one retry if concurrent change, no retry on access error',async()=>{
 let count=0;
 const result=await readReferralReport(async()=>++count===1?{...leads,leads:leads.leads.slice(1)}:leads,async()=>credits,new AbortController().signal);
 assert.equal(result.validated,4);assert.equal(count,2);
 count=0;
 await assert.rejects(()=>readReferralReport(async()=>{count++;return {...leads,can_review:false}},async()=>credits,new AbortController().signal));
 assert.equal(count,1);
});
test('continually inconsistent or aborted reads do not display data',async()=>{
 let count=0;
 await assert.rejects(()=>readReferralReport(async()=>{count++;return {...leads,leads:leads.leads.slice(1)}},async()=>credits,new AbortController().signal));assert.equal(count,2);
 const c=new AbortController();c.abort();
 await assert.rejects(()=>readReferralReport(async()=>{throw Error('should not read')},async()=>credits,c.signal),e=>(e as Error).name==='AbortError');
});
test('mobile-safe summary renders fictitious source names and traceability without raw credentials',async()=>{
 const {ReferralReportContent,ReferralControlView}=await import('../src/components/superadmin/SuperAdminReferrals');
 const report=reconcileReferralReport(leads,credits);
 const html=renderToStaticMarkup(createElement(ReferralReportContent,{report,onSelect:()=>{}}));
 for(const t of ['Altas válidas','Meses aplicados','Trazabilidad de solicitudes','Café Nube','Sin acreditar','BON-10000000','Gestionar solicitudes','Gestionar beneficios'])assert.match(html,new RegExp(t));
 assert.doesNotMatch(html,/MXR-|revision|@example/);
 const shell=renderToStaticMarkup(createElement(ReferralControlView,{report:()=>html,leads:null,credits:null,onLab:()=>{}}));
 assert.match(shell,/PILOTO 3D/);assert.match(shell,/Solo datos ficticios/);
});
