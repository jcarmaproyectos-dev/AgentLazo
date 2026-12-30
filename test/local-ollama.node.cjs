const {test}=require('node:test');
const assert=require('node:assert/strict');
const {validateOptions, validateMessages, localModel, parseEvents, LocalOllama, METRIC_LIMITS}=require('../core/local-ollama.cjs');
const model={name:'qwen:7b',size:4000000000,digest:'a'.repeat(64)};
const show={capabilities:['completion','thinking'],model_info:{'general.parameter_count':7000000000},details:{parameter_size:'7B'}};
test('safe options and capability restrictions',()=>{
 assert.deepEqual(validateOptions({num_ctx:4096,temperature:0.2,top_p:0.8,num_predict:128,repeat_penalty:1.1,think:false,keep_alive:'5m'},show.capabilities),{options:{num_ctx:4096,temperature:0.2,top_p:0.8,num_predict:128,repeat_penalty:1.1},think:false,keep_alive:'5m'});
 for(const x of [{num_ctx:0},{num_ctx:65537},{temperature:NaN},{top_p:3},{num_predict:0},{repeat_penalty:4},{foo:1},{keep_alive:'72h'}]) assert.throws(()=>validateOptions(x,show.capabilities));
 assert.throws(()=>validateOptions({think:true},['completion']));
});
test('only verified installed models, no cloud aliases or unknown metadata',()=>{
 assert.equal(localModel(model,show),true);
 for(const m of [{...model,name:'foo:cloud'},{...model,size:100},{...model,digest:''},{...model,remote_model:'remote'}]) assert.equal(localModel(m,show),false);
 assert.equal(localModel(model,{...show,remote_host:'https://example.test'}),false);
 assert.equal(localModel(model,{capabilities:[]}),false);
});
test('messages are bounded and images require vision',()=>{
 assert.deepEqual(validateMessages([{role:'user',content:'hi'}],['completion']),[{role:'user',content:'hi'}]);
 for(const m of [[],[{role:'tool',content:'x'}],[{role:'user',content:'x'.repeat(250001)}],[{role:'user',content:'hi',images:['aGVsbG8=']}],[{role:'user',content:'hi',url:'http://bad'}]]) assert.throws(()=>validateMessages(m,['completion']));
});
test('stream handles splits, valid completion, and refuses broken events',async()=>{
 const events=[]; async function* chunks(){yield Buffer.from('{"message":{"content":"he');yield Buffer.from('llo"},"done":false}\n{"done":true,"eval_count":3,"eval_duration":1000000000}\n')};
 await parseEvents(chunks(),e=>events.push(e)); assert.equal(events[0].content,'hello'); assert.equal(events[1].metrics.tokensPerSecond,3);
 for(const lines of ['failed\n','{"done":false}\n','{"error":"failure"}\n']) await assert.rejects(parseEvents((async function*(){yield Buffer.from(lines)})(),()=>{}));
});
test('one turn at a time and cancel never marks completion',async()=>{
 const request=async (method,route,body,signal)=>{if(route==='/api/tags')return{models:[model]};if(route==='/api/show')return show;throw Error('wrong route')};
 const stream=async (body,signal)=>(async function*(){yield Buffer.from('{"message":{"content":"partial"},"done":false}\n');await new Promise((resolve,reject)=>{if(signal.aborted)return reject(Error('abort'));signal.addEventListener('abort',()=>reject(Error('abort')),{once:true});})})();
 const a=new LocalOllama({request,stream});
 const id=await a.start({model:model.name,messages:[{role:'user',content:'hi'}],options:{}});
 await assert.rejects(a.start({model:model.name,messages:[{role:'user',content:'hi'}],options:{}}));
 assert.equal(a.poll(id).status,'running'); assert.equal(a.cancel(id).status,'cancelling');
 for(let i=0;i<20&&a.poll(id).status==='cancelling';i++) await new Promise(r=>setTimeout(r,5));
 assert.equal(a.poll(id).status,'cancelled'); assert.notEqual(a.poll(id).status,'complete');
});

test('resource preflight blocks critically low RAM and warns on large model or context',()=>{const {resourceRisk}=require('../core/local-ollama.cjs');const gib=2**30;const s={connected:true,ram:{free:19*gib,total:32*gib},loaded:[]};assert.equal(resourceRisk({name:'small',size:2*gib},s,{num_ctx:1024}).level,'ok');assert.equal(resourceRisk({name:'big',size:34*gib},s,{num_ctx:4096}).level,'warn');assert.equal(resourceRisk({name:'small',size:2*gib},s,{num_ctx:32768}).level,'warn');assert.equal(resourceRisk({name:'small',size:2*gib},{...s,ram:{free:2*gib,total:32*gib}},{num_ctx:1024}).level,'block');assert.equal(resourceRisk({name:'small',size:2*gib},{...s,connected:false},{num_ctx:1024}).level,'block');assert.equal(resourceRisk({name:'small',size:2*gib},{...s,loaded:[{name:'other'}]},{num_ctx:1024}).level,'warn')});

