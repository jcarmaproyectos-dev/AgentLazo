'use strict';
// Connection/status only. No prompts, provider APIs, login, config inspection,
// MCP, model inventory, subscriptions or quota. The CLI owns its own login.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createHash}=require('node:crypto'),{execFile}=require('node:child_process'),{promisify}=require('node:util');
const exec=promisify(execFile), MAX_NATIVE=512*1024*1024, MAX_OUTPUT=65536;
const supported=new Set(['win32','darwin','linux']);
const states=new Set(['not_found','detected','authenticated','not_authenticated','unknown','cancelled','unsupported']);
const methods=new Set(['claude.ai','oauth_token','api_key','api_key_helper','third_party']);
const result=status=>({status:states.has(status)?status:'unknown',quota:'unknown',executionEnabled:false});
const value=(source,key)=>Object.entries(source).find(([name,v])=>name.toLowerCase()===key.toLowerCase()&&typeof v==='string')?.[1];
const eq=(a,b)=>process.platform==='win32'?String(a).toLowerCase()===String(b).toLowerCase():a===b;
function localAbsolute(p){return typeof p==='string'&&path.isAbsolute(p)&&!/[\x00-\x1f]/.test(p)&&(process.platform!=='win32'||/^[A-Za-z]:[\\/]/.test(p));}
function isBelow(dir,p){const rel=path.relative(dir,p);return rel!==''&&rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel);}
function fixedSystemDirs(source){
 if(process.platform!=='win32')return ['/usr/bin','/bin','/usr/sbin','/sbin','/usr/local/bin','/opt/homebrew/bin'];
 const sys=value(source,'SystemRoot')||'C:\\Windows';return localAbsolute(sys)?[path.join(sys,'System32'),sys]:[];
}
function fileIdentity(st){return [st.dev,st.ino,st.size,st.mtimeMs,st.ctimeMs].join(':');}
function inspectNative(file,platform,hash){
 const before=fs.lstatSync(file);
 if(!before.isFile()||before.isSymbolicLink()||before.nlink!==1||before.size<64||before.size>MAX_NATIVE)throw Error('Native CLI not admitted');
 if(platform!=='win32')fs.accessSync(file,fs.constants.X_OK);
 const fd=fs.openSync(file,'r');
 try{
  const opened=fs.fstatSync(fd);if(fileIdentity(opened)!==fileIdentity(before))throw Error('CLI changed');
  const header=Buffer.alloc(64);if(fs.readSync(fd,header,0,header.length,0)!==header.length)throw Error('CLI header');
  let native=false;
  if(platform==='win32'){
   const offset=header.readUInt32LE(60),sig=Buffer.alloc(4);
   native=header.readUInt16BE(0)===0x4d5a&&offset>=64&&offset<=before.size-4&&fs.readSync(fd,sig,0,4,offset)===4&&sig.readUInt32BE(0)===0x50450000;
  }else if(platform==='linux')native=header.readUInt32BE(0)===0x7f454c46;
  else if(platform==='darwin')native=[0xfeedface,0xcefaedfe,0xfeedfacf,0xcffaedfe,0xcafebabe,0xbebafeca,0xcafebabf,0xbfbafeca].includes(header.readUInt32BE(0));
  if(!native)throw Error('CLI script or unsupported format');
  let fingerprint=fileIdentity(opened);
  if(hash){const h=createHash('sha256'),buf=Buffer.allocUnsafe(1024*1024);for(let pos=0;pos<opened.size;){const n=fs.readSync(fd,buf,0,Math.min(buf.length,opened.size-pos),pos);if(n<=0)throw Error('CLI changed');h.update(buf.subarray(0,n));pos+=n;}fingerprint+=':'+h.digest('hex');}
  if(fileIdentity(fs.fstatSync(fd))!==fileIdentity(opened)||fileIdentity(fs.lstatSync(file))!==fileIdentity(opened)||!eq(fs.realpathSync.native(file),file))throw Error('CLI changed');
  return fingerprint;
 }finally{fs.closeSync(fd);}
}
function exists(p){try{fs.lstatSync(p);return true;}catch{return false;}}
function resolveClaude({environment=process.env,platform=process.platform,home=os.homedir(),fingerprint=false}={}){
 if(!supported.has(platform)||platform!==process.platform||!localAbsolute(home))return {status:'unsupported'};
 let canonicalHome;try{canonicalHome=fs.realpathSync.native(home);}catch{return {status:'unknown'};}
 const bin=path.join(canonicalHome,'.local','bin'),versions=path.join(canonicalHome,'.local','share','claude','versions');
 const name=platform==='win32'?'claude.exe':'claude';
 const dirs=(value(environment,'PATH')||'').split(path.delimiter).map(p=>p.trim().replace(/^"|"$/g,'')).filter(localAbsolute).map(p=>path.resolve(p));
 const allowed=[bin,...(platform==='win32'?[]:fixedSystemDirs(environment))];
 // The official user installer is discoverable even when PATH has not been refreshed.
 // PATH candidates outside these fixed locations can be noticed but never executed.
 let unsupportedLayout=false;
 for(const dir of [...new Set([bin,...dirs])]){
  const launcher=path.join(dir,name);
  if(platform==='win32'&&['claude.cmd','claude.bat','claude.ps1'].some(n=>exists(path.join(dir,n))))unsupportedLayout=true;
  if(!exists(launcher))continue;
  if(!allowed.some(a=>eq(path.resolve(a),dir))){unsupportedLayout=true;continue;}
  try{
   const target=fs.realpathSync.native(launcher),fromUser=eq(dir,bin),realDir=fs.realpathSync.native(dir);
   // Reject reparse-point parents, arbitrary symlinks, and wrappers. The only
   // launcher alias accepted is Claude's documented version-store symlink.
   const sameLauncher=eq(target,path.join(realDir,name));
   if(fromUser){
    if(!eq(realDir,bin))throw Error();
    if(!sameLauncher){if(!isBelow(versions,target)||!eq(path.dirname(target),versions)||!/^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9._-]+)?(?:\.exe)?$/.test(path.basename(target)))throw Error();}
   }else if(!sameLauncher||!fixedSystemDirs(environment).some(a=>eq(path.resolve(a),realDir)))throw Error();
   const proof=inspectNative(target,platform,fingerprint);
   return {status:'detected',executable:target,fingerprint:proof};
  }catch{unsupportedLayout=true;}
 }
 return {status:unsupportedLayout?'unsupported':'not_found'};
}
function safeEnvironment(source,cwd){
 const allow=/^(HOME|USER|USERPROFILE|APPDATA|LOCALAPPDATA|SYSTEMROOT|WINDIR|SYSTEMDRIVE|LANG|LC_ALL|LOGNAME)$/i;
 const env=Object.fromEntries(Object.entries(source).filter(([k,v])=>allow.test(k)&&typeof v==='string'));
 return {...env,PATH:fixedSystemDirs(source).join(path.delimiter),TEMP:cwd,TMP:cwd,TMPDIR:cwd,NO_COLOR:'1',DISABLE_AUTOUPDATER:'1',DISABLE_UPDATES:'1',CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',DISABLE_TELEMETRY:'1',DISABLE_ERROR_REPORTING:'1',CLAUDE_CODE_SAFE_MODE:'1',ENABLE_CLAUDEAI_MCP_SERVERS:'false'};
}
async function invokeStatus(candidate,{base=os.tmpdir(),environment=process.env,exec:execImpl=exec}={}){
 let cwd,parent;
 try{
  parent=fs.realpathSync.native(base);cwd=fs.mkdtempSync(path.join(parent,'agentlazo-claude-'));
  if(!eq(fs.realpathSync.native(cwd),cwd)||!eq(path.dirname(cwd),parent))throw Error();
  if(candidate?.status!=='detected'||!localAbsolute(candidate.executable)||typeof candidate.fingerprint!=='string')return null;
  const options={cwd,env:safeEnvironment(environment,cwd),encoding:'utf8',timeout:15000,maxBuffer:MAX_OUTPUT,windowsHide:true,shell:false,killSignal:'SIGKILL'};
  try{const response=await execImpl(candidate.executable,['auth','status'],options);return {code:0,stdout:response.stdout};}
  catch(err){if(err?.code===1&&!err.killed&&!err.signal&&typeof err.stdout==='string')return {code:1,stdout:err.stdout};return null;}
 }catch{return null;}
 finally{if(cwd)try{if(eq(fs.realpathSync.native(cwd),cwd)&&eq(path.dirname(cwd),parent)&&path.basename(cwd).startsWith('agentlazo-claude-'))fs.rmSync(cwd,{recursive:true,force:true});}catch{/* do not retain or read CLI logs */}}
}
function parseStatus(raw){
 try{
  if(!raw||(raw.code!==0&&raw.code!==1)||typeof raw.stdout!=='string'||Buffer.byteLength(raw.stdout,'utf8')>MAX_OUTPUT)return result('unknown');
  const data=JSON.parse(raw.stdout);if(!data||typeof data!=='object'||Array.isArray(data)||!Object.hasOwn(data,'loggedIn')||!Object.hasOwn(data,'authMethod'))return result('unknown');
  if(raw.code===0&&data.loggedIn===true&&methods.has(data.authMethod))return result('authenticated');
  if(raw.code===1&&data.loggedIn===false&&data.authMethod==='none')return result('not_authenticated');
 }catch{/* raw status may contain account metadata: never log it */}
 return result('unknown');
}
function createClaudeConnector({resolve=resolveClaude,invoke=invokeStatus,confirm=async()=>false}={}){
 let busy=false;
 const statusOf=c=>c&&['not_found','unsupported','detected'].includes(c.status)?c.status:'unknown';
 const detect=()=>{try{return result(statusOf(resolve()));}catch{return result('unknown');}};
 const same=(a,b)=>a?.status==='detected'&&b?.status==='detected'&&a.executable===b.executable&&typeof a.fingerprint==='string'&&a.fingerprint===b.fingerprint;
 async function session(){
  if(busy)return result('unknown');busy=true;
  try{
   const candidate=resolve({fingerprint:true}),status=statusOf(candidate);if(status!=='detected')return result(status);
   if(await confirm('¿Comprobar sesión de Claude Code?','Se ejecutará una sola vez claude auth status con la CLI nativa detectada, en una carpeta temporal vacía. Consulta su perfil local predeterminado; la propia CLI puede consultar o renovar su sesión y actualizar sus archivos auxiliares. AgentLazo no lee ni guarda claves, correo, suscripción ni tokens. No enviará mensajes, ejecutará agentes, consultará cuota ni iniciará sesión. Solo se mostrará el estado que declara la CLI.')!==true)return result('cancelled');
   if(!same(candidate,resolve({fingerprint:true})))return result('unknown');
   const checked=parseStatus(await invoke(candidate));
   if(!same(candidate,resolve({fingerprint:true})))return result('unknown');
   return checked;
  }catch{return result('unknown');}finally{busy=false;}
 }
 return Object.freeze({detect,session});
}
module.exports={resolveClaude,parseStatus,safeEnvironment,invokeStatus,createClaudeConnector};
