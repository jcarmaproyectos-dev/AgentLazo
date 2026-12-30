const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { detectCommand, discover, connectionCopy, classifyCli } = require('../core/onboarding.cjs');

const commands = ['git','codex','agy','ollama','claude'];
const fixture=(extra={})=>{
  const calls=[];
  const opts={
    command: id=>{calls.push(id);return ['git','codex','ollama'].includes(id)},
    local:{
      status: async()=>{calls.push('status');return {connected:true,version:'0.17.1',loaded:[{name:'private-name'}]}},
      list: async()=>{calls.push('list');return [{name:'private-local-model'}]},
    },
    now:()=>12345,
    ...extra,
  };
  return {calls,opts};
};
test('fixed detection and local metadata do not conflate install with sign-in or inference',async()=>{
  const {calls,opts}=fixture();
  const result=await discover(opts);
  assert.deepEqual(calls, [...commands,'status','list']);
  assert.deepEqual(result,{at:12345,commands:{git:true,codex:true,agy:false,ollama:true,claude:false},
    ollama:{service:'available',version:'0.17.1',localModels:1}});
  assert(!JSON.stringify(result).includes('private'));
});
test('unreachable service does not query tags or claim no installed models',async()=>{
  const {calls,opts}=fixture({local:{status:async()=>({connected:false}),list:async()=>{throw Error('must not list')}}});
  const result=await discover(opts);
  assert.equal(result.ollama.service,'unavailable');
  assert.equal(result.ollama.localModels,null);
  assert.deepEqual(calls,commands);
});
test('unknown inventory distinct from verified zero; unexpected status cannot authorize',async()=>{
  const first=fixture({local:{status:async()=>({connected:true,version:'0.1.0'}),list:async()=>{throw Error('unknown')}}});
  assert.equal((await discover(first.opts)).ollama.localModels,null);
  const second=fixture({local:{status:async()=>({connected:true,version:'0.1.0'}),list:async()=>[]}});
  assert.equal((await discover(second.opts)).ollama.localModels,0);
  const bad=fixture({local:{status:async()=>({connected:true,version:'credential=do-not-expose'}),list:async()=>[] }});
  assert.deepEqual((await discover(bad.opts)).ollama,{service:'unavailable',version:null,localModels:null});
});
test('one unknown command cannot break discovery for others',async()=>{
  const {opts}=fixture({command:id=>{if(id==='agy')throw Error('resolver');return true}});
  assert.equal((await discover(opts)).commands.agy,null);
});
test('manual copy permits only fixed commands; reject arbitrary keys and payloads',()=>{
 assert.equal(connectionCopy('codex'),'codex login');
 assert.equal(connectionCopy('agy'),'agy login');
 assert.equal(connectionCopy('ollama'),'ollama serve');
 assert.equal(connectionCopy('claude'),'claude auth login');
 assert.throws(()=>connectionCopy('constructor'));
 assert.throws(()=>connectionCopy('codex login; echo test'));
});
test('command detection accepts only fixed names and executable regular files',()=>{
 const absolute=path.resolve(os.tmpdir(),'fixture.exe');
 assert.equal(detectCommand('codex',{platform:'win32',resolve:()=>({file:absolute}),isExecutable:p=>p===absolute}),true);
 assert.equal(detectCommand('codex',{platform:'win32',resolve:()=>({file:'codex'}),isExecutable:()=>false}),false);
 assert.throws(()=>detectCommand('arbitrary',{platform:'win32'}));
 const unixFile=path.resolve(os.tmpdir(),'bin','codex');
 assert.equal(detectCommand('codex',{platform:'linux',environment:{PATH:path.dirname(unixFile)},isExecutable:p=>p===unixFile}),true);
});
test('provider status never labels discovery or stale quota as a verified account',()=>{
 assert.deepEqual(classifyCli({stale:true}),{session:'unknown',quota:'unknown',ready:false});
 assert.deepEqual(classifyCli({version:'1.0',stale:true,error:'failed',at:10,rows:[{remaining:50}],ready:false}),{session:'unknown',quota:'previous',ready:false});
 assert.deepEqual(classifyCli({stale:false,at:20,rows:[{remaining:null}],ready:true}),{session:'queried',quota:'unknown',ready:false});
 assert.deepEqual(classifyCli({stale:false,at:20,rows:[{remaining:30}],ready:true}),{session:'queried',quota:'verified',ready:true});
 assert.deepEqual(classifyCli({stale:false,at:20,rows:[{remaining:110}],ready:true}),{session:'queried',quota:'unknown',ready:false});
});
