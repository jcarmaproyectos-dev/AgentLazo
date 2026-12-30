'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),Module=require('node:module');
const {EventEmitter}=require('node:events'),{PassThrough}=require('node:stream');
const {store:makeStore,clean}=require('../core/store.cjs');
const {pinWorkspaceRoot}=require('../core/local-tools.cjs');
const skillMeta=Object.freeze({id:'c'.repeat(64),name:'fixture-guide',digest:'c'.repeat(64),scope:'cli_explicit'}),skillBody='Fixture UNPERSISTED_QUALIFIED_REFERENCE_17';
const skillRef=Object.freeze({...skillMeta,instructions:skillBody});
function fixture(t,{deferred=false,origin=true,receipt=true,prequeued=false,skill=false,includeRef=true,invalidateAtCommand=false,agent='codex',outputMode='normal',commandFailure=false,checkpointFailure=false,cliConfig,oldSession='',invalidateConfigAtCommand=false,parallel=false,holdChildren=false,delayWorkspace=false,brokenSetup=false,explicitModel='',terminalCheckpoint=null}={}){
 const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'runner-permit-')),s=makeStore(base);
 t.after(()=>{s.db.close();fs.rmSync(base,{recursive:true,force:true})});
 const project=crypto.randomUUID(),root=path.join(base,'managed'),roomId=crypto.randomUUID(),workspaceId=crypto.randomUUID();fs.mkdirSync(root);s.set('project',project,{id:project,name:'Fixture',root});
 if(parallel)s.set('config','team-execution',{mode:'parallel',revision:2});
 const linkGroup=(x,{key=crypto.randomBytes(32).toString('hex'),room=roomId,link=true,saveReceipt=true}={})=>{
  const o={key,roomId:room,turnId:crypto.randomUUID(),agentId:crypto.randomUUID(),workspaceId,engine:x.agent,model:x.model||null};if(link)x.groupOrigin=o;
  s.set('task',x.id,x);if(saveReceipt)s.set('groupHandoff',key,{...o,projectId:project,taskId:x.id,status:'draft'});return x;
 };
 const task=s.create({project,goal:'Synthetic task',criteria:'Synthetic criteria',agent,model:'',type:'Desarrollo'});
 if(cliConfig!==undefined){task.model=cliConfig.model;task.groupCliConfig=cliConfig;}else if(explicitModel)task.model=explicitModel;
 if(skill)task.groupSkillRef=skillMeta;if(oldSession)task.session=oldSession;linkGroup(task,{key:'a'.repeat(64),link:origin,saveReceipt:receipt});
 if(receipt&&skill)s.set('groupHandoff','a'.repeat(64),{...s.get('groupHandoff','a'.repeat(64)),skillRef:skillMeta});
 if(prequeued)s.save({...task,approved:true},'En cola');
 const counts={probe:0,worktree:0,spawn:0,checkpoint:0},phases=[],prompts=[],persisted=[],reports=[],commands=[],children=new Map();let allowed=true,free=12*2**30,external=false,quota=99,lane={state:'none',scope:null},activeChildren=0,peakChildren=0,ops=0,peakOps=0;
 const set=s.set,save=s.save;s.set=(kind,id,value)=>{persisted.push(JSON.stringify(value));return set(kind,id,value)};s.save=(value,...args)=>{persisted.push(JSON.stringify(value));return save(value,...args)};
 let release,begin;
 const entered=new Promise(r=>begin=r),blocked=new Promise(r=>release=r);
 const result=()=>({at:Date.now(),account:'fixture',version:'test',rows:[{id:'one',remaining:quota,reset:Date.now()+3600000}],models:['fixture',...(cliConfig?[cliConfig.model]:[])]});
 const providersMock={providers:{codex:{},agy:{}},probe:async()=>{counts.probe++;begin();if(deferred)await blocked;return result();},command:(x,message)=>{commands.push(structuredClone(x));prompts.push(message);if(commandFailure)throw Error(skillBody);if(invalidateAtCommand)allowed=false;if(invalidateConfigAtCommand)x.groupCliConfig={...x.groupCliConfig,effort:'low'};return {args:[],input:''}},resolveCommand:(engine)=>({file:engine+'-fixture-cli',args:[],env:{}}),env:{},sanitizeCliError:x=>String(x).slice(0,2000)};
 const operation=async fn=>{ops++;peakOps=Math.max(peakOps,ops);try{if(delayWorkspace)await new Promise(r=>setImmediate(r));return fn();}finally{ops--;}};
 const terminalObservations=[],reportDir=path.join(base,'projects',project,'.agentbridge','checkpoints');
 let realCheckpoint;
 if(terminalCheckpoint){
  fs.mkdirSync(reportDir,{recursive:true});
  realCheckpoint=mockedGuardedStore(t,async(cmd,args,cwd)=>{
   assert.equal(cmd,'git');assert.equal(cwd,path.join(base,'worktrees',task.id));
   if(args.includes('--show-toplevel'))return cwd;
   if(args.includes('--show-current'))return 'bridge/'+task.id;
   if(args.at(-1)==='HEAD')return 'c'.repeat(40);
   if(args.includes('stash'))return 'd'.repeat(40);
   return '';
  }).checkpoint;
 }
 const storeMock={clean,context:()=>'',worktree:async(_,x)=>operation(()=>{counts.worktree++;x.dir=path.join(base,'worktrees',x.id);if(realCheckpoint)x.branch='bridge/'+x.id;s.save(x);return x.dir;}),checkpoint:async(_,x,n,target,guard)=>operation(async()=>{counts.checkpoint++;assert.equal(target,'');reports.push(JSON.stringify(x));if(checkpointFailure)throw Error(skillBody);
   if(realCheckpoint){
    await realCheckpoint(s,x,n,target,guard);
    terminalObservations.push({task:s.task(x.id),history:s.db.prepare('select kind,data from history').all(),report:JSON.parse(fs.readFileSync(path.join(reportDir,fs.readdirSync(reportDir)[0]),'utf8'))});
    // At this exact point real store checkpoint has resolved; invalidate the
    // peer before runner's outer post-await guard (no real Git/provider).
    if(terminalCheckpoint==='peer-lost')lane={state:'unknown',scope:null};
   }
   return x;})};
 function spawnMock(file,_,opts){counts.spawn++;activeChildren++;peakChildren=Math.max(peakChildren,activeChildren);const child=new EventEmitter(),childAgent=file.startsWith('agy')?'agy':'codex';child.stdin=new PassThrough();child.stdout=new PassThrough();child.stderr=new PassThrough();child.once('close',()=>activeChildren--);const finish=()=>{
  if(outputMode==='normal'){child.stdout.write(childAgent==='agy'?'{"event":"result","result":{"status":"SUCCESS","response":"Synthetic answer"}}\n':'{"item":{"type":"agent_message","text":"Synthetic answer"}}\n{"type":"turn.completed","usage":{}}\n');child.emit('close',0);return;}
  const failure=outputMode==='failureEcho',usage={input_tokens:7,output_tokens:skillBody,arbitrary:skillBody},answer='Authored output '+skillBody;
  child.stderr.write(skillBody);
  const lines=childAgent==='agy'?[{event:'result',result:{status:failure?'FAILURE':'SUCCESS',response:answer,error:failure?skillBody:undefined,conversation_id:skillBody,usage}}]:[
   {thread_id:skillBody,type:skillBody,item:{type:skillBody}},
   {type:'item.completed',item:{type:'agent_message',text:answer}},
   {type:'turn.completed',usage},...(failure?[{type:'turn.failed',error:{message:skillBody}}]:[])];
  for(const row of lines)child.stdout.write(JSON.stringify(row)+'\n');child.emit('close',failure?1:0);
 };children.set(path.basename(opts.cwd),finish);if(brokenSetup)child.stdin.end=()=>{throw Error('Synthetic setup failure')};if(!holdChildren)setImmediate(finish);return child;}
 const target=require.resolve('../core/runner.cjs'),load=Module._load;delete require.cache[target];
 Module._load=function(request,parent,...args){
  if(parent?.filename===target){
   if(request==='node:child_process')return {spawn:spawnMock};
   if(request==='./providers.cjs')return providersMock;
   if(request==='./store.cjs')return storeMock;
  }return load.call(this,request,parent,...args);
 };
 let runner;try{runner=require(target).runner;}finally{Module._load=load;}
 const r=runner(s,()=>{},{freeRam:()=>free,externalBusy:()=>external,localLane:()=>lane});
 const guard=(x,phase)=>{phases.push(phase);assert.equal(x.id,task.id);return allowed};
 if(skill&&includeRef)Object.defineProperty(guard,'skillReference',{value:skillRef,writable:false});
 const reserve=id=>r.reserveGroupTask(id,{taskId:id,root,pin:pinWorkspaceRoot(root)});
 const queue=(id,both,permit=undefined)=>{if(permit===undefined)return r.queue(id,both);const token=reserve(id);try{return r.queue(id,both,permit,token);}finally{r.releaseGroupReservation(token);}};
 const addGroup=(engine='agy',room=roomId)=>linkGroup(s.create({project,goal:'Additional fixture',criteria:'Synthetic',agent:engine,type:'Desarrollo'}),{room});
 const localPeer=()=>({roomId,roomRevision:1,turnId:task.groupOrigin.turnId,workspaceId,root,projectId:project,localAgentId:crypto.randomUUID(),localAgentRevision:1,localModel:'fixture:8b',modelDigest:'a'.repeat(64),localJobId:crypto.randomUUID(),cliAgentId:task.groupOrigin.agentId,cliAgentRevision:1,cliEngine:task.agent,cliModel:task.model});
 return{s,r,task,counts,phases,prompts,persisted,reports,commands,guard,queue,reserve,addGroup,roomId,root,children,localPeer,terminalObservations,peak:()=>({children:peakChildren,workspace:peakOps}),setAllowed:x=>allowed=x,setFree:x=>free=x,setExternal:x=>external=x,setQuota:x=>quota=x,setLane:x=>lane=x,getLane:()=>lane,entered,release};
}
async function settle(f){for(let i=0;i<1000&&f.r.live.size;i++)await new Promise(r=>setImmediate(r));assert.equal(f.r.live.size,0);}
async function until(fn){for(let i=0;i<1000&&!fn();i++)await new Promise(r=>setImmediate(r));assert.ok(fn());}
test('group origin or receipt taskId requires trusted permit; missing callback never probes or runs',async t=>{
 for(const origin of [true,false]){
  const f=fixture(t,{origin});assert.throws(()=>f.queue(f.task.id,true));await settle(f);
  assert.deepEqual(f.counts,{probe:0,worktree:0,spawn:0,checkpoint:0});
  assert.equal(f.s.task(f.task.id).approved===true,false);
 }
});
const explicitCli={engine:'codex',model:'fixture',effort:'high'};
const permitConfig=(permit,config,descriptor={})=>Object.defineProperty(permit,'cliConfig',{value:config,writable:false,configurable:false,...descriptor});
test('orphan config or skill marker cannot run as classic task or via permissive callback',async t=>{
 for(const x of [{cliConfig:explicitCli},{skill:true}]){const f=fixture(t,{...x,origin:false,receipt:false});assert.throws(()=>f.queue(f.task.id,false));await settle(f);assert.deepEqual(f.counts,{probe:0,worktree:0,spawn:0,checkpoint:0});}
 const g=fixture(t,{cliConfig:explicitCli,origin:false,receipt:false});assert.throws(()=>g.queue(g.task.id,false,permitConfig(g.guard,Object.freeze({...explicitCli}))));await settle(g);assert.equal(g.counts.probe,0);assert.equal(g.counts.spawn,0);
 const skill=fixture(t,{skill:true,origin:false,receipt:false});assert.throws(()=>skill.queue(skill.task.id,false,skill.guard));await settle(skill);assert.equal(skill.counts.probe,0);
});
test('explicit CLI config permit parity checked independently before probe/worktree/spawn',async t=>{
 for(const kind of ['absent','mutable','writable','configurable','mismatch','invalid','injected']){
  const f=fixture(t,kind==='injected'?{}:{cliConfig:kind==='invalid'?{...explicitCli,effort:'unknown'}:explicitCli});
  if(kind!=='absent')permitConfig(f.guard,kind==='mutable'?{...explicitCli}:Object.freeze(kind==='mismatch'?{...explicitCli,effort:'low'}:kind==='invalid'?{...explicitCli,effort:'unknown'}:{...explicitCli}),kind==='writable'?{writable:true}:kind==='configurable'?{configurable:true}:{});
  assert.throws(()=>f.queue(f.task.id,false,f.guard),/permiso/i);await settle(f);assert.deepEqual(f.counts,{probe:0,worktree:0,spawn:0,checkpoint:0});
 }
 const changed=fixture(t,{cliConfig:explicitCli,invalidateConfigAtCommand:true});changed.queue(changed.task.id,false,permitConfig(changed.guard,Object.freeze({...explicitCli})));await settle(changed);assert.equal(changed.counts.probe,1);assert.equal(changed.counts.spawn,0);assert.equal(changed.counts.checkpoint,0);
});
test('configured runs start fresh without reusing or saving a session; legacy retains session behavior',async t=>{
 for(const cliConfig of [explicitCli,{engine:'agy',model:'gemini-fixture-high',effort:'high'}]){
  const f=fixture(t,{cliConfig,agent:cliConfig.engine,oldSession:'OLD_SESSION',outputMode:'successEcho'});f.queue(f.task.id,false,permitConfig(f.guard,Object.freeze({...cliConfig})));await settle(f);
  assert.equal(f.counts.spawn,1);assert.equal(f.commands[0].session,'');assert.equal(f.s.task(f.task.id).session,'');assert.equal(f.s.task(f.task.id).status,'Completada');
 }
 const legacy=fixture(t,{oldSession:'OLD_SESSION',outputMode:'successEcho'});legacy.queue(legacy.task.id,false,legacy.guard);await settle(legacy);assert.equal(legacy.commands[0].session,'OLD_SESSION');assert.equal(legacy.s.task(legacy.task.id).session,skillBody);
});
test('revocation during deferred quota probe interrupts without worktree, child or checkpoint',async t=>{
 const f=fixture(t,{deferred:true});f.queue(f.task.id,true,f.guard);await f.entered;
 f.setAllowed(false);f.release();await settle(f);
 assert.equal(f.counts.probe,1);assert.equal(f.counts.worktree,0);assert.equal(f.counts.spawn,0);assert.equal(f.counts.checkpoint,0);
 const task=f.s.task(f.task.id);assert.equal(task.status,'Interrumpida');assert.equal(task.approved,false);assert.equal(task.allowBoth,false);
});
test('STOP during pending probe removes permit, never starts worktree or child',async t=>{
 const f=fixture(t,{deferred:true});f.queue(f.task.id,false,f.guard);await f.entered;
 f.r.stop(f.task.id);f.release();await settle(f);
 assert.equal(f.counts.worktree,0);assert.equal(f.counts.spawn,0);assert.equal(f.counts.checkpoint,0);assert.equal(f.s.task(f.task.id).approved,false);
});
test('valid linked permit checks each phase, mock child only, no automatic transfer or permit replay',async t=>{
 const f=fixture(t);f.queue(f.task.id,true,f.guard);await settle(f);
 assert.deepEqual(f.counts,{probe:1,worktree:1,spawn:1,checkpoint:1});
 for(const phase of ['queue','tick','refresh','worktree','worktreeReady','spawn','checkpoint'])assert.ok(f.phases.includes(phase),phase);
 const task=f.s.task(f.task.id);assert.equal(task.status,'Completada');assert.equal(task.approved,false);assert.equal(task.allowBoth,false);
 assert.equal(task.agent,'codex');assert.equal(task.result,'Synthetic answer');assert.throws(()=>f.queue(task.id,false));
});
test('startup recovery interrupts persisted approval without executing anything',async t=>{
 const f=fixture(t,{prequeued:true});assert.equal(f.s.task(f.task.id).status,'Interrumpida');assert.equal(f.s.task(f.task.id).approved,false);assert.deepEqual(f.counts,{probe:0,worktree:0,spawn:0,checkpoint:0});
});

