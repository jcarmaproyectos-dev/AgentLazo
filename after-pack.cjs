const fs = require('node:fs')
const path = require('node:path')
const asar = require('@electron/asar')
module.exports = async function afterPack({electronPlatformName,appOutDir}) {
 const resources = path.join(appOutDir,electronPlatformName==='darwin'?'AgentBridge.app/Contents/Resources':'resources')
 const archive = path.join(resources,'app.asar')
 const files = ['core/reports.cjs','core/setup.cjs','core/store.cjs','core/providers.cjs','core/runner.cjs','main.cjs','preload.cjs','dist/index.html']
 for (const file of files) {
   if (!asar.extractFile(archive,file).equals(fs.readFileSync(path.join(__dirname,file)))) throw Error('Paquete incompleto '+file)
 }
 const out = path.join(resources,'mcp')
 fs.mkdirSync(path.join(out,'core'),{recursive:true})
 for(const file of ['agentbridge-mcp.cjs','core/store.cjs','core/providers.cjs']) fs.copyFileSync(path.join(__dirname,file),path.join(out,file))
}
