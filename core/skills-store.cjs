'use strict';
// A user-owned profile for explicit, offline installation. No shell, network, git,
// plugins or model calls. Neither package metadata nor SKILL.md grants permission.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const yaml = require('js-yaml');
const LIMIT = Object.freeze({file:256*1024,total:2*1024*1024,files:64,depth:8,dirs:64,meta:16384,preview:8,ttl:300000});
const MAX_RECORD = 3*1024*1024;
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SHA = /^[a-f0-9]{64}$/;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const ok = (v,reason) => {if(!v) throw new Error(reason);};
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
const plain = v => v && typeof v === 'object' && [Object.prototype,null].includes(Object.getPrototypeOf(v));
const copy = v => JSON.parse(JSON.stringify(v));
const eq = (a,b) => (process.platform==='win32'||process.platform==='darwin')?a.toLowerCase()===b.toLowerCase():a===b;
const same = (a,b) => a.dev===b.dev && a.ino===b.ino && a.ino!==0n;
const isUnc = p => typeof p==='string' && /^\\\\|^\/\//.test(p);
const localAbs = p => typeof p==='string' && path.isAbsolute(p) && path.resolve(p)===p && !isUnc(p) && (process.platform!=='win32'||/^[A-Za-z]:\\/.test(p));
const UNSAFE_CTRL = /[\x00-\x08\x0b-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;
const UNSAFE_DOC_CTRL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;
const within = (base,p) => {const r=path.relative(base,p);return r==='' || (!path.isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+path.sep));};
const text = (b) => new TextDecoder('utf-8',{fatal:true}).decode(b);
function validPart(p) {
  return typeof p==='string' && p.length<=100 && /^[a-zA-Z0-9][a-zA-Z0-9 _.-]*$/.test(p) &&
    !/[. ]$/.test(p) && !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(p);
}
function logical(p) {
  ok(typeof p==='string' && p.length<=240,'Ruta del paquete inválida');
  const ps=p.split('/'); ok(ps.length<=LIMIT.depth && ps.every(validPart),'Ruta del paquete no permitida');return ps;
}
function directory(p) {
  const resolved=path.resolve(p);
  ok(!isUnc(resolved)&&(process.platform!=='win32'||/^[A-Za-z]:\\/.test(resolved)),'Directorio de red o no local no permitido');
  const rel=path.parse(resolved);
  let current=rel.root;
  for(const seg of resolved.slice(rel.root.length).split(path.sep).filter(Boolean)){
    current=path.join(current,seg);const st=fs.lstatSync(current,{bigint:true});
    ok(st.isDirectory()&&!st.isSymbolicLink()&&eq(fs.realpathSync.native(current),current),'Directorio no canónico o enlace');
  }
  return resolved;
}
function ensure(parent,child) {
  directory(parent);const p=path.join(parent,child);try{fs.mkdirSync(p,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}return directory(p);
}
function statFile(p) {
  directory(path.dirname(p));const st=fs.lstatSync(p,{bigint:true});
  ok(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1n&&eq(fs.realpathSync.native(p),p),'Fichero enlazado o especial');return st;
}
function readSafe(p,max) {
  const before=statFile(p);ok(before.size<=BigInt(max),'Fichero demasiado grande');
  const fd=fs.openSync(p,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
  try{
    const st=fs.fstatSync(fd,{bigint:true});ok(same(before,st)&&st.nlink===1n&&st.size===before.size,'Fichero cambiado al abrir');
    const data=Buffer.alloc(Number(st.size));let n=0;
    while(n<data.length){const got=fs.readSync(fd,data,n,data.length-n,null);ok(got>0,'Fichero truncado');n+=got;}
    const end=fs.fstatSync(fd,{bigint:true});const after=statFile(p);
    ok(same(st,after)&&end.mtimeNs===st.mtimeNs&&end.ctimeNs===st.ctimeNs&&end.size===st.size&&after.nlink===1n,'Fichero cambiado durante lectura');
    return data;
  }finally{fs.closeSync(fd);}
}
function writeNew(p,data) {
  const parent=directory(path.dirname(p)), before=fs.lstatSync(parent,{bigint:true});
  const fd=fs.openSync(p,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|(fs.constants.O_NOFOLLOW||0),0o600);
  try{
    const st=fs.fstatSync(fd,{bigint:true});ok(same(st,statFile(p))&&same(before,fs.lstatSync(parent,{bigint:true})),'Destino cambiado');
    fs.writeFileSync(fd,data);fs.fsyncSync(fd);
    ok(same(st,statFile(p))&&same(before,fs.lstatSync(parent,{bigint:true})),'Destino cambiado');
  }finally{fs.closeSync(fd);}
}
function boundedNames(dir,max) {
  directory(dir);const d=fs.opendirSync(dir);const names=[];
  try{for(let e;(e=d.readSync());){ok(names.length<max,'Demasiadas entradas');names.push(e.name);}}
  finally{d.closeSync();}return names.sort();
}
function snapshotLocal(dir) {
  ok(localAbs(dir),'Carpeta local no canónica');directory(dir);
  const files=[];let size=0,dirs=0;
  function scan(current,prefix) {
    for(const n of boundedNames(current,LIMIT.files+LIMIT.dirs)){
      const rel=prefix?prefix+'/'+n:n;logical(rel);const p=path.join(current,n),s=fs.lstatSync(p,{bigint:true});
      ok(!s.isSymbolicLink(),'No se admiten enlaces en skills');
      if(s.isDirectory()){ok(++dirs<=LIMIT.dirs,'Demasiadas carpetas');directory(p);scan(p,rel);}
      else{ok(process.platform==='win32'||(s.mode&0o111n)===0n,'No se importan archivos locales con bit de ejecución');ok(files.length<LIMIT.files,'Demasiados ficheros');const b=readSafe(p,Math.min(LIMIT.file,LIMIT.total-size));size+=b.length;files.push({path:rel,contentBase64:b.toString('base64')});}
    }
    directory(current);
  }
  scan(dir,'');return {source:{kind:'local',folder:path.basename(dir)},files};
}
function sourceInfo(s,allowLocal){
  ok(plain(s),'Falta procedencia');
  if(s.kind==='local'&&allowLocal){ok(validPart(s.folder),'Nombre de carpeta inválido');return {kind:'local',folder:s.folder};}
  ok(typeof s.folder==='string'&&s.folder.length<=240,'Carpeta de origen inválida');
  if(s.kind==='builtin'){
    ok(s.url==='builtin:agentlazo'&&s.commit==='0.6.0-preview.1'&&NAME.test(s.folder)&&s.folder.length<=64,'Procedencia integrada inválida');
  }else{
    ok(s.kind==='github'&&typeof s.url==='string'&&s.url.length<=1024&&typeof s.commit==='string'&&/^[a-f0-9]{40}$/.test(s.commit),'Procedencia GitHub inválida');
    const m=/^https:\/\/github\.com\/([a-z0-9-]{1,39})\/([a-z0-9_.-]{1,100})(?:\/tree\/([a-z0-9_.-]{1,100})(?:\/(.*?))?)?\/?$/i.exec(s.url);
    ok(m&&m[0]===s.url&&m[1]!=='.'&&m[2]!=='.'&&!m[2].includes('..')&&s.folder===(m[4]||''),'URL GitHub o carpeta no coincide');
    if(m[3])ok(validPart(m[3])&&!m[3].includes('..')&&!m[3].endsWith('.lock')&&(!/^[a-f0-9]{40}$/i.test(m[3])||m[3].toLowerCase()===s.commit),'La referencia no coincide con la procedencia');
    if(s.folder)logical(s.folder);
  }
  return {kind:s.kind,url:s.url,commit:s.commit,folder:s.folder};
}
function info(md){
  const m=/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/.exec(md);
  ok(m&&m[1].length<=LIMIT.meta&&m[2].trim(),'SKILL.md necesita cabecera YAML y cuerpo');
  const f=m[1];ok(f.split('\n').length<=180&&!/(^|[\s\[\]{},:])(?:[&*!](?=\S)|<<\s*:)/m.test(f),'Alias, tags, merges o anclas no admitidos');
  let depth=0,nodes=0;
  const meta=yaml.load(f,{schema:yaml.JSON_SCHEMA,json:false,listener:(event,state)=>{
    if(event==='open'){ok(++depth<10&&++nodes<=500,'Cabecera YAML demasiado compleja');}
    else if(event==='close'){ok(state.anchor==null,'Anclas no admitidas');depth--;}
  }});
  ok(plain(meta)&&typeof meta.name==='string'&&NAME.test(meta.name)&&meta.name.length<=64,'Nombre de skill inválido');
  const field=(k,len,required=false)=>{if(!own(meta,k)&&!required)return null;const v=meta[k];ok(typeof v==='string'&&v.trim().length>0&&v.length<=len&&!UNSAFE_CTRL.test(v),'Campo inválido: '+k);return v.trim();};
  const description=field('description',1024,true),license=field('license',512),compatibility=field('compatibility',500);
  if(own(meta,'metadata'))ok(plain(meta.metadata)&&Object.entries(meta.metadata).length<=32&&Object.entries(meta.metadata).every(([k,v])=>/^[a-zA-Z0-9_-]{1,64}$/.test(k)&&typeof v==='string'&&v.length<=512&&!UNSAFE_CTRL.test(v)),'metadata debe contener sólo cadenas cortas');
  const extensionKeys=Object.keys(meta.metadata||{});
  // Nonstandard presentation extensions (e.g. argument-hint) are retained
  // in the immutable package for inspection but never activate natively in 0.6.
  const unknown=extensionKeys.some(k=>!['author','version'].includes(k))||Object.keys(meta).some(k=>!['name','description','license','compatibility','metadata','allowed-tools'].includes(k));
  const tools=own(meta,'allowed-tools')||Object.keys(meta).concat(extensionKeys).some(k=>k!=='description'&&/tool|permission|hook|script/i.test(k));
  return {name:meta.name,description,license,compatibility,tools,unknown,instructions:m[2]};
}
function bundleRecord(b,allowLocal=false){
  ok(plain(b)&&Array.isArray(b.files)&&b.files.length>0&&b.files.length<=LIMIT.files,'Número de ficheros no admitido');
  const source=sourceInfo(b.source,allowLocal),names=new Map(),files=[];let total=0,executable=false,nonDoc=false;
  for(const f of b.files){
    ok(plain(f),'Entrada inválida');const ps=logical(f.path);let key='';
    for(let i=0;i<ps.length;i++){
      key+=(i?'/':'')+ps[i];const low=key.toLowerCase(),dir=i!==ps.length-1,old=names.get(low);
      ok(!old||(old.key===key&&dir&&old.dir),'Rutas duplicadas o ambiguas');names.set(low,{key,dir});
    }
    const s=f.contentBase64;
    ok(typeof s==='string'&&s.length<=4*Math.ceil(LIMIT.file/3)&&s.length%4===0,'Contenido de fichero inválido o excesivo');
    const bytes=Buffer.from(s,'base64');ok(bytes.toString('base64')===s&&bytes.length<=LIMIT.file&&(total+=bytes.length)<=LIMIT.total,'Límite o base64 inválido');
    const filename=ps.at(-1), active=/^(?:scripts?|bin|hooks?)$/i.test(ps[0])||/\.(?:js|cjs|mjs|ts|jsx|tsx|py|rb|sh|bash|zsh|cmd|bat|ps1|exe|dll|so|wasm|html?|svg|hta|lnk|jar|com|msi|vbs)$/i.test(filename)||bytes.subarray(0,2).toString()==='#!';
    executable ||= active;
    const docName=/\.(md|txt)$/i.test(filename)||/^(LICENSE|LICENCE|NOTICE)(?:\.(md|txt))?$/i.test(filename);
    if(!docName)nonDoc=true;else try{if(UNSAFE_DOC_CTRL.test(text(bytes)))nonDoc=true;}catch{nonDoc=true;}
    files.push({path:f.path,contentBase64:s,size:bytes.length});
  }
  files.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  const skill=files.find(f=>f.path==='SKILL.md');ok(skill,'Falta SKILL.md en la raíz');
  const md=text(Buffer.from(skill.contentBase64,'base64'));ok(!md.includes('\0'),'SKILL.md contiene caracteres nulos');
  const {name,description,license,compatibility,tools,unknown,instructions}=info(md);
  if(source.folder)ok(source.folder.split('/').at(-1)===name,'name no coincide con la carpeta de la skill');
  if(source.kind==='builtin')ok(license==='ISC','La skill integrada debe declarar ISC');
  // A capability declaration is never a grant. Unknown frontmatter and all
  // non-document files stay inert. Text review cannot prove a prompt benign.
  const risk={executable,tools,blockedNative:executable||tools||unknown||nonDoc};
  const encoded=files.map(({path,contentBase64})=>({path,contentBase64}));
  const digest=crypto.createHash('sha256').update('agentlazo:skill:v1\0').update(JSON.stringify([source,encoded])).digest('hex');
  return {digest,name,description,license,compatibility,source,files:files.map(({path,size})=>({path,size})),risk,instructions,encoded};
}
function createSkillStore(root,{now=Date.now}={}) {
  ok(localAbs(root),'Perfil no canónico');
  directory(path.dirname(root));root=ensure(path.dirname(root),path.basename(root));
  const pkg=ensure(root,'packages'), ws=ensure(root,'workspaces'), previews=new Map();
  const iso=()=>new Date(now()).toISOString();
  const existing=p=>{try{return fs.lstatSync(p);}catch(e){if(e.code==='ENOENT')return null;throw e;}};
  const json=(p,max)=>JSON.parse(text(readSafe(p,max)));
  const summary=(r,dt)=>{const {encoded,instructions,...fields}=r;return {...fields,id:r.digest,installedAt:dt};};
  function packageNames(extraBytes=0,adding=false){
    const names=boundedNames(pkg,128);
    ok(!adding||names.length<128,'Biblioteca llena');
    let total=extraBytes;for(const n of names){ok(/^[a-f0-9]{64}\.json$/.test(n),'Registro de biblioteca desconocido');total+=Number(statFile(path.join(pkg,n)).size);ok(total<=32*1024*1024,'Tamaño máximo de biblioteca excedido');}
    return names;
  }
  function record(id){
    ok(typeof id==='string'&&SHA.test(id),'Identificador de skill inválido');
    const data=json(path.join(pkg,id+'.json'),MAX_RECORD);ok(plain(data)&&typeof data.installedAt==='string'&&Number.isFinite(Date.parse(data.installedAt)),'Registro de skill inválido');
    const r=bundleRecord(data.bundle,true);ok(r.digest===id,'Falló la integridad de la biblioteca');return {r,installedAt:data.installedAt};
  }
  function preview(bundle,local){
    const r=bundleRecord(bundle,Boolean(local)),previewId=crypto.randomUUID();
    for(const [k,v] of previews)if(v.until<=now())previews.delete(k);
    if(previews.size>=LIMIT.preview)previews.delete(previews.keys().next().value);
    previews.set(previewId,{r,local,until:now()+LIMIT.ttl});
    const {encoded,...pub}=r;return copy({...pub,previewId});
  }
  function install(previewId,expectedDigest){
    const v=previews.get(previewId);ok(v&&v.until>now(),'Previsualización caducada o inexistente');
    ok(typeof expectedDigest==='string'&&expectedDigest===v.r.digest,'El hash confirmado no coincide');
    previews.delete(previewId);
    if(v.local)ok(bundleRecord(snapshotLocal(v.local),true).digest===expectedDigest,'Cambió la carpeta desde la previsualización');
    const r=v.r,dest=path.join(pkg,r.digest+'.json');
    if(!existing(dest)){
      const payload=JSON.stringify({installedAt:iso(),bundle:{source:r.source,files:r.encoded}});
      ok(Buffer.byteLength(payload)<=MAX_RECORD,'Paquete demasiado grande');packageNames(Buffer.byteLength(payload),true);
      // Exclusive create: a failed partial record never validates; no implicit
      // repair, replacement, truncation or deletion of another caller's files.
      try{writeNew(dest,payload);}catch(e){if(e.code!=='EEXIST')throw e;}
    }
    const saved=record(r.digest);return copy(summary(saved.r,saved.installedAt));
  }
  function workspace(wid){
    ok(typeof wid==='string'&&UUID.test(wid),'Identificador de espacio inválido');
    const parent=directory(path.join(ws,wid)),project=directory(path.join(parent,'project')),receipts=directory(path.join(parent,'receipts'));
    const m=json(path.join(parent,'workspace.json'),4096);ok(plain(m)&&m.id===wid&&typeof m.name==='string'&&m.name.length<=100&&typeof m.createdAt==='string'&&Number.isFinite(Date.parse(m.createdAt)),'Espacio inconsistente');
    return {project,receipts,meta:{id:wid,name:m.name,createdAt:m.createdAt}};
  }
  function refs(w) {
    return boundedNames(w.receipts,256).map(n=>{
      ok(n.endsWith('.json')&&NAME.test(n.slice(0,-5)),'Recibo de asignación inválido');
      const m=json(path.join(w.receipts,n),2048);
      ok(plain(m)&&m.name===n.slice(0,-5)&&typeof m.id==='string'&&SHA.test(m.id)&&m.digest===m.id,'Recibo inconsistente');
      let integrity='changed_or_missing';
      try{
        const {r}=record(m.id);
        ok(r.name===m.name&&!r.risk.blockedNative,'La skill ya no coincide con el recibo');
        verifyNative(path.join(w.project,'.agents','skills',m.name),r);
        integrity='verified';
      }catch{/* Read-only status, not an instruction to repair or delete. */}
      return {id:m.id,name:m.name,digest:m.digest,integrity};
    });
  }
  function verifyNative(dest,r){
    const b=snapshotLocal(dest);
    const v=bundleRecord({source:r.source,files:b.files},true);
    ok(v.digest===r.digest,'La copia del espacio ha cambiado');
  }
  const api={
    list:()=>packageNames().map(n=>{ok(n.endsWith('.json'),'Registro de biblioteca desconocido');const x=record(n.slice(0,-5));return summary(x.r,x.installedAt);}),
    previewLocal:dir=>{ok(localAbs(dir)&&!within(dir,root)&&!within(root,dir),'Seleccione una carpeta externa al perfil');return preview(snapshotLocal(dir),dir);},
    previewBundle:bundle=>preview(bundle,null),
    install,
    read:id=>{const x=record(id);return {...summary(x.r,x.installedAt),instructions:x.r.instructions};},
    listWorkspaces:()=>boundedNames(ws,256).map(wid=>{const w=workspace(wid);return {...w.meta,skills:refs(w)};}),
    createWorkspace:name=>{
      ok(typeof name==='string'&&name.trim().length>0&&name.trim().length<=100&&!/[\x00-\x1f\x7f]/.test(name),'Nombre de espacio inválido');
      ok(boundedNames(ws,256).length<256,'Límite de espacios alcanzado');
      const id=crypto.randomUUID(),parent=path.join(directory(ws),id);fs.mkdirSync(parent,{mode:0o700});
      ensure(parent,'project');ensure(parent,'receipts');
      const meta={id,name:name.trim(),createdAt:iso()};writeNew(path.join(parent,'workspace.json'),JSON.stringify(meta));return {...meta,skills:[]};
    },
    workspacePath:id=>workspace(id).project,
    assign:(wid,sid)=>{
      const w=workspace(wid),{r}=record(sid);ok(!r.risk.blockedNative,'Sólo se asignan skills de documentación sin permisos ni ejecutables');
      const base=path.join(w.project,'.agents','skills'),dest=path.join(base,r.name),receipt=path.join(w.receipts,r.name+'.json');
      if(existing(receipt)){
        const ref=refs(w).find(x=>x.name===r.name);ok(ref&&ref.digest===r.digest,'Ya existe otra versión asignada');
        ok(ref.integrity==='verified','La copia del espacio ha cambiado o falta');return {...w.meta,skills:refs(w)};
      }
      // Reserve a new name (never rename over a user's directory). Activate the
      // native skill only after writing bounded docs, by creating SKILL.md last.
      // An interrupted install leaves a non-overwritable, unclaimed folder.
      ensure(ensure(w.project,'.agents'),'skills');directory(base);fs.mkdirSync(dest,{mode:0o700});directory(dest);
      const ordered=r.encoded.filter(f=>f.path!=='SKILL.md').concat(r.encoded.filter(f=>f.path==='SKILL.md'));
      for(const f of ordered){
        const ps=logical(f.path);let d=dest;
        for(const sub of ps.slice(0,-1))d=ensure(d,sub);
        writeNew(path.join(d,ps.at(-1)),Buffer.from(f.contentBase64,'base64'));
      }
      verifyNative(dest,r);
      writeNew(receipt,JSON.stringify({id:sid,digest:r.digest,name:r.name}));
      return {...w.meta,skills:refs(w)};
    }
  };return Object.freeze(api);
}
module.exports={createSkillStore};
