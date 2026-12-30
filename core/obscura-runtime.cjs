'use strict';
// Local-only installer of an exact, pinned release. No network/process APIs.
// Archive retained as the cryptographic anchor: an editable manifest alone
// cannot authenticate binaries. All path checks fail closed.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const {pinWorkspaceRoot,assertWorkspaceRoot}=require('./local-tools.cjs');
const OBSCURA_RELEASE=Object.freeze({
 version:'0.3.0',platform:'win32',arch:'x64',variant:'render',archiveName:'obscura-x86_64-windows.zip',
 sha256:'953de759aef7839876a03423cd905d64ad79a334be28bce4bc1cec642acea579',
 license:'Apache-2.0',releaseUrl:'https://github.com/h4ckf0r0day/obscura/releases/tag/v0.3.0'
});
const MiB=2**20,ARCHIVE_MAX=80*MiB,FILE_MAX=128*MiB,TOTAL_MAX=256*MiB,ENTRY_MAX=1024,MANIFEST_MAX=1024*1024,TTL=120000;
const HEX=/^[a-f0-9]{64}$/,plain=x=>x!==null&&typeof x==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const exact=(x,keys)=>plain(x)&&Reflect.ownKeys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(x,k),'value'));
const fail=()=>{throw Error('Runtime Obscura no disponible o no verificado');};
const ok=x=>{if(!x)fail();};
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const eq=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.ino!==0n&&a.birthtimeNs===b.birthtimeNs;
const changed=(a,b)=>!same(a,b)||a.size!==b.size||a.mtimeNs!==b.mtimeNs||a.ctimeNs!==b.ctimeNs||a.nlink!==b.nlink;
function localPath(p){
 ok(typeof p==='string'&&p.length<=1024&&path.isAbsolute(p)&&path.resolve(p)===p&&path.normalize(p)===p&&!p.startsWith('\\')&&!/[\x00-\x1f\x7f]/.test(p));
 if(process.platform==='win32')ok(/^[A-Za-z]:\\/.test(p)&&!p.slice(3).includes(':'));
 return p;
}
function statFile(p,max){const st=fs.lstatSync(p,{bigint:true});ok(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1n&&st.ino!==0n&&st.size>=0n&&st.size<=BigInt(max)&&eq(fs.realpathSync.native(p),p));return st;}
function fileRead(p,max,pin=undefined,expected=undefined,asHash=false){
 localPath(p);const parent=path.dirname(p),pp=pin??pinWorkspaceRoot(parent),guard=()=>ok(assertWorkspaceRoot(parent,pp)===true);
 guard();const st=statFile(p,max);if(expected)ok(!changed(st,expected));guard();
 const fd=fs.openSync(p,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
 try{
  const opened=fs.fstatSync(fd,{bigint:true});ok(opened.isFile()&&opened.nlink===1n&&!changed(st,opened));guard();ok(!changed(st,statFile(p,max)));
  const out=asHash?crypto.createHash('sha256'):Buffer.alloc(Number(st.size)),chunk=asHash?Buffer.alloc(Math.min(1*MiB,Number(st.size))):out;let n=0;
  while(n<Number(st.size)){
   const count=fs.readSync(fd,chunk,asHash?0:n,Math.min(asHash?chunk.length:1*MiB,Number(st.size)-n),n);ok(count>0);
   if(asHash)out.update(chunk.subarray(0,count));n+=count;
  }
  const end=fs.fstatSync(fd,{bigint:true});guard();ok(end.nlink===1n&&!changed(st,end)&&!changed(st,statFile(p,max)));guard();
  return {st,pin:pp,...(asHash?{digest:out.digest('hex')}:{data:out})};
 }finally{fs.closeSync(fd);}
}
function exists(p){try{fs.lstatSync(p);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}}
function mkdirPinned(p,parentPin,exclusive=true){
 const parent=path.dirname(p);ok(assertWorkspaceRoot(parent,parentPin)===true);
 try{fs.mkdirSync(p,{mode:0o700});}catch(e){if(exclusive||e.code!=='EEXIST')throw e;}
 ok(assertWorkspaceRoot(parent,parentPin)===true);const pin=pinWorkspaceRoot(p);ok(assertWorkspaceRoot(p,pin)===true);return pin;
}
function writeNew(p,data,pp){
 const parent=path.dirname(p),guard=()=>ok(assertWorkspaceRoot(parent,pp)===true);guard();
 const fd=fs.openSync(p,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|(fs.constants.O_NOFOLLOW||0),0o600);
 try{
  let st=fs.fstatSync(fd,{bigint:true});guard();ok(st.isFile()&&st.nlink===1n&&same(st,statFile(p,data.length)));
  fs.writeFileSync(fd,data);fs.fsyncSync(fd);const end=fs.fstatSync(fd,{bigint:true});guard();ok(end.nlink===1n&&same(st,end)&&end.size===BigInt(data.length)&&!changed(end,statFile(p,data.length)));guard();
 }finally{fs.closeSync(fd);}
}
const CRCT=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);return c>>>0;});
function crc(b){let c=0xffffffff;for(let i=0;i<b.length;i++)c=(c>>>8)^CRCT[(c^b[i])&255];return (c^0xffffffff)>>>0;}
const nameSegment=s=>typeof s==='string'&&s.length>=1&&s.length<=100&&/^[A-Za-z0-9_. -]+$/.test(s)&&s!=='.'&&s!=='..'&&!/^[ .]|[ .]$/.test(s)&&!/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(s);
function zipName(b){
 // Deliberately ASCII: rejects encoding ambiguities, Windows aliases and
 // Unicode normalization/case-fold collisions.
 ok(b.length>=1&&b.length<=240&&b.every(x=>x>=0x20&&x<=0x7e));
 const name=b.toString('ascii'),dir=name.endsWith('/'),parts=(dir?name.slice(0,-1):name).split('/');
 ok(parts.length<=16&&parts.every(nameSegment));return {name:parts.join('/'),dir,parts};
}
function extras(b){
 for(let p=0;p<b.length;){ok(p+4<=b.length);const id=b.readUInt16LE(p),length=b.readUInt16LE(p+2);p+=4;
 // Known harmless timestamp and uid/gid only. ZIP64, links, encoded paths
 // and unknown archive extensions are intentionally not supported.
 ok([0x5455,0x000a,0x7875,0x7855].includes(id)&&p+length<=b.length);p+=length;}
}
function parseZip(bytes){
 ok(Buffer.isBuffer(bytes)&&bytes.length>=22&&bytes.length<=ARCHIVE_MAX);
 const u16=p=>bytes.readUInt16LE(p),u32=p=>bytes.readUInt32LE(p);
 let e=-1;for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--)if(u32(p)===0x06054b50&&p+22+u16(p+20)===bytes.length){ok(e===-1);e=p;}
 ok(e>=0&&u16(e+4)===0&&u16(e+6)===0&&u16(e+8)===u16(e+10));
 const count=u16(e+10),cdBytes=u32(e+12),cdOffset=u32(e+16);
 ok(count>0&&count<=ENTRY_MAX&&cdOffset<e&&cdOffset+cdBytes===e);
 const entries=[],nodes=new Map();let total=0,p=cdOffset;
 function node(n,dir,explicit){
  const key=n.toLowerCase(),previous=nodes.get(key);
  if(previous){ok(previous.name===n&&previous.dir===dir&&dir&&!(explicit&&previous.explicit));if(explicit)previous.explicit=true;}
  else nodes.set(key,{name:n,dir,explicit});
  ok(nodes.size<=ENTRY_MAX*2);
 }
 for(let i=0;i<count;i++){
  ok(p+46<=e&&u32(p)===0x02014b50);
  const made=u16(p+4),need=u16(p+6),flags=u16(p+8),method=u16(p+10),checksum=u32(p+16),packed=u32(p+20),size=u32(p+24),
   nl=u16(p+28),xl=u16(p+30),cl=u16(p+32),disk=u16(p+34),ext=u32(p+38),offset=u32(p+42);
  const end=p+46+nl+xl+cl;ok(end<=e&&disk===0&&need<=20&&[0,8].includes(method)&&!(flags&~0x080e)&&(!(flags&6)||method===8)&&offset<cdOffset&&size<=FILE_MAX&&packed<=ARCHIVE_MAX);
  const nameBytes=bytes.subarray(p+46,p+46+nl),n=zipName(nameBytes);extras(bytes.subarray(p+46+nl,p+46+nl+xl));
  const unix=(ext>>>16)&0xf000;
  ok(!(ext&0x400)&&!(ext&0x08)&&(!unix||unix===(n.dir?0x4000:0x8000))&&(!(ext&0x10)||n.dir));
  if(n.dir)ok(size===0&&method===0&&packed===0&&checksum===0);
  else{total+=size;ok(total<=TOTAL_MAX&&(method!==0||packed===size)&&(size===0||packed>0)&&size<=Math.max(1024,packed*256));}
  for(let j=1;j<n.parts.length;j++)node(n.parts.slice(0,j).join('/'),true,false);node(n.name,n.dir,true);
  ok(offset+30<=cdOffset&&u32(offset)===0x04034b50&&u16(offset+4)===need&&u16(offset+6)===flags&&u16(offset+8)===method);
  const lcrc=u32(offset+14),lpacked=u32(offset+18),lsize=u32(offset+22),ln=u16(offset+26),lx=u16(offset+28);
  const dataAt=offset+30+ln+lx,dataEnd=dataAt+packed;ok(ln===nl&&dataEnd<=cdOffset&&bytes.subarray(offset+30,offset+30+ln).equals(nameBytes));
  extras(bytes.subarray(offset+30+ln,dataAt));
  let localEnd=dataEnd;
  if(flags&8){
   ok((lcrc===0||lcrc===checksum)&&(lpacked===0||lpacked===packed)&&(lsize===0||lsize===size));
   let dd=dataEnd;ok(dd+12<=cdOffset);if(u32(dd)===0x08074b50){dd+=4;ok(dd+12<=cdOffset);}
   ok(u32(dd)===checksum&&u32(dd+4)===packed&&u32(dd+8)===size);localEnd=dd+12;
  }else ok(lcrc===checksum&&lpacked===packed&&lsize===size);
  entries.push({name:n.name,dir:n.dir,method,checksum,packed,size,offset,dataAt,localEnd});
  p=end;
 }
 ok(p===e);let next=0;for(const x of [...entries].sort((a,b)=>a.offset-b.offset)){ok(x.offset===next&&x.localEnd>x.offset);next=x.localEnd;}ok(next===cdOffset);
 const files=entries.filter(x=>!x.dir),dirs=[...nodes.values()].filter(x=>x.dir).map(x=>x.name).sort();
 const exe=files.filter(x=>path.posix.basename(x.name).toLowerCase()==='obscura.exe'),worker=files.filter(x=>path.posix.basename(x.name).toLowerCase()==='obscura-worker.exe');
 ok(exe.length===1&&worker.length===1&&path.posix.dirname(exe[0].name)===path.posix.dirname(worker[0].name)&&exe[0].size>0&&worker[0].size>0);
 return {files,dirs,exe:exe[0].name,worker:worker[0].name};
}
function decoded(bytes,x){
 const raw=bytes.subarray(x.dataAt,x.dataAt+x.packed);
 let data;if(x.method===0)data=raw;else{
  const d=zlib.inflateRawSync(raw,{maxOutputLength:Math.max(1,x.size),info:true});ok(d.engine.bytesWritten===raw.length);data=d.buffer;
 }
 ok(data.length===x.size&&crc(data)===x.checksum);return data;
}
function derive(bytes,parsed,released){
 const files=parsed.files.map(x=>({path:x.name,size:x.size,sha256:hash(decoded(bytes,x))})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 return {version:1,release:released,dirs:parsed.dirs,files,exe:parsed.exe,worker:parsed.worker};
}
function createObscuraRuntime({root,clock=Date.now,release=OBSCURA_RELEASE}={}){
 try{
  localPath(root);ok(typeof clock==='function'&&exact(release,Object.keys(OBSCURA_RELEASE))&&Object.keys(OBSCURA_RELEASE).every(k=>k==='sha256'?typeof release[k]==='string'&&HEX.test(release[k]):release[k]===OBSCURA_RELEASE[k]));
  const released=Object.freeze({...release}),parentPin=pinWorkspaceRoot(path.dirname(root)),rootPin=mkdirPinned(root,parentPin,false);
  const rootOK=()=>ok(assertWorkspaceRoot(root,rootPin)===true);
  const installed=path.join(root,'runtime'),payload=path.join(installed,'payload'),archive=path.join(installed,'archive.zip'),manifestFile=path.join(installed,'manifest.json'),sessions=path.join(root,'sessions');
  let preview=null,cache=null;
  const now=()=>{const t=clock();ok(Number.isSafeInteger(t)&&t>=0&&t<=Number.MAX_SAFE_INTEGER-TTL);return t;};
  const pub=state=>({state,release:{...released}});
  function pinnedArchive(p,expected){
   rootOK();const a=fileRead(p,ARCHIVE_MAX,expected?.pin,expected?.st);
   ok(hash(a.data)===released.sha256);rootOK();return a;
  }
  function previewArchive(filePath){
   try{
    preview=null;rootOK();ok(!exists(installed));const a=pinnedArchive(filePath),parsed=parseZip(a.data),m=derive(a.data,parsed,released);
    const previewId=crypto.randomUUID(),created=now(),expiresAt=created+TTL,manifestDigest=hash(JSON.stringify(m)),size=a.data.length,digest=hash(JSON.stringify({previewId,expiresAt,size,release:released,manifestDigest}));
    preview={filePath,st:a.st,pin:a.pin,id:previewId,digest,created,expiresAt,manifestDigest};
    return {previewId,digest,size,release:{...released},expiresAt};
   }catch{fail();}
  }
  function payloadVerify(m,pin,prior=undefined){
   const expectedFiles=new Map(m.files.map(x=>[x.path,x])),expectedDirs=new Set(m.dirs),files=new Map(),dirs=new Map();
   function visit(dir,rel,dp){
    rootOK();ok(assertWorkspaceRoot(dir,dp)===true);
    const initial=fs.lstatSync(dir,{bigint:true});ok(initial.isDirectory()&&!initial.isSymbolicLink());
    if(prior)ok(prior.dirs.has(rel)&&!changed(prior.dirs.get(rel).st,initial));
    ok(!dirs.has(rel));dirs.set(rel,{pin:dp,st:initial});
    const d=fs.opendirSync(dir);try{for(let x;(x=d.readSync())!==null;){
     ok(nameSegment(x.name));const target=path.join(dir,x.name),r=rel?rel+'/'+x.name:x.name;
     ok(assertWorkspaceRoot(dir,dp)===true);const st=fs.lstatSync(target,{bigint:true});
     if(st.isDirectory()&&!st.isSymbolicLink()){
      ok(expectedDirs.has(r)&&!dirs.has(r));const child=prior?prior.dirs.get(r)?.pin:pinWorkspaceRoot(target);ok(child);visit(target,r,child);
     }else{
      const e=expectedFiles.get(r);ok(e&&!files.has(r)&&st.size===BigInt(e.size));
      if(prior){const checked=statFile(target,FILE_MAX);ok(prior.files.has(r)&&!changed(prior.files.get(r),checked));files.set(r,checked);}
      else{const got=fileRead(target,FILE_MAX,dp,undefined,true);ok(got.digest===e.sha256);files.set(r,got.st);}
     }
     ok(assertWorkspaceRoot(dir,dp)===true);
    }}finally{d.closeSync();}
    ok(assertWorkspaceRoot(dir,dp)===true&&!changed(initial,fs.lstatSync(dir,{bigint:true})));
   }
   visit(payload,'',pin);ok(files.size===expectedFiles.size&&dirs.size===expectedDirs.size+1);
   return {files,dirs};
  }
  function sameIdentity(a,b){
   return a.files.size===b.files.size&&a.dirs.size===b.dirs.size&&[...a.files].every(([k,s])=>b.files.has(k)&&!changed(s,b.files.get(k)))&&[...a.dirs].every(([k,x])=>b.dirs.has(k)&&!changed(x.st,b.dirs.get(k).st));
  }
  function exactInstalled(){ok(JSON.stringify(fs.readdirSync(installed).sort())===JSON.stringify(['archive.zip','manifest.json','payload']));}
  function identityCurrent(v){
   rootOK();ok(assertWorkspaceRoot(installed,v.runtimePin)===true&&assertWorkspaceRoot(payload,v.payloadPin)===true);
   ok(!changed(v.runtimeStat,fs.lstatSync(installed,{bigint:true})));exactInstalled();
   ok(!changed(v.archiveStat,statFile(archive,ARCHIVE_MAX))&&!changed(v.manifestStat,statFile(manifestFile,MANIFEST_MAX)));
   payloadVerify(v.manifest,v.payloadPin,v.identity);
   rootOK();ok(assertWorkspaceRoot(installed,v.runtimePin)===true&&assertWorkspaceRoot(payload,v.payloadPin)===true);
   exactInstalled();ok(!changed(v.runtimeStat,fs.lstatSync(installed,{bigint:true}))&&!changed(v.archiveStat,statFile(archive,ARCHIVE_MAX))&&!changed(v.manifestStat,statFile(manifestFile,MANIFEST_MAX)));
   return true;
  }
  function verify(){
   rootOK();const runtimePin=pinWorkspaceRoot(installed),payloadPin=pinWorkspaceRoot(payload);
   const runtimeStat=fs.lstatSync(installed,{bigint:true});exactInstalled();
   const a=fileRead(archive,ARCHIVE_MAX,runtimePin,undefined,true);ok(a.digest===released.sha256);
   if(!cache||changed(a.st,cache.st)){
    const full=pinnedArchive(archive,{st:a.st,pin:runtimePin}),parsed=parseZip(full.data);
    const m=derive(full.data,parsed,released),raw=Buffer.from(JSON.stringify(m));ok(raw.length<=MANIFEST_MAX);
    cache={st:a.st,m,raw,digest:hash(raw)};
   }
   const actual=fileRead(manifestFile,MANIFEST_MAX,runtimePin);ok(actual.data.equals(cache.raw));
   const identity=payloadVerify(cache.m,payloadPin);
   rootOK();ok(assertWorkspaceRoot(installed,runtimePin)===true&&assertWorkspaceRoot(payload,payloadPin)===true);
   exactInstalled();ok(!changed(runtimeStat,fs.lstatSync(installed,{bigint:true}))&&!changed(cache.st,statFile(archive,ARCHIVE_MAX))&&!changed(actual.st,statFile(manifestFile,MANIFEST_MAX)));
   return {exePath:path.join(payload,...cache.m.exe.split('/')),runtimeRoot:payload,manifestDigest:cache.digest,runtimePin,payloadPin,identity,runtimeStat,archiveStat:a.st,manifestStat:actual.st,manifest:cache.m};
  }
  function install(previewId,digest){
   try{
    const p=preview;preview=null;const t=now();rootOK();ok(p&&p.id===previewId&&p.digest===digest&&t>=p.created&&t<p.expiresAt&&!exists(installed));
    const a=pinnedArchive(p.filePath,p),parsed=parseZip(a.data),m=derive(a.data,parsed,released),raw=Buffer.from(JSON.stringify(m));
    ok(raw.length<=MANIFEST_MAX&&hash(raw)===p.manifestDigest);rootOK();
    const rp=mkdirPinned(installed,rootPin),pp=mkdirPinned(payload,rp),pins=new Map([['',pp]]);
    writeNew(archive,a.data,rp);
    for(const dir of parsed.dirs.sort((a,b)=>a.split('/').length-b.split('/').length||a.localeCompare(b))){
     const parent=path.posix.dirname(dir)==='.'?'':path.posix.dirname(dir),pin=pins.get(parent);ok(pin);const dest=path.join(payload,...dir.split('/'));pins.set(dir,mkdirPinned(dest,pin));
    }
    for(const x of parsed.files){rootOK();ok(assertWorkspaceRoot(installed,rp)===true&&assertWorkspaceRoot(payload,pp)===true);
     const parent=path.posix.dirname(x.name)==='.'?'':path.posix.dirname(x.name),pin=pins.get(parent);ok(pin);
     writeNew(path.join(payload,...x.name.split('/')),decoded(a.data,x),pin);
    }
    writeNew(manifestFile,raw,rp);verify();return pub('verified');
   }catch{fail();}
  }
  function status(){try{rootOK();if(!exists(installed))return pub('missing');verify();return pub('verified');}catch{return pub('invalid');}}
  function verifyForLaunch(){
   try{
    const v=verify();return Object.freeze({exePath:v.exePath,runtimeRoot:v.runtimeRoot,manifestDigest:v.manifestDigest,
     assertIdentityCurrent:()=>{try{return identityCurrent(v);}catch{fail();}},
     assertCurrent:()=>{
      try{rootOK();ok(assertWorkspaceRoot(installed,v.runtimePin)===true&&assertWorkspaceRoot(payload,v.payloadPin)===true);
       const n=verify();ok(n.manifestDigest===v.manifestDigest&&n.exePath===v.exePath&&sameIdentity(v.identity,n.identity)&&!changed(v.runtimeStat,n.runtimeStat)&&!changed(v.archiveStat,n.archiveStat)&&!changed(v.manifestStat,n.manifestStat));return true;}catch{fail();}
     }});
   }catch{fail();}
  }
  function createSessionDir(){
   try{rootOK();const sp=mkdirPinned(sessions,rootPin,false),p=path.join(sessions,crypto.randomUUID()),pin=mkdirPinned(p,sp);ok(fs.readdirSync(p).length===0&&assertWorkspaceRoot(p,pin)===true);return p;}catch{fail();}
  }
  return Object.freeze({previewArchive,install,status,verifyForLaunch,createSessionDir});
 }catch{fail();}
}
module.exports={OBSCURA_RELEASE,createObscuraRuntime};