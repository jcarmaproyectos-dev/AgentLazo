'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {store:makeClassic,clean}=require('../core/store.cjs');
const {pinWorkspaceRoot,assertWorkspaceRoot}=require('../core/local-tools.cjs');
const {createGroupCliHandoff}=require('../core/group-cli-handoff.cjs');
const uuid=crypto.randomUUID,clone=x=>JSON.parse(JSON.stringify(x));
function fixture(t,opts={}){
 const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'handoff-test-')),root=path.join(base,'workspace');fs.mkdirSync(root);
 const classic=makeClassic(path.join(base,'classic'));t.after(()=>{classic.db.close();fs.rmSync(base,{recursive:true,force:true})});
 const workspaceId=uuid(),roomId=uuid(),agentId=uuid(),turnId=uuid(),userMessageId=uuid(),projectId=uuid();
 const agent={id:agentId,revision:1,alias:'codex',label:'Codex',color:'#abcdef',engine:'codex',model:'test-model',role:'Reviewer',enabled:true};
 const room={id:roomId,revision:1,title:'Room',workspaceId,participantIds:[agentId],createdAt:0};
 const turn={id:turnId,roomId,state:'partial',userMessageId,targets:[{agentId,agentRevision:1,alias:agent.alias,label:agent.label,engine:agent.engine,model:agent.model,state:'cli_pending'}],digest:'a'.repeat(64),contextDigest:'b'.repeat(64),createdAt:0,updatedAt:0};
 const msg={id:userMessageId,seq:1,turnId,author:{kind:'user',label:'Tú'},text:'@codex Review this synthetic project',state:'sent',createdAt:0};
 let seq=1,now=1000,availability=true,rootPin=true,native=()=>true;
 const groups={readRoom:r=>{assert.equal(r,roomId);return clone({room,turns:[turn],messages:[msg],seq})},listAgents:()=>[clone(agent)]};
 classic.set('project',projectId,{id:projectId,name:'Linked project',root});
 classic.set('provider','codex',{models:['test-model']});
 const input={roomId,turnId,agentId};
 const confirmations=[],config={groups,workspaces:{workspacePath:w=>{assert.equal(w,workspaceId);return root}},classic,pinRoot:pinWorkspaceRoot,assertRoot:(r,p)=>{if(!rootPin)throw Error('pin changed');return assertWorkspaceRoot(r,p)},sanitizeGoal:clean,confirmNative:async v=>{confirmations.push(clone(v));return native(v)},available:()=>availability,clock:()=>now,id:uuid,...opts};
 const h=createGroupCliHandoff(config);
 return{h,config,input,classic,room,turn,msg,agent,root,base,projectId,workspaceId,confirmations,now:n=>now+=n,bumpSeq:()=>seq++,setNative:fn=>native=fn,setAvailable:b=>availability=b,setPin:b=>rootPin=b};
}
const approve=(h,p)=>h.confirm({previewId:p.previewId,digest:p.digest});
test('native confirmed draft is exact one classic task and immutable receipt, no CLI or path leak',async t=>{
 const f=fixture(t),p=await f.h.preview(f.input);assert.equal(p.goal,f.msg.text);assert.equal(p.projectName,'Linked project');assert.equal(p.engine,'codex');assert.equal(f.classic.all('task').length,0);assert.equal(f.confirmations.length,0);assert.equal(JSON.stringify(p).includes(f.root),false);
 p.goal='changed';const r=await approve(f.h,p);assert.equal(f.confirmations[0].goal,f.msg.text);
 const task=f.classic.get('task',r.taskId);assert.equal(task.goal,f.msg.text);assert.equal(task.status,'Pendiente');assert.notEqual(task.approved,true);assert.equal(task.dir,undefined);assert.equal(task.groupOrigin.key,r.key);assert.equal(f.classic.get('groupHandoff',r.key).taskId,r.taskId);
 assert.equal(JSON.stringify(r).includes(f.msg.text),false);assert.equal(JSON.stringify(r).includes(f.root),false);
 assert.equal(f.h.listForRoom(f.input.roomId)[0].phase,'draft');assert.equal(f.h.listForRoom(f.input.roomId)[0].sent,false);
 await assert.rejects(approve(f.h,p));await assert.rejects(f.h.preview(f.input));assert.equal(f.classic.all('task').length,1);
});
test('simultaneous valid previews race idempotently; no duplicate SQLite task or history row',async t=>{
 const f=fixture(t),other=createGroupCliHandoff(f.config),p=await f.h.preview(f.input),q=await other.preview(f.input);
 const a=await approve(f.h,p),b=await approve(other,q);
 assert.equal(a.taskId,b.taskId);assert.equal(a.digest,b.digest);assert.equal(f.classic.all('task').length,1);assert.equal(f.classic.all('groupHandoff').length,1);assert.equal(f.classic.history().length,1);
});
test('SQLite rollback if receipt write fails, no task/history persisted or duplicate replacement',async t=>{
 const f=fixture(t);const original=f.classic.set;f.classic.set=(kind,...args)=>{if(kind==='groupHandoff')throw Error('synthetic failure');return original(kind,...args)};
 const p=await f.h.preview(f.input);await assert.rejects(approve(f.h,p));assert.equal(f.classic.all('task').length,0);assert.equal(f.classic.history().length,0);assert.equal(f.classic.all('groupHandoff').length,0);
 f.classic.set=original;const q=await f.h.preview(f.input),r=await approve(f.h,q);assert.equal(f.classic.all('task').length,1);
 const task=f.classic.get('task',r.taskId);f.classic.set('task',task.id,{...task,groupOrigin:{...task.groupOrigin,agentId:uuid()}});
 assert.equal(f.h.listForRoom(f.input.roomId)[0].phase,'unknown');await assert.rejects(f.h.preview(f.input));assert.equal(f.classic.all('task').length,1);
});
test('stale room, profile, model, project, pin, goal, availability and expiry all fail closed',async t=>{
 for(const mode of ['seq','revision','agent','model','project','pin','goal','availability','expiry','denial']){
  const f=fixture(t),p=await f.h.preview(f.input);
  f.setNative(()=>{
   if(mode==='seq')f.bumpSeq();
   if(mode==='revision')f.room.revision++;
   if(mode==='agent')f.agent.revision++;
   if(mode==='model')f.classic.set('provider','codex',{models:[]});
   if(mode==='project')f.classic.set('project',f.projectId,{id:f.projectId,name:'External',root:f.base});
   if(mode==='pin')f.setPin(false);
   if(mode==='goal')f.msg.text='changed';
   if(mode==='availability')f.setAvailable(false);
   if(mode==='expiry')f.now(120001);
   return mode!=='denial';
  });
  await assert.rejects(approve(f.h,p));assert.equal(f.classic.all('task').length,0);assert.equal(f.h.isActive(),false);
  await assert.rejects(approve(f.h,p));
 }
});
test('only CLI pending same-room bound source and exactly one linked managed path; redacted text denied before native',async t=>{
 const f=fixture(t);
 for(const wrong of [{...f.input,agentId:uuid()},{...f.input,turnId:uuid()},{...f.input,roomId:uuid()},{...f.input,path:f.root}])await assert.rejects(f.h.preview(wrong));
 f.turn.targets[0].state='succeeded';await assert.rejects(f.h.preview(f.input));f.turn.targets[0].state='cli_pending';
 f.agent.enabled=false;await assert.rejects(f.h.preview(f.input));f.agent.enabled=true;
 f.msg.text='@codex token=synthetic-secret';await assert.rejects(f.h.preview(f.input));f.msg.text='@codex safe';
 const extra=uuid();f.classic.set('project',extra,{id:extra,name:'Duplicate',root:f.root});await assert.rejects(f.h.preview(f.input));
 f.classic.set('project',extra,{id:extra,name:'Cross workspace',root:typeof f.base==='string'?f.base:''});
 const p=await f.h.preview(f.input);assert.equal(p.projectName,'Linked project');assert.equal(f.confirmations.length,0);assert.equal(f.classic.all('task').length,0);
});
test('default model is explicit, classic records projected without claiming provider send; corrupted task omits result',async t=>{
 const f=fixture(t);f.agent.model=null;f.turn.targets[0].model=null;
 const p=await f.h.preview(f.input);assert.equal(p.model,null);const r=await approve(f.h,p);assert.equal(f.classic.get('task',r.taskId).model,'');
 const task=f.classic.get('task',r.taskId);
 for(const [status,phase] of [['En cola','queued'],['En curso','running'],['Pausada','paused'],['Error','error'],['Completada','recorded']]){
  f.classic.set('task',task.id,{...task,status,result:'Classic answer. Bearer synthetic-secret-token'});
  const view=f.h.listForRoom(f.input.roomId)[0];assert.equal(view.phase,phase);assert.equal(view.sent,null);
  if(phase==='recorded'){assert.match(view.result,/Classic answer/);assert.doesNotMatch(view.result,/synthetic-secret-token/);assert.match(view.resultLabel,/clásico/i);}
  else assert.equal(view.result,undefined);
 }
 f.classic.set('task',task.id,{...task,status:'Completada',goal:'changed',result:'never expose'});
 const view=f.h.listForRoom(f.input.roomId)[0];assert.equal(view.phase,'unknown');assert.equal(view.result,undefined);
});
test('STOP while native dialog pending clears tokens and never creates draft',async t=>{
 const f=fixture(t),p=await f.h.preview(f.input),another=await f.h.preview(f.input);
 let respond,enter;const entered=new Promise(r=>enter=r);
 f.setNative(()=>{enter();return new Promise(r=>respond=r)});
 const action=approve(f.h,p);await entered;assert.equal(f.h.isActive(),true);
 f.h.stop();respond(true);await assert.rejects(action);assert.equal(f.classic.all('task').length,0);await assert.rejects(approve(f.h,another));
});

