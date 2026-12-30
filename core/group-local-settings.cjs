'use strict';
// Profile-local, model/digest-bound Ollama settings. Values are data, never
// permission grants, file paths, server selection, or arbitrary request fields.
const own=(o,k)=>Object.hasOwn(o,k);
const plain=x=>x!==null&&typeof x==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const shape=(x,allowed,required=allowed)=>plain(x)&&Reflect.ownKeys(x).every(k=>{const d=Object.getOwnPropertyDescriptor(x,k);return typeof k==='string'&&allowed.includes(k)&&!!d&&d.enumerable&&own(d,'value');})&&required.every(k=>own(x,k));
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/i.test(x);
const modelName=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,179}$/.test(x)&&!x.includes('..')&&!/(?:^|[:/_.-])cloud(?:$|[:/_.-])/i.test(x);
const ranges=Object.freeze({num_ctx:[1024,16384,true],num_predict:[1,2048,true],temperature:[0,2,false],top_p:[0.05,1,false],repeat_penalty:[0.5,2.5,false]});
const thinkValues=Object.freeze([false,true,'off','low','medium','high','xhigh']);
const optionKeys=[...Object.keys(ranges),'think'];
const rangeValue=(k,v)=>{const [min,max,integer]=ranges[k];return typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max&&(!integer||Number.isInteger(v));};
const optionsOK=(o,keys,required,stored)=>shape(o,keys,required)&&Object.entries(o).every(([k,v])=>k==='keep_alive'?v===0:k==='think'?thinkValues.includes(v)||(stored&&v==='auto'):own(ranges,k)&&rangeValue(k,v));
const fail=()=>{throw Error('Configuración local de equipo no verificada');};
function isLocalConfig(config,model){
 try{return shape(config,['model','digest','options'])&&modelName(model)&&config.model===model&&hex(config.digest)&&optionsOK(config.options,optionKeys,[],true);}catch{return false;}
}
function verifyLocalConfig(config,actual){
 if(!isLocalConfig(config,actual?.name)||!hex(actual.digest)||actual.digest.toLowerCase()!==config.digest.toLowerCase()||!Array.isArray(actual.capabilities)||!actual.capabilities.includes('completion'))fail();
 const o=config.options;
 if(own(o,'think')&&o.think!=='auto'&&(!actual.capabilities.includes('thinking')||!Array.isArray(actual.thinkingValues)||!actual.thinkingValues.includes(o.think)))fail();
 return true;
}
function resolveGroupLocalOptions(agent,actual,tools=false){
 if(agent?.engine!=='ollama'||!modelName(agent.model)||actual?.name!==agent.model||!Array.isArray(actual.capabilities)||!actual.capabilities.includes('completion')||typeof tools!=='boolean'||(tools&&!actual.capabilities.includes('tools')))fail();
 const opts={temperature:0.2,num_ctx:8192,num_predict:256,keep_alive:0};
 if(actual.capabilities.includes('thinking')&&Array.isArray(actual.thinkingValues)&&actual.thinkingValues.includes(false))opts.think=false;
 if(own(agent,'localConfig')){
  verifyLocalConfig(agent.localConfig,actual);
  for(const [k,v] of Object.entries(agent.localConfig.options)){
   if(k==='think'&&v==='auto')delete opts.think;
   else opts[k]=v;
  }
 }
 if(tools){opts.num_ctx=16384;opts.num_predict=384;}
 if(!isGroupLocalOptions(opts,tools))fail();return opts;
}
function isGroupLocalOptions(options,tools=false){
 try{return typeof tools==='boolean'&&optionsOK(options,[...optionKeys,'keep_alive'],['temperature','num_ctx','num_predict','keep_alive'],false)&&(!tools||(options.num_ctx===16384&&options.num_predict===384));}catch{return false;}
}
function validateGroupLocalPayload(messages,options){
 if(!isGroupLocalOptions(options)||!Array.isArray(messages)||!messages.length||messages.length>16||messages.at(-1)?.role!=='user'||messages.some(m=>!shape(m,['role','content'])||!['system','user','assistant'].includes(m.role)||typeof m.content!=='string')||!messages.at(-1).content.trim())fail();
 const contentBytes=messages.reduce((n,m)=>n+Buffer.byteLength(m.content),0);
 // Pessimistic estimate (not a tokenizer guarantee): one token per JSON byte,
 // framing allowance per message and an explicit output reservation.
 const estimate=Buffer.byteLength(JSON.stringify({messages}))+32*messages.length+Math.max(256,options.num_predict);
 if(contentBytes>16*1024||estimate>options.num_ctx)throw Error('Contexto local insuficiente para la configuración seleccionada');
 return true;
}
module.exports={isLocalConfig,verifyLocalConfig,resolveGroupLocalOptions,isGroupLocalOptions,validateGroupLocalPayload};
