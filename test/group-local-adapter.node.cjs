'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test');
const {createGroupLocalAdapter}=require('../core/group-local-adapter.cjs');
const {groupReadToolDefinitions}=require('../core/local-tools.cjs');
const {LocalOllama,validateGroupToolPayload}=require('../core/local-ollama.cjs');
const {resolveGroupLocalOptions}=require('../core/group-local-settings.cjs');
const model='fixture:8b',digest='a'.repeat(64),agent={engine:'ollama',model},messages=[{role:'user',content:'Fixture'}];
function f(patch={}){const events=[];let epoch=0;const engine={status:async()=>({connected:true,ram:{free:9*2**30},loaded:[]}),inspect:async()=>({name:model,digest,capabilities:['completion','thinking'],thinkingValues:[false,true],size:5*2**30}),start:async (raw,toolSession,expected,guard,checkBeforePost)=>{assert.equal(toolSession,undefined);assert.equal(guard(),true);if(checkBeforePost)assert.equal(checkBeforePost(),true);events.push({...raw,expected});return'id'},poll:()=>({id:'id',status:'complete',content:'Fixture',thinking:'private',metrics:{doneReason:'stop',eval_count:3},elapsedMs:1,truncated:false}),cancel:()=>({id:'id',status:'cancelling'}),...patch};return {events,engine,stop:()=>epoch++,adapter:createGroupLocalAdapter({engine,epoch:()=>epoch,active:()=>true})}}
const input={model,messages,agent,expectedDigest:digest};
test('only explicit local model and matching digest, no tools/attachments',async()=>{const x=f();const id=await x.adapter.start(input);assert.equal(id,'id');const wire=x.events[0];assert.equal(wire.model,model);assert.equal(wire.expected,digest);assert.equal(wire.options.keep_alive,0);assert.equal(wire.options.think,false);assert.equal(wire.options.num_ctx,8192);assert.equal(wire.options.num_predict,256);assert.ok(!wire.tools&&!wire.workspaceId);const j=await x.adapter.poll(id);assert.equal(j.content,'Fixture');assert.equal(j.metrics.doneReason,'stop');assert.ok(!Object.hasOwn(j,'thinking'));await assert.rejects(x.adapter.poll('unknown'))});
test('refuse cloud/changed digest, other client, low ram before generation',async()=>{for(const opts of [{...input,expectedDigest:'b'.repeat(64)},{...input,agent:{engine:'codex',model}},{...input,model:'fixture:cloud'},{...input,messages:[{role:'user',content:'x',images:['x']}]}]){const x=f();await assert.rejects(x.adapter.start(opts));assert.equal(x.events.length,0)}for(const status of [{connected:true,ram:{free:5*2**30},loaded:[]},{connected:true,ram:{free:9*2**30},loaded:[{name:model}]}]){const x=f({status:async()=>status});await assert.rejects(x.adapter.start(input));assert.equal(x.events.length,0)}});
test('STOP during pending metadata prevents start',async()=>{let resolve;const x=f({inspect:()=>new Promise(r=>resolve=r)});const p=x.adapter.start(input);while(!resolve)await new Promise(r=>setImmediate(r));x.stop();resolve({name:model,digest,capabilities:['completion'],size:5*2**30});await assert.rejects(p);assert.equal(x.events.length,0)});
test('guard polls owned jobs, low RAM stops while running and no unrelated cancel',async()=>{let reads=0,cancels=0;const x=f({status:async()=>({connected:true,ram:{free:(++reads<=2?9:5)*2**30},loaded:[]}),poll:()=>({id:'id',status:'running',content:'',metrics:null}),cancel:()=>{cancels++;return{id:'id',status:'cancelling'}}});const id=await x.adapter.start(input);assert.equal((await x.adapter.poll(id)).status,'cancelling');assert.equal(cancels,1);await assert.rejects(x.adapter.cancel('other'));assert.equal(cancels,1)});

