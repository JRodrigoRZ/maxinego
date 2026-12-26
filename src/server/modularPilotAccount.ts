import {createClient} from '@supabase/supabase-js';
import {randomBytes} from 'node:crypto';
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
// Called only after the legacy endpoint verifies the actual configured SuperAdmin.
export async function createModularPilotAccount(body:Record<string,unknown>,token:string,url:string,key:string,res:any){
 const id=body.workspaceId,rev=body.revision,confirmation=body.confirmation;
 if(!uuid(id)||!uuid(rev)||confirmation!=='M1C-PILOTO-SIN-TIENDA')return res.status(400).json({success:false,error:'Confirmación inválida.'});
 const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const caller=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:'Bearer '+token}}});
 const args={p_workspace:id,p_revision:rev,p_confirmation:confirmation};
 const pre=await caller.rpc('modular_workspace_access_admin',{...args,p_action:'preflight'});
 if(pre.error||pre.data?.eligible!==true)return res.status(403).json({success:false,error:'Se requiere espacio configurado y SuperAdmin con doble factor.'});
 const email='m1c-'+randomBytes(16).toString('hex')+'@example.invalid';
 const password=randomBytes(24).toString('base64url')+'Aa1!';
 const created=await admin.auth.admin.createUser({email,password,email_confirm:true,app_metadata:{mx_modular_pilot_workspace:id}});
 if(created.error||!created.data.user)return res.status(409).json({success:false,error:'No se pudo crear la cuenta ficticia.'});
 const uid=created.data.user.id;
 const linked=await caller.rpc('modular_workspace_access_admin',{...args,p_action:'bind',p_user:uid});
 // An uncertain network response may already have committed the link: do not delete
 // an account blindly. The admin status and revoke path provide safe recovery.
 if(linked.error||linked.data?.linked!==true)return res.status(409).json({success:false,error:'No se confirmó el vínculo. Revisá el estado del espacio antes de reintentar.'});
 return res.status(200).json({success:true,email,password});
}
