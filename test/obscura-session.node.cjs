'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {createObscuraSessionManager}=require('../core/obscura-session.cjs');
const {OBSCURA_RELEASE}=require('../core/obscura-runtime.cjs');
const {deflateSync}=require('node:zlib');
const FIXTURE='AGENTLAZO_OBSCURA_FIXTURE_17',GIB=2**30;
const defer=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
const tick=()=>new Promise(r=>setImmediate(r));
function png(){
 const crc=b=>{let c=0xffffffff;for(const x of b){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0};
 const chunk=(type,data)=>{const a=Buffer.alloc(8),z=Buffer.alloc(4);a.writeUInt32BE(data.length);a.write(type,4);z.writeUInt32BE(crc(Buffer.concat([a.subarray(4),data])));return Buffer.concat([a,data,z])};
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(1);ihdr.writeUInt32BE(1,4);ihdr[8]=8;ihdr[9]=6;
 return {mime:'image/png',base64:Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(Buffer.from([0,10,20,30,255]))),chunk('IEND',Buffer.alloc(0))]).toString('base64'),width:1,height:1};
}
function fixture(){
 let scope={roomId:randomUUID(),workspaceId:randomUUID(),roomRevision:1,agentId:randomUUID(),agentRevision:1,agentLabel:'Test agent',engine:'ollama'};
 const args={roomId:scope.roomId,agentId:scope.agentId};let available=true,ram=12*GIB,pin=true,fastPin=true,closed=false,starts=0,stops=0,created=0,verify=0,consents=0,fullChecks=0,fastChecks=0,statusChecks=0,decision=()=>true,stopResult=()=>({requested:true,closed:false}),progress,config,seen;
 const pending=defer();
 const m=createObscuraSessionManager({runtimeStore:{status:()=>{statusChecks++;return {state:'verified',release:{...OBSCURA_RELEASE}}},verifyForLaunch:()=>{verify++;return {exePath:'C:\\private\\obscura.exe',runtimeRoot:'C:\\private',manifestDigest:'a'.repeat(64),assertCurrent:()=>{fullChecks++;return pin},assertIdentityCurrent:()=>{fastChecks++;return pin&&fastPin}}},createSessionDir:()=>{created++;return 'C:\\private-session'}},validateScope:raw=>{assert.deepEqual(raw,args);return scope},confirmNative:r=>{consents++;seen=r;return decision(r)},available:()=>available,freeRam:()=>ram,clock:()=>1000,
  driverFactory:c=>{config=c;return {start:p=>{starts++;progress=p;return pending.promise},stop:()=>{stops++;return stopResult()},closed:()=>closed}}});
 return {m,args,pending,counts:()=>({starts,stops,created,verify,consents}),checks:()=>({fullChecks,fastChecks,statusChecks}),setFastPin:v=>fastPin=v,setScope:v=>scope=v,setRam:v=>ram=v,setAvailable:v=>available=v,setPin:v=>pin=v,setDecision:v=>decision=v,setClosed:v=>closed=v,setStop:v=>stopResult=v,progress:s=>progress(s),config:()=>config,consent:()=>seen};
}
const result=(s=null)=>({text:FIXTURE,screenshot:s,closed:true});
test('enforces fixture only, exact scope and native consent, no body before closed proof',async()=>{
 const f=fixture();assert.equal(f.m.isActive(),false);
 for(const a of [{...f.args,url:'https://example.com'},{...f.args,agentId:'bad'},{...f.args,headers:{}},{}])await assert.rejects(f.m.runFixture(a));
 assert.equal(f.counts().consents,0);
 const s=await f.m.runFixture(f.args);await tick();assert.equal(s.status,'running');assert.equal(f.m.isActive(),true);assert.equal(f.counts().starts,1);
 assert.equal(f.consent().fixtureOnly,true);assert.deepEqual(f.consent().release,OBSCURA_RELEASE);assert.equal(f.consent().scope.agentId,f.args.agentId);assert.equal(f.consent().manifestDigest,'a'.repeat(64));
 assert.equal(f.config().checkActive(),true);f.progress('navigated');assert.equal(f.m.poll({id:s.id}).stage,'navigated');assert.equal(f.m.poll({id:s.id}).text,undefined);
 await assert.rejects(f.m.runFixture(f.args));assert.throws(()=>f.m.poll({id:randomUUID()}));await assert.rejects(f.m.cancel({id:randomUUID()}));
 assert.equal(f.counts().stops,0);f.setClosed(true);f.pending.resolve(result(png()));await tick();
 const p=f.m.poll({id:s.id});assert.equal(p.status,'completed');assert.equal(p.text,FIXTURE);assert.deepEqual(p.screenshot,png());assert.equal(f.m.isActive(),false);assert.doesNotMatch(JSON.stringify(f.m.status()),/private-session|private\\\\/);
});
test('no start on denial, low RAM, unavailable admission or changed runtime/scope after consent',async()=>{
 const deny=fixture();deny.setDecision(()=>false);assert.equal((await deny.m.runFixture(deny.args)).status,'denied');assert.equal(deny.counts().created,0);assert.equal(deny.m.isActive(),false);
 for(const mutate of [f=>f.setRam(7.99*GIB),f=>f.setAvailable(false),f=>f.setPin(false)]){const f=fixture();mutate(f);await assert.rejects(f.m.runFixture(f.args));assert.equal(f.counts().consents,0);assert.equal(f.m.isActive(),false)}
 for(const mutate of [f=>f.setRam(1),f=>f.setAvailable(false),f=>f.setPin(false),f=>f.setScope({...f.consent().scope,roomRevision:2}),f=>f.setScope({...f.consent().scope,agentRevision:2})]){const f=fixture();f.setDecision(()=>{mutate(f);return true});await assert.rejects(f.m.runFixture(f.args));assert.equal(f.counts().created,0);assert.equal(f.counts().starts,0);assert.equal(f.m.isActive(),false)}
});
test('cancel while native dialog pending retains global lease until it settles',async()=>{
 const f=fixture(),d=defer();f.setDecision(()=>d.promise);const start=f.m.runFixture(f.args);await tick();
 const s=f.m.status().session;assert.equal(s.status,'consent');await f.m.cancel({id:s.id});assert.equal(f.m.isActive(),true);await assert.rejects(f.m.runFixture(f.args));assert.equal(f.counts().created,0);
 d.resolve(true);assert.equal((await start).status,'cancelled');assert.equal(f.m.isActive(),false);assert.equal(f.counts().starts,0);
});
test('STOP retains lease for unresolved or unknown owned child, exact reconciliation only',async()=>{
 const f=fixture(),s=await f.m.runFixture(f.args);await tick();assert.equal((await f.m.cancel({id:s.id})).active,true);assert.equal(f.counts().stops,1);
 assert.throws(()=>f.config().checkActive());f.pending.reject(new Error('private leaked path'));await tick();assert.equal(f.m.poll({id:s.id}).status,'unknown');assert.equal(f.m.isActive(),true);await assert.rejects(f.m.runFixture(f.args));
 f.setClosed(true);assert.equal(f.m.poll({id:s.id}).status,'cancelled');assert.equal(f.m.isActive(),false);
});
test('claimed closed is not enough; malicious result, screenshot and unknown stage never returned',async()=>{
 for(const raw of [result({...png(),base64:'eA=='}),{...result(),text:'secret path C:\\private'}, {...result(),extra:'raw'},result({...png(),width:2}),result({...png(),base64:'A'.repeat(3000000)}),{...result(),closed:false}]){const f=fixture(),s=await f.m.runFixture(f.args);await tick();f.setClosed(true);f.pending.resolve(raw);await tick();const p=f.m.poll({id:s.id});assert.equal(p.status,'failed');assert.equal(p.text,undefined);assert.equal(p.screenshot,undefined)}
 const g=fixture(),s=await g.m.runFixture(g.args);await tick();g.pending.resolve(result());await tick();assert.equal(g.m.poll({id:s.id}).status,'unknown');assert.equal(g.m.isActive(),true);g.setClosed(true);assert.equal(g.m.poll({id:s.id}).status,'failed');
 const h=fixture(),t=await h.m.runFixture(h.args);await tick();assert.throws(()=>h.progress('raw path secret'));h.setClosed(true);h.pending.resolve(result());await tick();assert.equal(h.m.poll({id:t.id}).status,'failed');assert.equal(h.m.poll({id:t.id}).text,undefined);
});
test('runtime/scope/RAM guard checks at every driver checkpoint, stopAll only owned child',async()=>{
 for(const mutate of [f=>f.setPin(false),f=>f.setRam(2*GIB),f=>f.setScope({...f.consent().scope,agentRevision:3})]){
  const f=fixture(),s=await f.m.runFixture(f.args);await tick();mutate(f);assert.throws(()=>f.config().checkActive());await f.m.stopAll();assert.equal(f.counts().stops,1);assert.equal(f.m.isActive(),true);f.setClosed(true);f.pending.reject(new Error('untrusted'));await tick();assert.equal(f.m.poll({id:s.id}).text,undefined);assert.equal(f.m.isActive(),false);
 }
});

