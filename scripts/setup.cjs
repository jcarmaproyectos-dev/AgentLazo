'use strict';
// Source bootstrap. Running `install` is an explicit dependency-install action.
// No global packages, provider login, inference, model download or publication.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const {spawnSync} = require('node:child_process');
const ROOT = path.resolve(__dirname, '..');
const LINKS = Object.freeze({
  node: 'https://nodejs.org/en/download', git: 'https://git-scm.com/downloads',
  codex: 'https://developers.openai.com/codex/cli/', agy: 'https://antigravity.google/docs/install?tab=cli',
  ollama: 'https://ollama.com/download', claude: 'https://code.claude.com/docs/en/setup',
});
function parseArgs(args) {
  const command=args[0]??'doctor';
  const flags=args.slice(1);
  if (!['doctor','install','launch'].includes(command) || (flags.length&&command!=='install') || flags.some(x=>!['--offline','--repair'].includes(x)) || new Set(flags).size!==flags.length) throw Error('Uso: node scripts/setup.cjs doctor | install [--offline] [--repair] | launch');
  return {command,offline:flags.includes('--offline'),repair:flags.includes('--repair')};
}
function nodeSupported(version) { return /^\d+\.\d+\.\d+$/.test(version) && Number(version.split('.')[0])>=24; }
function isFile(file) { try{return fs.statSync(file).isFile();}catch{return false;} }
function read(file) { return fs.readFileSync(file,'utf8').trim(); }
function runtimeRelative(platform) { return ({win32:'electron.exe',darwin:'Electron.app/Contents/MacOS/Electron',linux:'electron'})[platform]; }
function findRuntime(root, platform, expected) {
  const relative=runtimeRelative(platform); if(!relative) return null;
  const dir=path.join(root,'node_modules','electron');
  try {
    if(JSON.parse(read(path.join(dir,'package.json'))).version!==expected || read(path.join(dir,'path.txt'))!==relative || read(path.join(dir,'dist','version')).replace(/^v/,'')!==expected) return null;
    const executable=path.join(dir,'dist',relative);
    // Do not invoke Electron's index.js, which downloads a missing binary automatically.
    return isFile(executable)?executable:null;
  }catch{return null;}
}
function findCommand(name, env=process.env, platform=process.platform) {
  const p=env.PATH??env.Path??'';
  for(const entry of p.split(platform==='win32'?';':':').filter(Boolean)) {
    const base=entry.replace(/^"|"$/g,''); if(!path.isAbsolute(base))continue;
    for(const extension of platform==='win32'?['.exe','.cmd','.bat']:['']) {
      const file=path.join(base,name+extension);
      if(!isFile(file))continue;
      try{if(platform!=='win32')fs.accessSync(file,fs.constants.X_OK);return file;}catch{}
    }
  }return null;
}
function npmSpec(args) {
  const adjacent=path.join(path.dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');
  if(isFile(adjacent))return {file:process.execPath,args:[adjacent,...args]};
  const file=findCommand('npm');
  if(file){
    const cli=path.join(path.dirname(file),'node_modules','npm','bin','npm-cli.js');
    if(isFile(cli))return {file:process.execPath,args:[cli,...args]};
    return {file,args};
  }
  throw Error(process.platform==='win32'?'npm no se encuentra junto al Node.js instalado ni en PATH. Instala Node.js 24 LTS con npm: '+LINKS.node:'npm no disponible: '+LINKS.node);
}
function run(file,args,opts={}) {
  const child=spawnSync(file,args,{cwd:ROOT,stdio:'inherit',windowsHide:false,env:opts.env??process.env});
  if(child.error)throw Error('No se pudo ejecutar '+path.basename(file)+': '+child.error.message);
  if(child.status!==0)throw Error(path.basename(file)+' termino con codigo '+(child.status??child.signal??'desconocido'));
}
function runNpm(args){
  const spec=npmSpec(args);
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(node_env|npm_config_omit|npm_config_production)$/i.test(k)));
  run(spec.file,spec.args,{env});
}
function cleanElectronEnv(env=process.env) {
  return Object.fromEntries(Object.entries(env).filter(([k])=>!(/^(electron_|npm_config_electron|npm_config_platform$|npm_config_arch$|force_no_cache$)/i.test(k))));
}
function hash(file) {const fd=fs.openSync(file,'r'),h=crypto.createHash('sha256');try{const b=Buffer.alloc(1024*1024);for(let n;(n=fs.readSync(fd,b,0,b.length,null))>0;)h.update(b.subarray(0,n));return h.digest('hex');}finally{fs.closeSync(fd);}}
function cachedWindowsArchive(root, expected) {
  if(process.platform!=='win32'||process.arch!=='x64')return null;
  const dir=path.join(root,'node_modules','electron');
  const name=`electron-v${expected}-win32-x64.zip`;
  const pin=JSON.parse(read(path.join(dir,'checksums.json')))[name];
  if(!/^[a-f0-9]{64}$/i.test(pin??''))throw Error('Checksum oficial Electron no disponible.');
  const localAppData=process.env.LOCALAPPDATA||path.join(os.homedir(),'AppData','Local');
  const cache=path.join(localAppData,'electron','Cache');
  const sub=fs.existsSync(cache)?fs.readdirSync(cache,{withFileTypes:true}).filter(x=>x.isDirectory()&&!x.isSymbolicLink()):[];
  const archive=sub.map(x=>path.join(cache,x.name,name)).find(x=>isFile(x)&&hash(x)===pin.toLowerCase());
  return archive??null;
}
function installCachedWindowsRuntime(root, expected, archive=cachedWindowsArchive(root,expected)) {
  if(!archive)throw Error('No hay ZIP Electron oficial verificado en cache para Windows x64; no se ha hecho ninguna descarga.');
  const dir=path.join(root,'node_modules','electron');
  const name='electron-v'+expected+'-win32-x64.zip';
  const pin=JSON.parse(read(path.join(dir,'checksums.json')))[name];
  if(path.basename(archive)!==name||!/^[a-f0-9]{64}$/i.test(pin??'')||hash(archive)!==pin.toLowerCase())throw Error('ZIP Electron no coincide con checksum oficial.');
  const dist=path.join(dir,'dist');
  if(fs.existsSync(dist))throw Error('Carpeta Electron dist ya existe incompleta; no se sobrescribe.');
  fs.mkdirSync(dist);
  // The exact pinned ZIP is integrity-checked before extraction; no shell or arbitrary command.
  const tar=path.join(process.env.SystemRoot??'C:\\Windows','System32','tar.exe');
  if(!isFile(tar))throw Error('tar.exe del sistema no disponible; no se descarga otro extractor.');
  run(tar,['-xf',archive,'-C',dist]);
  fs.writeFileSync(path.join(dir,'path.txt'),'electron.exe',{flag:'wx'});
  // Official installer relocates bundled declarations; package's existing declaration is sufficient for build.
  if(!findRuntime(root,process.platform,expected))throw Error('Runtime extraido no validado.');
}
function cachedMacArchive(root, expected) {
  if(process.platform!=='darwin')return null;
  const dir=path.join(root,'node_modules','electron');
  const name=`electron-v${expected}-darwin-${process.arch}.zip`;
  const pin=JSON.parse(read(path.join(dir,'checksums.json')))[name];
  if(!/^[a-f0-9]{64}$/i.test(pin??''))return null;
  const cache=path.join(os.homedir(),'Library','Caches','electron');
  const sub=fs.existsSync(cache)?fs.readdirSync(cache,{withFileTypes:true}).filter(x=>x.isDirectory()&&!x.isSymbolicLink()):[];
  const archive=sub.map(x=>path.join(cache,x.name,name)).find(x=>isFile(x)&&hash(x)===pin.toLowerCase());
  return archive??null;
}
function installCachedMacRuntime(root, expected, archive=cachedMacArchive(root,expected)) {
  if(!archive)throw Error('No hay ZIP Electron oficial verificado en cache para macOS; no se ha hecho ninguna descarga.');
  const dir=path.join(root,'node_modules','electron');
  const name=`electron-v${expected}-darwin-${process.arch}.zip`;
  const pin=JSON.parse(read(path.join(dir,'checksums.json')))[name];
  if(path.basename(archive)!==name||!/^[a-f0-9]{64}$/i.test(pin??'')||hash(archive)!==pin.toLowerCase())throw Error('ZIP Electron no coincide con checksum oficial.');
  const dist=path.join(dir,'dist');
  if(fs.existsSync(dist))throw Error('Carpeta Electron dist ya existe incompleta; no se sobrescribe.');
  fs.mkdirSync(dist);
  run('/usr/bin/ditto',['-xk',archive,dist]);
  fs.writeFileSync(path.join(dir,'path.txt'),runtimeRelative('darwin'),{flag:'wx'});
  if(!findRuntime(root,process.platform,expected))throw Error('Runtime extraido no validado.');
}
function packagePin(root) {
  const pkg=JSON.parse(read(path.join(root,'package.json'))),lock=JSON.parse(read(path.join(root,'package-lock.json')));
  const pin=pkg.devDependencies?.electron;
  if(!/^\d+\.\d+\.\d+$/.test(pin??'')||lock.packages?.['node_modules/electron']?.version!==pin)throw Error('Electron debe tener version exacta en package.json y lockfile.');
  return pin;
}
function dependenciesReady(root) {
  try {
    const pkg=JSON.parse(read(path.join(root,'package.json'))),lock=JSON.parse(read(path.join(root,'package-lock.json')));
    const installed=JSON.parse(read(path.join(root,'node_modules','.package-lock.json')));
    const direct=Object.keys({...pkg.dependencies,...pkg.devDependencies});
    return direct.length>0&&direct.every(name=>{
      if(!/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(name))return false;
      const key='node_modules/'+name,expected=lock.packages?.[key],observed=installed.packages?.[key];
      return Boolean(expected&&observed&&expected.version===observed.version&&expected.integrity&&expected.integrity===observed.integrity&&JSON.parse(read(path.join(root,key,'package.json'))).version===expected.version);
    });
  }catch{return false;}
}
function claimProfile(root) {
  const canonical=fs.realpathSync.native(root),profile=path.join(path.dirname(canonical),'datos-preview'),marker=path.join(profile,'.agentlazo-install-root');
  const same=(a,b)=>(process.platform==='win32'||process.platform==='darwin')?a.toLowerCase()===b.toLowerCase():a===b;
  if(!same(canonical,path.resolve(root)))throw Error('Perfil no verificable desde una instalacion enlazada simbolicamente.');
  if(!fs.existsSync(profile))try{fs.mkdirSync(profile);}catch(e){if(e.code!=='EEXIST')throw e;}
  const stat=fs.lstatSync(profile);
  if(!stat.isDirectory()||stat.isSymbolicLink()||!same(fs.realpathSync.native(profile),profile))throw Error('Perfil no canonico; utiliza una carpeta de instalacion propia.');
  if(!fs.existsSync(marker)) {
    if(fs.readdirSync(profile).length)throw Error('Perfil existente sin propietario. No se modificara; usa una carpeta padre exclusiva para esta instalacion.');
    try{fs.writeFileSync(marker,canonical+'\n',{flag:'wx'});}catch(e){if(e.code!=='EEXIST')throw e;}
  }
  const owner=fs.lstatSync(marker);
  if(!owner.isFile()||owner.isSymbolicLink()||owner.nlink!==1||owner.size>4096)throw Error('Perfil con marcador de propietario no verificable.');
  if(!same(read(marker),canonical))throw Error('Perfil de otra instalacion; utiliza una carpeta padre exclusiva.');
  return profile;
}
function launchSpec(root, executable) {return {file:executable,args:[root,'--user-data-dir='+path.join(path.dirname(root),'datos-preview')],cwd:root};}
function doctor(root) {
  const expected=packagePin(root),runtime=findRuntime(root,process.platform,expected);
  let npmReady=false;try{npmSpec([]);npmReady=true;}catch{}
  console.log('AgentLazo | diagnostico local (no inicia agentes ni comprueba cuotas)');
  console.log('Node.js: '+(nodeSupported(process.versions.node)?'listo':'requiere >=24')+' ('+process.versions.node+')');
  console.log('npm: '+(npmReady?'detectado':'no detectado'));
  console.log('Electron '+expected+': '+(runtime?'archivos presentes; arranque aun no comprobado':'faltan archivos'));
  console.log('Compilacion: '+(isFile(path.join(root,'dist','index.html'))?'presente':'pendiente'));
  for(const [key,name] of [['git','Git (espacios de trabajo)'],['codex','Codex CLI'],['agy','Antigravity CLI'],['ollama','Ollama'],['claude','Claude CLI (integracion pendiente)']]) {
    console.log(name+': '+(findCommand(key)?'detectado en PATH; acceso no comprobado':'no detectado - '+LINKS[key]));
  }
  console.log('Los agentes y modelos son opcionales; conecta tus propias cuentas o modelos desde la app.');
  console.log('Si faltan Electron/compilacion: node scripts/setup.cjs install');
}
function install(root,offline,repair) {
  if(!nodeSupported(process.versions.node))throw Error('Node.js >=24 es necesario: '+LINKS.node);
  const pin=packagePin(root);
  if(!runtimeRelative(process.platform))throw Error('Plataforma no soportada por la instalacion de origen.');
  console.log('Instalacion local con package-lock.json. No modifica cuentas ni instala CLIs/modelos globalmente.');
  const reuse=!repair&&dependenciesReady(root)&&Boolean(findRuntime(root,process.platform,pin));
  if(reuse)console.log('Dependencias existentes coinciden con el lockfile. No se reinstalan; solo se compila.');
  else {
    if(!repair&&fs.existsSync(path.join(root,'node_modules')))throw Error('Ya hay dependencias incompletas u otra version. No se borraran automaticamente. Si deseas repararlas usa install --repair (reinstala node_modules de esta carpeta).');
    console.log(offline?'Modo sin red: solo cache existente.':'Modo en linea: npm y Electron oficial pueden descargar dependencias.');
    runNpm(['ci','--include=dev','--ignore-scripts','--no-audit','--no-fund',...(offline?['--offline']:[])]);
  }
  if(!findRuntime(root,process.platform,pin)) {
    const archive=cachedWindowsArchive(root,pin)||cachedMacArchive(root,pin);
    if(archive&&process.platform==='win32')installCachedWindowsRuntime(root,pin,archive);
    else if(archive&&process.platform==='darwin')installCachedMacRuntime(root,pin,archive);
    else if(offline)throw Error('No hay ZIP Electron oficial verificado en cache para esta plataforma; no se ha hecho ninguna descarga.');
    else run(process.execPath,[path.join(root,'node_modules','electron','install.js')],{env:cleanElectronEnv()});
  }
  if(!findRuntime(root,process.platform,pin))throw Error('Electron instalado no coincide con la version fijada.');
  runNpm(['run','build']);
  if(!isFile(path.join(root,'dist','index.html')))throw Error('No se encontro la compilacion.');
  console.log('Dependencias y compilacion preparadas. Usa Abrir_AgentLazo.cmd (Windows), Abrir_AgentLazo.command (macOS) o node scripts/setup.cjs launch.');
  console.log('El arranque se verifica separadamente al abrir; no se ha ejecutado ningun agente.');
}
function launch(root) {
  const runtime=findRuntime(root,process.platform,packagePin(root));
  if(!runtime||!isFile(path.join(root,'dist','index.html')))throw Error('Entorno incompleto. Ejecuta primero node scripts/setup.cjs install. No se descargara nada automaticamente.');
  claimProfile(root);
  const spec=launchSpec(root,runtime);run(spec.file,spec.args,{env:cleanElectronEnv()});
}
function main(args) {const {command,offline,repair}=parseArgs(args);if(command==='doctor')doctor(ROOT);else if(command==='install')install(ROOT,offline,repair);else launch(ROOT);}
if(require.main===module)try{main(process.argv.slice(2));}catch(e){console.error('AgentLazo: '+e.message);process.exitCode=1;}
module.exports={parseArgs,nodeSupported,findRuntime,findCommand,launchSpec,cachedWindowsArchive,installCachedWindowsRuntime,cachedMacArchive,installCachedMacRuntime,dependenciesReady,claimProfile};