test('aggregate image payload cap and conservative context preflight',()=>{const {contextRisk}=require('../core/local-ollama.cjs');const image=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(2*1024*1024-8)]).toString('base64');assert.throws(()=>validateMessages([{role:'user',content:'x',images:[image,image,image,image]}],['vision']));assert.equal(contextRisk([{role:'user',content:'x'.repeat(15000)}],4096).level,'warn');assert.equal(contextRisk([{role:'user',content:'short'}],4096).level,'ok')});

test('STOP during pending model metadata prevents any generation POST',async()=>{let unblock;const pending=new Promise(r=>unblock=r);let streamed=0;const a=new LocalOllama({request:async(method,route)=>{if(route==='/api/tags'){await pending;return{models:[model]}}if(route==='/api/show')return show;throw Error('wrong route')},stream:async()=>{streamed++;return(async function*(){yield Buffer.from('{"done":true}\n')})()}});const start=a.start({model:model.name,messages:[{role:'user',content:'hi'}],options:{}});a.stop();unblock();await assert.rejects(start,/cancel/i);assert.equal(streamed,0)});

test('auto is explicit, never sent as unlimited; large contexts and output remain bounded',()=>{
 const expected={options:{num_ctx:4096},keep_alive:'5m'};
 assert.deepEqual(validateOptions({}),expected);
 for(const auto of ['auto',null,undefined])assert.deepEqual(validateOptions({num_predict:auto}),expected);
 for(const v of [-1,-2,0,'65536','',65537,Infinity])assert.throws(()=>validateOptions({num_predict:v},[]));
 assert.deepEqual(validateOptions({num_ctx:65536,num_predict:65536,keep_alive:'30m'}),{options:{num_ctx:65536,num_predict:65536},keep_alive:'30m'});
 const {contextRisk,resourceRisk}=require('../core/local-ollama.cjs'),gib=2**30;
 const state={connected:true,ram:{free:19*gib,total:32*gib},loaded:[]};
 assert.equal(resourceRisk(model,state,{num_predict:16384}).level,'warn');
 assert.equal(resourceRisk(model,state,{num_ctx:65536}).level,'warn');
 assert.equal(contextRisk([{role:'user',content:'hi'}],65536).level,'warn');
});
test('reasoning only sends levels advertised by current verified model, fallback boolean', async()=>{
 const caps=show.capabilities;
 assert.equal(validateOptions({think:'auto'},[],[]).think,undefined);
 assert.equal(validateOptions({think:'xhigh'},caps).think,'xhigh'); // historical persistence
 assert.throws(()=>validateOptions({think:'high'},caps,[false,true]));
 assert.throws(()=>validateOptions({think:'off'},caps,['low','medium','high']));
 assert.equal(validateOptions({think:'xhigh'},caps,['xhigh']).think,'xhigh');
 let current={...show,thinking:{values:['low','high','high','xhigh',{},'UNKNOWN']}};
 let streamed=0,body;
 const engine=new LocalOllama({request:async(_,route)=>{
   if(route==='/api/tags')return{models:[model]};
   if(route==='/api/show')return current;throw Error('wrong route');
 },stream:async b=>{body=b;streamed++;return(async function*(){yield Buffer.from('{"done":true,"done_reason":"stop"}\n')})()}});
 assert.deepEqual((await engine.inspect(model.name)).thinkingValues,['low','high','xhigh']);
 const raw={model:model.name,messages:[{role:'user',content:'hi'}],options:{think:'medium'}};
 await assert.rejects(engine.start(raw));assert.equal(streamed,0);
 current=show;
 assert.deepEqual((await engine.inspect(model.name)).thinkingValues,[false,true]);
 await assert.rejects(engine.start({...raw,options:{think:'high'}}));assert.equal(streamed,0);
 current={...show,capabilities:['completion'],thinking:{values:['low']}};
 assert.deepEqual((await engine.inspect(model.name)).thinkingValues,[]);
 current={...show,thinking:{values:['low','high','xhigh']}};
 const id=await engine.start({...raw,options:{think:'high',num_predict:'auto'}});
 for(let i=0;i<30&&engine.poll(id).status==='running';i++)await new Promise(r=>setTimeout(r,5));
 assert.equal(engine.poll(id).status,'complete');assert.equal(body.think,'high');assert.equal('num_predict' in body.options,false);
 assert.equal('tools' in body,false);
});
test('done_reason is bounded, length marks partial result without losing text',async()=>{
 const events=[];
 await parseEvents((async function*(){yield Buffer.from(JSON.stringify({done:true,done_reason:'x'.repeat(1024)})+'\n')})(),e=>events.push(e));
 assert.equal(events[0].metrics.doneReason,undefined);
 const engine=new LocalOllama({request:async(_,route)=>route==='/api/tags'?{models:[model]}:show,
   stream:async()=> (async function*(){
      yield Buffer.from('{"message":{"content":"partial result"},"done":false}\n');
      yield Buffer.from('{"done":true,"done_reason":"length","eval_count":12}\n');
   })()});
 const id=await engine.start({model:model.name,messages:[{role:'user',content:'hi'}],options:{num_predict:12}});
 for(let i=0;i<30&&engine.poll(id).status==='running';i++)await new Promise(r=>setTimeout(r,5));
 const j=engine.poll(id);assert.equal(j.status,'complete');assert.equal(j.truncated,true);assert.equal(j.content,'partial result');assert.equal(j.metrics.doneReason,'length');
});

