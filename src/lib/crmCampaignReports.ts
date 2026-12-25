import {bookingClock} from './bookingTime';
import {campaignAudience,type CrmDraft,type CrmSimulation} from './crmCampaignsPilot';
import {CRM_SEGMENTS,type CrmAudience} from './crmMarketingPilot';
import {isCustomerDirectoryPilot} from './customerDirectory';

export type CrmReportPeriod=7|30|90|'all';
export function simulationLabel(sim:CrmSimulation,draft?:CrmDraft){
 if(!draft)return 'Campaña no disponible';
 return draft.revision===sim.campaign_revision?draft.name:'Versión anterior de '+draft.name+' (nombre actual)';
}
export function buildCrmCampaignReport(tenant:string,drafts:readonly CrmDraft[],history:readonly CrmSimulation[],rows:readonly CrmAudience[],period:CrmReportPeriod,now=Date.now()){
 if(!isCustomerDirectoryPilot(tenant)||![7,30,90,'all'].includes(period)||!Number.isFinite(now))throw Error('Reporte no válido.');
 const byId=new Map(drafts.map(d=>[d.id,d]));
 if(byId.size!==drafts.length||drafts.some(d=>d.tenant_id!==tenant||d.evidence!=='pilot_simulation_v1'||d.channel!=='whatsapp'||!d.revision||!Number.isFinite(Date.parse(d.created_at))||!Number.isFinite(Date.parse(d.updated_at))))throw Error('Borradores no verificables.');
 if(new Set(history.map(s=>s.id)).size!==history.length||history.some(s=>s.tenant_id!==tenant||s.evidence!=='pilot_simulation_v1'||s.real_messages!==0||!Number.isSafeInteger(s.selected_count)||s.selected_count<1||s.selected_count>5000||!byId.has(s.campaign_id)||!s.campaign_revision||!Number.isFinite(Date.parse(s.recorded_at))))throw Error('Historial no verificable.');
 // Civil dates in Bolivia; all-time includes only events recorded up to the current instant.
 const today=bookingClock(now).today;
 const from=period==='all'?null:new Date(Date.parse(today+'T00:00:00Z')-(period-1)*86400000).toISOString().slice(0,10);
 const recent=history.filter(s=>Date.parse(s.recorded_at)<=now&&(!from||bookingClock(Date.parse(s.recorded_at)).today>=from))
  .sort((a,b)=>Date.parse(b.recorded_at)-Date.parse(a.recorded_at)||a.id.localeCompare(b.id));
 const counts=new Map<string,{simulations:number;currentVersion:number;selected:number;latest:CrmSimulation}>();
 const days=new Map<string,{day:string;simulations:number;selections:number}>();
 for(const s of recent){
  const d=byId.get(s.campaign_id)!;
  const c=counts.get(s.campaign_id)??{simulations:0,currentVersion:0,selected:0,latest:s};
  c.simulations++;c.currentVersion+=Number(s.campaign_revision===d.revision);c.selected+=s.selected_count;counts.set(s.campaign_id,c);
  const day=bookingClock(Date.parse(s.recorded_at)).today;
  const g=days.get(day)??{day,simulations:0,selections:0};g.simulations++;g.selections+=s.selected_count;days.set(day,g);
 }
 const activities=drafts.map(d=>({draft:d,...(counts.get(d.id)??{simulations:0,currentVersion:0,selected:0,latest:null})}))
  .sort((a,b)=>Date.parse(b.draft.updated_at)-Date.parse(a.draft.updated_at)||a.draft.id.localeCompare(b.draft.id));
 const segments=CRM_SEGMENTS.filter(s=>s.key!=='all'&&s.key!=='eligible').map(s=>{
  const a=campaignAudience(rows,s.key);return {key:s.key,label:s.label,total:a.all.length,eligible:a.eligible.length,excluded:a.excluded};
 });
 const audience=campaignAudience(rows,'all');
 return {today,from,recent,activities,days:[...days.values()].sort((a,b)=>b.day.localeCompare(a.day)),segments,
  draftCount:drafts.length,simulatedCampaigns:counts.size,simulationCount:recent.length,selections:recent.reduce((n,s)=>n+s.selected_count,0),
  earlierRevisionCount:recent.filter(s=>s.campaign_revision!==byId.get(s.campaign_id)!.revision).length,
  currentAudience:{total:audience.all.length,eligible:audience.eligible.length,excluded:audience.excluded},realMessages:0 as const};
}
