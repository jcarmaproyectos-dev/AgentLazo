'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomUUID}=require('node:crypto');
const {createGroupsStore}=require('../core/groups-store.cjs');
const ws=randomUUID(),digest='a'.repeat(64),contextDigest='b'.repeat(64);
function fixture(t){
 const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'agentlazo-groups-'));
 const root=path.join(base,'groups');t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const open=()=>createGroupsStore({root,workspaceExists:id=>id===ws});
 return {root,base,open,store:open()};
}
const local={alias:'atlas',label:'Atlas',color:'#abcdef',engine:'ollama',model:'qwen3:4b',role:'Code analyst',enabled:true};
const cli={alias:'agy',label:'Antigravity',color:'#334155',engine:'agy',model:null,role:'Review',enabled:true};
function setup(t,cliOn=true){
 const f=fixture(t),s=f.store,a=s.createAgent(local),b=cliOn?s.createAgent(cli):null;
 const r=s.createRoom({title:'Workspace room',workspaceId:ws,participantIds:b?[a.id,b.id]:[a.id]});
 return {...f,s,a,b,r,input:{roomId:r.id,expectedRevision:r.revision,expectedSeq:0,text:'@atlas hello',digest,contextDigest,recipients:b?[a,b]:[a]}};
}
test('profile and room validation, CAS, persistence, no mutation by returned objects',t=>{
 const {s,a,r,open}=setup(t);
 assert.throws(()=>s.createAgent({...local,alias:'ATLAS'}));assert.throws(()=>s.createAgent({...local,alias:'todos'}));
 assert.throws(()=>s.createAgent({...local,token:'secret'}));assert.throws(()=>s.createRoom({title:'x',workspaceId:randomUUID(),participantIds:[a.id]}));
 assert.throws(()=>s.createRoom({title:'x',workspaceId:ws,participantIds:[a.id,a.id]}));
 const next=s.updateAgent(a.id,a.revision,{label:'New'});assert.equal(next.revision,2);
 assert.throws(()=>s.updateAgent(a.id,a.revision,{label:'Stale'}));
 next.label='Mutated';assert.equal(open().listAgents().find(x=>x.id===a.id).label,'New');
 assert.equal(open().readRoom(r.id).seq,0);
});
test('atomic admission pins exact targets and CLI pending does not dispatch, digest CAS',t=>{
 const {s,a,b,r,input,open}=setup(t);const turn=s.commitTurn(input);
 assert.equal(turn.state,'queued');assert.deepEqual(turn.targets.map(x=>[x.agentId,x.state]),[[a.id,'queued'],[b.id,'cli_pending']]);
 const state=open().readRoom(r.id);assert.equal(state.messages.length,1);assert.equal(state.messages[0].author.kind,'user');assert.equal(state.seq,1);
 assert.throws(()=>s.commitTurn(input));assert.throws(()=>s.commitTurn({...input,expectedSeq:1}));
 assert.throws(()=>s.commitTurn({...input,digest:'c'.repeat(64),expectedSeq:1,recipients:[{...a,label:'Forged'}]}));
});
test('strict transition and terminal evidence, provenance, CLI pending remains partial',t=>{
 const {s,a,b,input,r,open}=setup(t);const turn=s.commitTurn(input);
 assert.throws(()=>s.recordTarget(turn.id,a.id,{state:'succeeded',text:'not real',metrics:{verified:true,done:true,doneReason:'stop'}}));
 s.recordTarget(turn.id,a.id,{state:'running'});
 assert.throws(()=>s.recordTarget(turn.id,a.id,{state:'succeeded',text:'not real'}));
 assert.throws(()=>s.recordTarget(turn.id,a.id,{state:'succeeded',text:'bad',metrics:{verified:false,done:true,doneReason:'stop'}}));
 const end=s.recordTarget(turn.id,a.id,{state:'succeeded',text:'Done',metrics:{verified:true,done:true,doneReason:'stop',eval_count:10}});
 assert.equal(end.state,'partial');const latest=open().readRoom(r.id);assert.equal(latest.messages.length,2);
 assert.deepEqual(latest.messages[1].author,{kind:'agent',id:a.id,alias:a.alias,label:a.label});assert.equal(latest.messages[1].model,a.model);
 assert.throws(()=>s.recordTarget(turn.id,a.id,{state:'failed'}));assert.throws(()=>s.recordTarget(turn.id,b.id,{state:'running'}));
});
test('cancel requested cannot succeed, recovery interrupted queued/running and no rerun',t=>{
 const {s,a,input,open}=setup(t,false);const turn=s.commitTurn(input);s.recordTarget(turn.id,a.id,{state:'running'});
 s.recordTarget(turn.id,a.id,{state:'cancel_requested'});assert.throws(()=>s.recordTarget(turn.id,a.id,{state:'succeeded',text:'late',metrics:{verified:true,done:true,doneReason:'stop'}}));
 const reopened=open();reopened.recoverInterrupted();const saved=reopened.getTurn(turn.id);assert.equal(saved.state,'interrupted');assert.equal(saved.targets[0].state,'interrupted');
 assert.throws(()=>reopened.recordTarget(turn.id,a.id,{state:'running'}));reopened.recoverInterrupted();assert.deepEqual(reopened.getTurn(turn.id),saved);
});
test('revisions and member snapshots stale fail closed, no extra messages',t=>{
 const {s,a,input,r}=setup(t,false);s.updateAgent(a.id,a.revision,{model:'gemma3:4b'});assert.throws(()=>s.commitTurn(input));assert.equal(s.readRoom(r.id).messages.length,0);
 const fresh=s.listAgents()[0];assert.throws(()=>s.commitTurn({...input,recipients:[fresh,fresh]}));
});
test('partial result labeled, bounded data and generic errors',t=>{
 const {s,a,r,input}=setup(t,false),turn=s.commitTurn(input);s.recordTarget(turn.id,a.id,{state:'running'});
 assert.throws(()=>s.recordTarget(turn.id,a.id,{state:'partial',text:'X'.repeat(17000)}));
 assert.throws(()=>s.recordTarget(turn.id,a.id,{state:'partial',text:'unknown',metrics:{apiKey:'private'}}));
 const end=s.recordTarget(turn.id,a.id,{state:'partial',text:'incomplete',reason:'length'});assert.equal(end.state,'partial');assert.equal(s.readRoom(r.id).messages.at(-1).state,'partial');
});
test('root replacement and corrupt snapshot fail without accepting alternate data',t=>{
 const {store,root,base,open}=fixture(t);store.createAgent(local);
 const original=path.join(base,'original');fs.renameSync(root,original);fs.mkdirSync(root);
 assert.throws(()=>store.listAgents(),e=>!e.message.includes(base));fs.renameSync(root,path.join(base,'empty'));fs.renameSync(original,root);
 const file=fs.readdirSync(root).find(x=>x.endsWith('.json'));assert.ok(file);fs.writeFileSync(path.join(root,file),'{"tampered":true}');
 assert.throws(()=>open(),e=>!e.message.includes(base));assert.throws(()=>store.listAgents(),e=>!e.message.includes(base));
});
test('profiles cap and singleton model types',t=>{
 const {store:s}=fixture(t);assert.throws(()=>s.createAgent({...local,model:null}));assert.throws(()=>s.createAgent({...local,alias:'abc',color:'url(http://x)'}));
 for(let i=0;i<32;i++)s.createAgent({...local,alias:'agent'+i});
 assert.throws(()=>s.createAgent({...local,alias:'overflow'}));assert.equal(s.listAgents().length,32);
});


