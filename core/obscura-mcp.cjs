'use strict';
// Optional v0.3.0 stdio fixture only. No agent-supplied URLs, scripts, schemas,
// protocol endpoint, profiles or browser credentials. Native OS isolation and
// data-URI support still require a separately authorized pinned-binary pilot.
const {spawn}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{inflateSync}=require('node:zlib');
const {pinWorkspaceRoot,assertWorkspaceRoot}=require('./local-tools.cjs');
const MARKER='AGENTLAZO_OBSCURA_FIXTURE_17';
const HTML=`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'"><title>AgentLazo fixture</title></head><body><h1>${MARKER}</h1></body></html>`;
const FIXTURE_URL='data:text/html;base64,'+Buffer.from(HTML).toString('base64');
const MAX_PNG=2*1024*1024,MAX_LINE=3*1024*1024,MAX_WIRE=4*1024*1024,MAX_TEXT=8192,MAX_STDERR=65536;
const DEADLINE=60000,RPC_MS=10000,CLOSE_MS=1500,MIN_RAM=6*2**30;
const ERROR='Ensayo de navegador local no verificado.';
const fail=()=>{throw Error(ERROR);};
const safeError=()=>Error(ERROR);
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const exact=(x,keys)=>obj(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const canonical=x=>typeof x==='string'&&x.length<=1024&&path.isAbsolute(x)&&path.resolve(x)===x&&path.normalize(x)===x&&!x.startsWith('\\\\')&&!/[\x00-\x1f\x7f]/.test(x);
const folded=x=>process.platform==='win32'?x.toLowerCase():x;
const same=(a,b)=>folded(a)===folded(b);
function below(a,b){const r=path.relative(folded(a),folded(b));return !!r&&r!=='..'&&!r.startsWith('..'+path.sep)&&!path.isAbsolute(r);}
function safeEnvironment(session,bin){
 const env={HOME:session,USERPROFILE:session,APPDATA:session,LOCALAPPDATA:session,TEMP:session,TMP:session,TMPDIR:session,
  OBSCURA_PARALLEL_RUNTIME:'0',OBSCURA_ISOLATE_STARTUP_CONCURRENCY:'1',OBSCURA_NAV_TIMEOUT_MS:'8000',OBSCURA_SCRIPT_DEADLINE_MS:'5000',OBSCURA_FETCH_TIMEOUT_MS:'5000',OBSCURA_CDP_COMMAND_TIMEOUT_MS:'10000',OBSCURA_FETCH_MAX_BODY_BYTES:'1048576',OBSCURA_NETWORK_BODY_BUFFER_ENTRIES:'0',OBSCURA_NETWORK_BODY_BUFFER_BYTES:'0',OBSCURA_IO_STREAM_MAX_ENTRIES:'1',OBSCURA_IO_STREAM_MAX_BYTES:'1048576',OBSCURA_MAX_LIVE_FRAMES:'4',OBSCURA_FRAME_MESSAGE_QUEUE_ENTRIES:'32',OBSCURA_FRAME_MESSAGE_QUEUE_BYTES:'65536'};
 if(process.platform==='win32'){
  const system=process.env.SystemRoot||process.env.SYSTEMROOT||process.env.WINDIR;
  if(!canonical(system)||!fs.statSync(path.join(system,'System32')).isDirectory())fail();
  env.SystemRoot=system;env.WINDIR=system;env.PATH=[bin,path.join(system,'System32')].join(path.delimiter);
 }else env.PATH=[bin,'/usr/bin','/bin'].join(path.delimiter);
 return env;
}
const CRC_TABLE=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let n=0;n<8;n++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc32(buf,start,end){let c=0xffffffff;for(let i=start;i<end;i++)c=CRC_TABLE[(c^buf[i])&255]^(c>>>8);return(c^0xffffffff)>>>0;}
function screenshotResult(result){
 if(!exact(result,['content'])||!Array.isArray(result.content)||result.content.length!==1)fail();
 const p=result.content[0];if(!exact(p,['type','data','mimeType'])||p.type!=='image'||p.mimeType!=='image/png'||typeof p.data!=='string'||p.data.length>Math.ceil(MAX_PNG/3)*4||p.data.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(p.data))fail();
 const b=Buffer.from(p.data,'base64');if(b.length<45||b.length>MAX_PNG||b.toString('base64')!==p.data||!b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))fail();
 let at=8,width,height,channels,first=true,idat=false,ended=false,count=0;const data=[],seen=new Set();
 const allow=new Set(['IHDR','PLTE','IDAT','IEND','tRNS','sRGB','gAMA','cHRM','pHYs']);
 while(at<b.length){
  if(++count>1024||at+12>b.length)fail();const n=b.readUInt32BE(at),end=at+12+n;
  if(end>b.length)fail();const type=b.toString('ascii',at+4,at+8);if(!allow.has(type)||!b.subarray(at+4,at+8).equals(Buffer.from(type))||b.readUInt32BE(at+8+n)!==crc32(b,at+4,at+8+n))fail();
  if(first){if(type!=='IHDR'||n!==13)fail();first=false;width=b.readUInt32BE(at+8);height=b.readUInt32BE(at+12);channels=b[at+17]===6?4:b[at+17]===2?3:0;if(width<1||width>1280||height<1||height>720||b[at+16]!==8||!channels||b[at+18]!==0||b[at+19]!==0||b[at+20]!==0)fail();}
  else if(type==='IHDR')fail();
  if(type==='IDAT'){idat=true;data.push(b.subarray(at+8,at+8+n));}
  else if(type!=='IHDR'&&type!=='IEND'){
   // Only small standard color/physical metadata. No unconstrained text,
   // embedded resources or arbitrary trailing payloads.
   if(idat||seen.has(type)||type==='PLTE'&&(n<3||n>768||n%3!==0)||type==='tRNS'&&(channels!==3||n!==6)||type==='sRGB'&&n!==1||type==='gAMA'&&n!==4||type==='cHRM'&&n!==32||type==='pHYs'&&n!==9)fail();seen.add(type);
  }
  if(type==='IEND'){if(n!==0||!idat||end!==b.length)fail();ended=true;break;}
  at=end;
 }
 if(!ended)fail();
 const encoded=Buffer.concat(data),stride=width*channels+1,expected=stride*height;
 const decoded=inflateSync(encoded,{info:true,maxOutputLength:expected});if(decoded.buffer.length!==expected||decoded.engine.bytesWritten!==encoded.length)fail();for(let i=0;i<expected;i+=stride)if(decoded.buffer[i]>4)fail();
 return {mime:'image/png',base64:p.data,width,height};
}
function textResult(result){
 if(!exact(result,['content'])||!Array.isArray(result.content)||result.content.length!==1)fail();const p=result.content[0];
 if(!exact(p,['type','text'])||p.type!=='text'||typeof p.text!=='string'||!p.text.trim()||Buffer.byteLength(p.text)>MAX_TEXT)fail();return p.text;
}
function createObscuraMcpDriver({runtime,sessionDir,checkActive,spawnImpl=spawn,freeRam=()=>os.freemem(),clock=Date.now}={}){
 let started=false,stopped=false,terminal=false,child=null,closedObserved=false,closeCode=null,closeSignal=null,closeResolve;
 const closePromise=new Promise(r=>closeResolve=r);
 let pending=null,chunks=[],buffered=0,wire=0,stderr=0,fault=false,stdinEnded=false,killed=false,beginAt=0,monitor=null,timeout=null,shutdownPromise=null;
 function closed(){return closedObserved||terminal&&!child;}
 function markNoProcess(){terminal=true;closeResolve();}
 function rejectPending(){if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(safeError());}}
 function endInput(){if(child&&!stdinEnded&&!closedObserved){stdinEnded=true;try{child.stdin.end();}catch{}}}
 function killOwned(){if(child&&!closedObserved&&!killed){killed=true;try{child.kill('SIGTERM');}catch{}}}
 function abort(){fault=true;rejectPending();endInput();killOwned();}
 function guard(){
  let ok=false;try{const n=freeRam(),now=clock();ok=typeof checkActive==='function'&&checkActive()===true&&typeof n==='number'&&Number.isFinite(n)&&n>=MIN_RAM&&Number.isSafeInteger(now)&&now>=beginAt&&now-beginAt<DEADLINE;}catch{}
  if(!ok||fault||stopped)fail();
 }
 function waitClosed(ms){if(closed())return Promise.resolve(true);return new Promise(resolve=>{let settled=false;const finish=v=>{if(settled)return;settled=true;clearTimeout(timer);resolve(v);};const timer=setTimeout(()=>finish(closed()),ms);closePromise.then(()=>finish(closed()));});}
 function shutdown(){if(!shutdownPromise){abort();shutdownPromise=waitClosed(CLOSE_MS);}return shutdownPromise;}
 function receive(chunk){
  if(fault||stopped||closedObserved)return;
  try{
   guard();const b=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);wire+=b.length;if(wire>MAX_WIRE||buffered+b.length>MAX_LINE)fail();chunks.push(b);buffered+=b.length;
   if(!b.includes(10))return;
   let buf=chunks.length===1?chunks[0]:Buffer.concat(chunks,buffered);
   let i;while((i=buf.indexOf(10))>=0){const line=buf.subarray(0,i);buf=buf.subarray(i+1);if(!pending||!line.length||line.length>MAX_LINE)fail();
    const r=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(line));if(!exact(r,['jsonrpc','id','result'])||r.jsonrpc!=='2.0'||r.id!==pending.id)fail();
    const p=pending;pending=null;clearTimeout(p.timer);p.resolve(r.result);
   }
   chunks=buf.length?[buf]:[];buffered=buf.length;
  }catch{abort();}
 }
 function rpc(id,method,params){
  guard();if(!child||closedObserved||stdinEnded||pending||buffered||!Number.isInteger(id)||id<1||id>5)fail();
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>abort(),RPC_MS);pending={id,resolve,reject,timer};
   try{child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n',e=>{if(e)abort();});}catch{abort();}
  });
 }
 function notifyInitialized(){guard();if(!child||closedObserved||pending||buffered||stdinEnded)fail();try{child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n',e=>{if(e)abort();});}catch{abort();fail();}}
 const call=(id,name,args)=>rpc(id,'tools/call',{name,arguments:args});
 async function start(onProgress=()=>{}){
  if(started||stopped||terminal)fail();started=true;
  try{
   beginAt=clock();if(!Number.isSafeInteger(beginAt)||beginAt<0||typeof onProgress!=='function'||typeof spawnImpl!=='function')fail();guard();
   if(!runtime||!canonical(runtime.exePath)||!canonical(runtime.runtimeRoot)||!canonical(sessionDir)||!below(runtime.runtimeRoot,runtime.exePath)||same(runtime.runtimeRoot,sessionDir)||below(runtime.runtimeRoot,sessionDir)||below(sessionDir,runtime.runtimeRoot)||path.basename(runtime.exePath).toLowerCase()!==(process.platform==='win32'?'obscura.exe':'obscura')||typeof runtime.manifestDigest!=='string'||runtime.manifestDigest.length!==64||!/^[a-f0-9]{64}$/.test(runtime.manifestDigest)||typeof runtime.assertCurrent!=='function')fail();
   const exe=runtime.exePath,root=runtime.runtimeRoot,manifestDigest=runtime.manifestDigest,assertCurrent=runtime.assertCurrent,sessionPin=pinWorkspaceRoot(sessionDir);
   if(fs.readdirSync(sessionDir).length!==0||!fs.lstatSync(exe).isFile()||fs.lstatSync(exe).isSymbolicLink())fail();
   const env=safeEnvironment(sessionDir,path.dirname(exe));onProgress('starting');guard();
   if(assertCurrent()!==true||assertWorkspaceRoot(sessionDir,sessionPin)!==true||fs.readdirSync(sessionDir).length!==0||runtime.exePath!==exe||runtime.runtimeRoot!==root||runtime.manifestDigest!==manifestDigest||runtime.assertCurrent!==assertCurrent)fail();guard();
   child=spawnImpl(exe,['mcp'],{cwd:sessionDir,env,shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']});
   child.once('close',(code,signal)=>{closedObserved=true;closeCode=code;closeSignal=signal;terminal=true;if(pending||buffered)abort();closeResolve();});
   child.on('error',()=>{if(child&&child.pid===undefined&&!closedObserved){closedObserved=true;terminal=true;closeResolve();}abort();});child.stdout.on('data',receive);child.stdout.on('error',abort);child.stdin.on('error',abort);child.stderr.on('error',abort);child.stderr.on('data',c=>{stderr+=Buffer.byteLength(c);if(stderr>MAX_STDERR)abort();});
   monitor=setInterval(()=>{try{guard();}catch{abort();}},250);timeout=setTimeout(abort,DEADLINE);
   const init=await rpc(1,'initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'AgentLazo-fixture',version:'0.17'}});guard();
   if(!exact(init,['protocolVersion','capabilities','serverInfo'])||init.protocolVersion!=='2024-11-05'||!exact(init.capabilities,['tools'])||!obj(init.capabilities.tools)||!exact(init.serverInfo,['name','version'])||init.serverInfo.name!=='obscura-mcp'||!['0.3.0','v0.3.0'].includes(init.serverInfo.version))fail();
   notifyInitialized();onProgress('initialized');
   textResult(await call(2,'browser_navigate',{url:FIXTURE_URL,waitUntil:'load'}));guard();onProgress('navigated');
   const text=textResult(await call(3,'browser_snapshot',{max_chars:4000}));guard();if(!text.includes(MARKER))fail();onProgress('snapshot');
   const screenshot=screenshotResult(await call(4,'browser_screenshot',{width:800,height:450}));guard();onProgress('screenshot');
   textResult(await call(5,'browser_close',{}));guard();onProgress('closing');guard();endInput();
   if(!await waitClosed(CLOSE_MS)){await shutdown();fail();}
   guard();if(!closedObserved||closeCode!==0||closeSignal!==null||buffered||pending)fail();onProgress('closed');
   // Only the checked marker is projected, not arbitrary provider text/URLs.
   return {text:MARKER,screenshot,closed:true};
  }catch{if(child)await shutdown();else markNoProcess();throw safeError();}
  finally{clearInterval(monitor);clearTimeout(timeout);rejectPending();if(!child)markNoProcess();}
 }
 async function stop(){
  if(closed())return {requested:false,closed:true};stopped=true;if(!child){markNoProcess();return {requested:true,closed:true};}
  await shutdown();return {requested:true,closed:closed()};
 }
 return Object.freeze({start,stop,closed});
}
module.exports={createObscuraMcpDriver};
