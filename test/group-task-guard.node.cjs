'use strict';const {test}=require('node:test'),assert=require('node:assert/strict');
const {pinGroupTask,recheckGroupTask,createGroupRunnerPermit}=require('../core/group-task-guard.cjs');
const workspaceId='11111111-1111-4111-8111-111111111111',key='a'.repeat(64),origin={key,roomId:'room',turnId:'turn',agentId:'agent',workspaceId,engine:'codex',model:null};
const task={id:'task',project:'project',agent:'codex',model:'',goal:'@codex Plan',criteria:'Ejecutar solo tras aprobación explícita en el panel clásico; devolver resultado, pruebas y pendientes. Sin traspaso automático.',updated:1,groupOrigin:origin,dep:'',hops:0,approved:false};
const receipt={key,roomId:'room',turnId:'turn',agentId:'agent',workspaceId,projectId:'project',taskId:'task',engine:'codex',model:null,status:'draft'};
const root=require('node:path').resolve('managed-fixture');
const meta=Object.freeze({id:'b'.repeat(64),name:'fixture-guide',digest:'b'.repeat(64),scope:'cli_explicit'}),body='Fixture body PRIVATE_REFERENCE_42';
function f({skill=false}={}){let current={...task,...(skill?{groupSkillRef:meta}:{})},p={id:'project',root},r={...receipt,...(skill?{skillRef:meta}:{})},same=true,profile={id:'agent',revision:1,alias:'codexfixture',label:'Codex',enabled:true,engine:'codex',model:null},assignment={id:meta.id,name:meta.name,digest:meta.digest,integrity:'verified'},library={...meta,instructions:body,risk:{blockedNative:false,executable:false,tools:false}};const deps={classic:{dir:require('node:path').resolve('fixture-profile'),get:(kind)=>kind==='groupHandoff'?r:p,task:()=>current,all:()=>[r]},groups:{listAgents:()=>[profile],readRoom:()=>({room:{id:'room',workspaceId,participantIds:['agent']},turns:[{id:'turn',userMessageId:'msg',targets:[{agentId:'agent',agentRevision:1,alias:'codexfixture',label:'Codex',engine:'codex',model:null,state:'cli_pending'}]}],messages:[{id:'msg',text:'@codex Plan'}]})},workspaces:{workspacePath:()=>root,listWorkspaces:()=>[{id:workspaceId,skills:[assignment]}],read:id=>id===meta.id?library:undefined},pinRoot:()=>({pin:true}),assertRoot:()=>{if(!same)throw Error('replaced');return true},clean:x=>x};return {deps,task:current,change:x=>current={...current,...x},changeProject:x=>p={...p,...x},changeReceipt:x=>r={...r,...x},replaceRoot:()=>same=false,changeProfile:x=>profile={...profile,...x},changeAssignment:x=>assignment={...assignment,...x},changeSkill:x=>library={...library,...x}}}
test('legacy task unchanged; exact original group draft pins managed root',()=>{const x=f();assert.equal(pinGroupTask({...task,id:'legacy',groupOrigin:undefined},x.deps),undefined);const snap=pinGroupTask(x.task,x.deps);assert.ok(snap);assert.doesNotThrow(()=>recheckGroupTask(snap,x.deps))});
test('reject drift provider/model/goal/receipt/workspace and automatic transfer',()=>{for(const patch of [{agent:'agy'},{model:'other'},{goal:'other'},{dep:'other'},{hops:1},{flow:{}},{allowBoth:true}]){const x=f();assert.throws(()=>pinGroupTask({...x.task,...patch},x.deps))}const x=f();x.changeProject({root:require('node:path').resolve('other')});assert.throws(()=>pinGroupTask(x.task,x.deps));const y=f();y.changeReceipt({taskId:'other'});assert.throws(()=>pinGroupTask(y.task,y.deps))});
test('recheck rejects changed task and physical root after consent',()=>{const x=f();const snap=pinGroupTask(x.task,x.deps);x.change({updated:2});assert.throws(()=>recheckGroupTask(snap,x.deps));const y=f();const other=pinGroupTask(y.task,y.deps);y.replaceRoot();assert.throws(()=>recheckGroupTask(other,y.deps))});