const toolDefs=[{type:'function',function:{name:'list_files',description:'List',parameters:{type:'object',properties:{path:{type:'string',maxLength:240}},required:[],additionalProperties:false}}}];
function session(exec){let calls=0,bytes=0;return{definitions:toolDefs,counts:()=>({calls,bytes,reservedBytes:calls*2048}),execute:async(name,args)=>{calls++;const result=exec?await exec(name,args):{untrusted:true,ok:true,files:['demo.txt']};const n=Buffer.byteLength(JSON.stringify(result));bytes+=n;return{result,receipt:{tool:name,ok:result.ok,call:calls,bytes:n}}}};}
const call=(name='list_files',args={})=>({function:{name,arguments:args}});
const body=(calls=[],opts={})=>JSON.stringify({message:{role:'assistant',content:'draft',tool_calls:calls},done:false})+'\n'+JSON.stringify({done:true,done_reason:'stop',...opts})+'\n';
const requestTools=async(_,route)=>route==='/api/tags'?{models:[model]}:{...show,capabilities:['completion','thinking','tools']};
const rawTool={model:model.name,messages:[{role:'user',content:'review'}],options:{num_ctx:16384}};
const ndjson=s=> (async function*(){const b=Buffer.from(s);yield b.subarray(0,13);yield b.subarray(13)})();
async function settle(a,id){for(let i=0;i<100&&['running','cancelling'].includes(a.poll(id).status);i++)await new Promise(r=>setTimeout(r,5));return a.poll(id);}
test('tool mode is trusted only; validates args and emits role/tool_name, not intermediate answer',async()=>{
 const tool=session(),posts=[];const a=new LocalOllama({request:requestTools,stream:async b=>{posts.push(structuredClone(b));return posts.length===1?ndjson(body([call()])):ndjson('{"message":{"content":"Final"},"done":false}\n{"done":true,"done_reason":"stop"}\n')}});
 await assert.rejects(a.start({...rawTool,toolSession:tool}));
 await assert.rejects(a.start({...rawTool,messages:[{role:'tool',content:'bogus'}]}));
 const j=await settle(a,await a.start(rawTool,tool));
 assert.equal(j.status,'complete');assert.equal(j.content,'Final');assert.equal(j.toolRounds,1);assert.equal(j.rounds,2);assert.equal(j.toolEvents.length,1);assert.deepEqual(Object.keys(j.toolEvents[0]).sort(),['bytes','call','ok','tool']);
 assert.deepEqual(posts[0].tools,toolDefs);assert.equal(posts[1].messages.at(-2).tool_calls[0].function.name,'list_files');assert.equal(posts[1].messages.at(-1).role,'tool');assert.equal(posts[1].messages.at(-1).tool_name,'list_files');assert.equal(JSON.parse(posts[1].messages.at(-1).content).untrusted,true);
});
test('unknown, malformed and over-budget tool batches do not execute any call',async()=>{
 for(const bad of [[call(),call('unknown')],[call(),call('list_files',{bad:1})],[call('list_files',[] )],[call('list_files',JSON.parse('{"__proto__":{}}'))],[call(),call(),call()],[call('list_files',{path:'x'.repeat(241)})]]){
  const tool=session(),a=new LocalOllama({request:requestTools,stream:async()=>ndjson(body(bad))});
  const j=await settle(a,await a.start(rawTool,tool));assert.equal(j.status,'error');assert.equal(tool.counts().calls,0);
 }
 const tool=session(),a=new LocalOllama({request:requestTools,stream:async()=>ndjson(body([call(),call('list_files',{path:'docs'})]))});
 const j=await settle(a,await a.start({...rawTool,options:{num_ctx:4096}},tool));
 assert.equal(j.status,'error');assert.equal(tool.counts().calls,0);
});
test('length or invalid terminal stream never executes tools; length remains truncated',async()=>{
 for(const s of [body([call()],{done_reason:'length'}),body([call()])+'{"done":true}\n',body([call()]).split('\n')[0]+'\n']){
  const tool=session(),a=new LocalOllama({request:requestTools,stream:async()=>ndjson(s)});
  const j=await settle(a,await a.start(rawTool,tool));assert.equal(tool.counts().calls,0);
  assert.equal(j.status,s.includes('"length"')?'complete':'error');if(s.includes('"length"'))assert.equal(j.truncated,true);
 }
});
test('STOP during pending tool prevents second execution and next POST',async()=>{
 let resolve,begin;const entered=new Promise(r=>begin=r),released=new Promise(r=>resolve=r);let posts=0;
 const tool=session(async()=>{begin();await released;return{untrusted:true,ok:true}});
 const a=new LocalOllama({request:requestTools,stream:async()=>{posts++;return ndjson(body([call(),call('list_files',{path:'docs'})]))}});
 const id=await a.start(rawTool,tool);await entered;a.stop();resolve();const j=await settle(a,id);
 assert.equal(j.status,'cancelled');assert.equal(posts,1);assert.equal(tool.counts().calls,1);
});
test('tool rounds are bounded at three plus one final no-tool request',async()=>{
 const tool=session();let posts=0;
 const a=new LocalOllama({request:requestTools,stream:async b=>{posts++;if(posts===4){assert.equal(b.tools,undefined);return ndjson('{"message":{"content":"End"},"done":true,"done_reason":"stop"}\n');}return ndjson(body([call('list_files',{path:'a'+posts}),call('list_files',{path:'b'+posts})]));}});
 const j=await settle(a,await a.start({...rawTool,options:{num_ctx:32768}},tool));assert.equal(j.status,'complete');assert.equal(posts,4);assert.equal(j.toolEvents.length,6);assert.equal(j.content,'End');assert.equal(j.toolRounds,3);
});
test('tool mode requires capability and normal mode never sends tools',async()=>{
 const tool=session();let posts=0;
 const a=new LocalOllama({request:async(_,r)=>r==='/api/tags'?{models:[model]}:show,stream:async b=>{posts++;assert.equal(b.tools,undefined);return ndjson('{"message":{"content":"OK"},"done":true}\n')}});
 await assert.rejects(a.start(rawTool,tool));const j=await settle(a,await a.start(rawTool));assert.equal(posts,1);assert.equal(j.content,'OK');assert.equal(tool.counts().calls,0);
});

