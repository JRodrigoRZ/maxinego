// Referidos 3A. El código identifica una invitación, no autentica a nadie.
export const REFERRAL_PILOT_ID='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12';
export const isReferralPilot=(tenantId:string)=>tenantId===REFERRAL_PILOT_ID;
export const REFERRAL_CODE=/^MXR-[0-9a-f]{32}$/;
export type ReferralInvitation={code:string;issued_at:string};
export function readReferralInvitation(data:unknown):ReferralInvitation|null{
 if(!data||typeof data!=='object'||!('invitation' in data))throw Error('No se pudo verificar la invitación.');
 const i=data.invitation;
 if(i===null)return null;
 if(!i||typeof i!=='object'||!('code' in i)||typeof i.code!=='string'||!REFERRAL_CODE.test(i.code)
    ||!('issued_at' in i)||typeof i.issued_at!=='string'||!Number.isFinite(Date.parse(i.issued_at)))throw Error('Invitación no válida.');
 return {code:i.code,issued_at:i.issued_at};
}
export function referralInvitationUrl(code:string){
 if(!REFERRAL_CODE.test(code))throw Error('Código no válido.');
 return 'https://www.maxinego.app/demos/referidos-piloto#'+code;
}
