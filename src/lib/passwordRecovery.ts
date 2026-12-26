import type {Session,SupabaseClient} from '@supabase/supabase-js';

// Never send recovery tokens to the hash router, logs or application storage.
export const PASSWORD_RECOVERY_REDIRECT='https://www.maxinego.app/login';
export type RecoveryStatus='idle'|'checking'|'verified'|'invalid';
type LocationParts={pathname:string;search:string;hash:string};
type Binding={accountId:string;sessionId:string};

function tokenBinding(token:string):Binding|null{
 try{
  const payload=token.split('.')[1];
  if(!payload)return null;
  const base64=payload.replace(/-/g,'+').replace(/_/g,'/');
  const claims=JSON.parse(atob(base64.padEnd(Math.ceil(base64.length/4)*4,'=')));
  if(typeof claims.sub!=='string'||typeof claims.session_id!=='string'||!claims.session_id)return null;
  return {accountId:claims.sub,sessionId:claims.session_id};
 }catch{return null}
}
function sessionBinding(session:Session|null):Binding|null{
 if(!session?.user?.id)return null;
 const value=tokenBinding(session.access_token);
 return value?.accountId===session.user.id?value:null;
}
function same(a:Binding|null,b:Binding|null){return !!a&&!!b&&a.accountId===b.accountId&&a.sessionId===b.sessionId}
export function readRecoveryIntent(location:LocationParts):{status:RecoveryStatus;expected:Binding|null}{
 const h=new URLSearchParams(location.hash.replace(/^#/,'')),q=new URLSearchParams(location.search);
 const isLogin=location.pathname==='/login'||location.pathname==='/'||location.hash.startsWith('#/login');
 const hasError=['error','error_code','error_description'].some(k=>h.has(k)||q.has(k));
 if(isLogin&&(hasError||(q.get('recuperacion')==='1'&&!h.has('access_token'))))return {status:'invalid',expected:null};
 const indicated=h.get('type')==='recovery'||q.get('type')==='recovery'||location.hash.includes('type=recovery');
 if(!indicated)return {status:'idle',expected:null};
 // Old fragment routes and missing tokens are invalid; the user must request a fresh link.
 const expected=isLogin&&h.get('type')==='recovery'&&h.get('refresh_token')?tokenBinding(h.get('access_token')||''):null;
 return {status:expected?'checking':'invalid',expected};
}
export function recoveryTracker(initial:{status:RecoveryStatus;expected:Binding|null}){
 let status=initial.status,proof:Binding|null=null;
 const listeners=new Set<()=>void>();
 const notify=()=>listeners.forEach(fn=>fn());
 function set(next:RecoveryStatus){status=next;notify()}
 return {
  getStatus:()=>status,
  subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn)}},
  observe(event:string,session:Session|null){
   if(status==='checking'&&event==='PASSWORD_RECOVERY'){
    const binding=sessionBinding(session);if(same(initial.expected,binding)){proof=binding;set('verified')}else set('invalid');
   }else if(status==='verified'&&(event==='SIGNED_OUT'||(session&&!same(proof,sessionBinding(session))))){proof=null;set('invalid')}
  },
  finishInitialization(){if(status==='checking')set('invalid')},
  isVerifiedFor(session:Session|null){return status==='verified'&&same(proof,sessionBinding(session))},
  clear(){proof=null;set('idle')},
 };
}
export function startRecoveryTracker(client:SupabaseClient,location:LocationParts|null){
 const tracker=recoveryTracker(location?readRecoveryIntent(location):{status:'idle',expected:null});
 if(tracker.getStatus()==='checking'){
  // Register immediately at client creation, before React mounts, so SDK events cannot be missed.
  client.auth.onAuthStateChange((event,session)=>{
   const before=tracker.getStatus();tracker.observe(event,session);
   if(before==='checking'&&tracker.getStatus()==='verified'&&typeof window!=='undefined'&&window.history){
    // Refresh cannot reuse a consumed one-time link; show a useful request-new-link screen instead.
    window.history.replaceState(window.history.state,'','/login?recuperacion=1');
   }
  });
  void client.auth.initialize().then(()=>setTimeout(()=>tracker.finishInitialization(),0),()=>tracker.finishInitialization());
 }
 return tracker;
}
