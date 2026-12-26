import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {decodeInventoryPage,decodeSoldOut,inventoryCommand,inventoryLabel,type InventoryItem} from '../src/lib/generalInventory';
const id='10000000-0000-4000-8000-000000000001', revision='10000000-0000-4000-8000-000000000002',token='10000000-0000-4000-8000-000000000003';
const item:InventoryItem={id,name:'Producto ficticio',status:'activo',manual_available:true,tracked:true,sku:'DEMO',available:2,low_threshold:2,revision};
const draft={units:'',delta:'1',sku:'DEMO',threshold:'2',reason:'Reposición'};
test('stock optional, low stock and no stock are separate from manual availability',()=>{assert.equal(inventoryLabel(item),'Stock bajo');assert.equal(inventoryLabel({...item,available:0}),'Sin existencias');assert.equal(inventoryLabel({...item,tracked:false}),'Sin seguimiento');assert.equal(decodeInventoryPage({enabled:true,total:1,items:[item]}).items[0].available,2);assert.throws(()=>decodeInventoryPage({enabled:true,total:1,items:[{...item,available:-1}]}));});
test('inventory movements require reason, integer amount and verified revision',()=>{
 assert.deepEqual(inventoryCommand(item,'adjust',draft,token),{product_id:id,revision,operation_id:token,reason:'Reposición',sku:'DEMO',low_threshold:2,delta:1});
 for(const patch of [{delta:'-3'},{delta:'0.2'},{delta:''},{threshold:'-1'},{reason:''}])assert.throws(()=>inventoryCommand(item,'adjust',{...draft,...patch},token));
 assert.throws(()=>inventoryCommand(item,'init',{...draft,units:'5'},token));assert.equal((inventoryCommand({...item,tracked:false,revision:null},'init',{...draft,units:'5'},token) as any).units,5);
});
test('public identifiers only, no quantity or SKU exposed',()=>{assert.deepEqual(decodeSoldOut([id,id]),[id]);assert.throws(()=>decodeSoldOut([{id,available:0}]));});
test('responsive inventory view presents available units, warning and actions only when appropriate',async()=>{
 const {InventoryView}=await import('../src/components/storeadmin/StoreAdminInventory');
 const html=renderToStaticMarkup(createElement(InventoryView,{page:{enabled:true,total:2,items:[item,{...item,id:revision,name:'Sin seguimiento',tracked:false,revision:null,available:null,low_threshold:null,sku:null}]},onEdit(){},onHistory(){},busy:false}));
 for(const label of ['Stock bajo','2 disponibles','Ajustar existencias','Activar seguimiento','Historial'])assert.match(html,new RegExp(label));
});
