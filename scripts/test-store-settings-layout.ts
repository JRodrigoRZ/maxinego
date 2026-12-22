import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {STORE_SETTINGS_GROUPS,StoreSettingsNav} from '../src/components/storeadmin/StoreSettingsNav';
import type {Store} from '../src/types';

test('Mi Tienda conserva las siete páginas y cada grupo muestra solo sus opciones',()=>{
 const all=STORE_SETTINGS_GROUPS.flatMap(g=>g.items.map(i=>i.id));
 assert.deepEqual(new Set(all),new Set(['tienda_perfil','tienda_contacto','tienda_apariencia','tienda_horarios','tienda_envios','tienda_programados','tienda_pagos']));
 assert.equal(all.length,7);
 const identity=render(h(StoreSettingsNav,{activeTab:'tienda_perfil',onNavigate() {}}));
 assert.match(identity,/Perfil y ubicación/);assert.match(identity,/Contacto y redes/);
 assert.doesNotMatch(identity,/Pedidos programados|Métodos de pago/);
 const operation=render(h(StoreSettingsNav,{activeTab:'tienda_pagos',onNavigate() {}}));
 assert.match(operation,/Horarios/);assert.match(operation,/Envíos/);assert.match(operation,/Pedidos programados/);assert.match(operation,/Métodos de pago/);
 assert.doesNotMatch(operation,/Perfil y ubicación/);
});

test('Los campos de contacto tienen un único editor público y perfil conserva identidad y mapa',async()=>{
 process.env.VITE_SUPABASE_URL='https://store-settings-layout.invalid';
 process.env.VITE_SUPABASE_ANON_KEY='test';
 const {MiTiendaPerfil}=await import('../src/components/storeadmin/MiTiendaPerfil');
 const {MiTiendaContacto}=await import('../src/components/storeadmin/MiTiendaContacto');
 const store={id:'11111111-1111-4111-8111-111111111111',name:'Demo ficticia',slug:'demo',store_type:'general',plan_id:'basic'} as Store;
 const profile=render(h(MiTiendaPerfil,{store}));
 const contact=render(h(MiTiendaContacto,{store}));
 assert.match(profile,/Perfil y ubicación/);assert.match(profile,/Ubicación de mi comercio/);assert.match(profile,/Información Breve de Atención/);
 assert.doesNotMatch(profile,/placeholder="\+591 71023456"|placeholder="contacto@mitienda.bo"|placeholder="@mitienda_bo"/);
 assert.match(contact,/placeholder="\+591 71023456"/);assert.match(contact,/placeholder="contacto@mitienda.bo"/);
 assert.match(contact,/Instagram/);assert.match(contact,/Facebook/);assert.match(contact,/TikTok/);assert.match(contact,/YouTube/);
});

test('Apariencia mantiene cinco vistas y restricciones Basic y Pro sin eliminar herramientas',async()=>{
 const {MiTiendaApariencia}=await import('../src/components/storeadmin/MiTiendaApariencia');
 const {ThemeProvider}=await import('../src/context/ThemeContext');
 const store={id:'11111111-1111-4111-8111-111111111111',name:'Demo ficticia',slug:'demo',store_type:'servicios',plan_id:'basic'} as Store;
 const markup=(plan:'basic'|'pro')=>render(h(ThemeProvider,{children:h(MiTiendaApariencia,{store:{...store,plan_id:plan}})}));
 const basic=markup('basic'),pro=markup('pro');
 for(const html of [basic,pro]){
  assert.match(html,/<section aria-label="Diseño y modelo"/);
  assert.equal((html.match(/<section hidden="" aria-label=/g)||[]).length,4);
  for(const label of ['Banners','Estados multimedia','Marca y dominio','Destacados y aplicación']) assert.ok(html.includes('aria-label="'+label+'"'));
  assert.match(html,/Guardar Ajustes/);
 }
 assert.match(basic,/Exclusivo Plan Pro|Exclusivo del Plan PRO|Exclusivo Pro/);
 assert.match(pro,/Habilitado \(Pro\)/);
});