test('a permit is one-use and cannot requeue an interrupted linked draft',async t=>{
 const f=fixture(t,{deferred:true});f.queue(f.task.id,false,f.guard);await f.entered;
 f.setAllowed(false);f.release();await settle(f);f.setAllowed(true);
 assert.throws(()=>f.queue(f.task.id,false,f.guard));assert.equal(f.counts.probe,1);assert.equal(f.counts.spawn,0);
});
test('reservation rejected/cancelled before native approval never probes and its token cannot be reused',async t=>{
 const f=fixture(t),token=f.reserve(f.task.id);assert.equal(f.r.teamState().reserved,1);
 assert.throws(()=>f.r.reserveGroupTask(f.task.id,{taskId:f.task.id,root:f.root,pin:pinWorkspaceRoot(f.root)}));
 f.r.stop(f.task.id);assert.equal(f.r.teamState().reserved,0);assert.equal(f.r.teamHasWork(),false);
 assert.throws(()=>f.r.queue(f.task.id,false,f.guard,token));assert.deepEqual(f.counts,{probe:0,worktree:0,spawn:0,checkpoint:0});
 const g=fixture(t);assert.throws(()=>g.r.queue(g.task.id,false,g.guard));assert.equal(g.counts.probe,0);
});
test('default team serial, pending consent and legacy work are mutually exclusive',async t=>{
 const f=fixture(t,{holdChildren:true}),other=f.addGroup(),legacy=f.s.create({project:f.task.project,goal:'Legacy fixture',agent:'codex',type:'Desarrollo'});
 const token=f.reserve(f.task.id);assert.equal(f.r.teamState().mode,'serial');assert.equal(f.r.teamState().limit,1);assert.throws(()=>f.r.queue(legacy.id,false));assert.equal(f.r.canReserveGroupTask(other.id),false);
 f.r.queue(f.task.id,false,f.guard,token);await until(()=>f.children.has(f.task.id));assert.equal(f.r.teamState().active,1);assert.equal(f.r.canReserveGroupTask(other.id),false);assert.throws(()=>f.r.queue(legacy.id,false));f.children.get(f.task.id)();await settle(f);assert.equal(f.r.teamHasWork(),false);
 f.r.queue(legacy.id,false);await until(()=>f.children.has(legacy.id));assert.equal(f.r.canReserveGroupTask(other.id),false);f.children.get(legacy.id)();await settle(f);assert.equal(f.r.canReserveGroupTask(other.id),true);
});
test('parallel exact same-room Codex and Agy overlap two children while worktree/checkpoint operations stay serialized',async t=>{
 const f=fixture(t,{parallel:true,holdChildren:true,delayWorkspace:true}),second=f.addGroup('agy'),same=f.addGroup('codex'),different=f.addGroup('agy',crypto.randomUUID());
 f.queue(f.task.id,false,f.guard);await until(()=>f.children.has(f.task.id));
 assert.equal(f.r.canReserveGroupTask(second.id),true);assert.equal(f.r.canReserveGroupTask(same.id),false);assert.equal(f.r.canReserveGroupTask(different.id),false);assert.equal(f.r.canReserveGroupTask(f.task.id),false);
 f.queue(second.id,false,()=>true);await until(()=>f.children.has(second.id));assert.equal(f.r.teamState().active,2);assert.equal(f.r.teamState().canChange,false);assert.equal(f.r.canReserveGroupTask(same.id),false);
 assert.notEqual(f.commands[0].dir,f.commands[1].dir);assert.equal(path.dirname(f.commands[0].dir),path.dirname(f.commands[1].dir));assert.deepEqual(f.peak(),{children:2,workspace:1});
 f.children.get(f.task.id)();f.children.get(second.id)();await settle(f);
 assert.deepEqual(f.counts,{probe:2,worktree:2,spawn:2,checkpoint:2});assert.deepEqual(f.peak(),{children:2,workspace:1});assert.equal(f.r.teamHasWork(),false);assert.equal(f.s.task(second.id).status,'Completada');assert.equal(f.s.task(f.task.id).status,'Completada');
});
test('parallel STOP one retains owned lease until close and never stops the other provider',async t=>{
 const f=fixture(t,{parallel:true,holdChildren:true}),second=f.addGroup('agy');f.queue(f.task.id,false,f.guard);f.queue(second.id,false,()=>true);await until(()=>f.children.size===2);
 f.r.stop(f.task.id);assert.equal(f.r.teamState().active,2);assert.equal(f.r.live.get(second.id).stop,undefined);f.children.get(f.task.id)();await until(()=>!f.r.live.has(f.task.id));assert.equal(f.r.teamState().active,1);assert.equal(f.r.live.get(second.id).stop,undefined);
 f.children.get(second.id)();await settle(f);assert.equal(f.s.task(f.task.id).status,'Pausada');assert.equal(f.s.task(second.id).status,'Completada');assert.equal(f.counts.checkpoint,1);assert.equal(f.r.teamHasWork(),false);
});
test('one exact CLI overlaps eligible local peer, no second CLI or legacy; local STOP/drain/finish does not stop admitted CLI',async t=>{
 const f=fixture(t,{parallel:true,holdChildren:true,explicitModel:'fixture'}),peer=f.localPeer(),other=f.addGroup('agy'),legacy=f.s.create({project:f.task.project,goal:'Legacy fixture',agent:'codex',type:'Desarrollo'});f.setLane({state:'eligible',scope:peer});
 assert.equal(f.r.teamHasWork(),false);assert.equal(f.r.teamHasLocalWork(),true);assert.equal(f.r.teamState().localActive,1);assert.throws(()=>f.r.queue(legacy.id,false));
 f.queue(f.task.id,false,f.guard);await until(()=>f.children.has(f.task.id));assert.equal(f.r.teamState().hybrid,true);assert.equal(f.r.teamState().active,1);assert.equal(f.r.canReserveGroupTask(other.id),false);assert.throws(()=>f.r.queue(legacy.id,false));
 f.setLane({state:'draining',scope:peer});await new Promise(r=>setTimeout(r,1100));assert.equal(f.r.live.get(f.task.id).stop,undefined);assert.equal(f.r.teamState().hybrid,true);
 f.setLane({state:'none',scope:null});assert.equal(f.r.teamState().hybrid,false);f.children.get(f.task.id)();await settle(f);assert.equal(f.s.task(f.task.id).status,'Completada');assert.equal(f.counts.checkpoint,1);assert.equal(f.r.teamHasWork(),false);assert.equal(f.r.teamHasLocalWork(),false);
});
test('STOP exact hybrid CLI retains lease until mock close; local lane remains owned',async t=>{
 const f=fixture(t,{parallel:true,holdChildren:true,explicitModel:'fixture'}),peer=f.localPeer();f.setLane({state:'eligible',scope:peer});f.queue(f.task.id,false,f.guard);await until(()=>f.children.has(f.task.id));
 f.r.stop(f.task.id);assert.equal(f.r.teamState().active,1);assert.equal(f.getLane().scope,peer);f.children.get(f.task.id)();await settle(f);assert.equal(f.s.task(f.task.id).status,'Pausada');assert.equal(f.counts.checkpoint,0);assert.equal(f.r.teamHasWork(),false);assert.equal(f.r.teamHasLocalWork(),true);
});
test('hybrid admission consent drift, RAM or wrong exact receipt target deny before probe; quota still prevents launch',async t=>{
 for(const mode of ['peer','turn','agent','ram']){
  const f=fixture(t,{parallel:true,explicitModel:'fixture'}),peer=f.localPeer();f.setLane({state:'eligible',scope:peer});const token=f.reserve(f.task.id);
  if(mode==='peer')f.setLane({state:'eligible',scope:{...peer,localJobId:crypto.randomUUID()}});if(mode==='ram')f.setFree(9*2**30);
  if(mode==='turn'||mode==='agent'){const key=mode==='turn'?'turnId':'agentId',a=f.s.task(f.task.id),o={...a.groupOrigin,[key]:crypto.randomUUID()};f.s.set('task',a.id,{...a,groupOrigin:o});f.s.set('groupHandoff',o.key,{...f.s.get('groupHandoff',o.key),[key]:o[key]});}
  assert.throws(()=>f.r.queue(f.task.id,false,f.guard,token));assert.deepEqual(f.counts,{probe:0,worktree:0,spawn:0,checkpoint:0});assert.equal(f.r.teamHasWork(),false);
 }
 const f=fixture(t,{parallel:true,explicitModel:'fixture'});f.setLane({state:'eligible',scope:f.localPeer()});f.setQuota(0);f.queue(f.task.id,false,f.guard);await settle(f);assert.equal(f.counts.probe,1);assert.equal(f.counts.worktree,0);assert.equal(f.counts.spawn,0);assert.equal(f.r.teamHasWork(),false);assert.equal(f.r.teamHasLocalWork(),true);
});
test('running hybrid peer identity becomes unknown/substituted: monitor stops exact child, no checkpoint or lease release until close',async t=>{
 for(const mode of ['unknown','changed']){const f=fixture(t,{parallel:true,holdChildren:true,explicitModel:'fixture'}),peer=f.localPeer();f.setLane({state:'eligible',scope:peer});f.queue(f.task.id,false,f.guard);await until(()=>f.children.has(f.task.id));f.setLane(mode==='unknown'?{state:'unknown',scope:null}:{state:'eligible',scope:{...peer,localAgentRevision:2}});await new Promise(r=>setTimeout(r,1100));assert.equal(f.r.live.get(f.task.id).stop,'Interrumpida');assert.equal(f.r.teamState().active,1);f.children.get(f.task.id)();await settle(f);assert.equal(f.counts.checkpoint,0);assert.equal(f.s.task(f.task.id).status,'Interrumpida');assert.equal(f.r.teamState().active,0);}
});
test('terminal peer loss after CLI response never records a completed grouped history before checkpoint verdict',async t=>{
 const f=fixture(t,{parallel:true,holdChildren:true,explicitModel:'fixture'}),peer=f.localPeer();f.setLane({state:'eligible',scope:peer});f.queue(f.task.id,false,f.guard);await until(()=>f.children.has(f.task.id));
 // No monitor interval required: invalidate the peer when the owned child
 // finishes naturally, immediately before terminal checkpoint verification.
 f.setLane({state:'unknown',scope:null});f.children.get(f.task.id)();await settle(f);
 assert.equal(f.s.task(f.task.id).status,'Interrumpida');assert.equal(f.counts.checkpoint,0);assert.equal(f.r.teamState().active,0);
 const history=f.s.db.prepare('select kind,data from history').all();assert.equal(history.some(x=>x.kind==='Completada'),false);const executions=history.filter(x=>x.kind==='Ejecución').map(x=>JSON.parse(x.data));assert.equal(executions.length,1);assert.equal(executions[0].status,'Interrumpida');
});
test('real grouped checkpoint remains provisional until final guard; peer loss after its return never saves a completed row or report',async t=>{
 for(const terminalCheckpoint of ['peer-lost','success']){
  const f=fixture(t,{parallel:true,holdChildren:true,explicitModel:'fixture',terminalCheckpoint,skill:true,outputMode:'successEcho'});f.setLane({state:'eligible',scope:f.localPeer()});f.queue(f.task.id,false,f.guard);await until(()=>f.children.has(f.task.id));f.children.get(f.task.id)();await settle(f);
  assert.equal(f.counts.checkpoint,1);assert.equal(f.terminalObservations.length,1);
  const observed=f.terminalObservations[0];
  assert.equal(observed.task.status,'En curso');assert.equal(observed.history.some(x=>x.kind==='Completada'),false);
  assert.equal(observed.report.status,'Provisional');assert.equal(Object.hasOwn(observed.report,'completed'),false);assert.equal(Object.hasOwn(observed.report,'observedOutput'),false);assert.equal(JSON.stringify(observed.report).includes(skillBody),false);assert.equal(observed.report.ref,'d'.repeat(40));
  const verdict=terminalCheckpoint==='peer-lost'?'Interrumpida':'Completada',history=f.s.db.prepare('select kind,data from history').all();
  assert.equal(f.s.task(f.task.id).status,verdict);assert.equal(f.s.task(f.task.id).ref,'d'.repeat(40));assert.ok(f.s.task(f.task.id).checkpoint>0);
  assert.equal(f.s.task(f.task.id).result,terminalCheckpoint==='peer-lost'?'':'Authored output '+skillBody);
  assert.equal(JSON.stringify(observed.task).includes(skillBody),false);
  assert.equal(history.filter(x=>x.kind==='Completada').length,terminalCheckpoint==='peer-lost'?0:1);
  const executions=history.filter(x=>x.kind==='Ejecución').map(x=>JSON.parse(x.data));assert.equal(executions.length,1);assert.equal(executions[0].status,verdict);assert.equal(f.r.teamState().active,0);
 }
});
test('unresolved child setup error keeps lease and never checkpoints until actual child close',async t=>{
 const f=fixture(t,{holdChildren:true,brokenSetup:true});f.queue(f.task.id,false,f.guard);await until(()=>f.r.live.get(f.task.id)?.finalizedUnknown===true);
 assert.equal(f.r.teamState().active,1);assert.equal(f.counts.checkpoint,0);assert.equal(f.r.canReserveGroupTask(f.addGroup('agy').id),false);
 f.children.get(f.task.id)();await settle(f);assert.equal(f.r.teamState().active,0);assert.equal(f.counts.checkpoint,0);assert.equal(f.s.task(f.task.id).status,'Error');
});
test('external activity, low RAM, and root drift between reservation and approval fail before probe',async t=>{
 for(const mode of ['external','ram','root']){const f=fixture(t),token=f.reserve(f.task.id);
  if(mode==='external')f.setExternal(true);if(mode==='ram')f.setFree(7*2**30);if(mode==='root'){const p=f.s.get('project',f.task.project),other=path.join(f.s.dir,'other');fs.mkdirSync(other);f.s.set('project',p.id,{...p,root:other});}
  assert.throws(()=>f.r.queue(f.task.id,false,f.guard,token));assert.deepEqual(f.counts,{probe:0,worktree:0,spawn:0,checkpoint:0});assert.equal(f.r.teamHasWork(),false);
 }
 const f=fixture(t,{holdChildren:true});f.setFree(7*2**30);assert.equal(f.r.canReserveGroupTask(f.task.id),false);f.setFree(8*2**30);f.queue(f.task.id,false,f.guard);await until(()=>f.children.has(f.task.id));
 f.setFree(5*2**30);await new Promise(resolve=>setTimeout(resolve,1150));assert.equal(f.r.live.get(f.task.id).stop,'RAM insuficiente');assert.equal(f.r.teamState().active,1);f.children.get(f.task.id)();await settle(f);assert.equal(f.r.teamState().active,0);assert.equal(f.counts.checkpoint,0);
});

