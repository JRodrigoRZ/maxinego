/** Real invitations are identifiers, not credentials. Pilot codes remain separate. */
export const LIVE_REFERRAL_CODE = /^MXN-[0-9a-f]{32}$/;
export const REFERRAL_LAB = '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12';
export const isRefUuid = (v: unknown): v is string => typeof v === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(v);
export const validLiveReferralCode = (v:unknown): v is string => typeof v === 'string' && LIVE_REFERRAL_CODE.test(v);
export function referralCodeFromSearch(search:string) {
 const params = new URLSearchParams(search), values = params.getAll('ref');
 return values.length===1 && validLiveReferralCode(values[0]) ? values[0] : '';
}
export function liveReferralUrl(code:string) {
 if(!validLiveReferralCode(code)) throw Error('Código comercial no válido.');
 return 'https://www.maxinego.app/?ref='+code+'#formulario-contacto';
}
export function liveReferralMessageLines(search:string) {
 const code=referralCodeFromSearch(search);
 return code ? ['', '🤝 *Código de referido MaxiNego:* '+code] : [];
}
type Counts = {verified_count:number;unused_count:number;reconciled_groups:number};
export type LiveReferral = Counts & {invitation:{code:string;issued_at:string}|null};
export type LiveReferralAdmin = Counts & {code:string;referrer_name:string;enabled:boolean;next_group:string[];recent:{name:string;verified_at:string;reconciled:boolean}[]};
const isDate=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const isCount=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const validCounts=(v:Counts)=>v&&isCount(v.verified_count)&&isCount(v.unused_count)&&v.unused_count<=v.verified_count&&isCount(v.reconciled_groups);
export function parseLiveReferral(data:unknown):LiveReferral{
 const d=data as LiveReferral;
 if(!validCounts(d)|| (d.invitation===null ? d.verified_count!==0||d.unused_count!==0||d.reconciled_groups!==0:
   !d.invitation||!validLiveReferralCode(d.invitation.code)||!isDate(d.invitation.issued_at)))
  throw Error('No se pudo verificar el informe comercial.');
 return {invitation:d.invitation?{code:d.invitation.code,issued_at:d.invitation.issued_at}:null,verified_count:d.verified_count,unused_count:d.unused_count,reconciled_groups:d.reconciled_groups};
}
export function parseLiveReferralAdmin(data:unknown):LiveReferralAdmin {
 const d=data as LiveReferralAdmin;
 if(!validCounts(d)||!validLiveReferralCode(d.code)||typeof d.referrer_name!=='string'||typeof d.enabled!=='boolean'||
   !Array.isArray(d.next_group)||d.next_group.length>Math.min(3,d.unused_count)||!d.next_group.every(isRefUuid)||new Set(d.next_group).size!==d.next_group.length||
   !Array.isArray(d.recent)||d.recent.length>Math.min(50,d.verified_count)||!d.recent.every(r=>r&&typeof r.name==='string'&&isDate(r.verified_at)&&typeof r.reconciled==='boolean'))
  throw Error('No se pudo verificar el informe administrativo.');
 return {code:d.code,referrer_name:d.referrer_name,enabled:d.enabled,verified_count:d.verified_count,unused_count:d.unused_count,reconciled_groups:d.reconciled_groups,next_group:d.next_group.slice(),recent:d.recent.map(r=>({name:r.name,verified_at:r.verified_at,reconciled:r.reconciled}))};
}
