'use strict';
// One native-consented, fixture-only browser lease. All native I/O stays in
// injected runtime/driver; no agent prompts, URLs, credentials or provider work.
const {randomUUID}=require('node:crypto');
const {freemem}=require('node:os');
const {inflateSync}=require('node:zlib');
const {OBSCURA_RELEASE}=require('./obscura-runtime.cjs');
const RELEASE_KEYS=Object.keys(OBSCURA_RELEASE);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HEX=/^[0-9a-f]{64}$/;
const INPUT=['roomId','agentId'];
const SCOPE=['roomId','workspaceId','roomRevision','agentId','agentRevision','agentLabel','engine'];
const PIN=['exePath','runtimeRoot','manifestDigest','assertCurrent','assertIdentityCurrent'];
const STAGES=['starting','initialized','navigated','snapshot','screenshot','closing','closed'];
const FIXTURE='AGENTLAZO_OBSCURA_FIXTURE_17',MIN_RAM=8*2**30,MAX_PNG=2*2**20;
const plain=x=>x!==null&&typeof x==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const exact=(x,fields)=>plain(x)&&Reflect.ownKeys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(x,k),'value'));
const ok=v=>{if(!v)throw Error('Prueba Obscura no disponible')};
const uuid=x=>typeof x==='string'&&UUID.test(x);
const revision=x=>Number.isSafeInteger(x)&&x>=1;
const digest=x=>typeof x==='string'&&HEX.test(x);
function readScope(input,validateScope){
 const s=validateScope(input);
 ok(exact(s,SCOPE)&&uuid(s.roomId)&&s.roomId===input.roomId&&uuid(s.workspaceId)&&uuid(s.agentId)&&s.agentId===input.agentId&&revision(s.roomRevision)&&revision(s.agentRevision)&&typeof s.agentLabel==='string'&&s.agentLabel.trim()===s.agentLabel&&s.agentLabel.length>0&&s.agentLabel.length<=60&&!/[\x00-\x1f\x7f]/.test(s.agentLabel)&&['codex','agy','ollama'].includes(s.engine));
 return Object.freeze(Object.fromEntries(SCOPE.map(k=>[k,s[k]])));
}
const sameScope=(a,b)=>SCOPE.every(k=>a[k]===b[k]);
function publicRuntime(runtimeStore){
 try{const r=runtimeStore.status();ok(exact(r,['state','release'])&&['missing','verified','invalid'].includes(r.state)&&exact(r.release,RELEASE_KEYS)&&RELEASE_KEYS.every(k=>r.release[k]===OBSCURA_RELEASE[k]));return {state:r.state,release:{...OBSCURA_RELEASE}};}catch{return {state:'invalid',release:{...OBSCURA_RELEASE}};}
}
function readPin(runtimeStore){
 const p=runtimeStore.verifyForLaunch();ok(exact(p,PIN)&&typeof p.exePath==='string'&&p.exePath.length>0&&typeof p.runtimeRoot==='string'&&p.runtimeRoot.length>0&&digest(p.manifestDigest)&&typeof p.assertCurrent==='function'&&typeof p.assertIdentityCurrent==='function'&&p.assertCurrent()===true&&p.assertIdentityCurrent()===true);
 return Object.freeze({...p});
}
function crc32(buf){let c=0xffffffff;for(const x of buf){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0;}
function validatePng(x){
 ok(exact(x,['mime','base64','width','height'])&&x.mime==='image/png'&&Number.isSafeInteger(x.width)&&x.width>=1&&x.width<=1280&&Number.isSafeInteger(x.height)&&x.height>=1&&x.height<=720&&typeof x.base64==='string'&&x.base64.length<=Math.ceil(MAX_PNG/3)*4&&/^[A-Za-z0-9+/]+={0,2}$/.test(x.base64));
 const b=Buffer.from(x.base64,'base64');ok(b.length<=MAX_PNG&&b.toString('base64')===x.base64&&b.length>=57&&b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')));
 let off=8,header=false,end=false,sawIdat=false,endedIdat=false,channels=0;const idat=[],anc=new Set();
 while(off<b.length){
  ok(!end&&off+12<=b.length);const n=b.readUInt32BE(off),type=b.toString('latin1',off+4,off+8),p=off+8,q=p+n;ok(q+4<=b.length&&crc32(b.subarray(off+4,q))===b.readUInt32BE(q));
  if(!header){ok(type==='IHDR'&&n===13&&b.readUInt32BE(p)===x.width&&b.readUInt32BE(p+4)===x.height&&b[p+8]===8&&[2,6].includes(b[p+9])&&b[p+10]===0&&b[p+11]===0&&b[p+12]===0);header=true;channels=b[p+9]===6?4:3;}
  else if(type==='IDAT'){ok(!endedIdat&&n>0);sawIdat=true;idat.push(b.subarray(p,q));}
  else if(type==='IEND'){ok(n===0&&sawIdat&&q+4===b.length);end=true;}
  else {ok(!sawIdat&&!anc.has(type)&&({PLTE:n>0&&n<=768&&n%3===0,tRNS:channels===3&&n===6,sRGB:n===1,gAMA:n===4,cHRM:n===32,pHYs:n===9})[type]===true);anc.add(type);if(sawIdat)endedIdat=true;}
  off=q+4;
 }
 ok(header&&end&&sawIdat);const row=x.width*channels+1,expected=row*x.height;
 const raw=inflateSync(Buffer.concat(idat),{maxOutputLength:expected});ok(raw.length===expected);for(let y=0;y<x.height;y++)ok(raw[y*row]<=4);
 return Object.freeze({...x});
}
function cleanResult(raw){ok(exact(raw,['text','screenshot','closed'])&&raw.closed===true&&raw.text===FIXTURE);return Object.freeze({text:FIXTURE,screenshot:raw.screenshot===null?null:validatePng(raw.screenshot)});}
function createObscuraSessionManager({runtimeStore,validateScope,confirmNative,available,driverFactory,freeRam=freemem,clock=Date.now}){
 let current=null;
 const alive=s=>current===s&&s.active===true;
 function publicSession(s){return s===null?null:{id:s.id,status:s.status,active:s.active,stage:s.stage,...s.scope,...(s.result?{text:s.result.text,screenshot:s.result.screenshot===null?null:{...s.result.screenshot}}:{})};}
 function ram(){const n=freeRam();ok(Number.isFinite(n)&&n>=MIN_RAM);}
 function closed(s){try{return !!s.driver&&s.driver.closed()===true}catch{return false}}
 function finish(s,status,result){if(!alive(s))return;s.active=false;s.status=status;s.stage='closed';s.result=result??null;}
 function unknown(s){if(alive(s)){s.status='unknown';s.result=null;}}
 function settleFailure(s){if(!alive(s))return;if(closed(s))finish(s,s.invalid?'failed':s.cancelled?'cancelled':'failed');else unknown(s);}
 function reconcile(s){if(s?.active&&['unknown','stopping'].includes(s.status)&&closed(s))finish(s,s.invalid?'failed':s.cancelled?'cancelled':'failed');}
 // Full cryptographic verification at consent/start/final boundaries; periodic
 // guards only check the pinned metadata and exact room/member identity.
 function check(s,full=false){
  ok(alive(s)&&!s.cancelled&&!s.invalid);
  try{ram();ok(s.pin.assertIdentityCurrent()===true&&(!full||s.pin.assertCurrent()===true)&&sameScope(s.scope,readScope(s.input,validateScope)));return true;}catch{invalidate(s);ok(false);}
 }
 async function requestStop(s){
  if(!alive(s))return publicSession(s);
  if(!s.driver)return publicSession(s); // pending consent owns lease until settled
  if(s.stopPromise)return s.stopPromise;
  s.stopPromise=Promise.resolve().then(async()=>{
   if(!alive(s))return publicSession(s);
   try{const r=await s.driver.stop();ok(exact(r,['requested','closed'])&&typeof r.requested==='boolean'&&typeof r.closed==='boolean');if(r.closed&&closed(s))finish(s,s.invalid?'failed':'cancelled');else if(!r.requested)unknown(s);}
   catch{unknown(s);}
   return publicSession(s);
  }).finally(()=>{s.stopPromise=null;});
  return s.stopPromise;
 }
 function invalidate(s){if(!alive(s)||s.invalid)return;s.invalid=true;s.result=null;s.status='stopping';void requestStop(s);}
 async function runFixture(raw){
  ok(exact(raw,INPUT)&&INPUT.every(k=>uuid(raw[k])));reconcile(current);ok(!current?.active);
  const input=Object.freeze({roomId:raw.roomId,agentId:raw.agentId});
  let scope,pin;try{scope=readScope(input,validateScope);ram();ok(publicRuntime(runtimeStore).state==='verified');pin=readPin(runtimeStore);}catch{ok(false);}
  const s={id:randomUUID(),input,scope,pin,active:true,status:'consent',stage:'consent',driver:null,cancelled:false,invalid:false,stopPromise:null,result:null};current=s;
  try{
   ok(await available()===true);if(s.cancelled){finish(s,'cancelled');return publicSession(s);}check(s,true);
   const allowed=await confirmNative(Object.freeze({scope,release:OBSCURA_RELEASE,manifestDigest:pin.manifestDigest,fixtureOnly:true}));
   if(s.cancelled){finish(s,'cancelled');return publicSession(s);}
   if(allowed!==true){finish(s,'denied');return publicSession(s);}
   ok(await available()===true);if(s.cancelled){finish(s,'cancelled');return publicSession(s);}check(s,true);
   const fresh=readPin(runtimeStore);ok(fresh.exePath===pin.exePath&&fresh.runtimeRoot===pin.runtimeRoot&&fresh.manifestDigest===pin.manifestDigest);check(s,true);
   const sessionDir=runtimeStore.createSessionDir();ok(typeof sessionDir==='string'&&sessionDir.length>0);check(s,true);
   s.driver=driverFactory(Object.freeze({runtime:pin,sessionDir,checkActive:()=>check(s),freeRam,clock}));ok(s.driver&&['start','stop','closed'].every(k=>typeof s.driver[k]==='function'));
   s.status='running';s.stage='starting';
   // Start after consent, but never await/background-return raw driver output.
   void Promise.resolve().then(()=>{check(s,true);return s.driver.start(stage=>{
    if(!alive(s))return;
    if(!STAGES.includes(stage)||STAGES.indexOf(stage)<STAGES.indexOf(s.stage)){invalidate(s);ok(false);}
    s.stage=stage;
   });}).then(raw=>{
    if(!alive(s))return;
    if(!closed(s)){unknown(s);return;}
    if(s.invalid||s.cancelled){finish(s,s.invalid?'failed':'cancelled');return;}
    try{check(s,true);const safe=cleanResult(raw);finish(s,'completed',safe);}catch{finish(s,'failed');}
   },()=>settleFailure(s)).catch(()=>settleFailure(s));
   return publicSession(s);
  }catch{
   if(s.driver){s.invalid=true;unknown(s);void requestStop(s);}else finish(s,s.cancelled?'cancelled':'failed');
   if(s.cancelled)return publicSession(s);
   ok(false);
  }
 }
 function select(raw){ok(exact(raw,['id'])&&uuid(raw.id)&&current?.id===raw.id);return current;}
 function poll(raw){const s=select(raw);reconcile(s);return publicSession(s);}
 async function cancel(raw){const s=select(raw);reconcile(s);if(!s.active)return publicSession(s);s.cancelled=true;s.result=null;s.status='stopping';return requestStop(s);}
 async function stopAll(){if(!current)return null;return cancel({id:current.id});}
 function status(){reconcile(current);let runtime;if(current?.active){let state='invalid';try{if(current.pin.assertIdentityCurrent()===true)state='verified';}catch{}if(state==='invalid')invalidate(current);runtime={state,release:{...OBSCURA_RELEASE}};}else runtime=publicRuntime(runtimeStore);return {runtime,session:publicSession(current)};}
 function isActive(){reconcile(current);return current?.active===true;}
 return Object.freeze({runFixture,poll,cancel,status,isActive,stopAll});
}
module.exports={createObscuraSessionManager};
