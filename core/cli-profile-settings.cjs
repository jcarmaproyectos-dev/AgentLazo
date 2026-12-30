'use strict';
// Model-list evidence only. This module does not contact providers or infer
// entitlement, quota, effort compatibility, or a provider's active defaults.
const CODEX=Object.freeze(['none','minimal','low','medium','high','xhigh','max','focused']);
const AGY=Object.freeze(['low','medium','high','xhigh','max']);
const MAX_MODELS=500;
const own=(o,k)=>Object.hasOwn(o,k);
const plain=x=>x!==null&&typeof x==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const data=(o,k)=>{const d=Object.getOwnPropertyDescriptor(o,k);return d&&d.enumerable&&own(d,'value')?d.value:undefined;};
const dataProperty=(o,k)=>{const d=Object.getOwnPropertyDescriptor(o,k);return !!d&&d.enumerable&&own(d,'value');};
const exact=(x,keys)=>plain(x)&&Reflect.ownKeys(x).length===keys.length&&keys.every(k=>dataProperty(x,k));
const array=(x,max)=>Array.isArray(x)&&x.length<=max&&Reflect.ownKeys(x).length===x.length+1&&Array.from({length:x.length},(_,i)=>Object.getOwnPropertyDescriptor(x,String(i))).every(d=>d&&d.enumerable&&own(d,'value'));
const catalogName=m=>typeof m==='string'&&m.length<=151&&/^[a-zA-Z0-9]/.test(m)&&!/[^a-zA-Z0-9_.:/-]/.test(m);
const modelName=m=>catalogName(m)&&!m.includes('..')&&!/[/:]/.test(m);
const variant=m=>typeof m==='string'&&m.match(/^([a-z0-9]+(?:[.-][a-z0-9]+)+)-(low|medium|high|xhigh|max)$/);
const levels=e=>e==='codex'?CODEX:e==='agy'?AGY:[];
const unique=xs=>new Set(xs).size===xs.length;
const distinct=xs=>[...new Set(xs)];
const empty=()=>({models:[],modelEfforts:[]});
function isCliConfig(config,engine,model){
 try{return exact(config,['engine','model','effort'])&&config.engine===engine&&config.model===model&&modelName(model)&&levels(engine).includes(config.effort)&&(engine!=='agy'||variant(model)?.[2]===config.effort);}catch{return false;}
}
function parseCodexModelCatalog(rows){
 try{
  if(!array(rows,MAX_MODELS))return empty();const models=[],efforts=[],seen=new Map();
  for(const row of rows){
   if(!plain(row))continue;
   const m=data(row,'model'),id=data(row,'id'),hidden=data(row,'hidden'),name=m||id;
   if(!catalogName(name))continue;
   seen.set(name,(seen.get(name)||0)+1);if(hidden!==true&&!hidden)models.push(name);
   // The legacy model catalog may include old rows without effort metadata.
   // Exact capability requires the canonical model (never an id fallback).
   if(!modelName(m)||hidden!==false)continue;
   const list=data(row,'supportedReasoningEfforts'),def=data(row,'defaultReasoningEffort');
   if(!array(list,CODEX.length)||!list.length||!list.every(plain))continue;
   const supported=list.map(x=>data(x,'reasoningEffort'));
   if(!unique(supported)||!supported.every(e=>CODEX.includes(e))||!supported.includes(def))continue;
   efforts.push({model:m,source:'codex_model_list',efforts:supported,defaultEffort:def});
  }
  return {models:distinct(models),modelEfforts:efforts.filter(x=>seen.get(x.model)===1)};
 }catch{return empty();}
}
function parseAgyModelCatalog(list){
 try{
  if(typeof list!=='string'||Buffer.byteLength(list)>1024*1024)return empty();
  const models=[],efforts=[],seen=new Map();
  for(const line of list.split(/\r?\n/)){
   const row=line.trim(),match=row.match(/^([a-z0-9]+-[a-z0-9.-]+)(?:\s|$)/),m=match?.[1];
   if(!catalogName(m))continue;models.push(m);if(models.length>MAX_MODELS)return empty();seen.set(m,(seen.get(m)||0)+1);
   const v=variant(m);if(!v||!modelName(m)||row.length>512||/[\x00-\x1f\x7f]/.test(row.replace(/\t/g,'')))continue;
   const display=row.slice(m.length).trim(),effortLabel=display.match(/^.{1,240}\s+\((Low|Medium|High|XHigh|Max)\)$/)?.[1];
   if(!effortLabel||effortLabel.toLowerCase()!==v[2])continue;
   efforts.push({model:m,source:'agy_model_variant',efforts:[v[2]],defaultEffort:v[2],family:v[1]});
  }
  return {models:distinct(models),modelEfforts:efforts.filter(x=>seen.get(x.model)===1)};
 }catch{return empty();}
}
function rowOK(row,engine){
 const codex=engine==='codex';
 if(!exact(row,codex?['model','source','efforts','defaultEffort']:['model','source','efforts','defaultEffort','family'])||!modelName(row.model)||row.source!==(codex?'codex_model_list':'agy_model_variant')||!array(row.efforts,levels(engine).length)||!row.efforts.length||!unique(row.efforts)||!row.efforts.every(e=>levels(engine).includes(e))||!row.efforts.includes(row.defaultEffort))return false;
 if(codex)return true;const v=variant(row.model);return !!v&&row.efforts.length===1&&row.family===v[1]&&row.defaultEffort===v[2];
}
function readCliCapability(record,engine,model,now=Date.now(),maxAgeMs=120000){
 try{
  if(!plain(record)||!modelName(model)||!levels(engine).length||!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<0)return null;
  const at=data(record,'at'),checked=data(record,'checked'),failures=data(record,'failures'),error=data(record,'error'),models=data(record,'models'),rows=data(record,'modelEfforts');
  if(['at','checked','failures','error','models','modelEfforts'].some(k=>own(record,k)&&!dataProperty(record,k))||(own(record,'error')&&error!==null&&error!==undefined&&error!=='')||(own(record,'checked')&&checked!==at)||(own(record,'failures')&&failures!==0)||!Number.isSafeInteger(at)||at<0||at>now||now-at>maxAgeMs||!array(models,MAX_MODELS)||!models.every(catalogName)||!unique(models)||!models.includes(model)||!array(rows,MAX_MODELS)||!rows.every(r=>rowOK(r,engine)&&models.includes(r.model))||!unique(rows.map(r=>r.model)))return null;
  const row=rows.find(r=>r.model===model);if(!row)return null;
  const choices=engine==='codex'?row.efforts.map(effort=>({model,effort})):rows.filter(r=>r.family===row.family).sort((a,b)=>AGY.indexOf(a.defaultEffort)-AGY.indexOf(b.defaultEffort)).map(r=>({model:r.model,effort:r.defaultEffort}));
  return {engine,model,source:row.source,efforts:[...row.efforts],defaultEffort:row.defaultEffort,choices,observedAt:at};
 }catch{return null;}
}
function verifyCliConfig(config,record,now=Date.now(),maxAgeMs=120000){
 if(!plain(config)||!isCliConfig(config,data(config,'engine'),data(config,'model'))||!readCliCapability(record,config.engine,config.model,now,maxAgeMs)?.efforts.includes(config.effort))throw Error('Configuración de esfuerzo CLI no verificada');return true;
}
module.exports={isCliConfig,parseCodexModelCatalog,parseAgyModelCatalog,readCliCapability,verifyCliConfig};
