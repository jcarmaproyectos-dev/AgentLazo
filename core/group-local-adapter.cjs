'use strict';
// Uses the SINGLE existing local engine, never an independent network client.
// The coordinator and main own admission/consent. No renderer-supplied tool definitions.
const MIN=6*2**30,MAX=16*1024,HYBRID_TTL=2000;
const {groupReadToolDefinitions,isGroupReadToolSession}=require('./local-tools.cjs');
const {validateGroupToolPayload}=require('./local-ollama.cjs');
const {validateGroupToolReceipts}=require('./group-tool-receipts.cjs');
const {isLocalConfig,resolveGroupLocalOptions,isGroupLocalOptions,validateGroupLocalPayload}=require('./group-local-settings.cjs');
const invalid=()=>{throw Error('Generación de equipo no disponible')};
const ramOK=s=>s?.connected===true&&Number.isFinite(s.ram?.free)&&s.ram.free>=MIN&&Array.isArray(s.loaded);
function createGroupLocalAdapter({engine,epoch,active,clock=Date.now}){
 const owned=new Map();let lastTerminalModel=null;
 function guard(e,allowed=()=>true){if(epoch()!==e||active()!==true||typeof allowed!=="function"||allowed()!==true)invalid()}
 function checkMessages(ms){
  if(!Array.isArray(ms)||!ms.length||ms.length>16||ms.at(-1)?.role!=='user')invalid();
  let total=0;for(const m of ms){if(!m||typeof m!=='object'||Array.isArray(m)||Object.keys(m).some(k=>!['role','content'].includes(k))||!['system','user','assistant'].includes(m.role)||typeof m.content!=='string')invalid();total+=Buffer.byteLength(m.content);if(total>MAX)invalid()}
 }
 function truncateUtf8(str,maxBytes){
  const normalized=str.replace(/\r\n/g,'\n');
  const buf=Buffer.from(normalized,'utf8');
  if(buf.length<=maxBytes)return {text:normalized,over:false};
  let cut=maxBytes;
  if(cut>0&&(buf[cut]&0xc0)===0x80){
   let lead=cut-1;
   while(lead>0&&(buf[lead]&0xc0)===0x80)lead--;
   const b=buf[lead];
   const len=b<0x80?1:(b&0xe0)===0xc0?2:(b&0xf0)===0xe0?3:(b&0xf8)===0xf0?4:1;
   if(lead+len>maxBytes)cut=lead;
  }else if(cut>0&&buf[cut-1]>=0xc0){
   const b=buf[cut-1];
   const len=(b&0xe0)===0xc0?2:(b&0xf0)===0xe0?3:(b&0xf8)===0xf0?4:1;
   if(cut-1+len>maxBytes)cut=cut-1;
  }
  return {text:buf.subarray(0,cut).toString('utf8'),over:true};
 }
 function sanitized(j,id,tools=false){
  if(!j||j.id!==id||!['running','cancelling','complete','cancelled','error'].includes(j.status))invalid();
  const raw=typeof j.content==='string'?j.content:'';
  const {text:content,over}=truncateUtf8(raw,MAX);
  const metrics={};
  if(typeof j.metrics?.doneReason==='string'&&['stop','length'].includes(j.metrics.doneReason))metrics.doneReason=j.metrics.doneReason;
  for(const k of ['total_duration','load_duration','prompt_eval_count','prompt_eval_duration','eval_count','eval_duration','tokensPerSecond'])if(Number.isFinite(j.metrics?.[k])&&j.metrics[k]>=0)metrics[k]=j.metrics[k];
  const receipts=j.toolEvents;
  if(tools){if(!validateGroupToolReceipts(receipts))invalid();}
  else if(receipts!==undefined&&(!Array.isArray(receipts)||receipts.length))invalid();
  return {id,status:j.status,content,truncated:over||j.truncated===true,metrics,elapsedMs:Number.isFinite(j.elapsedMs)&&j.elapsedMs>=0?j.elapsedMs:0,...(tools?{toolEvents:receipts.map(({tool,ok,call,bytes})=>({tool,ok,call,bytes}))}:{}),...(j.status==='error'?{error:'La generación local no terminó correctamente'}:{})};
 }
 function requireJob(id){if(typeof id!=='string'||!owned.has(id))invalid();return owned.get(id)}
 // Read-only, synchronous proof: never probes, starts, unloads or returns raw
 // provider metadata. A previously observed job cannot replay a lost proof.
 function hybridState(id){
  const j=owned.get(id);if(!j||j.tools||j.hybridLost||!j.hybridSeen)return 'unknown';
  try{const current=engine.current,now=clock();
   if(current!==null&&(current?.id!==id||current!==j.hybridCurrent)){j.hybridLost=true;return 'unknown';}
   if(j.hybridDraining||current===null||current.status==='cancelling'||['complete','error','cancelled'].includes(current.status)){j.hybridDraining=true;return 'draining';}
   if(current.status!=='running'||epoch()!==j.epoch||active()!==true||j.allowed()!==true||!Number.isSafeInteger(now)||now<j.hybridAt||now-j.hybridAt>=HYBRID_TTL){j.hybridLost=true;return 'unknown';}
   return 'ready';
  }catch{j.hybridLost=true;return 'unknown';}
 }
 function observeHybrid(id,job,j,state){
  if(job.tools||job.hybridLost||job.hybridDraining)return;
  if(job.hybridSeen&&hybridState(id)!=='ready')return;
  const now=clock(),current=engine.current;
  const ok=j.status==='running'&&current?.id===id&&current.status==='running'&&epoch()===job.epoch&&active()===true&&job.allowed()===true&&ramOK(state)&&state.loaded.length===1&&state.loaded[0]?.name===job.model&&Number.isSafeInteger(now)&&now>=0;
  if(ok){if(!job.hybridSeen)job.hybridCurrent=current;job.hybridSeen=true;job.hybridAt=now;}else if(job.hybridSeen)job.hybridLost=true;
 }
 return {
  async start({model,messages,agent,expectedDigest,isAllowed=()=>true,checkReference,toolSession,effectiveLocalOptions}){
   const e=epoch();guard(e,isAllowed);
   if(agent?.engine!=='ollama'||model!==agent.model||typeof model!=='string'||model.length>180||/(?:^|[:/_.-])cloud(?:$|[:/_.-])/i.test(model)||typeof expectedDigest!=='string'||!/^[a-f0-9]{64}$/i.test(expectedDigest))invalid();
   checkMessages(messages);
   const tools=toolSession!==undefined;
   if(tools&&(!isGroupReadToolSession(toolSession)||typeof checkReference!=='function'||validateGroupToolPayload(messages)!==true))invalid();
   const configured=Object.hasOwn(agent,'localConfig');
   if(configured&&(!isLocalConfig(agent.localConfig,model)||agent.localConfig.digest.toLowerCase()!==expectedDigest.toLowerCase()||effectiveLocalOptions===undefined))invalid();
   if(effectiveLocalOptions!==undefined&&!isGroupLocalOptions(effectiveLocalOptions,tools))invalid();
   const approved=effectiveLocalOptions===undefined?undefined:Object.freeze({...effectiveLocalOptions});
   const selection={engine:agent.engine,model:agent.model,...(configured?{localConfig:{model:agent.localConfig.model,digest:agent.localConfig.digest,options:{...agent.localConfig.options}}}:{})};
   if(configured&&!tools)validateGroupLocalPayload(messages,approved);
   const toolExecute=tools?toolSession.execute.bind(toolSession):null,toolCounts=tools?toolSession.counts.bind(toolSession):null;
   let before=await engine.status();guard(e,isAllowed);if(!ramOK(before))invalid();
   // keep_alive:0 should release our previous target. Wait briefly for natural release, never unload someone else.
   for(let n=0;before.loaded.length===1&&before.loaded[0].name===lastTerminalModel&&n<6;n++){await new Promise(r=>setTimeout(r,500));guard(e,isAllowed);before=await engine.status();guard(e,isAllowed);if(!ramOK(before))invalid();}
   if(before.loaded.length)invalid();
   const actual=await engine.inspect(model,()=>guard(e,isAllowed));guard(e,isAllowed);
   if(actual.name!==model||typeof actual.digest!=='string'||actual.digest.toLowerCase()!==expectedDigest.toLowerCase()||!actual.capabilities.includes('completion')||(tools&&!actual.capabilities.includes('tools'))||!Number.isFinite(actual.size)||actual.size>before.ram.free*.8)invalid();
   const after=await engine.status();guard(e,isAllowed);if(!ramOK(after)||after.loaded.length||actual.size>after.ram.free*.8)invalid();
   const options=resolveGroupLocalOptions(selection,actual,tools);
   if(approved&&(Object.keys(approved).length!==Object.keys(options).length||Object.keys(options).some(k=>!Object.hasOwn(approved,k)||approved[k]!==options[k])))invalid();
   if(configured&&!tools)validateGroupLocalPayload(messages,options);
   const checkBeforePost=checkReference===undefined?undefined:()=>{guard(e,isAllowed);if(typeof checkReference!=="function")invalid();const result=checkReference();if(result&&typeof result.then==='function')Promise.resolve(result).catch(()=>{});if(result!==true)invalid();guard(e,isAllowed);return true;};if(checkBeforePost)checkBeforePost();guard(e,isAllowed);
   let trustedTools;
   if(tools){
    // Definitions are the fixed canonical three; no renderer options and no
    // read_skill_reference. The captured reference/root check runs before each
    // read, not per streamed token; the underlying tools retain their path pin.
    trustedTools=Object.freeze({definitions:groupReadToolDefinitions(),counts:()=>toolCounts(),execute:(name,args)=>{checkBeforePost();return toolExecute(name,args);}});
   }
   const id=await engine.start({model,messages,options},trustedTools,expectedDigest,()=>epoch()===e&&active()===true&&isAllowed()===true,checkBeforePost);
   owned.set(id,{model,epoch:e,allowed:isAllowed,tools,hybridSeen:false,hybridLost:false,hybridDraining:false,hybridAt:null,hybridCurrent:null});while(owned.size>16)owned.delete(owned.keys().next().value);
   if(epoch()!==e||active()!==true||isAllowed()!==true){try{engine.cancel(id)}catch{/* coordinator observes actual status */}}
   return id;
  },
  async poll(id){
   const job=requireJob(id);let j;try{j=engine.poll(id);if(j?.id!==id)invalid();
   if(j.status==='running'){
    const state=await engine.status();
    observeHybrid(id,job,j,state);
    if(epoch()!==job.epoch||active()!==true||job.allowed()!==true||!ramOK(state)||state.loaded.some(m=>m.name!==job.model))j=engine.cancel(id);
   }}catch(e){if(job.hybridSeen)job.hybridLost=true;throw e;}
   if(["complete","error","cancelled"].includes(j.status))lastTerminalModel=job.model;return sanitized(j,id,job.tools);
  },
  async cancel(id){const job=requireJob(id);if(job.hybridSeen)job.hybridDraining=true;return sanitized(engine.cancel(id),id,job.tools)},
  hybridState,hybridReady:id=>hybridState(id)==='ready'
 };
}
module.exports={createGroupLocalAdapter};
