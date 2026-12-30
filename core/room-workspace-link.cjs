'use strict';
// A single exact, app-managed room workspace may be linked after native consent.
// No provider calls, remote, git add, existing-file commits, or agent authorization.
const fs=require('node:fs'),path=require('node:path');
const {pinWorkspaceRoot,assertWorkspaceRoot}=require('./local-tools.cjs');
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&((process.platform==='win32'||process.platform==='darwin')?path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase():path.resolve(a)===path.resolve(b));
const ok=(yes,message)=>{if(!yes)throw Error(message);};
async function prepareRoomWorkspace({groups,workspaces,classic,git,link,clean,confirm,active},request){
 ok(request&&Object.keys(request).length===2&&uuid(request.roomId)&&Number.isSafeInteger(request.expectedRevision),'Solicitud de espacio no válida.');
 ok(active()===true,'Hay otro trabajo activo o la vinculación se canceló.');
 const {room}=groups.readRoom(request.roomId);
 const workspaceId=room.workspaceId;
 ok(room.id===request.roomId&&room.revision===request.expectedRevision&&!room.archivedAt&&uuid(workspaceId),'Selecciona el espacio de trabajo de esta sala y actualízala.');
 const meta=workspaces.listWorkspaces().find(w=>w.id===workspaceId);
 ok(meta&&typeof meta.name==='string'&&clean(meta.name)===meta.name,'Nombre de espacio no verificado.');
 const root=workspaces.workspacePath(workspaceId),pin=pinWorkspaceRoot(root),gitDir=path.join(root,'.git');
 ok(clean(root)===root,'Ruta del espacio no verificable.');
 // Reject inherited redirection (the existing git wrapper also disables hooks/fsmonitor).
 ok(!Object.keys(process.env).some(k=>/^GIT_(?:DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG(?:_.*|$)|NAMESPACE|QUARANTINE_PATH|TEMPLATE_DIR)$/i.test(k)),'Variables externas de Git no compatibles; inicia AgentLazo sin ellas.');
 const check=()=>{
  ok(active()===true,'La vinculación se canceló o hay otro trabajo activo.');
  const current=groups.readRoom(request.roomId).room;
  ok(current.id===room.id&&current.revision===request.expectedRevision&&current.workspaceId===workspaceId&&!current.archivedAt&&eq(workspaces.workspacePath(workspaceId),root),'La sala o el espacio ha cambiado. Actualiza y vuelve a intentarlo.');
  assertWorkspaceRoot(root,pin);
 };
 const matches=()=>classic.all('project').filter(p=>p&&typeof p.root==='string'&&path.isAbsolute(p.root)&&eq(p.root,root));
 const existing=()=>{const found=matches();ok(found.length<=1,'Hay más de un proyecto vinculado a este espacio; revisa Proyectos.');if(found.length){ok(uuid(found[0].id)&&eq(found[0].root,root),'Proyecto vinculado no verificado.');return found[0];}return null;};
 check();
 const entries=fs.readdirSync(root),initialize=entries.length===0;
 if(!initialize)ok(entries.includes('.git'),'Este espacio ya tiene archivos y no es un repositorio Git. No se modificarán: usa un repositorio con un commit inicial o un espacio vacío.');
 let gitPin=initialize?null:pinWorkspaceRoot(gitDir);
 const ensureGit=()=>{check();ok(gitPin,'Repositorio no verificado.');assertWorkspaceRoot(gitDir,gitPin);};
 const run=async(...args)=>{ensureGit();const result=await git(root,...args);ensureGit();return result;};
 const verify=async()=>{ok(eq(await run('rev-parse','--show-toplevel'),root),'La raíz Git no coincide con el espacio.');ok(/^[0-9a-f]{40,64}$/.test(await run('rev-parse','HEAD')),'El repositorio necesita un commit inicial.');};
 const previous=existing();
 if(previous){ok(!initialize,'El proyecto vinculado ya no tiene repositorio.');await verify();return {status:'linked',workspaceId,projectId:previous.id};}
 const allowed=await confirm({name:meta.name,root,initialize});
 if(allowed!==true)return {status:'cancelled'};
 check();ok(!existing(),'El vínculo ha cambiado; actualiza la sala.');
 if(initialize){
  ok(fs.readdirSync(root).length===0,'El espacio ha cambiado y ya contiene archivos. No se inicializará.');
  await git(root,'init','--template=','-b','main');
  check();gitPin=pinWorkspaceRoot(gitDir);
  ok(eq(await run('rev-parse','--show-toplevel'),root),'La raíz Git no coincide con el espacio.');
  ok(fs.readdirSync(root).every(n=>n==='.git')&&await run('ls-files')==='','El espacio ha cambiado; no se creará el commit inicial.');
  await run('-c','user.name=AgentLazo','-c','user.email=local@invalid','-c','commit.gpgSign=false','commit','--allow-empty','--no-gpg-sign','-m','Iniciar espacio de AgentLazo');
 }
 await verify();check();ok(!existing(),'El vínculo ha cambiado; actualiza la sala.');
 const project=await link(classic,root);ensureGit();
 const saved=existing();ok(saved&&saved.id===project.id,'No se pudo verificar el vínculo del proyecto.');
 return {status:'linked',workspaceId,projectId:saved.id};
}
module.exports={prepareRoomWorkspace};

