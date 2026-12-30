'use strict';
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { StringDecoder } = require('node:string_decoder');
const os = require('node:os');
const {groupReadToolDefinitions,isGroupReadToolSession}=require('./local-tools.cjs');
const {isGroupLocalOptions}=require('./group-local-settings.cjs');
const METRIC_LIMITS = Object.freeze({message:250000, context:600000, images: 4, imageBytes: 2*1024*1024, output: 1000000, line: 2000000});
const finite = n => typeof n === 'number' && Number.isFinite(n);
const obj = x => x && typeof x === 'object' && !Array.isArray(x);
const DIAG=Symbol('engine-diagnostic');
const DIAG_CODES=new Set(['stream_transport','stream_parse','tool_schema','context_budget','invalid_terminal','tool_budget','tool_receipt','tool_execution','ram_guard','time_limit','authorization_revoked','generation_error']);
const fail=(msg,code)=>{const e=new Error(msg);if(DIAG_CODES.has(code))e[DIAG]=code;throw e;};
const diagnostic=e=>DIAG_CODES.has(e?.[DIAG])?e[DIAG]:'generation_error';
const THINK_VALUES=Object.freeze([false,true,'off','low','medium','high','xhigh']);
function validateOptions(raw={}, caps=[], thinkingValues){ // third arg only from freshly inspected model
 if(!obj(raw))fail('Parámetros inválidos');
 const ranges={num_ctx:[1024,65536,true],temperature:[0,2,false],top_p:[0.05,1,false],num_predict:[1,65536,true],repeat_penalty:[0.5,2.5,false]};
 const options={num_ctx:4096}; // auto: use model default; never send an unlimited sentinel
 for(const [k,v] of Object.entries(raw)){
  if(k==='think'||k==='keep_alive')continue;
  if(k==='num_predict'&&(v===undefined||v===null||v==='auto'))continue;
  if(!Object.hasOwn(ranges,k))fail('Parámetro no permitido');
  const [min,max,integer]=ranges[k];
  if(!finite(v)||v<min||v>max||(integer&&!Number.isInteger(v)))fail('Parámetro fuera de rango: '+k);
  options[k]=v;
 }
 const ka=raw.keep_alive??'5m';
 if(![0,'0','1m','5m','10m','15m','30m'].includes(ka))fail('Tiempo de memoria no permitido');
 const out={options,keep_alive:ka==='0'?0:ka};
 if(raw.think!==undefined&&raw.think!==null&&raw.think!=='auto'){
  if(!caps.includes('thinking') || !THINK_VALUES.includes(raw.think)||(thinkingValues!==undefined&&(!Array.isArray(thinkingValues)||!thinkingValues.includes(raw.think))))fail('Razonamiento no soportado');
  out.think=raw.think;
 }
 return out;
}
function cloud(x){return typeof x==='string' && /(?:^|[:/_.-])cloud(?:$|[:/_.-])/i.test(x)}
function remote(x){return obj(x)&&Object.entries(x).some(([k,v])=>/^(remote_(?:host|model)|remoteHost|remoteModel|cloud|cloud_model)$/i.test(k)&&v!==false&&v!==null&&v!==''&&v!==undefined)}
const cleanDigest = d => typeof d === 'string' ? d.replace(/^sha256:/i, '') : '';
function localModel(m,show){return !!(obj(m)&&obj(show)&&typeof m.name==='string'&&m.name.length>0&&m.name.length<=180&&!cloud(m.name)&&!remote(m)&&!remote(show)&&!remote(show.details)&&finite(m.size)&&m.size>=1024*1024&&/^[a-f0-9]{64}$/i.test(cleanDigest(m.digest))&&Array.isArray(show.capabilities)&&show.capabilities.includes('completion')&&finite(show.model_info?.['general.parameter_count'])&&show.model_info['general.parameter_count']>0)}
function validateMessages(messages,caps){
 if(!Array.isArray(messages)||messages.length<1||messages.length>80)fail('Historial fuera de límite');
 let total=0,images=0;
 const result=messages.map(m=>{
  if(!obj(m)||Object.keys(m).some(k=>!['role','content','images'].includes(k))||!['system','user','assistant'].includes(m.role)||typeof m.content!=='string'||m.content.length>METRIC_LIMITS.message) fail('Mensaje no válido');
  total+=Buffer.byteLength(m.content);if(total>METRIC_LIMITS.context)fail('Historial demasiado grande');
  const out={role:m.role,content:m.content};
  if(m.images!==undefined){
   if(!Array.isArray(m.images)||!caps.includes('vision')||m.role!=='user')fail('El modelo no admite imágenes');
   out.images=m.images.map(b=>{
    if(typeof b!=='string'||b.length>Math.ceil(METRIC_LIMITS.imageBytes/3)*4||!/^([A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(b)||++images>METRIC_LIMITS.images)fail('Imagen inválida o demasiado grande');
    const bytes=Buffer.from(b,'base64');if(bytes.length===0||bytes.length>METRIC_LIMITS.imageBytes||!(bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))||bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex'))||bytes.subarray(0,12).toString('ascii').match(/^RIFF....WEBP$/s)))fail('Imagen no admitida');return b;
   });
  }
  return out;
 });
 if(Buffer.byteLength(JSON.stringify(result))>8*1024*1024)fail('Historial y adjuntos superan el límite combinado de 8 MiB');
 return result;
}
function contextRisk(messages,numCtx,numPredict){
 if(numCtx>32768)return{level:'warn',reason:'El contexto supera 32K: puede exigir mucha memoria y tiempo.'};
 if(numPredict>8192)return{level:'warn',reason:'Una salida superior a 8192 tokens puede aumentar mucho el tiempo y ocupar contexto.'};
 const bytes=messages.reduce((n,m)=>n+Buffer.byteLength(m.content),0);
 const hasImages=messages.some(m=>m.images?.length);
 if(bytes>numCtx*3||hasImages&&numCtx<4096)return{level:"warn",reason:"Los adjuntos o historial podrían superar el contexto seleccionado; Ollama puede truncar texto. Divide el contenido o aumenta el contexto si hay memoria."};
 return{level:"ok",reason:""};
}
function resourceRisk(model,state,opts={}){
 const free=state?.ram?.free;
 if(!state?.connected||!finite(free)||free<2.5*2**30||!Array.isArray(state.loaded))return{level:"block",reason:"No hay suficiente RAM libre o no se pudo comprobar el estado de Ollama."};
 if(state.loaded.some(m=>m.name!==model.name))return{level:"warn",reason:"Ya hay otro modelo en memoria; una nueva carga puede afectar al otro programa."};
 if(!state.loaded.some(m=>m.name===model.name)&&model.size>free*.8)return{level:"warn",reason:"El tamaño de los pesos se acerca o supera la RAM libre. La VRAM disponible no está confirmada."};
 if((opts.num_ctx??4096)>32768)return{level:'warn',reason:'Contexto superior a 32K: consumo de memoria especialmente elevado.'};
 if(opts.num_predict>8192)return{level:'warn',reason:'Una salida superior a 8192 tokens puede aumentar mucho el tiempo y ocupar contexto.'};
 if((opts.num_ctx??4096)>16384)return{level:"warn",reason:"Un contexto superior a 16K puede aumentar mucho la memoria."};
 return{level:"ok",reason:""};
}
function metrics(x){const out={};for(const k of ['total_duration','load_duration','prompt_eval_count','prompt_eval_duration','eval_count','eval_duration']) if(finite(x[k])&&x[k]>=0)out[k]=x[k];if(out.eval_duration>0&&out.eval_count!==undefined)out.tokensPerSecond=out.eval_count/(out.eval_duration/1e9);if(typeof x.done_reason==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(x.done_reason))out.doneReason=x.done_reason;return out}
async function parseEvents(chunks, emit, allowTools=false, strictTerminal=false){
 let pending='',done=false,total=0;const decoder=new StringDecoder('utf8');
 const process=line=>{if(!line.trim())return;if(done)fail('Datos posteriores al final','stream_parse');let x;try{x=JSON.parse(line)}catch{fail('Respuesta Ollama inválida','stream_parse')};if(!obj(x)||x.error)fail('Ollama devolvió un error','stream_parse');if(typeof x.done!=='boolean')fail('Evento Ollama inválido','stream_parse');const content=x.message?.content??'',thinking=x.message?.thinking??'';if(typeof content!=='string'||typeof thinking!=='string')fail('Delta inválido','stream_parse');total+=content.length+thinking.length;if(total>METRIC_LIMITS.output)fail('Respuesta demasiado larga','stream_parse');if(x.message!==undefined&&strictTerminal&&(!ownKeys(x.message,['role','content','thinking','tool_calls','images'])||(x.message.role!==undefined&&x.message.role!=='assistant')||(x.message.images!==undefined&&(!Array.isArray(x.message.images)||x.message.images.length!==0))))fail('Mensaje de herramienta no válido','stream_parse');const tc=x.message?.tool_calls;if(tc!==undefined&&(!Array.isArray(tc)||tc.length>TOOL_LIMITS.callsPerRound||(!allowTools&&tc.length)))fail('Llamadas no permitidas','stream_parse');if(content||thinking)emit({content,thinking});if(tc?.length)emit({toolCalls:tc});if(x.done){if(strictTerminal&&Object.hasOwn(x,'done_reason')&&!['stop','length','tool_calls'].includes(x.done_reason))fail('Cierre de herramienta no válido','invalid_terminal');done=true;emit({done:true,metrics:metrics(x)})}};
 for await(const b of chunks){pending+=decoder.write(Buffer.isBuffer(b)?b:Buffer.from(b));if(pending.length>METRIC_LIMITS.line)fail('Evento demasiado grande','stream_parse');let i;while((i=pending.indexOf('\n'))>=0){process(pending.slice(0,i));pending=pending.slice(i+1)}}
 pending+=decoder.end();if(pending.trim())process(pending);if(!done)fail('Conexión cerrada sin confirmación final','stream_parse');
}

const TOOLS_MIN_FREE_RAM=6*2**30;
const TOOL_LIMITS=Object.freeze({rounds:3,callsPerRound:2,calls:6,result:2048,results:12288,args:2048,definitions:16384});
const plain=x=>obj(x)&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const ownKeys=(x,allowed)=>plain(x)&&Object.keys(x).every(k=>allowed.includes(k));
const byteLen=x=>Buffer.byteLength(JSON.stringify(x));
const TOOL_NAMES=new Set(['list_files','read_file','search_text','read_skill_reference','browser_navigate','browser_search','browser_read']);
function prepareTools(session){
 if(!plain(session)||typeof session.execute!=='function'||typeof session.counts!=='function'||!Array.isArray(session.definitions)||!session.definitions.length||session.definitions.length>7)fail('Sesión de herramientas inválida');
 if(byteLen(session.definitions)>TOOL_LIMITS.definitions)fail('Definiciones excesivas');
 const definitions=JSON.parse(JSON.stringify(session.definitions)), schemas=new Map();
 for(const d of definitions){
  if(!ownKeys(d,['type','function'])||d.type!=='function'||!ownKeys(d.function,['name','description','parameters']))fail('Definición de herramienta inválida');
  const {name,parameters:p}=d.function;
  if(!TOOL_NAMES.has(name)||schemas.has(name)||!ownKeys(p,['type','properties','required','additionalProperties'])||p.type!=='object'||p.additionalProperties!==false||!plain(p.properties)||Object.keys(p.properties).length>4)fail('Esquema de herramienta inválido');
  const required=p.required??[];
  if(!Array.isArray(required)||required.some(k=>typeof k!=='string'||!Object.hasOwn(p.properties,k)))fail('Esquema de herramienta inválido');
  for(const [k,s] of Object.entries(p.properties)){
   if(!/^[a-zA-Z][a-zA-Z0-9]{0,40}$/.test(k)||!ownKeys(s,['type','description','minLength','maxLength','minimum','maximum'])||!['string','integer'].includes(s.type))fail('Esquema de argumento inválido');
   if(s.type==='string'&&(!Number.isInteger(s.maxLength)||s.maxLength<1||s.maxLength>240))fail('Longitud de argumento no acotada');
   if(s.type==='integer'&&(!Number.isInteger(s.minimum)||!Number.isInteger(s.maximum)||s.minimum<0||s.maximum>100000||s.minimum>s.maximum))fail('Rango de argumento no acotado');
  }
  schemas.set(name,p);
 }
 return {session,definitions,schemas};
}
function toolCall(call,schemas){
 if(!ownKeys(call,['function','type','id'])||(Object.hasOwn(call,'id')&&(typeof call.id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(call.id)))||(call.type!==undefined&&call.type!=='function')||!ownKeys(call.function,['name','arguments','index']))fail('Llamada de herramienta inválida','tool_schema');
 const {name,arguments:args,index}=call.function,p=schemas?.get(name);
 if(!p||!plain(args)||byteLen(args)>TOOL_LIMITS.args||(index!==undefined&&(!Number.isInteger(index)||index<0||index>=TOOL_LIMITS.callsPerRound)))fail('Herramienta o argumentos no permitidos','tool_schema');
 if((p.required??[]).some(k=>!Object.hasOwn(args,k)))fail('Falta argumento','tool_schema');
 const clean={};
 for(const [k,v] of Object.entries(args)){
  if(!Object.hasOwn(p.properties,k))fail('Argumento no permitido','tool_schema');
  const s=p.properties[k];
  if(s.type==='string'){
   if(typeof v!=='string'||v.length>(s.maxLength??240)||v.length<(s.minLength??0)||/[\x00-\x1f\x7f]/.test(v))fail('Argumento de texto inválido','tool_schema');
  }else if(!Number.isInteger(v)||v<s.minimum||v>s.maximum)fail('Argumento numérico inválido','tool_schema');
  clean[k]=v;
 }
 return { ...(call.id===undefined?{}:{id:call.id}),function:{name,arguments:clean,...(index===undefined?{}:{index})}};
}
function budgetState(session){
 const c=session.counts();
 if(!ownKeys(c,['calls','bytes','reservedBytes'])||!Number.isInteger(c.calls)||c.calls<0||c.calls>TOOL_LIMITS.calls||!Number.isInteger(c.bytes)||c.bytes<0||c.bytes>TOOL_LIMITS.results||c.reservedBytes!==c.calls*TOOL_LIMITS.result||c.bytes>c.reservedBytes)fail('Presupuesto de herramientas inválido','tool_budget');
 return c;
}
function toolContext(messages,options,definitions,extraCalls=0){
 // One token per UTF-8 JSON byte (pessimistic estimate, not tokenizer proof).
 // Tool JSON is embedded as a string, so reserve double for JSON escaping.
 const bytes=byteLen({messages,...(definitions?{tools:definitions}:{})});
 const reserve=extraCalls*(TOOL_LIMITS.result*2+384);
 const estimate=bytes+32*(messages.length+extraCalls)+Math.max(256,options.num_predict??256)+reserve;
 if(bytes+reserve>METRIC_LIMITS.context||estimate>options.num_ctx||messages.length+extraCalls>100)fail('Contexto insuficiente para las herramientas','context_budget');
}
function validateGroupToolPayload(raw){
 if(!Array.isArray(raw)||!raw.length||raw.length>16||raw.some(m=>!plain(m)||!ownKeys(m,['role','content'])||typeof m.content!=='string')||raw.at(-1)?.role!=='user')fail('Mensaje de herramientas de equipo no válido');
 const messages=validateMessages(raw,['completion']);
 if(messages.reduce((n,m)=>n+Buffer.byteLength(m.content),0)>16*1024)fail('Mensaje de herramientas de equipo demasiado grande');
 // Reserve the entire next two-call batch, schema overhead and final output.
 toolContext(messages,{num_ctx:16384,num_predict:384},groupReadToolDefinitions(),2);return true;
}
function checkSynchronousPost(fn){
 if(fn===undefined)return;
 let granted=false;try{const result=fn();granted=result===true;if(result&&typeof result.then==='function')Promise.resolve(result).catch(()=>{})}catch{}
 if(!granted)fail('Referencia local no verificada antes de enviar','authorization_revoked');
}
function checkedResult(response,name,prior,after){
 if(!ownKeys(response,['result','receipt'])||!plain(response.result)||response.result.untrusted!==true||typeof response.result.ok!=='boolean')fail('Resultado de herramienta inválido','tool_receipt');
 const content=JSON.stringify(response.result),size=Buffer.byteLength(content),r=response.receipt;
 if(size>TOOL_LIMITS.result||after.calls!==prior.calls+1||after.bytes!==prior.bytes+size||!ownKeys(r,['tool','ok','call','bytes'])||r.tool!==name||r.ok!==response.result.ok||r.call!==after.calls||r.bytes!==size)fail('Recibo de herramienta inválido','tool_receipt');
 return {content,receipt:{tool:name,ok:r.ok,call:r.call,bytes:r.bytes}};
}
async function runTools(engine,job,base,prepared,check,checkBeforePost=undefined,expectedDigest=undefined){
 const {session,definitions,schemas}=prepared,opts=base.options;
 const messages=base.messages.slice();let aggregate=0;const usedIds=new Set();
 const initial=budgetState(session);if(initial.calls||initial.bytes)fail('La sesión de herramientas no es nueva','tool_budget');
 for(let round=0;round<=TOOL_LIMITS.rounds;round++){
  check();const advertised=round<TOOL_LIMITS.rounds?definitions:undefined;
  const before=budgetState(session);toolContext(messages,opts,advertised);
  // Initial preflight already checked permission before allocating the job.
  // A grouped lease pins the model name/digest again before each later POST,
  // since read results must not go to an externally changed model alias.
  check();if(round>0&&checkBeforePost!==undefined){
   const actual=await engine.inspect(base.model,check);check();
   if(actual.name!==base.model||actual.digest.toLowerCase()!==expectedDigest.toLowerCase()||!actual.capabilities.includes('completion')||!actual.capabilities.includes('tools'))fail('Modelo de equipo cambiado','authorization_revoked');
   // inspect() reads tags then show. Recheck the tag after show, closing a
   // change while that metadata request was outstanding, before sending data.
   const rows=(await engine.list(check)).filter(m=>m.name===base.model);check();
   if(rows.length!==1||rows[0].digest.toLowerCase()!==expectedDigest.toLowerCase())fail('Modelo de equipo cambiado','authorization_revoked');
   checkSynchronousPost(checkBeforePost);
  }check();job.rounds++;
  let source;try{source=await engine.stream({...base,messages:messages.slice(),...(advertised?{tools:advertised}:{})},job.ctrl.signal);}catch{fail('Transporte Ollama no disponible','stream_transport');}
  let final=null,content='',thinking='',calls=[];
  try{check();await parseEvents(source,e=>{
   check();
   if(e.content||e.thinking){aggregate+=(e.content?.length??0)+(e.thinking?.length??0);if(aggregate>METRIC_LIMITS.output)fail('Respuesta agregada demasiado larga','invalid_terminal');content+=e.content??'';thinking+=e.thinking??'';}
   if(e.toolCalls){
    if(calls.length+e.toolCalls.length>TOOL_LIMITS.callsPerRound)fail('Demasiadas herramientas en la ronda','tool_schema');
    for(const c of e.toolCalls){const v=toolCall(c,schemas);const ix=v.function.index;if(ix!==undefined&&calls.some(x=>x.function.index===ix))fail('Índice de herramienta repetido','tool_schema');if(v.id!==undefined&&(usedIds.has(v.id)||calls.some(x=>x.id===v.id)))fail('ID de herramienta repetido','tool_schema');calls.push(v);}
   }
   if(e.done)final=e.metrics;
  },Boolean(advertised),true);}catch(e){if(e?.[DIAG])throw e;fail('Flujo Ollama interrumpido','stream_transport');}finally{source.destroy?.();}
  check();if(!final)fail('No hay final válido','invalid_terminal');
  if(final.doneReason==='length'){
   // A token-limited round can contain proposed calls, but none may run.
   job.content=content;job.thinking=thinking;job.metrics=final;job.truncated=true;
   if(content.trim()){job.status='complete';}else{job.status='error';job.error='Límite alcanzado sin respuesta de texto';job.diagnosticCode='invalid_terminal';}
   return;
  }
  if(!calls.length){
   if(!content.trim()||(final.doneReason!==undefined&&final.doneReason!=='stop'))fail('Cierre sin respuesta de texto válida','invalid_terminal');
   job.content=content;job.thinking=thinking;job.metrics=final;job.status='complete';return;
  }
  if(!advertised||!['stop','tool_calls'].includes(final.doneReason))fail('No hay cierre válido de herramientas','invalid_terminal');
  const current=budgetState(session);
  if(current.calls!==before.calls||current.bytes!==before.bytes||current.calls+calls.length>TOOL_LIMITS.calls||current.reservedBytes+calls.length*TOOL_LIMITS.result>TOOL_LIMITS.results)fail('Presupuesto insuficiente para el lote completo','tool_budget');
  const assistant={role:'assistant',content,...(thinking?{thinking}:{}),tool_calls:calls};
  const nextDefs=round+1<TOOL_LIMITS.rounds?definitions:undefined;
  const proposed=messages.concat(assistant);
  toolContext(proposed,opts,nextDefs,calls.length);
  messages.push(assistant);for(const c of calls)if(c.id!==undefined)usedIds.add(c.id);job.toolRounds++;
  for(let n=0;n<calls.length;n++){
   check();toolContext(messages,opts,nextDefs,calls.length-n);
   const name=calls[n].function.name,args=calls[n].function.arguments,prior=budgetState(session);
   if(prior.calls+calls.length-n>TOOL_LIMITS.calls||prior.reservedBytes+(calls.length-n)*TOOL_LIMITS.result>TOOL_LIMITS.results)fail('Presupuesto insuficiente','tool_budget');
   check();let result;try{result=await session.execute(name,args);}catch{fail('Herramienta detenida','tool_execution');}
   const after=budgetState(session);
   if(result&&typeof result==='object'&&result.result&&typeof result.result==='object'&&result.result.ok===false&&['STOPPED','BUDGET'].includes(result.result.code)&&(after.calls===prior.calls||after.calls===prior.calls+1)&&after.bytes>=prior.bytes)fail('Herramientas detenidas','tool_execution');
   const r=checkedResult(result,name,prior,after);
   job.toolEvents.push(r.receipt);check();if(!result.result.ok&&['STOPPED','BUDGET'].includes(result.result.code))fail('Herramientas detenidas','tool_execution');messages.push({role:'tool',tool_name:name,...(calls[n].id===undefined?{}:{tool_call_id:calls[n].id}),content:r.content});
  }
 }
 fail('No se pudo completar la síntesis','invalid_terminal');
}

const allowed=new Map([['GET /api/version',1],['GET /api/tags',1],['GET /api/ps',1],['POST /api/show',1],['POST /api/chat',1]]);
const CONN_ERRORS=new Set(['ECONNREFUSED','EHOSTUNREACH','ENETUNREACH','EADDRNOTAVAIL']);
let preferredEndpoint=null;
function resolveLoopbackEndpoints(env=process.env){
 const out=[],seen=new Set();
 const add=(hostname,port)=>{const key=hostname+':'+port;if(!seen.has(key)){seen.add(key);out.push({hostname,port});}};
 const raw=typeof env?.OLLAMA_HOST==='string'?env.OLLAMA_HOST.trim():'';
 if(raw){
  try{
   const u=new URL(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw)?raw:'http://'+raw);
   const validScheme=u.protocol==='http:';
   const validPath=(!u.pathname||u.pathname==='/')&&!u.search&&!u.hash&&!u.username&&!u.password;
   const host=u.hostname.replace(/^\[|\]$/g,'').toLowerCase();
   const port=u.port===''?11434:Number(u.port);
   if(validScheme&&validPath&&Number.isInteger(port)&&port>=1&&port<=65535){
    if(host==='127.0.0.1'||host==='::1')add(host,port);
    else if(host==='localhost'){add('127.0.0.1',port);add('::1',port);}
   }
  }catch{/* Ignore malformed OLLAMA_HOST and fall back to default loopback. */}
 }
 add('127.0.0.1',11434);
 add('::1',11434);
 return out;
}
function singleLoopbackRequest(ep,method,route,payload,signal,timeout){
 return new Promise((resolve,reject)=>{
  const req=http.request({hostname:ep.hostname,port:ep.port,path:route,method,agent:false,signal,headers:{'Accept':'application/json, application/x-ndjson',...(payload!==undefined?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload)}:{})}},res=>{if(res.statusCode!==200){res.destroy();const err=new Error('Ollama HTTP '+res.statusCode);err.httpStatus=res.statusCode;reject(err);return}resolve(res)});
  req.setTimeout(timeout,()=>req.destroy(new Error('Tiempo agotado en Ollama')));req.on('error',reject);req.end(payload);
 });
}
async function openResponse(method,route,body,signal,timeout=15000){
 if(!allowed.has(method+' '+route))throw new Error('Endpoint Ollama no permitido');
 const payload=body===undefined?undefined:JSON.stringify(body);
 const base=resolveLoopbackEndpoints();
 const endpoints=preferredEndpoint?[preferredEndpoint,...base.filter(e=>e.hostname!==preferredEndpoint.hostname||e.port!==preferredEndpoint.port)]:base;
 let lastErr;
 for(const ep of endpoints){
  try{
   const res=await singleLoopbackRequest(ep,method,route,payload,signal,timeout);
   preferredEndpoint=ep;
   return res;
  }catch(err){
   lastErr=err;
   if(signal?.aborted||!CONN_ERRORS.has(err?.code))throw err;
  }
 }
 throw lastErr||new Error('Ollama no disponible en loopback');
}
async function request(method,route,body,signal){ const r=await openResponse(method,route,body,signal);let length=0;const arr=[];for await(const chunk of r){length+=chunk.length;if(length>4*1024*1024){r.destroy();fail('Respuesta de metadatos excesiva')};arr.push(chunk)}try{return JSON.parse(Buffer.concat(arr).toString('utf8'))}catch{fail('Metadatos no válidos')}}
const stream=(body,signal)=>openResponse('POST','/api/chat',body,signal,120000);
class LocalOllama{
 constructor({request:rq=request,stream:st=stream}={}){this.request=rq;this.stream=st;this.current=null;this.starting=false;this.jobs=new Map();this.epoch=0}
 async list(check=()=>{}){check();const x=await this.request('GET','/api/tags');check();const rows=x?.models===null?[]:x?.models;if(!Array.isArray(rows))fail('Ollama no devolvió modelos');return rows.filter(m=>obj(m)&&typeof m.name==='string'&&m.name.length<=180&&!cloud(m.name)&&!remote(m)&&m.size>=1024*1024&&/^[a-f0-9]{64}$/i.test(cleanDigest(m.digest))&&(!Array.isArray(m.capabilities)||m.capabilities.includes('completion'))).map(m=>({name:m.name,size:m.size,digest:cleanDigest(m.digest),details:{parameter_size:m.details?.parameter_size,quantization_level:m.details?.quantization_level}}))}
 async inspect(name,check=()=>{}){check();if(typeof name!=='string')fail('Modelo inválido');const list=await this.list(check);check();const row=list.find(m=>m.name===name);if(!row)fail('Modelo no instalado de forma local');check();const show=await this.request('POST','/api/show',{model:name});check();if(!localModel(row,show))fail('No se pudo verificar que el modelo es local y admite conversación');const capabilities=show.capabilities.filter(c=>['completion','vision','thinking','tools'].includes(c));const advertised=obj(show.thinking)&&Array.isArray(show.thinking.values)?[...new Set(show.thinking.values.filter(v=>THINK_VALUES.includes(v)))]:[];const thinkingValues=!capabilities.includes('thinking')?[]:advertised.length?advertised:[false,true];return {name,capabilities,thinkingValues,digest:row.digest,size:row.size,details:row.details}}
 async status(){const ram={free:os.freemem(),total:os.totalmem()};try{const [ver,ps]=await Promise.all([this.request('GET','/api/version'),this.request('GET','/api/ps')]);const psModels=ps?.models===null?[]:ps?.models;if(typeof ver.version!=='string'||!Array.isArray(psModels)||psModels.some(m=>!obj(m)||typeof m.name!=='string'))fail('Metadatos no válidos');return{connected:true,version:ver.version,ram,loaded:psModels.filter(m=>obj(m)&&typeof m.name==='string').map(m=>({name:m.name,size:finite(m.size)?m.size:null,size_vram:finite(m.size_vram)?m.size_vram:null,expires_at:typeof m.expires_at==='string'?m.expires_at:null}))}}catch{return{connected:false,ram,loaded:[]}}}
 async start(raw,toolSession=undefined,expectedDigest=undefined,isAllowed=undefined,checkBeforePost=undefined){if(this.current||this.starting)fail('Ya hay una generación activa');this.starting=true;const epoch=this.epoch;const allowedNow=()=>{if(isAllowed===undefined)return true;try{return typeof isAllowed==='function'&&isAllowed()===true;}catch{return false;}};const checkPre=()=>{if(!allowedNow())fail('Preflight cancelado: autorización revocada');if(epoch!==this.epoch)fail('Preflight cancelado');if((toolSession!==undefined||isAllowed!==undefined)&&os.freemem()<TOOLS_MIN_FREE_RAM)fail('RAM libre insuficiente para este turno (6 GiB)')};try{
  if(!plain(raw)||Object.keys(raw).some(k=>!['model','messages','options'].includes(k)))fail('Solicitud inválida');
  if(toolSession!==undefined&&(expectedDigest!==undefined||isAllowed!==undefined)&&checkBeforePost===undefined)fail('Verificación previa de herramientas de equipo necesaria');
  if(checkBeforePost!==undefined&&(typeof checkBeforePost!=='function'||(toolSession!==undefined&&(expectedDigest===undefined||typeof isAllowed!=='function'||!isGroupReadToolSession(toolSession)))))fail('Verificación previa de referencia no válida');
  if(expectedDigest!==undefined&&(typeof expectedDigest!=='string'||expectedDigest.length!==64||!/^[a-f0-9]{64}$/i.test(expectedDigest)))fail('Huella de modelo inválida');
  const grouped=expectedDigest!==undefined&&typeof isAllowed==='function';
  checkPre();if(grouped&&!isGroupLocalOptions(raw.options,toolSession!==undefined))fail('Parámetros de equipo no válidos');
  if(os.freemem()<2.5*2**30)fail('RAM libre insuficiente');const m=await this.inspect(raw.model,checkPre);checkPre();if(expectedDigest!==undefined&&m.digest.toLowerCase()!==expectedDigest.toLowerCase())fail('La huella del modelo local ha cambiado');if(grouped&&!isGroupLocalOptions(raw.options,toolSession!==undefined))fail('Parámetros de equipo no válidos');const options=validateOptions(raw.options??{},m.capabilities,m.thinkingValues);const messages=validateMessages(raw.messages,m.capabilities);const last=messages.at(-1);if(last.role!=='user'||(!last.content.trim()&&!last.images?.length))fail('Mensaje vacío');
  let prepared=null;if(toolSession!==undefined){if(!m.capabilities.includes('tools')||messages.some(x=>x.images!==undefined))fail('Las herramientas requieren modelo compatible sin imágenes');if(checkBeforePost!==undefined&&!isGroupReadToolSession(toolSession))fail('Herramientas de equipo cambiadas');prepared=prepareTools(toolSession);checkPre();toolContext(messages,options.options,prepared.definitions);if(checkBeforePost!==undefined){if(options.options.num_ctx!==16384||options.options.num_predict!==384||options.keep_alive!==0)fail('Parámetros de herramientas de equipo no válidos');validateGroupToolPayload(messages);}}
  // Every trusted group lease, text or tools, verifies the exact alias again
  // after show. Ordinary local chat/tool sessions require no extra request.
  if(grouped){const rows=(await this.list(checkPre)).filter(x=>x.name===m.name);checkPre();if(rows.length!==1||rows[0].digest.toLowerCase()!==expectedDigest.toLowerCase())fail('Modelo de equipo cambiado','authorization_revoked');if(prepared&&!isGroupReadToolSession(toolSession))fail('Herramientas de equipo cambiadas');}
  checkPre();checkSynchronousPost(checkBeforePost);checkPre();const id=randomUUID();const ctrl=new AbortController();const job={id,diagnosticCode:null,toolEvents:[],toolRounds:0,rounds:0,truncated:false,status:'running',content:'',thinking:'',metrics:null,error:null,startedAt:Date.now(),ctrl};this.current=job;this.jobs.set(id,job);while(this.jobs.size>10)this.jobs.delete(this.jobs.keys().next().value);
  const timer=setTimeout(()=>{if(job.status==='running'){job.status='cancelling';job.error='Límite de tiempo local';job.diagnosticCode='time_limit';ctrl.abort()}},5*60*1000);timer.unref?.();
  const ramGuard=()=>{if(job.status==='running'&&!allowedNow()){job.status='cancelling';job.error='Autorización de turno caducada o revocada';job.diagnosticCode='authorization_revoked';ctrl.abort();}if((prepared||isAllowed!==undefined)&&job.status==='running'&&os.freemem()<TOOLS_MIN_FREE_RAM){job.status='cancelling';job.error='RAM libre inferior a 6 GiB: turno detenido';job.diagnosticCode='ram_guard';ctrl.abort();}};
  const ramMonitor=(prepared||isAllowed!==undefined)?setInterval(ramGuard,1000):null;ramMonitor?.unref?.();
  (async()=>{try{const check=()=>{ramGuard();if(job.status!=='running'||ctrl.signal.aborted||epoch!==this.epoch)fail('Generación cancelada')};check();if(prepared){await runTools(this,job,{model:m.name,messages,stream:true,...options},prepared,check,checkBeforePost,expectedDigest);return;}job.rounds++;const source=await this.stream({model:m.name,messages,stream:true,...options},ctrl.signal);let final=null;try{await parseEvents(source,e=>{if(isAllowed!==undefined)check();if(job.status!=='running')return;if(e.content)job.content+=e.content;if(e.thinking)job.thinking+=e.thinking;if(e.done)final=e.metrics})}finally{source.destroy?.()};if(isAllowed!==undefined)check();if(job.status==='running'&&final){job.metrics=final;job.truncated=final.doneReason==='length';job.status='complete'}else if(job.status==='cancelling')job.status='cancelled';else fail('Sin respuesta final')}catch(e){if(job.status==='cancelling'||ctrl.signal.aborted)job.status='cancelled';else{job.status='error';job.error='La generación no terminó correctamente';job.diagnosticCode=diagnostic(e)}}finally{clearTimeout(timer);if(ramMonitor)clearInterval(ramMonitor);if(this.current===job)this.current=null;}})();return id;
 }finally{this.starting=false}}
 poll(id){const j=this.jobs.get(id);if(!j)fail('Generación no encontrada');const {ctrl,...out}=j;return {...out,toolEvents:j.toolEvents.map(r=>({...r})),elapsedMs:Date.now()-j.startedAt}}
 cancel(id){const j=this.jobs.get(id);if(!j)fail('Generación no encontrada');if(j.status==='running'){j.status='cancelling';j.ctrl.abort()}return this.poll(id)}
 async unload(name){if(this.current||this.starting)fail('Detén la generación antes de liberar el modelo');await this.inspect(name);await this.request('POST','/api/chat',{model:name,messages:[],keep_alive:0,stream:false});const state=await this.status();return {confirmed:state.connected&&!state.loaded.some(m=>m.name===name),state}}
 stop(){this.epoch++;if(this.current)this.cancel(this.current.id)}
}
module.exports={validateOptions,validateMessages,localModel,parseEvents,LocalOllama,METRIC_LIMITS,resourceRisk,contextRisk,validateGroupToolPayload,resolveLoopbackEndpoints};
