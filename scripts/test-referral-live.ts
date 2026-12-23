import test from 'node:test';
import assert from 'node:assert/strict';
import {liveReferralUrl,liveReferralMessageLines,referralCodeFromSearch,parseLiveReferral,parseLiveReferralAdmin} from '../src/lib/referralLive';
const code='MXN-0123456789abcdef0123456789abcdef';
const ids=['10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003'];
const stamp='2026-12-23T09:00:00Z';
test('commercial code reaches the contact form; pilot and malformed/duplicate codes do not',()=>{
 const u=new URL(liveReferralUrl(code));assert.equal(u.hostname,'www.maxinego.app');assert.equal(u.hash,'#formulario-contacto');
 assert.equal(referralCodeFromSearch(u.search),code);assert.match(liveReferralMessageLines(u.search)[1],new RegExp(code));
 for(const s of ['', '?ref=MXR-0123456789abcdef0123456789abcdef','?ref=javascript:alert(1)','?ref='+code+'&ref='+code,'?ref='+code+'%0abad'])assert.deepEqual(liveReferralMessageLines(s),[]);
 assert.throws(()=>liveReferralUrl('MXR-0123456789abcdef0123456789abcdef'));
});
test('merchant parser keeps only aggregate counts and invitation, never other merchants',()=>{
 const state={invitation:{code,issued_at:stamp},verified_count:4,unused_count:1,reconciled_groups:1};
 assert.deepEqual(parseLiveReferral({...state,private_phone:'example',recent:['secret']}),state);
 for(const bad of [{...state,unused_count:5},{...state,verified_count:-1},{...state,reconciled_groups:1.5},{...state,invitation:null}])
  assert.throws(()=>parseLiveReferral(bad));
});
test('admin parser rejects incorrect source groups and strips unexpected fields',()=>{
 const state={code,referrer_name:'Demo',enabled:true,verified_count:3,unused_count:3,reconciled_groups:0,next_group:ids,recent:[{name:'New shop',verified_at:stamp,reconciled:false}]};
 assert.deepEqual(parseLiveReferralAdmin({...state,secret:'private',recent:[{...state.recent[0],payment:'private'}]}),state);
 assert.throws(()=>parseLiveReferralAdmin({...state,next_group:[ids[0],ids[0]]}));
 assert.throws(()=>parseLiveReferralAdmin({...state,next_group:['LAB-REF-01']}));
 assert.throws(()=>parseLiveReferralAdmin({...state,recent:[{name:'shop',verified_at:'invalid',reconciled:false}]}));
});