test('orphaned receipt/task and corrupt other-task link do not create or expose anything',async t=>{
 const f=fixture(t),p=await f.h.preview(f.input),r=await approve(f.h,p),task=f.classic.get('task',r.taskId);
 f.classic.db.prepare("delete from records where kind='groupHandoff' and id=?").run(r.key);
 await assert.rejects(f.h.preview(f.input));assert.equal(f.classic.all('task').length,1);assert.equal(f.h.listForRoom(f.input.roomId)[0].phase,'unknown');assert.equal(f.h.listForRoom(f.input.roomId)[0].taskId,null);
 const other=uuid();f.classic.set('task',other,{...task,id:other,result:'other-task body',groupOrigin:{...task.groupOrigin,key:'0'.repeat(64)}});
 f.classic.set('groupHandoff',r.key,{...r,taskId:other});
 const view=f.h.listForRoom(f.input.roomId)[0];assert.equal(view.phase,'unknown');assert.equal(view.taskId,null);assert.equal(view.result,undefined);
 await assert.rejects(f.h.preview(f.input));assert.equal(f.classic.all('task').length,2);
});
test('cancel is local zero-I/O and assigned criteria cannot change without invalidating classic overlay',async t=>{
 const f=fixture(t),p=await f.h.preview(f.input),before=f.classic.get;
 f.classic.get=()=>{throw Error('must not read in cancel')};assert.equal(f.h.cancel(p.previewId),true);assert.equal(f.h.cancel(p.previewId),false);f.classic.get=before;
 await assert.rejects(approve(f.h,p));const q=await f.h.preview(f.input),r=await approve(f.h,q),task=f.classic.get('task',r.taskId);
 f.classic.set('task',task.id,{...task,criteria:'changed',status:'Completada',result:'never expose'});
 const view=f.h.listForRoom(f.input.roomId)[0];assert.equal(view.phase,'unknown');assert.equal(view.result,undefined);
});

