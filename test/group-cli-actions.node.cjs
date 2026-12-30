'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {GROUP_DRAFT_CRITERIA}=require('../core/group-cli-handoff.cjs');
const {createGroupCliActions}=require('../core/group-cli-actions.cjs');
const uuid=crypto.randomUUID,copy=x=>JSON.parse(JSON.stringify(x));
function fixture(opts={},engine='codex'){
 const roomId=uuid(),turnId=uuid(),agentId=uuid(),taskId=uuid(),workspaceId=uuid(),projectId=uuid(),messageId=uuid();
 const key=crypto.createHash('sha256').update(JSON.stringify([roomId,turnId,agentId])).digest('hex');
 const origin={key,roomId,turnId,agentId,workspaceId,engine,model:'test-model'};
 const receipt={...origin,projectId,taskId,digest:'a'.repeat(64),status:'draft',createdAt:100};
 const target={agentId,agentRevision:1,alias:engine,label:engine,engine,model:'test-model',state:'cli_pending'};
 const room={id:roomId,workspaceId,participantIds:[agentId],revision:1};
 const turn={id:turnId,roomId,userMessageId:messageId,targets:[target]};
 const agent={id:agentId,revision:1,enabled:true,alias:target.alias,label:target.label,engine:target.engine,model:target.model};
 const message={id:messageId,turnId,author:{kind:'user',label:'Tú'},state:'sent',text:'@codex synthetic review'};
 const task={id:taskId,project:projectId,agent:engine,model:'test-model',goal:message.text,criteria:GROUP_DRAFT_CRITERIA,groupOrigin:copy(origin),status:'Pendiente',approved:false,dep:'',hops:0,updated:1};
 let projection={roomId,turnId,agentId,taskId,engine,model:'test-model',statusLabel:'Pendiente',phase:'draft',sent:false};
 let runs=0,stops=0,free=true,run=async()=>{setStatus('En cola',true);return true},stop=async()=>{};
 function setStatus(s,approved=false){
  task.status=s;task.approved=approved;task.updated++;
  projection.statusLabel=s;projection.phase=({'Pendiente':'draft','En cola':'queued','Preparando':'queued','En curso':'running','Pausada':'paused','Error':'error','Interrumpida':'paused','Completada':'recorded','Cancelada':'paused','Traspaso':'paused'})[s]??'unknown';projection.sent=s==='Pendiente'?false:null;
 }
 const deps={groups:{readRoom:r=>{if(r!==roomId)throw Error('wrong room');return copy({room,turns:[turn],messages:[message],seq:1})},listAgents:()=>[copy(agent)]},
  handoff:{listForRoom:r=>r===roomId?[copy(projection)]:[]},
  classic:{get:(k,i)=>k==='task'&&i===taskId?copy(task):k==='groupHandoff'&&i===key?copy(receipt):null},
  available:async()=>free,runTask:async i=>{assert.equal(i,taskId);runs++;return run()},stopTask:async i=>{assert.equal(i,taskId);stops++;return stop()},...opts};
 const actions=createGroupCliActions(deps);
 return{deps,actions,args:{roomId,turnId,agentId,taskId},target,agent,task,receipt,projection,origin,turn,room,message,setStatus,setFree:v=>free=v,setRun:fn=>run=fn,setStop:fn=>stop=fn,counts:()=>({runs,stops})};
}
test('construction no implicit execute; only exact confirmed draft calls trusted native Run',async()=>{
 const f=fixture();assert.deepEqual(f.counts(),{runs:0,stops:0});
 const r=await f.actions.execute(f.args);assert.deepEqual(r,{accepted:true,taskId:f.args.taskId,statusLabel:'En cola'});assert.deepEqual(f.counts(),{runs:1,stops:0});
 await assert.rejects(f.actions.execute(f.args));assert.deepEqual(f.counts(),{runs:1,stops:0});
});
test('wrong room, turn, agent, task, extra fields or altered origin/receipt/model are rejected',async()=>{
 const f=fixture();
 for(const bad of [{...f.args,roomId:uuid()},{...f.args,turnId:uuid()},{...f.args,agentId:uuid()},{...f.args,taskId:uuid()},{...f.args,path:'external'},{...f.args,taskId:'invalid'}]){
  await assert.rejects(f.actions.execute(bad));await assert.rejects(f.actions.stop(bad));
 }
 for(const change of [g=>g.receipt.taskId=uuid(),g=>g.task.groupOrigin.workspaceId=uuid(),g=>g.projection.engine='agy',g=>g.target.model='changed',g=>g.target.state='succeeded',g=>g.task.criteria='changed',g=>g.agent.enabled=false,g=>g.message.turnId=uuid()]){
  const g=fixture();change(g);await assert.rejects(g.actions.execute(g.args));assert.equal(g.counts().runs,0);
 }
 assert.deepEqual(f.counts(),{runs:0,stops:0});
});
test('native denial and busy engine do not create or claim authorization; availability rechecks before invoke',async()=>{
 const f=fixture();f.setRun(async()=>false);assert.equal(await f.actions.execute(f.args),false);assert.equal(f.task.status,'Pendiente');assert.equal(f.counts().runs,1);
 f.setFree(false);await assert.rejects(f.actions.execute(f.args));assert.equal(f.counts().runs,1);
 let release,begun;const entered=new Promise(r=>begun=r),pending=new Promise(r=>release=r);
 const g=fixture({available:async()=>{begun();await pending;return true}});
 const action=g.actions.execute(g.args);await entered;g.task.model='changed';release();await assert.rejects(action);assert.equal(g.counts().runs,0);
});
test('same-task double or concurrent Execute locks until native callback settles',async()=>{
 let release,begun;const entered=new Promise(r=>begun=r);
 const f=fixture();f.setRun(async()=>{begun();await new Promise(r=>release=r);f.setStatus('En cola',true);return true;});
 const first=f.actions.execute(f.args);await entered;await assert.rejects(f.actions.execute(f.args));assert.equal(f.counts().runs,1);
 release();assert.equal((await first).accepted,true);assert.equal(f.counts().runs,1);
});
test('only paused/error retries with explicit new native Run; interrupted/unknown/recorded/active/cancelled denied',async()=>{
 for(const s of ['Pausada','Error']){const f=fixture();f.setStatus(s);f.setRun(async()=>false);assert.equal(await f.actions.execute(f.args),false);assert.equal(f.counts().runs,1)}
 for(const s of ['Completada','Cancelada','Traspaso','Interrumpida','En cola','Preparando','En curso','Unknown']){const f=fixture();f.setStatus(s,['En cola','Preparando','En curso'].includes(s));await assert.rejects(f.actions.execute(f.args));assert.equal(f.counts().runs,0)}
 const bad=fixture();bad.setStatus('Pausada',true);await assert.rejects(bad.actions.execute(bad.args));assert.equal(bad.counts().runs,0);
});
test('only exact active linked approved task gets local STOP request; same request idempotent',async()=>{
 const f=fixture();await assert.rejects(f.actions.stop(f.args));f.setStatus('En curso',true);
 const r=await f.actions.stop(f.args);assert.deepEqual(r,{requested:true,taskId:f.args.taskId});assert.equal(f.task.status,'En curso');assert.equal(f.counts().stops,1);
 assert.deepEqual(await f.actions.stop(f.args),r);assert.equal(f.counts().stops,1);
 f.setStatus('Pausada');await assert.rejects(f.actions.stop(f.args));
 f.setStatus('En cola',true);assert.equal((await f.actions.stop(f.args)).requested,true);assert.equal(f.counts().stops,2);
 const g=fixture();g.setStatus('En cola',false);await assert.rejects(g.actions.stop(g.args));assert.equal(g.counts().stops,0);
});

