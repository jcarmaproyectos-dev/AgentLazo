'use strict';
// Dedicated guard for classic tasks linked from a group. No executor, no repo
// access, no provider calls, only verified local metadata and directory pin.
const path=require('node:path'),crypto=require('node:crypto'),fs=require('node:fs');
const {GROUP_DRAFT_CRITERIA,sameOptionalCli,verifyConfiguredCli}=require('./group-cli-handoff.cjs');
const {resolveCliSkill,cliSkillMeta,isCliSkillMeta}=require('./group-cli-skill.cjs');
const fail=()=>{throw Error('El vínculo de equipo ha cambiado o no se puede verificar')};
const samePath=(a,b)=>typeof a==='string'&&typeof b==='string'&&path.isAbsolute(a)&&path.isAbsolute(b)&&path.normalize(a)===a&&path.normalize(b)===b&&((process.platform==='win32'||process.platform==='darwin')?a.toLowerCase()===b.toLowerCase():a===b);
const fingerprint=t=>crypto.createHash('sha256').update(JSON.stringify([t.id,t.project,t.agent,t.model,t.goal,t.criteria,t.updated,t.groupOrigin,t.groupSkillRef,t.groupCliConfig,t.dep,t.hops,t.allowBoth,t.approved,t.flow,t.useBridge])).digest('hex');
const stableScope=t=>crypto.createHash("sha256").update(JSON.stringify([t.id,t.project,t.agent,t.model,t.goal,t.criteria,t.groupOrigin,t.groupSkillRef,t.groupCliConfig,t.dep,t.hops])).digest("hex");
const sameMeta=(a,b)=>isCliSkillMeta(a)&&isCliSkillMeta(b)&&['id','name','digest','scope'].every(k=>a[k]===b[k]);
const sameReference=(a,b)=>a===undefined&&b===undefined||!!a&&!!b&&sameMeta(cliSkillMeta(a),cliSkillMeta(b))&&a.instructions===b.instructions;
function verifiedSkill(t,receipt,o,d){
 const hasTask=Object.hasOwn(t,'groupSkillRef'),hasReceipt=Object.hasOwn(receipt,'skillRef');
 if(hasTask!==hasReceipt)fail();
 if(!hasTask)return undefined;
 if(!sameMeta(t.groupSkillRef,receipt.skillRef))fail();
 const ref=resolveCliSkill(d.workspaces,o.workspaceId,t.groupSkillRef.id,d.clean);
 if(!ref||!sameMeta(cliSkillMeta(ref),t.groupSkillRef)||typeof ref.instructions!=='string'||!ref.instructions.trim()||Buffer.byteLength(ref.instructions)>4096)fail();
 return Object.freeze({...cliSkillMeta(ref),instructions:ref.instructions});
}
function inspectBinding(t,d,runtime=false,requireFresh=true){
 const o=t?.groupOrigin;if(!o||typeof o.key!=='string'||!/^[a-f0-9]{64}$/.test(o.key)||!['codex','agy'].includes(o.engine)||t.agent!==o.engine||(t.model||null)!==(o.model||null)||t.dep||t.hops!==0||t.allowBoth===true||(!runtime&&t.approved===true)||t.flow||t.useBridge||t.reply)fail();
 const receipt=d.classic.get('groupHandoff',o.key);
 if(!receipt||receipt.status!=='draft'||receipt.taskId!==t.id||receipt.projectId!==t.project||['key','roomId','turnId','agentId','workspaceId','engine','model'].some(k=>receipt[k]!==o[k]))fail();
 const room=d.groups.readRoom(o.roomId);
 const turn=room.turns.find(x=>x.id===o.turnId),target=turn?.targets.find(x=>x.agentId===o.agentId),msg=room.messages.find(m=>m.id===turn?.userMessageId);
 if(room.room.id!==o.roomId||room.room.archivedAt!==undefined||room.room.workspaceId!==o.workspaceId||!target||target.state!=='cli_pending'||target.engine!==o.engine||target.model!==o.model||!msg||typeof msg.text!=='string'||d.clean(msg.text)!==msg.text||msg.text!==t.goal||t.criteria!==GROUP_DRAFT_CRITERIA)fail();
 const profile=d.groups.listAgents().find(a=>a.id===o.agentId);
 if(!profile||profile.enabled!==true||profile.revision!==target.agentRevision||profile.engine!==target.engine||profile.model!==target.model||profile.alias!==target.alias||profile.label!==target.label||!room.room.participantIds.includes(o.agentId))fail();
 if(!sameOptionalCli(target,profile,o.engine,o.model)||!sameOptionalCli(target,receipt,o.engine,o.model)||!sameOptionalCli(t,receipt,o.engine,o.model,'groupCliConfig'))fail();
 const cliConfig=Object.hasOwn(target,'cliConfig')?Object.freeze({...target.cliConfig}):undefined;
 if(cliConfig&&requireFresh)verifyConfiguredCli(d.classic,cliConfig,(d.clock??Date.now)());
 const p=d.classic.get('project',t.project),root=d.workspaces.workspacePath(o.workspaceId);
 if(!p||p.id!==t.project||!samePath(p.root,root))fail();
 return {root,skillReference:verifiedSkill(t,receipt,o,d),...(cliConfig?{cliConfig}:{})};
}
function pinGroupTask(task,deps){
 if(!task?.groupOrigin){if(Object.hasOwn(task||{},'groupSkillRef')||Object.hasOwn(task||{},'groupCliConfig')||deps.classic.all?.('groupHandoff')?.some(r=>r.taskId===task.id))fail();return undefined;}
 const {root,skillReference,cliConfig}=inspectBinding(task,deps),pin=deps.pinRoot(root);if(deps.assertRoot(root,pin)!==true)fail();
 return Object.freeze({taskId:task.id,fingerprint:fingerprint(task),scope:stableScope(task),root,pin,...(skillReference?{skillReference}:{}),...(cliConfig?{cliConfig}:{})});
}
function recheckGroupTask(snapshot,deps){
 if(snapshot===undefined)return;
 const t=deps.classic.task(snapshot.taskId);
 const binding=inspectBinding(t,deps);
 if(fingerprint(t)!==snapshot.fingerprint||!samePath(binding.root,snapshot.root)||!sameReference(binding.skillReference,snapshot.skillReference)||!sameOptionalCli(binding,snapshot,t.agent,t.model||null)||deps.assertRoot(snapshot.root,snapshot.pin)!==true)fail();
}
function createGroupRunnerPermit(snapshot,deps){
 if(!snapshot)return undefined;
 let worktree=null,parent=null;
 const exists=deps.pathExists||((p)=>{try{fs.lstatSync(p);return true}catch(e){if(e.code==="ENOENT")return false;throw e;}});
 const permit=(t,phase)=>{
  const current=deps.classic.task(snapshot.taskId);
  const requireFresh=phase!=='checkpoint';
  const taskBinding=inspectBinding(t,deps,true,requireFresh),currentBinding=inspectBinding(current,deps,true,requireFresh);
  if(stableScope(t)!==snapshot.scope||stableScope(current)!==snapshot.scope||
     !samePath(taskBinding.root,snapshot.root)||!samePath(currentBinding.root,snapshot.root)||
     !sameReference(taskBinding.skillReference,snapshot.skillReference)||!sameReference(currentBinding.skillReference,snapshot.skillReference)||
     !sameOptionalCli(taskBinding,snapshot,t.agent,t.model||null)||!sameOptionalCli(currentBinding,snapshot,current.agent,current.model||null)||
     deps.assertRoot(snapshot.root,snapshot.pin)!==true)fail();
  if(['worktree','worktreeReady','worktreeRead','spawn','checkpoint'].includes(phase)){
   const parentRoot=path.join(deps.classic.dir,'worktrees'),expected=path.join(parentRoot,snapshot.taskId);
   if(!parent){if(phase!=='worktree')fail();const pp=deps.pinRoot(parentRoot);if(deps.assertRoot(parentRoot,pp)!==true)fail();parent={root:parentRoot,pin:pp};}
   if(!samePath(parent.root,parentRoot)||deps.assertRoot(parent.root,parent.pin)!==true)fail();
   if(phase==='worktree'&&!t.dir){
    if(current.dir||worktree||exists(expected))fail(); // never reuse an orphan path
   }else{
    if(!samePath(t.dir,expected)||!samePath(current.dir,expected))fail();
    if(!worktree){
     if(phase!=='worktree'&&phase!=='worktreeReady')fail();
     const p=deps.pinRoot(expected);if(deps.assertRoot(expected,p)!==true)fail();worktree={root:expected,pin:p};
    }else if(!samePath(worktree.root,expected)||deps.assertRoot(worktree.root,worktree.pin)!==true)fail();
   }
  }
  return true;
 };
 if(snapshot.skillReference)Object.defineProperty(permit,'skillReference',{value:snapshot.skillReference,writable:false,configurable:false});
 if(snapshot.cliConfig)Object.defineProperty(permit,'cliConfig',{value:snapshot.cliConfig,writable:false,configurable:false});
 return Object.freeze(permit);
}
module.exports={pinGroupTask,recheckGroupTask,createGroupRunnerPermit};