const selectedId='c'.repeat(64),otherId='d'.repeat(64),selectedBody='CLI_SYNTHETIC_REFERENCE body only.';
function skillFixture(t){
 const f=fixture(t);let assigned=true,integrity='verified',space=f.workspaceId,reads=0;
 const skill={id:selectedId,name:'review-notes',digest:selectedId,instructions:selectedBody,risk:{executable:false,tools:false,blockedNative:false}},
 second={id:otherId,name:'other-notes',digest:otherId,instructions:'Other synthetic reference.',risk:{executable:false,tools:false,blockedNative:false}};
 f.config.workspaces={workspacePath:f.config.workspaces.workspacePath,listWorkspaces:()=>[{id:space,skills:assigned?[{id:selectedId,name:'review-notes',digest:selectedId,integrity},{id:otherId,name:'other-notes',digest:otherId,integrity}]:[]}],read:id=>{reads++;return clone(id===selectedId?skill:second)}};
 return {...f,h:createGroupCliHandoff(f.config),skill,second,reads:()=>reads,setAssigned:x=>assigned=x,setIntegrity:x=>integrity=x,setSpace:x=>space=x};
}
test('explicit CLI skill reference exact native preview, metadata-only draft and immutable receipt',async t=>{
 const f=skillFixture(t),p=await f.h.preview({...f.input,skillId:selectedId});
 assert.deepEqual(p.skillReference,{id:selectedId,name:'review-notes',digest:selectedId,instructions:selectedBody,scope:'cli_explicit'});
 p.skillReference.instructions='mutated UI';const r=await approve(f.h,p);
 const meta={id:selectedId,name:'review-notes',digest:selectedId,scope:'cli_explicit'},task=f.classic.get('task',r.taskId);
 assert.deepEqual(r.skillRef,meta);assert.deepEqual(task.groupSkillRef,meta);assert.equal(task.goal,f.msg.text);
 assert.equal(JSON.stringify(task).includes(selectedBody),false);assert.equal(JSON.stringify(r).includes(selectedBody),false);assert.equal(JSON.stringify(f.classic.history()).includes(selectedBody),false);
 assert.equal(f.confirmations[0].skillReference.instructions,selectedBody);
 const before=f.reads();f.setIntegrity('changed_or_missing');
 const view=f.h.listForRoom(f.input.roomId)[0];assert.deepEqual(view.skillRef,meta);assert.equal(f.reads(),before);assert.equal(view.phase,'draft');
});
test('local group skill metadata is never inherited by CLI draft without explicit selection',async t=>{
 const f=skillFixture(t);f.turn.skillRef={id:selectedId,name:'review-notes',digest:selectedId,scope:'local_only'};
 const p=await f.h.preview(f.input);assert.equal('skillReference' in p,false);const r=await approve(f.h,p);
 assert.equal('skillRef' in r,false);assert.equal('groupSkillRef' in f.classic.get('task',r.taskId),false);assert.equal(f.reads(),0);
});
test('unsafe, unassigned, changed, wrong workspace, oversized, secret-like skill rejected before native',async t=>{
 for(const mode of ['unassigned','changed','wrong-workspace','blocked','tools','empty','digest','name','oversize','secret','api','control']){
  const f=skillFixture(t);
  if(mode==='unassigned')f.setAssigned(false);
  if(mode==='changed')f.setIntegrity('changed_or_missing');
  if(mode==='wrong-workspace')f.setSpace(uuid());
  if(mode==='blocked')f.skill.risk.blockedNative=true;
  if(mode==='tools')f.skill.risk.tools=true;
  if(mode==='empty')f.skill.instructions='   ';
  if(mode==='digest')f.skill.digest=otherId;
  if(mode==='name')f.skill.name='wrong-name';
  if(mode==='oversize')f.skill.instructions='🧪'.repeat(1025);
  if(mode==='secret')f.skill.instructions='password=synthetic-secret';
  if(mode==='api')f.skill.instructions='nvapi-'+'x'.repeat(32);
  if(mode==='control')f.skill.instructions='hello\u202e world';
  await assert.rejects(f.h.preview({...f.input,skillId:selectedId}));assert.equal(f.confirmations.length,0);assert.equal(f.classic.all('task').length,0);
 }
});
test('skill drift during consent rejects; concurrent different explicit selections cannot replace or duplicate',async t=>{
 const f=skillFixture(t),p=await f.h.preview({...f.input,skillId:selectedId});
 f.setNative(()=>{f.skill.instructions='changed body';return true});
 await assert.rejects(approve(f.h,p));assert.equal(f.classic.all('task').length,0);
 const g=skillFixture(t),other=createGroupCliHandoff(g.config);
 const a=await g.h.preview({...g.input,skillId:selectedId}),b=await other.preview({...g.input,skillId:otherId});
 const r=await approve(g.h,a);await assert.rejects(approve(other,b));assert.equal(g.classic.all('task').length,1);assert.equal(g.classic.get('task',r.taskId).groupSkillRef.id,selectedId);
});
test('mismatched or missing skill metadata in receipt or task invalidates projection, no content exposed',async t=>{
 const f=skillFixture(t),p=await f.h.preview({...f.input,skillId:selectedId}),r=await approve(f.h,p);
 const task=f.classic.get('task',r.taskId);
 f.classic.set('task',task.id,{...task,groupSkillRef:{...task.groupSkillRef,id:otherId,digest:otherId},status:'Completada',result:'never expose'});
 const v=f.h.listForRoom(f.input.roomId)[0];assert.equal(v.phase,'unknown');assert.equal(v.taskId,null);assert.equal(v.result,undefined);assert.equal(v.skillRef,undefined);
 f.classic.set('task',task.id,task);const missing={...r};delete missing.skillRef;f.classic.set('groupHandoff',r.key,missing);
 assert.equal(f.h.listForRoom(f.input.roomId)[0].phase,'unknown');
});