test('closed proof after STOP reconciles even if start promise never settles',async()=>{
 const f=fixture(),s=await f.m.runFixture(f.args);await tick();await f.m.cancel({id:s.id});assert.equal(f.m.isActive(),true);
 f.setClosed(true);const p=f.m.poll({id:s.id});assert.equal(p.status,'cancelled');assert.equal(p.active,false);assert.equal(p.text,undefined);
});

test('periodic driver guard and active status use only rapid identity; final result requires full revalidation',async()=>{
 const f=fixture(),s=await f.m.runFixture(f.args);await tick();const before=f.checks();assert.ok(before.fullChecks>=3);
 for(let i=0;i<8;i++){assert.equal(f.config().checkActive(),true);assert.equal(f.m.status().runtime.state,'verified');}
 const after=f.checks();assert.equal(after.fullChecks,before.fullChecks);assert.equal(after.statusChecks,before.statusChecks);assert.ok(after.fastChecks>=before.fastChecks+16);
 f.setClosed(true);f.pending.resolve(result());await tick();assert.equal(f.m.poll({id:s.id}).status,'completed');assert.ok(f.checks().fullChecks>after.fullChecks);
});

test('identity, scope or RAM guard failure remains invalid even if restored and a faulty driver claims success',async()=>{
 for(const [mutate,restore,guard] of [
  [f=>f.setFastPin(false),f=>f.setFastPin(true),f=>assert.throws(()=>f.config().checkActive())],
  [f=>f.setFastPin(false),f=>f.setFastPin(true),f=>assert.equal(f.m.status().runtime.state,'invalid')],
  [f=>f.setRam(1),f=>f.setRam(12*GIB),f=>assert.throws(()=>f.config().checkActive())],
  [f=>f.setScope({...f.consent().scope,agentRevision:2}),f=>f.setScope(f.consent().scope),f=>assert.throws(()=>f.config().checkActive())],
 ]){const f=fixture(),s=await f.m.runFixture(f.args);await tick();mutate(f);guard(f);restore(f);assert.throws(()=>f.config().checkActive());await tick();assert.equal(f.counts().stops,1);assert.equal(f.m.isActive(),true);f.setClosed(true);f.pending.resolve(result(png()));await tick();const p=f.m.poll({id:s.id});assert.equal(p.status,'failed');assert.equal(p.text,undefined);assert.equal(p.screenshot,undefined);}
});
