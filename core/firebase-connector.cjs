'use strict';
// Firebase CLI account verification only. No Firebase SDK credentials, tokens,
// project selection, MCP installation, rules, data requests or deploy commands.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createHash}=require('node:crypto'),{execFile}=require('node:child_process'),{promisify}=require('node:util');
const exec=promisify(execFile),TTL=120000;
const isEmail=x=>typeof x==='string'&&x.length<=254&&/^[A-Za-z0-9][A-Za-z0-9._%+!-]*@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(x);
const eq=(a,b)=>(process.platform==='win32'||process.platform==='darwin')?String(a).toLowerCase()===String(b).toLowerCase():a===b;
function candidateFile(p,max){const st=fs.lstatSync(p);if(!st.isFile()||st.isSymbolicLink()||st.size>max)throw Error('Archivo CLI no admitido');return st;}
function resolveFirebase({environment=process.env,platform=process.platform}={}){
 if(platform!=='win32'&&platform!=='darwin')return null;
 const byName=k=>Object.entries(environment).find(([name])=>name.toLowerCase()===k.toLowerCase())?.[1];
 let node=null,moduleBases=[];
 if(platform==='win32'){
  const appdata=byName('APPDATA'),programfiles=byName('ProgramFiles');
  const dirs=[appdata&&path.join(appdata,'npm'),...(byName('PATH')||'').split(path.delimiter).map(d=>d.trim().replace(/^"|"$/g,''))].filter(d=>typeof d==='string'&&path.isAbsolute(d));
  const nodeDirs=[programfiles&&path.join(programfiles,'nodejs'),...dirs].filter(Boolean);
  node=nodeDirs.map(d=>path.join(d,'node.exe')).find(p=>{try{candidateFile(p,256*1024*1024);return true;}catch{return false;}});
  moduleBases=[...new Set(dirs)];
 }else{
  const home=byName('HOME')||os.homedir();
  const pathDirs=(byName('PATH')||'').split(path.delimiter).map(d=>d.trim().replace(/^"|"$/g,'')).filter(d=>typeof d==='string'&&path.isAbsolute(d));
  const nvmBins=[];
  try{
   const nvmRoot=path.join(home,'.nvm','versions','node');
   if(fs.existsSync(nvmRoot)){
    for(const v of fs.readdirSync(nvmRoot))if(/^v?\d+\.\d+\.\d+/.test(v))nvmBins.push(path.join(nvmRoot,v,'bin'));
   }
  }catch{}
  const nodeDirs=[...new Set([...pathDirs,'/opt/homebrew/bin','/usr/local/bin',path.join(home,'.volta','bin'),...nvmBins])];
  node=nodeDirs.map(d=>path.join(d,'node')).find(p=>{try{candidateFile(p,256*1024*1024);fs.accessSync(p,fs.constants.X_OK);return true;}catch{return false;}});
  moduleBases=[...new Set([
   '/opt/homebrew/lib',
   '/usr/local/lib',
   path.join(home,'.npm-global','lib'),
   ...(node?[path.resolve(path.dirname(node),'..','lib')]:[]),
   ...nodeDirs,
  ])];
 }
 if(!node)return null;
 for(const dir of moduleBases)try{
   const root=path.join(dir,'node_modules','firebase-tools'),pkgFile=path.join(root,'package.json'),script=path.join(root,'lib','bin','firebase.js');
   candidateFile(pkgFile,128*1024);candidateFile(script,256*1024);
   const pkgBytes=fs.readFileSync(pkgFile),pkg=JSON.parse(pkgBytes.toString('utf8'));
   if(pkg.name!=='firebase-tools'||pkg.bin?.firebase!=='./lib/bin/firebase.js'||!/^15\.\d+\.\d+$/.test(pkg.version))continue;
   const real=fs.realpathSync.native(root),realScript=fs.realpathSync.native(script),realPkg=fs.realpathSync.native(pkgFile),realNode=fs.realpathSync.native(node);
   if(!eq(realScript,path.join(real,'lib','bin','firebase.js'))||!eq(realPkg,path.join(real,'package.json')))continue;
   const nodeStat=fs.statSync(realNode);const fingerprint=createHash('sha256').update(realNode).update(String(nodeStat.size)).update(String(nodeStat.mtimeMs)).update(realScript).update(pkgBytes).update(fs.readFileSync(realScript)).digest('hex');
   return {node:realNode,script:realScript,version:pkg.version,fingerprint};
 }catch{/* skip malformed installations, no shell fallback */}
 return null;
}
function commandArgs(r,op,email){if(op==='session')return [r.script,'login:list','--non-interactive','--config','firebase.json'];if(op==='verify'&&isEmail(email))return [r.script,'projects:list','--json','--non-interactive','--account',email,'--config','firebase.json'];throw Error('Operación Firebase no admitida');}
function safeEnvironment(source,disabledAdc){
 const allow=/^(HOME|USER|USERPROFILE|APPDATA|LOCALAPPDATA|SYSTEMROOT|WINDIR|SYSTEMDRIVE|TEMP|TMPDIR|TMP|LANG|PATH|XDG_CONFIG_HOME|LOGNAME|PATHEXT|PROGRAMFILES(?:\(x86\))?)$/i;
 return {...Object.fromEntries(Object.entries(source).filter(([k,v])=>allow.test(k)&&typeof v==='string')),NO_UPDATE_NOTIFIER:'1',FORCE_COLOR:'0',GOOGLE_APPLICATION_CREDENTIALS:disabledAdc};
}
async function invokeFirebase(r,op,email){
 const base=fs.realpathSync.native(os.tmpdir()),cwd=fs.mkdtempSync(path.join(base,'agentlazo-firebase-'));
 if(!eq(fs.realpathSync.native(cwd),cwd)||!eq(path.dirname(cwd),base))throw Error('Ruta temporal no válida');
 try{
   // An explicitly absent ADC file prevents a failed selected CLI account from
   // silently falling back to an unrelated service account/default credential.
   fs.writeFileSync(path.join(cwd,'firebase.json'),'{}\n',{flag:'wx',mode:0o600});
   const env=safeEnvironment(process.env,path.join(cwd,'adc-not-authorized.json'));
   const result=await exec(r.node,commandArgs(r,op,email),{cwd,env,encoding:'utf8',timeout:20000,maxBuffer:1024*1024,windowsHide:true,shell:false});
   return op==='session'?`${result.stdout}\n${result.stderr}`:result.stdout;
 }catch{throw Error('Firebase CLI no completó la comprobación');}
 finally{
   // Own temporary directory only, never inspect or keep CLI debug logs.
   try{if(eq(fs.realpathSync.native(cwd),cwd)&&eq(path.dirname(cwd),base))fs.rmSync(cwd,{recursive:true,force:true});}catch{/* no raw log content is consumed */}
 }
}
function parseLogin(raw){
 if(typeof raw!=='string'||raw.length>1024*1024)return {state:'unknown'};
 const lines=raw.replace(/\x1b\[[0-9;]*m/g,'').split(/\r?\n/).map(x=>x.trim());
 const accounts=lines.filter(x=>x.startsWith('Logged in as ')).map(x=>x.slice('Logged in as '.length).replace(/\s+\(default\)$/i,'').trim());
 const no=lines.some(x=>x.includes('No authorized accounts, run "firebase login"'));
 if(accounts.length===1&&isEmail(accounts[0])&&!no)return {state:'session',email:accounts[0]};
 if(!accounts.length&&no)return {state:'no-session'};
 return {state:'unknown'};
}
function parseProjectCount(raw){
 if(typeof raw!=='string'||raw.length>1024*1024)throw Error('Respuesta inválida');
 const data=JSON.parse(raw);if(data?.status!=='success'||!Array.isArray(data.result)||data.result.length>1000)throw Error('Respuesta inválida');
 const ids=new Set();for(const p of data.result){if(!p||typeof p.projectId!=='string'||!/^(?:[a-z0-9.-]+:)?[a-z0-9][a-z0-9-]{0,62}$/.test(p.projectId)||ids.has(p.projectId))throw Error('Respuesta inválida');ids.add(p.projectId);}return ids.size;
}
function mask(email){const [local,domain]=email.split('@');return `${local.slice(0,1)}***@${domain}`;}
const unknown=reason=>({state:'unknown',reason});
function createFirebaseConnector({resolve=resolveFirebase,invoke=invokeFirebase,confirm=async()=>false,now=Date.now,platform=process.platform}={}){
 const supported=resolve!==resolveFirebase||platform==='win32'||platform==='darwin';
 let receipt=null,busy=false;
 const detect=()=>{if(!supported)return {state:'unsupported'};try{const r=resolve();return r?{state:'detected',version:r.version}:{state:'missing'};}catch{return unknown('detection_failed');}};
 const same=(a,b)=>a&&b&&a.fingerprint===b.fingerprint&&a.node===b.node&&a.script===b.script;
 async function session(){
  if(!supported)return {state:'unsupported'};
  if(busy)return unknown('busy');busy=true;receipt=null;
  try{const r=resolve();if(!r)return {state:'missing'};
   if(!(await confirm('¿Comprobar sesión de Firebase CLI?','Se ejecutará firebase login:list (sin JSON), usando la instalación local. Solo se mostrará una cuenta parcialmente oculta. No se consultarán proyectos ni se leerán archivos de credenciales desde AgentLazo. La CLI puede contactar sus servicios auxiliares según sus preferencias.')))return {state:'cancelled'};
   if(!same(r,resolve()))return unknown('cli_changed');
   const parsed=parseLogin(await invoke(r,'session'));if(parsed.state!=='session')return parsed.state==='no-session'?{state:'no-session'}:unknown('cli_check_failed');
   if(!same(r,resolve()))return unknown('cli_changed');
   receipt={r,email:parsed.email,at:now()};return {state:'session',version:r.version,accountMasked:mask(parsed.email),checkedAt:receipt.at};
  }catch{return unknown('cli_check_failed');}finally{busy=false;}
 }
 async function verify(){
  if(!supported)return {state:'unsupported'};
  if(busy)return unknown('busy');busy=true;
  try{const saved=receipt;receipt=null;if(!saved||now()-saved.at>=TTL||now()<saved.at||!same(saved.r,resolve()))return unknown('session_required');
   if(!(await confirm('¿Verificar acceso a Firebase?','Cuenta CLI: '+mask(saved.email)+'. Se volverá a comprobar la misma sesión y se consultará el listado oficial de proyectos accesibles. Solo se mostrará su número; no se abrirán proyectos ni se leerán datos, reglas o archivos. Podría renovarse el token de la CLI. Sin creación, cambios, despliegues ni operaciones de facturación.')))return {state:'cancelled'};
   if(now()-saved.at>=TTL||now()<saved.at||!same(saved.r,resolve()))return unknown('session_required');
   const current=parseLogin(await invoke(saved.r,'session'));if(current.state!=='session'||current.email!==saved.email||!same(saved.r,resolve())||now()-saved.at>=TTL||now()<saved.at)return unknown('session_changed');
   const projects=parseProjectCount(await invoke(saved.r,'verify',saved.email));if(!same(saved.r,resolve()))return unknown('cli_changed');
   return {state:'verified',version:saved.r.version,accountMasked:mask(saved.email),checkedAt:now(),projects};
  }catch{return unknown('remote_check_failed');}finally{busy=false;}
 }
 return Object.freeze({detect,session,verify});
}
module.exports={resolveFirebase,commandArgs,safeEnvironment,parseLogin,parseProjectCount,createFirebaseConnector};