test('concurrent STOP invokes one callback; changed status or failed local request cannot claim stop',async()=>{
 const f=fixture();f.setStatus('Preparando',true);
 let release,begin;const entered=new Promise(r=>begin=r);
 f.setStop(async()=>{begin();await new Promise(r=>release=r)});
 const a=f.actions.stop(f.args);await entered;const b=f.actions.stop(f.args);
 assert.equal(f.counts().stops,1);release();assert.deepEqual(await a,await b);assert.equal(f.counts().stops,1);
 const g=fixture();g.setStatus('En cola',true);const stale=g.actions.stop(g.args);g.setStatus('Pausada');
 await assert.rejects(stale);assert.equal(g.counts().stops,0);
 const h=fixture();h.setStatus('En curso',true);h.setStop(async()=>false);
 await assert.rejects(h.actions.stop(h.args));assert.equal(h.counts().stops,1);
 h.setStop(async()=>undefined);assert.equal((await h.actions.stop(h.args)).requested,true);assert.equal(h.counts().stops,2);
});
test('different valid group cards cannot open concurrent native Execute dialogs',async()=>{
 const f=fixture(),g=fixture();let release,begin;const entered=new Promise(r=>begin=r);
 f.setRun(async()=>{begin();await new Promise(r=>release=r);f.setStatus('En cola',true);return true});
 const actions=createGroupCliActions({groups:{readRoom:r=>(r===f.args.roomId?f:g).deps.groups.readRoom(r),listAgents:()=>[...f.deps.groups.listAgents(),...g.deps.groups.listAgents()]},handoff:{listForRoom:r=>(r===f.args.roomId?f:g).deps.handoff.listForRoom(r)},classic:{get:(k,i)=>f.deps.classic.get(k,i)??g.deps.classic.get(k,i)},available:()=>true,runTask:i=>(i===f.args.taskId?f:g).deps.runTask(i),stopTask:i=>(i===f.args.taskId?f:g).deps.stopTask(i)});
 const first=actions.execute(f.args);await entered;await assert.rejects(actions.execute(g.args));assert.equal(g.counts().runs,0);release();assert.equal((await first).accepted,true);
});test('explicit CLI skill receipt/task/projection must match; direct Run and STOP remain exact',async()=>{
 const meta={id:'a'.repeat(64),name:'fixture-skill',digest:'a'.repeat(64),scope:'cli_explicit'};
 const add=f=>{f.receipt.skillRef=copy(meta);f.task.groupSkillRef=copy(meta);f.projection.skillRef=copy(meta);return f};
 const f=add(fixture());assert.equal((await f.actions.execute(f.args)).accepted,true);assert.equal((await f.actions.stop(f.args)).requested,true);
 for(const mutation of [g=>delete g.receipt.skillRef,g=>delete g.task.groupSkillRef,g=>delete g.projection.skillRef,g=>g.task.groupSkillRef.digest='b'.repeat(64),g=>g.receipt.skillRef.scope='local_only',g=>g.projection.skillRef.name='other',g=>g.task.groupSkillRef.instructions='body']){
  const g=add(fixture());mutation(g);await assert.rejects(g.actions.execute(g.args));assert.equal(g.counts().runs,0);
 }
});
const reasoning={engine:'codex',model:'test-model',effort:'high'};
function configuredCard(){
 const f=fixture(),get=f.deps.classic.get;let record={models:[reasoning.model],modelEfforts:[{model:reasoning.model,source:'codex_model_list',efforts:['low','high'],defaultEffort:'low'}],version:'0.179.0',at:Date.now()};
 for(const o of [f.target,f.agent,f.receipt,f.projection])o.cliConfig=copy(reasoning);f.task.groupCliConfig=copy(reasoning);
 f.deps.classic.get=(k,...a)=>k==='provider'?record:get(k,...a);f.deps.classic.settings=()=>({minutes:10});
 return {...f,capability:v=>record=v};
}
test('CLI reasoning exact metadata gates execute; STOP still stops matching running task after capability expiry',async()=>{
 const f=configuredCard();assert.equal((await f.actions.execute(f.args)).accepted,true);assert.equal(f.counts().runs,1);
 f.capability({models:[],error:'stale'});assert.equal((await f.actions.stop(f.args)).requested,true);assert.equal(f.counts().stops,1);
 for(const mutate of [x=>delete x.target.cliConfig,x=>x.agent.cliConfig.effort='low',x=>delete x.receipt.cliConfig,x=>x.task.groupCliConfig.effort='low',x=>delete x.projection.cliConfig,x=>x.capability({models:['test-model']})]){
  const g=configuredCard();mutate(g);await assert.rejects(g.actions.execute(g.args));assert.equal(g.counts().runs,0);
 }
});

