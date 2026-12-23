import {isBilliardsPilot} from './billiardsConfiguration';
import {loadBillarAgenda} from './billiardsReservationService';
import {billarSession} from './billiardsSessionService';
import {reconcileBillarSnapshots} from './billiardsReports';
export async function loadBillarReport(tenant:string,user:string,s:AbortSignal){
 if(!isBilliardsPilot(tenant))throw Error('Billar no habilitado.');
 const [room,agenda]=await Promise.all([billarSession(tenant,user,'read',{},s),loadBillarAgenda(tenant,user,s)]);
 s.throwIfAborted();return reconcileBillarSnapshots(room,agenda);
}
