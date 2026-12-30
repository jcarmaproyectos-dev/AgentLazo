'use strict';
const path=require('node:path');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HEX=/^[a-f0-9]{64}$/;
const SCOPE=['roomId','roomRevision','turnId','workspaceId','root','localAgentId','localAgentRevision','localModel','modelDigest','localJobId','cliAgentId','cliAgentRevision','cliEngine','cliModel'];
const DRAFT=['roomId','turnId','agentId','workspaceId','projectId','root'];
const plain=x=>x!==null&&typeof x==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const exact=(x,keys)=>plain(x)&&Reflect.ownKeys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(x,k),'value'));
const id=x=>typeof x==='string'&&UUID.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=1;
const model=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,179}$/.test(x)&&!x.includes('..');
function canonical(p){return typeof p==='string'&&path.isAbsolute(p)&&path.resolve(p)===p&&path.normalize(p)===p&&p!==path.parse(p).root&&!p.startsWith('\\\\')&&!/[\x00-\x1f\x7f]/.test(p);}
const samePath=(a,b)=>canonical(a)&&canonical(b)&&((process.platform==='win32'||process.platform==='darwin')?a.toLowerCase()===b.toLowerCase():a===b);
const absent=()=>Object.freeze({state:'none',scope:null});
const unknown=()=>Object.freeze({state:'unknown',scope:null});
function resolveHybridLane({coordinator,job,starting,projects}){
 try{
  if(!exact(coordinator,['state','scope'])||typeof starting!=='boolean'||!Array.isArray(projects))return unknown();
  if(coordinator.state==='none')return coordinator.scope===null&&!job&&!starting?absent():unknown();
  if(!['eligible','draining'].includes(coordinator.state)||!exact(coordinator.scope,SCOPE))return unknown();
  const q=coordinator.scope;
  if(![q.roomId,q.turnId,q.workspaceId,q.localAgentId,q.cliAgentId,q.localJobId].every(id)||q.localAgentId===q.cliAgentId||!rev(q.roomRevision)||!rev(q.localAgentRevision)||!rev(q.cliAgentRevision)||!canonical(q.root)||!model(q.localModel)||!HEX.test(q.modelDigest)||!['codex','agy'].includes(q.cliEngine)||!model(q.cliModel)||q.cliModel.length>160||starting)return unknown();
  if(job&&(job.id!==q.localJobId||!['running','cancelling','complete','cancelled','error'].includes(job.status)))return unknown();
  const linked=projects.filter(p=>plain(p)&&samePath(p.root,q.root));
  if(linked.length!==1||!id(linked[0].id))return unknown();
  const state=coordinator.state==='eligible'&&job?.status==='running'?'eligible':'draining';
  return Object.freeze({state,scope:Object.freeze({...q,projectId:linked[0].id})});
 }catch{return unknown();}
}
function matchHybridDraft(lane,candidate){
 try{const q=lane?.scope;return lane.state==='eligible'&&!!q&&exact(candidate,DRAFT)&&candidate.roomId===q.roomId&&candidate.turnId===q.turnId&&candidate.agentId===q.cliAgentId&&candidate.workspaceId===q.workspaceId&&candidate.projectId===q.projectId&&samePath(candidate.root,q.root);}catch{return false;}
}
function matchHybridTask(lane,task,receipt,project){
 try{const q=lane?.scope,o=task?.groupOrigin;return ['eligible','draining'].includes(lane.state)&&!!q&&plain(task)&&id(task.id)&&plain(o)&&plain(receipt)&&plain(project)&&project.id===q.projectId&&samePath(project.root,q.root)&&task.project===q.projectId&&o.roomId===q.roomId&&o.turnId===q.turnId&&o.agentId===q.cliAgentId&&o.workspaceId===q.workspaceId&&o.engine===q.cliEngine&&o.model===q.cliModel&&task.agent===q.cliEngine&&(task.model||null)===q.cliModel&&receipt.taskId===task.id&&receipt.projectId===task.project&&receipt.status==='draft'&&HEX.test(o.key)&&['key','roomId','turnId','agentId','workspaceId','engine','model'].every(k=>receipt[k]===o[k]);}catch{return false;}
}
module.exports={resolveHybridLane,matchHybridDraft,matchHybridTask};
