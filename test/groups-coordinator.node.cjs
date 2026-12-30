'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {createGroupsCoordinator}=require('../core/groups-coordinator.cjs');
const clone=x=>JSON.parse(JSON.stringify(x));
function fixture(opts={}){
 const agents=[
 {id:'a',revision:1,alias:'local-one',label:'Local 1',color:'#abcdef',engine:'ollama',model:'qwen:8b',role:'assistant',enabled:true},
 {id:'b',revision:1,alias:'local-two',label:'Local 2',color:'#abcdef',engine:'ollama',model:'qwen:8b',role:'assistant',enabled:true},
 {id:'c',revision:1,alias:'codex',label:'Codex',color:'#abcdef',engine:'codex',model:'model-c',role:'planner',enabled:true},
 {id:'d',revision:1,alias:'disabled',label:'Disabled',color:'#abcdef',engine:'ollama',model:'qwen:8b',role:'assistant',enabled:false},
 {id:'e',revision:1,alias:'outside',label:'Outside',color:'#abcdef',engine:'ollama',model:'qwen:8b',role:'assistant',enabled:true}];
 const room={id:'r',revision:1,title:'Room',workspaceId:'w',participantIds:['a','b','c','d'],createdAt:0};
 let seq=1,now=0,pin='p1',digest='a'.repeat(64),available=true;
 const messages=[{id:'m0',seq:1,turnId:'old',author:{kind:'user',label:'Tú'},text:'Earlier message in this room',state:'sent',createdAt:0}],turns=new Map(),posts=[],records=[],confirms=[];
 const store={listAgents(){return clone(agents)},readRoom(r){assert.equal(r,'r');return clone({room,messages,turns:[...turns.values()],seq})},
 commitTurn(x){assert.equal(x.expectedSeq,seq);assert.equal(x.expectedRevision,room.revision);const id=randomUUID();const targets=x.recipients.map(a=>({agentId:a.id,agentRevision:a.revision,alias:a.alias,label:a.label,engine:a.engine,model:a.model,state:a.engine==='ollama'?'queued':'cli_pending',...(x.toolAgentId===a.id?{readTools:true}:{}),...(Object.hasOwn(a,'cliConfig')?{cliConfig:clone(a.cliConfig)}:{}),...(x.localExecutions?.some(e=>e.agentId===a.id)?{localExecution:{modelDigest:x.localExecutions.find(e=>e.agentId===a.id).modelDigest,options:clone(x.localExecutions.find(e=>e.agentId===a.id).options)}}:{})}));const turn={id,roomId:room.id,state:'queued',targets,digest:x.digest,contextDigest:x.contextDigest,createdAt:now,updatedAt:now,userMessageId:'new',...(x.skillRef?{skillRef:clone(x.skillRef)}:{})};turns.set(id,turn);messages.push({seq:++seq,id:'new',author:{kind:'user',label:'Tú'},text:x.text,state:'sent'});return clone(turn)},
 recordTarget(id,a,patch){const t=turns.get(id),v=t.targets.find(v=>v.agentId===a);records.push(clone({id,a,...patch}));Object.assign(v,patch);t.state=patch.state;if(patch.text)messages.push({id:randomUUID(),seq:++seq,turnId:id,author:{kind:'agent',id:a,label:v.label,alias:v.alias},text:patch.text,state:patch.state});return clone(t)},
 getTurn(id){assert.ok(turns.has(id));return clone(turns.get(id));}};
 const good={status:'complete',content:'Response from engine',truncated:false,metrics:{doneReason:'stop',eval_count:8}};
 let hybrid='unknown',native=()=>true,poll=()=>good,localCancel=()=>{},localStart=async raw=>{posts.push(clone(raw));return 'job-'+posts.length};
 const co=createGroupsCoordinator({store,workspaceStore:{workspacePath:()=>'/managed/w'},pinRoot:()=>pin,assertRoot:(root,p)=>{if(p!==pin)throw Error('changed root');return true},
 inspectModel:async name=>({name,digest,size:5000000000,capabilities:['completion']}),
 confirmNative:async p=>{confirms.push(clone(p));return native(p)},localAdapter:{start:raw=>localStart(raw),poll:async id=>({id,...await poll(id)}),cancel:id=>localCancel(id),hybridReady:()=>hybrid==='ready',hybridState:()=>hybrid},
 available:()=>available,clock:()=>now,id:randomUUID,sleep:async ms=>{now+=ms;await new Promise(r=>setImmediate(r));},...opts});
 return {co,agents,room,messages,posts,records,confirms,turns,setNative:v=>native=v,setAvailable:v=>available=v,setDigest:v=>digest=v,setPin:v=>pin=v,setPoll:v=>poll=v,setCancel:v=>localCancel=v,setStart:v=>localStart=v,setHybrid:v=>hybrid=v,tick:n=>now+=n,bumpSeq:()=>seq++};
}
const input=text=>({roomId:'r',text,expectedRoomRevision:1});
async function idle(c){for(let i=0;i<1000&&c.isActive();i++)await new Promise(r=>setImmediate(r));}
test('literal mentions, stable dedup; frozen same-room context and CLI pending; consent serial local queue',async()=>{
 const f=fixture(),p=await f.co.previewTurn(input('@local-two @codex @local-one @local-two Review text'));
 assert.deepEqual(p.recipients.map(a=>a.alias),['local-two','codex','local-one']);
 assert.match(JSON.stringify(p.contextPreview),/Earlier message/);assert.equal(f.posts.length,0);assert.equal(f.confirms.length,0);
 const old=p.digest;p.recipients[0].model='wrong';p.contextPreview[0].text='wrong';
 const turn=await f.co.confirmTurn({previewId:p.previewId,digest:old});await idle(f.co);
 assert.equal(f.posts.length,2);assert.equal(f.posts[0].agent.alias,'local-two');assert.equal(f.posts[1].agent.alias,'local-one');
 assert.equal(f.posts[0].expectedDigest,'a'.repeat(64));assert.deepEqual(f.posts[0].messages,f.posts[1].messages);
 assert.doesNotMatch(JSON.stringify(f.posts),/Response from engine|wrong/);
 assert.equal(f.confirms[0].recipients[0].model,'qwen:8b');const t=await f.co.poll(turn.turnId);
 assert.equal(t.active,false);assert.deepEqual(t.targets.map(a=>a.state),['succeeded','cli_pending','succeeded']);
 await assert.rejects(f.co.confirmTurn({previewId:p.previewId,digest:old}));
});
test('mentions within email/url/code are not targets; unknown, outside, disabled or implicit fails',async()=>{
 const f=fixture();
 for(const text of ['hello','x@local-one.io only','https://example.test/@local-one','\x60@local-one\x60 only','@outside hello','@disabled hello','@unknown hi','@local-one @unknown','@local-oneé hi'])
  await assert.rejects(f.co.previewTurn(input(text)));
 const p=await f.co.previewTurn(input('email x@local-two.io \x60@outside\x60 @local-one hi'));
 assert.deepEqual(p.recipients.map(a=>a.alias),['local-one']);
 const all=await f.co.previewTurn(input('@todos hi'));assert.deepEqual(all.recipients.map(a=>a.alias),['local-one','local-two','codex']); // disabled member skipped only for broadcast
});
test('preview TTL, digest, one-use native denial, room/agent/model/root/availability mutation',async()=>{
 for(const mode of ['expiry','digest','deny','room','agent','model','pin','seq','availability']){
  const f=fixture(),p=await f.co.previewTurn(input('@local-one hi'));
  const arg={previewId:p.previewId,digest:p.digest};
  if(mode==='expiry')f.tick(120001);
  if(mode==='digest')arg.digest='0'.repeat(64);
  if(mode==='deny')f.setNative(()=>false);
  if(mode==='room')f.setNative(()=>{f.room.revision++;return true});
  if(mode==='agent')f.setNative(()=>{f.agents[0].revision++;return true});
  if(mode==='model')f.setNative(()=>{f.setDigest('b'.repeat(64));return true});
  if(mode==='pin')f.setNative(()=>{f.setPin('changed');return true});
  if(mode==='seq')f.setNative(()=>{f.bumpSeq();return true});
  if(mode==='availability')f.setNative(()=>{f.setAvailable(false);return true});
  await assert.rejects(f.co.confirmTurn(arg));assert.equal(f.turns.size,0);assert.equal(f.posts.length,0);assert.equal(f.co.isActive(),false);
  await assert.rejects(f.co.confirmTurn({previewId:p.previewId,digest:p.digest}));
 }
});
test('partial terminal distinct from success; invalid terminal rejects remaining target without retry',async()=>{
 let polls=0;const f=fixture();f.setPoll(()=>++polls===1?{status:'complete',content:'Partial',truncated:true,metrics:{doneReason:'length'}}:{status:'complete',content:'not verified',metrics:{}});
 const p=await f.co.previewTurn(input('@local-one @local-two hi')),x=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});await idle(f.co);
 const t=await f.co.poll(x.turnId);assert.deepEqual(t.targets.map(x=>x.state),['partial','failed']);assert.equal(f.posts.length,2);assert.equal(f.records.some(x=>x.text==='not verified'),false);
});
test('STOP cancels active known job, never starts second, waits terminal; lost job remains guarded',async()=>{
 const f=fixture();let sent=false;f.setPoll(()=>sent?{status:'cancelled'}:{status:'running'});f.setCancel(()=>{sent=true});
 const p=await f.co.previewTurn(input('@local-one @local-two hi')),t=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});
 while(!f.posts.length)await new Promise(r=>setImmediate(r));
 await f.co.cancelTurn(t.turnId);await idle(f.co);const final=await f.co.poll(t.turnId);
 assert.equal(sent,true);assert.equal(f.posts.length,1);assert.deepEqual(final.targets.map(x=>x.state),['cancelled','cancelled']);assert.equal(final.active,false);
 const g=fixture();g.setPoll(()=>{throw Error('unknown state')});
 const q=await g.co.previewTurn(input('@local-one @local-two hi')),u=await g.co.confirmTurn({previewId:q.previewId,digest:q.digest});
 await idle(g.co);const stuck=await g.co.poll(u.turnId);assert.equal(stuck.active,true);assert.equal(g.posts.length,1);
 await assert.rejects(g.co.previewTurn(input('@local-one hi')));
});

