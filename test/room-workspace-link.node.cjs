'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{randomUUID}=require('node:crypto');
const {store,git,link,clean}=require('../core/store.cjs');
const {createSkillStore}=require('../core/skills-store.cjs');
const {prepareRoomWorkspace}=require('../core/room-workspace-link.cjs');
function fixture(t){
 const tmp=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'lazo-link-')),classic=store(path.join(tmp,'classic')),workspaces=createSkillStore(path.join(tmp,'skills'));
 t.after(()=>{classic.db.close();fs.rmSync(tmp,{recursive:true,force:true});});
 const ws=workspaces.createWorkspace('Prueba'),root=workspaces.workspacePath(ws.id);
 const room={id:randomUUID(),revision:1,workspaceId:ws.id,title:'Prueba'};
 const groups={readRoom:id=>{assert.equal(id,room.id);return {room}}};
 const req={roomId:room.id,expectedRevision:1};
 const run=(confirm,active=()=>true)=>prepareRoomWorkspace({groups,workspaces,classic,git,link,clean,confirm,active},req);
 return {root,classic,ws,room,run,req};
}
test('empty managed room workspace requires native consent; then one local repository is linked without staging or running a task',async t=>{
 const f=fixture(t);
 assert.deepEqual(await f.run(async()=>false),{status:'cancelled'});
 assert.deepEqual(fs.readdirSync(f.root),[]);assert.equal(f.classic.all('project').length,0);
 const result=await f.run(async q=>{assert.equal(q.name,'Prueba');assert.equal(q.root,f.root);assert.equal(q.initialize,true);return true;});
 assert.equal(result.status,'linked');assert.equal(result.workspaceId,f.ws.id);
 assert.equal(f.classic.all('project').length,1);assert.equal(f.classic.all('project')[0].root,f.root);
 assert.match(await git(f.root,'rev-parse','HEAD'),/^[0-9a-f]{40,64}$/);assert.equal(await git(f.root,'ls-files'),'');assert.equal(f.classic.all('task').length,0);
 const again=await f.run(async()=>{assert.fail('existing binding should not repeat consent')});assert.equal(again.projectId,result.projectId);
});
test('refuses to initialize nonempty data folders and changes during confirmation',async t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.root,'notes.txt'),'private fixture');
 await assert.rejects(f.run(async()=>{assert.fail('nonempty is not eligible')}),/archivos/);
 assert.equal(fs.existsSync(path.join(f.root,'.git')),false);
 fs.unlinkSync(path.join(f.root,'notes.txt'));
 await assert.rejects(f.run(async()=>{f.room.revision++;return true;}),/cambiado/i);
 assert.equal(fs.existsSync(path.join(f.root,'.git')),false);
});
test('an existing exact Git repository links without changing HEAD or contents',async t=>{
 const f=fixture(t);
 await git(f.root,'init','--template=','-b','main');
 await git(f.root,'-c','user.name=Fixture','-c','user.email=local@invalid','-c','commit.gpgSign=false','commit','--allow-empty','-m','fixture');
 const head=await git(f.root,'rev-parse','HEAD');fs.writeFileSync(path.join(f.root,'notes.txt'),'local only');
 const r=await f.run(async q=>{assert.equal(q.initialize,false);return true;});
 assert.equal(r.status,'linked');assert.equal(await git(f.root,'rev-parse','HEAD'),head);assert.equal(fs.readFileSync(path.join(f.root,'notes.txt'),'utf8'),'local only');
 assert.equal(await git(f.root,'ls-files'),'');
});

