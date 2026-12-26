import type {RealClinicalClient} from './saludClinicalReal';
export const TIRCE_CLINICAL_CENTRE='9e371582-a1a4-4bcf-bc8a-f389906c51a8';
export type OnboardingStatus={assigned:boolean;verified:boolean;locked:boolean};
export async function tirceClinicalOnboarding(client:RealClinicalClient,centre:string,action:'admin_read'|'assign'|'preflight'|'verify',email?:string,signal?:AbortSignal):Promise<OnboardingStatus>{
 if(centre!==TIRCE_CLINICAL_CENTRE)throw Error('Centro no autorizado.');
 let q=client.rpc('tirce_clinical_onboarding',{p_centre:centre,p_action:action,p_email:action==='assign'?email?.trim():null,p_confirmation:action==='assign'?'TIRCE-CUENTA-INDIVIDUAL-1':null});
 if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();
 if(error||!data||!['assigned','verified','locked'].every(k=>typeof data[k]==='boolean'))throw Error('No se confirmó la validación. Verificá la cuenta individual y el doble factor.');
 return data as OnboardingStatus;
}