test('atomic failed replace retains previous committed snapshot',t=>{
 const {s,a,r,input,open}=setup(t,false);const rename=fs.renameSync;
 fs.renameSync=function(from,to){if(path.basename(to)==='groups-v1.json')throw Object.assign(new Error('simulated-write-failure'),{code:'EIO'});return rename.call(this,from,to)};
 try{assert.throws(()=>s.commitTurn(input));}finally{fs.renameSync=rename;}
 assert.equal(open().readRoom(r.id).seq,0);assert.equal(s.commitTurn(input).targets[0].agentId,a.id);
});
test('linked snapshot metadata and swapped descriptor fail closed',t=>{
 const {store:s,root}=fixture(t);s.createAgent(local);const file=path.join(root,'groups-v1.json'),st=fs.lstatSync,open=fs.openSync;
 fs.lstatSync=function(p,...args){const x=st.call(this,p,...args);if(p===file)x.nlink=2n;return x};
 try{assert.throws(()=>s.listAgents());}finally{fs.lstatSync=st;}
 fs.openSync=function(p,...args){if(p===file){fs.renameSync(file,file+'.old');fs.copyFileSync(file+'.old',file);}return open.call(this,p,...args)};
 try{assert.throws(()=>s.listAgents());}finally{fs.openSync=open;}
});
test('queued crash recovered without dispatch and CLI-only remains pending',t=>{
 const {s,b,input,r,open}=setup(t,true);const cliTurn=s.commitTurn({...input,recipients:[b]});assert.equal(cliTurn.state,'partial');
 const newer=s.commitTurn({...input,expectedSeq:1,recipients:[input.recipients[0]],digest:'d'.repeat(64)});const o=open();assert.equal(o.recoverInterrupted(),1);assert.equal(o.getTurn(newer.id).state,'interrupted');assert.equal(o.getTurn(cliTurn.id).targets[0].state,'cli_pending');assert.equal(o.readRoom(r.id).messages.length,2);
});
test('optional local-only pinned skill metadata is persisted without instructions or altering original user text',t=>{
 const {s,a,b,r,input,open}=setup(t);
 const skillRef={id:'c'.repeat(64),name:'review-notes',digest:'c'.repeat(64),scope:'local_only'};
 const turn=s.commitTurn({...input,skillRef});assert.deepEqual(turn.skillRef,skillRef);
 const snap=open().readRoom(r.id);assert.deepEqual(snap.turns[0].skillRef,skillRef);assert.equal(snap.messages[0].text,input.text);
 assert.equal(JSON.stringify(snap).includes('instructions'),false);
});
test('skill metadata rejects body, scope, hash/name mismatch and CLI-only recipients',t=>{
 const {s,b,input}=setup(t),skillRef={id:'c'.repeat(64),name:'review-notes',digest:'c'.repeat(64),scope:'local_only'};
 for(const v of [{...skillRef,instructions:'UNTRUSTED_BODY'},{...skillRef,scope:'all'},{...skillRef,digest:'d'.repeat(64)},{...skillRef,name:'Bad Name'},null])
  assert.throws(()=>s.commitTurn({...input,skillRef:v}));
 assert.throws(()=>s.commitTurn({...input,recipients:[b],skillRef}));assert.equal(s.readRoom(input.roomId).messages.length,0);
 const old=s.commitTurn(input);assert.equal(Object.hasOwn(old,'skillRef'),false);
});

