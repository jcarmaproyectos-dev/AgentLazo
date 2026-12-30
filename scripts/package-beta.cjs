'use strict';
// Native-only package build with the installed, version-pinned Electron runtime.
// This never publishes, registers agents, or uses signing credentials.
const fs=require('node:fs'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {findRuntime}=require('./setup.cjs');
const root=path.resolve(__dirname,'..'),pkg=require('../package.json');
const platforms={win32:['--win','x64'],darwin:['--mac','x64','arm64'],linux:['--linux','x64']};
function run(file,args,env=process.env){
 const result=spawnSync(file,args,{cwd:root,stdio:'inherit',env});
 if(result.error)throw result.error;if(result.status!==0)throw Error('Build step failed: '+path.basename(file)+' ('+(result.status??result.signal)+')');
}
function packageNative(){
 if(process.argv.length!==2)throw Error('Usage: npm run pack:beta (native host only)');
 const target=platforms[process.platform];
 if(!target||!target.slice(1).includes(process.arch))throw Error('Unsupported beta build host: '+process.platform+'/'+process.arch);
 const executable=findRuntime(root,process.platform,pkg.devDependencies.electron);
 if(!executable)throw Error('Run node scripts/setup.cjs install first. Exact local Electron runtime required.');
 if(!fs.existsSync(path.join(root,'dist','index.html')))throw Error('Run npm run build first.');
 const builder=path.join(root,'node_modules','electron-builder','cli.js');
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!(/^(CSC_|WIN_CSC_|APPLE_|GH_TOKEN$|GITHUB_TOKEN$|ELECTRON_RUN_AS_NODE$|ELECTRON_OVERRIDE_DIST_PATH$|npm_config_arch$|npm_config_platform$)/i.test(k))));
 env.CSC_IDENTITY_AUTO_DISCOVERY='false';
 // Build on matching native host. No cross-arch reuse of an installed runtime.
 run(process.execPath,[builder,target[0],'--'+process.arch,'--dir','--publish','never','--config.electronDist='+path.join(root,'node_modules','electron','dist')],env);
 // electron-builder's optional archive helpers download additional binaries.
 // Use the native OS archiver instead, preserving macOS bundle links and
 // Linux executable modes. Archive only our validated unpacked app folder.
 const release=path.join(root,'release');
 const osName=({win32:'win',darwin:'mac',linux:'linux'})[process.platform];
 const ext=process.platform==='linux'?'tar.gz':'zip';
 const filename=`AgentLazo-${pkg.version}-${osName}-${process.arch}.${ext}`;
 const sourceDir=path.join(release,process.platform==='darwin'?(process.arch==='arm64'?'mac-arm64':'mac'):(osName+'-unpacked'));
 if(!fs.statSync(sourceDir).isDirectory())throw Error('Unpacked app directory missing.');
 const scratch=fs.mkdtempSync(path.join(release,'native-archive-'));
 const temp=path.join(scratch,filename),out=path.join(release,filename);
 if(process.platform==='darwin'){
  const bundle=path.join(sourceDir,'AgentLazo.app');
  const check=spawnSync('/usr/bin/codesign',['--verify','--deep','--strict',bundle],{cwd:root,env,stdio:'ignore'});
  if(check.status!==0)run('/usr/bin/codesign',['--force','--deep','--sign','-',bundle],env);
  run('/usr/bin/codesign',['--verify','--deep','--strict',bundle],env);
  run('/usr/bin/ditto',['-c','-k','--sequesterRsrc','--keepParent',bundle,temp],env);
 }else if(process.platform==='win32'){
  run(path.join(process.env.SystemRoot??'C:\\Windows','System32','tar.exe'),['-a','-cf',temp,'-C',sourceDir,'.'],env);
 }else run('/bin/tar',['-czf',temp,'-C',sourceDir,'.'],env);
 if(!fs.statSync(temp).isFile()||fs.statSync(temp).size===0)throw Error('Native archive missing.');
 if(fs.existsSync(out)){
  const suffix='.previous-'+Date.now();
  for(const old of [out,out+'.sha256'])if(fs.existsSync(old)){
   if(!fs.lstatSync(old).isFile()||fs.lstatSync(old).isSymbolicLink())throw Error('Existing artifact is not a regular file.');
   fs.renameSync(old,old+suffix);
  }
 }
 fs.renameSync(temp,out);fs.rmdirSync(scratch);
 console.log('Native archive prepared: '+filename);
}
try{packageNative();}catch(e){console.error(e.message);process.exitCode=1;}
