import test from 'node:test';
import assert from 'node:assert/strict';

test('Perfil administrativo: guardar solo cambios verificados sin sobrescribir otra sesión', async t => {
  process.env.VITE_SUPABASE_URL = 'https://profile-audit.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  const id = '11111111-1111-4111-8111-111111111111';
  const other = '22222222-2222-4222-8222-222222222222';
  const initialLocation = {isConfigured:true,query:'Punto ficticio',mapsUrl:'https://maps.google.com/?q=0,0',embedUrl:'https://maps.google.com/?q=0,0&output=embed'};
  const row = {id,name:'Ejemplo',logo_url:'https://example.invalid/logo.png',updated_at:'2030-01-01T00:00:00Z',
    profile:{phone:'70012345',whatsapp:'70012345',description:'Original',address:'Dirección original',
      socials:{instagram:'original',whatsapp:'70012345',future:'intacto'},location:initialLocation,futureField:{value:42}}};
  let writes=0, version=0, failure:'none'|'read'|'no-row'|'wrong-row'|'bad-receipt'|'race'='none';
  const updates:Record<string,unknown>[]=[];
  let uploads: string[]=[];
  t.mock.method(globalThis,'fetch',async (input:string,init:RequestInit)=>{
    const url=new URL(String(input));
    assert.equal(url.host,'profile-audit.invalid');
    if(url.pathname.includes('/storage/v1/object/')){
      assert.equal(init.method,'POST','no sobrescribe ni elimina recursos');
      uploads.push(url.pathname);
      assert.match(url.pathname,new RegExp('/'+id+'/logo-[0-9a-f-]+\\.png$'));
      assert.notEqual(init.headers && new Headers(init.headers).get('x-upsert'),'true');
      return Response.json({Key:url.pathname});
    }
    assert.equal(url.pathname,'/rest/v1/stores');
    assert.equal(url.searchParams.get('id'),'eq.'+id);
    if(init.method==='PATCH'){
      writes++;
      const patch=JSON.parse(String(init.body)); updates.push(patch);
      assert.equal(url.searchParams.get('updated_at'),'eq.'+row.updated_at);
      assert.ok(url.searchParams.get('select')?.includes('profile'));
      if(failure==='no-row' || failure==='race') return Response.json([]);
      if(failure==='wrong-row') return Response.json([{...row,id:other}]);
      if(failure==='bad-receipt') return Response.json([{...row}]);
      Object.assign(row,patch,{updated_at:'2030-01-01T00:00:'+String(++version).padStart(2,'0')+'Z'});
      return Response.json([{...row}]);
    }
    assert.equal(init.method,'GET');
    if(failure==='read') return Response.json({message:'Offline simulado'},{status:403});
    return Response.json([{...row}]);
  });
  const { fetchEditableStoreProfile, saveStoreProfile, uploadStoreLogo, fetchStoreProfile } = await import('../src/lib/storeAdminService');
  const a = await fetchEditableStoreProfile(id);
  const b = await fetchEditableStoreProfile(id);

  await t.test('Una actualización de cero filas no se presenta como éxito',async()=>{
    failure='no-row';
    const saved=await saveStoreProfile(id,{...a,description:'No se grabó'},a);
    assert.equal(saved.success,false);
    assert.equal(row.profile.description,'Original');
    failure='none';
  });
  await t.test('Sin lectura remota no se escribe incluso con una copia local',async()=>{
    failure='read';
    const n=writes;
    await assert.rejects(fetchEditableStoreProfile(id));
    assert.equal((await saveStoreProfile(id,{...a,description:'Borrador'},a)).success,false);
    assert.equal((await saveStoreProfile(id,{...a,description:'Borrador'},null)).success,false);
    assert.equal(writes,n);
    failure='none';
  });
  await t.test('Dos dispositivos pueden modificar campos distintos sin deshacer cambios',async()=>{
    assert.equal((await saveStoreProfile(id,{...a,description:'Descripción A'},a)).success,true);
    assert.equal((await saveStoreProfile(id,{...b,whatsapp:'70054321'},b,['whatsapp'])).success,true);
    assert.equal(row.profile.description,'Descripción A');
    assert.equal(row.profile.whatsapp,'70054321');
    assert.equal(row.profile.socials.whatsapp,'70054321');
    assert.equal(row.profile.socials.future,'intacto');
    assert.deepEqual(row.profile.futureField,{value:42});
    assert.equal(row.logo_url,'https://example.invalid/logo.png');
    assert.deepEqual(Object.keys(updates.at(-1)!),['profile']);
  });
  await t.test('Dos cambios del mismo campo requieren revisar antes de guardar',async()=>{
    const n=writes;
    assert.equal((await saveStoreProfile(id,{...b,description:'Descripción B'},b)).success,false);
    assert.equal(writes,n);
    assert.equal(row.profile.description,'Descripción A');
    // A race between fresh read and PATCH must also fail.
    const fresh=await fetchEditableStoreProfile(id);
    failure='race';
    assert.equal((await saveStoreProfile(id,{...fresh,address:'Cambio concurrente'},fresh)).success,false);
    assert.equal(row.profile.address,'Dirección original');
    failure='none';
  });
  await t.test('Retirar ubicación no borra texto, contactos, redes ni otros cambios',async()=>{
    const fresh=await fetchEditableStoreProfile(id);
    const updated=await saveStoreProfile(id,{...fresh,location:undefined,description:'NO GUARDAR'},fresh,['location']);
    assert.ok(updated.success);
    assert.equal(updated.profile.location,undefined);
    assert.equal(row.profile.location,undefined);
    assert.equal(row.profile.description,'Descripción A');
    assert.equal(row.profile.address,'Dirección original');
    assert.equal(row.profile.whatsapp,'70054321');
  });
  await t.test('Rechazar una fila ajena o recibo que no contiene el cambio',async()=>{
    const fresh=await fetchEditableStoreProfile(id);
    for(const f of ['wrong-row','bad-receipt'] as const) {
      failure=f;
      assert.equal((await saveStoreProfile(id,{...fresh,phone:'70054321'},fresh)).success,false);
    }
    failure='none';
  });
  await t.test('Subir logo a archivo nuevo preserva el anterior hasta confirmar perfil',async()=>{
    const file=new File(['test'],'demo.png',{type:'image/png'});
    const first=await uploadStoreLogo(id,file);
    const second=await uploadStoreLogo(id,file);
    assert.ok(first.success && second.success);
    assert.notEqual(first.publicUrl,second.publicUrl);
    assert.equal(uploads.length,2);
    assert.equal(row.logo_url,'https://example.invalid/logo.png');
    const fresh=await fetchEditableStoreProfile(id);
    const saved=await saveStoreProfile(id,{...fresh,logoUrl:second.publicUrl!},fresh,['logoUrl']);
    assert.ok(saved.success);
    assert.equal(row.logo_url,second.publicUrl);
  });
  await t.test('La lectura pública canónica de una ubicación eliminada no la restaura',async()=>{
    const storage=new Map<string,string>();
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
      getItem:(key:string)=>storage.get(key) ?? null, setItem:(key:string,value:string)=>storage.set(key,value),
      removeItem:(key:string)=>storage.delete(key)}});
    Object.defineProperty(globalThis,'window',{configurable:true,value:{localStorage}});
    // The second browser still has the old map in its cached profile.
    storage.set('maxinego_store_data_v4_'+id+'_profile',JSON.stringify(a));
    const {getStoreProfile}=await import('../src/lib/storeAdminService');
    assert.deepEqual(getStoreProfile(id).location,initialLocation);
    const refreshed=await fetchStoreProfile(id);
    assert.equal(refreshed.location,undefined);
    Reflect.deleteProperty(globalThis,'localStorage'); Reflect.deleteProperty(globalThis,'window');
  });
});