test('STOP during pending tags prevents /api/show as well as generation',async()=>{
 let release;const wait=new Promise(r=>release=r);let inspected=0;
 const a=new LocalOllama({request:async(_,r)=>{if(r==='/api/tags'){await wait;return {models:[model]};}inspected++;return show},stream:async()=>{throw Error('not expected')}});
 const p=a.start(rawTool);a.stop();release();await assert.rejects(p,/cancel/i);assert.equal(inspected,0);
});
test('post after third tool round cannot execute unexpected calls; invalid control chars fail the complete batch',async()=>{
 const tool=session();let posts=0;
 const a=new LocalOllama({request:requestTools,stream:async()=>{posts++;return ndjson(body([call('list_files',{path:'a'+posts})]));}});
 const j=await settle(a,await a.start({...rawTool,options:{num_ctx:32768}},tool));assert.equal(j.status,'error');assert.equal(posts,4);assert.equal(tool.counts().calls,3);
 const second=session(),b=new LocalOllama({request:requestTools,stream:async()=>ndjson(body([call(),call('list_files',{path:'bad\nname'})]))});
 const j2=await settle(b,await b.start(rawTool,second));assert.equal(j2.status,'error');assert.equal(second.counts().calls,0);
});
test('kernel no-tools turn rejects unsolicited tool calls and tools mode rejects image input',async()=>{
 let posts=0;
 const a=new LocalOllama({request:requestTools,stream:async()=>{posts++;return ndjson(body([call()]));}});
 const j=await settle(a,await a.start(rawTool));assert.equal(j.status,'error');assert.equal(posts,1);
 const b=new LocalOllama({request:async(_,r)=>r==='/api/tags'?{models:[model]}:{...show,capabilities:['completion','vision','tools']},stream:async()=>{throw Error('not expected')}});
 const img=Buffer.from('89504e470d0a1a0a','hex').toString('base64');
 await assert.rejects(b.start({...rawTool,messages:[{role:'user',content:'hi',images:[img]}]},session()));
});
test('tool result stop or budget refusal is not submitted to another inference POST',async()=>{
 for(const code of ['STOPPED','BUDGET']){
  let posts=0;const tool=session(async()=>({untrusted:true,ok:false,code}));
  const a=new LocalOllama({request:requestTools,stream:async()=>{posts++;return ndjson(body([call()]));}});
  const j=await settle(a,await a.start(rawTool,tool));
  assert.equal(j.status,'error');assert.equal(posts,1);
 }
});

