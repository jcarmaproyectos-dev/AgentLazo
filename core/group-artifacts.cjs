'use strict';
// Local, user-facing catalog. No model-supplied paths, network or tool grants.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pinWorkspaceRoot,assertWorkspaceRoot}=require('./local-tools.cjs');
const MAX_FILE=20*1024*1024,MAX_PREVIEW=4*1024*1024,MAX_ITEMS=80,MAX_TASKS=12;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ID=/^[a-f0-9]{64}$/;
const TYPES={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.pdf':'application/pdf','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','.pptx':'application/vnd.openxmlformats-officedocument.presentationml.presentation','.txt':'text/plain','.md':'text/plain','.csv':'text/plain'};
const badPart=/credential|secret|passwd|password|token|keychain|keystore|private|(?:^|[_. -])(?:ssh|apikey|api[-_ ]?key|auth|oauth|key|env|config|wallet|cookie|session|certificate)(?:$|[_. -])/i;
const blockedDir=/^(?:node_modules|vendor|\.git|\.agentbridge|datos-preview)$/i;
const samePath=(a,b)=>typeof a==='string'&&typeof b==='string'&&path.isAbsolute(a)&&path.isAbsolute(b)&&((process.platform==='win32'||process.platform==='darwin')?path.normalize(a).toLowerCase()===path.normalize(b).toLowerCase():path.normalize(a)===path.normalize(b));
const hash=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const deny=()=>{throw Error('Archivo no verificable o no disponible. Actualiza la biblioteca.');};
const sameStat=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs&&a.nlink===b.nlink;
function partsFor(rel){
 if(typeof rel!=='string'||rel.length>240)return null;
 const parts=rel.split('/');
 if(parts.length>8||!parts.every(p=>p.length>0&&p.length<=100&&/^[\p{L}\p{N}][\p{L}\p{N}_. ()-]*$/u.test(p)&&!/[. ]$/.test(p)&&!p.includes('..')&&!badPart.test(p)&&!blockedDir.test(p)&&!/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(p)))return null;
 return Object.hasOwn(TYPES,path.extname(parts.at(-1)).toLowerCase())?parts:null;
}
function signature(mime,b){
 if(mime==='image/png')return b.length>=24&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&b.toString('ascii',12,16)==='IHDR';
 if(mime==='image/jpeg')return b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255;
 if(mime==='image/webp')return b.length>=16&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP';
 if(mime==='application/pdf')return b.toString('ascii',0,5)==='%PDF-';
 if(mime.startsWith('application/vnd.openxmlformats'))return b.length>=4&&b.readUInt32LE(0)===0x04034b50;
 return mime==='text/plain'&&!b.includes(0);
}
function inspectFile(root,rootPin,rel){
 const parts=partsFor(rel);if(!parts)deny();
 assertWorkspaceRoot(root,rootPin);
 const absolute=path.join(root,...parts),parent=path.dirname(absolute),parentPin=pinWorkspaceRoot(parent);
 const st=fs.lstatSync(absolute,{bigint:true});
 if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1n||st.ino===0n||st.size<=0n||st.size>BigInt(MAX_FILE)||!samePath(fs.realpathSync.native(absolute),absolute))deny();
 assertWorkspaceRoot(parent,parentPin);assertWorkspaceRoot(root,rootPin);
 return {absolute,parent,parentPin,st,mime:TYPES[path.extname(absolute).toLowerCase()]};
}
function readVerified(root,rootPin,rel,expected,headerOnly=false){
 const f=inspectFile(root,rootPin,rel);if(expected&&!sameStat(f.st,expected))deny();
 let fd;
 try{
  fd=fs.openSync(f.absolute,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
  const opened=fs.fstatSync(fd,{bigint:true});if(!opened.isFile()||!sameStat(opened,f.st))deny();
  assertWorkspaceRoot(f.parent,f.parentPin);
  const b=Buffer.alloc(headerOnly?Math.min(64,Number(f.st.size)):Number(f.st.size));let off=0;
  while(off<b.length){const got=fs.readSync(fd,b,off,b.length-off,off);if(got<=0)deny();off+=got;}
  const after=fs.lstatSync(f.absolute,{bigint:true});
  if(!sameStat(fs.fstatSync(fd,{bigint:true}),f.st)||!sameStat(after,f.st)||after.isSymbolicLink()||!samePath(fs.realpathSync.native(f.absolute),f.absolute)||!signature(f.mime,b))deny();
  assertWorkspaceRoot(f.parent,f.parentPin);assertWorkspaceRoot(root,rootPin);
  return {bytes:b,st:f.st,mime:f.mime};
 }finally{if(fd!==undefined)fs.closeSync(fd);}
}
function rasterDimensions(mime,b){
 if(mime==='image/png'&&b.length>=24)return [b.readUInt32BE(16),b.readUInt32BE(20)];
 if(mime==='image/jpeg'){
  for(let i=2;i+4<b.length;){
   if(b[i++]!==255)return null;while(b[i]===255)i++;
   const mark=b[i++];if(mark===0xda||mark===0xd9||i+2>b.length)return null;
   const len=b.readUInt16BE(i);if(len<2||i+len>b.length)return null;
   if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(mark)&&len>=7)return [b.readUInt16BE(i+5),b.readUInt16BE(i+3)];
   i+=len;
  }
 }
 if(mime==='image/webp'&&b.length>=30){
  const chunk=b.toString('ascii',12,16);
  if(chunk==='VP8X'&&!(b[20]&2))return [b.readUIntLE(24,3)+1,b.readUIntLE(27,3)+1];
  if(chunk==='VP8L'&&b[20]===47){const n=b.readUInt32LE(21);return [(n&0x3fff)+1,((n>>>14)&0x3fff)+1];}
  if(chunk==='VP8 '&&b[23]===157&&b[24]===1&&b[25]===42)return [b.readUInt16LE(26)&0x3fff,b.readUInt16LE(28)&0x3fff];
 }
 return null;
}
function createGroupArtifacts({classic,groups,handoff,git,busy=()=>false}){
 const cache=new Map(),revisions=new Map();
 function verified(roomId,link){
  if(!UUID.test(roomId)||!link||link.roomId!==roomId||link.phase!=='recorded'||!UUID.test(link.taskId)||busy(link.taskId))deny();
  const room=groups.readRoom(roomId),t=classic.get('task',link.taskId),o=t?.groupOrigin,turn=room.turns.find(x=>x.id===link.turnId),target=turn?.targets.find(x=>x.agentId===link.agentId);
  if(room.room.id!==roomId||!target||!t||t.id!==link.taskId||t.status!=='Completada'||t.approved===true||!o||o.roomId!==roomId||o.turnId!==link.turnId||o.agentId!==link.agentId||o.workspaceId!==room.room.workspaceId||!Number.isSafeInteger(t.updated)||!/^([a-f0-9]{40}|[a-f0-9]{64})$/.test(t.base||'')||t.branch!=='bridge/'+t.id)deny();
  const root=path.join(classic.dir,'worktrees',t.id);if(!samePath(t.dir,root))deny();
  return {root,task:t,target,messageId:turn.userMessageId};
 }
 function checked(entry){
  const link=handoff.listForRoom(entry.meta.roomId).find(x=>x.taskId===entry.meta.taskId&&x.turnId===entry.meta.turnId&&x.agentId===entry.meta.agentId);
  const v=verified(entry.meta.roomId,link);
  if(v.task.updated!==entry.updated||v.task.base!==entry.base||!samePath(v.root,entry.root))deny();
  assertWorkspaceRoot(entry.root,entry.pin);return v;
 }
 async function list(roomId){
  if(typeof roomId!=='string'||!UUID.test(roomId))deny();
  if(groups.readRoom(roomId).room.id!==roomId)deny();
  const seq=(revisions.get(roomId)||0)+1;revisions.set(roomId,seq);
  const links=handoff.listForRoom(roomId).filter(x=>x.phase==='recorded'&&x.roomId===roomId);
  const candidates=[];let incomplete=0,truncated=links.length>MAX_TASKS;
  for(const link of links.slice(-MAX_TASKS).reverse()){
   if(candidates.length>=MAX_ITEMS){truncated=true;break;}
   try{
    const v=verified(roomId,link),pin=pinWorkspaceRoot(v.root);
    const run=async(...args)=>{assertWorkspaceRoot(v.root,pin);const result=await git(v.root,...args);assertWorkspaceRoot(v.root,pin);if(verified(roomId,link).task.updated!==v.task.updated)deny();return result;};
    if(!samePath(await run('rev-parse','--show-toplevel'),v.root)||(await run('branch','--show-current'))!==v.task.branch)deny();
    const changed=await run('diff','--name-only','-z','--no-ext-diff','--no-textconv','--no-renames','--diff-filter=AM',v.task.base,'--');
    const added=await run('ls-files','--others','--exclude-standard','-z','--');
    const paths=[...new Set([...changed.split('\0'),...added.split('\0')].filter(Boolean))];
    if(paths.length>400)truncated=true;
    for(const rel of paths.slice(0,400)){
     if(candidates.length>=MAX_ITEMS){truncated=true;break;}
     if(!partsFor(rel))continue;
     try{
      const {st,mime}=readVerified(v.root,pin,rel,null,true);
      const key=hash([roomId,v.task.id,rel,String(st.ino),String(st.mtimeNs),String(st.ctimeNs),String(st.size)]);
      const meta=Object.freeze({id:key,roomId,taskId:v.task.id,turnId:link.turnId,agentId:link.agentId,agentLabel:String(v.target.label||'Agente').slice(0,100),messageId:v.messageId,name:path.basename(rel),relative:rel,mime,kind:mime.startsWith('image/')?'image':'document',size:Number(st.size),createdAt:v.task.updated});
      candidates.push({meta,root:v.root,pin,rel,st,updated:v.task.updated,base:v.task.base});
     }catch{/* deny unsafe, stale or non-matching files */}
    }
   }catch{incomplete++;}
  }
  if(revisions.get(roomId)!==seq)deny();
  cache.set(roomId,new Map(candidates.map(x=>[x.meta.id,x])));
  while(cache.size>16){const oldest=cache.keys().next().value;cache.delete(oldest);revisions.delete(oldest);}
  return {items:candidates.map(x=>x.meta),truncated,incomplete};
 }
 function read(roomId,id){
  if(typeof roomId!=='string'||typeof id!=='string'||!UUID.test(roomId)||!ID.test(id))deny();
  const e=cache.get(roomId)?.get(id);if(!e)deny();checked(e);
  const file=readVerified(e.root,e.pin,e.rel,e.st);checked(e);return {meta:e.meta,bytes:file.bytes};
 }
 function preview(roomId,id){
  const e=cache.get(roomId)?.get(id);if(!e)deny();checked(e);
  if(e.meta.size>MAX_PREVIEW)return {};
  const {meta,bytes}=read(roomId,id);
  if(meta.kind==='image'){
   const d=rasterDimensions(meta.mime,bytes);if(!d||d.some(n=>n<1||n>8192)||d[0]*d[1]>16000000)return {};
   return {image:'data:'+meta.mime+';base64,'+bytes.toString('base64'),width:d[0],height:d[1]};
  }
  if(meta.mime==='text/plain'){
   const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
   if(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]|-----BEGIN [^-]+PRIVATE KEY-----|\b(?:sk-|nvapi-|gh[pousr]_|github_pat_|AIza)[\w-]{12,}|(?:password|passwd|token|secret|api[_-]?key)\s*[:=]/i.test(text))return {};
   return {text:text.slice(0,4000)};
  }
  return {};
 }
 return Object.freeze({list,read,preview});
}
module.exports={createGroupArtifacts};
