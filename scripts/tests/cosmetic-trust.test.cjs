const {test}=require('node:test'),assert=require('node:assert/strict');
const trust=require('../../src/main/cosmetic-trust');
test('offline peer appearance keeps only known cosmetics, one per slot',()=>{
 assert.deepEqual(trust.trusted(['straw_hat','angel_wings','camel']),['straw_hat','angel_wings','camel']);
 assert.deepEqual(trust.trusted(['straw_hat','straw_hat','top_hat','../invalid','not_in_catalogue']),['straw_hat']);
 assert.deepEqual(trust.trusted(null),[]);
 assert.deepEqual(trust.trusted([{},42]),[]);
});
test('peer cosmetics do not depend on a retired account server',()=>{
 assert.deepEqual(trust.trusted(['angel_wings'],{xuid:'111',name:'Friend'}),['angel_wings']);
 assert.deepEqual(trust.trusted(['angel_wings']),['angel_wings']);
});
