'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {isLocalConfig,verifyLocalConfig,resolveGroupLocalOptions,isGroupLocalOptions,validateGroupLocalPayload}=require('../core/group-local-settings.cjs');
const name='fixture:8b',digest='a'.repeat(64),actual={name,digest,capabilities:['completion','thinking','tools'],thinkingValues:[false,true,'high']},agent={engine:'ollama',model:name};
const config=(options={})=>({model:name,digest,options});
test('model and digest bound profile schema forbids paths, keep-alive and arbitrary options',()=>{
 assert.equal(isLocalConfig(config(),name),true);assert.equal(isLocalConfig(config({num_ctx:16384,num_predict:2048,temperature:0,top_p:.05,repeat_penalty:2.5,think:'auto'}),name),true);
 for(const x of [config({num_ctx:1023}),config({num_ctx:8192.5}),config({num_predict:0}),config({num_predict:2049}),config({temperature:2.1}),config({top_p:0}),config({repeat_penalty:.4}),config({think:'ultra'}),config({keep_alive:0}),config({path:'private'}),{...config(),digest:'x'}, {...config(),source:'remote'}, {...config(),options:null}])assert.equal(isLocalConfig(x,name),false);
 assert.equal(isLocalConfig(config(),'other'),false);assert.equal(isLocalConfig({model:'other:cloud',digest,options:{}},'other:cloud'),false);
 const hidden={};Object.defineProperty(hidden,'temperature',{value:99});assert.equal(isLocalConfig(config(hidden),name),false);
});
test('fresh capabilities exact thinking values, explicit auto omits and tools override context/output',()=>{
 const defaults={temperature:.2,num_ctx:8192,num_predict:256,keep_alive:0,think:false};assert.deepEqual(resolveGroupLocalOptions(agent,actual),defaults);
 const selected={...agent,localConfig:config({temperature:1,num_ctx:4096,num_predict:120,top_p:.9,repeat_penalty:1.2,think:'high'})};
 assert.equal(verifyLocalConfig(selected.localConfig,actual),true);
 assert.deepEqual(resolveGroupLocalOptions(selected,actual),{temperature:1,num_ctx:4096,num_predict:120,keep_alive:0,think:'high',top_p:.9,repeat_penalty:1.2});
 assert.deepEqual(resolveGroupLocalOptions(selected,actual,true),{temperature:1,num_ctx:16384,num_predict:384,keep_alive:0,think:'high',top_p:.9,repeat_penalty:1.2});
 assert.equal('think' in resolveGroupLocalOptions({...agent,localConfig:config({think:'auto'})},actual),false);
 assert.throws(()=>verifyLocalConfig(selected.localConfig,{...actual,thinkingValues:[false,true]}));assert.throws(()=>verifyLocalConfig(selected.localConfig,{...actual,digest:'b'.repeat(64)}));assert.throws(()=>verifyLocalConfig(selected.localConfig,{...actual,capabilities:['completion']}));
 assert.equal(isGroupLocalOptions({...defaults,keep_alive:'0'}),false);assert.equal(isGroupLocalOptions({...defaults,think:'auto'}),false);assert.equal(isGroupLocalOptions(defaults,true),false);
});
test('configured text context reserves output and rejects messages with tools or images',()=>{
 const opts=resolveGroupLocalOptions({...agent,localConfig:config({num_ctx:1024,num_predict:800})},actual);
 assert.equal(validateGroupLocalPayload([{role:'user',content:'hi'}],opts),true);
 assert.throws(()=>validateGroupLocalPayload([{role:'user',content:'x'.repeat(600)}],opts));assert.throws(()=>validateGroupLocalPayload([{role:'user',content:'x',images:[]}],opts));assert.throws(()=>validateGroupLocalPayload([{role:'tool',content:'x'}],opts));
});
