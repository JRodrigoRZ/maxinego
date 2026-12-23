import type {StoreLocationSettings,StoreScheduleDay} from '../types';
export function sushiMapCoordinates(location?:StoreLocationSettings):[number,number]|null{
 if(!location?.isConfigured)return null;
 const {latitude,longitude}=location;
 if(typeof latitude!=='number'||typeof longitude!=='number'||!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>85.05112878||Math.abs(longitude)>180)return null;
 return [longitude,latitude];
}
export function sushiMapLink(location:StoreLocationSettings):string{
 const coords=sushiMapCoordinates(location);
 try{const u=new URL(location.mapsUrl);if(u.protocol==='https:'&&!u.username&&!u.password&&(u.hostname==='www.google.com'||u.hostname==='maps.google.com'||u.hostname==='maps.app.goo.gl')&&(u.hostname==='maps.app.goo.gl'||u.pathname.startsWith('/maps')))return u.href}catch{}
 if(coords)return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(coords[1]+','+coords[0]);
 const address=location.displayAddress||location.query;
 return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(address);
}
const DAYS=['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
export function sushiMapHours(schedule:StoreScheduleDay[]):string[]{
 const order=[1,2,3,4,5,6,0];
 const groups:{days:string[];hours:string}[]=[];
 for(const day of order){
  const d=schedule.find(x=>x.dayOfWeek===day);if(!d)continue;
  const h=d.isOpen?d.periods.filter(p=>/^\d{2}:\d{2}$/.test(p.open)&&/^\d{2}:\d{2}$/.test(p.close)).map(p=>p.open+'–'+p.close).join(' / '):'Cerrado';
  if(!h)continue;const last=groups.at(-1);if(last?.hours===h)last.days.push(DAYS[day]);else groups.push({days:[DAYS[day]],hours:h});
 }
 return groups.map(g=>(g.days.length>2?g.days[0]+'–'+g.days.at(-1):g.days.join(', '))+' · '+g.hours);
}
