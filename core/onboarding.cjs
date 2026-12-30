// First-run discovery only: never launch a provider, install anything, or read credentials.
const fs = require('node:fs');
const path = require('node:path');
const { env, resolveCommand } = require('./providers.cjs');
const {resolveClaude}=require('./claude-connector.cjs');
const names = Object.freeze(['git','codex','agy','ollama','claude']);
const copyCommands = Object.freeze({codex:'codex login', agy:'agy login', ollama:'ollama serve', claude:'claude auth login'});
function executable(file) {
  try {
    if (!fs.statSync(file).isFile()) return false;
    fs.accessSync(file, process.platform === 'win32' ? fs.constants.R_OK : fs.constants.X_OK);
    return true;
  } catch { return false; }
}
function detectCommand(id,{platform=process.platform,resolve=resolveCommand,environment=env,isExecutable=executable}={}) {
  if (!names.includes(id)) throw Error('Herramienta desconocida');
  if (id==='claude') return resolveClaude({platform,environment}).status==='detected';
  if (platform === 'win32') {
    // Use the same CLI resolver as the runner, including npm shims and the Store Codex executable.
    const result = resolve(id,[],environment);
    if (typeof result?.file === 'string' && path.isAbsolute(result.file) && isExecutable(result.file)) return true;
    // The local service may exist outside PATH after the desktop Ollama installer.
    // Discovery only; no binary is launched and this path is not a runner override.
    const local = environment.LOCALAPPDATA || environment.LocalAppData;
    return id==='ollama' && typeof local==='string' && path.isAbsolute(local)
      ? isExecutable(path.join(local,'Programs','Ollama','ollama.exe')) : false;
  }
  const pathValue = Object.entries(environment).find(([key])=>/^path$/i.test(key))?.[1];
  const inPath = typeof pathValue==='string' && pathValue.split(path.delimiter)
    .filter(dir=>path.isAbsolute(dir))
    .some(dir=>isExecutable(path.join(dir,id)));
  if (inPath) return true;
  if (platform === 'darwin') {
    if (id === 'ollama' && isExecutable('/Applications/Ollama.app/Contents/Resources/ollama')) return true;
    const result = resolve(id,[],environment);
    return typeof result?.file === 'string' && path.isAbsolute(result.file) && isExecutable(result.file);
  }
  return false;
}
function connectionCopy(id) {
  if (typeof id !== 'string' || !Object.hasOwn(copyCommands,id)) throw Error('Comando de acceso no disponible');
  return copyCommands[id];
}
async function discover({command=detectCommand, local, now=Date.now}={}) {
  const commands = Object.fromEntries(names.map(id=>{
    try {
      const detected=command(id);
      return [id, typeof detected==='boolean' ? detected : null];
    } catch { return [id,null]; }
  }));
  const ollama = {service:'unavailable',version:null,localModels:null};
  try {
    const status=await local.status();
    if (status?.connected===true && typeof status.version==='string' && /^[0-9][0-9A-Za-z.+-]{0,63}$/.test(status.version)) {
      ollama.service='available';
      ollama.version=status.version;
      try {
        const models=await local.list();
        if (Array.isArray(models)) ollama.localModels=models.length;
      } catch { /* Do not claim a verified empty inventory when tags failed. */ }
    }
  } catch { /* CLI presence is not service availability. */ }
  return {at:now(),commands,ollama};
}
function classifyCli(p={}) {
  const queried=p.stale===false && !p.error && Number.isFinite(p.at) && p.at>0;
  const rows=Array.isArray(p.rows)?p.rows:[];
  const known=rows.length>0&&rows.every(r=>Number.isFinite(r?.remaining)&&r.remaining>=0&&r.remaining<=100);
  const quota=!queried?(rows.length?'previous':'unknown'):(known?'verified':'unknown');
  return {session:queried?'queried':'unknown',quota,ready:queried&&known&&p.ready===true};
}
module.exports={detectCommand,discover,connectionCopy,classifyCli};