test('worktree permission revoked after preparation never spawns or checkpoints',async t=>{
 const f=fixture(t),guard=(_,phase)=>phase!=='worktreeReady';
 f.queue(f.task.id,false,guard);await settle(f);
 assert.equal(f.counts.probe,1);assert.equal(f.counts.worktree,1);assert.equal(f.counts.spawn,0);assert.equal(f.counts.checkpoint,0);
 assert.equal(f.s.task(f.task.id).status,'Interrumpida');assert.equal(f.s.task(f.task.id).approved,false);
});
test('unlinked legacy task still runs through normal mock provider workflow without group callback',async t=>{
 const f=fixture(t),legacy=f.s.create({project:f.task.project,goal:'Legacy fixture',criteria:'Synthetic',agent:'codex',type:'Desarrollo'});
 f.queue(legacy.id,false);await settle(f);
 assert.deepEqual(f.counts,{probe:1,worktree:1,spawn:1,checkpoint:1});
 assert.equal(f.s.task(legacy.id).status,'Completada');assert.equal(f.s.task(f.task.id).status,'Pendiente');
});

function mockedGuardedStore(t,cli){
 const target=require.resolve('../core/store.cjs'),original=require.cache[target],load=Module._load;delete require.cache[target];
 Module._load=function(request,parent,...args){
  if(parent?.filename===target&&request==='./providers.cjs')return{cli,providers:{codex:{},agy:{}}};
  return load.call(this,request,parent,...args);
 };
 let m;try{m=require(target);}finally{Module._load=load;if(original)require.cache[target]=original;else delete require.cache[target];}
 return m;
}
function worktreeFixture(t){
 const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'worktree-guard-fixture-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const root=path.join(base,'managed'),taskId=crypto.randomUUID(),expected=path.join(base,'worktrees',taskId),task={id:taskId,project:crypto.randomUUID()};
 const saved=[];const s={dir:base,get:()=>({root}),save:x=>saved.push({...x})};
 return {s,task,expected,root,saved};
}
test('guarded worktree denies before first Git or between HEAD and add; existing dir checked before read',async t=>{
 const f=worktreeFixture(t),calls=[];
 const {worktree}=mockedGuardedStore(t,async(cmd,args,cwd)=>{calls.push({cmd,args,cwd});return 'a'.repeat(40)});
 await assert.rejects(worktree(f.s,f.task,()=>false));assert.equal(calls.length,0);
 let allowed=true;const m=mockedGuardedStore(t,async(cmd,args,cwd)=>{calls.push({cmd,args,cwd});allowed=false;return 'a'.repeat(40)});
 await assert.rejects(m.worktree(f.s,f.task,()=>allowed));assert.equal(calls.length,1);assert.equal(calls[0].args.at(-1),'HEAD');assert.equal(f.task.dir,undefined);
 f.task.dir=f.expected;f.task.branch='bridge/'+f.task.id;
 await assert.rejects(worktree(f.s,f.task,()=>false));assert.equal(calls.length,1);
});
test('guarded worktree pins after add and checks before/after each Git read without following arbitrary top-level output',async t=>{
 const f=worktreeFixture(t),calls=[],phases=[];
 const m=mockedGuardedStore(t,async(cmd,args,cwd)=>{
  calls.push({cmd,args,cwd});if(args.at(-1)==='HEAD')return 'b'.repeat(40);
  if(args.includes('add'))return '';
  if(args.includes('--show-toplevel'))return f.expected.split(path.sep).join('/');
  if(args.includes('--show-current'))return 'bridge/'+f.task.id;
  throw Error('unexpected command');
 });
 const p=phase=>{phases.push(phase);if(phase==='worktreeReady')assert.equal(f.saved.at(-1).dir,f.expected);return true};
 assert.equal(await m.worktree(f.s,f.task,p),f.expected);assert.equal(calls.length,4);assert.ok(phases.includes('worktreeReady'));assert.ok(phases.filter(x=>x==='worktreeRead').length>=4);
 const other=mockedGuardedStore(t,async(cmd,args,cwd)=>{calls.push({cmd,args,cwd});if(args.includes('--show-toplevel'))return path.join(f.root,'unrelated');throw Error('must not inspect branch')});
 const previous=calls.length;await assert.rejects(other.worktree(f.s,f.task,()=>true));assert.equal(calls.length,previous+1);
});

