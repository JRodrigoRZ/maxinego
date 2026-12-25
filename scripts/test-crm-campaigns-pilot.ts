import test from 'node:test';
import assert from 'node:assert/strict';
import {campaignAudience,cleanCrmDraft,previewCrmMessage} from '../src/lib/crmCampaignsPilot';
import {buildCrmAudience,crmContactHash,type CrmConsentEvent} from '../src/lib/crmMarketingPilot';
import {buildCustomerDirectory,CUSTOMER_DIRECTORY_PILOT_ID as lab,type CustomerOperation} from '../src/lib/customerDirectory';
const now=Date.parse('2026-12-25T18:00:00Z'),id=()=>crypto.randomUUID();
const op=(name:string,phone:string,days:number):CustomerOperation=>({id:id(),tenant_id:lab,customer_id:null,customer_name:name,customer_phone:phone,customer_email:null,created_at:new Date(now-days*864e5).toISOString(),status:'completado',kind:'order',total:30,reference:null});
const entries=buildCustomerDirectory(lab,[op('Mara Ficticia','70000001',40),op('Diego Ficticio','70000002',1)],now).map(c=>({...c,profile:{id:id(),tenant_id:lab,key_hash:'a'.repeat(64),manual:false,name:null,phone:null,email:null,tags:[],revision:id(),created_at:new Date(now).toISOString()}}));
async function event(i:number,decision:'granted'|'revoked',position:number):Promise<CrmConsentEvent>{const c=entries[i];return {id:id(),position,tenant_id:lab,profile_id:c.profile.id,contact_hash:await crmContactHash(lab,c.phone),channel:'whatsapp',purpose:'marketing',decision,evidence:'pilot_simulation_v1',recorded_at:new Date(now).toISOString()}}
test('valida nombre mensaje segmento y única variable permitida',()=>{
 assert.deepEqual(cleanCrmDraft({name:' Campaña ',template:' Hola {nombre} ',segment:'all'}),{name:'Campaña',template:'Hola {nombre}',segment:'all'});
 for(const input of [{name:' ',template:'hola',segment:'all'},{name:'Ok',template:'{otro}',segment:'all'},{name:'Ok',template:'a'.repeat(501),segment:'all'},{name:'Ok',template:'hola',segment:'bad'}])assert.throws(()=>cleanCrmDraft(input as any));
});
test('personalización con datos de ejemplo, sin interpretación de HTML',()=>{assert.equal(previewCrmMessage('Hola {nombre}, {nombre}', '  Maxi Ejemplo '),'Hola Maxi, Maxi');assert.equal(previewCrmMessage('<b>{nombre}</b>','$& Ejemplo'),'<b>$&</b>')});
test('selección por segmento y permiso ficticio, cero con falta de consentimiento',async()=>{
 const g1=await event(0,'granted',1),g2=await event(1,'granted',2);
 const no=campaignAudience(await buildCrmAudience(lab,entries,[],now),'all');assert.equal(no.eligible.length,0);assert.equal(no.excluded,2);
 const both=await buildCrmAudience(lab,entries,[g1,g2],now);
 assert.deepEqual(campaignAudience(both,'all').positions,[1,2]);assert.equal(campaignAudience(both,'winback').eligible.length,1);
 const revoke=await event(0,'revoked',3);
 assert.deepEqual(campaignAudience(await buildCrmAudience(lab,entries,[g1,g2,revoke],now),'all').positions,[2]);
});
test('posición repetida se rechaza y huella cambiada no se selecciona',async()=>{
 const g=await event(0,'granted',1);
 const [r]=await buildCrmAudience(lab,[entries[0]],[g],now);
 assert.throws(()=>campaignAudience([r,r],'all'));assert.equal(campaignAudience([{...r,contactHash:'b'.repeat(64)}],'all').eligible.length,0);
});
