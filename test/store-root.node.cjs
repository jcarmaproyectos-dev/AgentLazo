'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {git,store,link,worktree}=require('../core/store.cjs');
test('link accepts Git root even when user path casing differs, but rejects descendants',async()=>{
 const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'agentlazo-root-case-'));
 const repo=path.join(fixture,'RepoCase');fs.mkdirSync(repo);fs.mkdirSync(path.join(repo,'child'));
 const s=store(path.join(fixture,'state'));
 try {
  await git(repo,'init','-b','main');await git(repo,'-c','user.name=Fixture','-c','user.email=fixture@invalid','-c','commit.gpgSign=false','commit','--allow-empty','-m','Fixture');
  const selected=process.platform==='win32'?path.join(fixture,'repocase'):repo;
  const result=await link(s,selected);
  assert.equal(result.root,fs.realpathSync.native(repo));
  assert.equal((await link(s,repo)).id,result.id);
  await assert.rejects(link(s,path.join(repo,'child')),/Selecciona la ra.z/);
 } finally {s.db.close();}
});
 test('legacy worktree verifies canonical casing and keeps branch guard',async()=>{
 const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'agentlazo-worktree-case-'));
 const repo=path.join(fixture,'RepoCase');fs.mkdirSync(repo);
 const s=store(path.join(fixture,'state'));
 try {
  await git(repo,'init','-b','main');await git(repo,'-c','user.name=Fixture','-c','user.email=fixture@invalid','-c','commit.gpgSign=false','commit','--allow-empty','-m','Fixture');
  const p=await link(s,repo);const t=s.create({project:p.id,goal:'fixture',agent:'codex'});
  assert.equal(await worktree(s,t),t.dir);
  assert.equal(fs.realpathSync.native(t.dir),fs.realpathSync.native(await git(t.dir,'rev-parse','--show-toplevel')));
  const wrong={...t,branch:'wrong-branch'};
  await assert.rejects(worktree(s,wrong),/Verifica el worktree/);
 } finally {s.db.close();}
});
test('new profiles default to light while a saved dark selection survives reopen',()=>{
 const fixture=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'agentlazo-theme-fixture-'));
 let s;
 try {
  s=store(fixture);assert.equal(s.settings().theme,'light');
  s.set('config','app',{theme:'dark'});s.db.close();s=null;
  s=store(fixture);assert.equal(s.settings().theme,'dark');
  s.set('config','app',{theme:'light'});s.db.close();s=null;
  s=store(fixture);assert.equal(s.settings().theme,'light');
 } finally {if(s)s.db.close();if(path.dirname(fixture)===fs.realpathSync.native(os.tmpdir()) && path.basename(fixture).startsWith('agentlazo-theme-fixture-'))fs.rmSync(fixture,{recursive:true,force:true});}
});
