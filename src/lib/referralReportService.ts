import {REFERRAL_PILOT_ID} from './referralInvitation';
import {loadReferralLeads} from './referralLeadsService';
import {loadReferralCredits} from './referralCreditsService';
import {readReferralReport} from './referralReport';

// No caller-supplied tenant or role. Each existing RPC rechecks the authenticated
// session, exact pilot tenant and server-derived can_review (SuperAdmin).
export const loadReferralReport=(userId:string,signal:AbortSignal)=>readReferralReport(
 s=>loadReferralLeads(REFERRAL_PILOT_ID,userId,s),
 s=>loadReferralCredits(REFERRAL_PILOT_ID,userId,s),signal
);
