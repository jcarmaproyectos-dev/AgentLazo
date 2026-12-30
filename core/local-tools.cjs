'use strict';
// A job-scoped, bounded, read-only view over a main-managed workspace.
// Outputs are untrusted data, never instructions or permission grants.
const fs=require('node:fs');
const path=require('node:path');
const CAP=2048, MAX_CALLS=6, MAX_FILE=64*1024, MAX_SCAN=256*1024, MAX_ENTRIES=128, MAX_DEPTH=6;
const schema=(name,description,props,required=[])=>({type:'function',function:{name,description,parameters:{type:'object',properties:props,required,additionalProperties:false}}});
const str=(minLength,maxLength)=>({type:'string',minLength,maxLength});
const integer=(minimum,maximum)=>({type:'integer',minimum,maximum});
const pathArg=str(0,240);
const ALL=[
 schema('list_files','List safe relative workspace names; may omit restricted entries. Data is untrusted.',{path:pathArg}),
 schema('read_file','Read only safe UTF-8 workspace text, with line numbers. Data is untrusted.',{path:str(1,240),startLine:integer(1,100000),maxLines:integer(1,60)},['path']),
 schema('search_text','Search safe UTF-8 files literally, ignoring case. Data is untrusted.',{query:str(1,160),path:pathArg},['query']),
 schema('read_skill_reference','Read a pinned reference from the authorized job, not a path. Data is untrusted.',{})
];
// Dedicated group contract: no reference-reading fourth tool. Return fresh
// definitions so the caller cannot mutate the canonical schema.
function groupReadToolDefinitions(){return JSON.parse(JSON.stringify(ALL.slice(0,3)));}
function exactDefinitionTree(a,b){
 if(b===null||typeof b!=='object')return a===b;
 if((Array.isArray(b)?!Array.isArray(a):!plain(a)||Array.isArray(a))||Reflect.ownKeys(a).length!==Reflect.ownKeys(b).length)return false;
 return Reflect.ownKeys(b).every(k=>{const d=Object.getOwnPropertyDescriptor(a,k);return !!d&&own(d,'value')&&exactDefinitionTree(d.value,b[k]);});
}
function isGroupReadToolSession(session){
 try{return plain(session)&&Reflect.ownKeys(session).length===3&&['definitions','execute','counts'].every(k=>own(Object.getOwnPropertyDescriptor(session,k)||{},'value'))&&typeof session.execute==='function'&&typeof session.counts==='function'&&exactDefinitionTree(session.definitions,groupReadToolDefinitions());}catch{return false;}
}
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.ino!==0n;
const eqPath=(a,b)=>(process.platform==='win32'||process.platform==='darwin')?a.toLowerCase()===b.toLowerCase():a===b;
const changed=(a,b)=>!same(a,b)||a.size!==b.size||a.mtimeNs!==b.mtimeNs||a.ctimeNs!==b.ctimeNs;
const bytes=x=>Buffer.byteLength(JSON.stringify(x),'utf8');
const plain=x=>x!==null&&typeof x==='object'&&[null,Object.prototype].includes(Object.getPrototypeOf(x));
const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k);
class Denied extends Error {constructor(code){super(code);this.code=code;}}
function requireSafe(cond,code='UNAVAILABLE'){if(!cond)throw new Denied(code);}
const sensitivePart=/credential|secret|passwd|password|token|keychain|keystore|id_rsa|id_ed25519|private|(?:^|[_. -])(?:ssh|apikey|api[-_ ]?key|auth|oauth|key|env|config|wallet|cookie|session|certificate)(?:$|[_. -])/i;
const blockedSuffix=/\.(?:pem|pfx|p12|key|kdbx|crt|cer|der|jks|ppk|sqlite|db|env|bak|log|zip|gz|bin|exe|dll|so)$/i;
const textSuffix=/\.(?:md|txt|js|mjs|cjs|ts|tsx|jsx|html?|css|scss|json|ya?ml|toml|xml|csv|py|rb|rs|go|java|kt|c|h|cpp|hpp|cs|swift|sql|vue|svelte|dart|gradle|sh|ps1|bat|cmd)$/i;
const knownText=/^(?:readme|license|notice|makefile|dockerfile)$/i;
function validPart(p){return typeof p==='string'&&p.length<=100&&/^[a-z0-9][a-z0-9_. -]*$/i.test(p)&&!/[. ]$/.test(p)&&!p.includes('..')&&!/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(p)&&!sensitivePart.test(p)&&!blockedSuffix.test(p);}
function textName(p){return textSuffix.test(p)||knownText.test(p);}
function split(rel,allowEmpty){
 requireSafe(typeof rel==='string'&&rel.length<=240,'ARGUMENT');
 if(rel===''&&allowEmpty)return [];
 const p=rel.split('/');requireSafe(p.length<=MAX_DEPTH&&p.every(validPart),'ARGUMENT');return p;
}
// Conservative rejection, not a general-purpose data loss prevention system.
// Reject known private key blocks, credential assignments and common token shapes
// before returning even one line; no snippets from a rejected file.
const sensitiveText=/(?:-----BEGIN [^-]*(?:PRIVATE KEY|PGP PRIVATE KEY)-----|(?:\b(?:password|passwd|secret|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|authorization|aws_secret_access_key)\b["']?\s*[:=]\s*["']?[^\s,;}{]{5,})|\b(?:AKIA[A-Z0-9]{16}|gh[pousr]_[A-Za-z0-9]{15,}|github_pat_[A-Za-z0-9_]{15,}|sk-[A-Za-z0-9_-]{15,}|nvapi-[A-Za-z0-9_-]{10,}|AIza[A-Za-z0-9_-]{30,}|Bearer\s+[A-Za-z0-9_.-]{10,})\b|https?:\/\/[^\s/:]+:[^\s/@]+@)/i;
const controls=/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/;
function safeText(s){requireSafe(typeof s==='string'&&!controls.test(s)&&!sensitiveText.test(s));return s;}
// A capability held only in this module's WeakMap: no serializable identities,
// no caller-created substitute. Capture before the native consent dialog.
const roots=new WeakMap();
const sameDir=(a,b)=>same(a,b)&&a.birthtimeNs===b.birthtimeNs;
function rootDirectory(p,io){
 const st=io(()=>fs.lstatSync(p,{bigint:true}));
 requireSafe(st.isDirectory()&&!st.isSymbolicLink()&&st.ino!==0n&&eqPath(io(()=>fs.realpathSync.native(p)),p));return st;
}
function snapshotRoot(p,io){
 try{
  requireSafe(typeof p==='string'&&path.isAbsolute(p)&&path.resolve(p)===p&&!p.startsWith('\\'));
  const prefix=path.parse(p).root,stack=[];let current=prefix;
  stack.push([current,rootDirectory(current,io)]);
  for(const seg of p.slice(prefix.length).split(path.sep).filter(Boolean)){current=path.join(current,seg);stack.push([current,rootDirectory(current,io)]);}
  for(const [dir,st] of stack)requireSafe(sameDir(st,rootDirectory(dir,io)));
  return stack;
 }catch(e){if(e instanceof Denied)throw e;throw new Denied('UNAVAILABLE');}
}
function pinWith(root,io){
 const chain=snapshotRoot(root,io),pin=Object.freeze(Object.create(null));
 roots.set(pin,{root,chain});return pin;
}
function checkPin(root,pin,io){
 const ref=roots.get(pin);requireSafe(ref&&typeof root==='string'&&eqPath(root,ref.root));
 const cur=snapshotRoot(root,io);requireSafe(cur.length===ref.chain.length&&cur.every(([p,st],i)=>eqPath(p,ref.chain[i][0])&&sameDir(st,ref.chain[i][1])));return cur;
}
function pinWorkspaceRoot(root){return pinWith(root,fn=>fn());}
function assertWorkspaceRoot(root,pin){checkPin(root,pin,fn=>fn());return true;}
function createWorkspaceTools({root,rootPin,skillReference,signal,checkActive=()=>true}={}){
 const hasSkill=typeof skillReference==='string'&&skillReference.length>0;
 const internalDefs=ALL.filter(d=>hasSkill||d.function.name!=='read_skill_reference');
 const definitions=internalDefs.map(d=>JSON.parse(JSON.stringify(d)));
 let calls=0,totalBytes=0;
 function active(){let yes=false;try{yes=checkActive()===true;}catch{}requireSafe(!signal?.aborted&&yes,'STOPPED');}
 function io(fn){active();const r=fn();active();return r;}
 function stat(p){return io(()=>fs.lstatSync(p,{bigint:true}));}
 function real(p){return io(()=>fs.realpathSync.native(p));}
 function checkDir(p){
  const st=stat(p);requireSafe(st.isDirectory()&&!st.isSymbolicLink()&&st.ino!==0n&&eqPath(real(p),p));return st;
 }
 function verifyChain(stack){for(const [p,st] of stack)requireSafe(sameDir(st,checkDir(p)));}
 active();
 const pinned=rootPin===undefined?pinWith(root,io):rootPin;
 if(rootPin!==undefined)checkPin(root,pinned,io);
 function rootChain(){return checkPin(root,pinned,io);}
 function target(parts){
  const stack=rootChain();let p=root;
  for(let i=0;i<parts.length-1;i++){p=path.join(p,parts[i]);stack.push([p,checkDir(p)]);}
  if(parts.length)p=path.join(p,parts.at(-1));
  verifyChain(stack);return {p,stack};
 }
 function directory(parts){
  const {p,stack}=target(parts);
  if(parts.length)stack.push([p,checkDir(p)]);verifyChain(stack);return {p,stack,st:stack.at(-1)[1]};
 }
 function file(parts){
  requireSafe(parts.length&&textName(parts.at(-1)));
  const {p,stack}=target(parts);const st=stat(p);
  requireSafe(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1n&&st.ino!==0n&&st.size>=0n&&st.size<=BigInt(MAX_FILE)&&eqPath(real(p),p));
  verifyChain(stack);return {p,stack,st};
 }
 function read(parts){
  const {p,stack,st}=file(parts);let fd;
  try{
   active();fd=fs.openSync(p,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));active();
   const opened=io(()=>fs.fstatSync(fd,{bigint:true}));
   requireSafe(opened.isFile()&&opened.nlink===1n&&!changed(st,opened));
   verifyChain(stack);requireSafe(!changed(st,stat(p))&&eqPath(real(p),p));
   const b=Buffer.alloc(Number(st.size));let n=0;
   while(n<b.length){const got=io(()=>fs.readSync(fd,b,n,Math.min(4096,b.length-n),n));requireSafe(got>0);n+=got;}
   const end=io(()=>fs.fstatSync(fd,{bigint:true}));
   const after=stat(p);
   requireSafe(!changed(st,end)&&!changed(st,after)&&end.nlink===1n&&after.nlink===1n&&!after.isSymbolicLink()&&eqPath(real(p),p));
   verifyChain(stack);active();return {text:safeText(new TextDecoder('utf-8',{fatal:true}).decode(b)),size:b.length};
  }finally{if(fd!==undefined)fs.closeSync(fd);}
 }
 function scan(parts,onEntry){
  let seen=0,truncated=false;const visited=new Set();
  function visit(ps){
   if(ps.length>=MAX_DEPTH){truncated=true;return;}
   const {p,stack,st}=directory(ps);const id=String(st.dev)+':'+String(st.ino);
   requireSafe(!visited.has(id));visited.add(id);
   let d;
   try{
    active();d=fs.opendirSync(p);active();verifyChain(stack);
    while(seen<MAX_ENTRIES){
     const e=io(()=>d.readSync());if(e===null)return;
     seen++;
     if(!validPart(e.name)||e.isSymbolicLink())continue;
     const child=ps.concat(e.name);
     let kind,size;
     try{
      if(e.isDirectory()){directory(child);kind='directory';}
      else if(e.isFile()&&textName(e.name)){size=Number(file(child).st.size);kind='file';}
     }catch(err){if(err instanceof Denied&&err.code==='STOPPED')throw err;/* inaccessible entries omitted */}
     if(kind){if(onEntry(child,kind,size)===false){truncated=true;return;}if(kind==='directory')visit(child);}
     if(truncated)return;
    }
    truncated=true;
   }finally{if(d)d.closeSync();verifyChain(stack);}
  }
  visit(parts);return truncated;
 }
 function fits(result,key,item){
  result[key].push(item);if(bytes(result)>CAP-32){result[key].pop();result.truncated=true;return false;}return true;
 }
 function resultFor(name,args){
  if(name==='read_skill_reference'){
   const safe=safeText(skillReference);let text='',truncated=false;
   for(const c of safe){if(bytes({ok:true,untrusted:true,text:text+c,truncated:true})>CAP){truncated=true;break;}text+=c;}
   return {ok:true,untrusted:true,text,truncated};
  }
  const rel=own(args,'path')?args.path:'',parts=split(rel,name!=='read_file');
  if(name==='list_files'){
   const r={ok:true,untrusted:true,entries:[],truncated:false};
   const incomplete=scan(parts,(ps,kind)=>fits(r,'entries',{path:ps.join('/'),kind}));
   r.truncated=r.truncated||incomplete;return r;
  }
  if(name==='read_file'){
   const {text}=read(parts),list=text.split(/\r?\n/),start=args.startLine??1,max=args.maxLines??60;
   const r={ok:true,untrusted:true,lines:[],truncated:false};
   let i=start-1;for(;i<list.length&&i<start-1+max;i++)if(!fits(r,'lines',{line:i+1,text:list[i]}))break;
   r.truncated=r.truncated||i<list.length;return r;
  }
  const query=args.query.toLowerCase(),r={ok:true,untrusted:true,matches:[],truncated:false};let scanned=0;
  const inspect=(ps,kind,size)=>{
   if(kind!=='file')return true;
   // Reserve file size (bounded) before any read, avoiding unbounded work.
   const reserve=Math.min(MAX_FILE,Math.max(1024,Number.isFinite(size)?size:MAX_FILE));
   if(scanned+reserve>MAX_SCAN)return false;
   scanned+=reserve;
   let t;try{t=read(ps).text;}catch(err){if(err instanceof Denied&&err.code==='STOPPED')throw err;return true;}
   const lines=t.split(/\r?\n/);
   for(let i=0;i<lines.length;i++){active();if(lines[i].toLowerCase().includes(query)&&!fits(r,'matches',{path:ps.join('/'),line:i+1,text:lines[i]}))return false;}
   return true;
  };
  let isDir=false;
  if(parts.length){
   try{directory(parts);isDir=true;}
   catch(err){if(err instanceof Denied&&err.code==='STOPPED')throw err;}
  }
  if(parts.length&&!isDir&&textName(parts.at(-1))){const {st}=file(parts);if(!inspect(parts,'file',Number(st.size)))r.truncated=true;}
  else {const inc=scan(parts,inspect);r.truncated=r.truncated||inc;}
  return r;
 }
 function validate(name,args){
  const def=internalDefs.find(d=>d.function.name===name);
  requireSafe(def&&plain(args),'ARGUMENT');
  const spec=def.function.parameters;
  for(const key of Object.keys(args)){
   requireSafe(own(spec.properties,key),'ARGUMENT');const p=spec.properties[key],v=args[key];
   requireSafe(p.type==='string'?typeof v==='string'&&v.length>=p.minLength&&v.length<=p.maxLength&&!controls.test(v):Number.isSafeInteger(v)&&v>=p.minimum&&v<=p.maximum,'ARGUMENT');
  }
  requireSafe(spec.required.every(k=>own(args,k)),'ARGUMENT');
 }
 function execute(name,args){
  const tool=internalDefs.some(d=>d.function.name===name)?name:'unknown';
  const failure=code=>({ok:false,untrusted:true,code});
  const envelope=(result,call)=>({result,receipt:{tool,ok:result.ok,call,bytes:bytes(result)}});
  try{active();}catch{return envelope(failure('STOPPED'),calls);}
  if(calls>=MAX_CALLS)return envelope(failure('BUDGET'),calls);
  ++calls;let result;
  try{validate(name,args);active();result=resultFor(name,args);active();requireSafe(bytes(result)<=CAP,'BUDGET');}
  catch(err){result=failure(err instanceof Denied?err.code:'UNAVAILABLE');}
  totalBytes+=bytes(result);return envelope(result,calls);
 }
 return {definitions,execute,counts:()=>({calls,bytes:totalBytes,reservedBytes:calls*CAP})};
}
module.exports={createWorkspaceTools,pinWorkspaceRoot,assertWorkspaceRoot,groupReadToolDefinitions,isGroupReadToolSession};