test('missing origin cannot bypass an existing receipt; grouped checkpoint cannot retarget',async()=>{const x=f();assert.throws(()=>pinGroupTask({...x.task,groupOrigin:undefined},x.deps));const {checkpoint}=require('../core/store.cjs');await assert.rejects(checkpoint({},x.task,'',''),/permiso/);let invoked=0;await assert.rejects(checkpoint({},x.task,'','agy',()=>{invoked++;return true}),/permiso/);assert.equal(invoked,0);});
test('runner permit allows only expected status changes; requires exact worktree pin before spawn',()=>{const x=f();const snap=pinGroupTask(x.task,x.deps),permit=createGroupRunnerPermit(snap,x.deps);x.change({updated:2,approved:true,status:'Preparando',allowBoth:false});assert.doesNotThrow(()=>permit(x.deps.classic.task(),'worktree'));assert.throws(()=>permit(x.deps.classic.task(),'spawn'));const dir=require('node:path').join(x.deps.classic.dir,'worktrees','task');x.change({dir,updated:3});assert.doesNotThrow(()=>permit(x.deps.classic.task(),'worktreeReady'));assert.doesNotThrow(()=>permit(x.deps.classic.task(),'spawn'));x.change({goal:'unreviewed'});assert.throws(()=>permit(x.deps.classic.task(),'spawn'));});
test('profile change invalidates both initial and runner permission',()=>{const x=f();const snap=pinGroupTask(x.task,x.deps),permit=createGroupRunnerPermit(snap,x.deps);x.changeProfile({enabled:false});assert.throws(()=>pinGroupTask(x.task,x.deps));assert.throws(()=>permit(x.task,'worktree'));});
test('native run gate cannot queue on denied or revoked confirmation',()=>{const fs=require('node:fs');const source=fs.readFileSync(require('node:path').join(__dirname,'..','main.cjs'),'utf8');const run=source.slice(source.indexOf('if (op === "run") {'),source.indexOf('if (op === "checkpoint" || op === "handoff")'));assert.match(run,/!\(await ask\(/);assert.match(run,/return false;/);assert.match(run,/approvalEpoch!==cliEpoch\)return false/);assert.match(run,/r\.queue\(t\.id, both, permit, teamReservation\)/);assert.ok(run.indexOf("reserveGroupTask")<run.indexOf("await ask"));assert.match(run,/nativeTeamConsent===teamReservation\)nativeTeamConsent=null/);assert.match(source,/function stopLocal\(\)\{localEpoch\+\+;groupEpoch\+\+;cliEpoch\+\+/);const localStop=source.slice(source.indexOf('case "groupsTurnCancel":'),source.indexOf('case "groupsHandoffPreview":'));assert.match(localStop,/groupEpoch\+\+/);assert.doesNotMatch(localStop,/cliEpoch\+\+/);});
test('worktree parent and existing path are pinned before Git; orphan or unexpected path refused',()=>{
 const x=f();const snap=pinGroupTask(x.task,x.deps),permit=createGroupRunnerPermit(snap,x.deps),dir=require('node:path').join(x.deps.classic.dir,'worktrees','task');
 x.deps.pathExists=()=>true;const blocked=createGroupRunnerPermit(snap,x.deps);assert.throws(()=>blocked(x.task,'worktree'));
 x.deps.pathExists=()=>false;x.change({dir:require('node:path').resolve('outside')});assert.throws(()=>permit(x.deps.classic.task(),'worktree'));
 x.change({dir});assert.doesNotThrow(()=>permit(x.deps.classic.task(),'worktree'));assert.doesNotThrow(()=>permit(x.deps.classic.task(),'worktreeRead'));
 x.replaceRoot();assert.throws(()=>permit(x.deps.classic.task(),'spawn'));
});
test('explicit CLI skill pins only verified body, immutable snapshot and permit, no raw persisted',()=>{
 const x=f({skill:true}),snap=pinGroupTask(x.task,x.deps),permit=createGroupRunnerPermit(snap,x.deps);
 assert.deepEqual(snap.skillReference,{...meta,instructions:body});assert.ok(Object.isFrozen(snap.skillReference));
 assert.equal(Object.getOwnPropertyDescriptor(permit,'skillReference').writable,false);assert.equal(permit.skillReference,snap.skillReference);
 assert.throws(()=>{permit.skillReference={...meta,instructions:'altered'}});assert.throws(()=>{snap.skillReference.instructions='altered'});
 assert.equal(JSON.stringify(x.deps.classic.task()).includes(body),false);assert.equal(JSON.stringify(x.deps.classic.get('groupHandoff')).includes(body),false);
 assert.equal(permit(x.task,'queue'),true);assert.equal(permit(x.task,'refresh'),true);
});
test('metadata parity, assignment and body must survive consent and every permit phase',()=>{
 for(const mutate of [x=>x.change({groupSkillRef:{...meta,digest:'c'.repeat(64)}}),x=>x.changeReceipt({skillRef:undefined}),x=>x.changeReceipt({skillRef:{...meta,scope:'local_only'}}),x=>x.changeAssignment({integrity:'changed_or_missing'}),x=>x.changeSkill({instructions:'Body changed'})]){
  const x=f({skill:true}),snap=pinGroupTask(x.task,x.deps),permit=createGroupRunnerPermit(snap,x.deps);mutate(x);
  assert.throws(()=>recheckGroupTask(snap,x.deps));assert.throws(()=>permit(x.deps.classic.task(),'refresh'));
 }
 const x=f({skill:true}),snap=pinGroupTask(x.task,x.deps),permit=createGroupRunnerPermit(snap,x.deps),dir=require('node:path').join(x.deps.classic.dir,'worktrees','task');
 permit(x.task,'worktree');x.change({dir});permit(x.deps.classic.task(),'worktreeReady');x.changeSkill({instructions:'changed immediately before spawn'});assert.throws(()=>permit(x.deps.classic.task(),'spawn'));
});
test('no implicit reference from assigned skill, one-sided metadata or non-group task',()=>{
 const x=f();const snap=pinGroupTask(x.task,x.deps);assert.equal(snap.skillReference,undefined);assert.equal(createGroupRunnerPermit(snap,x.deps).skillReference,undefined);
 x.changeReceipt({skillRef:meta});assert.throws(()=>pinGroupTask(x.task,x.deps));
 const y=f();y.change({groupSkillRef:meta});assert.throws(()=>pinGroupTask(y.deps.classic.task(),y.deps));assert.throws(()=>pinGroupTask({...task,id:'legacy',groupOrigin:undefined,groupSkillRef:meta},y.deps));
});
const effort={engine:'codex',model:'test-model',effort:'high'};
function cliFixture(){
 const x=f({skill:true}),originWithModel={...x.task.groupOrigin,model:effort.model};x.change({model:effort.model,groupOrigin:originWithModel,groupCliConfig:{...effort}});x.changeReceipt({model:effort.model,cliConfig:{...effort}});
 let targetConfig={...effort},profileConfig={...effort},provider={models:[effort.model],modelEfforts:[{model:effort.model,source:'codex_model_list',efforts:['low','high'],defaultEffort:'low'}],version:'0.179.0',at:1000},now=1000;
 const read=x.deps.groups.readRoom,list=x.deps.groups.listAgents,get=x.deps.classic.get;
 x.deps.groups.readRoom=(...a)=>{const s=read(...a);Object.assign(s.turns[0].targets[0],{model:effort.model,cliConfig:targetConfig});return s;};
 x.deps.groups.listAgents=()=>list().map(p=>({...p,model:effort.model,cliConfig:profileConfig}));
 x.deps.classic.get=(k,...a)=>k==='provider'?provider:get(k,...a);x.deps.classic.settings=()=>({minutes:10});x.deps.clock=()=>now;x.deps.pathExists=()=>false;
 return {...x,task:x.deps.classic.task(),setTarget:v=>targetConfig=v,setProfile:v=>profileConfig=v,setProvider:v=>provider=v,expire:()=>now+=2400000};
}
test('CLI reasoning config stays exact through permit and survives metadata TTL only at checkpoint',()=>{
 const x=cliFixture(),snap=pinGroupTask(x.task,x.deps),permit=createGroupRunnerPermit(snap,x.deps);
 assert.deepEqual(snap.cliConfig,effort);assert.ok(Object.isFrozen(snap.cliConfig));assert.equal(permit.cliConfig,snap.cliConfig);
 assert.throws(()=>{snap.cliConfig.effort='low'});assert.equal(permit(x.task,'queue'),true);assert.equal(permit(x.task,'worktree'),true);
 x.change({dir:require('node:path').join(x.deps.classic.dir,'worktrees','task')});assert.equal(permit(x.deps.classic.task(),'worktreeReady'),true);assert.equal(permit(x.deps.classic.task(),'spawn'),true);
 x.expire();assert.throws(()=>permit(x.deps.classic.task(),'spawn'));assert.equal(permit(x.deps.classic.task(),'checkpoint'),true);
 x.changeReceipt({cliConfig:{...effort,effort:'low'}});assert.throws(()=>permit(x.deps.classic.task(),'checkpoint'));
});
test('CLI reasoning parity and capabilities reject revoked native and launch permission',()=>{
 for(const mutate of [x=>x.change({groupCliConfig:{...effort,effort:'low'}}),x=>x.changeReceipt({cliConfig:{...effort,effort:'low'}}),x=>x.setProfile({...effort,effort:'low'}),x=>x.setTarget({...effort,effort:'low'}),x=>x.setProvider({models:[effort.model]}),x=>x.expire()]){
  const x=cliFixture(),snap=pinGroupTask(x.task,x.deps),permit=createGroupRunnerPermit(snap,x.deps);mutate(x);assert.throws(()=>recheckGroupTask(snap,x.deps));assert.throws(()=>permit(x.deps.classic.task(),'refresh'));
 }
 const x=f();assert.throws(()=>pinGroupTask({...task,id:'legacy',groupOrigin:undefined,groupCliConfig:effort},x.deps));
});
