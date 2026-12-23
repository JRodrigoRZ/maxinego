import {verifyReferralLeads,type ReferralLeadState,type ReferralLead} from './referralLeads';
import {verifyReferralCredits,type ReferralCreditState,type ReferralCredit} from './referralCredits';

export type ReferralReportLead=Omit<ReferralLead,'revision'> & {creditId:string|null};
export type ReferralReport={
 invitationIssued:boolean;
 pending:number;validated:number;rejected:number;
 basic:number;pro:number;
 unused:number;available:number;applied:number;nextGroup:string[];
 leads:ReferralReportLead[];credits:ReferralCredit[];
};
class ReportChanged extends Error {}

// Reconcile both existing, tenant-scoped RPCs. No new grant or access to raw tables.
// A concurrent validation or issue can change the two snapshots; do not display mismatched counts.
export function reconcileReferralReport(leadResponse:unknown,creditResponse:unknown):ReferralReport{
 const l=verifyReferralLeads(leadResponse), c=verifyReferralCredits(creditResponse);
 if(!l.can_review||!c.can_review)throw Error('Solo SuperAdmin puede consultar el control central.');
 const valid=new Set(l.leads.filter(x=>x.status==='validated').map(x=>x.fixture_key));
 const used=new Map<string,string>();
 for(const credit of c.credits)for(const key of credit.sources){
   if(!valid.has(key))throw new ReportChanged('Las altas y los créditos cambiaron.');
   used.set(key,credit.id);
 }
 if(valid.size!==c.valid_count||c.next_group.some(x=>!valid.has(x)||used.has(x))||
    valid.size-used.size!==c.unused_count)throw new ReportChanged('Las altas y los créditos cambiaron.');
 return {
  invitationIssued:l.invitation_issued,
  pending:l.leads.filter(x=>x.status==='pending').length,validated:valid.size,
  rejected:l.leads.filter(x=>x.status==='rejected').length,
  basic:l.leads.filter(x=>x.plan==='basic').length,pro:l.leads.filter(x=>x.plan==='pro').length,
  unused:c.unused_count,available:c.credits.filter(x=>!x.applied_at).length,
  applied:c.credits.filter(x=>!!x.applied_at).length,nextGroup:[...c.next_group],
  leads:l.leads.map(({revision:_,...row})=>({...row,creditId:used.get(row.fixture_key)??null})),
  credits:c.credits
 };
}
export async function readReferralReport(
 readLeads:(signal:AbortSignal)=>Promise<ReferralLeadState>,
 readCredits:(signal:AbortSignal)=>Promise<ReferralCreditState>,
 signal:AbortSignal
):Promise<ReferralReport>{
 for(let attempt=0;attempt<2;attempt++){
   signal.throwIfAborted();
   const [l,c]=await Promise.all([readLeads(signal),readCredits(signal)]);
   signal.throwIfAborted();
   try{return reconcileReferralReport(l,c)}
   catch(error){if(!(error instanceof ReportChanged)||attempt===1)throw error}
 }
 throw Error('No se pudo conciliar el reporte.');
}
