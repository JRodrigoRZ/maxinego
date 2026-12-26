import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
process.env.VITE_SUPABASE_URL='https://mfa-test.invalid';process.env.VITE_SUPABASE_ANON_KEY='test';
const source=readFileSync(new URL('../src/components/superadmin/SuperAdminMfa.tsx',import.meta.url),'utf8');
test('Authenticator QR accepts only SVG data, never remote URLs or HTML',async()=>{
 const {mfaQrImage}=await import('../src/components/superadmin/SuperAdminMfa');
 assert.match(mfaQrImage('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),/^data:image\/svg\+xml;utf-8,%3Csvg/);
 assert.equal(mfaQrImage('data:image/svg+xml;base64,eA=='),'data:image/svg+xml;base64,eA==');
 for(const path of ['https://remote.invalid/secret','javascript:alert(1)','<html>','data:text/html,x'])assert.throws(()=>mfaQrImage(path));
});
test('Enrollment on the current SuperAdmin requires current password and preserves verified factors',()=>{
 assert.match(source,/user\?\.profile==='superadmin'/);
 assert.match(source,/data\.user\?\.id!==user\?\.id/);
 assert.match(source,/signInWithPassword\(\{email:user\.email,password:entered\}\)/);
 assert.ok(source.indexOf('signInWithPassword')<source.indexOf('mfa.enroll'));
 assert.match(source,/t\.status==='unverified'&&t\.friendly_name===FACTOR_NAME/);
 assert.match(source,/unfinished\.length&&!restart/);
 assert.match(source,/challengeAndVerify\(\{factorId:factor,code:otp\}\)/);
 assert.match(source,/currentLevel!=='aal2'/);
 assert.doesNotMatch(source,/localStorage|sessionStorage|console\.|\.totp\.secret|dangerouslySetInnerHTML/);
});