test('refuse result attributed to wrong engine job',async()=>{const x=f({poll:()=>({id:'other',status:'complete',content:'x'})});const id=await x.adapter.start(input);await assert.rejects(x.adapter.poll(id));});
test('main group STOP invalidates both wrapper and engine epochs only for exact active turn',()=>{const fs=require('node:fs');const source=fs.readFileSync(require('node:path').join(__dirname,'..','main.cjs'),'utf8');assert.match(source,/groupsCoordinator\.ownsActiveTurn\(x\.id\)\)\{groupEpoch\+\+;localOllama\.stop\(\);\}/);assert.match(source,/return groupsCoordinator\.cancelTurn\(x\.id\)/)});
test('deadline expires within wrapper preflight and trusted callback denies startup',async()=>{let allowed=true,resolve;const x=f({inspect:()=>new Promise(r=>resolve=r)});const p=x.adapter.start({...input,isAllowed:()=>allowed});while(!resolve)await new Promise(r=>setImmediate(r));allowed=false;resolve({name:model,digest,capabilities:['completion'],size:5*2**30});await assert.rejects(p);assert.equal(x.events.length,0);});
test('selected skill reference rechecked after adapter metadata and at trusted pre-POST callback',async()=>{const x=f();let n=0;await assert.rejects(x.adapter.start({...input,checkReference:()=>{n++;return false}}));assert.equal(n,1);assert.equal(x.events.length,0);const y=f();n=0;const id=await y.adapter.start({...input,checkReference:()=>{n++;return true}});await y.adapter.poll(id);assert.equal(n,2);assert.equal(y.events.length,1);});
test('actual engine with mocked metadata: assignment changes during second inspect => zero inference POST',async t=>{
 const os=require('node:os');t.mock.method(os,'freemem',()=>12*2**30);
 const {LocalOllama}=require('../core/local-ollama.cjs');
 let shows=0,posts=0,checks=0,valid=true,release,begin;const entered=new Promise(r=>begin=r),blocked=new Promise(r=>release=r);
 const engine=new LocalOllama({request:async(_,route)=>{
  if(route==='/api/version')return {version:'fixture'};
  if(route==='/api/ps')return {models:[]};
  if(route==='/api/tags')return {models:[{name:model,digest,size:5*2**30}]};
  if(route==='/api/show'){
   if(++shows===2){begin();await blocked;}
   return {capabilities:['completion'],model_info:{'general.parameter_count':5000000000}};
  }throw Error('unexpected metadata route');
 },stream:async()=>{posts++;return(async function*(){yield Buffer.from('{"message":{"content":"unexpected"},"done":true,"done_reason":"stop"}\n')})()}});
 const adapter=createGroupLocalAdapter({engine,epoch:()=>0,active:()=>true});
 const start=adapter.start({...input,checkReference:()=>{checks++;return valid}});
 await entered;assert.equal(checks,1);valid=false;release();
 await assert.rejects(start,/referencia/i);assert.equal(checks,2);assert.equal(shows,2);assert.equal(posts,0);assert.equal(engine.current,null);
});
function readSession(hook=()=>{}){let calls=0,bytes=0;return {definitions:groupReadToolDefinitions(),counts:()=>({calls,bytes,reservedBytes:calls*2048}),execute:(tool,args)=>{calls++;assert.equal(tool,'read_file');assert.deepEqual(args,{path:'src/fixture.js'});const result={ok:true,untrusted:true,lines:[{line:1,text:'SYNTHETIC_TOOL_BODY_419'}],truncated:false},n=Buffer.byteLength(JSON.stringify(result));bytes+=n;hook();return {result,receipt:{tool,ok:true,call:calls,bytes:n}};}};}
function actualToolEngine(t,{mode='valid'}={}){
 const os=require('node:os');t.mock.method(os,'freemem',()=>12*2**30);
 let valid=true,currentDigest=digest,shows=0,release,begin;const entered=new Promise(r=>begin=r),blocked=new Promise(r=>release=r),posts=[],session=readSession(()=>{if(mode==='drift-after-read')valid=false;if(mode==='model-drift-after-read')currentDigest='b'.repeat(64);});
 const engine=new LocalOllama({request:async(_,route)=>{
  if(route==='/api/version')return {version:'fixture'};if(route==='/api/ps')return {models:[]};if(route==='/api/tags')return {models:[{name:model,digest:currentDigest,size:5*2**30}]};
  if(route==='/api/show'){shows++;if((shows===2&&['drift-in-inspect','model-drift-during-initial-inspect'].includes(mode))||(shows===3&&mode==='model-drift-during-inspect')){begin();await blocked;}return {capabilities:['completion','tools'],model_info:{'general.parameter_count':5000000000}};}
  throw Error('unexpected metadata route');
 },stream:async body=>{
  posts.push(structuredClone(body));return(async function*(){
   if(posts.length===1){yield Buffer.from(JSON.stringify({message:{role:'assistant',tool_calls:[{function:{name:'read_file',arguments:{path:'src/fixture.js'}}}]},done:false})+'\n');if(mode==='drift-before-read')valid=false;yield Buffer.from('{"done":true,"done_reason":"stop"}\n');}
   else yield Buffer.from('{"message":{"content":"Verified fixture answer"},"done":true,"done_reason":"stop"}\n');
  })();
 }}),adapter=createGroupLocalAdapter({engine,epoch:()=>0,active:()=>true});
 return{engine,adapter,session,posts,entered,release,drift:()=>valid=false,modelDrift:()=>currentDigest='b'.repeat(64),allowed:()=>valid};
}
async function settled(adapter,id){for(let i=0;i<100;i++){const j=await adapter.poll(id);if(!['running','cancelling'].includes(j.status))return j;await new Promise(r=>setTimeout(r,5));}throw Error('fixture did not settle');}
test('group payload estimate reserves bounded next batch; no attachments or renderer tool roles',()=>{
 assert.equal(validateGroupToolPayload(messages),true);assert.throws(()=>validateGroupToolPayload([{role:'user',content:'x'.repeat(16000)}]));assert.throws(()=>validateGroupToolPayload([{role:'tool',content:'data'}]));assert.throws(()=>validateGroupToolPayload([{role:'user',content:'data',images:[]}]))
});
test('explicit group read only: actual engine uses exact model, three schemas and opaque receipts',async t=>{
 const f=actualToolEngine(t),id=await f.adapter.start({...input,toolSession:f.session,checkReference:f.allowed}),j=await settled(f.adapter,id);
 assert.equal(j.status,'complete');assert.equal(j.content,'Verified fixture answer');assert.equal(f.posts.length,2);assert.equal(f.posts[0].model,model);assert.equal(f.posts[0].options.num_ctx,16384);assert.equal(f.posts[0].options.num_predict,384);assert.equal(f.posts[0].keep_alive,0);assert.deepEqual(f.posts[0].tools,groupReadToolDefinitions());
 assert.equal(f.session.counts().calls,1);assert.equal(j.toolEvents.length,1);assert.deepEqual(Object.keys(j.toolEvents[0]).sort(),['bytes','call','ok','tool']);assert.equal(JSON.stringify(j).includes('SYNTHETIC_TOOL_BODY_419'),false);assert.equal(JSON.stringify(j).includes('src/fixture.js'),false);
 assert.match(JSON.stringify(f.posts[1]),/SYNTHETIC_TOOL_BODY_419/);assert.equal('toolSession' in f.posts[0],false);assert.equal('checkReference' in f.posts[0],false);
});
test('group tools root/reference rechecked after second inspect, before read and before next POST',async t=>{
 const pre=actualToolEngine(t,{mode:'drift-in-inspect'}),starting=pre.adapter.start({...input,toolSession:pre.session,checkReference:pre.allowed});await pre.entered;pre.drift();pre.release();await assert.rejects(starting,/referencia/i);assert.equal(pre.posts.length,0);assert.equal(pre.session.counts().calls,0);
 for(const [mode,calls] of [['drift-before-read',0],['drift-after-read',1]]){const f=actualToolEngine(t,{mode}),id=await f.adapter.start({...input,toolSession:f.session,checkReference:f.allowed}),j=await settled(f.adapter,id);assert.equal(j.status,'error');assert.equal(f.posts.length,1);assert.equal(f.session.counts().calls,calls);assert.equal(j.toolEvents.length,calls);}
});
test('model alias changed after read or during next metadata never receives the read result',async t=>{
 for(const mode of ['model-drift-after-read','model-drift-during-inspect']){
  const f=actualToolEngine(t,{mode}),id=await f.adapter.start({...input,toolSession:f.session,checkReference:f.allowed});
  if(mode==='model-drift-during-inspect'){await f.entered;f.modelDrift();f.release();}
  const j=await settled(f.adapter,id);assert.equal(j.status,'error');assert.equal(f.posts.length,1);assert.equal(f.session.counts().calls,1);assert.equal(j.toolEvents.length,1);assert.equal(JSON.stringify(f.posts).includes('SYNTHETIC_TOOL_BODY_419'),false);
 }
});
test('model alias changed during initial second show before first group tool POST is rejected',async t=>{
 const f=actualToolEngine(t,{mode:'model-drift-during-initial-inspect'}),starting=f.adapter.start({...input,toolSession:f.session,checkReference:f.allowed});
 await f.entered;f.modelDrift();f.release();await assert.rejects(starting,/modelo/i);assert.equal(f.posts.length,0);assert.equal(f.session.counts().calls,0);assert.equal(f.engine.current,null);
});
test('group sessions require exact read schema, model tools capability and valid opaque receipts',async()=>{
 const sess=readSession();const x=f();await assert.rejects(x.adapter.start({...input,toolSession:sess,checkReference:()=>true}));assert.equal(x.events.length,0);
 const altered=readSession();altered.definitions.push({type:'function',function:{name:'read_skill_reference'}});await assert.rejects(x.adapter.start({...input,toolSession:altered,checkReference:()=>true}));await assert.rejects(x.adapter.start({...input,toolSession:sess}));
 const y=f({poll:()=>({id:'id',status:'complete',content:'Fixture',toolEvents:[{tool:'read_file',ok:true,call:1,bytes:15}]})}),id=await y.adapter.start(input);await assert.rejects(y.adapter.poll(id));
});
function configuredTextEngine(t,{mode='valid'}={}){
 const os=require('node:os');t.mock.method(os,'freemem',()=>12*2**30);
 const posts=[];let currentDigest=digest,shows=0,release,begin;const entered=new Promise(r=>begin=r),blocked=new Promise(r=>release=r);
 const actual={name:model,digest,capabilities:['completion','thinking'],thinkingValues:[false,'high']};
 const engine=new LocalOllama({request:async(_,route)=>{
  if(route==='/api/version')return {version:'fixture'};if(route==='/api/ps')return {models:[]};if(route==='/api/tags')return {models:[{name:model,digest:currentDigest,size:5*2**30}]};
  if(route==='/api/show'){if(++shows===2&&mode==='digest-drift'){begin();await blocked;}return {capabilities:actual.capabilities,thinking:{values:shows===2&&mode==='thinking-drift'?[false]:actual.thinkingValues},model_info:{'general.parameter_count':5000000000}};}
  throw Error('unexpected metadata');
 },stream:async body=>{posts.push(structuredClone(body));return(async function*(){yield Buffer.from('{"message":{"content":"Verified fixture"},"done":true,"done_reason":"stop"}\n');})()}});
 return{engine,adapter:createGroupLocalAdapter({engine,epoch:()=>0,active:()=>true}),posts,actual,entered,release,drift:()=>currentDigest='b'.repeat(64)};
}
const configuredAgent={...agent,localConfig:{model,digest,options:{temperature:.7,num_ctx:4096,num_predict:384,top_p:.9,repeat_penalty:1.1,think:'high'}}};
test('configured group local model emits exactly the authorized options through actual mocked POST',async t=>{
 const f=configuredTextEngine(t),effective=resolveGroupLocalOptions(configuredAgent,f.actual),id=await f.adapter.start({...input,agent:configuredAgent,effectiveLocalOptions:effective}),j=await settled(f.adapter,id);
 assert.equal(j.status,'complete');assert.equal(f.posts.length,1);const wire=f.posts[0];assert.equal(wire.model,model);assert.equal(wire.keep_alive,0);assert.equal(wire.think,'high');assert.deepEqual(wire.options,{temperature:.7,num_ctx:4096,num_predict:384,top_p:.9,repeat_penalty:1.1});assert.equal('localConfig' in wire,false);
 const auto={...configuredAgent,localConfig:{...configuredAgent.localConfig,options:{think:'auto'}}},g=configuredTextEngine(t),id2=await g.adapter.start({...input,agent:auto,effectiveLocalOptions:resolveGroupLocalOptions(auto,g.actual)});await settled(g.adapter,id2);assert.equal('think' in g.posts[0],false);
});
test('missing effective options, settings mismatch, digest drift and thinking capability drift block POST',async t=>{
 const f=configuredTextEngine(t),effective=resolveGroupLocalOptions(configuredAgent,f.actual);
 for(const patch of [{agent:configuredAgent},{agent:configuredAgent,effectiveLocalOptions:{...effective,temperature:.1}},{agent:{...configuredAgent,localConfig:{...configuredAgent.localConfig,digest:'b'.repeat(64)}},effectiveLocalOptions:effective},{agent:{...configuredAgent,localConfig:{...configuredAgent.localConfig,options:{num_ctx:65536}}},effectiveLocalOptions:effective}])await assert.rejects(f.adapter.start({...input,...patch}));assert.equal(f.posts.length,0);
 const thinking=configuredTextEngine(t,{mode:'thinking-drift'});await assert.rejects(thinking.adapter.start({...input,agent:configuredAgent,effectiveLocalOptions:effective}));assert.equal(thinking.posts.length,0);
 const alias=configuredTextEngine(t,{mode:'digest-drift'}),start=alias.adapter.start({...input,agent:configuredAgent,effectiveLocalOptions:effective});await alias.entered;alias.drift();alias.release();await assert.rejects(start,/modelo/i);assert.equal(alias.posts.length,0);assert.equal(alias.engine.starting,false);assert.equal(alias.engine.current,null);assert.equal(alias.engine.jobs.size,0);
});
test('configured tool profile retains selected sampling but fixed 16K/384/keep_alive0',async t=>{
 const f=actualToolEngine(t),profile={...agent,localConfig:{model,digest,options:{temperature:.7,num_ctx:1024,num_predict:15,top_p:.8,think:'auto'}}},actual={name:model,digest,capabilities:['completion','tools'],thinkingValues:[]};
 const effective=resolveGroupLocalOptions(profile,actual,true),id=await f.adapter.start({...input,agent:profile,toolSession:f.session,checkReference:f.allowed,effectiveLocalOptions:effective});assert.equal((await settled(f.adapter,id)).status,'complete');assert.deepEqual(f.posts[0].options,{temperature:.7,num_ctx:16384,num_predict:384,top_p:.8});assert.equal(f.posts[0].keep_alive,0);assert.equal('think' in f.posts[0],false);
});

