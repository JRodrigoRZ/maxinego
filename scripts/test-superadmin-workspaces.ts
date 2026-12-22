import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {summarizeUsers} from '../src/lib/userDirectory';
process.env.VITE_SUPABASE_URL='https://workspace-test.invalid';
process.env.VITE_SUPABASE_ANON_KEY='test';
const users:any[]=[
 {id:'c',fullName:'Carla',email:'c@example.invalid',createdAt:'2026-11-01T10:00:00Z',lastSignIn:null,memberships:[]},
 {id:'a',fullName:'Ana',email:'a@example.invalid',createdAt:'2026-10-01T10:00:00Z',lastSignIn:'2026-12-22T10:00:00Z',memberships:[{tenantId:'s',storeName:'Comercio',storeSlug:'comercio',role:'admin',active:true}]},
 {id:'b',fullName:'Bruno',email:'b@example.invalid',createdAt:'2026-12-01T10:00:00Z',lastSignIn:'2026-12-21T10:00:00Z',memberships:[]},
];
const stores:any[]=[
 {id:'A',name:'Alfa',slug:'alfa',status:'activo',activity:{visitas:3,pedidos:0,productos:3,ventas:0,ultimaActividad:'Hoy'}},
 {id:'B',name:'Beta',slug:'beta',status:'inactivo',activity:{visitas:0,pedidos:2,productos:0,ventas:100,ultimaActividad:'Ayer'}},
 {id:'C',name:'Gamma',slug:'gamma',status:'prueba',activity:{visitas:null,pedidos:null,productos:2,ventas:null,ultimaActividad:'No disponible'}},
];
test('Directorio ordena cuentas sin mutar registros y distingue una lectura fallida',async()=>{
 const {sortUsers,UserDirectoryView}=await import('../src/components/superadmin/SuperAdminUsers');
 assert.deepEqual(sortUsers(users,'nombre').map(x=>x.id),['a','b','c']);
 assert.deepEqual(sortUsers(users,'registro').map(x=>x.id),['b','c','a']);
 assert.deepEqual(sortUsers(users,'sesion').map(x=>x.id),['a','b','c']);
 assert.equal(users[0].id,'c');
 const render=(data:any,loading=false)=>renderToStaticMarkup(createElement(UserDirectoryView,{owner:'a',data,loading,retry:()=>{}}));
 assert.match(render({users,summary:summarizeUsers(users,1)}),/3 de 3 coincidencias/);
 assert.doesNotMatch(render(null,true),/a@example.invalid/);
 assert.doesNotMatch(render(null),/0 cuentas registradas|a@example.invalid/);
});
test('Actividad ordena ceros reales antes de valores ausentes y filtra estados sin mutaciones',async()=>{
 const {filterActivity,ActivityView}=await import('../src/components/superadmin/SuperAdminActivity');
 assert.deepEqual(filterActivity(stores,'','todos','pedidos').map(x=>x.id),['B','A','C']);
 assert.deepEqual(filterActivity(stores,'','todos','visitas').map(x=>x.id),['A','B','C']);
 assert.deepEqual(filterActivity(stores,'','incompletos','nombre').map(x=>x.id),['C']);
 assert.deepEqual(filterActivity(stores,'beta','inactivo','nombre').map(x=>x.id),['B']);
 assert.equal(stores[0].id,'A');
 const render=(synced:boolean,loading=false)=>renderToStaticMarkup(createElement(ActivityView,{source:{stores,isLoading:loading,warning:synced?'':'No disponible',retry:()=>{},metrics:{stores:{},plans:{},subscriptions:{},activity:{storesSynced:synced,totalVisitas:null,totalPedidos:null,totalProductos:5,totalVentasBs:null,ultimaActividadGeneral:'No disponible'}} as any}}));
 assert.match(render(true),/Mostrando 3 de 3/);assert.match(render(true),/No disponible/);
 assert.doesNotMatch(render(false),/Alfa|Beta|Gamma|3 comercios consultados/);
 assert.doesNotMatch(render(true,true),/Alfa|Beta|Gamma/);
});