test('all enabled members expand in room order, max 4, comma aliases and URL masking',async()=>{
 const f=fixture();f.room.participantIds=['b','a','c','d'];
 const p=await f.co.previewTurn(input('@todos @local-one'));assert.deepEqual(p.recipients.map(a=>a.alias),['local-two','local-one','codex']);
 const q=await f.co.previewTurn(input('@local-one,@local-two https://site.test/a?,@outside'));
 assert.deepEqual(q.recipients.map(a=>a.alias),['local-one','local-two']);
 f.agents[3].enabled=true;f.room.participantIds.push('e');
 await assert.rejects(f.co.previewTurn(input('@todos hi')));
});
test('bounded context only recent same-room messages; copied preview cannot alter future posts',async()=>{
 const f=fixture();f.messages[0].text='x'.repeat(16000);
 const p=await f.co.previewTurn(input('@local-one hi'));
 assert.ok(Buffer.byteLength(JSON.stringify(p.contextPreview))<=8192);
 assert.equal(p.contextPreview.length,0);assert.equal(p.localExecutions,1);
});
test('STOP during consent and failed first target reject any later work',async()=>{
 let respond,entered;const seen=new Promise(r=>entered=r);
 const f=fixture();f.setNative(()=>{entered();return new Promise(r=>respond=r)});
 const p=await f.co.previewTurn(input('@local-one hi')),pending=f.co.confirmTurn({previewId:p.previewId,digest:p.digest});
 await seen;assert.equal(f.co.isActive(),true);assert.equal(f.co.cancelPreview(p.previewId),true);respond(true);
 await assert.rejects(pending);assert.equal(f.posts.length,0);assert.equal(f.turns.size,0);
 const g=fixture();g.setPoll(()=>({status:'error'}));
 const q=await g.co.previewTurn(input('@local-one @local-two hi')),x=await g.co.confirmTurn({previewId:q.previewId,digest:q.digest});
 await idle(g.co);const t=await g.co.poll(x.turnId);assert.deepEqual(t.targets.map(a=>a.state),['failed','rejected']);assert.equal(g.posts.length,1);
});
test('late start after STOP never releases lease early; cancels once ID becomes known',async()=>{
 let resolve,begin;const started=new Promise(r=>begin=r);
 const f=fixture();f.setStart(()=>{begin();return new Promise(r=>resolve=r)});
 let cancel=0;f.setCancel(()=>{cancel++});f.setPoll(()=>({status:cancel?'cancelled':'running'}));
 const p=await f.co.previewTurn(input('@local-one @local-two hi')),x=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});
 await started;await f.co.cancelTurn(x.turnId);
 for(let i=0;i<100&&!f.records.some(r=>r.state==='interrupted');i++)await new Promise(r=>setImmediate(r));
 assert.equal(f.co.isActive(),true);assert.equal(f.records.some(r=>r.state==='interrupted'),true);
 resolve('late-job');await idle(f.co);
 const t=await f.co.poll(x.turnId);assert.equal(cancel,1);assert.equal(t.active,false);assert.deepEqual(t.targets.map(a=>a.state),['interrupted','cancelled']);
});
test('actual group store fixture verifies authored receipt and CLI pending without any real engine',async t=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
 const {createGroupsStore}=require('../core/groups-store.cjs');
 const {pinWorkspaceRoot,assertWorkspaceRoot}=require('../core/local-tools.cjs');
 const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'group-coordinator-test-'));
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const root=path.join(base,'workspace');fs.mkdirSync(root);const wid=randomUUID();
 const store=createGroupsStore({root:path.join(base,'groups'),workspaceExists:id=>id===wid});
 const a=store.createAgent({alias:'atlas',label:'Atlas',engine:'ollama',model:'qwen:8b'}),b=store.createAgent({alias:'agy',label:'Agy',engine:'agy',model:null});
 const room=store.createRoom({title:'Fixture',workspaceId:wid,participantIds:[a.id,b.id]});
 const localAdapter={start:async raw=>{assert.equal(raw.expectedDigest,'c'.repeat(64));assert.equal(raw.agent.alias,'atlas');return 'fixture-id'},poll:async id=>({id,status:'complete',content:'I am not really Agy',truncated:false,metrics:{doneReason:'stop',eval_count:7}}),cancel:async()=>{}};
 const co=createGroupsCoordinator({store,workspaceStore:{workspacePath:()=>root},pinRoot:pinWorkspaceRoot,assertRoot:assertWorkspaceRoot,inspectModel:async name=>({name,digest:'c'.repeat(64),size:5*1024*1024,capabilities:['completion']}),confirmNative:async()=>true,localAdapter,available:()=>true,sleep:async()=>new Promise(r=>setImmediate(r))});
 const p=await co.previewTurn({roomId:room.id,text:'@todos review',expectedRoomRevision:room.revision}),x=await co.confirmTurn({previewId:p.previewId,digest:p.digest});
 await idle(co);const r=store.readRoom(room.id),receipt=await co.poll(x.turnId);
 assert.deepEqual(receipt.targets.map(a=>a.state),['succeeded','cli_pending']);assert.equal(r.messages[1].author.id,a.id);assert.equal(r.messages[1].author.label,'Atlas');assert.equal(r.messages[1].text,'I am not really Agy');
});

