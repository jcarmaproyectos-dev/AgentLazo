'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const id=()=>crypto.randomUUID();
const git=(cwd,...args)=>execFileSync('git',['-c','core.longpaths=true','-c','core.hooksPath='+ (process.platform==='win32'?'NUL':'/dev/null'),...args],{cwd,encoding:'utf8',windowsHide:true}).trim();
test('library exposes only new or changed files from an exact completed team worktree and rejects stale or foreign access',async()=>{
 const {createGroupArtifacts}=require('../core/group-artifacts.cjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lazo-artifacts-')),roomId=id(),agentId=id(),turnId=id(),taskId=id(),workspaceId=id();
 try{
  const root=path.join(dir,'worktrees',taskId);fs.mkdirSync(root,{recursive:true});
  git(root,'init','-q');git(root,'config','user.name','Fixture');git(root,'config','user.email','fixture@invalid');
  fs.writeFileSync(path.join(root,'original.txt'),'unchanged');
  fs.writeFileSync(path.join(root,'modificado.txt'),'before');
  git(root,'add','.');git(root,'commit','-qm','base');const base=git(root,'rev-parse','HEAD');git(root,'switch','-qc','bridge/'+taskId);
  fs.writeFileSync(path.join(root,'informe.txt'),'resultado');
  fs.writeFileSync(path.join(root,'modificado.txt'),'after');
  fs.writeFileSync(path.join(root,'portada.png'),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a66QAAAAASUVORK5CYII=','base64'));
  fs.writeFileSync(path.join(root,'password.txt'),'private');fs.writeFileSync(path.join(root,'program.exe'),'bad');
  fs.writeFileSync(path.join(root,'falso.pdf'),'not pdf');
  try{fs.linkSync(path.join(root,'original.txt'),path.join(root,'hardlink.txt'));}catch(e){if(!['EPERM','EACCES','ENOTSUP'].includes(e.code))throw e;}
  const task={id:taskId,dir:root,base,branch:'bridge/'+taskId,status:'Completada',updated:123,groupOrigin:{roomId,turnId,agentId,workspaceId}};
  const room={room:{id:roomId,workspaceId},turns:[{id:turnId,userMessageId:'message-1',targets:[{agentId,label:'Astra'}]}]};
  const classic={dir,get:(kind,key)=>kind==='task'&&key===taskId?task:null};
  const groups={readRoom:key=>{assert.equal(key,roomId);return room}};
  const handoff={listForRoom:key=> key===roomId?[{roomId,turnId,agentId,taskId,phase:'recorded'}]:[]};
  const api=createGroupArtifacts({classic,groups,handoff,git:async(...a)=>git(...a),busy:()=>false});
  const listed=await api.list(roomId);
  assert.deepEqual(listed.items.map(x=>x.name).sort(),['informe.txt','modificado.txt','portada.png']);
  const doc=listed.items.find(x=>x.name==='informe.txt');
  assert.equal(doc.agentLabel,'Astra');assert.equal(doc.messageId,'message-1');
  assert.equal(doc.path,undefined);assert.equal(api.read(roomId,doc.id).bytes.toString(),'resultado');
  assert.throws(()=>api.read(id(),doc.id));
  const pic=listed.items.find(x=>x.name==='portada.png');assert.match(api.preview(roomId,pic.id).image,/^data:image\/png;base64,/);
  fs.writeFileSync(path.join(root,'informe.txt'),'modificado');
  assert.throws(()=>api.read(roomId,doc.id));
  task.status='En curso';assert.equal((await api.list(roomId)).items.length,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('real handoff + SQLite task receipt binds the catalog; altered receipt cannot expose outputs',async()=>{
 const {createGroupArtifacts}=require('../core/group-artifacts.cjs'),{createGroupCliHandoff}=require('../core/group-cli-handoff.cjs');
 const {store,clean}=require('../core/store.cjs'),{pinWorkspaceRoot,assertWorkspaceRoot}=require('../core/local-tools.cjs');
 const dir=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'lazo-artifact-receipt-')),root=path.join(dir,'project');
 fs.mkdirSync(root);const classic=store(path.join(dir,'classic'));
 try{
  const roomId=id(),agentId=id(),turnId=id(),workspaceId=id(),projectId=id(),messageId=id();
  const agent={id:agentId,revision:1,alias:'astra',label:'Astra',color:'#abcdef',engine:'codex',model:null,role:'',enabled:true};
  const room={id:roomId,revision:1,title:'Fixture',workspaceId,participantIds:[agentId],createdAt:0};
  const turn={id:turnId,roomId,state:'partial',userMessageId:messageId,targets:[{agentId,agentRevision:1,alias:agent.alias,label:agent.label,engine:agent.engine,model:null,state:'cli_pending'}],digest:'a'.repeat(64),contextDigest:'b'.repeat(64),createdAt:0,updatedAt:0};
  const msg={id:messageId,seq:1,turnId,author:{kind:'user',label:'Usuario'},text:'Crear informe de prueba',state:'sent',createdAt:0};
  const groups={readRoom:r=>{assert.equal(r,roomId);return {room,turns:[turn],messages:[msg],seq:1}},listAgents:()=>[agent]};
  classic.set('project',projectId,{id:projectId,name:'Fixture',root});
  const handoff=createGroupCliHandoff({groups,workspaces:{workspacePath:()=>root},classic,pinRoot:pinWorkspaceRoot,assertRoot:assertWorkspaceRoot,sanitizeGoal:clean,confirmNative:async()=>true,available:()=>true});
  const preview=await handoff.preview({roomId,turnId,agentId}),receipt=await handoff.confirm({previewId:preview.previewId,digest:preview.digest});
  const task=classic.task(receipt.taskId),worktree=path.join(classic.dir,'worktrees',task.id);
  fs.mkdirSync(worktree,{recursive:true});git(worktree,'init','-q');git(worktree,'config','user.name','Fixture');git(worktree,'config','user.email','fixture@invalid');git(worktree,'commit','--allow-empty','-qm','base');
  const base=git(worktree,'rev-parse','HEAD');git(worktree,'switch','-qc','bridge/'+task.id);fs.writeFileSync(path.join(worktree,'Informe.txt'),'contenido ficticio');
  classic.save({...task,dir:worktree,base,branch:'bridge/'+task.id},'Completada');
  const api=createGroupArtifacts({classic,groups,handoff,git:async(...a)=>git(...a)});
  const {items}=await api.list(roomId);assert.equal(items.length,1);assert.equal(items[0].name,'Informe.txt');assert.equal(items[0].messageId,messageId);
  classic.set('groupHandoff',receipt.key,{...receipt,taskId:id()});
  assert.throws(()=>api.read(roomId,items[0].id));assert.equal((await api.list(roomId)).items.length,0);
 }finally{classic.db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