function multiCards(cards,available){
 const inRoom=id=>cards.find(f=>f.args.roomId===id);
 const byTask=id=>cards.find(f=>f.args.taskId===id);
 return createGroupCliActions({groups:{readRoom:r=>inRoom(r).deps.groups.readRoom(r),listAgents:()=>cards.flatMap(f=>f.deps.groups.listAgents())},handoff:{listForRoom:r=>inRoom(r).deps.handoff.listForRoom(r)},classic:{get:(k,i)=>cards.map(f=>f.deps.classic.get(k,i)).find(v=>v!=null)??null},available,runTask:i=>byTask(i).deps.runTask(i),stopTask:i=>byTask(i).deps.stopTask(i)});
}
test('admission sees only the exact verified card task ID, never a forged or unscoped request',async()=>{
 const f=fixture(),seen=[];
 const actions=multiCards([f],id=>{seen.push(id);return id===f.args.taskId});
 await assert.rejects(actions.execute({...f.args,taskId:uuid()}));assert.deepEqual(seen,[]);
 assert.equal((await actions.execute(f.args)).accepted,true);assert.deepEqual(seen,[f.args.taskId]);assert.equal(f.counts().runs,1);
});
test('second independent task can be admitted after first native consent; same-provider admission denial remains binding',async()=>{
 const f=fixture(),g=fixture({},'agy'),h=fixture(),cards=[f,g,h],seen=[];
 const actions=multiCards(cards,id=>{
  seen.push(id);const c=cards.find(x=>x.args.taskId===id);
  return !!c&&!cards.some(other=>other!==c&&other.task.agent===c.task.agent&&other.task.approved);
 });
 assert.equal((await actions.execute(f.args)).accepted,true);f.setStatus('En curso',true);
 assert.equal((await actions.execute(g.args)).accepted,true);g.setStatus('En curso',true);
 assert.equal(f.task.status,'En curso');assert.equal(g.task.status,'En curso');
 await assert.rejects(actions.execute(h.args));assert.equal(h.counts().runs,0);assert.deepEqual(seen,[f.args.taskId,g.args.taskId,h.args.taskId]);
 assert.equal((await actions.stop(g.args)).taskId,g.args.taskId);assert.equal(g.counts().stops,1);assert.equal(f.counts().stops,0);assert.equal(h.counts().stops,0);
 assert.equal((await actions.stop(f.args)).taskId,f.args.taskId);assert.equal(f.counts().stops,1);assert.equal(g.counts().stops,1);
});
