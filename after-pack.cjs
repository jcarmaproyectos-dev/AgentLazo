'use strict';
const fs=require('node:fs');
const path=require('node:path');
const asar=require('@electron/asar');
function resourcesDir({electronPlatformName,appOutDir,packager}) {
  return electronPlatformName==='darwin'
    ? path.join(appOutDir,packager.appInfo.productFilename+'.app','Contents','Resources')
    : path.join(appOutDir,'resources');
}
function filesUnder(dir) {
  return fs.readdirSync(path.join(__dirname,dir),{withFileTypes:true}).flatMap(entry=>{
    const relative=path.posix.join(dir,entry.name);
    if (entry.isDirectory())return filesUnder(relative);
    if(!entry.isFile())throw Error('Unsupported package input: '+relative);
    return [relative];
  });
}
async function afterPack(context) {
  const resources=resourcesDir(context),archive=path.join(resources,'app.asar');
  const files=['main.cjs','preload.cjs',...filesUnder('core'),...filesUnder('dist')];
  for(const file of files)if(!asar.extractFile(archive,path.join(...file.split('/'))).equals(fs.readFileSync(path.join(__dirname,file))))throw Error('Package file mismatch: '+file);
  for(const name of ['LICENSE','THIRD-PARTY-NOTICES.txt'])if(!fs.readFileSync(path.join(resources,name)).equals(fs.readFileSync(path.join(__dirname,name))))throw Error('Missing licence notice: '+name);
  const bundled=asar.listPackage(archive);
  if(bundled.some(file=>/(?:^|[\\/])agentbridge-mcp\.cjs$|(?:^|[\\/])bridge\.sqlite(?:$|-)|(?:^|[\\/])datos-preview(?:$|[\\/])/i.test(file)))throw Error('Legacy MCP or private profile is present in package');
  if(fs.existsSync(path.join(resources,'mcp','agentbridge-mcp.cjs')))throw Error('Legacy MCP resource is present in package');
}
module.exports=afterPack;
module.exports.resourcesDir=resourcesDir;