test('pending model preflight is bounded and cannot start late after target deadline',async()=>{
 let n=0,release,begin;const entered=new Promise(r=>begin=r);
 const f=fixture({inspectModel:async name=>{n++;if(n===4){begin();await new Promise(r=>release=r);}return{name,digest:'a'.repeat(64),size:5*1024*1024,capabilities:['completion']}}});
 const p=await f.co.previewTurn(input('@local-one hi')),t=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});
 await entered;f.tick(120001);await idle(f.co);
 const final=await f.co.poll(t.turnId);assert.equal(final.active,false);assert.equal(final.targets[0].state,'rejected');assert.equal(final.targets[0].reason,'timeout');assert.equal(f.posts.length,0);
 release();await new Promise(r=>setImmediate(r));assert.equal(f.posts.length,0);
});
test('indented/fenced code mentions are ignored; mismatched engine job identity cannot be marked successful',async()=>{
 const f=fixture();
 await assert.rejects(f.co.previewTurn(input('    @local-one code')));
 const p=await f.co.previewTurn(input('@local-one hi'));
 f.setPoll(()=>({id:'another-job',status:'complete',content:'Wrong job',truncated:false,metrics:{doneReason:'stop'}}));
 const t=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});await idle(f.co);
 const result=await f.co.poll(t.turnId);assert.notEqual(result.targets[0].state,'succeeded');assert.equal(f.records.some(r=>r.text==='Wrong job'),false);
});

test('synchronous active ownership rejects wrong turn IDs and becomes false after terminal',async()=>{
 const f=fixture();let stop=false;f.setPoll(()=>stop?{status:'cancelled'}:{status:'running'});f.setCancel(()=>{stop=true});
 assert.equal(f.co.ownsActiveTurn('other'),false);
 const p=await f.co.previewTurn(input('@local-one hi')),x=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});
 assert.equal(f.co.ownsActiveTurn(x.turnId),true);assert.equal(f.co.ownsActiveTurn('wrong-turn'),false);assert.equal(f.co.ownsActiveTurn(null),false);
 while(!f.posts.length)await new Promise(r=>setImmediate(r));
 await f.co.cancelTurn(x.turnId);await idle(f.co);
 assert.equal(f.co.ownsActiveTurn(x.turnId),false);
});

test('late adapter start receives a deadline predicate which becomes false before it may POST',async()=>{
 let resolve,begin,allow;const entered=new Promise(r=>begin=r);
 const f=fixture();f.setStart(raw=>{allow=raw.isAllowed;begin();return new Promise(r=>resolve=r)});
 let cancel=0;f.setCancel(()=>cancel++);f.setPoll(()=>({status:cancel?'cancelled':'running'}));
 const p=await f.co.previewTurn(input('@local-one hi')),t=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});
 await entered;assert.equal(typeof allow,'function');assert.equal(allow(),true);
 f.tick(120001);assert.equal(allow(),false);
 for(let i=0;i<100&&!f.records.some(r=>r.state==='interrupted');i++)await new Promise(r=>setImmediate(r));
 assert.equal(f.co.isActive(),true);assert.equal(allow(),false);
 resolve('late-job');await idle(f.co);assert.equal(cancel,1);assert.equal((await f.co.poll(t.turnId)).active,false);assert.equal(allow(),false);
});

