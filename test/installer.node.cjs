'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const bootstrap = require('../scripts/setup.cjs');
test('installer refuses implicit operations and invalid flags', () => {
  assert.deepEqual(bootstrap.parseArgs([]), {command:'doctor',offline:false,repair:false});
  assert.deepEqual(bootstrap.parseArgs(['install','--offline']), {command:'install',offline:true,repair:false});
  assert.deepEqual(bootstrap.parseArgs(['install','--repair','--offline']), {command:'install',offline:true,repair:true});
  for (const args of [['launch','--offline'],['install','--force'],['run'],['install','--offline','--offline']]) assert.throws(()=>bootstrap.parseArgs(args));
});
test('Node 24 floor is enforced without accepting malformed versions', () => {
  assert.equal(bootstrap.nodeSupported('24.0.0'),true);
  assert.equal(bootstrap.nodeSupported('26.1.0'),true);
  assert.equal(bootstrap.nodeSupported('23.99.0'),false);
  assert.equal(bootstrap.nodeSupported('24x'),false);
});
test('runtime is local and exact; path.txt cannot escape', t => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'lazo-setup-test-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const electron=path.join(root,'node_modules','electron'), dist=path.join(electron,'dist');fs.mkdirSync(dist,{recursive:true});
  fs.writeFileSync(path.join(electron,'package.json'), JSON.stringify({version:'45.8.2'}));
  fs.writeFileSync(path.join(dist,'version'),'v45.8.2');
  fs.writeFileSync(path.join(dist,'electron.exe'),'fixture');
  assert.equal(bootstrap.findRuntime(root,'win32','45.8.2'),null);
  fs.writeFileSync(path.join(electron,'path.txt'),'electron.exe');
  assert.equal(bootstrap.findRuntime(root,'win32','45.8.2'),path.join(dist,'electron.exe'));
  fs.writeFileSync(path.join(electron,'path.txt'),'../../electron.exe');
  assert.equal(bootstrap.findRuntime(root,'win32','45.8.2'),null);
  fs.writeFileSync(path.join(electron,'path.txt'),'electron.exe');
  fs.writeFileSync(path.join(dist,'version'),'v99.0.0');
  assert.equal(bootstrap.findRuntime(root,'win32','45.8.2'),null);
});
test('launch uses actual app root and isolated adjacent profile as single arguments',()=>{
  const root=path.resolve('AgentLazo test space');
  const executable=path.join(root,'node_modules','electron','dist','electron.exe');
  const spec=bootstrap.launchSpec(root,executable);
  assert.deepEqual(spec,{file:executable,args:[root,'--user-data-dir='+path.join(path.dirname(root),'datos-preview')],cwd:root});
});
test('dependency readiness verifies direct locked versions, never just presence', t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'lazo-deps-test-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const mod=path.join(root,'node_modules','example');fs.mkdirSync(mod,{recursive:true});
  fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({devDependencies:{example:'^1.0.0'}}));
  fs.writeFileSync(path.join(root,'package-lock.json'),JSON.stringify({packages:{'node_modules/example':{version:'1.2.3',integrity:'sha512-evidence'}}}));
  fs.writeFileSync(path.join(root,'node_modules','.package-lock.json'),JSON.stringify({packages:{'node_modules/example':{version:'1.2.3',integrity:'sha512-evidence'}}}));
  fs.writeFileSync(path.join(mod,'package.json'),JSON.stringify({version:'1.2.3'}));
  assert.equal(bootstrap.dependenciesReady(root),true);
  fs.writeFileSync(path.join(mod,'package.json'),JSON.stringify({version:'1.2.4'}));
  assert.equal(bootstrap.dependenciesReady(root),false);
});
test('profile belongs to exactly one installation and existing unmarked data is never adopted',t=>{
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'lazo-profile-test-'));t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));
  const a=path.join(parent,'a'),b=path.join(parent,'b');fs.mkdirSync(a);fs.mkdirSync(b);
  const profile=path.join(parent,'datos-preview');fs.mkdirSync(profile);fs.writeFileSync(path.join(profile,'keep.txt'),'unmarked');
  assert.throws(()=>bootstrap.claimProfile(a),/perfil/i);assert.equal(fs.readFileSync(path.join(profile,'keep.txt'),'utf8'),'unmarked');
  fs.rmSync(path.join(profile,'keep.txt'));assert.equal(bootstrap.claimProfile(a),fs.realpathSync.native(profile));assert.equal(bootstrap.claimProfile(a),fs.realpathSync.native(profile));assert.throws(()=>bootstrap.claimProfile(b),/perfil/i);
});
test('Windows launch wrapper works from another cwd, including spaces in source path',{skip:process.platform!=='win32'},t=>{
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'lazo-wrapper-test-'));t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));
  const root=path.join(parent,'Agent Lazo with spaces');fs.mkdirSync(path.join(root,'scripts'),{recursive:true});
  fs.copyFileSync(path.resolve(__dirname,'..','Abrir_AgentLazo.cmd'),path.join(root,'Abrir_AgentLazo.cmd'));
  fs.writeFileSync(path.join(root,'scripts','setup.cjs'),"require('fs').writeFileSync('receipt.json', JSON.stringify({cwd:process.cwd(),args:process.argv.slice(2)}));");
  const result=require('node:child_process').spawnSync(process.env.ComSpec??'C:\\Windows\\System32\\cmd.exe',['/d','/s','/c','""'+path.join(root,'Abrir_AgentLazo.cmd')+'""'],{cwd:parent,windowsVerbatimArguments:true,encoding:'utf8',timeout:10000});
  assert.equal(result.status,0,result.stderr||result.stdout||result.error?.message);
  const observed=JSON.parse(fs.readFileSync(path.join(root,'receipt.json'),'utf8'));
  assert.equal(fs.realpathSync.native(observed.cwd).toLowerCase(),fs.realpathSync.native(root).toLowerCase());assert.deepEqual(observed.args,['launch']);
});
test('profile refuses a marker that is not a regular single-link file',t=>{
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'lazo-marker-test-'));t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));
  const root=path.join(parent,'install'),profile=path.join(parent,'datos-preview');fs.mkdirSync(root);fs.mkdirSync(profile);fs.mkdirSync(path.join(profile,'.agentlazo-install-root'));
  assert.throws(()=>bootstrap.claimProfile(root),/perfil/i);
});