test('tool mode requires 6 GiB free before preflight and aborts on a streaming RAM drop',async t=>{
 const os=require('node:os');let free=5.9*2**30,posts=0,metadata=0;
 t.mock.method(os,'freemem',()=>free);
 const tool=session(),a=new LocalOllama({request:async(...a)=>{metadata++;return requestTools(...a)},stream:async()=>{posts++;return(async function*(){yield Buffer.from(body([call()]).split('\n')[0]+'\n');free=5.9*2**30;yield Buffer.from('{"done":true,"done_reason":"stop"}\n')})()}});
 await assert.rejects(a.start(rawTool,tool),/RAM/i);assert.equal(metadata,0);assert.equal(posts,0);
 free=8*2**30;const j=await settle(a,await a.start(rawTool,tool));
 assert.equal(j.status,'cancelled');assert.equal(tool.counts().calls,0);assert.equal(posts,1);assert.match(j.error,/RAM/i);
});

test('tool session rejects non-answer terminal reasons, malformed reason and empty stop without executing',async()=>{
 for(const [text,reason,hasReason] of [
  ['not an answer','tool_calls',true],['not an answer','load',true],['not an answer','unload',true],
  ['not an answer','unknown',true],['not an answer','bad reason',true],['not an answer',null,true],
  ['not an answer',123,true],['','stop',true],['  \n','stop',true],['',undefined,false]
 ]){
  const tool=session(),a=new LocalOllama({request:requestTools,stream:async()=>ndjson(JSON.stringify({message:{content:text},done:true,...(hasReason?{done_reason:reason}:{})})+'\n')});
  const j=await settle(a,await a.start(rawTool,tool));assert.equal(j.status,'error');assert.equal(j.content,'');assert.equal(tool.counts().calls,0);
 }
});
test('tool terminal length with no output is truncated but not complete; absent reason with text remains compatible',async()=>{
 for(const [text,reason,status,truncated] of [['','length','error',true],['partial','length','complete',true],['answer',undefined,'complete',false]]){
  const tool=session(),a=new LocalOllama({request:requestTools,stream:async()=>ndjson(JSON.stringify({message:{content:text},done:true,...(reason===undefined?{}:{done_reason:reason})})+'\n')});
  const j=await settle(a,await a.start(rawTool,tool));assert.equal(j.status,status);assert.equal(j.truncated,truncated);assert.equal(j.content,text);assert.equal(tool.counts().calls,0);
 }
});

test('native Ollama optional IDs pair assistant tool calls and tool replies, without poll leakage',async()=>{
 const tool=session(), posts=[],idA='call_abc-123',idB='call_B';
 const a=new LocalOllama({request:requestTools,stream:async b=>{
  posts.push(structuredClone(b));if(posts.length===1)return ndjson(JSON.stringify({message:{role:'assistant',content:'',images:[],tool_calls:[{id:idA,function:{index:0,name:'list_files',arguments:{}}},{id:idB,function:{index:1,name:'list_files',arguments:{path:'docs'}}}]},done:false})+'\n{"message":{"role":"assistant","content":""},"done":true,"done_reason":"stop"}\n');
  return ndjson('{"message":{"role":"assistant","content":"Final"},"done":true,"done_reason":"stop"}\n');
 }});
 const j=await settle(a,await a.start(rawTool,tool));
 assert.equal(j.status,'complete');assert.equal(j.toolEvents.length,2);
 assert.deepEqual(posts[1].messages.at(-3).tool_calls.map(c=>c.id),[idA,idB]);assert.deepEqual(posts[1].messages.slice(-2).map(m=>m.tool_call_id),[idA,idB]);
 assert.equal(JSON.stringify(j).includes(idA),false);assert.equal(JSON.stringify(j).includes(idB),false);
});
test('invalid, duplicate or unrecognized tool ID properties reject an entire batch or subsequent repeat',async()=>{
 for(const bad of [{...call(),id:''},{...call(),id:'bad id'},{...call(),id:'x'.repeat(129)},{...call(),id:9},{...call(),id:'safe',extra:1}]){
  const tool=session(),a=new LocalOllama({request:requestTools,stream:async()=>ndjson(body([call(),bad]))});
  const j=await settle(a,await a.start(rawTool,tool));assert.equal(j.status,'error');assert.equal(j.diagnosticCode,'tool_schema');assert.equal(tool.counts().calls,0);
 }
 const duplicate={...call(),id:'dup_0'};
 const t1=session(),a=new LocalOllama({request:requestTools,stream:async()=>ndjson(body([duplicate,{...call('list_files',{path:'docs'}),id:'dup_0'}]))});
 const j1=await settle(a,await a.start(rawTool,t1));assert.equal(j1.status,'error');assert.equal(j1.diagnosticCode,'tool_schema');assert.equal(t1.counts().calls,0);
 let posts=0;const t2=session(),b=new LocalOllama({request:requestTools,stream:async()=>{posts++;return ndjson(body([duplicate]));}});
 const j2=await settle(b,await b.start(rawTool,t2));assert.equal(j2.status,'error');assert.equal(j2.diagnosticCode,'tool_schema');assert.equal(t2.counts().calls,1);assert.equal(posts,2);
});
test('diagnostic codes are static and separate transport, parse, context and terminal errors',async()=>{
 for(const [stream,options,code] of [
  [async()=>{throw new Error('SENSITIVE TRANSPORT DETAIL')},rawTool.options,'stream_transport'],
  [async()=>ndjson('SENSITIVE MALFORMED NDJSON\n'),rawTool.options,'stream_parse'],
  [async()=>ndjson(body([call(),call('list_files',{path:'docs'})])),{num_ctx:4096},'context_budget'],
  [async()=>ndjson('{"message":{"content":"draft"},"done":true,"done_reason":"load"}\n'),rawTool.options,'invalid_terminal'],
  [async()=>ndjson('{"message":{"content":"draft","images":["forbidden"]},"done":true,"done_reason":"stop"}\n'),rawTool.options,'stream_parse']
 ]){
  const tool=session(),a=new LocalOllama({request:requestTools,stream});
  const j=await settle(a,await a.start({...rawTool,options},tool));assert.equal(j.status,'error');assert.equal(j.diagnosticCode,code);assert.equal(tool.counts().calls,0);assert.doesNotMatch(JSON.stringify(j),/SENSITIVE|forbidden/);
 }
});

