import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sushiMapCoordinates,sushiMapHours,sushiMapLink} from '../src/lib/sushiBillMap';
import type {StoreLocationSettings,StoreScheduleDay} from '../src/types';
const location:StoreLocationSettings={isConfigured:true,query:'Calle Clara 2850',displayAddress:'Calle Clara 2850',latitude:-17.7823125,longitude:-63.2029375,mapsUrl:'https://maps.app.goo.gl/GznyeNXSrBGYU2vG7',embedUrl:''};
test('exact user-supplied pin uses longitude then latitude',()=>assert.deepEqual(sushiMapCoordinates(location),[-63.2029375,-17.7823125]));
test('never invent coordinates or render corrupt pins',()=>{for(const l of [undefined,{...location,isConfigured:false},{...location,latitude:undefined},{...location,longitude:NaN},{...location,latitude:90},{...location,longitude:181}])assert.equal(sushiMapCoordinates(l),null)});
test('navigation preserves verified Maps URL and rejects untrusted domains',()=>{assert.equal(sushiMapLink(location),location.mapsUrl);assert.match(sushiMapLink({...location,mapsUrl:'https://evil.test/maps'}),/^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/);assert.match(sushiMapLink({...location,latitude:undefined,longitude:undefined,mapsUrl:'javascript:alert(1)'}),/Calle%20Clara%202850/)});
test('weekly hours use configured weekdays, never assumed',()=>{const s=Array.from({length:7},(_,i)=>({dayOfWeek:i,dayName:String(i),isOpen:i!==0,periods:[{open:'18:00',close:'23:59'}]})) as StoreScheduleDay[];assert.deepEqual(sushiMapHours(s),['Lun–Sáb · 18:00–23:59','Dom · Cerrado']);assert.deepEqual(sushiMapHours([]),[])});