const skillId='c'.repeat(64),skillBody='PRIVATE_SYNTHETIC_SKILL_BODY: review the sample.';
function skillFixture(){
 let assigned=true,integrity='verified';
 const skill={id:skillId,name:'review-notes',digest:skillId,instructions:skillBody,risk:{executable:false,tools:false,blockedNative:false}};
 const workspaceStore={workspacePath:()=>'/managed/w',listWorkspaces:()=>[{id:'w',skills:assigned?[{id:skillId,digest:skillId,name:'review-notes',integrity}]:[]}],read:id=>{assert.equal(id,skillId);return clone(skill)}};
 const f=fixture({workspaceStore});return {...f,skill,setAssigned:v=>assigned=v,setIntegrity:v=>integrity=v};
}
test('assigned text-only skill previews exact local-only reference, injects only local current user message, stores metadata',async()=>{
 const f=skillFixture(),p=await f.co.previewTurn({...input('@todos review'),skillId});
 assert.deepEqual(p.skillReference,{id:skillId,name:'review-notes',digest:skillId,instructions:skillBody,scope:'local_only'});
 p.skillReference.instructions='mutated preview';
 const r=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});await idle(f.co);
 const t=await f.co.poll(r.turnId);assert.deepEqual(t.skillRef,{id:skillId,name:'review-notes',digest:skillId,scope:'local_only'});
 assert.equal(JSON.stringify(t).includes(skillBody),false);assert.equal(JSON.stringify(f.messages).includes(skillBody),false);
 assert.equal(f.posts.length,2);assert.equal(f.confirms[0].skillReference.instructions,skillBody);
 for(const post of f.posts){assert.equal(post.agent.engine,'ollama');assert.match(post.messages.at(-1).content,/PRIVATE_SYNTHETIC_SKILL_BODY/);assert.match(post.messages.at(-1).content,/no confiable/);assert.doesNotMatch(post.messages[0].content,/PRIVATE_SYNTHETIC_SKILL_BODY|mutated preview/);}
 assert.deepEqual(t.targets.map(a=>a.state),['succeeded','succeeded','cli_pending']);
 const next=await f.co.previewTurn(input('@local-one next'));
 assert.equal('skillReference' in next,false);assert.equal(JSON.stringify(next.contextPreview).includes(skillBody),false);
});
test('skill selection rejects CLI-only, unassigned, changed integrity, unsafe, mismatched and oversized',async()=>{
 const f=skillFixture();
 await assert.rejects(f.co.previewTurn({...input('@codex hi'),skillId}));
 await assert.rejects(f.co.previewTurn({...input('@local-one hi'),skillId:'invalid'}));
 for(const mode of ['unassigned','changed','blocked','digest','name','empty','oversize']){
  const g=skillFixture();
  if(mode==='unassigned')g.setAssigned(false);
  if(mode==='changed')g.setIntegrity('changed_or_missing');
  if(mode==='blocked')g.skill.risk.blockedNative=true;
  if(mode==='digest')g.skill.digest='d'.repeat(64);
  if(mode==='name')g.skill.name='other-name';
  if(mode==='empty')g.skill.instructions='   ';
  if(mode==='oversize')g.skill.instructions='x'.repeat(4097);
  await assert.rejects(g.co.previewTurn({...input('@local-one hi'),skillId}));assert.equal(g.posts.length,0);assert.equal(g.confirms.length,0);
 }
});
test('skill changed during consent, before second local, or final adapter check rejects before new POST',async()=>{
 const f=skillFixture(),p=await f.co.previewTurn({...input('@local-one hi'),skillId});f.setNative(()=>{f.skill.instructions='new bytes';return true});
 await assert.rejects(f.co.confirmTurn({previewId:p.previewId,digest:p.digest}));assert.equal(f.turns.size,0);assert.equal(f.posts.length,0);
 const g=skillFixture();let polls=0;g.setPoll(()=>{if(++polls===1)g.setIntegrity('changed_or_missing');return {status:'complete',content:'Done',truncated:false,metrics:{doneReason:'stop'}}});
 const q=await g.co.previewTurn({...input('@local-one @local-two hi'),skillId}),x=await g.co.confirmTurn({previewId:q.previewId,digest:q.digest});await idle(g.co);
 assert.equal(g.posts.length,1);const t=await g.co.poll(x.turnId);assert.deepEqual(t.targets.map(a=>a.state),['succeeded','rejected']);assert.equal(t.targets[1].reason,'skill_changed');
 const h=skillFixture();let checked=0;h.setStart(async raw=>{assert.equal(raw.checkReference(),true);h.setIntegrity('changed_or_missing');checked++;raw.checkReference();throw Error('must not proceed')});
 const z=await h.co.previewTurn({...input('@local-one hi'),skillId}),y=await h.co.confirmTurn({previewId:z.previewId,digest:z.digest});await idle(h.co);
 assert.equal(checked,1);assert.equal(h.posts.length,0);assert.notEqual((await h.co.poll(y.turnId)).targets[0].state,'succeeded');
});
test('exact composed message budget rejects before consent, UTF-8 16KiB not silent truncation',async()=>{
 const f=skillFixture();f.messages[0].text='x'.repeat(7500);f.skill.instructions='y'.repeat(4096);
 const text='@local-one '+'😀'.repeat(1900);
 await assert.rejects(f.co.previewTurn({...input(text),skillId}));assert.equal(f.posts.length,0);assert.equal(f.confirms.length,0);
});

test('actual assigned skill workspace and history fixture verifies bytes, no raw body in history, real edited copy rejected',async t=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
 const {createGroupsStore}=require('../core/groups-store.cjs'),{createSkillStore}=require('../core/skills-store.cjs');
 const {pinWorkspaceRoot,assertWorkspaceRoot}=require('../core/local-tools.cjs'),{builtinBundles}=require('../core/skills-integration.cjs');
 const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'group-skill-fixture-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const workspaceStore=createSkillStore(path.join(base,'skills'));
 const preview=workspaceStore.previewBundle(builtinBundles().find(b=>b.source.folder==='plan-de-trabajo')),skill=workspaceStore.install(preview.previewId,preview.digest);
 const ws=workspaceStore.createWorkspace('Group fixture');workspaceStore.assign(ws.id,skill.id);
 const store=createGroupsStore({root:path.join(base,'groups'),workspaceExists:id=>id===ws.id});
 const agent=store.createAgent({alias:'atlas',label:'Atlas',engine:'ollama',model:'qwen:8b'}),room=store.createRoom({title:'Fixture',workspaceId:ws.id,participantIds:[agent.id]});
 let calls=0;
 const co=createGroupsCoordinator({store,workspaceStore,pinRoot:pinWorkspaceRoot,assertRoot:assertWorkspaceRoot,inspectModel:async name=>({name,digest:'c'.repeat(64),size:5*1024*1024,capabilities:['completion']}),confirmNative:async()=>true,
 localAdapter:{start:async raw=>{assert.equal(raw.checkReference(),true);assert.match(raw.messages.at(-1).content,/Plan de trabajo/);calls++;return 'job-'+calls},poll:async id=>({id,status:'complete',content:'Fixture reply',truncated:false,metrics:{doneReason:'stop'}}),cancel:async()=>{}},available:()=>true});
 const raw={roomId:room.id,text:'@atlas plan',expectedRoomRevision:room.revision,skillId:skill.id};
 const p=await co.previewTurn(raw),x=await co.confirmTurn({previewId:p.previewId,digest:p.digest});
 // Real FS guard checks can take > a few event turns.
 for(let i=0;i<1000&&co.isActive();i++)await new Promise(r=>setTimeout(r,5));
 assert.equal((await co.poll(x.turnId)).targets[0].state,'succeeded');const history=store.readRoom(room.id);
 assert.deepEqual(history.turns[0].skillRef,{id:skill.id,name:skill.name,digest:skill.digest,scope:'local_only'});
 assert.equal(history.messages[0].text,raw.text);assert.equal(JSON.stringify(history).includes('Resume objetivo y restricciones'),false);
 const q=await co.previewTurn(raw);fs.writeFileSync(path.join(workspaceStore.workspacePath(ws.id),'.agents','skills','plan-de-trabajo','SKILL.md'),'edited by fixture user');
 await assert.rejects(co.confirmTurn({previewId:q.previewId,digest:q.digest}));assert.equal(calls,1);assert.equal(store.readRoom(room.id).turns.length,1);
});