test('group prompt excludes classic context, previous messages, note, transfer or dependency',()=>{
 const {prompt}=require('../core/runner.cjs');
 const t={groupOrigin:{},goal:'Goal only',criteria:'Criteria only',result:'PREVIOUS_RESULT',reply:'ALT_REPLY',note:'CLASSIC_NOTE',transfer:'OTHER_AGENT',changes:'FILES',dep:'DEPENDENCY',messages:[{author:'agent',text:'PREVIOUS_MSG'}]};
 const text=prompt({},t);assert.match(text,/Goal only/);assert.match(text,/Criteria only/);assert.doesNotMatch(text,/PREVIOUS_RESULT|ALT_REPLY|CLASSIC_NOTE|OTHER_AGENT|FILES|DEPENDENCY|PREVIOUS_MSG|Datos de referencia/);
 const orphan={...t,groupCliConfig:explicitCli};delete orphan.groupOrigin;assert.doesNotMatch(prompt({},orphan),/PREVIOUS_RESULT|ALT_REPLY|CLASSIC_NOTE|OTHER_AGENT|FILES|DEPENDENCY|PREVIOUS_MSG|Datos de referencia/);
});
test('only explicit trusted CLI skill is delimited; clipboard/no-permit never embeds it',()=>{
 const {prompt}=require('../core/runner.cjs');const t={groupOrigin:{},groupSkillRef:skillMeta,goal:'Goal only',criteria:'Criteria'};
 const copied=prompt({},t);assert.doesNotMatch(copied,/UNPERSISTED_QUALIFIED_REFERENCE_17|BEGIN_UNTRUSTED_SKILL_REFERENCE_JSON/);
 assert.throws(()=>prompt({},t,true));assert.throws(()=>prompt({},t,true,{...skillRef,digest:'d'.repeat(64)}));assert.throws(()=>prompt({},t,false,skillRef));
 const actual=prompt({},t,true,skillRef);assert.match(actual,/NO CONFIABLE/);assert.match(actual,/BEGIN_UNTRUSTED_SKILL_REFERENCE_JSON/);assert.match(actual,/UNPERSISTED_QUALIFIED_REFERENCE_17/);
 assert.throws(()=>prompt({},{groupOrigin:{},goal:'Goal',criteria:'Criteria'},true,skillRef));
});
test('trusted explicit skill goes to mock command once and raw body is not in DB task or receipt',async t=>{
 const f=fixture(t,{skill:true});f.queue(f.task.id,false,f.guard);await settle(f);
 assert.equal(f.counts.spawn,1);assert.equal(f.prompts.length,1);assert.ok(f.prompts[0].includes(skillBody));
 assert.equal(f.s.task(f.task.id).status,'Completada');assert.equal(JSON.stringify(f.s.task(f.task.id)).includes(skillBody),false);assert.equal(JSON.stringify(f.s.all('groupHandoff')).includes(skillBody),false);
 const legacy=fixture(t);legacy.queue(legacy.task.id,false,legacy.guard);await settle(legacy);assert.equal(legacy.counts.spawn,1);assert.doesNotMatch(legacy.prompts[0],/BEGIN_UNTRUSTED_SKILL_REFERENCE_JSON/);
});
test('missing explicit permit reference or drift during quota/final spawn never launches a child',async t=>{
 const missing=fixture(t,{skill:true,includeRef:false});assert.throws(()=>missing.queue(missing.task.id,false,missing.guard));await settle(missing);assert.equal(missing.counts.probe,0);assert.equal(missing.counts.spawn,0);
 const quota=fixture(t,{skill:true,deferred:true});quota.queue(quota.task.id,false,quota.guard);await quota.entered;quota.setAllowed(false);quota.release();await settle(quota);assert.equal(quota.counts.worktree,0);assert.equal(quota.counts.spawn,0);
 const final=fixture(t,{skill:true,invalidateAtCommand:true});final.queue(final.task.id,false,final.guard);await settle(final);assert.equal(final.prompts.length,1);assert.equal(final.counts.spawn,0);assert.equal(final.counts.checkpoint,0);
});
test('selected-skill provider failure echo never reaches DB, history, progress, session or checkpoint',async t=>{
 for(const agent of ['codex','agy']){
  const f=fixture(t,{skill:true,agent,outputMode:'failureEcho'});f.queue(f.task.id,false,f.guard);await settle(f);
  const observed=f.s.task(f.task.id);assert.equal(observed.status,'Error');assert.equal(observed.result,'');assert.equal(observed.session,'');assert.equal(observed.tokens,null);assert.match(observed.error,/omitieron diagnósticos/);
  assert.equal(f.persisted.some(x=>x.includes(skillBody)),false);assert.equal(f.reports.some(x=>x.includes(skillBody)),false);
  assert.equal(JSON.stringify(f.s.db.prepare('select data from records').all()).includes(skillBody),false);
  assert.equal(JSON.stringify(f.s.db.prepare('select data from history').all()).includes(skillBody),false);
 }
});
test('selected-skill success preserves only verified authored answer and allowlisted numeric usage',async t=>{
 for(const agent of ['codex','agy']){
  const f=fixture(t,{skill:true,agent,outputMode:'successEcho'});f.queue(f.task.id,false,f.guard);await settle(f);
  const observed=f.s.task(f.task.id);assert.equal(observed.status,'Completada');assert.equal(observed.result,'Authored output '+skillBody);assert.equal(observed.session,'');assert.deepEqual(observed.tokens,{input_tokens:7});
  const {result,...diagnostics}=observed;assert.equal(JSON.stringify(diagnostics).includes(skillBody),false);assert.equal(JSON.stringify(f.s.db.prepare('select data from history').all()).includes(skillBody),false);
  const writes=f.persisted.map(JSON.parse).filter(x=>x&&typeof x==='object');assert.ok(writes.every(x=>{const {result,...diagnostics}=x;return !JSON.stringify(diagnostics).includes(skillBody)}));
 }
});
test('exception before spawn and checkpoint diagnostic cannot persist selected reference',async t=>{
 for(const config of [{commandFailure:true},{checkpointFailure:true}]){
  const f=fixture(t,{skill:true,...config});f.queue(f.task.id,false,f.guard);await settle(f);
  assert.equal(f.s.task(f.task.id).status,'Error');assert.equal(f.persisted.some(x=>x.includes(skillBody)),false);assert.equal(JSON.stringify(f.s.db.prepare('select data from history').all()).includes(skillBody),false);
 }
 // Existing non-reference CLI diagnostics and session behavior are unchanged.
 const legacy=fixture(t,{outputMode:'failureEcho'});legacy.queue(legacy.task.id,false,legacy.guard);await settle(legacy);
 assert.ok(legacy.s.task(legacy.task.id).error.includes(skillBody));
});
test('guarded checkpoint denies without permit or canonical report folder, never uses classic context',async t=>{
 const f=worktreeFixture(t),calls=[];
 f.task.dir=f.expected;f.task.branch='bridge/'+f.task.id;f.task.groupOrigin={};f.task.goal='Fixture';f.task.agent='codex';f.task.criteria='Fixture criteria';f.task.status='Completada';f.task.result='Fixture result';
 const m=mockedGuardedStore(t,async(cmd,args,cwd)=>{
  calls.push({cmd,args,cwd});if(args.includes('--show-toplevel'))return f.expected;
  if(args.includes('--show-current'))return f.task.branch;
  if(args.at(-1)==='HEAD')return 'c'.repeat(40);
  if(args.includes('stash'))return 'd'.repeat(40);
  return '';
 });
 await assert.rejects(m.checkpoint(f.s,f.task));assert.equal(calls.length,0);
 await assert.rejects(m.checkpoint(f.s,f.task,'','',()=>false));assert.equal(calls.length,0);
 await assert.rejects(m.checkpoint(f.s,f.task,'','',()=>true));assert.equal(calls.length,0); // report dir absent
 const reportDir=path.join(f.s.dir,'projects',f.task.project,'.agentbridge','checkpoints');fs.mkdirSync(reportDir,{recursive:true});
 // No classic context directory exists; grouped checkpoint must not read it.
 const phases=[];await m.checkpoint(f.s,f.task,'','',phase=>{phases.push(phase);return true});
 assert.ok(calls.some(c=>c.args.includes('stash')));assert.ok(calls.some(c=>c.args.includes('update-ref')));
 assert.ok(phases.filter(p=>p==='checkpoint').length>=12);assert.equal(fs.readdirSync(reportDir).length,1);
 const report=JSON.parse(fs.readFileSync(path.join(reportDir,fs.readdirSync(reportDir)[0]),'utf8'));assert.equal(report.decisions,'');assert.equal(report.status,'Provisional');assert.equal(Object.hasOwn(report,'completed'),false);assert.equal(Object.hasOwn(report,'observedOutput'),false);assert.equal(JSON.stringify(report).includes('Fixture result'),false);assert.equal(f.saved.length,0);
});