test('optional readTools consent is pinned to one local target; terminal receipt metadata only',t=>{
 const {s,a,b,input,open}=setup(t);
 const turn=s.commitTurn({...input,toolAgentId:a.id});
 assert.equal(turn.targets[0].readTools,true);assert.equal('readTools' in turn.targets[1],false);
 const receipt=[{tool:'read_file',ok:true,call:1,bytes:40}];
 assert.throws(()=>s.recordTarget(turn.id,a.id,{state:'running',toolReceipts:receipt}));
 s.recordTarget(turn.id,a.id,{state:'running'});
 s.recordTarget(turn.id,a.id,{state:'succeeded',text:'Fixture result',metrics:{verified:true,done:true,doneReason:'stop'},toolReceipts:receipt});
 const v=open().getTurn(turn.id);assert.deepEqual(v.targets[0].toolReceipts,receipt);assert.equal(v.targets[1].state,'cli_pending');
 assert.equal(JSON.stringify(v).includes('Fixture result'),false);assert.equal(JSON.stringify(v).includes('path'),false);
});
test('tool consent invalid target, unsupported receipt metadata, non-tool target failure and cancel prefix',t=>{
 const {s,a,b,input}=setup(t);
 for(const toolAgentId of [b.id,randomUUID(),null,'a'])assert.throws(()=>s.commitTurn({...input,toolAgentId}));
 const x=s.commitTurn({...input,toolAgentId:a.id});s.recordTarget(x.id,a.id,{state:'running'});
 for(const bad of [[{tool:'read_file',ok:true,call:1,bytes:20,path:'private'}],[{tool:'read_skill_reference',ok:true,call:1,bytes:20}],[{tool:'read_file',ok:true,call:2,bytes:20}],[{tool:'search_text',ok:true,call:1,bytes:2049}]])
  assert.throws(()=>s.recordTarget(x.id,a.id,{state:'failed',toolReceipts:bad}));
 s.recordTarget(x.id,a.id,{state:'cancel_requested'});s.recordTarget(x.id,a.id,{state:'cancelled',toolReceipts:[{tool:'list_files',ok:false,call:1,bytes:16}]});
 const y=s.commitTurn({...input,expectedSeq:s.readRoom(input.roomId).seq,digest:'d'.repeat(64)});s.recordTarget(y.id,a.id,{state:'running'});
 assert.throws(()=>s.recordTarget(y.id,a.id,{state:'failed',toolReceipts:[]}));
});
test('tool-enabled partial terminal requires length receipt, never stores assistant body',t=>{
 const {s,a,input,open}=setup(t),x=s.commitTurn({...input,toolAgentId:a.id}),metrics={verified:true,done:true,doneReason:'length'},toolReceipts=[{tool:'read_file',ok:true,call:1,bytes:40}];
 s.recordTarget(x.id,a.id,{state:'running'});
 assert.throws(()=>s.recordTarget(x.id,a.id,{state:'partial',reason:'length',text:'raw tool echo',metrics,toolReceipts}));
 assert.throws(()=>s.recordTarget(x.id,a.id,{state:'partial',reason:'length',toolReceipts}));
 s.recordTarget(x.id,a.id,{state:'partial',reason:'length',metrics,toolReceipts});
 const y=open().getTurn(x.id);assert.equal(y.targets[0].state,'partial');assert.equal('responseId' in y.targets[0],false);assert.equal(open().readRoom(input.roomId).messages.length,1);
});
test('local profile settings are optional, exact, bound to model and clearable',t=>{
 const {s,a,b,open}=setup(t);
 const cfg={model:a.model,digest,options:{temperature:0.4,num_ctx:4096,num_predict:512}};
 let updated=s.updateAgent(a.id,a.revision,{localConfig:cfg});
 assert.deepEqual(updated.localConfig,cfg);
 assert.throws(()=>s.updateAgent(updated.id,updated.revision,{model:'gemma3:4b'}));
 assert.throws(()=>s.updateAgent(updated.id,updated.revision,{engine:'agy'}));
 assert.throws(()=>s.updateAgent(b.id,b.revision,{localConfig:cfg}));
 assert.throws(()=>s.updateAgent(updated.id,updated.revision,{localConfig:{...cfg,options:{...cfg.options,apiKey:'unsafe'}}}));
 assert.deepEqual(open().listAgents().find(x=>x.id===a.id).localConfig,cfg);
 updated=s.updateAgent(updated.id,updated.revision,{model:'gemma3:4b',localConfig:null});
 assert.equal(Object.hasOwn(updated,'localConfig'),false);
 const created=s.createAgent({...local,alias:'configured',localConfig:cfg});
 assert.deepEqual(created.localConfig,cfg);
});
test('admission freezes all local effective parameters, rejects missing/CLI/forged options',t=>{
 const {s,a,b,r,input,open}=setup(t);
 const options={temperature:0.2,num_ctx:8192,num_predict:256,keep_alive:0};
 const execution={agentId:a.id,modelDigest:digest,options};
 for(const localExecutions of [[],[execution,execution],[{...execution,agentId:b.id}],[{...execution,options:{...options,keep_alive:300}}],[{...execution,modelDigest:'bad'}]]){
  assert.throws(()=>s.commitTurn({...input,localExecutions}));assert.equal(s.readRoom(r.id).seq,0);
 }
 const turn=s.commitTurn({...input,localExecutions:[execution]});
 assert.deepEqual(turn.targets[0].localExecution,{modelDigest:digest,options});assert.equal(turn.targets[1].localExecution,undefined);
 assert.throws(()=>s.recordTarget(turn.id,a.id,{state:'running',localExecution:{modelDigest:digest,options:{...options,num_predict:128}}}));
 s.recordTarget(turn.id,a.id,{state:'running'});assert.deepEqual(open().getTurn(turn.id).targets[0].localExecution,{modelDigest:digest,options});
});
test('admission independently rejects unconfigured defaults and invented sampling options',t=>{
 const {s,a,input,r}=setup(t,false);
 const options={temperature:0.2,num_ctx:8192,num_predict:256,keep_alive:0};
 for(const changed of [{temperature:0.4},{num_ctx:4096},{num_predict:512},{top_p:0.8},{repeat_penalty:1.2},{think:true},{think:'low'}]){
  assert.throws(()=>s.commitTurn({...input,localExecutions:[{agentId:a.id,modelDigest:digest,options:{...options,...changed}}]}));
  assert.equal(s.readRoom(r.id).seq,0);
 }
 const configured=s.updateAgent(a.id,a.revision,{localConfig:{model:a.model,digest,options:{temperature:0.7,top_p:0.9,think:'auto'}}});
 const expected={...options,temperature:0.7,top_p:0.9};
 for(const changed of [{num_predict:1024},{num_ctx:4096},{repeat_penalty:1.2},{think:false}]){
  assert.throws(()=>s.commitTurn({...input,recipients:[configured],localExecutions:[{agentId:a.id,modelDigest:digest,options:{...expected,...changed}}]}));
 }
 const toolOptions={...expected,num_ctx:16384,num_predict:384};
 const turn=s.commitTurn({...input,recipients:[configured],toolAgentId:a.id,localExecutions:[{agentId:a.id,modelDigest:digest,options:toolOptions}]});
 assert.deepEqual(turn.targets[0].localExecution.options,toolOptions);
});
test('CLI profile effort exact model/engine binding, explicit clearing and immutable pending target',t=>{
 const {s,a,b,input,r,open}=setup(t);
 const cfg={engine:'codex',model:'gpt-test',effort:'high'};
 const updated=s.updateAgent(b.id,b.revision,{engine:'codex',model:'gpt-test',cliConfig:cfg});
 assert.deepEqual(updated.cliConfig,cfg);
 for(const patch of [{model:null},{model:'gpt-other'},{engine:'agy'},{cliConfig:{...cfg,url:'unsafe'}},{cliConfig:{...cfg,effort:'invented'}},{cliConfig:{...cfg,model:'other'}}])assert.throws(()=>s.updateAgent(updated.id,updated.revision,patch));
 assert.throws(()=>s.updateAgent(a.id,a.revision,{cliConfig:cfg}));
 assert.throws(()=>s.createAgent({...cli,alias:'bad',cliConfig:cfg}));
 const turn=s.commitTurn({...input,recipients:[a,updated]});
 assert.deepEqual(turn.targets[1].cliConfig,cfg);assert.equal(turn.targets[0].cliConfig,undefined);assert.equal(turn.targets[1].state,'cli_pending');
 assert.throws(()=>s.recordTarget(turn.id,b.id,{state:'running',cliConfig:{...cfg,effort:'low'}}));
 const cleared=s.updateAgent(updated.id,updated.revision,{model:null,cliConfig:null});assert.equal(Object.hasOwn(cleared,'cliConfig'),false);
 assert.deepEqual(open().getTurn(turn.id).targets[1].cliConfig,cfg);
 assert.throws(()=>s.commitTurn({...input,expectedSeq:1,digest:'c'.repeat(64),recipients:[updated]}));assert.equal(s.readRoom(r.id).seq,1);
});
test('CLI configuration exact on creation and persisted snapshot schema rejects corrupt metadata even with checksum',t=>{
 const {s,b,r,input,root,open}=setup(t);
 const cfg={engine:'agy',model:'gemini-4-neon-high',effort:'high'};
 const a=s.createAgent({...cli,alias:'other-agy',model:cfg.model,cliConfig:cfg});
 assert.deepEqual(a.cliConfig,cfg);
 for(const bad of [{...cfg,effort:'low'},{...cfg,engine:'codex'},null]){
  assert.throws(()=>s.createAgent({...cli,alias:'bad-variant',model:cfg.model,cliConfig:bad}));
 }
 const revised=s.updateAgent(b.id,b.revision,{model:cfg.model,cliConfig:cfg});
 const turn=s.commitTurn({...input,recipients:[revised]});
 const file=path.join(root,'groups-v1.json'),pristine=fs.readFileSync(file,'utf8');
 const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':x!==null&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
 for(const mutation of [
  d=>{d.agents.find(x=>x.id===b.id).cliConfig.effort='arbitrary'},
  d=>{d.rooms[0].turns[0].targets[0].cliConfig.model='forged'},
  d=>{d.rooms[0].turns[0].targets[0].cliConfig.token='forbidden'}
 ]){
  const payload=JSON.parse(pristine);mutation(payload.data);payload.checksum=require('node:crypto').createHash('sha256').update(canonical(payload.data)).digest('hex');
  fs.writeFileSync(file,JSON.stringify(payload));assert.throws(()=>open());
 }
 fs.writeFileSync(file,pristine);assert.deepEqual(open().getTurn(turn.id).targets[0].cliConfig,cfg);
});
test('1:1 direct chat auto-creation, deduplication, label sync, explicit workspace, archive and no delete',t=>{
 const {store:s,open}=fixture(t);
 const a=s.createAgent({...local,alias:'solo'},{createDirect:true});
 const rooms=s.listRooms();
 assert.equal(rooms.length,1);
 const direct=rooms[0];
 assert.equal(direct.kind,'direct');
 assert.equal(direct.directAgentId,a.id);
 assert.equal(direct.workspaceId,null);
 assert.deepEqual(direct.participantIds,[a.id]);
 assert.equal(s.ensureDirectRoom(a.id).id,direct.id);
 assert.equal(s.ensureDirectRoomsForAll(),0);
 assert.equal(s.listRooms().length,1);
 const renamed=s.updateAgent(a.id,a.revision,{label:'Solo Updated'});
 assert.equal(s.readRoom(direct.id).room.title,'Solo Updated');
 assert.throws(()=>s.commitTurn({roomId:direct.id,expectedRevision:s.readRoom(direct.id).room.revision,expectedSeq:0,text:'hi',digest,contextDigest,recipients:[renamed],toolAgentId:renamed.id}));
 assert.throws(()=>s.updateRoom(direct.id,s.readRoom(direct.id).room.revision,{participantIds:[a.id]}));
 assert.throws(()=>s.deleteRoom(direct.id,s.readRoom(direct.id).room.revision));
 const linked=s.updateRoom(direct.id,s.readRoom(direct.id).room.revision,{workspaceId:ws});
 assert.equal(linked.workspaceId,ws);
 const archived=s.updateRoom(direct.id,linked.revision,{archived:true});
 assert.ok(Number.isSafeInteger(archived.archivedAt));
 assert.throws(()=>s.commitTurn({roomId:direct.id,expectedRevision:archived.revision,expectedSeq:0,text:'blocked',digest,contextDigest,recipients:[renamed]}));
 const restored=s.updateRoom(direct.id,archived.revision,{archived:false});
 assert.equal('archivedAt' in restored,false);
 assert.equal(open().readRoom(direct.id).room.workspaceId,ws);
});
test('group rename, add/remove members with memberSince, stale CAS, active turn lock and safe delete',t=>{
 const {s,a,b,r,input,open}=setup(t);
 const c=s.createAgent({...local,alias:'charlie',label:'Charlie'});
 const off=s.createAgent({...local,alias:'offbot',label:'OffBot',enabled:false});
 const turn=s.commitTurn(input);
 assert.throws(()=>s.updateRoom(r.id,r.revision,{title:'Blocked while active'}));
 assert.throws(()=>s.deleteRoom(r.id,r.revision));
 s.recordTarget(turn.id,a.id,{state:'running'});
 s.recordTarget(turn.id,a.id,{state:'succeeded',text:'Done',metrics:{verified:true,done:true,doneReason:'stop'}});
 const renamed=s.updateRoom(r.id,r.revision,{title:'Renamed Group'});
 assert.equal(renamed.title,'Renamed Group');
 assert.throws(()=>s.updateRoom(r.id,r.revision,{title:'Stale'}));
 assert.throws(()=>s.updateRoom(r.id,renamed.revision,{participantIds:[a.id,off.id]}));
 assert.throws(()=>s.updateRoom(r.id,renamed.revision,{participantIds:[a.id,a.id]}));
 const withC=s.updateRoom(r.id,renamed.revision,{participantIds:[b.id,c.id]});
 assert.deepEqual(withC.participantIds,[b.id,c.id]);
 assert.equal(withC.memberSince[c.id],2);
 assert.equal(open().readRoom(r.id).room.memberSince[c.id],2);
 const del=s.deleteRoom(r.id,withC.revision);
 assert.deepEqual(del,{deleted:true,id:r.id});
 assert.equal(open().listRooms().length,0);
 assert.equal(open().listAgents().length,4);
});