function toolsFixture(t,opts={}){
 const ws={id:'w',name:'Managed fixture',skills:[]};
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os');const {pinWorkspaceRoot,assertWorkspaceRoot}=require('../core/local-tools.cjs');const root=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'group-tools-fixture-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.writeFileSync(path.join(root,'safe.txt'),'SYNTHETIC READ BODY');let pinOK=true;
 const f=fixture({workspaceStore:{workspacePath:()=>root,listWorkspaces:()=>[clone(ws)]},pinRoot:pinWorkspaceRoot,assertRoot:(r,p)=>pinOK&&assertWorkspaceRoot(r,p),inspectModel:async name=>({name,digest:'a'.repeat(64),size:5000000000,capabilities:['completion','tools']}),...opts});
 return {...f,ws,setPin:()=>pinOK=false};
}
test('explicit one local tool target preview and receipts, sibling and CLI no tool session, no raw tool data',async ctx=>{
 const f=toolsFixture(ctx),receipts=[];
 const p=await f.co.previewTurn({...input('@todos hi'),toolAgentId:'a'});
 assert.deepEqual(p.toolScope,{agentId:'a',workspaceId:'w',workspaceName:'Managed fixture',toolNames:['list_files','read_file','search_text'],maxCalls:6,maxBytes:12288});
 let starts=0;f.setStart(async raw=>{starts++;if(raw.agent.id==='a'){assert.equal(raw.checkReference(),true);assert.deepEqual(raw.toolSession.definitions.map(x=>x.function.name),p.toolScope.toolNames);assert.match(raw.messages[0].content,/lectura/i);const observed=raw.toolSession.execute('read_file',{path:'safe.txt'});assert.equal(observed.result.ok,true);assert.match(JSON.stringify(observed.result),/SYNTHETIC READ BODY/);receipts.push(observed.receipt);}else{assert.equal(raw.toolSession,undefined);assert.doesNotMatch(raw.messages[0].content,/herramientas de lectura/i);}return 'job-'+starts});
 f.setPoll(()=>({status:'complete',content:'Fixture reply',metrics:{doneReason:'stop'},truncated:false,...(starts===1?{toolEvents:receipts}:{})}));
 const x=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});await idle(f.co);const t=await f.co.poll(x.turnId);
 assert.equal(t.targets[0].readTools,true);assert.deepEqual(t.targets[0].toolReceipts,receipts);assert.equal('readTools' in t.targets[1],false);assert.equal('toolReceipts' in t.targets[1],false);assert.equal(t.targets[2].state,'cli_pending');assert.equal(starts,2);assert.doesNotMatch(JSON.stringify(t),/SYNTHETIC READ BODY|safe.txt/);
});
test('tool selection only mentioned enabled capable local target; stale workspace name or root denies consent',async ctx=>{
 const f=toolsFixture(ctx);
 for(const a of ['b','c','outside','invalid',null])await assert.rejects(f.co.previewTurn({...input('@local-one @codex hi'),toolAgentId:a}));
 const incapable=toolsFixture(ctx,{inspectModel:async name=>({name,digest:'a'.repeat(64),size:5000000000,capabilities:['completion']})});
 await assert.rejects(incapable.co.previewTurn({...input('@local-one hi'),toolAgentId:'a'}));
 const p=await f.co.previewTurn({...input('@local-one hi'),toolAgentId:'a'});f.setNative(()=>{f.ws.name='Changed workspace';return true;});
 await assert.rejects(f.co.confirmTurn({previewId:p.previewId,digest:p.digest}));assert.equal(f.turns.size,0);
 const g=toolsFixture(ctx),q=await g.co.previewTurn({...input('@local-one hi'),toolAgentId:'a'});g.setNative(()=>{g.setPin('changed');return true;});await assert.rejects(g.co.confirmTurn({previewId:q.previewId,digest:q.digest}));
});
test('tool context reserve rejects before native and unauthorized skill alone never creates session',async ctx=>{
 const f=toolsFixture(ctx);f.messages[0].text='x'.repeat(7900);
 await assert.rejects(f.co.previewTurn({...input('@local-one '+ 'z'.repeat(3900)),toolAgentId:'a'}));assert.equal(f.confirms.length,0);
 const g=skillFixture();let started=0;g.setStart(async raw=>{assert.equal(raw.toolSession,undefined);started++;return 'job-no-tools'});
 const p=await g.co.previewTurn({...input('@local-one hi'),skillId}),x=await g.co.confirmTurn({previewId:p.previewId,digest:p.digest});await idle(g.co);
 assert.equal(started,1);assert.equal((await g.co.poll(x.turnId)).targets[0].readTools,undefined);
});
test('invalid or shrinking tool receipt prefix interrupts and preserves last safe observed prefix only',async ctx=>{
 const f=toolsFixture(ctx);let polls=0;const good=[{tool:'read_file',ok:true,call:1,bytes:42}];
 f.setPoll(()=>++polls===1?{status:'running',toolEvents:good}:polls===2?{status:'running',toolEvents:[{...good[0],path:'unsafe'}]}:{status:'cancelled',toolEvents:good});
 const p=await f.co.previewTurn({...input('@local-one hi'),toolAgentId:'a'}),x=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});await idle(f.co);
 const t=await f.co.poll(x.turnId);assert.equal(t.targets[0].state,'interrupted');assert.deepEqual(t.targets[0].toolReceipts,good);assert.doesNotMatch(JSON.stringify(t),/unsafe/);
});
test('STOP retains observed safe tool receipt prefix only, never starts sibling',async ctx=>{
 const f=toolsFixture(ctx);const good=[{tool:'search_text',ok:true,call:1,bytes:50}];let stop=false,polled=false;
 f.setPoll(()=>{polled=true;return stop?{status:'cancelled',toolEvents:good}:{status:'running',toolEvents:good}});f.setCancel(()=>{stop=true});
 const p=await f.co.previewTurn({...input('@local-one @local-two hi'),toolAgentId:'a'}),x=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});
 for(let i=0;i<1000&&!polled;i++)await new Promise(r=>setImmediate(r));assert.equal(polled,true);await f.co.cancelTurn(x.turnId);await idle(f.co);
 const t=await f.co.poll(x.turnId);assert.equal(t.targets[0].state,'cancelled');assert.deepEqual(t.targets[0].toolReceipts,good);assert.equal(t.targets[1].state,'cancelled');assert.equal(f.posts.length,1);
});
test('tool length-limited response body discarded from room history, actual receipts remain',async ctx=>{
 const f=toolsFixture(ctx),receipts=[{tool:'read_file',ok:true,call:1,bytes:40}];
 f.setPoll(()=>({status:'complete',content:'UNIQUE_TOOL_PARTIAL_ECHO',truncated:true,metrics:{doneReason:'length',eval_count:3},toolEvents:receipts}));
 const p=await f.co.previewTurn({...input('@local-one hi'),toolAgentId:'a'}),x=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});await idle(f.co);
 const t=await f.co.poll(x.turnId);assert.equal(t.targets[0].state,'partial');assert.equal(t.targets[0].reason,'length');assert.deepEqual(t.targets[0].toolReceipts,receipts);
 assert.equal(t.targets[0].metrics.doneReason,'length');assert.doesNotMatch(JSON.stringify(f.messages),/UNIQUE_TOOL_PARTIAL_ECHO/);assert.doesNotMatch(JSON.stringify(f.records),/UNIQUE_TOOL_PARTIAL_ECHO/);
});test('reference callback revalidates profile and room before further tool read or POST, no new body',async ctx=>{
 const f=toolsFixture(ctx);let attempts=0,reads=0;
 f.setStart(async raw=>{
  assert.equal(raw.checkReference(),true);
  f.agents[0].role='changed after model metadata';f.agents[0].revision++;
  attempts++;raw.checkReference(); // simulates adapter/engine last boundary
  reads++;raw.toolSession.execute('read_file',{path:'safe.txt'});
  return 'must-not-start';
 });
 const p=await f.co.previewTurn({...input('@local-one hi'),toolAgentId:'a'}),x=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});await idle(f.co);
 const t=await f.co.poll(x.turnId);assert.equal(attempts,1);assert.equal(reads,0);assert.notEqual(t.targets[0].state,'succeeded');assert.equal(t.targets[0].toolReceipts,undefined);
});test('combined assigned skill and explicit tool selection persists only both metadata in real temp group store',async t=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
 const {createGroupsStore}=require('../core/groups-store.cjs'),{createSkillStore}=require('../core/skills-store.cjs');
 const {pinWorkspaceRoot,assertWorkspaceRoot}=require('../core/local-tools.cjs'),{builtinBundles}=require('../core/skills-integration.cjs');
 const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'group-combined-fixture-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const workspaceStore=createSkillStore(path.join(base,'skills')),p=workspaceStore.previewBundle(builtinBundles().find(b=>b.source.folder==='plan-de-trabajo')),skill=workspaceStore.install(p.previewId,p.digest);
 const ws=workspaceStore.createWorkspace('Combined fixture');workspaceStore.assign(ws.id,skill.id);fs.writeFileSync(path.join(workspaceStore.workspacePath(ws.id),'safe.txt'),'SYNTHETIC_COMBINED_READ');
 const store=createGroupsStore({root:path.join(base,'groups'),workspaceExists:id=>id===ws.id});
 const agent=store.createAgent({alias:'atlas',label:'Atlas',engine:'ollama',model:'qwen:8b'}),cli=store.createAgent({alias:'agy',label:'Agy',engine:'agy',model:null}),room=store.createRoom({title:'Fixture',workspaceId:ws.id,participantIds:[agent.id,cli.id]});
 let receipt,starts=0;
 const co=createGroupsCoordinator({store,workspaceStore,pinRoot:pinWorkspaceRoot,assertRoot:assertWorkspaceRoot,inspectModel:async name=>({name,digest:'c'.repeat(64),size:5*1024*1024,capabilities:['completion','tools']}),confirmNative:async v=>{assert.equal(v.toolScope.agentId,agent.id);assert.equal(v.skillReference.id,skill.id);return true},
 localAdapter:{start:async raw=>{starts++;assert.equal(raw.checkReference(),true);assert.deepEqual(raw.toolSession.definitions.map(d=>d.function.name),['list_files','read_file','search_text']);assert.match(raw.messages.at(-1).content,/Plan de trabajo/);const actual=raw.toolSession.execute('read_file',{path:'safe.txt'});assert.equal(actual.result.ok,true);receipt=actual.receipt;return 'job'},poll:async id=>({id,status:'complete',content:'Fixture reply',truncated:false,metrics:{doneReason:'stop'},toolEvents:[receipt]}),cancel:async()=>{}},available:()=>true});
 const raw={roomId:room.id,text:'@todos plan',expectedRoomRevision:room.revision,skillId:skill.id,toolAgentId:agent.id},v=await co.previewTurn(raw),x=await co.confirmTurn({previewId:v.previewId,digest:v.digest});
 for(let i=0;i<1000&&co.isActive();i++)await new Promise(r=>setTimeout(r,5));
 assert.equal(starts,1);const saved=store.readRoom(room.id),turn=saved.turns[0];assert.equal(turn.targets[0].state,'succeeded');assert.equal(turn.targets[0].readTools,true);assert.deepEqual(turn.targets[0].toolReceipts,[receipt]);assert.equal(turn.targets[1].state,'cli_pending');assert.equal(turn.skillRef.scope,'local_only');assert.equal(saved.messages[0].text,raw.text);assert.doesNotMatch(JSON.stringify(saved),/SYNTHETIC_COMBINED_READ|Resume objetivo y restricciones|safe\.txt/);
});
test('native local parameters freeze defaults and configured values, CLI receives no settings',async()=>{
 const f=fixture(),cfg={model:'qwen:8b',digest:'a'.repeat(64),options:{temperature:0.7,num_ctx:4096,num_predict:512,top_p:0.8}};
 f.agents[0].localConfig=cfg;
 const p=await f.co.previewTurn(input('@local-one @local-two @codex hi'));
 assert.deepEqual(p.recipients[0].localExecution,{modelDigest:cfg.digest,options:{temperature:0.7,num_ctx:4096,num_predict:512,keep_alive:0,top_p:0.8}});
 assert.deepEqual(p.recipients[1].localExecution,{modelDigest:cfg.digest,options:{temperature:0.2,num_ctx:8192,num_predict:256,keep_alive:0}});
 assert.equal(p.recipients[2].localExecution,undefined);
 const original=clone(p.recipients[0].localExecution);p.recipients[0].localExecution.options.num_predict=1;
 const x=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});await idle(f.co);
 assert.deepEqual(f.posts[0].effectiveLocalOptions,original.options);
 assert.deepEqual(f.confirms[0].recipients[0].localExecution,original);
 assert.deepEqual((await f.co.poll(x.turnId)).targets[0].localExecution,original);
});
test('profile options/model digest/advertised thinking drift fails before any admission',async()=>{
 for(const mode of ['profile','digest','thinking']){
  let values=[false,true];
  const f=fixture({inspectModel:async name=>({name,digest:'a'.repeat(64),size:5000000000,capabilities:['completion','thinking'],thinkingValues:values})});
  f.agents[0].localConfig={model:'qwen:8b',digest:mode==='digest'?'b'.repeat(64):'a'.repeat(64),options:{think:true,num_ctx:4096,num_predict:256}};
  if(mode==='digest'){await assert.rejects(f.co.previewTurn(input('@local-one hi')));continue;}
  const p=await f.co.previewTurn(input('@local-one hi'));
  f.setNative(()=>{if(mode==='profile'){f.agents[0].localConfig.options.think=false;f.agents[0].revision++;}else values=[false];return true;});
  await assert.rejects(f.co.confirmTurn({previewId:p.previewId,digest:p.digest}));assert.equal(f.turns.size,0);assert.equal(f.posts.length,0);
 }
});
test('configured tool recipient overrides context/output only and preserves other valid options',async ctx=>{
 const f=toolsFixture(ctx);f.agents[0].localConfig={model:'qwen:8b',digest:'a'.repeat(64),options:{temperature:0.6,num_ctx:4096,num_predict:1024,top_p:0.9}};
 const p=await f.co.previewTurn({...input('@local-one hi'),toolAgentId:'a'});
 const options={temperature:0.6,num_ctx:16384,num_predict:384,keep_alive:0,top_p:0.9};
 assert.deepEqual(p.recipients[0].localExecution.options,options);
 const x=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});await idle(f.co);
 assert.deepEqual(f.posts[0].effectiveLocalOptions,options);
 assert.deepEqual((await f.co.poll(x.turnId)).targets[0].localExecution.options,options);
});
test('configured text context budget fails before native consent; no silent output or context reduction',async()=>{
 const f=fixture();f.agents[0].localConfig={model:'qwen:8b',digest:'a'.repeat(64),options:{num_ctx:1024,num_predict:1024}};
 await assert.rejects(f.co.previewTurn(input('@local-one hi')));assert.equal(f.confirms.length,0);assert.equal(f.posts.length,0);assert.equal(f.turns.size,0);
 const legacy=fixture();await legacy.co.previewTurn(input('@local-one hi'));
});
test('configured plain text profile edit during adapter preflight rejects at final sync check',async()=>{
 const f=fixture();f.agents[0].localConfig={model:'qwen:8b',digest:'a'.repeat(64),options:{num_predict:256,num_ctx:4096}};
 let attempts=0,posts=0;
 f.setStart(async raw=>{attempts++;assert.equal(raw.checkReference(),true);f.agents[0].localConfig.options.num_predict=512;f.agents[0].revision++;raw.checkReference();posts++;return 'never'});
 const p=await f.co.previewTurn(input('@local-one hi')),x=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});await idle(f.co);
 const saved=await f.co.poll(x.turnId);assert.equal(attempts,1);assert.equal(posts,0);assert.notEqual(saved.targets[0].state,'succeeded');assert.equal(saved.targets[0].localExecution.options.num_predict,256);
});
test('configured CLI effort preview cached verification, exact pending snapshot and no model execution',async()=>{
 const seen=[],f=fixture({verifyCliConfig:(cfg,a)=>{seen.push({cfg:clone(cfg),agent:a.id});return true;}});
 const cfg={engine:'codex',model:'model-c',effort:'high'};f.agents[2].cliConfig=cfg;
 const p=await f.co.previewTurn(input('@codex hi'));
 assert.deepEqual(p.recipients[0].cliConfig,cfg);assert.equal(p.localExecutions,0);assert.ok(seen.length>0);
 const original=clone(cfg);p.recipients[0].cliConfig.effort='low';
 const x=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});await idle(f.co);
 assert.deepEqual(f.confirms[0].recipients[0].cliConfig,original);
 assert.deepEqual((await f.co.poll(x.turnId)).targets[0].cliConfig,original);
 assert.equal(f.posts.length,0);assert.ok(seen.every(x=>x.agent==='c'&&x.cfg.effort==='high'));
});
test('configured CLI effort invalid, revoked cache or profile drift fails before any admission; defaults never call verifier',async()=>{
 const cfg={engine:'codex',model:'model-c',effort:'high'};
 const absent=fixture();absent.agents[2].cliConfig=cfg;await assert.rejects(absent.co.previewTurn(input('@codex hi')));
 for(const mode of ['invalid','cache-before','cache-after','profile','async']){
  let valid=true;
  const f=fixture({verifyCliConfig:()=>mode==='async'?Promise.resolve(true):valid});f.agents[2].cliConfig=mode==='invalid'?{...cfg,effort:'unknown'}:cfg;
  if(['invalid','async'].includes(mode)){await assert.rejects(f.co.previewTurn(input('@codex hi')));continue;}
  const p=await f.co.previewTurn(input('@codex hi'));
  if(mode==='cache-before')valid=false;
  f.setNative(()=>{if(mode==='cache-after')valid=false;if(mode==='profile'){f.agents[2].revision++;f.agents[2].cliConfig={...cfg,effort:'low'};}return true;});
  await assert.rejects(f.co.confirmTurn({previewId:p.previewId,digest:p.digest}));assert.equal(f.turns.size,0);assert.equal(f.posts.length,0);
 }
 const legacy=fixture({verifyCliConfig:()=>{throw Error('must never check default profile')}}),p=await legacy.co.previewTurn(input('@codex hi'));
 await legacy.co.confirmTurn({previewId:p.previewId,digest:p.digest});await idle(legacy.co);assert.equal(legacy.posts.length,0);
});
async function until(pred){for(let i=0;i<1000;i++){if(pred())return;await new Promise(r=>setImmediate(r));}throw Error('fixture did not reach expected state');}
test('hybrid scope is committed, exact, immutable, readiness-gated and draining on exact STOP',async()=>{
 const f=fixture();let done=false;f.setPoll(()=>done?{status:'cancelled'}:{status:'running'});f.setCancel(()=>{done=true});
 const p=await f.co.previewTurn(input('@local-one @codex synthetic'));assert.deepEqual(f.co.activeHybridScope(),{state:'none',scope:null});
 const t=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});await until(()=>f.posts.length===1);
 assert.deepEqual(f.co.activeHybridScope(),{state:'unknown',scope:null});f.setHybrid('ready');await until(()=>f.co.activeHybridScope().state==='eligible');
 const h=f.co.activeHybridScope();assert.deepEqual(h,{state:'eligible',scope:{roomId:'r',roomRevision:1,turnId:t.turnId,workspaceId:'w',root:'/managed/w',localAgentId:'a',localAgentRevision:1,localModel:'qwen:8b',modelDigest:'a'.repeat(64),localJobId:'job-1',cliAgentId:'c',cliAgentRevision:1,cliEngine:'codex',cliModel:'model-c'}});
 assert.ok(Object.isFrozen(h)&&Object.isFrozen(h.scope));assert.throws(()=>h.scope.turnId='forged');assert.deepEqual(f.co.activeHybridScope(),h);
 await assert.rejects(f.co.previewTurn(input('@local-one hi')));await f.co.cancelTurn('wrong-turn').catch(()=>{});assert.equal(f.co.activeHybridScope().state,'eligible');
 const stop=f.co.cancelTurn(t.turnId);assert.deepEqual(f.co.activeHybridScope(),{state:'draining',scope:h.scope});await stop;await idle(f.co);assert.deepEqual(f.co.activeHybridScope(),{state:'none',scope:null});
});
test('hybrid scope never permits multiple local targets or no CLI; drift/unknown permanently revoke within the same job',async()=>{
 for(const text of ['@local-one @local-two @codex synthetic','@local-one synthetic']){
  const f=fixture();let done=false;f.setHybrid('ready');f.setPoll(()=>done?{status:'cancelled'}:{status:'running'});f.setCancel(()=>{done=true});const p=await f.co.previewTurn(input(text)),t=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});await until(()=>f.posts.length===1);assert.deepEqual(f.co.activeHybridScope(),{state:'unknown',scope:null});await f.co.cancelTurn(t.turnId);await idle(f.co);
 }
 for(const drift of ['profile','root','poll']){
  const f=fixture();let done=false;f.setHybrid('ready');f.setPoll(()=>done?{status:'cancelled'}:{status:'running'});f.setCancel(()=>{done=true});const p=await f.co.previewTurn(input('@local-one @codex synthetic')),t=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});await until(()=>f.co.activeHybridScope().state==='eligible');
  if(drift==='profile')f.agents[0].revision++;if(drift==='root')f.setPin('changed');if(drift==='poll')f.setHybrid('unknown');assert.deepEqual(f.co.activeHybridScope(),{state:'unknown',scope:null});
  if(drift==='profile')f.agents[0].revision--;if(drift==='root')f.setPin('p1');if(drift==='poll')f.setHybrid('ready');assert.deepEqual(f.co.activeHybridScope(),{state:'unknown',scope:null});await f.co.cancelTurn(t.turnId);await idle(f.co);assert.deepEqual(f.co.activeHybridScope(),{state:'none',scope:null});
 }
});

