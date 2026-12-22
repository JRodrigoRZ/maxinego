import assert from 'node:assert/strict';
import test from 'node:test';
import {chatLocation,chatMapLinks,locationQuestion} from '../src/lib/chatLocation';
test('Ubicación por comercio, únicamente desde el mapa configurado',()=>{
  const profile={location:{isConfigured:true,query:'Calle ficticia 10',displayAddress:'Calle ficticia 10',latitude:-17.78,longitude:-63.18,referenceNotes:'Frente a la plaza',embedUrl:'https://untrusted.invalid'}};
  const l=chatLocation(profile)!;
  assert.equal(l.query,'-17.78,-63.18');
  const links=chatMapLinks(l)!;
  assert.equal(new URL(links.mapsUrl).hostname,'www.google.com');
  assert.equal(new URL(links.mapsUrl).searchParams.get('query'),'-17.78,-63.18');
  assert.equal(new URL(links.embedUrl).searchParams.get('q'),'-17.78,-63.18');
  assert.equal(links.exact,true);
  assert.equal(chatLocation({address:'Calle sin pin'}),null);
  assert.equal(chatLocation({location:{isConfigured:false,query:'Calle ficticia'}}),null);
  assert.equal(chatLocation({location:{isConfigured:true,query:'https://www.google.com.evil.invalid/maps'}}),null);
  const address=chatLocation({location:{isConfigured:true,query:'Calle Clara 2850'}})!;
  assert.equal(chatMapLinks(address)?.exact,false);
  assert.equal(new URL(chatMapLinks(address)!.mapsUrl).searchParams.get('query'),'Calle Clara 2850');
  const short=chatLocation({location:{isConfigured:true,query:'https://maps.app.goo.gl/ficticio'}})!;
  assert.equal(chatMapLinks(short)?.embedUrl,'');
});
test('Detecta ubicación pero no confunde dirección de entrega',()=>{
 for(const q of ['¿Cuál es la ubicación?','¿Dónde están?','¿Dónde se encuentra?','¿Cómo llegar?','¿Me pasas el Google Maps?','¿Cuál es su dirección?'])assert.equal(locationQuestion(q),true,q);
 for(const q of ['Envíen el pedido a mi dirección','¿Cuál es el menú?','¿Hacen entrega a mi domicilio?'])assert.equal(locationQuestion(q),false,q);
});