test('trusted group expected model digest is pinned inside start after fresh inspect; renderer cannot set it',async()=>{
 let metadata=0,posts=0,current=model;
 const a=new LocalOllama({request:async(_,route)=>{metadata++;return route==='/api/tags'?{models:[current]}:show},
  stream:async b=>{posts++;assert.equal('expectedDigest' in b,false);assert.equal('expectedDigest' in b.options,false);return ndjson('{"message":{"content":"verified"},"done":true,"done_reason":"stop"}\n')}});
 const raw={model:model.name,messages:[{role:'user',content:'hi'}],options:{}};
 for(const digest of [null,123,'a'.repeat(63),'a'.repeat(64)+'\n','z'.repeat(64)]){
  await assert.rejects(a.start(raw,undefined,digest));assert.equal(posts,0);assert.equal(metadata,0);
 }
 await assert.rejects(a.start({...raw,expectedDigest:model.digest}));assert.equal(metadata,0);
 current={...model,digest:'b'.repeat(64)};
 await assert.rejects(a.start(raw,undefined,model.digest));assert.equal(posts,0);assert.equal(metadata,2);
 current=model;
 const j=await settle(a,await a.start(raw,undefined,model.digest.toUpperCase()));
 assert.equal(j.status,'complete');assert.equal(posts,1);assert.equal(metadata,4);
 const legacy=await settle(a,await a.start(raw));assert.equal(legacy.status,'complete');assert.equal(posts,2);
});

test('trusted deadline predicate fails closed before metadata and while inspect is pending, no generation POST',async()=>{
 let posts=0,metadata=0,open=true,release,entered;
 const pending=new Promise(r=>release=r),seen=new Promise(r=>entered=r);
 const engine=new LocalOllama({request:async(_,route)=>{
  metadata++;if(route==='/api/tags')return{models:[model]};
  entered();await pending;return show;
 },stream:async()=>{posts++;return ndjson('{"message":{"content":"unexpected"},"done":true,"done_reason":"stop"}\n')}});
 const raw={model:model.name,messages:[{role:'user',content:'hi'}],options:{temperature:.2,num_ctx:8192,num_predict:256,keep_alive:0}};
 for(const guard of [null,false,()=>false,()=>1,()=>{throw Error('denied')}])await assert.rejects(engine.start(raw,undefined,model.digest,guard));
 assert.equal(metadata,0);assert.equal(posts,0);
 await assert.rejects(engine.start({...raw,isAllowed:()=>true}));assert.equal(metadata,0);
 const start=engine.start(raw,undefined,model.digest,()=>open);await seen;open=false;release();
 await assert.rejects(start,/cancel|autoriz/i);assert.equal(posts,0);assert.equal(metadata,2);
});
test('revoked trusted deadline during stream cancels without reporting a completed answer',async()=>{
 let open=true;const engine=new LocalOllama({request:async(_,r)=>r==='/api/tags'?{models:[model]}:show,
 stream:async()=> (async function*(){yield Buffer.from('{"message":{"content":"draft"},"done":false}\n');open=false;yield Buffer.from('{"done":true,"done_reason":"stop"}\n')})()});
 const id=await engine.start({model:model.name,messages:[{role:'user',content:'hi'}],options:{temperature:.2,num_ctx:8192,num_predict:256,keep_alive:0}},undefined,model.digest,()=>open);
 const j=await settle(engine,id);assert.equal(j.status,'cancelled');assert.equal(j.diagnosticCode,'authorization_revoked');assert.equal(j.metrics,null);
});
test('trusted group text requires 6 GiB before metadata and stops on streaming RAM drop',async t=>{
 const os=require('node:os');let free=5.9*2**30,posts=0,metadata=0;t.mock.method(os,'freemem',()=>free);
 const a=new LocalOllama({request:async(_,r)=>{metadata++;return r==='/api/tags'?{models:[model]}:show},stream:async()=>{posts++;return(async function*(){yield Buffer.from('{"message":{"content":"draft"},"done":false}\n');free=5.9*2**30;yield Buffer.from('{"done":true,"done_reason":"stop"}\n')})()}});
 const raw={model:model.name,messages:[{role:'user',content:'hi'}],options:{temperature:.2,num_ctx:8192,num_predict:256,keep_alive:0}};
 await assert.rejects(a.start(raw,undefined,model.digest,()=>true),/RAM/i);assert.equal(metadata,0);assert.equal(posts,0);
 free=8*2**30;const j=await settle(a,await a.start(raw,undefined,model.digest,()=>true));assert.equal(j.status,'cancelled');assert.equal(j.diagnosticCode,'ram_guard');assert.equal(j.metrics,null);assert.equal(posts,1);
});