test('hybrid readiness requires a fresh exact owned running poll and one matching loaded model; stale or lost proof never replays',async()=>{
 let reads=0,loaded=[{name:model}],status='running';const x=f({status:async()=>({connected:true,ram:{free:9*2**30},loaded:++reads<=2?[]:loaded}),poll:()=>({id:'id',status,content:'',metrics:null}),cancel:()=>({id:'id',status:'cancelling'})});
 let now=100;const adapter=createGroupLocalAdapter({engine:x.engine,epoch:()=>0,active:()=>true,clock:()=>now});const id=await adapter.start(input);x.engine.current={id,status:'running'};
 assert.equal(adapter.hybridReady(id),false);assert.equal(adapter.hybridReady('unrelated'),false);assert.equal(adapter.hybridState(id),'unknown');
 assert.equal((await adapter.poll(id)).status,'running');assert.equal(adapter.hybridReady(id),true);assert.equal(adapter.hybridState(id),'ready');
 now+=2501;assert.equal(adapter.hybridReady(id),false);assert.equal(adapter.hybridState(id),'unknown');await adapter.poll(id);assert.equal(adapter.hybridReady(id),false);
});
test('hybrid readiness never accepts empty or unrelated model load; after eligible STOP reports draining exact ID',async()=>{
 let reads=0,loaded=[];const x=f({status:async()=>({connected:true,ram:{free:9*2**30},loaded:++reads<=2?[]:loaded}),poll:()=>({id:'id',status:'running',content:'',metrics:null}),cancel:()=>({id:'id',status:'cancelling'})});
 const id=await x.adapter.start(input);x.engine.current={id,status:'running'};await x.adapter.poll(id);assert.equal(x.adapter.hybridReady(id),false);
 loaded=[{name:model}];await x.adapter.poll(id);assert.equal(x.adapter.hybridReady(id),true);await x.adapter.cancel(id);x.engine.current.status='cancelling';assert.equal(x.adapter.hybridState(id),'draining');assert.equal(x.adapter.hybridReady(id),false);assert.equal(x.adapter.hybridState('other'),'unknown');
});

