'use strict';
// Verify the exact archive delivered to users. No provider, model, or existing profile.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const { _electron: electron }=require('playwright');
const root=path.resolve(__dirname,'..'),version=require('../package.json').version;
const targets={win32:['win','zip'],darwin:['mac','zip'],linux:['linux','tar.gz']};
const [platform,ext]=targets[process.platform]||[];
assert.ok(platform);
const basename=`AgentLazo-${version}-${platform}-${process.arch}.${ext}`;
const archive=path.join(root,'release',basename);
const fixtureRoot=path.join(path.dirname(root),'verification-temp');
fs.mkdirSync(fixtureRoot,{recursive:true});
const ownBase=fs.realpathSync.native(fixtureRoot);
const fixture=fs.mkdtempSync(path.join(ownBase,'agentlazo-beta-archive-'));
const equals=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const extracted=path.join(fixture,'app');fs.mkdirSync(extracted);
function extract(){
 const [tool,args]=process.platform==='darwin'?['/usr/bin/ditto',['-x','-k',archive,extracted]]:
  process.platform==='win32'?[path.join(process.env.SystemRoot??'C:\\Windows','System32','tar.exe'),['-xf',archive,'-C',extracted]]:
  ['/bin/tar',['-xf',archive,'-C',extracted]];
 const result=spawnSync(tool,args,{encoding:'utf8',timeout:120000});
 assert.equal(result.status,0,result.stderr||result.stdout||result.error?.message);
 const executable=process.platform==='win32'?path.join(extracted,'AgentLazo.exe'):
  process.platform==='darwin'?path.join(extracted,'AgentLazo.app','Contents','MacOS','AgentLazo'):
  path.join(extracted,'agentlazo');
 assert.ok(fs.statSync(executable).isFile());
 const resources=process.platform==='darwin'?path.join(path.dirname(path.dirname(executable)),'Resources'):path.join(path.dirname(executable),'resources');
 for(const name of ['app.asar','LICENSE','THIRD-PARTY-NOTICES.txt'])assert.ok(fs.statSync(path.join(resources,name)).isFile());
 assert.ok(!fs.existsSync(path.join(resources,'mcp','agentbridge-mcp.cjs')));
 const splash=require('@electron/asar').extractFile(path.join(resources,'app.asar'),path.join('dist','agentlazo-splash.gif'));
 assert.ok(splash.equals(fs.readFileSync(path.join(root,'public','agentlazo-splash.gif'))),'packaged launch animation must match the source asset');
 const asar=require('@electron/asar'), asarPath=path.join(resources,'app.asar');
 const archivePaths=asar.listPackage(asarPath).map(v=>v.replace(/^[\\/]+/,'').split(/[\\/]/));
 for(const source of ['Manrope-Regular.ttf','Manrope-SemiBold.ttf']) {
   const stem=source.slice(0,-4),matches=archivePaths.filter(a=>a[0]==='dist'&&a[1]==='assets'&&a.at(-1).startsWith(stem+'-')&&a.at(-1).endsWith('.ttf'));
   assert.equal(matches.length,1,source+' bundled exactly once');
   assert.ok(asar.extractFile(asarPath,path.join(...matches[0])).equals(fs.readFileSync(path.join(root,'fonts',source))),source+' must match source bytes');
 }
 assert.ok(asar.extractFile(asarPath,path.join('dist','fonts','Manrope-OFL.txt')).equals(fs.readFileSync(path.join(root,'public','fonts','Manrope-OFL.txt'))),'OFL font license in package');
 return {executable,resources};
}
function hash(file){const fd=fs.openSync(file,'r'),h=crypto.createHash('sha256');try{const b=Buffer.alloc(1024*1024);for(let n;(n=fs.readSync(fd,b,0,b.length,null))>0;)h.update(b.subarray(0,n));return h.digest('hex');}finally{fs.closeSync(fd);}}
(async()=>{
 let app;
 try {
  const before=hash(archive),{executable,resources}=extract();
  const fakeHome=path.join(fixture,'user'),fakeAppData=path.join(fakeHome,'Roaming'),fakeLocalData=path.join(fakeHome,'Local'),fakeConfig=path.join(fakeHome,'config');
  for(const p of [fakeHome,fakeAppData,fakeLocalData,fakeConfig])fs.mkdirSync(p);
  const safeEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>['systemroot','windir','comspec','systemdrive','pathext','programfiles','programfiles(x86)','programdata','processor_architecture','number_of_processors','display','xauthority','wayland_display','xdg_runtime_dir','lang','lc_all'].includes(k.toLowerCase())));
  const env={...safeEnv,HOME:fakeHome,USERPROFILE:fakeHome,APPDATA:fakeAppData,LOCALAPPDATA:fakeLocalData,XDG_CONFIG_HOME:fakeConfig,CODEX_HOME:path.join(fakeHome,'.codex'),AGY_HOME:path.join(fakeHome,'.agy'),TEMP:fixture,TMP:fixture,TMPDIR:fixture,GIT_TERMINAL_PROMPT:'0',PATH:process.platform==='win32'?'C:\\Windows\\System32;C:\\Windows':'/usr/bin:/bin'};
  // Native CI defaults are tested using its disposable OS user. On a
  // developer computer, keep every profile write in the extracted fixture.
  const explicit=process.env.GITHUB_ACTIONS!=='true';
  if(!explicit){
   // The hosted runner's real OS profile is fresh; Windows known-folder
   // resolution may fail with fabricated HOME/USERPROFILE variables.
   for(const key of ['HOME','USERPROFILE','APPDATA','LOCALAPPDATA','XDG_CONFIG_HOME']){
    if(typeof process.env[key]==='string')env[key]=process.env[key];else delete env[key];
   }
  }
  if(explicit&&process.platform==='darwin')throw Error('Use the native CI job for macOS archive smoke; a local profile inside an ad-hoc signed bundle would invalidate signing.');
  const profile=explicit?path.join(resources,'verification-temp','beta-smoke'):null;
  app=await electron.launch({executablePath:executable,args:explicit?['--user-data-dir='+profile]:[],cwd:fixture,env,chromiumSandbox:true,timeout:30000});
  const win=await app.firstWindow({timeout:30000});const errors=[];win.on('pageerror',e=>errors.push(e.message));
  await win.locator('.launch-splash').waitFor({state:'hidden',timeout:5000});
  const firstRun=await win.getByRole('region',{name:'Configuración inicial'}).waitFor({state:'visible',timeout:30000});
  const beforeWelcome=await win.evaluate(()=>window.bridge.call('state'));
  assert.equal(beforeWelcome.firstRunRequired,true,'fresh profile requires initial setup');
  await win.getByRole('button',{name:'Saltar configuración',exact:true}).click();
  await win.getByText('Tu equipo de IA',{exact:true}).waitFor({state:'visible',timeout:30000});
  const afterWelcome=await win.evaluate(()=>window.bridge.call('state'));
  assert.equal(afterWelcome.firstRunRequired,false,'skip persisted in profile');
  assert.deepEqual(afterWelcome.config,beforeWelcome.config,'skip did not modify preferences');
  const claude=await win.evaluate(()=>window.bridge.call('claudeDetect',{}));
  assert.ok(['not_found','detected','unknown','unsupported'].includes(claude.status));
  assert.equal(claude.quota,'unknown');assert.equal(claude.executionEnabled,false);
  assert.deepEqual(Object.keys(claude).sort(),['executionEnabled','quota','status']);
  const fontEvidence=await win.evaluate(async()=>{
    const regular=await document.fonts.load('400 15px Manrope'),semi=await document.fonts.load('600 15px Manrope');
    await document.fonts.ready;
    return {regular:regular.some(f=>f.family.replace(/['"]/g,'')==='Manrope'&&f.status==='loaded'),semi:semi.some(f=>f.family.replace(/['"]/g,'')==='Manrope'&&f.status==='loaded'),body:getComputedStyle(document.querySelector('.shell')).fontFamily};
  });
  assert.equal(fontEvidence.regular,true,'Manrope regular loaded');assert.equal(fontEvidence.semi,true,'Manrope semibold loaded');assert.match(fontEvidence.body,/Manrope/);
  const nav=win.getByRole('navigation',{name:'Navegación principal'});
  assert.equal(await nav.getByRole('button').count(),11);
  for(const name of ['Panel','Agentes','Proyectos','Tareas','Historial','Analíticas','Ajustes','IA local','Skills','Espacios','Equipo'])assert.ok(await nav.getByRole('button',{name,exact:true}).isVisible(),name+' must be visible');
  const observed=await app.evaluate(({app,BrowserWindow},explicitProfile)=>({isPackaged:app.isPackaged,version:app.getVersion(),name:app.getName(),profile:app.getPath('userData'),appData:explicitProfile?null:app.getPath('appData'),arch:process.arch,platform:process.platform,prefs:(()=>{const p=BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();return {sandbox:p.sandbox,contextIsolation:p.contextIsolation,nodeIntegration:p.nodeIntegration};})()}),explicit);
  assert.equal(observed.isPackaged,true);assert.equal(observed.version,version);assert.equal(observed.name,'AgentLazo 0.21 Beta');
  assert.equal(observed.arch,process.arch);assert.equal(observed.platform,process.platform);
  const expected=explicit?profile:path.join(observed.appData,'AgentLazo 0.21 Beta');
  assert.ok(equals(observed.profile,expected));
  assert.equal(observed.prefs.sandbox,true);assert.equal(observed.prefs.contextIsolation,true);assert.equal(observed.prefs.nodeIntegration,false);
  const state=await win.evaluate(()=>window.bridge.call('state'));
  assert.ok(equals(state.dir,expected));assert.equal(state.projects.length,0);assert.equal(state.tasks.length,0);
  assert.deepEqual(errors,[]);await app.close();app=null;
  const after=hash(archive);assert.equal(after,before,'archive must be unchanged by smoke');
  fs.writeFileSync(archive+'.sha256',`${after}  ${basename}\n`);
  console.log(JSON.stringify({archive:basename,sha256:after,platform:observed.platform,arch:observed.arch,profileIsolated:true,defaultLaunch:!explicit,packagedRenderer:true,sandbox:true,providerCalls:0}));
 }finally{
  if(app)await app.close();
  if(equals(fs.realpathSync.native(fixture),fixture)&&equals(path.dirname(fixture),ownBase)&&path.basename(fixture).startsWith('agentlazo-beta-archive-'))fs.rmSync(fixture,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error.message);process.exitCode=1;});
