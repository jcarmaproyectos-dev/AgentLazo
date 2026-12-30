'use strict';
// Trusted-main adapter for the optional Windows job host. This wrapper does
// NOT establish OS containment/egress evidence or enable the actual fixture;
// it only narrows the launch contract and preserves the observed ChildProcess.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawn}=require('node:child_process');
const {pinWorkspaceRoot,assertWorkspaceRoot}=require('./local-tools.cjs');
const HELPER='obscura-job-host.exe',MAX_HELPER=8*2**20;
const PIN=['exePath','runtimeRoot','manifestDigest','assertCurrent','assertIdentityCurrent'];
const OPTIONS=['cwd','env','shell','windowsHide','stdio'];
const FIXED_ENV=Object.freeze({
 OBSCURA_PARALLEL_RUNTIME:'0',OBSCURA_ISOLATE_STARTUP_CONCURRENCY:'1',OBSCURA_NAV_TIMEOUT_MS:'8000',
 OBSCURA_SCRIPT_DEADLINE_MS:'5000',OBSCURA_FETCH_TIMEOUT_MS:'5000',OBSCURA_CDP_COMMAND_TIMEOUT_MS:'10000',
 OBSCURA_FETCH_MAX_BODY_BYTES:'1048576',OBSCURA_NETWORK_BODY_BUFFER_ENTRIES:'0',OBSCURA_NETWORK_BODY_BUFFER_BYTES:'0',
 OBSCURA_IO_STREAM_MAX_ENTRIES:'1',OBSCURA_IO_STREAM_MAX_BYTES:'1048576',OBSCURA_MAX_LIVE_FRAMES:'4',
 OBSCURA_FRAME_MESSAGE_QUEUE_ENTRIES:'32',OBSCURA_FRAME_MESSAGE_QUEUE_BYTES:'65536'
});
const plain=x=>x!==null&&typeof x==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const exact=(x,keys)=>plain(x)&&Reflect.ownKeys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(x,k),'value'));
const fail=()=>{throw Error('Host de navegador local no verificado');};
const ok=x=>{if(!x)fail();};
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function canonical(p){
 return typeof p==='string'&&p.length<=1024&&/^[A-Za-z]:\\/.test(p)&&path.isAbsolute(p)&&path.resolve(p)===p&&path.normalize(p)===p&&
 !/[\x00-\x1f\x7f]/.test(p)&&!p.slice(3).includes(':')&&!p.slice(3).split('\\').some(x=>!x||/[. ]$/.test(x)||/[/<>"|?*]/.test(x));
}
const eq=(a,b)=>a.toLowerCase()===b.toLowerCase();
function below(a,b){const r=path.relative(a.toLowerCase(),b.toLowerCase());return !!r&&r!=='..'&&!r.startsWith('..'+path.sep)&&!path.isAbsolute(r);}
const overlap=(a,b)=>eq(a,b)||below(a,b)||below(b,a);
const sameStat=(a,b)=>a.ino===b.ino&&a.ino!==0n&&a.dev===b.dev&&a.nlink===b.nlink&&a.size===b.size&&a.birthtimeNs===b.birthtimeNs&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
function helperStat(p){
 const st=fs.lstatSync(p,{bigint:true});
 ok(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1n&&st.ino!==0n&&st.size>0n&&st.size<=BigInt(MAX_HELPER)&&eq(fs.realpathSync.native(p),p));return st;
}
function helperHash(p,parentPin,expectedStat=undefined){
 const parent=path.dirname(p),guard=()=>ok(assertWorkspaceRoot(parent,parentPin)===true);guard();
 const st=helperStat(p);if(expectedStat)ok(sameStat(st,expectedStat));guard();
 const fd=fs.openSync(p,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
 try{
  const open=fs.fstatSync(fd,{bigint:true});ok(open.isFile()&&sameStat(st,open));guard();ok(sameStat(st,helperStat(p)));
  const sha=crypto.createHash('sha256'),buf=Buffer.alloc(Math.min(65536,Number(st.size)));let pos=0;
  while(pos<Number(st.size)){const n=fs.readSync(fd,buf,0,Math.min(buf.length,Number(st.size)-pos),pos);ok(n>0);sha.update(buf.subarray(0,n));pos+=n;}
  guard();ok(sameStat(st,fs.fstatSync(fd,{bigint:true}))&&sameStat(st,helperStat(p)));guard();return {st,digest:sha.digest('hex')};
 }finally{fs.closeSync(fd);}
}
function fixedArray(a,values){
 return Array.isArray(a)&&Object.getPrototypeOf(a)===Array.prototype&&Reflect.ownKeys(a).length===values.length+1&&a.length===values.length&&values.every((v,i)=>Object.hasOwn(a,String(i))&&Object.hasOwn(Object.getOwnPropertyDescriptor(a,String(i)),'value')&&a[i]===v);
}
function safeEnvironment(session,bin,system){
 const env={HOME:session,USERPROFILE:session,APPDATA:session,LOCALAPPDATA:session,TEMP:session,TMP:session,TMPDIR:session,
  ...FIXED_ENV,SystemRoot:system,WINDIR:system,PATH:[bin,path.join(system,'System32')].join(path.delimiter)};
 return env;
}
function createObscuraJobSpawn({runtime,sessionDir,helperPath,helperSha256,checkActive,spawnImpl=spawn}={}){
 try{
  ok(process.platform==='win32'&&Number.isSafeInteger(process.pid)&&process.pid>0&&typeof checkActive==='function'&&typeof spawnImpl==='function');
  const guard=()=>ok(checkActive()===true);guard();
  ok(exact(runtime,PIN)&&canonical(runtime.exePath)&&canonical(runtime.runtimeRoot)&&below(runtime.runtimeRoot,runtime.exePath)&&path.basename(runtime.exePath).toLowerCase()==='obscura.exe'&&digest(runtime.manifestDigest)&&typeof runtime.assertCurrent==='function'&&typeof runtime.assertIdentityCurrent==='function');
  const pin=Object.freeze({...runtime});
  ok(canonical(sessionDir)&&!overlap(runtime.runtimeRoot,sessionDir)&&canonical(helperPath)&&path.basename(helperPath).toLowerCase()===HELPER&&digest(helperSha256)&&!overlap(runtime.runtimeRoot,helperPath)&&!overlap(sessionDir,helperPath));
  const helperParent=path.dirname(helperPath),helperPin=pinWorkspaceRoot(helperParent),sessionPin=pinWorkspaceRoot(sessionDir);
  const initial=helperHash(helperPath,helperPin);ok(initial.digest===helperSha256);
  const system=process.env.SystemRoot||process.env.SYSTEMROOT||process.env.WINDIR;ok(canonical(system));
  const system32=path.join(system,'System32'),systemPin=pinWorkspaceRoot(system32);
  const env=safeEnvironment(sessionDir,path.dirname(pin.exePath),system);let used=false;
  // Everything accepted by this function is data already captured by trusted
  // main/driver. The provider executable is never launched directly here.
  return function startJob(exe,args,options){
   if(used)fail();used=true;
   try{
    guard();ok(exe===pin.exePath&&fixedArray(args,['mcp'])&&exact(options,OPTIONS)&&options.cwd===sessionDir&&options.shell===false&&options.windowsHide===true&&fixedArray(options.stdio,['pipe','pipe','pipe'])&&exact(options.env,Object.keys(env))&&Object.keys(env).every(k=>options.env[k]===env[k]));
    ok(assertWorkspaceRoot(sessionDir,sessionPin)===true&&fs.readdirSync(sessionDir).length===0&&assertWorkspaceRoot(system32,systemPin)===true);guard();
    ok(PIN.every(k=>runtime[k]===pin[k])&&pin.assertCurrent()===true);guard();
    // Hash the host immediately before spawning; exact source identity must
    // survive the potentially slower runtime verification.
    const current=helperHash(helperPath,helperPin,initial.st);ok(current.digest===helperSha256);guard();
    ok(pin.assertIdentityCurrent()===true&&assertWorkspaceRoot(sessionDir,sessionPin)===true&&fs.readdirSync(sessionDir).length===0&&assertWorkspaceRoot(system32,systemPin)===true&&assertWorkspaceRoot(helperParent,helperPin)===true&&sameStat(initial.st,helperStat(helperPath)));
    guard();
    return spawnImpl(helperPath,['--parent-pid',String(process.pid),'--exe',pin.exePath],{cwd:sessionDir,env:{...env},shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']});
   }catch{fail();}
  };
 }catch{fail();}
}
module.exports={createObscuraJobSpawn};