test('hybrid excludes explicit local read tools and a CLI using an unspecified default model',async t=>{
 for(const tool of [true,false]){
  const f=tool?toolsFixture(t):fixture();if(!tool)f.agents[2].model=null;let done=false;f.setHybrid('ready');f.setPoll(()=>done?{status:'cancelled',...(tool?{toolEvents:[]}:{})}:{status:'running',...(tool?{toolEvents:[]}:{})});f.setCancel(()=>{done=true});
  const p=await f.co.previewTurn({...input('@local-one @codex synthetic'),...(tool?{toolAgentId:'a'}:{})}),x=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});await until(()=>f.posts.length===1);assert.deepEqual(f.co.activeHybridScope(),{state:'unknown',scope:null});await f.co.cancelTurn(x.turnId);await idle(f.co);assert.deepEqual(f.co.activeHybridScope(),{state:'none',scope:null});
 }
});

test('STOP cannot advertise a draining hybrid scope after actual job ownership becomes unknown',async()=>{
 const f=fixture();f.setHybrid('ready');f.setPoll(()=>({status:'running'}));f.setCancel(()=>{});
 const p=await f.co.previewTurn(input('@local-one @codex synthetic')),t=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});await until(()=>f.co.activeHybridScope().state==='eligible');
 const stop=f.co.cancelTurn(t.turnId);f.setHybrid('unknown');assert.deepEqual(f.co.activeHybridScope(),{state:'unknown',scope:null});await stop;await idle(f.co);assert.equal(f.co.isActive(),true);assert.deepEqual(f.co.activeHybridScope(),{state:'unknown',scope:null});
});