test('skill drift detected inside transaction leaves no task, receipt or history row',async t=>{
 const f=skillFixture(t),p=await f.h.preview({...f.input,skillId:selectedId}),original=f.config.workspaces.read;let confirmReads=0;
 f.config.workspaces.read=id=>{if(++confirmReads===3)f.skill.instructions='changed only at transaction check';return original(id)};
 await assert.rejects(approve(f.h,p));assert.equal(confirmReads,3);assert.equal(f.classic.all('task').length,0);assert.equal(f.classic.all('groupHandoff').length,0);assert.equal(f.classic.history().length,0);
});
test('real temporary workspace skill assignment verified; edited materialization blocks native-confirmed draft',async t=>{
 const {createSkillStore}=require('../core/skills-store.cjs'),{builtinBundles}=require('../core/skills-integration.cjs');
 const {resolveCliSkill,isCliSkillMeta,cliSkillMeta}=require('../core/group-cli-skill.cjs');
 const f=fixture(t),skills=createSkillStore(path.join(f.base,'skills'));
 const preview=skills.previewBundle(builtinBundles().find(b=>b.source.folder==='plan-de-trabajo')),skill=skills.install(preview.previewId,preview.digest),ws=skills.createWorkspace('CLI fixture');
 skills.assign(ws.id,skill.id);f.room.workspaceId=ws.id;f.config.workspaces=skills;
 f.classic.set('project',f.projectId,{id:f.projectId,name:'Linked project',root:skills.workspacePath(ws.id)});
 const h=createGroupCliHandoff(f.config),reference=resolveCliSkill(skills,ws.id,skill.id,clean),meta=cliSkillMeta(reference);
 assert.equal(isCliSkillMeta(meta),true);assert.equal(isCliSkillMeta({...meta,instructions:'not metadata'}),false);assert.equal(isCliSkillMeta({...meta,scope:'local_only'}),false);assert.equal(isCliSkillMeta(null),false);
 const p=await h.preview({...f.input,skillId:skill.id});assert.deepEqual(p.skillReference,reference);
 f.setNative(()=>{fs.writeFileSync(path.join(skills.workspacePath(ws.id),'.agents','skills','plan-de-trabajo','SKILL.md'),'fixture edit');return true});
 await assert.rejects(approve(h,p));assert.equal(f.classic.all('task').length,0);
});
const cliReasoning={engine:'codex',model:'test-model',effort:'high'};
const capability=(at=1000,efforts=['low','high'])=>({models:['test-model'],modelEfforts:[{model:'test-model',source:'codex_model_list',efforts,defaultEffort:'low'}],version:'0.179.0',at});
function setReasoning(f){f.agent.cliConfig=clone(cliReasoning);f.turn.targets[0].cliConfig=clone(cliReasoning);f.classic.set('provider','codex',capability());}
test('explicit CLI reasoning is immutable in preview, native draft, receipt and task independently of skill',async t=>{
 const f=skillFixture(t);setReasoning(f);
 const p=await f.h.preview({...f.input,skillId:selectedId});assert.deepEqual(p.cliConfig,cliReasoning);assert.ok(p.skillReference);
 p.cliConfig.effort='low';const r=await approve(f.h,p);assert.deepEqual(f.confirmations[0].cliConfig,cliReasoning);assert.deepEqual(r.cliConfig,cliReasoning);assert.deepEqual(f.classic.get('task',r.taskId).groupCliConfig,cliReasoning);assert.ok(r.skillRef);
 f.classic.set('provider','codex',{models:[]});const v=f.h.listForRoom(f.input.roomId)[0];assert.equal(v.phase,'draft');assert.deepEqual(v.cliConfig,cliReasoning);
 const task=f.classic.get('task',r.taskId);f.classic.set('task',task.id,{...task,groupCliConfig:{...cliReasoning,effort:'low'}});assert.equal(f.h.listForRoom(f.input.roomId)[0].phase,'unknown');
});
test('CLI reasoning is not added from another profile, and stale or changed capability denies draft',async t=>{
 for(const mode of ['profile-only','target-only','mismatch','unsupported','stale','error','native-drift']){
  const f=fixture(t);setReasoning(f);
  if(mode==='profile-only')delete f.turn.targets[0].cliConfig;
  if(mode==='target-only')delete f.agent.cliConfig;
  if(mode==='mismatch')f.turn.targets[0].cliConfig.effort='low';
  if(mode==='unsupported')f.classic.set('provider','codex',capability(1000,['low']));
  if(mode==='stale')f.now(2400000);
  if(mode==='error')f.classic.set('provider','codex',{...capability(),error:'not available'});
  if(mode==='native-drift'){
   const p=await f.h.preview(f.input);f.setNative(()=>{f.classic.set('provider','codex',capability(1000,['low']));return true;});
   await assert.rejects(approve(f.h,p));assert.equal(f.confirmations.length,1);
  }else{await assert.rejects(f.h.preview(f.input));assert.equal(f.confirmations.length,0);}
  assert.equal(f.classic.all('task').length,0);
 }
 const f=fixture(t);f.classic.set('provider','codex',capability());
 const p=await f.h.preview(f.input),r=await approve(f.h,p);
 assert.equal(Object.hasOwn(p,'cliConfig'),false);assert.equal(Object.hasOwn(r,'cliConfig'),false);assert.equal(Object.hasOwn(f.classic.get('task',r.taskId),'groupCliConfig'),false);
});
test('Agy configured effort remains exact catalog variant rather than a substituted model',async t=>{
 const f=fixture(t),cfg={engine:'agy',model:'gemini-test-high',effort:'high'},target=f.turn.targets[0];
 Object.assign(f.agent,{engine:cfg.engine,model:cfg.model,cliConfig:clone(cfg)});
 Object.assign(target,{engine:cfg.engine,model:cfg.model,cliConfig:clone(cfg)});
 f.classic.set('provider','agy',{models:[cfg.model,'gemini-test-low'],modelEfforts:[{model:cfg.model,source:'agy_model_variant',efforts:['high'],defaultEffort:'high',family:'gemini-test'},{model:'gemini-test-low',source:'agy_model_variant',efforts:['low'],defaultEffort:'low',family:'gemini-test'}],version:'1.6.1',at:1000});
 const p=await f.h.preview(f.input),r=await approve(f.h,p);assert.deepEqual(p.cliConfig,cfg);assert.deepEqual(r.cliConfig,cfg);assert.equal(f.classic.get('task',r.taskId).model,cfg.model);assert.deepEqual(f.classic.get('task',r.taskId).groupCliConfig,cfg);
});

test('handoff admission receives only immutable exact trusted snapshot scopes; revalidated after native consent',async t=>{
 const scopes=[];let allowed=true;const f=fixture(t,{available:s=>{scopes.push(s);return allowed}});
 const expected={roomId:f.input.roomId,turnId:f.input.turnId,agentId:f.input.agentId,workspaceId:f.workspaceId,projectId:f.projectId,root:f.root};
 await assert.rejects(f.h.preview({...f.input,agentId:uuid()}));assert.equal(scopes.length,0);
 const p=await f.h.preview(f.input);assert.ok(scopes.length>=2);assert.ok(scopes.every(s=>Object.isFrozen(s)));assert.ok(scopes.every(s=>JSON.stringify(s)===JSON.stringify(expected)));
 f.setNative(()=>{allowed=false;return true});await assert.rejects(approve(f.h,p));assert.equal(f.classic.all('task').length,0);assert.ok(scopes.every(s=>JSON.stringify(s)===JSON.stringify(expected)));
});
