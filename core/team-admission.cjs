'use strict';
// Trusted-process admission only. Does not launch, queue, probe, access files,
// or persist a permission. A live lease cannot expire into a new execution:
// the owner explicitly releases it after observed terminal evidence.
const path=require('node:path');
const TTL=120000,GIB=2**30,BEGIN_RAM=8*GIB,HYBRID_RAM=10*GIB,ACTIVE_RAM=6*GIB;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const KEYS=['taskId','roomId','turnId','agentId','workspaceId','projectId','engine','model','root','worktree'];
const PEER_KEYS=['roomId','roomRevision','turnId','workspaceId','root','projectId','localAgentId','localAgentRevision','localModel','modelDigest','localJobId','cliAgentId','cliAgentRevision','cliEngine','cliModel'];
const PHASES=new Set(['queue','tick','refresh','worktree','worktreeReady','worktreeRead','spawn','checkpoint']);
const own=(x,k)=>Object.hasOwn(x,k);
const plain=x=>x!==null&&typeof x==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const exact=(x,keys)=>plain(x)&&Reflect.ownKeys(x).length===keys.length&&keys.every(k=>{const d=Object.getOwnPropertyDescriptor(x,k);return !!d&&d.enumerable&&own(d,'value');});
const fail=()=>{throw Error('Admisión de ejecución de equipo no disponible o revocada');};
const id=x=>typeof x==='string'&&UUID.test(x);
const revision=x=>Number.isSafeInteger(x)&&x>=1;
const modelName=(x,max=160)=>typeof x==='string'&&x.length<=max&&/^[A-Za-z0-9]/.test(x)&&!/[^A-Za-z0-9_.:/-]/.test(x)&&!x.includes('..');
function normalizeTeamPolicy(raw){
 try{if(exact(raw,['mode','revision'])&&['serial','parallel'].includes(raw.mode)&&Number.isSafeInteger(raw.revision)&&raw.revision>=1)return {mode:raw.mode,revision:raw.revision};}catch{}
 return {mode:'serial',revision:1};
}
function normalizedPath(p){
 if(typeof p!=='string'||p.length<3||p.length>1024||/[\x00-\x1f\x7f]/.test(p)||!path.isAbsolute(p)||path.resolve(p)!==p||path.normalize(p)!==p||p===path.parse(p).root)return false;
 if(process.platform==='win32'){
  // Local drive only. No UNC, ADS, device paths or alternate slash spelling.
  if(!/^[A-Za-z]:\\/.test(p)||p.slice(3).split('\\').some(x=>!x||/[. ]$/.test(x)||/[:<>"|?*\/]/.test(x)))return false;
 }
 return true;
}
const fold=x=>process.platform==='win32'?x.toLowerCase():x;
const samePath=(a,b)=>fold(a)===fold(b);
function nested(a,b){const r=path.relative(fold(a),fold(b));return !!r&&r!=='..'&&!r.startsWith('..'+path.sep)&&!path.isAbsolute(r);}
const overlap=(a,b)=>samePath(a,b)||nested(a,b)||nested(b,a);
function scopeOf(raw){
 if(!exact(raw,KEYS)||!['taskId','roomId','turnId','agentId','workspaceId','projectId'].every(k=>id(raw[k]))||!['codex','agy'].includes(raw.engine)||
    !(raw.model===null||modelName(raw.model))||
    !normalizedPath(raw.root)||!normalizedPath(raw.worktree)||overlap(raw.root,raw.worktree)||path.basename(raw.worktree)!==raw.taskId)fail();
 return Object.freeze(Object.fromEntries(KEYS.map(k=>[k,raw[k]])));
}
const sameScope=(a,b)=>KEYS.every(k=>a[k]===b[k]);
function peerOf(raw){
 if(!exact(raw,PEER_KEYS)||!['roomId','turnId','workspaceId','projectId','localAgentId','localJobId','cliAgentId'].every(k=>id(raw[k]))||!['roomRevision','localAgentRevision','cliAgentRevision'].every(k=>revision(raw[k]))||raw.localAgentId===raw.cliAgentId||!normalizedPath(raw.root)||!['codex','agy'].includes(raw.cliEngine)||!modelName(raw.cliModel)||!modelName(raw.localModel,180)||/(?:^|[:/_.-])cloud(?:$|[:/_.-])/i.test(raw.localModel)||typeof raw.modelDigest!=='string'||raw.modelDigest.length!==64||!/^[a-f0-9]{64}$/i.test(raw.modelDigest))fail();
 return Object.freeze(Object.fromEntries(PEER_KEYS.map(k=>[k,raw[k]])));
}
const samePeer=(a,b)=>!!a&&!!b&&PEER_KEYS.every(k=>a[k]===b[k]);
const matchesPeer=(a,p)=>!!p&&a.roomId===p.roomId&&a.turnId===p.turnId&&a.workspaceId===p.workspaceId&&a.projectId===p.projectId&&samePath(a.root,p.root)&&a.agentId===p.cliAgentId&&a.engine===p.cliEngine&&a.model!==null&&a.model===p.cliModel;
const samePolicy=(a,b)=>a.mode===b.mode&&a.revision===b.revision;
function compatible(a,b){
 return a.taskId!==b.taskId&&a.engine!==b.engine&&a.roomId===b.roomId&&a.workspaceId===b.workspaceId&&a.projectId===b.projectId&&
 samePath(a.root,b.root)&&samePath(path.dirname(a.worktree),path.dirname(b.worktree))&&!overlap(a.worktree,b.worktree);
}
function createTeamAdmission({policy,classicMax,freeRam,externalBusy,clock=Date.now,localLane=()=>({state:'none',scope:null})}={}){
 if(![policy,classicMax,freeRam,externalBusy,clock,localLane].every(x=>typeof x==='function'))fail();
 const active=new Map();let pending=null;
 const now=()=>{const t=clock();if(!Number.isSafeInteger(t)||t<0||t>Number.MAX_SAFE_INTEGER-TTL)fail();return t;};
 function currentPolicy(){return normalizeTeamPolicy(policy());}
 function maxFor(p){const n=classicMax();return Number.isSafeInteger(n)&&n>=1&&n<=4?Math.min(n,p.mode==='parallel'?2:1):0;}
 function available(taskId,minimum){const ram=freeRam();return externalBusy(taskId)===false&&typeof ram==='number'&&Number.isFinite(ram)&&ram>=minimum;}
 function expire(){if(pending){const t=now();if(t<pending.createdAt||t>=pending.expiresAt)pending=null;}}
 function readLane(){
  try{
   const raw=localLane();if(!exact(raw,['state','scope'])||!['none','eligible','draining','unknown'].includes(raw.state))fail();
   if(raw.state==='none'){if(raw.scope!==null)fail();return {state:'none',scope:null};}
   if(raw.state==='unknown')return {state:'unknown',scope:raw.scope===null?null:peerOf(raw.scope)};
   return {state:raw.state,scope:peerOf(raw.scope)};
  }catch{return {state:'unknown',scope:null};}
 }
 function observePeer(lease,lane){
  if(lease.localInvalid)return false;
  if(lane.state==='none'){if(lease.peer)lease.peerFinished=true;return true;}
  // An unrelated/unknown or resurrected lane permanently invalidates this
  // lease, but cannot release it. Only observed terminal owner release can.
  if(lane.state==='unknown'||lease.peerFinished||!samePeer(lease.peer,lane.scope)){lease.localInvalid=true;return false;}
  return true;
 }
 function admissible(a,p,limit,lane,reservation=undefined){
  if(lane.state==='unknown'||active.has(a.taskId)||active.size>=limit)return false;
  const withLocal=lane.state!=='none';
  for(const lease of active.values())if(!observePeer(lease,lane)||!samePolicy(lease.policy,p)||p.mode!=='parallel'||!compatible(lease.scope,a))return false;
  if(withLocal){
   if(p.mode!=='parallel'||limit<2||active.size!==0||!matchesPeer(a,lane.scope))return false;
   if(reservation===undefined){if(lane.state!=='eligible')return false;}
   else if(!samePeer(reservation.peer,lane.scope))return false;
  }
  if(!available(a.taskId,withLocal?HYBRID_RAM:BEGIN_RAM))return false;
  return true;
 }
 function canBegin(raw){
  try{expire();if(pending)return false;const a=scopeOf(raw),p=currentPolicy();return admissible(a,p,maxFor(p),readLane());}catch{return false;}
 }
 function begin(raw){
  try{
   expire();if(pending)fail();const a=scopeOf(raw),p=currentPolicy(),limit=maxFor(p),t=now();
   const lane=readLane();if(!admissible(a,p,limit,lane))fail();
   const token=Object.freeze(Object.create(null));
   pending={token,scope:a,policy:Object.freeze(p),peer:lane.scope,peerFinished:false,localInvalid:false,createdAt:t,expiresAt:t+TTL};
   return token;
  }catch{fail();}
 }
 function approve(token,raw){
  try{
   expire();if(!pending||pending.token!==token)fail();
   const admission=pending;pending=null; // matching token consumed even if rejected
   const a=scopeOf(raw),p=currentPolicy(),limit=maxFor(p),lane=readLane();
   if(!sameScope(admission.scope,a)||!samePolicy(admission.policy,p)||!observePeer(admission,lane)||!admissible(a,p,limit,lane,admission))fail();
   active.set(a.taskId,{scope:a,policy:Object.freeze(p),peer:admission.peer,peerFinished:admission.peerFinished,localInvalid:false});return true;
  }catch{fail();}
 }
 function releaseConsent(token){
  if(!pending||pending.token!==token)return false;pending=null;return true;
 }
 function revokeConsent(taskId){
  if(!pending||(taskId!==undefined&&pending.scope.taskId!==taskId))return false;pending=null;return true;
 }
 function assertLease(taskId,raw,phase){
  try{
   const lease=active.get(taskId),a=scopeOf(raw),p=currentPolicy(),lane=readLane();
   if(!lease||a.taskId!==taskId||!PHASES.has(phase)||!sameScope(lease.scope,a)||!samePolicy(lease.policy,p))fail();
   if(!observePeer(lease,lane))fail();
   const withLocal=lane.state!=='none';
   if(withLocal&&(p.mode!=='parallel'||maxFor(p)<2||active.size!==1||!matchesPeer(a,lane.scope)))fail();
   if(phase!=='checkpoint'&&(!available(taskId,ACTIVE_RAM)||active.size+(withLocal?1:0)>maxFor(p)))fail();
   return true;
  }catch{fail();}
 }
 function release(taskId,raw){
  try{const lease=active.get(taskId);if(!lease||(raw!==undefined&&!sameScope(lease.scope,scopeOf(raw))))return false;return active.delete(taskId);}catch{return false;}
 }
 function hasWork(){try{expire();}catch{}return pending!==null||active.size>0;}
 function hasLocalWork(){return readLane().state!=='none';}
 function snapshot(){
  let p,limit=0;
  try{p=currentPolicy();limit=maxFor(p);}catch{p=normalizeTeamPolicy(undefined);}
  const work=hasWork(),lane=readLane(),localActive=lane.state==='none'?0:1;
  if(pending)observePeer(pending,lane);
  const leases=[...active.values()],valid=leases.map(lease=>observePeer(lease,lane));
  const hybrid=localActive===1&&lane.state!=='unknown'&&leases.length===1&&valid[0]===true&&samePolicy(leases[0].policy,p)&&matchesPeer(leases[0].scope,lane.scope)&&p.mode==='parallel'&&limit>=2;
  return {mode:p.mode,revision:p.revision,limit,active:active.size,reserved:pending?1:0,localActive,hybrid,canChange:!work&&!localActive};
 }
 return Object.freeze({canBegin,begin,approve,releaseConsent,revokeConsent,assertLease,hasLease:taskId=>active.has(taskId),release,hasWork,hasLocalWork,snapshot});
}
module.exports={normalizeTeamPolicy,createTeamAdmission};