test('trusted final reference check after fresh metadata rejects changed assignment before job or POST',async()=>{
 let posts=0,metadata=0,valid=true,release,begin;const entered=new Promise(r=>begin=r),pending=new Promise(r=>release=r);
 const engine=new LocalOllama({request:async(_,r)=>{metadata++;if(r==='/api/tags')return{models:[model]};begin();await pending;return show},stream:async()=>{posts++;return ndjson('{"done":true,"done_reason":"stop"}\n')}});
 const raw={model:model.name,messages:[{role:'user',content:'hi'}],options:{temperature:.2,num_ctx:8192,num_predict:256,keep_alive:0}};
 const p=engine.start(raw,undefined,model.digest,()=>true,()=>valid);await entered;valid=false;release();
 await assert.rejects(p,/referencia/i);assert.equal(posts,0);assert.equal(metadata,3);assert.equal(engine.current,null);
});
test('final reference callback is trusted sync, cannot be serialized, not used per event',async()=>{
 let posts=0,checks=0;
 const engine=new LocalOllama({request:async(_,r)=>r==='/api/tags'?{models:[model]}:show,
 stream:async body=>{posts++;assert.equal('checkBeforePost' in body,false);return ndjson('{"message":{"content":"yes"},"done":false}\n{"done":true,"done_reason":"stop"}\n')}});
 const raw={model:model.name,messages:[{role:'user',content:'hi'}],options:{temperature:.2,num_ctx:8192,num_predict:256,keep_alive:0}};
 await assert.rejects(engine.start({...raw,checkBeforePost:()=>true}));await assert.rejects(engine.start(raw,undefined,model.digest,()=>true,()=>Promise.resolve(true)));
 assert.equal(posts,0);
 const id=await engine.start(raw,undefined,model.digest,()=>true,()=>{checks++;return true});
 assert.equal((await settle(engine,id)).status,'complete');assert.equal(posts,1);assert.equal(checks,1);
});
test('only trusted group callback/digest may accompany exact three read tools and fixed options',async()=>{
 const {groupReadToolDefinitions}=require('../core/local-tools.cjs');const tools=session(),group={...tools,definitions:groupReadToolDefinitions()},posts=[];let checks=0;
 const a=new LocalOllama({request:requestTools,stream:async b=>{posts.push(structuredClone(b));return posts.length===1?ndjson(body([call()])):ndjson('{"message":{"content":"Final"},"done":true,"done_reason":"stop"}\n')}});
 const raw={...rawTool,options:{temperature:.2,num_ctx:16384,num_predict:384,keep_alive:0}};
 await assert.rejects(a.start(raw,group,model.digest,()=>true));await assert.rejects(a.start(raw,tools,model.digest,()=>true,()=>true));await assert.rejects(a.start(raw,group,undefined,()=>true,()=>true));await assert.rejects(a.start({...raw,options:{num_ctx:8192,num_predict:256,keep_alive:0}},group,model.digest,()=>true,()=>true));assert.equal(posts.length,0);
 const id=await a.start(raw,group,model.digest,()=>true,()=>{checks++;return true});const j=await settle(a,id);assert.equal(j.status,'complete');assert.equal(posts.length,2);assert.equal(checks,2);assert.equal(j.toolEvents.length,1);
 const altered={...session(),definitions:groupReadToolDefinitions()};let sent=0;
 const b=new LocalOllama({request:async(_,route)=>{if(route==='/api/tags')return{models:[model]};altered.definitions[0].function.parameters.additionalProperties=true;return {...show,capabilities:['completion','tools']};},stream:async()=>{sent++;return ndjson('{"done":true,"done_reason":"stop"}\n')}});
 await assert.rejects(b.start(raw,altered,model.digest,()=>true,()=>true));assert.equal(sent,0);
});
test('engine rejects broader trusted text options and releases preflight, legacy options unchanged',async t=>{
 const os=require('node:os');t.mock.method(os,'freemem',()=>12*2**30);
 let metadata=0,posts=0;const engine=new LocalOllama({request:async(_,r)=>{metadata++;return r==='/api/tags'?{models:[model]}:show},stream:async()=>{posts++;return ndjson('{"message":{"content":"Fixture"},"done":true,"done_reason":"stop"}\n')}});
 const raw={model:model.name,messages:[{role:'user',content:'hi'}],options:{temperature:.2,num_ctx:8192,num_predict:256,keep_alive:0}};
 for(const options of [{},{...raw.options,num_ctx:65536},{...raw.options,num_predict:2049},{...raw.options,keep_alive:'5m'},{...raw.options,think:'auto'}]){await assert.rejects(engine.start({...raw,options},undefined,model.digest,()=>true),/equipo/i);assert.equal(engine.starting,false);assert.equal(engine.current,null);}
 assert.equal(metadata,0);assert.equal(posts,0);
 const id=await engine.start(raw,undefined,model.digest,()=>true);assert.equal((await settle(engine,id)).status,'complete');assert.equal(posts,1);assert.equal(metadata,3);
 const legacy=await engine.start({...raw,options:{temperature:.2,num_ctx:65536,num_predict:2049,keep_alive:'5m'}});assert.equal((await settle(engine,legacy)).status,'complete');assert.equal(posts,2);assert.equal(metadata,5);
});
test('pre-increment STOPPED or BUDGET refusal classifies as tool_execution',async()=>{
 for(const code of ['STOPPED','BUDGET']){
  let calls=0,bytes=0;
  const tool={definitions:toolDefs,counts:()=>({calls,bytes,reservedBytes:calls*2048}),execute:async(name)=>({result:{untrusted:true,ok:false,code},receipt:{tool:name,ok:false,call:calls,bytes:0}})};
  const a=new LocalOllama({request:requestTools,stream:async()=>ndjson(body([call()]))});
  const j=await settle(a,await a.start(rawTool,tool));
  assert.equal(j.status,'error');
  assert.equal(j.diagnosticCode,'tool_execution');
 }
});
test('list and status handle null models slice, sha256 digests, and embedding-only models',async()=>{
 const {resolveLoopbackEndpoints}=require('../core/local-ollama.cjs');
 const sha='a'.repeat(64);
 const nullApi=new LocalOllama({request:async(_,r)=>r==='/api/version'?{version:'0.40.26'}:{models:null}});
 assert.deepEqual(await nullApi.list(),[]);
 const st=await nullApi.status();
 assert.equal(st.connected,true);
 assert.deepEqual(st.loaded,[]);
 const mixed=new LocalOllama({request:async()=>({models:[
  {name:'embed:latest',size:1024*1024*10,digest:'sha256:'+sha,capabilities:['embedding']},
  {name:'legacy:7b',size:1024*1024*10,digest:'sha256:'+sha},
  {name:'chat:7b',size:1024*1024*10,digest:sha,capabilities:['completion','tools']}
 ]})});
 const got=await mixed.list();
 assert.deepEqual(got.map(m=>m.name),['legacy:7b','chat:7b']);
 assert.ok(got.every(m=>m.digest===sha));
 assert.equal(localModel({name:'legacy:7b',size:1024*1024*10,digest:'sha256:'+sha},show),true);
 assert.deepEqual(resolveLoopbackEndpoints({OLLAMA_HOST:'http://127.0.0.1:11435'})[0],{hostname:'127.0.0.1',port:11435});
 assert.deepEqual(resolveLoopbackEndpoints({OLLAMA_HOST:'http://[::1]:11435'})[0],{hostname:'::1',port:11435});
 assert.deepEqual(resolveLoopbackEndpoints({OLLAMA_HOST:'localhost:11436'}).slice(0,2),[{hostname:'127.0.0.1',port:11436},{hostname:'::1',port:11436}]);
 assert.deepEqual(resolveLoopbackEndpoints({OLLAMA_HOST:'http://192.168.1.50:11434'}),[{hostname:'127.0.0.1',port:11434},{hostname:'::1',port:11434}]);
 assert.deepEqual(resolveLoopbackEndpoints({OLLAMA_HOST:'https://evil.example'}),[{hostname:'127.0.0.1',port:11434},{hostname:'::1',port:11434}]);
});
