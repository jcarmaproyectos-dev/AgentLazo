'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {resolveHybridLane,matchHybridDraft,matchHybridTask}=require('../core/hybrid-main-scope.cjs');
function fixture(){
 const id=()=>crypto.randomUUID(),root=path.join(path.resolve(os.tmpdir()),'synthetic-hybrid-project');
 const scope={roomId:id(),roomRevision:1,turnId:id(),workspaceId:id(),root,localAgentId:id(),localAgentRevision:1,localModel:'qwen3:8b',modelDigest:'a'.repeat(64),localJobId:id(),cliAgentId:id(),cliAgentRevision:1,cliEngine:'codex',cliModel:'synthetic-model'};
 const project={id:id(),root},job={id:scope.localJobId,status:'running'},coordinator={state:'eligible',scope},deps={coordinator,job,starting:false,projects:[project]};
 const draft={roomId:scope.roomId,turnId:scope.turnId,agentId:scope.cliAgentId,workspaceId:scope.workspaceId,projectId:project.id,root};
 const groupOrigin={key:'b'.repeat(64),roomId:scope.roomId,turnId:scope.turnId,agentId:scope.cliAgentId,workspaceId:scope.workspaceId,engine:scope.cliEngine,model:scope.cliModel};
 const task={id:id(),groupOrigin,project:project.id,agent:scope.cliEngine,model:scope.cliModel};
 const receipt={...groupOrigin,taskId:task.id,projectId:project.id,status:'draft'};
 return {scope,project,job,deps,draft,task,receipt};
}
test('only exact current owned local job and unique linked project yields eligible scope',()=>{
 const f=fixture(),l=resolveHybridLane(f.deps);assert.equal(l.state,'eligible');assert.equal(l.scope.projectId,f.project.id);assert.equal(Object.isFrozen(l.scope),true);assert.equal(matchHybridDraft(l,f.draft),true);assert.equal(matchHybridTask(l,f.task,f.receipt,f.project),true);
 for(const d of [{...f.deps,starting:true},{...f.deps,projects:[]},{...f.deps,projects:[f.project,{...f.project,id:crypto.randomUUID()}]},{...f.deps,job:{...f.job,id:crypto.randomUUID()}},{...f.deps,coordinator:{state:'eligible',scope:{...f.scope,extra:true}}},{...f.deps,coordinator:{state:'eligible',scope:{...f.scope,cliModel:null}}}])assert.equal(resolveHybridLane(d).state,'unknown');
});
test('draining permits identity check for admitted task only, not a fresh draft; absent requires local engine absent',()=>{
 const f=fixture();
 for(const d of [{...f.deps,job:null},{...f.deps,job:{...f.job,status:'cancelling'}},{...f.deps,coordinator:{state:'draining',scope:f.scope}}]){const l=resolveHybridLane(d);assert.equal(l.state,'draining');assert.equal(matchHybridDraft(l,f.draft),false);assert.equal(matchHybridTask(l,f.task,f.receipt,f.project),true);}
 assert.deepEqual(resolveHybridLane({...f.deps,coordinator:{state:'none',scope:null},job:null}),{state:'none',scope:null});
 assert.equal(resolveHybridLane({...f.deps,coordinator:{state:'none',scope:null}}).state,'unknown');
});
test('old turn, other card or forged receipt cannot match despite same provider/root',()=>{
 const f=fixture(),l=resolveHybridLane(f.deps);for(const k of ['roomId','turnId','agentId','workspaceId','projectId'])assert.equal(matchHybridDraft(l,{...f.draft,[k]:crypto.randomUUID()}),false);
 for(const k of ['roomId','turnId','agentId','workspaceId'])assert.equal(matchHybridTask(l,{...f.task,groupOrigin:{...f.task.groupOrigin,[k]:crypto.randomUUID()}},f.receipt,f.project),false);
 assert.equal(matchHybridTask(l,f.task,{...f.receipt,taskId:crypto.randomUUID()},f.project),false);assert.equal(matchHybridTask(l,f.task,f.receipt,{...f.project,root:path.join(f.project.root,'other')}),false);
});
test('main-resolved lane pairs with actual team admission, exact STOP and no second CLI',()=>{
 const {createTeamAdmission}=require('../core/team-admission.cjs'),f=fixture(),G=2**30;let local=resolveHybridLane(f.deps),ram=12*G;
 const a={taskId:f.task.id,roomId:f.scope.roomId,turnId:f.scope.turnId,agentId:f.scope.cliAgentId,workspaceId:f.scope.workspaceId,projectId:f.project.id,engine:f.scope.cliEngine,model:f.scope.cliModel,root:f.scope.root,worktree:path.join(path.dirname(f.scope.root),'worktrees',f.task.id)};
 const admission=createTeamAdmission({policy:()=>({mode:'parallel',revision:1}),classicMax:()=>2,freeRam:()=>ram,externalBusy:id=>local.state!=='none'&&(id!==f.task.id||!matchHybridTask(local,f.task,f.receipt,f.project)),localLane:()=>local});
 assert.equal(admission.canBegin(a),true);const token=admission.begin(a);
 assert.equal(admission.approve(token,a),true);assert.equal(admission.assertLease(a.taskId,a,'spawn'),true);
 assert.equal(admission.snapshot().hybrid,true);assert.equal(admission.snapshot().localActive,1);assert.equal(admission.snapshot().active,1);
 const id=crypto.randomUUID(),other={...a,taskId:id,agentId:crypto.randomUUID(),engine:'agy',worktree:path.join(path.dirname(a.worktree),id)};
 assert.equal(admission.canBegin(other),false);
 local=resolveHybridLane({...f.deps,coordinator:{state:'draining',scope:f.scope},job:{...f.job,status:'cancelling'}});
 assert.equal(admission.assertLease(a.taskId,a,'spawn'),true);assert.equal(admission.canBegin(other),false);
 local=resolveHybridLane({...f.deps,coordinator:{state:'none',scope:null},job:null});
 assert.equal(admission.assertLease(a.taskId,a,'spawn'),true);assert.equal(admission.snapshot().localActive,0);assert.equal(admission.snapshot().active,1);
 assert.equal(admission.release(a.taskId,a),true);assert.equal(admission.snapshot().canChange,true);
});
