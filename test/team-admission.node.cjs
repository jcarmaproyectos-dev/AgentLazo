'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {normalizeTeamPolicy,createTeamAdmission}=require('../core/team-admission.cjs');
const GiB=2**30,root=path.resolve('fixture','managed','repo');
function scope(engine='codex',base={}){
 const taskId=randomUUID();return {...{taskId,roomId:randomUUID(),turnId:randomUUID(),agentId:randomUUID(),workspaceId:randomUUID(),projectId:randomUUID(),engine,model:'fixture-model',root,worktree:path.resolve('fixture','worktrees',taskId)},...base};
}
function pair(){const a=scope(),b=scope('agy',{roomId:a.roomId,workspaceId:a.workspaceId,projectId:a.projectId});return [a,b]}
const none=()=>({state:'none',scope:null});
const peer=a=>({roomId:a.roomId,roomRevision:1,turnId:a.turnId,workspaceId:a.workspaceId,root:a.root,projectId:a.projectId,localAgentId:randomUUID(),localAgentRevision:1,localModel:'fixture:8b',modelDigest:'a'.repeat(64),localJobId:randomUUID(),cliAgentId:a.agentId,cliAgentRevision:1,cliEngine:a.engine,cliModel:a.model});
function fixture(mode='serial'){
 let p={mode,revision:1},max=4,free=32*GiB,busy=false,time=100,lane=none();
 const admission=createTeamAdmission({policy:()=>p,classicMax:()=>max,freeRam:()=>free,externalBusy:()=>busy,clock:()=>time,localLane:()=>lane});
 return {admission,setPolicy:x=>p=x,setMax:x=>max=x,setFree:x=>free=x,setBusy:x=>busy=x,setLane:x=>lane=x,advance:x=>time+=x};
}
function approved(admission,a){const t=admission.begin(a);assert.ok(Object.isFrozen(t));assert.equal(admission.approve(t,a),true);return t}
test('default policy serial, invalid inputs never enable parallel and safe snapshot excludes identifiers',()=>{
 for(const bad of [undefined,null,{},'parallel',{mode:'parallel',revision:0},{mode:'parallel',revision:1,secret:'x'},Object.create({mode:'parallel',revision:1})])assert.deepEqual(normalizeTeamPolicy(bad),{mode:'serial',revision:1});
 assert.deepEqual(normalizeTeamPolicy({mode:'parallel',revision:2}),{mode:'parallel',revision:2});
 const {admission}=fixture(),[a,b]=pair();
 assert.deepEqual(admission.snapshot(),{mode:'serial',revision:1,limit:1,active:0,reserved:0,localActive:0,hybrid:false,canChange:true});
 approved(admission,a);assert.equal(admission.canBegin(b),false);assert.equal(admission.hasWork(),true);
 assert.deepEqual(admission.snapshot(),{mode:'serial',revision:1,limit:1,active:1,reserved:0,localActive:0,hybrid:false,canChange:false});
 assert.equal(admission.release(a.taskId,a),true);assert.equal(admission.hasWork(),false);
});
test('parallel exact same-room repository and distinct provider/worktree, max two and classic cap',()=>{
 const f=fixture('parallel'),q=f.admission,[a,b]=pair();
 approved(q,a);assert.equal(q.canBegin(b),true);approved(q,b);
 assert.equal(q.canBegin(scope()),false);assert.equal(q.snapshot().active,2);
 assert.equal(q.assertLease(a.taskId,a,'spawn'),true);assert.equal(q.assertLease(b.taskId,b,'spawn'),true);
 assert.equal(q.release(a.taskId,a),true);assert.equal(q.hasLease(b.taskId),true);assert.equal(q.hasLease(a.taskId),false);
 f.setMax(1);assert.equal(q.canBegin(a),false);assert.equal(q.release(b.taskId,b),true);assert.equal(q.canBegin(a),true);
});
test('parallel rejects different roots/ancestors, rooms, workspace, project, provider or duplicates',()=>{
 const {admission:q}=fixture('parallel'),[a,b]=pair();approved(q,a);
 for(const wrong of [{...b,root:path.join(root,'child')},{...b,root:path.dirname(root)},{...b,root:path.resolve('other')},{...b,roomId:randomUUID()},{...b,workspaceId:randomUUID()},{...b,projectId:randomUUID()},{...b,engine:'codex'},{...b,worktree:a.worktree},{...b,taskId:a.taskId}]){
  assert.equal(q.canBegin(wrong),false);assert.throws(()=>q.begin(wrong));
 }
 assert.equal(q.snapshot().active,1);
});
test('invalid scope path shape, forbidden keys and model fail closed',()=>{
 const {admission:q}=fixture('parallel'),a=scope();
 for(const wrong of [null,{...a,engine:'ollama'},{...a,taskId:'bad'},{...a,model:''},{...a,model:'../../secret'},{...a,root:'relative'},{...a,root:a.worktree},{...a,worktree:path.join(root,'child')},{...a,worktree:path.dirname(root)},{...a,hidden:true}]){
  assert.equal(q.canBegin(wrong),false);assert.throws(()=>q.begin(wrong));
 }
 assert.equal(q.canBegin({...a,model:null}),true);
});
test('consent mutex, immutable exact scope and denial/STOP/timeouts do not create lease',()=>{
 const f=fixture('parallel'),q=f.admission,[a,b]=pair();
 const t=q.begin(a);assert.equal(q.snapshot().reserved,1);assert.equal(q.canBegin(b),false);assert.equal(q.releaseConsent({}),false);
 assert.throws(()=>q.approve({},a));assert.equal(q.hasWork(),true);
 assert.throws(()=>q.approve(t,{...a,model:'changed'}));assert.equal(q.hasWork(),false);assert.equal(q.hasLease(a.taskId),false);
 const x=q.begin(a);assert.equal(q.releaseConsent(x),true);assert.throws(()=>q.approve(x,a));
 const y=q.begin(a);assert.equal(q.revokeConsent(b.taskId),false);assert.equal(q.revokeConsent(a.taskId),true);assert.throws(()=>q.approve(y,a));
 const z=q.begin(a);f.advance(120000);assert.throws(()=>q.approve(z,a));assert.equal(q.hasWork(),false);
 const next=q.begin(a);q.revokeConsent();assert.throws(()=>q.approve(next,a));assert.equal(q.snapshot().reserved,0);
});
test('policy, cap, external work or RAM drift before approval consumes consent and creates no lease',()=>{
 for(const mode of ['policy','max','external','ram']){
  const f=fixture('parallel'),q=f.admission,a=scope(),x=q.begin(a);
  if(mode==='policy')f.setPolicy({mode:'parallel',revision:2});
  if(mode==='max')f.setMax(0);
  if(mode==='external')f.setBusy(true);
  if(mode==='ram')f.setFree(8*GiB-1);
  assert.throws(()=>q.approve(x,a));assert.equal(q.hasLease(a.taskId),false);assert.equal(q.hasWork(),false);
 }
});
test('lease assertions enforce scope policy phase external busy and lower in-flight RAM; checkpoint identity only',()=>{
 const f=fixture('parallel'),q=f.admission,a=scope();approved(q,a);
 for(const p of ['queue','tick','refresh','worktree','worktreeReady','worktreeRead','spawn','checkpoint'])assert.equal(q.assertLease(a.taskId,a,p),true);
 assert.throws(()=>q.assertLease(a.taskId,{...a,model:null},'spawn'));assert.throws(()=>q.assertLease(a.taskId,a,'unknown'));
 f.setFree(6*GiB);assert.equal(q.assertLease(a.taskId,a,'spawn'),true);
 f.setFree(6*GiB-1);assert.throws(()=>q.assertLease(a.taskId,a,'spawn'));assert.equal(q.assertLease(a.taskId,a,'checkpoint'),true);
 f.setBusy(true);assert.throws(()=>q.assertLease(a.taskId,a,'refresh'));assert.equal(q.assertLease(a.taskId,a,'checkpoint'),true);
 f.setPolicy({mode:'parallel',revision:2});assert.throws(()=>q.assertLease(a.taskId,a,'spawn'));assert.throws(()=>q.assertLease(a.taskId,a,'checkpoint'));
 assert.equal(q.hasLease(a.taskId),true);f.advance(9999999);assert.equal(q.hasLease(a.taskId),true);
 assert.equal(q.release(a.taskId,{...a,model:null}),false);assert.equal(q.release(a.taskId,a),true);assert.throws(()=>q.assertLease(a.taskId,a,'spawn'));
});
test('release consent never clears active unknown work, explicit trusted terminal release only',()=>{
 const f=fixture('parallel'),q=f.admission,[a,b]=pair(),token=approved(q,a),second=q.begin(b);
 assert.equal(q.releaseConsent(token),false);assert.equal(q.revokeConsent(),true);assert.throws(()=>q.approve(second,b));
 assert.equal(q.hasLease(a.taskId),true);assert.equal(q.hasWork(),true);assert.equal(q.release(b.taskId),false);
 assert.equal(q.release(a.taskId),true);assert.equal(q.hasWork(),false);
});
test('hybrid admission only exact eligible same-turn target, one CLI, positive local and total count',()=>{
 const f=fixture('parallel'),q=f.admission,[a,b]=pair(),p=peer(a);f.setLane({state:'eligible',scope:p});
 assert.deepEqual(q.snapshot(),{mode:'parallel',revision:1,limit:2,active:0,reserved:0,localActive:1,hybrid:false,canChange:false});assert.equal(q.hasWork(),false);assert.equal(q.hasLocalWork(),true);
 for(const wrong of [b,{...a,turnId:randomUUID()},{...a,agentId:randomUUID()},{...a,model:null},{...a,model:'other'},{...a,engine:'agy'},{...a,workspaceId:randomUUID()},{...a,projectId:randomUUID()}])assert.equal(q.canBegin(wrong),false);
 f.setFree(10*GiB-1);assert.equal(q.canBegin(a),false);f.setFree(10*GiB);const token=q.begin(a);assert.equal(q.snapshot().reserved,1);assert.equal(q.snapshot().hybrid,false);assert.equal(q.approve(token,a),true);assert.equal(q.snapshot().hybrid,true);assert.equal(q.snapshot().active,1);assert.equal(q.canBegin(b),false);
 f.setFree(6*GiB);assert.equal(q.assertLease(a.taskId,a,'spawn'),true);f.setFree(6*GiB-1);assert.throws(()=>q.assertLease(a.taskId,a,'spawn'));
});
test('serial, classic max1, draining, unknown or malformed local state never reserve',()=>{
 const a=scope(),p=peer(a);
 for(const mode of ['serial','cap','draining','unknown','malformed']){const f=fixture(mode==='serial'?'serial':'parallel'),q=f.admission;f.setLane({state:'eligible',scope:p});if(mode==='cap')f.setMax(1);if(mode==='draining')f.setLane({state:'draining',scope:p});if(mode==='unknown')f.setLane({state:'unknown',scope:null});if(mode==='malformed')f.setLane({state:'none',scope:p});assert.equal(q.canBegin(a),false);assert.throws(()=>q.begin(a));assert.equal(q.snapshot().localActive,1);assert.equal(q.snapshot().canChange,false);}
 const f=fixture('parallel');for(const patch of [{localModel:'fixture:cloud'},{modelDigest:'bad'},{localJobId:'bad'},{cliAgentRevision:0},{cliModel:null},{localAgentId:p.cliAgentId},{roomRevision:1.5},{extra:1}]){f.setLane({state:'eligible',scope:{...p,...patch}});assert.equal(f.admission.canBegin(a),false);}
});
test('pending hybrid consent pins exact local identity; draining same and verified none allowed, switched peer denied',()=>{
 const a=scope(),p=peer(a);
 for(const next of [{state:'eligible',scope:p},{state:'draining',scope:p},none(),{state:'unknown',scope:null},{state:'eligible',scope:{...p,localJobId:randomUUID()}},{state:'eligible',scope:{...p,cliAgentRevision:2}}]){
  const f=fixture('parallel'),q=f.admission;f.setLane({state:'eligible',scope:p});const token=q.begin(a);f.setLane(next);
  if(next.state==='none'||next.scope===p){assert.equal(q.approve(token,a),true);assert.equal(q.snapshot().hybrid,next.state!=='none');}
  else{assert.throws(()=>q.approve(token,a));assert.equal(q.hasWork(),false);}
 }
 const f=fixture('parallel'),q=f.admission,token=q.begin(a);f.setLane({state:'eligible',scope:p});assert.throws(()=>q.approve(token,a));assert.equal(q.hasWork(),false);
 const g=fixture('parallel');g.setLane({state:'eligible',scope:p});const reserved=g.admission.begin(a);g.setFree(9*GiB);assert.throws(()=>g.admission.approve(reserved,a));
 for(const observed of [none(),{state:'unknown',scope:null},{state:'eligible',scope:{...p,localJobId:randomUUID()}}]){const x=fixture('parallel');x.setLane({state:'eligible',scope:p});const t=x.admission.begin(a);x.setLane(observed);x.admission.snapshot();x.setLane({state:'eligible',scope:p});assert.throws(()=>x.admission.approve(t,a));}
});
test('active hybrid lease allows exact draining then none; unknown, different peer or resurrection denied',()=>{
 const f=fixture('parallel'),q=f.admission,[a,b]=pair(),p=peer(a);f.setLane({state:'eligible',scope:p});approved(q,a);
 f.setLane({state:'draining',scope:p});assert.equal(q.assertLease(a.taskId,a,'spawn'),true);assert.equal(q.canBegin(b),false);
 f.setLane(none());assert.equal(q.assertLease(a.taskId,a,'spawn'),true);assert.equal(q.snapshot().hybrid,false);assert.equal(q.canBegin(b),true); // two CLI only once local actually finished
 f.setLane({state:'eligible',scope:p});assert.throws(()=>q.assertLease(a.taskId,a,'spawn'));assert.equal(q.canBegin(b),false);
 for(const bad of [{state:'unknown',scope:null},{state:'eligible',scope:{...p,modelDigest:'b'.repeat(64)}}]){const x=fixture('parallel');x.setLane({state:'eligible',scope:p});approved(x.admission,a);x.setLane(bad);assert.throws(()=>x.admission.assertLease(a.taskId,a,'spawn'));assert.throws(()=>x.admission.assertLease(a.taskId,a,'checkpoint'));x.setLane(none());assert.throws(()=>x.admission.assertLease(a.taskId,a,'spawn'));assert.equal(x.admission.hasLease(a.taskId),true);}
 const g=fixture('parallel');approved(g.admission,a);g.setLane({state:'eligible',scope:p});assert.throws(()=>g.admission.assertLease(a.taskId,a,'spawn'));assert.equal(g.admission.canBegin(b),false);
});
