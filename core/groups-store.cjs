'use strict';
// Private, local group metadata/history. Main is the only writer. No execution,
// provider/network calls, renderer paths, credentials, or reusable approvals.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pinWorkspaceRoot,assertWorkspaceRoot}=require('./local-tools.cjs');
const {validateGroupToolReceipts}=require('./group-tool-receipts.cjs');
const {isLocalConfig,isGroupLocalOptions}=require('./group-local-settings.cjs');
const {isCliConfig}=require('./cli-profile-settings.cjs');
const MAX={agents:32,rooms:64,participants:8,targets:4,messages:200,turns:50,room:2*1024*1024,global:32*1024*1024,input:8192,reply:16384};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HASH=/^[a-f0-9]{64}$/,ALIAS=/^[a-z][a-z0-9_-]{1,23}$/,COLOR=/^#[0-9a-f]{6}$/i;
const CONTROL=/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;
const ENGINES=['ollama','codex','agy'],TERMINAL=['succeeded','partial','failed','cancelled','interrupted','rejected','cli_pending'];
const STATES=['queued','running','cancel_requested',...TERMINAL];
const TRANS={queued:['running','cancelled','rejected'],running:['succeeded','partial','failed','cancel_requested','interrupted'],cancel_requested:['cancelled','interrupted']};
const A_FIELDS=['id','revision','alias','label','color','engine','model','role','enabled'];
const A_USER=[...A_FIELDS.slice(2),'localConfig','cliConfig'];
const M_NUM=['total_duration','load_duration','prompt_eval_count','prompt_eval_duration','eval_count','eval_duration','tokensPerSecond','tokens_per_second'];
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const plain=o=>o&&typeof o==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(o));
class GroupError extends Error{constructor(message='Guardado de grupos no disponible'){super(message);}}
const ok=(v,m='Datos de grupos no válidos')=>{if(!v)throw new GroupError(m);};
const guard=fn=>{try{return fn()}catch(e){if(e instanceof GroupError)throw e;throw new GroupError();}};
const exact=(v,allowed,required=allowed)=>plain(v)&&Object.keys(v).every(k=>allowed.includes(k))&&required.every(k=>own(v,k));
const copy=x=>JSON.parse(JSON.stringify(x));
const size=x=>Buffer.byteLength(JSON.stringify(x),'utf8');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':plain(x)?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
const stamp=x=>Number.isSafeInteger(x)&&x>=0;
const rev=x=>Number.isSafeInteger(x)&&x>=1;
const uuid=x=>typeof x==='string'&&UUID.test(x);
const hash=x=>typeof x==='string'&&HASH.test(x);
function str(x,{chars,bytes=chars*4,min=1,trim=true}){
 return typeof x==='string'&&x.length<=chars&&Buffer.byteLength(x)<=bytes&&x.length>=min&&(!trim||x.trim().length>=min)&&!CONTROL.test(x)&&!/\r/.test(x);
}
function agentValid(a){
 ok(exact(a,[...A_FIELDS,'localConfig','cliConfig'],A_FIELDS)&&uuid(a.id)&&rev(a.revision)&&typeof a.alias==='string'&&ALIAS.test(a.alias)&&a.alias!=='todos'&&str(a.label,{chars:60})&&typeof a.color==='string'&&COLOR.test(a.color)&&ENGINES.includes(a.engine)&&typeof a.enabled==='boolean'&&str(a.role,{chars:1000,min:0,trim:false}));
 ok((a.model===null&&a.engine!=='ollama')||typeof a.model==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,159}$/.test(a.model)&&!a.model.includes('..'),'Modelo no válido');
 if(own(a,'localConfig'))ok(a.engine==='ollama'&&isLocalConfig(a.localConfig,a.model),'Configuración local no válida');
 if(own(a,'cliConfig'))ok(a.engine!=='ollama'&&!own(a,'localConfig')&&isCliConfig(a.cliConfig,a.engine,a.model),'Configuración CLI no válida');
}
function roomValid(r){
 ok(exact(r,['id','revision','title','workspaceId','participantIds','createdAt','kind','directAgentId','archivedAt','memberSince'],['id','revision','title','workspaceId','participantIds','createdAt']));
 ok(uuid(r.id)&&rev(r.revision)&&str(r.title,{chars:80})&&stamp(r.createdAt)&&Array.isArray(r.participantIds)&&r.participantIds.length>=1&&r.participantIds.length<=MAX.participants&&r.participantIds.every(uuid)&&new Set(r.participantIds).size===r.participantIds.length);
 if(own(r,'kind'))ok(r.kind==='group'||r.kind==='direct','Tipo de sala no válido');
 if(r.kind==='direct'){
  ok(own(r,'directAgentId')&&uuid(r.directAgentId)&&r.participantIds.length===1&&r.participantIds[0]===r.directAgentId,'Chat individual no válido');
  ok(r.workspaceId===null||uuid(r.workspaceId),'Espacio de chat individual no válido');
 }else{
  ok(!own(r,'directAgentId')&&uuid(r.workspaceId),'Sala grupal no válida');
 }
 if(own(r,'archivedAt'))ok(stamp(r.archivedAt),'Fecha de archivo no válida');
 if(own(r,'memberSince')){
  ok(plain(r.memberSince),'Registro de ingreso no válido');
  for(const [k,v] of Object.entries(r.memberSince))ok(uuid(k)&&r.participantIds.includes(k)&&stamp(v),'Registro de ingreso no válido');
 }
}
const TURN_FIELDS=['id','roomId','state','targets','createdAt','updatedAt','digest','contextDigest','userMessageId'];
const COMMIT_FIELDS=['roomId','expectedRevision','expectedSeq','text','digest','recipients','contextDigest'];
function skillRefValid(v){
 ok(exact(v,['id','name','digest','scope'])&&hash(v.id)&&v.id.length===64&&v.digest===v.id&&typeof v.name==='string'&&v.name.length<=64&&v.name.trim()===v.name&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v.name)&&v.scope==='local_only','Referencia de skill local no válida');
}
function metricsValid(m,success=false){
 ok(exact(m,['verified','done','doneReason',...M_NUM],success?['verified','done','doneReason']:[]));
 if(own(m,'verified'))ok(typeof m.verified==='boolean');
 if(own(m,'done'))ok(typeof m.done==='boolean');
 if(own(m,'doneReason'))ok(['stop','length','cancelled','unknown'].includes(m.doneReason));
 for(const k of M_NUM)if(own(m,k))ok(typeof m[k]==='number'&&Number.isFinite(m[k])&&m[k]>=0&&m[k]<=1e15);
 if(success)ok(m.verified===true&&m.done===true&&m.doneReason==='stop','Falta cierre verificado');
}
function reasonValid(r){return typeof r==='string'&&/^[a-z][a-z0-9_-]{0,63}$/.test(r);}
function aggregate(targets){
 const a=targets.map(t=>t.state);
 if(a.includes('cancel_requested'))return 'cancel_requested';
 if(a.includes('running'))return 'running';
 if(a.includes('queued'))return 'queued';
 if(a.every(x=>x==='succeeded'))return 'succeeded';
 if(a.every(x=>x==='interrupted'))return 'interrupted';
 if(a.every(x=>x==='cancelled'))return 'cancelled';
 if(a.every(x=>x==='rejected'))return 'rejected';
 if(a.every(x=>x==='failed'||x==='rejected'))return 'failed';
 return 'partial';
}
function targetValid(t){
 ok(exact(t,['agentId','agentRevision','alias','label','engine','model','state','reason','responseId','metrics','readTools','toolReceipts','localExecution','cliConfig'],['agentId','agentRevision','alias','label','engine','model','state']));
 // Validate immutable presentation/model snapshot using the same profile validators.
 agentValid({id:t.agentId,revision:t.agentRevision,alias:t.alias,label:t.label,color:'#000000',engine:t.engine,model:t.model,role:'',enabled:true});
 ok(STATES.includes(t.state)&&(t.engine==='ollama'?t.state!=='cli_pending':(t.state==='cli_pending'||t.engine==='codex'||t.engine==='agy')));
 if(own(t,'readTools'))ok(t.readTools===true&&t.engine==='ollama','Alcance de herramientas no válido');
 if(own(t,'localExecution'))ok(t.engine==='ollama'&&exact(t.localExecution,['modelDigest','options'])&&hash(t.localExecution.modelDigest)&&isGroupLocalOptions(t.localExecution.options,t.readTools===true),'Parámetros locales no válidos');
 if(own(t,'cliConfig'))ok(t.engine!=='ollama'&&!own(t,'localExecution')&&isCliConfig(t.cliConfig,t.engine,t.model),'Configuración CLI no válida');
 if(own(t,'toolReceipts'))ok(t.readTools===true&&['succeeded','partial','failed','cancelled','interrupted'].includes(t.state)&&validateGroupToolReceipts(t.toolReceipts),'Recibos de herramientas no válidos');
 if(own(t,'reason'))ok(reasonValid(t.reason));
 if(own(t,'responseId'))ok(uuid(t.responseId)&&['succeeded','partial'].includes(t.state));
 if(own(t,'metrics'))metricsValid(t.metrics,t.state==='succeeded');
 if(t.state==='succeeded')ok(own(t,'responseId')&&own(t,'metrics'));if(t.readTools===true&&t.state==='partial')ok(!own(t,'responseId')&&t.reason==='length'&&t.metrics?.verified===true&&t.metrics?.done===true&&t.metrics?.doneReason==='length','Resultado parcial de herramientas solo admite metadatos');
}
function dataValid(d){
 ok(exact(d,['agents','rooms'])&&Array.isArray(d.agents)&&d.agents.length<=MAX.agents&&Array.isArray(d.rooms)&&d.rooms.length<=MAX.rooms);
 const ids=new Set(),aliases=new Set(),digests=new Set(),directAgents=new Set();
 const unique=x=>{ok(!ids.has(x));ids.add(x);};
 for(const a of d.agents){agentValid(a);unique(a.id);ok(!aliases.has(a.alias));aliases.add(a.alias);}
 const agentIds=new Set(d.agents.map(a=>a.id));
 for(const entry of d.rooms){
  ok(exact(entry,['room','messages','turns','seq'])&&size(entry)<=MAX.room);
  const {room,messages,turns,seq}=entry;roomValid(room);unique(room.id);ok(room.participantIds.every(i=>agentIds.has(i)));
  if(room.kind==='direct'){ok(agentIds.has(room.directAgentId)&&!directAgents.has(room.directAgentId),'Chat individual duplicado o huérfano');directAgents.add(room.directAgentId);}
  ok(Array.isArray(messages)&&messages.length<=MAX.messages&&Array.isArray(turns)&&turns.length<=MAX.turns&&seq===messages.length);
  const msgMap=new Map();
  for(let i=0;i<messages.length;i++){
   const m=messages[i],common=['id','seq','turnId','author','text','state','createdAt'];
   ok(uuid(m?.id)&&m.seq===i+1&&uuid(m.turnId)&&stamp(m.createdAt));unique(m.id);msgMap.set(m.id,m);
   if(m.author?.kind==='user'){ok(exact(m,common)&&exact(m.author,['kind','label'])&&m.author.label==='Tú'&&m.state==='sent'&&str(m.text,{chars:4000,bytes:MAX.input}));}
   else{ok(exact(m,[...common,'engine','model'])&&exact(m.author,['kind','id','alias','label'])&&m.author.kind==='agent'&&uuid(m.author.id)&&typeof m.author.alias==='string'&&ALIAS.test(m.author.alias)&&str(m.author.label,{chars:60})&&ENGINES.includes(m.engine)&&(m.engine==='ollama'?typeof m.model==='string':(m.model===null||typeof m.model==='string'))&&['succeeded','partial'].includes(m.state)&&str(m.text,{chars:MAX.reply,bytes:MAX.reply}));}
  }
  const claimed=new Set();
  for(const t of turns){
   ok(exact(t,[...TURN_FIELDS,'skillRef'],TURN_FIELDS)&&uuid(t.id)&&t.roomId===room.id&&hash(t.digest)&&hash(t.contextDigest)&&stamp(t.createdAt)&&stamp(t.updatedAt)&&Array.isArray(t.targets)&&t.targets.length>=1&&t.targets.length<=MAX.targets);
   if(own(t,'skillRef')){skillRefValid(t.skillRef);ok(t.targets.some(x=>x.engine==='ollama'),'Skill requiere un destinatario local');}
   unique(t.id);ok(!digests.has(t.digest));digests.add(t.digest);
   ok(!claimed.has(t.userMessageId));claimed.add(t.userMessageId);
   const user=msgMap.get(t.userMessageId);ok(user?.turnId===t.id&&user.author.kind==='user');
   const targetIds=new Set();
   for(const target of t.targets){
    targetValid(target);ok(agentIds.has(target.agentId)&&(!TERMINAL.includes(target.state)?room.participantIds.includes(target.agentId):true)&&!targetIds.has(target.agentId));targetIds.add(target.agentId);
    if(target.responseId){ok(!claimed.has(target.responseId));claimed.add(target.responseId);const m=msgMap.get(target.responseId);ok(m?.turnId===t.id&&m.author.id===target.agentId&&m.author.alias===target.alias&&m.author.label===target.label&&m.state===target.state&&m.engine===target.engine&&m.model===target.model);}
   }
   if(t.targets.some(x=>own(x,'localExecution')))ok(t.targets.filter(x=>x.engine==='ollama').every(x=>own(x,'localExecution')),'Instantánea local incompleta');
   ok(t.targets.filter(x=>x.readTools===true).length<=1,'Solo un destinatario con herramientas');ok(t.state===aggregate(t.targets));
  }
  ok(claimed.size===messages.length);
 }
 ok(size(d)<=MAX.global-1024,'Límite de almacenamiento');
}
const eqPath=(a,b)=>(process.platform==='win32'||process.platform==='darwin')?a.toLowerCase()===b.toLowerCase():a===b;
const same=(a,b)=>a.ino===b.ino&&a.dev===b.dev&&a.ino!==0n&&a.birthtimeNs===b.birthtimeNs;
const changed=(a,b)=>!same(a,b)||a.size!==b.size||a.mtimeNs!==b.mtimeNs||a.ctimeNs!==b.ctimeNs;
function createGroupsStore({root,workspaceExists,clock=Date.now,id=crypto.randomUUID}={}){
 return guard(()=>{
  ok(typeof root==='string'&&path.isAbsolute(root)&&path.resolve(root)===root&&!root.startsWith('\\\\')&&typeof workspaceExists==='function'&&typeof clock==='function'&&typeof id==='function');
  const parent=path.dirname(root),parentPin=pinWorkspaceRoot(parent);
  try{fs.mkdirSync(root,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
  assertWorkspaceRoot(parent,parentPin);
  const pin=pinWorkspaceRoot(root),file=path.join(root,'groups-v1.json');
  const rootOK=()=>assertWorkspaceRoot(root,pin);
  const now=()=>{const n=clock();ok(stamp(n));return n;};
  const newId=()=>{const n=id();ok(uuid(n));return n;};
  function stat(p){rootOK();const a=fs.lstatSync(p,{bigint:true});ok(a.isFile()&&!a.isSymbolicLink()&&a.nlink===1n&&a.ino!==0n&&eqPath(fs.realpathSync.native(p),p),'Fichero de grupos no válido');rootOK();return a;}
  function raw(){
   const a=stat(file);ok(a.size<=BigInt(MAX.global),'Límite de almacenamiento');
   const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
   try{
    const b=fs.fstatSync(fd,{bigint:true});ok(b.isFile()&&b.nlink===1n&&!changed(a,b));rootOK();
    const buf=Buffer.alloc(Number(a.size));let n=0;while(n<buf.length){const got=fs.readSync(fd,buf,n,Math.min(65536,buf.length-n),n);ok(got>0);n+=got;}
    const end=fs.fstatSync(fd,{bigint:true});ok(end.nlink===1n&&!changed(a,end)&&!changed(a,stat(file)));rootOK();
    const obj=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf));
    ok(exact(obj,['version','checksum','data'])&&obj.version===1&&hash(obj.checksum)&&sha(canonical(obj.data))===obj.checksum,'Almacenamiento de grupos no válido');
    dataValid(obj.data);return {data:obj.data,st:a,checksum:obj.checksum};
   }finally{fs.closeSync(fd);}
  }
  function save(d,prior){
   rootOK();dataValid(d);
   const payload={version:1,checksum:sha(canonical(d)),data:d};const buf=Buffer.from(JSON.stringify(payload));ok(buf.length<=MAX.global);
   const tmp=path.join(root,'.pending-'+crypto.randomUUID());let opened=false,st;
   try{
    const fd=fs.openSync(tmp,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|(fs.constants.O_NOFOLLOW||0),0o600);opened=true;
    try{st=fs.fstatSync(fd,{bigint:true});ok(st.isFile()&&st.nlink===1n&&same(st,stat(tmp)));fs.writeFileSync(fd,buf);fs.fsyncSync(fd);const end=fs.fstatSync(fd,{bigint:true});ok(end.nlink===1n&&same(end,st)&&end.size===BigInt(buf.length)&&!changed(end,stat(tmp)));st=end;}finally{fs.closeSync(fd);}
    rootOK();ok(!changed(st,stat(tmp)));
    if(prior){const current=raw();ok(!changed(prior.st,current.st)&&prior.checksum===current.checksum,'Guardado cambiado');}
    else{try{fs.lstatSync(file);ok(false,'Guardado existente');}catch(e){if(e.code!=='ENOENT')throw e;}}
    rootOK();fs.renameSync(tmp,file);opened=false;
    const verified=raw();ok(verified.checksum===payload.checksum&&same(st,verified.st),'No se pudo verificar el guardado');rootOK();
   }finally{if(opened){try{rootOK();if(st&&same(st,stat(tmp)))fs.unlinkSync(tmp);}catch{}}}
  }
  try{raw();}catch(e){
   // A missing file may initialize only a new/empty private directory. Corrupt
   // state and leftover temporaries are never silently overwritten.
   let missing=false;try{fs.lstatSync(file);}catch(x){missing=x.code==='ENOENT';}
   if(!missing)throw e;
   rootOK();const d=fs.opendirSync(root);try{ok(d.readSync()===null,'Almacenamiento de grupos incompleto');}finally{d.closeSync();}
   save({agents:[],rooms:[]},null);
  }
  const getRoom=(d,rid)=>{ok(uuid(rid));const r=d.rooms.find(x=>x.room.id===rid);ok(r,'Sala desconocida');return r;};
  const get=(d,tid)=>{ok(uuid(tid));for(const r of d.rooms){const t=r.turns.find(x=>x.id===tid);if(t)return {r,t};}throw new GroupError('Turno desconocido');};
  const read=fn=>guard(()=>copy(fn(raw().data)));
  const mutate=fn=>guard(()=>{const snapshot=raw(),d=snapshot.data;const output=fn(d);save(d,snapshot);return copy(output);});
  function makeDirectRoom(d,agent){
   const room={id:newId(),revision:1,title:agent.label,workspaceId:null,participantIds:[agent.id],createdAt:now(),kind:'direct',directAgentId:agent.id};
   roomValid(room);d.rooms.push({room,messages:[],turns:[],seq:0});return room;
  }
  function listAgents(){return read(d=>d.agents);}
  function createAgent(input,opts={}){return mutate(d=>{
   ok(exact(input,A_USER,['alias','label','engine','model'])&&d.agents.length<MAX.agents);
   const a={id:newId(),revision:1,alias:input.alias,label:input.label,color:own(input,'color')?input.color:'#64748b',engine:input.engine,model:input.model,role:own(input,'role')?input.role:'',enabled:own(input,'enabled')?input.enabled:true,...(own(input,'localConfig')?{localConfig:input.localConfig}:{}),...(own(input,'cliConfig')?{cliConfig:input.cliConfig}:{})};agentValid(a);ok(!d.agents.some(x=>x.alias===a.alias),'Alias ya utilizado');d.agents.push(a);
   if(opts?.createDirect===true&&d.rooms.length<MAX.rooms)makeDirectRoom(d,a);
   return a;
  });}
  function updateAgent(aid,expectedRevision,patch){return mutate(d=>{
   ok(uuid(aid)&&rev(expectedRevision)&&exact(patch,A_USER,[])&&Object.keys(patch).length>0);
   const i=d.agents.findIndex(a=>a.id===aid);ok(i>=0&&d.agents[i].revision===expectedRevision,'Perfil cambiado');
   const prevLabel=d.agents[i].label;
   const a={...d.agents[i],...patch,revision:expectedRevision+1};if(own(patch,'localConfig')&&patch.localConfig===null)delete a.localConfig;if(own(patch,'cliConfig')&&patch.cliConfig===null)delete a.cliConfig;agentValid(a);ok(!d.agents.some(x=>x.id!==aid&&x.alias===a.alias),'Alias ya utilizado');d.agents[i]=a;
   if(a.label!==prevLabel){const dr=d.rooms.find(x=>x.room.kind==='direct'&&x.room.directAgentId===aid);if(dr&&dr.room.title===prevLabel){dr.room.title=a.label;dr.room.revision++;roomValid(dr.room);}}
   return a;
  });}
  function listRooms(){return read(d=>d.rooms.map(r=>r.room));}
  function createRoom(input){return mutate(d=>{
   ok(exact(input,['title','workspaceId','participantIds'])&&d.rooms.length<MAX.rooms);
   const room={id:newId(),revision:1,title:input.title,workspaceId:input.workspaceId,participantIds:input.participantIds,createdAt:now()};roomValid(room);
   ok(workspaceExists(room.workspaceId)===true,'Espacio desconocido');ok(room.participantIds.every(x=>d.agents.some(a=>a.id===x&&a.enabled)),'Participante no disponible');
   d.rooms.push({room,messages:[],turns:[],seq:0});return room;
  });}
  function ensureDirectRoom(agentId){return mutate(d=>{
   ok(uuid(agentId),'Perfil no válido');
   const agent=d.agents.find(x=>x.id===agentId);ok(agent,'Perfil desconocido');
   const existing=d.rooms.find(x=>x.room.kind==='direct'&&x.room.directAgentId===agentId);
   if(existing)return existing.room;
   ok(d.rooms.length<MAX.rooms,'Límite de salas alcanzado');
   return makeDirectRoom(d,agent);
  });}
  function ensureDirectRoomsForAll(){return guard(()=>{
   const prior=raw(),d=prior.data;let created=0;
   for(const a of d.agents){
    if(d.rooms.some(x=>x.room.kind==='direct'&&x.room.directAgentId===a.id))continue;
    if(d.rooms.length>=MAX.rooms)break;
    makeDirectRoom(d,a);created++;
   }
   if(created)save(d,prior);return created;
  });}
  function hasActiveTurn(entry){
   return entry.turns.some(t=>t.targets.some(x=>!TERMINAL.includes(x.state)));
  }
  function updateRoom(roomId,expectedRevision,patch){return mutate(d=>{
   ok(uuid(roomId)&&rev(expectedRevision)&&exact(patch,['title','participantIds','workspaceId','archived'],[])&&Object.keys(patch).length>0,'Actualización de sala no válida');
   const entry=getRoom(d,roomId);
   ok(entry.room.revision===expectedRevision,'La sala ha cambiado; actualiza antes de editar');
   ok(!hasActiveTurn(entry),'No se puede modificar una sala con un turno activo');
   const next=copy(entry.room);
   if(own(patch,'title')){ok(str(patch.title,{chars:80}),'Nombre de sala no válido');next.title=patch.title;}
   if(own(patch,'workspaceId')){
    if(next.kind==='direct')ok(patch.workspaceId===null||(uuid(patch.workspaceId)&&workspaceExists(patch.workspaceId)===true),'Espacio de trabajo no válido');
    else ok(uuid(patch.workspaceId)&&workspaceExists(patch.workspaceId)===true,'Espacio de trabajo no válido');
    next.workspaceId=patch.workspaceId;
   }
   if(own(patch,'participantIds')){
    ok(next.kind!=='direct','No se pueden cambiar los integrantes de un chat individual');
    ok(Array.isArray(patch.participantIds)&&patch.participantIds.length>=1&&patch.participantIds.length<=MAX.participants&&patch.participantIds.every(uuid)&&new Set(patch.participantIds).size===patch.participantIds.length,'Lista de integrantes no válida');
    const prevIds=new Set(entry.room.participantIds);
    for(const pid of patch.participantIds){
     const ag=d.agents.find(x=>x.id===pid);
     ok(ag,'Perfil desconocido');
     if(!prevIds.has(pid))ok(ag.enabled===true,'Solo se pueden añadir perfiles habilitados');
    }
    const nextSince={...(next.memberSince||{})};
    for(const pid of Object.keys(nextSince))if(!patch.participantIds.includes(pid))delete nextSince[pid];
    for(const pid of patch.participantIds)if(!prevIds.has(pid)&&entry.seq>0)nextSince[pid]=entry.seq;
    if(Object.keys(nextSince).length>0)next.memberSince=nextSince;else delete next.memberSince;
    next.participantIds=[...patch.participantIds];
   }
   if(own(patch,'archived')){
    ok(typeof patch.archived==='boolean','Estado de archivo no válido');
    if(patch.archived){if(!own(next,'archivedAt'))next.archivedAt=now();}
    else delete next.archivedAt;
   }
   next.revision=expectedRevision+1;
   roomValid(next);
   entry.room=next;
   return next;
  });}
  function deleteRoom(roomId,expectedRevision){return mutate(d=>{
   ok(uuid(roomId)&&rev(expectedRevision),'Solicitud de eliminación no válida');
   const idx=d.rooms.findIndex(x=>x.room.id===roomId);ok(idx>=0,'Sala desconocida');
   const entry=d.rooms[idx];
   ok(entry.room.kind!=='direct','Los chats individuales no se eliminan; puedes archivarlos');
   ok(entry.room.revision===expectedRevision,'La sala ha cambiado; actualiza antes de eliminar');
   ok(!hasActiveTurn(entry),'No se puede eliminar una sala con un turno activo');
   d.rooms.splice(idx,1);
   return {deleted:true,id:roomId};
  });}
  function readRoom(rid){return read(d=>getRoom(d,rid));}
  function getTurn(tid){return read(d=>get(d,tid).t);}
  function addMessage(r,m){ok(r.messages.length<MAX.messages,'Límite de mensajes');const msg={id:newId(),seq:++r.seq,...m};r.messages.push(msg);return msg.id;}
  function commitTurn(input){return mutate(d=>{
   ok(exact(input,[...COMMIT_FIELDS,'skillRef','toolAgentId','localExecutions','directCli'],COMMIT_FIELDS)&&rev(input.expectedRevision)&&stamp(input.expectedSeq)&&str(input.text,{chars:4000,bytes:MAX.input})&&hash(input.digest)&&hash(input.contextDigest)&&Array.isArray(input.recipients)&&input.recipients.length>=1&&input.recipients.length<=MAX.targets);
   if(own(input,'directCli'))ok(typeof input.directCli==='boolean','Marca directCli inválida');
   const directCli=input.directCli===true;
   if(own(input,'skillRef')){skillRefValid(input.skillRef);ok(input.recipients.some(x=>x?.engine==='ollama'),'Skill requiere un destinatario local');}
   if(own(input,'toolAgentId'))ok(uuid(input.toolAgentId)&&input.recipients.some(x=>x?.id===input.toolAgentId&&x.engine==='ollama'&&x.enabled===true),'Destinatario de herramientas no válido');
   const r=getRoom(d,input.roomId);ok(r.room.revision===input.expectedRevision&&r.seq===input.expectedSeq,'Sala o contexto cambiado');
   ok(!own(r.room,'archivedAt'),'La sala está archivada');
   if(r.room.workspaceId!==null)ok(workspaceExists(r.room.workspaceId)===true,'Espacio desconocido');
   else ok(!own(input,'skillRef')&&!own(input,'toolAgentId'),'Selecciona un espacio de trabajo para usar skills o herramientas');
   ok(r.turns.length<MAX.turns&&!d.rooms.some(x=>x.turns.some(t=>t.digest===input.digest)),'Turno ya admitido o límite de turnos');
   const localExecutions=new Map();
   if(own(input,'localExecutions')){
    ok(Array.isArray(input.localExecutions)&&input.localExecutions.length===input.recipients.filter(a=>a?.engine==='ollama').length,'Instantánea local incompleta');
    for(const e of input.localExecutions){
     ok(exact(e,['agentId','modelDigest','options'])&&uuid(e.agentId)&&hash(e.modelDigest)&&!localExecutions.has(e.agentId)&&isGroupLocalOptions(e.options,e.agentId===input.toolAgentId),'Parámetros locales no válidos');
     const profile=input.recipients.find(a=>a?.id===e.agentId);ok(profile?.engine==='ollama','Destinatario de configuración local no válido');
     const configured=own(profile,'localConfig');
     if(configured)ok(isLocalConfig(profile.localConfig,profile.model)&&profile.localConfig.digest.toLowerCase()===e.modelDigest,'Huella local no coincide');
     const overrides=configured?profile.localConfig.options:{},tools=e.agentId===input.toolAgentId;
     const defaults={temperature:0.2,num_ctx:8192,num_predict:256};
     for(const [k,v] of Object.entries(defaults)){
      if(tools&&['num_ctx','num_predict'].includes(k))continue; // independently fixed by isGroupLocalOptions
      ok(e.options[k]===(own(overrides,k)?overrides[k]:v),'Parámetros de perfil no coinciden');
     }
     for(const k of ['top_p','repeat_penalty'])ok(own(overrides,k)?e.options[k]===overrides[k]:!own(e.options,k),'Parámetros de muestreo no coinciden');
     // Fresh capabilities are verified by main/engine, not this store.
     // Only a supported disabled default or omission is allowed without override.
     ok(own(overrides,'think')?(overrides.think==='auto'?!own(e.options,'think'):e.options.think===overrides.think):(!own(e.options,'think')||e.options.think===false),'Parámetros de razonamiento no coinciden');
     localExecutions.set(e.agentId,{modelDigest:e.modelDigest,options:copy(e.options)});
    }
   }
   const unique=new Set(),targets=input.recipients.map(a=>{
    agentValid(a);const current=d.agents.find(x=>x.id===a.id);ok(current?.enabled&&r.room.participantIds.includes(a.id)&&!unique.has(a.id)&&canonical(current)===canonical(a),'Destinatario cambiado');
    if(a.engine==='ollama'&&own(input,'localExecutions'))ok(localExecutions.has(a.id),'Instantánea local incompleta');if(own(a,'localConfig'))ok(localExecutions.has(a.id),'Falta configuración local autorizada');
    unique.add(a.id);return {agentId:a.id,agentRevision:a.revision,alias:a.alias,label:a.label,engine:a.engine,model:a.model,state:(a.engine==='ollama'||directCli)?'queued':'cli_pending',...(input.toolAgentId===a.id?{readTools:true}:{}),...(localExecutions.has(a.id)?{localExecution:localExecutions.get(a.id)}:{}),...(own(a,'cliConfig')?{cliConfig:copy(a.cliConfig)}:{})};
   });
   // Reserve all possible response message slots at admission, including pending
   // locals from earlier admitted turns. No success can fail just due to count.
   const pending=r.turns.flatMap(t=>t.targets).filter(t=>!TERMINAL.includes(t.state)).length;
   ok(r.messages.length+pending+1+targets.filter(t=>t.engine==='ollama'||directCli).length<=MAX.messages,'Límite de mensajes');
   const tid=newId(),createdAt=now();const userMessageId=addMessage(r,{turnId:tid,author:{kind:'user',label:'Tú'},text:input.text,state:'sent',createdAt});
   const t={id:tid,roomId:r.room.id,state:aggregate(targets),targets,createdAt,updatedAt:createdAt,digest:input.digest,contextDigest:input.contextDigest,userMessageId,...(own(input,'skillRef')?{skillRef:copy(input.skillRef)}:{})};r.turns.push(t);
   // Reserve worst-case escaped response and metadata bytes before admission.
   const pendingBytes=entry=>entry.turns.flatMap(turn=>turn.targets).filter(y=>!TERMINAL.includes(y.state)).length*36000;
   ok(size(r)+pendingBytes(r)<=MAX.room && size(d)+d.rooms.reduce((n,entry)=>n+pendingBytes(entry),0)<=MAX.global-1024,'Límite de almacenamiento reservado');return t;
  });}
  function recordTarget(tid,aid,patch){return mutate(d=>{
   ok(uuid(aid)&&exact(patch,['state','reason','text','metrics','toolReceipts'],['state']));const {r,t}=get(d,tid);const target=t.targets.find(x=>x.agentId===aid);
   ok(target&&TRANS[target.state]?.includes(patch.state),'Transición de turno no válida');
   if(target.readTools===true&&patch.state==='partial')ok(!own(patch,'text')&&patch.reason==='length'&&patch.metrics?.verified===true&&patch.metrics?.done===true&&patch.metrics?.doneReason==='length','Resultado parcial de herramientas solo admite metadatos');if(own(patch,'toolReceipts'))ok(target.readTools===true&&['succeeded','partial','failed','cancelled','interrupted'].includes(patch.state)&&validateGroupToolReceipts(patch.toolReceipts),'Recibos de herramientas no válidos');
   if(own(patch,'reason'))ok(reasonValid(patch.reason));
   if(own(patch,'metrics')){ok(['succeeded','partial'].includes(patch.state));metricsValid(patch.metrics,patch.state==='succeeded');}
   if(own(patch,'text'))ok(['succeeded','partial'].includes(patch.state)&&str(patch.text,{chars:MAX.reply,bytes:MAX.reply}));
   if(patch.state==='succeeded')ok(own(patch,'text')&&own(patch,'metrics'),'Falta respuesta verificada');
   target.state=patch.state;delete target.reason;
   if(own(patch,'reason'))target.reason=patch.reason;if(own(patch,'metrics'))target.metrics=copy(patch.metrics);
   if(own(patch,'toolReceipts'))target.toolReceipts=copy(patch.toolReceipts);
   if(own(patch,'text'))target.responseId=addMessage(r,{turnId:t.id,author:{kind:'agent',id:target.agentId,alias:target.alias,label:target.label},text:patch.text,state:target.state,engine:target.engine,model:target.model,createdAt:now()});
   t.state=aggregate(t.targets);t.updatedAt=now();return t;
  });}
  function recoverInterrupted(){return guard(()=>{
   const prior=raw(),d=prior.data;let count=0;
   for(const r of d.rooms)for(const t of r.turns){let dirty=false;for(const x of t.targets)if(['queued','running','cancel_requested'].includes(x.state)){x.state='interrupted';x.reason='restart';dirty=true;count++;}if(dirty){t.state=aggregate(t.targets);t.updatedAt=now();}}
   if(count)save(d,prior);return count;
  });}
  return {listAgents,createAgent,updateAgent,listRooms,createRoom,ensureDirectRoom,ensureDirectRoomsForAll,updateRoom,deleteRoom,readRoom,commitTurn,recordTarget,getTurn,recoverInterrupted};
 });
}
module.exports={createGroupsStore};
