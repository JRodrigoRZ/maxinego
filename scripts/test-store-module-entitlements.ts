import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeStoreModules,NO_STORE_MODULES,fetchStoreModules,requireStoreModule,setStoreModule} from '../src/lib/storeModules';
const lab={clientes:true,fideliza:true,billar:true,referidos:true};
const safe={clientes:true,fideliza:false,billar:false,referidos:false};
test('server flags are validated, no inferred permission',()=>{
 assert.deepEqual(decodeStoreModules(NO_STORE_MODULES),NO_STORE_MODULES);
 assert.deepEqual(decodeStoreModules(lab),lab);
 for(const bad of [undefined,{},null,{...safe,clientes:'true'},{...safe,clientes:false,fideliza:true}])assert.throws(()=>decodeStoreModules(bad));
});
function fake(data:unknown,error?:unknown){
 const calls:{name:string;body:unknown}[]=[];
 const result={data,error};
 const client={rpc(name:string,body:unknown){calls.push({name,body});return {...Promise.resolve(result),then:Promise.resolve(result).then.bind(Promise.resolve(result)),abortSignal(){return Promise.resolve(result)}}}};
 return {client:client as any,calls}
}
test('read by exact tenant and fail closed',async()=>{
 let t=fake(safe);assert.deepEqual(await fetchStoreModules('tenant-a',undefined,t.client),safe);assert.deepEqual(t.calls,[{name:'get_store_modules',body:{p_tenant:'tenant-a'}}]);
 await assert.rejects(fetchStoreModules('tenant-a',undefined,fake(null,{message:'denied'}).client));
 await assert.rejects(requireStoreModule(fake(safe).client,'tenant-a','billar'));
 await requireStoreModule(fake(lab).client,'tenant-a','fideliza');
});
test('toggle must be confirmed by server, and does not touch plans',async()=>{
 let t=fake(lab);assert.deepEqual(await setStoreModule('tenant-a','fideliza',true,undefined,t.client),lab);
 assert.deepEqual(t.calls,[{name:'set_store_module',body:{p_tenant:'tenant-a',p_module:'fideliza',p_enabled:true}}]);
 await assert.rejects(setStoreModule('tenant-a','billar',true,undefined,fake(safe).client));
 await assert.rejects(setStoreModule('tenant-a','billar',true,undefined,fake(null,{code:'42501',message:'denegado'}).client),/denegado/);
});
