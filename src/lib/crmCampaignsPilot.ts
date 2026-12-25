import {CRM_SEGMENTS,matchesCrmSegment,type CrmAudience,type CrmSegment} from './crmMarketingPilot';
export type CrmDraftInput={name:string;template:string;segment:CrmSegment};
export type CrmDraft=CrmDraftInput&{id:string;tenant_id:string;channel:'whatsapp';evidence:'pilot_simulation_v1';revision:string;created_at:string;updated_at:string};
export type CrmSimulation={id:string;campaign_id:string;campaign_revision:string;tenant_id:string;selected_count:number;real_messages:0;evidence:'pilot_simulation_v1';recorded_at:string};
export function cleanCrmDraft(input:CrmDraftInput):CrmDraftInput{
 const name=input.name.trim(),template=input.template.trim();
 if(name.length<2||name.length>80||!template||template.length>500||!CRM_SEGMENTS.some(x=>x.key===input.segment))throw Error('Ingresá un nombre, mensaje y segmento válidos.');
 if(/[{}]/.test(template.replaceAll('{nombre}','')))throw Error('Usá únicamente la variable {nombre}.');
 return {name,template,segment:input.segment};
}
export function campaignAudience(rows:readonly CrmAudience[],segment:CrmSegment){
 const all=rows.filter(r=>matchesCrmSegment(r,segment));
 const eligible=all.filter(r=>r.state==='simulated_granted'&&r.latest?.decision==='granted'&&r.latest.contact_hash===r.contactHash&&!!r.entry.profile&&r.latest.profile_id===r.entry.profile.id);
 const positions=[...new Set(eligible.map(r=>r.latest!.position))].sort((a,b)=>a-b);
 if(positions.length!==eligible.length||positions.some(p=>!Number.isSafeInteger(p)||p<1))throw Error('Audiencia no verificable.');
 return {all,eligible,positions,excluded:all.length-eligible.length};
}
export function previewCrmMessage(template:string,displayName:string){
 return template.replaceAll('{nombre}',()=>displayName.trim().split(/\s+/)[0]||'Cliente');
}
