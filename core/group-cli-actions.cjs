'use strict';
// Exact group-card controls over the existing classic task route. No runner,
// provider, Git, worktree or model calls are available in this module.
const crypto=require('node:crypto');
const {GROUP_DRAFT_CRITERIA,sameOptionalCli,verifyConfiguredCli,exactReceipt}=require('./group-cli-handoff.cjs');
const {isCliSkillMeta}=require('./group-cli-skill.cjs');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HEX=/^[0-9a-f]{64}$/;
const plain=x=>x!==null&&typeof x==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const exact=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const ok=(v,m='Vínculo de tarea de equipo no verificado')=>{if(!v)throw Error(m);};
const uuid=x=>typeof x==='string'&&x.length===36&&UUID.test(x);
const digest=x=>typeof x==='string'&&x.length===64&&HEX.test(x);
const KEYS=['roomId','turnId','agentId','taskId'];
const ORIGIN=['key','roomId','turnId','agentId','workspaceId','engine','model'];
const RECEIPT=[...ORIGIN,'projectId','taskId','digest','status','createdAt'];
const STATUS=Object.freeze({'Pendiente':'draft','Pausada':'paused','Error':'error','Interrumpida':'paused','En cola':'queued','Preparando':'queued','En curso':'running','Completada':'recorded','Cancelada':'paused','Traspaso':'paused'});
const EXECUTE=new Set(['Pendiente','Pausada','Error']);
const STOP=new Set(['En cola','Preparando','En curso']);
const key=(r,t,a)=>crypto.createHash('sha256').update(JSON.stringify([r,t,a])).digest('hex');
const matches=(obj,expected,fields)=>fields.every(k=>Object.hasOwn(obj,k)&&obj[k]===expected[k]);
function createGroupCliActions({handoff,groups,classic,available,runTask,stopTask}){
 const executing=new Set(),stopping=new Map();
 function input(raw){ok(exact(raw,KEYS)&&KEYS.every(k=>uuid(raw[k])),'Identificadores de tarjeta inválidos');return Object.fromEntries(KEYS.map(k=>[k,raw[k]]));}
 function verify(a,mode){
  const snapshot=groups.readRoom(a.roomId),room=snapshot.room;
  ok(room.id===a.roomId&&uuid(room.workspaceId)&&Array.isArray(room.participantIds)&&room.participantIds.includes(a.agentId));
  const turns=snapshot.turns.filter(t=>t.id===a.turnId&&t.roomId===a.roomId);ok(turns.length===1);
  const targetRows=turns[0].targets.filter(t=>t.agentId===a.agentId);
  ok(targetRows.length===1);const target=targetRows[0];
  ok(target.state==='cli_pending'&&['codex','agy'].includes(target.engine)&&(target.model===null||typeof target.model==='string'));
  const origin={key:key(a.roomId,a.turnId,a.agentId),roomId:a.roomId,turnId:a.turnId,agentId:a.agentId,workspaceId:room.workspaceId,engine:target.engine,model:target.model};
  const messages=snapshot.messages.filter(m=>m.id===turns[0].userMessageId&&m.turnId===a.turnId&&m.author?.kind==='user'&&m.state==='sent');
  ok(messages.length===1&&typeof messages[0].text==='string'&&messages[0].text.trim().length>0);
  const projections=handoff.listForRoom(a.roomId).filter(x=>x.roomId===a.roomId&&x.turnId===a.turnId&&x.agentId===a.agentId);
  ok(projections.length===1);const p=projections[0];
  ok(p.taskId===a.taskId&&p.engine===origin.engine&&p.model===origin.model&&p.phase!=='unknown');
  const r=classic.get('groupHandoff',origin.key),task=classic.get('task',a.taskId);
  ok(exactReceipt(r,RECEIPT,origin.engine,origin.model)&&matches(r,origin,ORIGIN)&&r.status==='draft'&&r.taskId===a.taskId&&digest(r.digest)&&uuid(r.projectId)&&Number.isSafeInteger(r.createdAt)&&r.createdAt>=0);
  ok(plain(task)&&task.id===a.taskId&&task.project===r.projectId&&task.agent===origin.engine&&task.model===(origin.model??'')&&task.goal===messages[0].text&&task.criteria===GROUP_DRAFT_CRITERIA&&task.hops===0&&!task.dep&&!task.allowBoth&&!task.flow&&!task.useBridge&&!task.reply&&exact(task.groupOrigin,ORIGIN)&&matches(task.groupOrigin,origin,ORIGIN));
  const hasSkill=Object.hasOwn(r,'skillRef');
  ok(hasSkill===Object.hasOwn(task,'groupSkillRef')&&hasSkill===Object.hasOwn(p,'skillRef'));
  if(hasSkill){
   ok([r.skillRef,task.groupSkillRef,p.skillRef].every(isCliSkillMeta));
   for(const v of [task.groupSkillRef,p.skillRef])ok(['id','name','digest','scope'].every(k=>v[k]===r.skillRef[k]));
  }
  ok(sameOptionalCli(target,r,origin.engine,origin.model)&&sameOptionalCli(task,r,origin.engine,origin.model,'groupCliConfig')&&sameOptionalCli(p,r,origin.engine,origin.model),'Configuración CLI de tarjeta no coincide');
  ok(Object.hasOwn(STATUS,task.status)&&p.statusLabel===task.status&&p.phase===STATUS[task.status]&&p.sent===(p.phase==='draft'?false:null));
  if(mode==='execute'){
   ok(task.status!=='Interrumpida','Revisa manualmente la tarea interrumpida en el panel clásico antes de reanudar');ok(EXECUTE.has(task.status)&&(task.approved===undefined||task.approved===false),'La tarea no está disponible para otra autorización');
   const profiles=groups.listAgents().filter(a=>a.id===origin.agentId);ok(profiles.length===1);
   const profile=profiles[0];
   ok(profile.enabled===true&&profile.revision===target.agentRevision&&profile.engine===target.engine&&profile.model===target.model&&profile.alias===target.alias&&profile.label===target.label,'El perfil del destinatario cambió');
   ok(sameOptionalCli(profile,target,origin.engine,origin.model),'Configuración CLI de perfil no coincide');
   if(Object.hasOwn(target,'cliConfig'))verifyConfiguredCli(classic,target.cliConfig,Date.now());
  }
  if(mode==='stop'){
   ok(STOP.has(task.status)&&task.approved===true&&Number.isSafeInteger(task.updated)&&task.updated>=0,'La tarea no está activa');
  }
  return {task,projection:p,receipt:r};
 }
 async function execute(raw){
  const a=input(raw);ok(executing.size===0,'Ya hay una autorización de tarea de equipo en curso');ok(!(stopping.has(a.taskId)&&!stopping.get(a.taskId).done),'La detención de esta tarea ya está en curso');
  verify(a,'execute');executing.add(a.taskId);
  try{
   ok(await available(a.taskId)===true,'Hay otro trabajo activo');
   verify(a,'execute'); // no await between scope revalidation and trusted Run
   const accepted=await runTask(a.taskId);
   if(accepted!==true)return false;

   // Native Run accepted locally; neither queue acceptance nor classic status
   // proves provider delivery. Status is optional if it changed after consent.
   let statusLabel;
   try{statusLabel=verify(a).projection.statusLabel;}catch{}
   return {accepted:true,taskId:a.taskId,...(statusLabel?{statusLabel}:{})};
  }finally{executing.delete(a.taskId);}
 }
 function stopSignature(v){
  return JSON.stringify([v.task.id,v.receipt.digest,v.receipt.skillRef??null,v.receipt.cliConfig??null,v.task.status,v.task.updated,v.task.approved]);
 }
 async function stop(raw){
  const a=input(raw),v=verify(a,'stop'),signature=stopSignature(v);
  const old=stopping.get(a.taskId);
  if(old?.signature===signature)return old.promise;
  if(old&&!old.done)throw Error('Ya se está solicitando la detención de esta tarea');
  const result=Object.freeze({requested:true,taskId:a.taskId});
  const rec={signature,done:false,promise:null};
  // Install lock before invoking the trusted callback, including async reentry.
  rec.promise=Promise.resolve().then(async()=>{
   const fresh=verify(a,'stop');
   ok(stopSignature(fresh)===signature,'El estado de la tarea cambió');
   const reply=await stopTask(a.taskId);
   ok(reply!==false,'No se pudo solicitar la detención');
   rec.done=true;return result;
  }).catch(e=>{if(stopping.get(a.taskId)===rec)stopping.delete(a.taskId);throw e;});
  stopping.set(a.taskId,rec);
  if(stopping.size>128)for(const [id,x] of stopping){if(id!==a.taskId&&x.done){stopping.delete(id);break;}}
  return rec.promise;
 }
 return Object.freeze({execute,stop});
}
module.exports={createGroupCliActions};