test('draining hybrid scope never re-enters eligible, even if readiness erroneously returns',async()=>{
 const f=fixture();let done=false;f.setHybrid('ready');f.setPoll(()=>done?{status:'cancelled'}:{status:'running'});f.setCancel(()=>{done=true});const p=await f.co.previewTurn(input('@local-one @codex synthetic')),t=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});await until(()=>f.co.activeHybridScope().state==='eligible');const scope=f.co.activeHybridScope().scope;
 f.setHybrid('draining');assert.deepEqual(f.co.activeHybridScope(),{state:'draining',scope});f.setHybrid('ready');assert.deepEqual(f.co.activeHybridScope(),{state:'draining',scope});await f.co.cancelTurn(t.turnId);await idle(f.co);
});
test('STOP during rejected late localAdapter.start releases lease when engine is idle',async()=>{
 let rejectStart,entered;const seen=new Promise(r=>entered=r);
 const f=fixture();f.setStart(()=>{entered();return new Promise((_,rej)=>rejectStart=rej);});
 const p=await f.co.previewTurn(input('@local-one hi')),x=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});
 await seen;await f.co.cancelTurn(x.turnId);
 for(let i=0;i<100&&!f.records.some(r=>r.state==='interrupted');i++)await new Promise(r=>setImmediate(r));
 assert.equal(f.co.isActive(),true);
 rejectStart(Error('cancelled during preflight'));
 await idle(f.co);
 const t=await f.co.poll(x.turnId);assert.equal(t.active,false);assert.equal(f.co.isActive(),false);
});
test('size-capped normal completion (truncated=true, doneReason=stop) settles as partial size_limit',async()=>{
 const f=fixture();f.setPoll(()=>({status:'complete',content:'Bounded response',truncated:true,metrics:{doneReason:'stop',eval_count:50}}));
 const p=await f.co.previewTurn(input('@local-one hi')),x=await f.co.confirmTurn({previewId:p.previewId,digest:p.digest});await idle(f.co);
 const t=await f.co.poll(x.turnId);assert.equal(t.targets[0].state,'partial');assert.equal(t.targets[0].reason,'size_limit');assert.equal(t.targets[0].text,'Bounded response');
});