test('eligible local job cannot reuse replaced current object or unverified loaded-model proof',async()=>{
 for(const mode of ['current','loaded']){
  let reads=0,loaded=[{name:model}];const x=f({status:async()=>({connected:true,ram:{free:9*2**30},loaded:++reads<=2?[]:loaded}),poll:()=>({id:'id',status:'running',content:'',metrics:null}),cancel:()=>({id:'id',status:'cancelling'})});const id=await x.adapter.start(input),current={id,status:'running'};x.engine.current=current;await x.adapter.poll(id);assert.equal(x.adapter.hybridReady(id),true);
  if(mode==='current')x.engine.current={...current};else{loaded=[];await x.adapter.poll(id);}assert.equal(x.adapter.hybridReady(id),false);x.engine.current=current;loaded=[{name:model}];await x.adapter.poll(id);assert.equal(x.adapter.hybridReady(id),false);
 }
});

test('terminal/draining observation cannot re-admit the same owned job',async()=>{
 let reads=0;const x=f({status:async()=>({connected:true,ram:{free:9*2**30},loaded:++reads<=2?[]:[{name:model}]}),poll:()=>({id:'id',status:'running',content:'',metrics:null})});const id=await x.adapter.start(input),current={id,status:'running'};x.engine.current=current;await x.adapter.poll(id);assert.equal(x.adapter.hybridReady(id),true);x.engine.current=null;assert.equal(x.adapter.hybridState(id),'draining');x.engine.current=current;await x.adapter.poll(id);assert.equal(x.adapter.hybridReady(id),false);assert.equal(x.adapter.hybridState(id),'draining');
});
test('sanitized truncates multi-byte UTF-8 on code-point boundary and normalizes CRLF',async()=>{
 const huge='a'.repeat(16383)+'ñ'+ 'z'.repeat(100);
 const x=f({poll:()=>({id:'id',status:'complete',content:huge,truncated:false,metrics:{doneReason:'stop'}})});
 const id=await x.adapter.start(input);const j=await x.adapter.poll(id);
 assert.equal(j.truncated,true);assert.ok(Buffer.byteLength(j.content,'utf8')<=16384);assert.equal(j.content.includes('\uFFFD'),false);
 const y=f({poll:()=>({id:'id',status:'complete',content:'linea1\r\nlinea2',truncated:false,metrics:{doneReason:'stop'}})});
 const id2=await y.adapter.start(input);const j2=await y.adapter.poll(id2);
 assert.equal(j2.content,'linea1\nlinea2');assert.equal(j2.truncated,false);
});
