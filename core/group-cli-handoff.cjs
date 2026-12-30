'use strict';
// A local classic-task draft only. This module has no provider, runner, git,
// network, worktree or inference dependency. All execution remains separate.
const crypto=require('node:crypto'),path=require('node:path');
const {resolveCliSkill,cliSkillMeta,isCliSkillMeta}=require('./group-cli-skill.cjs');
const {isCliConfig,verifyCliConfig}=require('./cli-profile-settings.cjs');
const TTL=120000;
const GROUP_DRAFT_CRITERIA='Ejecutar solo tras aprobación explícita en el panel clásico; devolver resultado, pruebas y pendientes. Sin traspaso automático.';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HEX=/^[0-9a-f]{64}$/;
const plain=x=>x!==null&&typeof x==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const exact=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const ok=(v,m='Traspaso grupal no verificado')=>{if(!v)throw Error(m);};
const uuid=x=>typeof x==='string'&&x.length===36&&UUID.test(x);
const digest=x=>typeof x==='string'&&x.length===64&&HEX.test(x);
const copy=x=>JSON.parse(JSON.stringify(x));
const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':plain(x)?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
const same=(a,b)=>canonical(a)===canonical(b);
const sha=x=>crypto.createHash('sha256').update(canonical(x)).digest('hex');
const cliEngine=e=>e==='codex'||e==='agy';
const modelOk=m=>m===null||(typeof m==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,159}$/.test(m)&&!m.includes('..'));
const CONTROL=/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\r]/;
const textOk=(s,chars,bytes)=>typeof s==='string'&&s.trim().length>0&&s.length<=chars&&Buffer.byteLength(s)<=bytes&&!CONTROL.test(s);
const eqPath=(a,b)=>(process.platform==='win32'||process.platform==='darwin')?a.toLowerCase()===b.toLowerCase():a===b;
const canonicalPath=p=>typeof p==='string'&&path.isAbsolute(p)&&!p.startsWith('\\\\')&&eqPath(path.resolve(p),p);
const ORIGIN_KEYS=['key','roomId','turnId','agentId','workspaceId','engine','model'];
const RECEIPT_KEYS=[...ORIGIN_KEYS,'projectId','taskId','digest','status','createdAt'];
const STATUS=Object.freeze({'Pendiente':'draft','En cola':'queued','Preparando':'queued','En curso':'running','Completada':'recorded','Pausada':'paused','Cancelada':'paused','Interrumpida':'paused','Traspaso':'paused','Error':'error'});
const groupKey=(roomId,turnId,agentId)=>sha([roomId,turnId,agentId]);
function originOf(r){return Object.fromEntries(ORIGIN_KEYS.map(k=>[k,r[k]]));}
function sameOptionalCli(a,b,engine,model,aKey='cliConfig',bKey='cliConfig'){
 if(!plain(a)||!plain(b)||Object.hasOwn(a,aKey)!==Object.hasOwn(b,bKey))return false;
 if(!Object.hasOwn(a,aKey))return true;
 return isCliConfig(a[aKey],engine,model)&&isCliConfig(b[bKey],engine,model)&&same(a[aKey],b[bKey]);
}
function verifyConfiguredCli(classic,config,now){
 const minutes=classic.settings?.()?.minutes;
 ok(Number.isSafeInteger(minutes)&&minutes>=1&&minutes<=180,'Caducidad de capacidades no verificada');
 ok(verifyCliConfig(config,classic.get('provider',config.engine),now,minutes*120000)===true,'Capacidad de razonamiento no verificada');
}
function exactReceipt(r,keys,engine,model){
 return plain(r)&&exact(r,[...keys,...(Object.hasOwn(r,'skillRef')?['skillRef']:[]),...(Object.hasOwn(r,'cliConfig')?['cliConfig']:[])])&&(!Object.hasOwn(r,'skillRef')||isCliSkillMeta(r.skillRef))&&(!Object.hasOwn(r,'cliConfig')||isCliConfig(r.cliConfig,engine,model));
}
function validateReceipt(r,rOrigin,projectId){
 ok(exactReceipt(r,RECEIPT_KEYS,rOrigin.engine,rOrigin.model)&&same(originOf(r),rOrigin)&&uuid(r.projectId)&&r.projectId===projectId&&uuid(r.taskId)&&digest(r.digest)&&r.status==='draft'&&Number.isSafeInteger(r.createdAt)&&r.createdAt>=0,'Recibo de traspaso no válido');
}
function createGroupCliHandoff({groups,workspaces,classic,pinRoot,assertRoot,sanitizeGoal,confirmNative,available,clock=Date.now,id=crypto.randomUUID}){
 const previews=new Map();let active=null;
 const release=l=>{if(active===l)active=null;};
 const check=l=>ok(active===l&&!l.stopped,'Traspaso cancelado');
 const admissionScope=v=>Object.freeze({roomId:v.origin.roomId,turnId:v.origin.turnId,agentId:v.origin.agentId,workspaceId:v.origin.workspaceId,projectId:v.project.id,root:v.root});
 const avail=async (l,v)=>{check(l);ok(await available(admissionScope(v))===true,'Hay otro trabajo activo');check(l);};
 function originating(roomId,turnId,agentId,verifiedRoom){
  ok(uuid(roomId)&&uuid(turnId)&&uuid(agentId),'Identificador de traspaso no válido');
  const current=verifiedRoom??groups.readRoom(roomId),room=current.room;
  ok(room.archivedAt===undefined,'La sala está archivada');
  ok(room.workspaceId!==null,'Selecciona un espacio de trabajo vinculado a Git en esta conversación antes de preparar una tarea CLI');
  ok(room.id===roomId&&uuid(room.workspaceId)&&Number.isSafeInteger(room.revision)&&room.revision>=1&&Number.isSafeInteger(current.seq)&&current.seq>=0,'Sala no verificada');
  const turns=current.turns.filter(t=>t.id===turnId&&t.roomId===roomId);ok(turns.length===1,'Turno ajeno o inexistente');
  const turn=turns[0],targets=turn.targets.filter(t=>t.agentId===agentId);
  ok(targets.length===1,'Destinatario no pertenece al turno');const target=targets[0];
  ok(target.state==='cli_pending'&&cliEngine(target.engine)&&modelOk(target.model),'Solo tarjetas CLI pendientes');
  ok(!Object.hasOwn(target,'cliConfig')||isCliConfig(target.cliConfig,target.engine,target.model),'Configuración CLI de destino no válida');
  const user=current.messages.filter(m=>m.id===turn.userMessageId&&m.turnId===turn.id&&m.author?.kind==='user'&&m.state==='sent');
  ok(user.length===1&&textOk(user[0].text,4000,8192),'Mensaje de usuario no verificado');
  const origin={key:groupKey(roomId,turnId,agentId),roomId,turnId,agentId,workspaceId:room.workspaceId,engine:target.engine,model:target.model};
  return {current,room,turn,target,goal:user[0].text,origin,...(Object.hasOwn(target,'cliConfig')?{cliConfig:copy(target.cliConfig)}:{})};
 }
 function linked(workspaceId){
  const root=workspaces.workspacePath(workspaceId);ok(canonicalPath(root),'Espacio no canónico');
  const pin=pinRoot(root);ok(assertRoot(root,pin)===true,'Espacio no verificado');
  // No stat/realpath of unrelated projects. Their stored roots are compared
  // lexically to an already pinned physical managed workspace.
  const matches=classic.all('project').filter(p=>plain(p)&&typeof p.root==='string'&&path.isAbsolute(p.root)&&eqPath(path.resolve(p.root),root));
  ok(matches.length===1,'Falta proyecto Git vinculado. Vincula el espacio de esta sala.');
  const project=matches[0];
  ok(canonicalPath(project.root)&&uuid(project.id)&&same(classic.get('project',project.id),project)&&textOk(project.name,100,300)&&!/[\\/]/.test(project.name)&&sanitizeGoal(project.name)===project.name,'Proyecto vinculado no verificado');
  return {root,pin,project:{id:project.id,name:project.name}};
 }
 function snapshot(roomId,turnId,agentId,skillId){
  const base=originating(roomId,turnId,agentId),{room,target,goal,origin,current}=base;
  const agents=groups.listAgents().filter(a=>a.id===agentId);ok(agents.length===1,'Perfil de destino desconocido');const agent=agents[0];
  ok(agent.enabled===true&&room.participantIds.includes(agentId)&&agent.revision===target.agentRevision&&agent.engine===target.engine&&agent.model===target.model&&agent.alias===target.alias&&agent.label===target.label,'El perfil o destinatario cambió');
  ok(sameOptionalCli(agent,target,agent.engine,agent.model),'La configuración CLI del perfil cambió');
  if(Object.hasOwn(target,'cliConfig'))verifyConfiguredCli(classic,target.cliConfig,clock());
  ok(sanitizeGoal(goal)===goal,'Edita el mensaje: contiene texto que debe ocultarse');
  if(agent.model!==null){const p=classic.get('provider',agent.engine);ok(Array.isArray(p?.models)&&p.models.includes(agent.model),'Modelo no observado en la caché clásica; selecciona o verifica el modelo antes');}
  const link=linked(room.workspaceId);
  const skillReference=skillId===undefined?undefined:resolveCliSkill(workspaces,room.workspaceId,skillId,sanitizeGoal);
  return {...link,goal,origin,agent:copy(agent),...(Object.hasOwn(base,'cliConfig')?{cliConfig:copy(base.cliConfig)}:{}),...(skillReference?{skillReference}:{}),roomRevision:room.revision,seq:current.seq,userMessageId:base.turn.userMessageId,turnDigest:base.turn.digest,contextDigest:base.turn.contextDigest};
 }
 function revalidate(v){
  ok(assertRoot(v.root,v.pin)===true,'La raíz del espacio cambió');
  const cur=snapshot(v.origin.roomId,v.origin.turnId,v.origin.agentId,v.skillReference?.id);
  ok(eqPath(cur.root,v.root)&&same(cur.project,v.project)&&same(cur.origin,v.origin)&&same(cur.agent,v.agent)&&cur.goal===v.goal&&cur.roomRevision===v.roomRevision&&cur.seq===v.seq&&cur.userMessageId===v.userMessageId&&cur.turnDigest===v.turnDigest&&cur.contextDigest===v.contextDigest&&same(cur.skillReference,v.skillReference)&&sameOptionalCli(cur,v,v.origin.engine,v.origin.model),'La sala, el modelo o el proyecto cambió; vuelve a previsualizar');
  ok(assertRoot(v.root,v.pin)===true,'La raíz del espacio cambió');
 }
 function exactTask(receipt,v){
  validateReceipt(receipt,v.origin,v.project.id);
  const t=classic.get('task',receipt.taskId);
  ok(plain(t)&&t.id===receipt.taskId&&t.project===receipt.projectId&&t.agent===v.origin.engine&&t.model===(v.origin.model??'')&&t.goal===v.goal&&t.criteria===GROUP_DRAFT_CRITERIA&&t.hops===0&&!t.dep&&!t.allowBoth&&!t.flow&&!t.useBridge&&exact(t.groupOrigin,ORIGIN_KEYS)&&same(t.groupOrigin,v.origin),'La tarea vinculada ya no coincide con su origen');
  ok(Object.hasOwn(t,'groupSkillRef')===Object.hasOwn(receipt,'skillRef')&&(!Object.hasOwn(receipt,'skillRef')||isCliSkillMeta(t.groupSkillRef)&&same(t.groupSkillRef,receipt.skillRef)),'Referencia CLI de la tarea no coincide');
  ok(sameOptionalCli(receipt,v,v.origin.engine,v.origin.model)&&sameOptionalCli(t,receipt,v.origin.engine,v.origin.model,'groupCliConfig'),'Configuración CLI de tarea no coincide');
  return t;
 }
 function hasOriginTask(key){return Boolean(classic.db.prepare("select id from records where kind='task' and json_extract(data,'$.groupOrigin.key')=? limit 1").get(key));}
 function existing(v){
  const r=classic.get('groupHandoff',v.origin.key);
  if(r!==null&&r!==undefined){exactTask(r,v);ok(same(r.skillRef,v.skillReference?cliSkillMeta(v.skillReference):undefined),'La tarjeta ya tiene otra selección de skill');return copy(r);}
  // An orphaned tagged task is corruption, never a reason to create a duplicate.
  ok(!hasOriginTask(v.origin.key),'Existe una tarea de grupo sin recibo válido');
  return null;
 }
 function publicPreview(v,previewId,expiresAt){
  const d=sha({previewId,expiresAt,origin:v.origin,agent:v.agent,goal:v.goal,project:v.project,roomRevision:v.roomRevision,seq:v.seq,userMessageId:v.userMessageId,turnDigest:v.turnDigest,contextDigest:v.contextDigest,...(Object.hasOwn(v,'cliConfig')?{cliConfig:v.cliConfig}:{}),...(v.skillReference?{skillReference:v.skillReference}:{})});
  return {previewId,digest:d,goal:v.goal,projectName:v.project.name,agentId:v.agent.id,alias:v.agent.alias,label:v.agent.label,engine:v.agent.engine,model:v.agent.model,expiresAt,...(Object.hasOwn(v,'cliConfig')?{cliConfig:copy(v.cliConfig)}:{}),...(v.skillReference?{skillReference:copy(v.skillReference)}:{})};
 }
 function prune(){for(const [k,v] of previews)if(v.public.expiresAt<=clock())previews.delete(k);while(previews.size>=8)previews.delete(previews.keys().next().value);}
 async function preview(raw){
  ok((exact(raw,['roomId','turnId','agentId'])||exact(raw,['roomId','turnId','agentId','skillId'])&&digest(raw.skillId))&&uuid(raw.roomId)&&uuid(raw.turnId)&&uuid(raw.agentId),'Solicitud de traspaso inválida');
  raw=copy(raw);ok(!active,'Hay otro traspaso activo');const l={stopped:false,previewId:null};active=l;
  try{
   const v=snapshot(raw.roomId,raw.turnId,raw.agentId,raw.skillId);check(l);await avail(l,v);revalidate(v);
   ok(!existing(v),'Esta tarjeta ya está vinculada a una tarea clásica');
   await avail(l,v);revalidate(v);check(l);
   const previewId=id(),expiresAt=clock()+TTL;ok(uuid(previewId)&&!previews.has(previewId),'Previsualización inválida');
   v.public=publicPreview(v,previewId,expiresAt);prune();previews.set(previewId,v);return copy(v.public);
  }finally{release(l);}
 }
 function createDraft(v){
  let began=false;
  try{
   classic.db.exec('BEGIN IMMEDIATE');began=true;
   // Transactional re-check: no asynchronous provider, CLI, or FS writes here.
   revalidate(v);
   const old=existing(v);if(old){classic.db.exec('COMMIT');began=false;return old;}
   const task=classic.create({project:v.project.id,goal:v.goal,agent:v.origin.engine,model:v.origin.model,criteria:GROUP_DRAFT_CRITERIA,priority:2,complexity:2,type:'Desarrollo'});
   ok(plain(task)&&uuid(task.id)&&task.project===v.project.id&&task.goal===v.goal&&task.criteria===GROUP_DRAFT_CRITERIA&&task.agent===v.origin.engine&&task.model===(v.origin.model??'')&&task.status==='Pendiente'&&(task.approved===undefined||task.approved===false)&&!task.dir&&!task.flow&&!task.allowBoth&&!task.useBridge&&task.hops===0&&!task.dep,'La tarea creada no es un borrador seguro');
   const tagged={...task,groupOrigin:copy(v.origin),...(Object.hasOwn(v,'cliConfig')?{groupCliConfig:copy(v.cliConfig)}:{}),...(v.skillReference?{groupSkillRef:cliSkillMeta(v.skillReference)}:{})};
   classic.set('task',task.id,tagged);
   const receipt={...copy(v.origin),projectId:v.project.id,taskId:task.id,digest:v.public.digest,status:'draft',createdAt:clock(),...(Object.hasOwn(v,'cliConfig')?{cliConfig:copy(v.cliConfig)}:{}),...(v.skillReference?{skillRef:cliSkillMeta(v.skillReference)}:{})};
   validateReceipt(receipt,v.origin,v.project.id);
   classic.set('groupHandoff',v.origin.key,receipt);
   // Read-back inside the same transaction. Atomic failure leaves no new task
   // row, history log, or receipt in the classic DB.
   const saved=classic.get('groupHandoff',v.origin.key);ok(same(saved,receipt),'Recibo no persistido');exactTask(saved,v);
   classic.db.exec('COMMIT');began=false;return copy(receipt);
  }catch{if(began)try{classic.db.exec('ROLLBACK');}catch{}throw Error('No se pudo guardar el borrador de forma verificada');}
 }
 async function confirm(raw){
  ok(exact(raw,['previewId','digest'])&&uuid(raw.previewId)&&digest(raw.digest),'Confirmación inválida');
  ok(!active,'Hay otro traspaso activo');
  const v=previews.get(raw.previewId);previews.delete(raw.previewId);
  ok(v&&raw.digest===v.public.digest&&clock()<v.public.expiresAt,'Previsualización caducada o no coincide');
  const l={stopped:false,previewId:raw.previewId};active=l;
  try{
   revalidate(v);await avail(l,v);revalidate(v);check(l);ok(clock()<v.public.expiresAt,'Previsualización caducada');
   const consent=await confirmNative(copy(v.public));check(l);ok(consent===true,'Confirmación denegada');
   ok(clock()<v.public.expiresAt,'Previsualización caducada');
   revalidate(v);await avail(l,v);revalidate(v);check(l);ok(clock()<v.public.expiresAt,'Previsualización caducada');
   return createDraft(v);
  }finally{release(l);}
 }
 function cancel(previewId){
  ok(uuid(previewId),'Previsualización inválida');
  if(active?.previewId===previewId){active.stopped=true;return true;}
  return previews.delete(previewId);
 }
 function stop(){previews.clear();if(active)active.stopped=true;}
 function projection(v,r,link){
  const label={roomId:v.origin.roomId,turnId:v.origin.turnId,agentId:v.origin.agentId,engine:v.origin.engine,model:v.origin.model};
  const unknown=()=>({...label,taskId:null,statusLabel:'No verificado',phase:'unknown',sent:null});
  try{
   ok(link,'Proyecto no verificado');const t=exactTask(r,{...v,...link});
   const phase=Object.hasOwn(STATUS,t.status)?STATUS[t.status]:'unknown';
   if(phase==='unknown'||(phase==='draft'&&(t.approved===true||t.dir||t.ref||t.session||t.result||t.elapsed>0)))return unknown();
   const out={...label,taskId:r.taskId,statusLabel:t.status,phase,sent:phase==='draft'?false:null,...(Object.hasOwn(r,'cliConfig')?{cliConfig:copy(r.cliConfig)}:{}),...(r.skillRef?{skillRef:copy(r.skillRef)}:{})};
   if(phase==='recorded'&&typeof t.result==='string'&&t.result.trim()){
    // The text is a local classic record, not proof of provider delivery or
    // correctness. Redact common credentials and absolute filesystem paths.
    let result=sanitizeGoal(t.result.slice(0,16000));
    if(typeof result==='string'){
     result=result.replace(/(?:[A-Za-z]:[\\/]|\\\\|\/(?:Users|home|private|var|tmp|etc)\/)[^\s"'<>|]+/g,'[ruta]').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/\r\n?/g,'\n');
     let bounded='';for(const c of result){if(Buffer.byteLength(bounded+c)>4096)break;bounded+=c;}
     if(bounded.trim()){out.result=bounded;out.resultLabel='Registro clásico (no verificado externamente)';}
    }
   }
   return out;
  }catch{return unknown();}
 }
 function listForRoom(roomId){
  ok(uuid(roomId),'Sala inválida');const current=groups.readRoom(roomId);ok(current.room.id===roomId,'Sala no verificada');
  const rows=[];let link;let linkChecked=false;
  for(const turn of current.turns)for(const t of turn.targets){
   if(t.state!=='cli_pending'||!cliEngine(t.engine)||!uuid(t.agentId)||!uuid(turn.id))continue;
   const key=groupKey(roomId,turn.id,t.agentId);let r;
   try{r=classic.get('groupHandoff',key);if(r===null||r===undefined){if(!hasOriginTask(key))continue;r={};}}catch{r={};}
   // Only authoritative targets in this room are enumerated. Unknown/corrupt
   // records never expose task body, path, result or an unrelated room.
   let v;try{v=originating(roomId,turn.id,t.agentId,current);}catch{continue;}
   if(!linkChecked){linkChecked=true;try{link=linked(current.room.workspaceId);}catch{link=null;}}
   rows.push(projection(v,r,link));
  }
  return rows;
 }
 return Object.freeze({preview,confirm,cancel,stop,listForRoom,ownsActivePreview:previewId=>typeof previewId==='string'&&active?.previewId===previewId,isActive:()=>Boolean(active),hasPendingPreviews:()=>{prune();return previews.size>0;}});
}
module.exports={createGroupCliHandoff,GROUP_DRAFT_CRITERIA,sameOptionalCli,verifyConfiguredCli,exactReceipt};
