'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const {createFirebaseConnector}=require('../core/firebase-connector.cjs');
test('unsupported real Firebase connector reports its platform limit and never asks permission or calls a provider',async()=>{
 let asked=0;
 const connector=createFirebaseConnector({platform:'linux',confirm:async()=>{asked++;return false;}});
 assert.deepEqual(connector.detect(),{state:'unsupported'});
 assert.deepEqual(await connector.session(),{state:'unsupported'});
 assert.deepEqual(await connector.verify(),{state:'unsupported'});
 assert.equal(asked,0);
});
