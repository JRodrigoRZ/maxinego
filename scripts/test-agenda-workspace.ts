import test from 'node:test';
import assert from 'node:assert/strict';
import {appointmentGroup,agendaRequestCounts,filterAgendaRequests} from '../src/lib/agendaWorkspace';
import type {AppointmentRequest} from '../src/types';

const day='2030-01-05';
const make=(id:string,status:AppointmentRequest['status'],date=day,time='09:00')=>({
 id,status,date,time,tenant_id:'TEST',serviceId:'svc',serviceName:'Servicio ficticio',
 professionalId:'prof',professionalName:'Profesional ficticio',customerName:'Cliente ficticio',
 customerEmail:'',customerPhone:'',createdAt:'2030-01-01T00:00:00Z'
}) as AppointmentRequest;
const items=[make('c','confirmed'),make('p2','pendiente',day,'11:00'),make('r','rechazada'),
 make('p1','pending',day,'10:00'),make('c2','confirmada','2030-01-06'),make('r2','rejected','2030-01-04')];

test('La bandeja de solicitudes conserva ambos idiomas de estado y prioriza pendientes en orden cronológico',()=>{
 assert.deepEqual(items.map(a=>appointmentGroup(a.status)),['confirmed','pending','rejected','pending','confirmed','rejected']);
 assert.deepEqual(filterAgendaRequests(items,'pending').map(a=>a.id),['p1','p2']);
 assert.deepEqual(filterAgendaRequests(items,'confirmed').map(a=>a.id),['c2','c']);
 assert.deepEqual(filterAgendaRequests(items,'rejected').map(a=>a.id),['r','r2']);
 assert.deepEqual(filterAgendaRequests(items,'all').slice(0,2).map(a=>a.id),['p1','p2']);
 assert.equal(filterAgendaRequests(items,'all').length,items.length);
 assert.deepEqual(items.map(a=>a.id),['c','p2','r','p1','c2','r2']);
});

test('El resumen distingue todas las confirmadas de las confirmadas de hoy',()=>{
 assert.deepEqual(agendaRequestCounts(items,day),{pending:2,confirmed:2,rejected:2,today:1});
 assert.deepEqual(agendaRequestCounts([],day),{pending:0,confirmed:0,rejected:0,today:0});
});

test('Una bandeja extensa sigue incluyendo cada cita sin truncar la fuente',()=>{
 const many=Array.from({length:33},(_,i)=>make('apt-'+i,i%2?'confirmed':'pending'));
 assert.equal(filterAgendaRequests(many,'all').length,33);
 assert.equal(filterAgendaRequests(many,'pending').length,17);
});
