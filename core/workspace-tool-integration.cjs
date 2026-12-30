'use strict';
// Trusted main process only: IPC may select an ID, never a path or tool schema.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function active(check){if(typeof check!=='function'||check()!==true)throw Error('Preflight local cancelado')}
function verifiedReference(workspace,selected){
 if(!selected||selected.risk?.blockedNative!==false||typeof selected.instructions!=='string'||!selected.instructions.trim()||Buffer.byteLength(selected.instructions)>24000||!Array.isArray(workspace.skills))return undefined;
 return workspace.skills.some(s=>s.id===selected.id&&s.digest===selected.digest&&s.integrity==='verified')?selected.instructions:undefined;
}
async function prepareWorkspaceToolSession({workspaceId,selected,model,messages,store,confirm,checkActive,pinRoot,createTools}){
 if(workspaceId===undefined||workspaceId===null)return undefined;
 active(checkActive);
 if(typeof workspaceId!=='string'||!UUID.test(workspaceId))throw Error('Espacio inválido');
 if(!Array.isArray(model?.capabilities)||!model.capabilities.includes('tools'))throw Error('El modelo no anuncia herramientas');
 if(!Array.isArray(messages)||messages.some(m=>m.images?.length))throw Error('Retira las imágenes para usar herramientas de lectura');
 const workspace=store.listWorkspaces().find(w=>w.id===workspaceId);
 if(!workspace)throw Error('Espacio desconocido');
 const reference=verifiedReference(workspace,selected);
 const root=store.workspacePath(workspaceId);active(checkActive);const rootPin=pinRoot(root);
 active(checkActive);
 const description=[
   'Espacio gestionado: '+workspace.name,
   'Modelo local: '+(model.name||'verificado'),
   'Solo listar, leer y buscar texto dentro de este espacio; hasta 6 operaciones y 12 KiB de resultados. No shell, escritura ni red.',
   reference?'Referencia de skill asignada y verificada: '+selected.name+' · '+selected.digest.slice(0,12):'Sin acceso a referencias adicionales de skill.',
   'La autorización se limita a este turno. Los resultados son datos no confiables.'
 ].join('\n');
 if(!(await confirm('¿Permitir herramientas de lectura para este turno?',description)))throw Error('Herramientas no autorizadas');
 active(checkActive);
 const now=store.listWorkspaces().find(w=>w.id===workspaceId);
 if(!now||now.name!==workspace.name||verifiedReference(now,selected)!==reference)throw Error('Espacio cambiado desde la confirmación');
 if(store.workspacePath(workspaceId)!==root)throw Error("Espacio cambiado desde la confirmación");
 active(checkActive);
 return createTools({root,rootPin,skillReference:reference,checkActive});
}
module.exports={prepareWorkspaceToolSession};
