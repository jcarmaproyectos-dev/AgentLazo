'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const yaml=require('js-yaml');
const root=path.resolve(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
test('native beta artifacts have distinct platform/architecture names and an isolated application identity',()=>{
 const p=JSON.parse(read('package.json')),lock=JSON.parse(read('package-lock.json')), b=yaml.load(read('electron-builder.yml'));
 assert.equal(p.version,'0.21.0-beta.1');assert.equal(lock.version,p.version);assert.equal(lock.packages[''].version,p.version);
 assert.equal(b.appId,'local.agentlazo.beta.v021');
 assert.equal(b.productName,'AgentLazo');
 assert.equal(b.artifactName,'AgentLazo-${version}-${os}-${arch}.${ext}');
 assert.deepEqual(b.win.target,['zip']);assert.deepEqual(b.mac.target,['zip']);assert.deepEqual(b.linux.target,['tar.gz']);
 assert.deepEqual(b.publish,[]);
 assert.match(read('main.cjs'),/app.setName\("AgentLazo 0\.21 Beta"\)/);
 assert.match(read('main.cjs'),/"AgentLazo 0\.21 Beta"\);\s*function ensureCanonicalDirectory/);
});
test('afterPack uses product filename for mac bundle and excludes legacy standalone MCP from the beta',()=>{
 const hook=require('../after-pack.cjs');
 const native=path.resolve('native build space');
 const context={appOutDir:native,packager:{appInfo:{productFilename:'AgentLazo'}}};
 assert.equal(hook.resourcesDir({...context,electronPlatformName:'darwin'}),path.join(native,'AgentLazo.app','Contents','Resources'));
 assert.equal(hook.resourcesDir({...context,electronPlatformName:'win32'}),path.join(native,'resources'));
 assert.equal(hook.resourcesDir({...context,electronPlatformName:'linux'}),path.join(native,'resources'));
 assert.equal(hook.MCP_FILES,undefined);
 assert.equal(JSON.parse(read('package.json')).bin,undefined);
 assert.doesNotMatch(read('after-pack.cjs'),/copyFileSync/);
 assert.match(read('main.cjs'),/s\.server = null;/);
});
test('desktop window remains usable when no tray is available',()=>{
 const main=read('main.cjs');
 assert.match(main,/function menu\(\)\s*\{\s*if\(!tray\)return;/);
 assert.match(main,/tray = new Tray[\s\S]{1,600}catch\s*\{[\s\S]{1,250}tray=null;/);
 assert.match(main,/app\.on\("window-all-closed",\s*\(\)\s*=>\s*app\.quit\(\)\)/);
});
