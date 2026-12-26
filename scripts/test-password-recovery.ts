import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Session} from '@supabase/supabase-js';
import {PASSWORD_RECOVERY_REDIRECT,readRecoveryIntent,recoveryTracker,startRecoveryTracker} from '../src/lib/passwordRecovery';
const jwt=(sub:string,session_id:string)=>'x.'+Buffer.from(JSON.stringify({sub,session_id})).toString('base64url')+'.x';
const session=(sub:string,sid:string)=>({user:{id:sub},access_token:jwt(sub,sid)}) as Session;
const loc=(hash='',search='',pathname='/login')=>({pathname,hash,search});
const callback=(s:Session)=>loc('#access_token='+s.access_token+'&refresh_token=ficticio&expires_in=3600&token_type=bearer&type=recovery');
test('canonical recovery uses an actual HTTPS path with no fragment or merchant host',()=>{
 const u=new URL(PASSWORD_RECOVERY_REDIRECT);assert.equal(u.origin,'https://www.maxinego.app');assert.equal(u.pathname,'/login');assert.equal(u.hash,'');
});
test('old malformed, expired, incomplete and fabricated recovery links never confirm a session',()=>{
 for(const value of [loc('#/login#access_token=fake&type=recovery'),loc('#error=access_denied&error_code=otp_expired'),loc('','?type=recovery'),loc('','?recuperacion=1'),loc('#access_token=fake&type=recovery'),loc('#type=recovery')])assert.equal(readRecoveryIntent(value).status,'invalid');
 assert.equal(readRecoveryIntent(loc('#/login')).status,'idle');assert.equal(readRecoveryIntent(loc('#prod-example','','/tienda/tirce')).status,'idle');
});
test('valid-looking callback waits for the SDK recovery event and rejects different accounts or sessions',()=>{
 const s=session('owner','new');const tracker=recoveryTracker(readRecoveryIntent(callback(s)));
 assert.equal(tracker.getStatus(),'checking');assert.equal(tracker.isVerifiedFor(s),false);
 tracker.observe('SIGNED_IN',s);assert.equal(tracker.isVerifiedFor(s),false);
 tracker.observe('PASSWORD_RECOVERY',session('other','new'));assert.equal(tracker.getStatus(),'invalid');assert.equal(tracker.isVerifiedFor(s),false);
});
test('only matching recovery event authorizes password update; ordinary sign-in or sign-out revokes proof',()=>{
 const s=session('owner','new');const t=recoveryTracker(readRecoveryIntent(callback(s)));
 t.observe('PASSWORD_RECOVERY',s);assert.equal(t.getStatus(),'verified');assert.equal(t.isVerifiedFor(s),true);
 assert.equal(t.isVerifiedFor(session('owner','old')),false);assert.equal(t.isVerifiedFor(session('other','new')),false);
 t.observe('TOKEN_REFRESHED',s);assert.equal(t.isVerifiedFor(s),true);
 t.observe('SIGNED_IN',session('owner','old'));assert.equal(t.getStatus(),'invalid');assert.equal(t.isVerifiedFor(s),false);
 const t2=recoveryTracker(readRecoveryIntent(callback(s)));t2.observe('PASSWORD_RECOVERY',s);t2.observe('SIGNED_OUT',null);assert.equal(t2.isVerifiedFor(s),false);
});
test('missing callback notification safely expires even when another session exists',()=>{
 const s=session('owner','new');const t=recoveryTracker(readRecoveryIntent(callback(s)));t.finishInitialization();assert.equal(t.getStatus(),'invalid');
 t.observe('PASSWORD_RECOVERY',s);assert.equal(t.isVerifiedFor(s),false);t.clear();assert.equal(t.getStatus(),'idle');
});
test('SDK recovery event captured before UI mount; initialization failure never enables form',async()=>{
 const s=session('owner','new');
 let callbackFn:(event:string,value:Session|null)=>void=()=>{};
 let finish!:()=>void;
 const init=new Promise<void>(r=>{finish=r});
 const fake={auth:{onAuthStateChange:(fn:typeof callbackFn)=>{callbackFn=fn},initialize:()=>init}};
 const t=startRecoveryTracker(fake as any,callback(s));callbackFn('PASSWORD_RECOVERY',s);finish();
 await new Promise(r=>setTimeout(r,5));assert.equal(t.isVerifiedFor(s),true);
 const t2=startRecoveryTracker({auth:{onAuthStateChange:()=>{},initialize:()=>Promise.reject(Error('invalid link'))}} as any,callback(s));
 await new Promise(r=>setTimeout(r,5));assert.equal(t2.getStatus(),'invalid');
});
