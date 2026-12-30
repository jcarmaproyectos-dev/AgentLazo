const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  nativeImage,
  Notification,
  ipcMain,
  dialog,
  shell,
  clipboard,
} = require("electron");
const path = require("node:path"),
  fs = require("node:fs");
const {
  store,
  link,
  git,
  inspect,
  memory,
  context,
  clean,
  checkpoint,
} = require("./core/store.cjs");
const { runner, prompt } = require("./core/runner.cjs");
const {createGroupArtifacts}=require("./core/group-artifacts.cjs");
let groupArtifacts;
const setup = require("./core/setup.cjs");
const {sourceFor}=require("./core/skills-directory.cjs");
const {createFirebaseConnector}=require("./core/firebase-connector.cjs");
const {createClaudeConnector}=require("./core/claude-connector.cjs");
const onboarding = require("./core/onboarding.cjs");
const firstRun = require("./core/first-run.cjs");
let onboardingPending;
const { LocalOllama, resourceRisk, contextRisk, validateOptions, validateMessages } = require("./core/local-ollama.cjs");
const { readSelected, createChatStore } = require("./core/local-chat.cjs");
const {createSkillStore}=require("./core/skills-store.cjs");
const {fetchGithubBundle,fetchGithubTextOnly}=require("./core/skills-github.cjs");
const {askCodex,askAgy}=require("./core/providers.cjs");
const {createGroupCliChatAdapter}=require("./core/group-cli-chat-adapter.cjs");
const {seedBuiltins,composeSelectedSkill,assertPreviewDatabase}=require("./core/skills-integration.cjs");
const {prepareWorkspaceToolSession}=require("./core/workspace-tool-integration.cjs");
const {createAgentBrowser,createBrowserToolSession}=require("./core/agent-browser.cjs");
let skillStore; const skillPreviews=new Map();
const requireSkills=()=>{if(!skillStore)throw Error("Biblioteca de skills no disponible en este perfil de prueba");return skillStore;};
const rememberPreview=p=>{while(skillPreviews.size>=8)skillPreviews.delete(skillPreviews.keys().next().value);skillPreviews.set(p.previewId,{p,until:Date.now()+300000});return p;};
const localOllama = new LocalOllama();
let agentBrowser;
let cachedLocal = { models: [], status: "unknown", observedAt: null };
function rememberLocal(models, status) {
  cachedLocal = {
    models: Array.isArray(models)
      ? models.filter(m => m && typeof m.name === "string").map(m => ({ name: m.name, size: m.size, digest: m.digest }))
      : [],
    status,
    observedAt: Date.now(),
  };
  return cachedLocal;
}
async function readLocalModels() {
  try {
    const list = await localOllama.list();
    rememberLocal(list, "available");
    return { models: list, status: "available" };
  } catch {
    rememberLocal([], "unavailable");
    return { models: [], status: "unavailable" };
  }
}
let localEpoch=0,localPreflight=false,groupEpoch=0,cliEpoch=0,groupsStore,groupsCoordinator,cliHandoff,groupCliActions;
function stopLocal(){localEpoch++;groupEpoch++;cliEpoch++;try{browserEpoch++;browserArchivePreviews.clear();Promise.resolve(browserManager?.stopAll()).catch(()=>{});Promise.resolve(agentBrowser?.stop()).catch(()=>{})}catch{};try{r?.revokeTeamConsent()}catch{};try{cliHandoff?.stop()}catch{};try{if(groupsCoordinator?.isActive())Promise.resolve(groupsCoordinator.cancelTurn()).catch(()=>{})}catch{};localOllama.stop();}
let localChat;
const localExports = new Map();
const { providers } = require("./core/providers.cjs");
let win,
  tray,
  s,
  r,
  quitting = false;
const ask = async (message, detail) =>
  (
    await dialog.showMessageBox(win, {
      type: "warning",
      message,
      detail,
      buttons: ["Volver", "Autorizar"],
      defaultId: 0,
      cancelId: 0,
    })
  ).response === 1;
const firebaseConnector=createFirebaseConnector({confirm:ask});
const claudeConnectionIdle=()=>!quitting&&!browserPreflight&&!browserManager?.isActive()&&!nativeTeamConsent&&!localPreflight&&!localOllama.current&&!localOllama.starting&&!r?.live?.size&&!busy.size&&legacyOps.size<=1&&!groupsCoordinator?.isActive()&&!cliHandoff?.isActive();
const claudeConnector=createClaudeConnector({confirm:async(message,detail)=>{const epoch=cliEpoch;return claudeConnectionIdle()&&await ask(message,detail)&&epoch===cliEpoch&&claudeConnectionIdle();}});
function snapshot() {
  const rank = s.rank(),
    tasks = s.all("task"),
    projects = s.all("project");
  return {
    projects: projects.map((p) => ({
      ...p,
      connection: p.mcp ? s.get("connection", p.id) : null,
    })),
    tasks,
    rank,
    cachedCli: cachedCli(rank),
    cachedLocal,
    config: s.settings(),
    firstRunRequired: firstRun.firstRunRequired(s),
    history: s.history(),
    revision:
      s.db.prepare("select max(seq) as seq from history").get().seq || 0,
    requests: s.all("request").filter((a) => !a.closed),
    dir: s.dir,
    providers: Object.keys(providers).map((id) => {
      const row = { id, capabilities: providers[id].capabilities,
        ...s.get("provider", id), ...rank.find((x) => x.agent === id) };
      return { ...row, connectionState: onboarding.classifyCli(row) };
    }),
  };
}
const { report, trayLine } = require("./core/reports.cjs");
function navigate(page) {
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  win.webContents.send("navigate", page);
}
function menu() {
  if(!tray)return;
  const d = snapshot();
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Abrir panel", click: () => navigate(0) },
      { type: "separator" },
      ...d.providers.map((p) => ({
        label: trayLine(p),
        click: () => navigate(5),
      })),
      { type: "separator" },
      { label: "Ver historial", click: () => navigate(4) },
      ...(r.live.size
        ? [
            {
              label: "Detener ejecuciones (" + r.live.size + ")",
              click: () => {stopLocal();r.stopAll();},
            },
          ]
        : []),
      { label: "Detener navegador y agentes", click: () => {stopLocal();r.stopAll();} },
      { label: "Salir", click: () => app.quit() },
    ]),
  );
}
const busy = new Set();
const legacyOps = new Set();
let nativeTeamConsent=null;
let browserRuntime,browserManager,browserPreflight=false,browserEpoch=0;
const browserPlatformSupported=process.platform==="win32"&&process.arch==="x64";
// The MCP fixture driver is mock-tested only. Enable real launch only after OS process-tree containment is verified.
const BROWSER_FIXTURE_ENABLED=false;
let browserQuitTimer=null;
const browserArchivePreviews=new Map();
function browserExternalAvailable(ignoreSetup=false){
 return !!(!quitting&&browserPlatformSupported&&!legacyOps.size&&!nativeTeamConsent&&(ignoreSetup||!browserPreflight)&&!localPreflight&&!localOllama.current&&!localOllama.starting&&!groupsCoordinator?.isActive()&&!cliHandoff?.isActive()&&!busy.size&&r&&!r.teamHasWork()&&!r.live.size&&!s.all("task").some(q=>q.approved));
}
function browserIdleAvailable(){return browserExternalAvailable()&&!browserManager?.isActive();}
function ensureBrowser(){if(!browserPlatformSupported||!browserRuntime||!browserManager)throw Error("Obscura no disponible en este perfil");return browserManager;}
function browserPublicStatus(){
 const {OBSCURA_RELEASE}=require("./core/obscura-runtime.cjs");
 const platformSupported=browserPlatformSupported;const available=platformSupported&&browserIdleAvailable();const base=browserManager?{...browserManager.status(),available,fixtureAvailable:available&&BROWSER_FIXTURE_ENABLED,platformSupported}:{runtime:{state:"invalid",release:OBSCURA_RELEASE},session:null,available:false,fixtureAvailable:false,platformSupported};
 return {...base,agentBrowser:agentBrowser?agentBrowser.status():null};
}
function browserScope(raw){
 const snapshot=requireGroups().readRoom(raw.roomId),room=snapshot.room,agent=requireGroups().listAgents().find(a=>a.id===raw.agentId&&a.enabled&&room.participantIds.includes(a.id));
 if(room.id!==raw.roomId||!agent)throw Error("Perfil de navegador no verificado");
 return {roomId:room.id,workspaceId:room.workspaceId,roomRevision:room.revision,agentId:agent.id,agentRevision:agent.revision,agentLabel:agent.label,engine:agent.engine};
}
const {resolveHybridLane,matchHybridDraft,matchHybridTask}=require("./core/hybrid-main-scope.cjs");
function hybridLane(){
 try{
  const coordinator=groupsCoordinator?.activeHybridScope?.()??{state:groupsCoordinator?.isActive()?"unknown":"none",scope:null};
  return resolveHybridLane({coordinator,job:localOllama.current,starting:localOllama.starting,projects:s?.all("project")??[]});
 }catch{return {state:"unknown",scope:null};}
}
function hybridMatchesTask(id,lane=hybridLane()){
 try{const task=s.task(id),receipt=s.get("groupHandoff",task.groupOrigin.key),project=s.get("project",task.project);return matchHybridTask(lane,task,receipt,project);}catch{return false;}
}
function teamExternalBusy(id){
 if(quitting||browserPreflight||browserManager?.isActive()||legacyOps.size||localPreflight||cliHandoff?.isActive())return true;
 const localBusy=!!(localOllama.current||localOllama.starting||groupsCoordinator?.isActive());
 if(!localBusy)return false;
 return !id||!hybridMatchesTask(id);
}
function hybridDraftAvailable(candidate,lane=hybridLane()){
 try{
  if(quitting||browserPreflight||browserManager?.isActive()||nativeTeamConsent||legacyOps.size||localPreflight||busy.size||!r||r.live.size||r.teamHasWork()||s.all("task").some(q=>q.approved))return false;
  const policy=r.teamState(),ram=require("node:os").freemem();
  return policy.mode==="parallel"&&policy.limit>=2&&policy.active===0&&policy.reserved===0&&ram>=10*2**30&&matchHybridDraft(lane,candidate);
 }catch{return false;}
}
function storedTeamTask(t){
 return !!t&&(Object.hasOwn(t,"groupOrigin")||Object.hasOwn(t,"groupSkillRef")||Object.hasOwn(t,"groupCliConfig")||s.all("groupHandoff").some(h=>h.taskId===t.id));
}
function legacyExclusive(op,x){
 if(op==="run"){try{return !storedTeamTask(s.task(x.id));}catch{return true;}}
 return ["localStart","localUnload","refresh","newRepo","link","request","config","prepare","reply","handoff","checkpoint","complete","integrate","mcp","open","diff","inspect","login","connect","skillsAssign","skillsCreateWorkspace","skillsPreviewGitHub","skillsPreviewGitHubTextOnly","skillsPreviewLocal","skillsInstall","localAttach","memo","firebaseSession","firebaseVerify","claudeSession"].includes(op);
}
function teamPolicyRead(){
 const state=r.teamState();
 const lane=hybridLane(),q=lane.scope,candidate=q?{roomId:q.roomId,turnId:q.turnId,agentId:q.cliAgentId,workspaceId:q.workspaceId,projectId:q.projectId,root:q.root}:null;
 const hybridTarget=candidate&&hybridDraftAvailable(candidate,lane)?{roomId:candidate.roomId,turnId:candidate.turnId,agentId:candidate.agentId}:null;
 return {...state,reserved:nativeTeamConsent?1:state.reserved,canChange:state.canChange&&!nativeTeamConsent&&!teamExternalBusy("")&&!r.live.size&&!busy.size&&!s.all("task").some(q=>q.approved),hybridTarget};
}
function baseAvailable(){return !quitting&&!browserPreflight&&!browserManager?.isActive()&&!nativeTeamConsent&&!legacyOps.size&&!localPreflight&&!localOllama.current&&!localOllama.starting&&(!r||!r.teamHasWork()&&r.live.size===0)&&busy.size===0;}
function groupAvailable(){return baseAvailable()&&!cliHandoff?.isActive()}
function handoffAvailable(candidate){return baseAvailable()&&!groupsCoordinator?.isActive()||hybridDraftAvailable(candidate)}
function requireGroups(){if(!groupsStore||!groupsCoordinator)throw Error("Sala de equipo no disponible en este perfil");return groupsStore;}
function argsOnly(x,keys){if(!x||typeof x!=="object"||Array.isArray(x)||Object.keys(x).some(k=>!keys.includes(k)))throw Error("Solicitud de equipo inválida")}
function cachedCli(rank=s.rank()){
 return ["codex","agy"].map(engine=>{
  const p=s.get("provider",engine),v=rank.find(r=>r.agent===engine),fresh=!!v&&!v.stale&&Number.isFinite(v.remaining)&&v.remaining>=0&&v.remaining<=100;
  const models=Array.isArray(p?.models)?p.models.filter(m=>typeof m==="string"&&m.length>0&&m.length<=180&&!/[\x00-\x1f\x7f]/.test(m)).slice(0,100):[];
  return {engine,models,quota:fresh?v.remaining:null,observedAt:fresh&&Number.isFinite(p?.at)?p.at:null,status:fresh?"cached":"unknown"};
 });
}
function cliCapabilityFor(engine,model){
 const {readCliCapability}=require("./core/cli-profile-settings.cjs");
 const age=Number(s.settings().minutes)*120000;
 if(!Number.isFinite(age)||age<=0)return null;
 return readCliCapability(s.get("provider",engine),engine,model,Date.now(),age);
}
function verifyGroupCliConfig(config){
 const {verifyCliConfig}=require("./core/cli-profile-settings.cjs");
 const age=Number(s.settings().minutes)*120000;
 if(!Number.isFinite(age)||age<=0||verifyCliConfig(config,s.get("provider",config?.engine),Date.now(),age)!==true)throw Error("Razonamiento CLI no verificado; actualiza el catálogo");
 return true;
}
async function groupModelInput(a){
 if(a?.engine==="ollama"){if(Object.hasOwn(a,"cliConfig"))throw Error("Razonamiento CLI no disponible en Ollama");if(typeof a.model!=="string")throw Error("Elige un modelo local instalado");const actual=await localOllama.inspect(a.model);if(Object.hasOwn(a,"localConfig")){const {verifyLocalConfig}=require("./core/group-local-settings.cjs");if(verifyLocalConfig(a.localConfig,actual)!==true)throw Error("Parámetros de perfil local sin verificar");}}
 else if(a?.engine==="codex"||a?.engine==="agy"){if(Object.hasOwn(a,"localConfig"))throw Error("Parámetros locales no disponibles para CLI");if(a.model!==null&&a.model!==undefined&&!cachedCli().find(p=>p.engine===a.engine)?.models.includes(a.model))throw Error("Modelo CLI no verificado");if(Object.hasOwn(a,"cliConfig"))verifyGroupCliConfig(a.cliConfig)}
}
function requireGroupCliActions(){if(!groupCliActions)throw Error("Acciones CLI de equipo no disponibles");return groupCliActions;}
function requireHandoff(){if(!cliHandoff)throw Error("Traspaso de equipo no disponible");return cliHandoff;}
function requireArtifacts(){
 if(!groupArtifacts)groupArtifacts=createGroupArtifacts({classic:s,groups:requireGroups(),handoff:requireHandoff(),git,busy:id=>!!(busy.has(id)||r?.live?.has(id))});
 return groupArtifacts;
}
function handoffProjection(roomId,turns){
 let links;try{links=requireHandoff().listForRoom(roomId)}catch{return turns.map(t=>({...t,targets:t.targets.map(x=>x.engine!=="ollama"&&x.state==="cli_pending"?{...x,handoff:{phase:"unknown",statusLabel:"Vínculo no verificable",taskId:null,engine:x.engine,model:x.model,sent:null}}:x)}))}
 return turns.map(t=>({...t,targets:t.targets.map(x=>{const h=links.find(z=>z.turnId===t.id&&z.agentId===x.agentId);return h?{...x,handoff:h}:x})}));
}
function groupTaskDeps(){
 const {pinWorkspaceRoot,assertWorkspaceRoot}=require("./core/local-tools.cjs");
 return {classic:s,groups:requireGroups(),workspaces:requireSkills(),pinRoot:pinWorkspaceRoot,assertRoot:assertWorkspaceRoot,clean};
}
function roomMutationBlocked(roomId){
 if(browserPreflight||browserManager?.isActive()||nativeTeamConsent||r?.teamHasWork()||r?.teamHasLocalWork?.()||groupsCoordinator?.isActive()||groupsCoordinator?.hasPendingPreviews?.()||cliHandoff?.isActive()||cliHandoff?.hasPendingPreviews?.()||localOllama.current||localOllama.starting)return true;
 if(roomId){
  try{
   const links=s.all("groupHandoff").filter(h=>h.roomId===roomId);
   for(const h of links){const t=s.get("task",h.taskId);if(t&&["En curso","Preparando","En cola"].includes(t.status))return true;}
  }catch{return true;}
 }
 return false;
}
async function groupHandle(op,x){
 const g=requireGroups();
 if(roomMutationBlocked(x?.id)&&["groupsAgentCreate","groupsAgentUpdate","groupsRoomCreate","groupsRoomUpdate","groupsRoomDelete"].includes(op))throw Error("Espera a que termine el trabajo o la autorización pendiente antes de modificar perfiles o salas");
 switch(op){
 case "groupsTeamPolicy":argsOnly(x,[]);return teamPolicyRead();
 case "groupsTeamPolicySet":{
  argsOnly(x,["mode","expectedRevision"]);const prior=teamPolicyRead();
  if(!["serial","parallel"].includes(x.mode)||!Number.isSafeInteger(x.expectedRevision)||x.expectedRevision!==prior.revision||!prior.canChange)throw Error("El modo de equipo ha cambiado o hay trabajos pendientes; revisa de nuevo");
  if(x.mode!==prior.mode){if(!Number.isSafeInteger(prior.revision+1))throw Error("Revisión no válida");s.set("config","team-execution",{mode:x.mode,revision:prior.revision+1});}
  return teamPolicyRead();
 }
  case "groupsAgentsList":argsOnly(x,[]);return g.listAgents();
  case "groupsAgentCreate":{argsOnly(x,["alias","label","color","engine","model","role","enabled","localConfig","cliConfig"]);const input={...x};if(input.localConfig===null)delete input.localConfig;if(input.cliConfig===null)delete input.cliConfig;await groupModelInput(input);if(roomMutationBlocked())throw Error("Espera a que termine el trabajo de equipo antes de cambiar perfiles.");return g.createAgent(input,{createDirect:true});}
  case "groupsAgentUpdate":{
   argsOnly(x,["id","expectedRevision","patch"]);
   const prior=g.listAgents().find(a=>a.id===x.id);if(!prior)throw Error("Perfil desconocido");
   argsOnly(x.patch,["alias","label","color","engine","model","role","enabled","localConfig","cliConfig"]);const prospective={...prior,...x.patch};if(prospective.localConfig===null)delete prospective.localConfig;if(prospective.cliConfig===null)delete prospective.cliConfig;await groupModelInput(prospective);if(roomMutationBlocked())throw Error("Espera a que termine el trabajo de equipo antes de cambiar perfiles.");
   return g.updateAgent(x.id,x.expectedRevision,x.patch);
  }
  case "groupsRoomsList":argsOnly(x,[]);return g.listRooms();
  case "groupsRoomCreate":argsOnly(x,["title","workspaceId","participantIds"]);return g.createRoom(x);
  case "groupsDirectOpen":argsOnly(x,["agentId"]);return g.ensureDirectRoom(x.agentId);
  case "groupsRoomUpdate":{
   argsOnly(x,["id","expectedRevision","patch"]);
   argsOnly(x.patch,["title","participantIds","workspaceId","archived"]);
   return g.updateRoom(x.id,x.expectedRevision,x.patch);
  }
  case "groupsRoomDelete":{
   argsOnly(x,["id","expectedRevision"]);
   const snap=g.readRoom(x.id);
   if(snap.room.kind==="direct")throw Error("Los chats individuales no se eliminan; puedes archivarlos.");
   if(!(await ask("¿Eliminar definitivamente este grupo?","Grupo: "+snap.room.title+"\nSe eliminará únicamente esta conversación grupal y su historial. No se borrarán perfiles, espacios de trabajo, archivos de proyecto ni otros chats.")))return false;
   if(roomMutationBlocked(x.id))throw Error("La sala tiene actividad o autorización pendiente; no se eliminó.");
   return g.deleteRoom(x.id,x.expectedRevision);
  }
  case "groupsRoomRead":{argsOnly(x,["id"]);const room=g.readRoom(x.id);return {...room,turns:handoffProjection(room.room.id,room.turns),cachedCli:cachedCli()};}
  case "groupsWorkspaceLink":{
   argsOnly(x,["roomId","expectedRevision"]);
   if(roomMutationBlocked(x.roomId)||legacyOps.size||busy.size||r?.live?.size||localPreflight||quitting||s.all("task").some(q=>q.approved))throw Error("Espera a que termine el trabajo antes de vincular el espacio.");
   const lease=Symbol("workspace-link"),epoch=cliEpoch;
   nativeTeamConsent=lease;legacyOps.add(lease);
   const active=()=>nativeTeamConsent===lease&&legacyOps.size===1&&legacyOps.has(lease)&&epoch===cliEpoch&&!quitting&&!browserPreflight&&!browserManager?.isActive()&&!localPreflight&&!localOllama.current&&!localOllama.starting&&!busy.size&&!r?.live?.size&&!r?.teamHasWork()&&!groupsCoordinator?.isActive()&&!cliHandoff?.isActive()&&!s.all("task").some(q=>q.approved);
   try{return await require("./core/room-workspace-link.cjs").prepareRoomWorkspace({groups:g,workspaces:requireSkills(),classic:s,git,link,clean,active,confirm:q=>ask("¿Vincular este espacio de trabajo?",[q.name,q.root,q.initialize?"Se creará un repositorio Git local vacío y su primer commit, sin añadir archivos.":"Se vinculará el repositorio Git existente sin modificar su contenido.","Solo se prepara el espacio; no se enviarán tareas, no se conceden permisos a agentes, ni se contactará con proveedores."].join("\n"))},x);}
   finally{legacyOps.delete(lease);if(nativeTeamConsent===lease)nativeTeamConsent=null;}
  }

  case "groupsArtifactsList":argsOnly(x,["roomId"]);return requireArtifacts().list(x.roomId);
  case "groupsArtifactPreview":argsOnly(x,["roomId","id"]);return requireArtifacts().preview(x.roomId,x.id);
  case "groupsArtifactSave":{
    argsOnly(x,["roomId","id"]);const api=requireArtifacts(),initial=api.read(x.roomId,x.id);
    const result=await dialog.showSaveDialog(win,{title:"Guardar entregable",defaultPath:initial.meta.name});
    if(result.canceled||!result.filePath)return {saved:false};
    const current=api.read(x.roomId,x.id);
    fs.writeFileSync(result.filePath,current.bytes,{flag:"wx",mode:0o600});
    return {saved:true};
  }
  case "groupsArtifactOpen":{
    argsOnly(x,["roomId","id"]);const api=requireArtifacts(),initial=api.read(x.roomId,x.id);
    const answer=await dialog.showMessageBox(win,{type:"question",title:"Abrir entregable",message:"¿Abrir "+initial.meta.name+"?",detail:"El archivo fue generado en una tarea de IA. Se abrirá una copia local con la aplicación del sistema; revisa su contenido antes de permitir acciones externas.",buttons:["Cancelar","Abrir"],defaultId:0,cancelId:0});
    if(answer.response!==1)return {opened:false};
    const current=api.read(x.roomId,x.id);
    const root=ensureCanonicalDirectory(path.join(app.getPath("userData"),"group-artifact-open"));
    const {pinWorkspaceRoot,assertWorkspaceRoot}=require("./core/local-tools.cjs"),pin=pinWorkspaceRoot(root);
    const dir=fs.mkdtempSync(path.join(root,"open-"));assertWorkspaceRoot(root,pin);
    const dest=path.join(dir,current.meta.name);fs.writeFileSync(dest,current.bytes,{flag:"wx",mode:0o600});
    assertWorkspaceRoot(root,pin);
    const error=await shell.openPath(dest);if(error)throw Error("No se pudo abrir el archivo con la aplicación del sistema.");
    return {opened:true};
  }
  case "groupsQuickSetup": {
    argsOnly(x, []);
    const gs = requireGroups();
    if (cachedLocal.status === "unknown" || !cachedLocal.models.length) {
      await readLocalModels();
    }
    const existing = gs.listAgents();
    const usedAliases = new Set(existing.map((a) => a.alias));
    const uniqueAlias = (base) => {
      let alias = base, n = 2;
      while (usedAliases.has(alias)) alias = base + n++;
      usedAliases.add(alias);
      return alias;
    };
    const cli = cachedCli();
    const created = [];
    const addIfMissing = (engine, label, baseAlias, model, color, role) => {
      if (existing.some((a) => a.engine === engine)) return;
      const agent = gs.createAgent(
        { label, alias: uniqueAlias(baseAlias), engine, model, color, role, enabled: true },
        { createDirect: true },
      );
      created.push(agent);
      existing.push(agent);
    };
    try {
      if (onboarding.detectCommand("codex")) {
        const m = cli.find((c) => c.engine === "codex")?.models?.[0] || null;
        addIfMissing("codex", "Codex", "codex", m, "#407bff", "Asistente de código y tareas");
      }
    } catch {}
    try {
      if (onboarding.detectCommand("agy")) {
        const m = cli.find((c) => c.engine === "agy")?.models?.[0] || null;
        addIfMissing("agy", "Antigravity", "agy", m, "#956dff", "Asistente general y arquitectura");
      }
    } catch {}
    if (cachedLocal.models.length > 0) {
      const firstLocal = cachedLocal.models[0].name;
      addIfMissing("ollama", firstLocal, "local", firstLocal, "#00b4b5", "Modelo local privado");
    }
    gs.ensureDirectRoomsForAll();
    const rooms = gs.listRooms().filter((r) => r.kind === "direct" && !r.archivedAt);
    return { created: created.length, firstRoomId: rooms[0]?.id || null };
  }
  case "groupsCatalog": {
    argsOnly(x,[]);
    const local=await readLocalModels();
    return {local:local.models,localStatus:local.status,cli:cachedCli()};
  }
 case "groupsCliModelInfo":{argsOnly(x,["engine","model"]);if(!["codex","agy"].includes(x.engine)||typeof x.model!=="string"||x.model.length>160)throw Error("Modelo CLI no válido");return cliCapabilityFor(x.engine,x.model); }
 case "groupsLocalModelInfo":{argsOnly(x,["model"]);if(typeof x.model!=="string"||x.model.length>160)throw Error("Modelo local no válido");if(localOllama.current||localOllama.starting||groupsCoordinator?.isActive())throw Error("Espera a que termine el turno local");const m=await localOllama.inspect(x.model);return {name:m.name,digest:m.digest,size:m.size,capabilities:m.capabilities,thinkingValues:m.thinkingValues};}
  case "groupsTurnPreview":argsOnly(x,["roomId","text","expectedRoomRevision","skillId","toolAgentId"]);return groupsCoordinator.previewTurn(x);
  case "groupsTurnConfirm":argsOnly(x,["previewId","digest"]);return (await groupsCoordinator.confirmTurn(x)).turn;
  case "groupsPreviewCancel":argsOnly(x,["previewId"]);return groupsCoordinator.cancelPreview(x.previewId);
  case "groupsTurnPoll":{argsOnly(x,["id"]);const turn=await groupsCoordinator.poll(x.id);return handoffProjection(turn.roomId,[turn])[0];}
  case "groupsTurnCancel":{
   argsOnly(x,["id"]);if(groupsCoordinator.ownsActiveTurn(x.id)){groupEpoch++;localOllama.stop();}
   return groupsCoordinator.cancelTurn(x.id);
  }
  case "groupsHandoffPreview":argsOnly(x,["roomId","turnId","agentId","skillId"]);return requireHandoff().preview(x);
  case "groupsHandoffConfirm":argsOnly(x,["previewId","digest"]);return requireHandoff().confirm(x);
  case "groupsHandoffCancel":argsOnly(x,["previewId"]);return requireHandoff().cancel(x.previewId);
  case "groupsHandoffExecute":argsOnly(x,["roomId","turnId","agentId","taskId"]);return requireGroupCliActions().execute(x);
  case "groupsHandoffStop":argsOnly(x,["roomId","turnId","agentId","taskId"]);return requireGroupCliActions().stop(x);
  default:throw Error("Operación de equipo no disponible");
 }
}
async function handle(op, x = {}, tracked = false) {
  if (!x || typeof x !== "object" || Array.isArray(x)) x = {};
  if(!tracked&&legacyExclusive(op,x)){
    if(browserPreflight||browserManager?.isActive()||nativeTeamConsent||r?.teamHasWork()||groupsCoordinator?.isActive()||cliHandoff?.isActive())throw Error("Hay una autorización o ejecución de equipo en curso; espera o detén ese trabajo.");
    const lease=Symbol(op);legacyOps.add(lease);
    try{return await handle(op,x,true)}finally{legacyOps.delete(lease)}
  }
  if(typeof op==="string"&&op.startsWith("groups"))return groupHandle(op,x);
  if((groupsCoordinator?.isActive()||cliHandoff?.isActive())&&["localStart","localUnload","refresh","run","reply","prepare","request","handoff","integrate"].includes(op)&&!(op==="run"&&!cliHandoff?.isActive()&&hybridLane().state==="eligible"&&hybridMatchesTask(x.id)))throw Error("La sala de equipo tiene un turno en curso; detenlo o espera.");
  if (op === "claudeDetect") { argsOnly(x,[]); return claudeConnector.detect(); }
  if (op === "claudeSession") { argsOnly(x,[]); if(!claudeConnectionIdle())return {status:"unknown",quota:"unknown",executionEnabled:false}; return claudeConnector.session(); }
  if (op === "firebaseDetect") { argsOnly(x,[]); return firebaseConnector.detect(); }
  if (op === "firebaseCopyLogin") { argsOnly(x,[]); clipboard.writeText("firebase login"); return true; }
  if (op === "firebaseSession") { argsOnly(x,[]); return firebaseConnector.session(); }
  if (op === "firebaseVerify") { argsOnly(x,[]); return firebaseConnector.verify(); }
  if (op === "skillsCatalogSource") { argsOnly(x,["id"]); await shell.openExternal(sourceFor(x.id)); return true; }
  if (op === "skillsList") return requireSkills().list();
  if (op === "skillsPreviewLocal") {
    const result=await dialog.showOpenDialog(win,{title:"Selecciona una carpeta que contenga SKILL.md",properties:["openDirectory"]});
    if(result.canceled)return null;
    return rememberPreview(await requireSkills().previewLocal(path.resolve(result.filePaths[0])));
  }
  if (op === "skillsPreviewGitHub") {
    requireSkills(); const bundle=await fetchGithubBundle(x.url);
    return rememberPreview(await requireSkills().previewBundle(bundle));
  }
  if (op === "skillsPreviewGitHubTextOnly") {
    argsOnly(x,["url"]);
    requireSkills(); const bundle=await fetchGithubTextOnly(x.url);
    const preview=await requireSkills().previewBundle({source:bundle.source,files:bundle.files});
    return rememberPreview({...preview,skipped:bundle.skipped||[]});
  }
  if (op === "skillsInstall") {
    const entry=skillPreviews.get(x.previewId);
    if(!entry||entry.until<=Date.now()||entry.p.digest!==x.digest)throw Error("Previsualización caducada o hash no coincidente");
    const p=entry.p; const source=p.source.kind==="github"?p.source.url:p.source.kind;
    if(!(await ask("¿Instalar esta skill en AgentLazo?",[p.name,source,p.source.commit||"Origen local",p.digest,"Licencia: "+(p.license||"no declarada"),p.risk.blockedNative?"Se guardará inerte; no se asignará a CLI.":"Sólo documentación. No se ejecutará ni se activará automáticamente.",p.files.length+" archivo(s)"].join("\n"))))return false;
    skillPreviews.delete(x.previewId);
    return requireSkills().install(x.previewId,x.digest);
  }
  if (op === "skillsRead") return requireSkills().read(x.id);
  if (op === "skillsWorkspaces") return requireSkills().listWorkspaces();
  if (op === "skillsCreateWorkspace") return requireSkills().createWorkspace(x.name);
  if (op === "skillsAssign") {
    const skill=requireSkills().read(x.skillId);
    const workspace=requireSkills().listWorkspaces().find(w=>w.id===x.workspaceId);
    if(!workspace)throw Error("Espacio desconocido");
    if(skill.risk.blockedNative)throw Error("No se puede activar en un workspace: contiene scripts, permisos u otros elementos no documentales");
    if(!(await ask("¿Asignar esta skill al espacio de trabajo?",[workspace.name,skill.name,skill.digest,"Se copiarán únicamente los archivos de documentación aprobados a .agents/skills dentro de este espacio gestionado. No se configurará ni ejecutará Codex o Antigravity."].join("\n"))))return false;
    return requireSkills().assign(x.workspaceId,x.skillId);
  }
  if (op === "skillsOpenWorkspace") {
    const result=await shell.openPath(requireSkills().workspacePath(x.workspaceId));
    if(result)throw Error("No se pudo abrir la carpeta del espacio");return true;
  }
  if (op === "connect" || op === "login" || op === "mcp")
    throw Error("AgentLazo preview: para proteger la instalación y las sesiones actuales, no se registran MCP ni se cambian credenciales globales desde esta copia.");

  if (op === "onboardingStatus") {
    argsOnly(x, []);
    if (!onboardingPending) {
      const trackedLocal = {
        status: () => localOllama.status(),
        list: async () => {
          const list = await localOllama.list();
          rememberLocal(list, "available");
          return list;
        },
      };
      onboardingPending = onboarding.discover({ local: trackedLocal }).then((res) => {
        if (res?.ollama?.service === "unavailable") rememberLocal([], "unavailable");
        return res;
      }).finally(() => { onboardingPending = undefined; });
    }
    return onboardingPending;
  }
  if (op === "onboardingCopy") {
    argsOnly(x, ["id"]);
    clipboard.writeText(onboarding.connectionCopy(x.id));
    return true;
  }
  if (op === "localList") {
    try {
      const list = await localOllama.list();
      rememberLocal(list, "available");
      return list;
    } catch (err) {
      rememberLocal([], "unavailable");
      throw err;
    }
  }
  if (op === "localInspect") return localOllama.inspect(x.model);
  if (op === "browserStatus"){argsOnly(x,[]);return browserPublicStatus();}
  if (op === "agentBrowserValidateLab"){argsOnly(x,[]);if(!agentBrowser)throw Error("Navegador no disponible");return agentBrowser.runLabValidation();}
  if (op === "agentBrowserStart"){
    argsOnly(x,["mode","agentId"]);
    if(!agentBrowser)throw Error("Navegador no disponible");
    const mode=x.mode==="lab"?"lab":"public";
    let agent={id:"manual",label:"Control manual",alias:"",engine:"manual"};
    if(typeof x.agentId==="string"&&x.agentId){
      const found=groupsStore?.listAgents().find(a=>a.id===x.agentId&&a.enabled);
      if(found)agent={id:found.id,label:found.label,alias:found.alias,engine:found.engine};
    }
    if(mode==="public"){
      if(!(await ask("¿Iniciar navegador aislado para "+agent.label+"?","Se abrirá Chromium en un perfil temporal vacío (sin cookies, cuentas ni archivos personales del usuario). Bloquea red local/privada y no evade CAPTCHA.")))return false;
    }
    return agentBrowser.start({mode,agent});
  }
  if (op === "agentBrowserAction"){
    argsOnly(x,["action","url","query","selector","text","direction"]);
    if(!agentBrowser)throw Error("Navegador no disponible");
    switch(x.action){
      case "navigate": return agentBrowser.navigate({url:x.url});
      case "search": return agentBrowser.search({query:x.query});
      case "read": return agentBrowser.read();
      case "click": return agentBrowser.click({selector:x.selector});
      case "type": return agentBrowser.type({selector:x.selector,text:x.text});
      case "scroll": return agentBrowser.scroll({direction:x.direction});
      case "back": return agentBrowser.back();
      default: throw Error("Acción de navegador no admitida");
    }
  }
  if (op === "agentBrowserStop"){argsOnly(x,[]);if(!agentBrowser)throw Error("Navegador no disponible");return agentBrowser.stop();}
  if (op === "browserPreviewArchive"){
    argsOnly(x,[]);ensureBrowser();if(!browserIdleAvailable())throw Error("Hay otro trabajo activo; espera antes de preparar Obscura");
    const epoch=browserEpoch;browserPreflight=true;
    try{
      const picked=await dialog.showOpenDialog(win,{title:"Seleccionar ZIP oficial Obscura v0.3.0",properties:["openFile"],filters:[{name:"Archivo ZIP",extensions:["zip"]}]});
      if(picked.canceled||epoch!==browserEpoch)return null;
      if(!browserExternalAvailable(true)||picked.filePaths.length!==1)throw Error("No se pudo verificar el alcance de la preparación");
      const preview=await browserRuntime.previewArchive(path.resolve(picked.filePaths[0]));
      if(epoch!==browserEpoch||!browserExternalAvailable(true))return null;
      for(const [id,p] of browserArchivePreviews)if(p.expiresAt<=Date.now())browserArchivePreviews.delete(id);
      while(browserArchivePreviews.size>=8)browserArchivePreviews.delete(browserArchivePreviews.keys().next().value);
      browserArchivePreviews.set(preview.previewId,preview);return preview;
    }finally{browserPreflight=false;}
  }
  if(op==="browserInstallArchive"){
    argsOnly(x,["previewId","digest"]);ensureBrowser();
    const p=browserArchivePreviews.get(x.previewId);browserArchivePreviews.delete(x.previewId);
    if(!p||p.digest!==x.digest||p.expiresAt<=Date.now()||!browserIdleAvailable())throw Error("Previsualización de Obscura caducada o no verificada");
    const epoch=browserEpoch;browserPreflight=true;
    try{
      if(!(await ask("¿Preparar la copia local de Obscura?",p.release.archiveName+"\nVersión: "+p.release.version+"\nSHA-256 ZIP: "+p.release.sha256+"\nHuella de revisión: "+p.digest+"\n"+p.size+" bytes\nSolo se extraerá este ZIP oficial verificado dentro del perfil privado de AgentLazo. No se ejecutará el navegador, no se instalará globalmente, no se registrará MCP ni se contactará con una nube.")))return false;
      if(epoch!==browserEpoch||!browserExternalAvailable(true))throw Error("Preparación revocada");
      await browserRuntime.install(x.previewId,x.digest);
    }finally{browserPreflight=false;}
    return browserPublicStatus();
  }
  if(op==="browserRunFixture"){
    argsOnly(x,["roomId","agentId"]);if(!BROWSER_FIXTURE_ENABLED)throw Error("La ejecución real de Obscura espera la validación del aislamiento del proceso.");if(!browserIdleAvailable())throw Error("Hay otro trabajo activo; espera antes del laboratorio");return ensureBrowser().runFixture(x);
  }
  if(op==="browserPoll"){argsOnly(x,["id"]);return ensureBrowser().poll(x);}
  if(op==="browserStop"){argsOnly(x,["id"]);return ensureBrowser().cancel(x);}
  if (op === "localStatus") {
    const st = await localOllama.status();
    if (!st.connected) rememberLocal([], "unavailable");
    return st;
  }
  if (op === "localStart") {
    if(localPreflight||localOllama.current||localOllama.starting)throw Error("Ya hay una generación o autorización en curso");
    localPreflight=true;
    const epoch=localEpoch,checkActive=()=>epoch===localEpoch&&!!win&&!win.isDestroyed();
    const guard=()=>{if(!checkActive())throw Error("Preflight local cancelado")};
    try {
      guard();
      const {skillId,workspaceId,useBrowser,...request}=x;
      if(skillId!==undefined&&skillId!==null&&typeof skillId!=="string")throw Error("Selección de skill no válida");
      if(useBrowser!==undefined&&typeof useBrowser!=="boolean")throw Error("Selección de navegador no válida");
      if(useBrowser&&workspaceId)throw Error("Elige lectura del espacio o navegador web, no ambos a la vez.");
      if(Object.keys(request).some(k=>!["model","messages","options"].includes(k)))throw Error("Solicitud local no válida");
      const selected=skillId?await requireSkills().read(skillId):null;guard();
      const enriched=composeSelectedSkill(request.messages,selected);
      const model=await localOllama.inspect(request.model);guard();
      const opts=validateOptions(request.options??{},model.capabilities,model.thinkingValues);
      const messages=validateMessages(enriched,model.capabilities);
      const localStatus=await localOllama.status();guard();
      if(workspaceId!==undefined&&workspaceId!==null&&(!localStatus.connected||localStatus.ram.free<6*2**30||localStatus.loaded.some(m=>m.name!==model.name)))throw Error("Herramientas: se requieren 6 GiB libres y ningún otro modelo activo");
      const risk=resourceRisk(model,localStatus,opts.options);
      const ctx=contextRisk(messages,opts.options.num_ctx,opts.options.num_predict);
      if(risk.level==="block")throw Error(risk.reason);
      if((risk.level==="warn"||ctx.level==="warn") && !(await ask("¿Generar con estos parámetros?",[risk.reason,ctx.reason,"Puedes elegir un modelo menor, cambiar el contexto o dividir los archivos."].filter(Boolean).join("\n"))))throw Error("Generación no autorizada");
      guard();
      let toolSession;
      if(useBrowser){
        if(!agentBrowser)throw Error("Navegador no disponible");
        if(!agentBrowser.status().publicEnabled)throw Error("Valida primero el laboratorio local del navegador (botón Navegador).");
        if(!(await ask("¿Autorizar navegación web aislada para "+model.name+"?","El modelo local podrá buscar, abrir y leer páginas públicas en Chromium aislado (sin tus cookies ni archivos personales). Máximo 6 llamadas por turno.")))throw Error("Navegación no autorizada");
        guard();
        if(!agentBrowser.status().active)await agentBrowser.start({mode:"public",agent:{id:"local-"+model.name,label:model.name,alias:"local",engine:"ollama"}});
        toolSession=createBrowserToolSession({browser:agentBrowser,checkActive});
      }else{
        toolSession=await prepareWorkspaceToolSession({workspaceId,selected,model,messages,store:workspaceId===undefined||workspaceId===null?undefined:requireSkills(),confirm:ask,checkActive,pinRoot:root=>require("./core/local-tools.cjs").pinWorkspaceRoot(root),createTools:(x)=>require("./core/local-tools.cjs").createWorkspaceTools(x)});
      }
      guard();
      return await localOllama.start({...request,messages},toolSession);
    } finally {localPreflight=false;}
  }
  if (op === "localPoll") return localOllama.poll(x.id);
  if (op === "localCancel") return localOllama.cancel(x.id);
  if (op === "localAttach") {
    const result = await dialog.showOpenDialog(win, {title:"Seleccionar archivos para IA local",properties:["openFile","multiSelections"],filters:[{name:"Texto, código e imágenes",extensions:["txt","md","csv","json","jsonl","yaml","yml","toml","html","css","js","jsx","ts","tsx","py","java","kt","go","rs","c","h","cpp","hpp","cs","sql","xml","vue","svelte","sh","ps1","bat","ini","cfg","log","gradle","rb","php","swift","png","jpg","jpeg","webp"]}]});
    return result.canceled ? [] : readSelected(result.filePaths);
  }
  if (op === "localHistory") return localChat.list();
  if (op === "localRead") return localChat.get(x.id);
  if (op === "localSave") return localChat.save(x.chat);
  if (op === "localExport") { const f=localChat.export(x.id);localExports.set(x.id,f);return f; }
  if (op === "localCopyExport") { const f=localExports.get(x.id);if(!f)throw Error("No hay una exportación de este chat en esta sesión");clipboard.writeText(f);return true; }
  if (op === "localUnload") {
    if (!(await ask("¿Liberar este modelo de la memoria?", "Puede afectar a otro programa que esté usando Ollama. Esto no elimina los pesos."))) return false;
    return localOllama.unload(x.model);
  }

  if (op === "download") {
    argsOnly(x, ["id"]);
    if (typeof x.id !== "string" || !Object.hasOwn(setup.links, x.id)) throw Error("Guía oficial no disponible");
    return shell.openExternal(setup.links[x.id]);
  }
  if (op === "login") {
    if (
      !(await ask(
        "¿Iniciar sesión en " + x.id + "?",
        "Se abrirá el acceso oficial del proveedor. Usa tu suscripción personal.",
      ))
    )
      return false;
    await setup.login(x.id);
    await r.refresh(x.id, true);
    return true;
  }
  if (op === "newRepo") {
    const result = await dialog.showOpenDialog(win, {
      properties: ["openDirectory", "createDirectory"],
      title: "Elige dónde crear la nueva carpeta de equipo",
    });
    if (result.canceled) return false;
    return setup.initialize(s, result.filePaths[0]);
  }
  if (op === "report") return report(s.db, x.days);
  if (op === "state") return snapshot();
  if (op === "firstRunComplete") return firstRun.completeFirstRun(s,x);
  if (op === "setAutoApproveTools") {
    argsOnly(x, ["enabled"]);
    if (typeof x.enabled !== "boolean") throw Error("Valor inválido");
    const next = { ...s.settings(), autoApproveTools: x.enabled };
    s.set("config", "app", next);
    return { autoApproveTools: x.enabled };
  }
  if (op === "setCliAuthorization") {
    argsOnly(x, ["authorized"]);
    if (typeof x.authorized !== "boolean") throw Error("Autorización inválida");
    const next = { ...s.settings(), cliAuthorized: x.authorized };
    s.set("config", "app", next);
    if (x.authorized) {
      void r.update(true).then(() => menu()).catch(() => {});
      void readLocalModels();
    }
    return { cliAuthorized: x.authorized };
  }
  if (op === "refresh") {
    argsOnly(x, ["id"]);
    if (x.id !== undefined && (typeof x.id !== "string" || !Object.hasOwn(providers, x.id))) throw Error("Proveedor no compatible");
    const label = x.id === "codex" ? "Codex" : x.id === "agy" ? "Antigravity" : "Codex y Antigravity";
    if(s.settings().cliAuthorized!==true && !(await ask("¿Consultar el estado de "+label+"?","Consulta manual de versión, sesión, modelos y cuota. Puede contactar con el proveedor; no envía tareas, no inicia sesión y no cambia tu configuración.")))return false;
    if (x.id !== undefined) await r.refresh(x.id, true);
    else await r.update(true);
    menu();
    return true;
  }
  if (op === "stopAll") {stopLocal();return r.stopAll();}
  if (op === "config") {
    argsOnly(x, ["max", "minutes", "timeout", "thresholds", "mode", "profile", "preferred", "theme", "cliAuthorized", "lavaBg", "animations", "sendOnEnter", "density", "quietNotifications", "autoApproveTools"]);
    const prev = s.settings();
    const v = x.thresholds;
    const profile = x.profile === undefined ? prev.profile : x.profile;
    const preferred = x.preferred === undefined ? prev.preferred : x.preferred;
    const theme = x.theme === undefined ? prev.theme : x.theme;
    const cliAuthorized = x.cliAuthorized === undefined ? prev.cliAuthorized === true : x.cliAuthorized;
    const lavaBg = x.lavaBg === undefined ? prev.lavaBg !== false : x.lavaBg;
    const animations = x.animations === undefined ? prev.animations !== false : x.animations;
    const sendOnEnter = x.sendOnEnter === undefined ? prev.sendOnEnter !== false : x.sendOnEnter;
    const density = x.density === undefined ? (prev.density === "compact" ? "compact" : "comfortable") : x.density;
    const quietNotifications = x.quietNotifications === undefined ? prev.quietNotifications !== false : x.quietNotifications;
    const autoApproveTools = x.autoApproveTools === undefined ? prev.autoApproveTools === true : x.autoApproveTools;
    if (
      ![x.max, x.minutes, x.timeout].every(
        (n) => Number.isInteger(n) && n >= 1 && n <= 180,
      ) ||
      x.max > 4 ||
      !Array.isArray(v) ||
      v.length !== 4 ||
      !v.every(
        (n, i) => Number.isInteger(n) && n > 0 && n < (v[i - 1] ?? 101),
      ) ||
      !["Manual", "Semiautomático", "Automático"].includes(x.mode) ||
      typeof profile !== "string" ||
      !profile.trim() ||
      profile.length > 100 ||
      !["codex", "agy"].includes(preferred) ||
      !["light", "dark"].includes(theme) ||
      typeof cliAuthorized !== "boolean" ||
      typeof lavaBg !== "boolean" ||
      typeof animations !== "boolean" ||
      typeof sendOnEnter !== "boolean" ||
      !["comfortable", "compact"].includes(density) ||
      typeof quietNotifications !== "boolean" ||
      typeof autoApproveTools !== "boolean"
    )
      throw Error("Revisa los intervalos y los umbrales descendentes");
    const next = {
      max: x.max,
      minutes: x.minutes,
      timeout: x.timeout,
      thresholds: [...v],
      mode: x.mode,
      profile,
      preferred,
      theme,
      cliAuthorized,
      lavaBg,
      animations,
      sendOnEnter,
      density,
      quietNotifications,
      autoApproveTools,
    };
    s.log("", "Configuración", { note: next.mode });
    return s.set("config", "app", next);
  }
  if (op === "link") {
    const result = await dialog.showOpenDialog(win, {
      properties: ["openDirectory"],
      title: "Autorizar repositorio Git de confianza",
    });
    if (!result.canceled) return link(s, result.filePaths[0]);
    return;
  }
  if (op === "create") return s.create(x);
  if (op === "rank") return s.rank(x);
  if (op === "request") {
    const a = s.get("request", x.key);
    if (!a || a.closed || !s.get("project", a.project)?.mcp)
      throw Error("Solicitud cerrada");
    if (x.accept) {
      if (a.id && (r.live.has(a.id) || s.task(a.id).approved))
        throw Error("Primero pausa la tarea");
      if (["delegate_task", "request_code_review"].includes(a.name))
        s.create({
          project: a.project,
          goal: a.text,
          agent: a.agent,
          dep: a.id,
          type: a.id ? "Revisión" : "Desarrollo",
        });
      else if (a.name === "resume_task") await handle("run", { id: a.id });
      else
        await checkpoint(
          s,
          s.task(a.id),
          a.text,
          a.name === "handoff_task" ? a.agent : "",
        );
    }
    s.log(a.project, "MCP", {
      note: (x.accept ? "Aceptada " : "Rechazada ") + a.name,
    });
    return s.set("request", x.key, { ...a, closed: true });
  }
  const p = s.get("project", x.project || "");
  if (p) {
    if (op === "inspect")
      return {
        ...(await inspect(p.root)),
        state: fs.readFileSync(
          path.join(memory(s, p.id), "context", "STATE.md"),
          "utf8",
        ),
        context: context(s, p.id),
        memory: memory(s, p.id),
      };
    if (op === "memo") {
      fs.writeFileSync(
        path.join(memory(s, p.id), "context", "STATE.md"),
        clean(x.text),
      );
      s.log(p.id, "Memoria actualizada", {});
      return;
    }
    if (op === "mcp") {
      if (busy.has(p.id)) throw Error("Espera a que termine el registro");
      s.set("connection", p.id, null);
      if (
        !p.mcp &&
        !(await ask(
          "¿Permitir lecturas MCP?",
          "Los clientes configurados podrán leer cuotas, resultados y memoria de este proyecto.",
        ))
      )
        return;
      p.mcp = !p.mcp;
      if (!p.mcp)
        for (const a of s
          .all("request")
          .filter((a) => a.project === p.id && !a.closed))
          s.set("request", a.key, { ...a, closed: true });
      s.set("project", p.id, p);
      s.log(p.id, "MCP", { note: p.mcp ? "Activado" : "Revocado" });
      return;
    }
    if (op === "openProject") return shell.openPath(p.root);
  }
  const t = s.task(x.id);
  const linkedGroupTask=!!t.groupOrigin||Object.hasOwn(t,"groupSkillRef")||Object.hasOwn(t,"groupCliConfig")||(["run","prepare","reply","handoff","checkpoint","complete","integrate","open","diff","copy"].includes(op)&&s.all("groupHandoff").some(h=>h.taskId===t.id));
  if(linkedGroupTask&&["reply","handoff","checkpoint","complete","integrate","prepare"].includes(op))throw Error("La tarea de equipo conserva su destinatario. Usa Ejecutar con aprobación individual; el motor verifica y guarda su propio resultado.");
  if(linkedGroupTask&&["open","diff"].includes(op)){const g=require("./core/group-task-guard.cjs"),deps=groupTaskDeps(),b=g.pinGroupTask(t,deps);if(!t.dir)throw Error("Aún no hay worktree");g.createGroupRunnerPermit(b,deps)(t,"worktree");}
  if (op === "pause" || op === "cancel")
    return r.stop(t.id, op === "pause" ? "Pausada" : "Cancelada");
  if (op === "copy") {
    if(Object.hasOwn(t,"groupSkillRef")||Object.hasOwn(t,"groupCliConfig"))throw Error("La configuración o referencia seleccionada requiere revisar la autorización de ejecución; no se copia automáticamente.");
    clipboard.writeText(prompt(s, t));
    return;
  }
  if (op === "open" && t.dir) return shell.openPath(t.dir);
  if (op === "diff")
    return t.dir
      ? clean(
          (await git(
            t.dir,
            "diff",
            "--no-ext-diff",
            "--no-textconv",
            t.base,
            "--",
          )) +
            "\n" +
            (await inspect(t.dir)).changes,
        )
      : "Aún no hay worktree";
  if (busy.has(t.id) || r.live.has(t.id) || t.approved)
    throw Error("La tarea está ocupada");
  busy.add(t.id);
  try {
    if (op === "prepare") {
      if(linkedGroupTask)throw Error("La tarea de equipo prepara su worktree solo después de autorizar Ejecutar.");
      if (t.dep && s.task(t.dep).status !== "Completada")
        throw Error("Dependencia sin completar");
      return await require("./core/store.cjs").worktree(s, t);
    }
    if (op === "reply") {
      const turns = x.turns ?? 1;
      if (![1, 2, 3].includes(turns)) throw Error("Número de turnos inválido");
      const previous = t.agent;
      require("./core/runner.cjs").prepareReply(t, x.target, x.text, x.mcp);
      t.flow =
        turns > 1
          ? {
              total: turns,
              step: 1,
              first: t.agent,
              model: t.model,
              text: t.reply,
            }
          : null;
      if (turns > 1) t.useBridge = false;
      if (t.useBridge && !s.get("project", t.project)?.mcp)
        throw Error("Primero autoriza MCP en Proyectos");
      if (
        !(await ask(
          turns > 1
            ? "¿Autorizar " +
                turns +
                " turnos alternos desde " +
                (t.agent === "agy" ? "Antigravity" : "Codex") +
                "?"
            : "¿Autorizar un turno de " +
                (t.agent === "agy" ? "Antigravity" : "Codex") +
                "?",
          t.reply +
            (turns > 1
              ? "\n\nAmbas CLI podrán usar sus sesiones y herramientas, consumir cuota y compartir automáticamente mensajes, código y contexto de esta carpeta durante el intercambio."
              : "\n\nLa CLI usará su sesión oficial y podrá leer el proyecto, usar herramientas y enviar contexto, incluido el último resultado, al proveedor. Puede consumir cuota. Sin traspaso automático.") +
            (t.useBridge
              ? " Incluye acceso de lectura al MCP del proyecto."
              : ""),
        ))
      )
        return false;
      if (s.task(t.id).updated !== t.updated)
        throw Error("La tarea ha cambiado. Revisa antes de enviar.");
      if (previous !== t.agent)
        s.log(t.project, "Traspaso", {
          id: t.id,
          goal: t.goal,
          agent: t.agent,
          from: previous,
          note: "Destino " + t.agent,
        });
      s.set("task", t.id, t);
      r.queue(t.id, false);
      return true;
    }
    if (op === "run") {
      const guard=require("./core/group-task-guard.cjs");
      const groupBinding=linkedGroupTask?guard.pinGroupTask(t,groupTaskDeps()):undefined;
      const both = !groupBinding&&s.settings().mode === "Automático";
      const approvalEpoch=cliEpoch;
      if(groupBinding&&nativeTeamConsent)throw Error("Cierra la autorización de equipo anterior antes de solicitar otra.");
      const teamReservation=groupBinding?r.reserveGroupTask(t.id,groupBinding):undefined;
      if(teamReservation)nativeTeamConsent=teamReservation;
      try{
      if (
        !(await ask(
          "¿Autorizar esta tarea en " +
            (both ? "ambos proveedores" : t.agent) +
            "?",
          t.goal +
            (groupBinding?.cliConfig ? "\n\nModelo CLI fijado: "+groupBinding.cliConfig.model+"\nRazonamiento solicitado: "+groupBinding.cliConfig.effort+" (capacidad verificada; el proveedor puede rechazarlo; sin sustitución automática).":"") +
            (groupBinding?.skillReference ? "\n\nReferencia de skill seleccionada: "+groupBinding.skillReference.name+"\nSHA-256: "+groupBinding.skillReference.digest+"\nEl texto se adjuntará como material no confiable al proveedor indicado, únicamente si confirmas esta ejecución. No amplía permisos. El proveedor puede registrar la entrada y la salida; una CLI puede exponer argumentos a supervisores de procesos locales. No selecciones material sensible.\n\n"+groupBinding.skillReference.instructions:"") +
            (groupBinding ? "\n\nTarea de equipo: un único proveedor y objetivo fijado. Sin traspaso automático, sin historial grupal adjunto. Modo "+(r.teamState().mode==="parallel"?"paralelo: máximo dos tareas (dos CLI distintas o, solo en turno mixto exacto, una generación local sin herramientas y una CLI independiente); worktrees separados; no se fusionan automáticamente ni se comparte la respuesta local con la CLI.":"por turnos: una tarea CLI de equipo."):"") +
            "\n\nSolo para repositorios de confianza. La CLI podrá leer código, ejecutar herramientas y enviar contexto al proveedor. Verifica tu suscripción, desactiva créditos adicionales y revisa permisos y MCP en la CLI. El uso puede consumir cuota." +
            (both ? " Autoriza hasta tres traspasos automáticos." : ""),
        ))
      ) return false;
      if(approvalEpoch!==cliEpoch)return false;
      if(groupBinding){
        if(teamExternalBusy(t.id))throw Error("Hay otra operación incompatible; revisa de nuevo.");
        guard.recheckGroupTask(groupBinding,groupTaskDeps());
      }
      const permit=groupBinding?guard.createGroupRunnerPermit(groupBinding,groupTaskDeps()):undefined;
      r.queue(t.id, both, permit, teamReservation);
      return true;
      }finally{if(teamReservation){try{r.releaseGroupReservation(teamReservation)}finally{if(nativeTeamConsent===teamReservation)nativeTeamConsent=null;}}}
    }
    if (op === "checkpoint" || op === "handoff")
      return await checkpoint(s, t, x.note, op === "handoff" ? x.target : "");
    if (op === "complete") {
      if (
        await ask(
          "¿Marcar como completada?",
          "Confirma que revisaste el resultado y las pruebas.",
        )
      ) {
        await checkpoint(s, t, x.note);
        s.save(t, "Completada", "Confirmación manual");
      }
      return;
    }
    if (op === "integrate" && t.dir) {
      await require("./core/store.cjs").worktree(s, t);
      const root = s.get("project", t.project).root,
        before = await inspect(root),
        src = await inspect(t.dir);
      if (
        before.changes ||
        src.changes ||
        !before.branch ||
        /^(main|master|develop|production|release)(\/|$)/i.test(
          before.branch,
        ) ||
        src.branch !== t.branch
      )
        throw Error(
          "Se requieren ramas limpias y destino no protegido. Revisa y confirma tus cambios con Git.",
        );
      await git(root, "merge-base", "--is-ancestor", before.head, src.head);
      if (
        await ask(
          "¿Avanzar " + before.branch + " hasta " + src.head + "?",
          await git(root, "diff", "--stat", before.head, src.head),
        )
      ) {
        const now = await inspect(root);
        if (
          now.changes ||
          now.head !== before.head ||
          now.branch !== before.branch
        )
          throw Error("El destino ha cambiado");
        await git(root, "merge", "--ff-only", src.head);
        s.log(t.project, "Integración", { note: src.head });
      }
      return;
    }
    throw Error("Acción no disponible");
  } finally {
    busy.delete(t.id);
  }
}
// Isolated trial identity; never reuse production AgentBridge storage.
app.setName("AgentLazo 0.21 Beta");
const trialRoot=path.resolve(__dirname,"..");
const selectedDir=process.argv.find(a=>a.startsWith("--user-data-dir="));
let isolated;
if(selectedDir){
  const requested=path.resolve(selectedDir.slice("--user-data-dir=".length));
  const rel=path.relative(trialRoot,requested);
  if(!(rel==="datos-preview"||rel.startsWith("verification-temp"+path.sep)))throw Error("Perfil de preview fuera de sus carpetas aisladas");
  isolated=requested;
}else isolated=path.join(app.getPath("appData"),"AgentLazo 0.21 Beta");
function ensureCanonicalDirectory(dir){
  let resolved=path.resolve(dir);
  if(process.platform==="darwin"){
    let probe=resolved;
    const tail=[];
    while(probe!==path.dirname(probe)&&!fs.existsSync(probe)){tail.unshift(path.basename(probe));probe=path.dirname(probe);}
    if(fs.existsSync(probe)){try{resolved=path.join(fs.realpathSync.native(probe),...tail);}catch{}}
  }
  const base=path.parse(resolved).root;let current=base;
  const samePath=(a,b)=>(process.platform==="win32"||process.platform==="darwin")?a.toLowerCase()===b.toLowerCase():a===b;
  for(const seg of resolved.slice(base.length).split(path.sep).filter(Boolean)){
    current=path.join(current,seg);let st;try{st=fs.lstatSync(current)}catch(e){if(e.code!=="ENOENT")throw e;fs.mkdirSync(current);st=fs.lstatSync(current)}
    const actual=fs.realpathSync.native(current);if(!st.isDirectory()||st.isSymbolicLink()||!samePath(actual,current))throw Error("Perfil de preview no canónico");
  }return resolved;
}
isolated=ensureCanonicalDirectory(isolated);
app.setPath("userData",isolated);
const testTrace=Boolean(selectedDir&&path.relative(trialRoot,isolated).startsWith("verification-temp"+path.sep)&&process.argv.includes("--agentlazo-test-hidden"));
function startupTrace(message){if(testTrace)fs.appendFileSync(path.join(isolated,"candidate-startup.log"),String(message)+"\n",{encoding:"utf8"})}
const candidateLock=app.requestSingleInstanceLock();startupTrace("single-instance:"+candidateLock);
if (!candidateLock) app.quit();
else {
  app.on("second-instance", () => win?.show());
  app.whenReady().then(async () => {
    startupTrace("ready");
    assertPreviewDatabase(app.getPath("userData"));
    s = store(app.getPath("userData"));startupTrace("store");
    firstRun.initializeFirstRun(s);
    try{ensureCanonicalDirectory(path.join(s.dir,"worktrees"));}catch{console.error("Carpeta de worktrees no verificable");}
    localChat = createChatStore(path.join(app.getPath("userData"),"local-ollama"));startupTrace("local-chat");
    try{const candidate=createSkillStore(path.join(app.getPath("userData"),"skills-v06"));await seedBuiltins(candidate);skillStore=candidate;startupTrace("skills-seeded");}catch{skillStore=null;console.error("No se pudo inicializar la biblioteca; no se habilitan sus operaciones");}
    try {
      if(!skillStore)throw Error("Biblioteca no disponible");
      const {createGroupsStore}=require("./core/groups-store.cjs");
      const {createGroupsCoordinator}=require("./core/groups-coordinator.cjs");
      const {pinWorkspaceRoot,assertWorkspaceRoot}=require("./core/local-tools.cjs");
      const {createGroupLocalAdapter}=require("./core/group-local-adapter.cjs");
      const groupRoot=ensureCanonicalDirectory(path.join(app.getPath("userData"),"groups-v08"));
      const storeGroups=createGroupsStore({root:groupRoot,workspaceExists:id=>{try{requireSkills().workspacePath(id);return true}catch{return false}}});
      storeGroups.recoverInterrupted();
      storeGroups.ensureDirectRoomsForAll();
      agentBrowser=createAgentBrowser({confirmAction:async({title,detail})=>ask(title,detail)});
      const adapter=createGroupLocalAdapter({engine:localOllama,epoch:()=>groupEpoch,active:()=>groupsCoordinator?.isActive()===true});
      const cliAdapter=createGroupCliChatAdapter({askCodex,askAgy});
      groupsCoordinator=createGroupsCoordinator({store:storeGroups,workspaceStore:requireSkills(),pinRoot:pinWorkspaceRoot,assertRoot:assertWorkspaceRoot,inspectModel:name=>localOllama.inspect(name),verifyCliConfig:verifyGroupCliConfig,available:groupAvailable,localAdapter:adapter,cliAdapter,getTeamMode:()=>r?.teamState?.()?.mode||'serial',confirmNative:async preview=>{
        if(s.settings().autoApproveTools===true || s.settings().cliAuthorized===true)return true;
        const epoch=groupEpoch;
        const recipients=preview.recipients.map(a=>[a.label||a.alias,a.engine,a.model||"modelo no seleccionado",a.engine==="ollama"?"respuesta local":a.delivery==="cli_direct"?"chat directo CLI":"tarjeta pendiente · NO enviado"].join(" · ")).join("\n");
        const ref=preview.skillReference;
        const skillPart=ref?"Skill elegida SOLO para destinatarios Ollama locales: "+ref.name+" · "+ref.digest+"\nReferencia no confiable; no concede herramientas ni permisos.\n"+ref.instructions:"Sin skill seleccionada.";
        const scope=preview.toolScope;
        const readAgent=scope?preview.recipients.find(a=>a.id===scope.agentId&&a.engine==="ollama"):null;
        if(scope&&!readAgent)throw Error("Destinatario de lectura no verificado");
        const toolPart=scope?"Herramientas de lectura autorizadas SOLO para "+readAgent.label+" (@"+readAgent.alias+") · "+readAgent.model+"\nEspacio gestionado: "+scope.workspaceName+"\nFunciones: "+scope.toolNames.join(", ")+"\nMáximo "+scope.maxCalls+" operaciones y "+scope.maxBytes+" bytes de resultados, solo dentro del espacio. Sin escritura, shell, red, ejecución CLI ni permisos adicionales. Los resultados son datos no confiables; no se reenvían automáticamente a otros agentes aunque el modelo puede citarlos en su respuesta.":"Sin herramientas ni acceso a archivos.";
        const settingsPart=preview.recipients.filter(a=>a.engine==="ollama").map(a=>a.localExecution?"Parámetros autorizados de "+a.label+" ("+a.model+")\nDigest: "+a.localExecution.modelDigest+"\n"+JSON.stringify(a.localExecution.options):"Parámetros de grupo predeterminados para "+a.label).join("\n\n");
        const cliPart=preview.recipients.filter(a=>a.engine!=="ollama").map(a=>a.label+" ("+a.engine+") · "+(a.model||"modelo predeterminado") + " · razonamiento: "+(a.cliConfig?.effort||"predeterminado del proveedor")+(a.delivery==="cli_direct"?" (chat directo)":" (borrador futuro, no enviado)")).join("\n");
        const detail=[preview.text,"Destinatarios fijados:\n"+recipients,skillPart,toolPart,settingsPart,cliPart,"Contexto compartido: revisado en la vista previa de la sala. Sin adjuntos, edición ni llamadas a CLI externas."].join("\n\n");
        const accepted=await ask("¿Enviar este mensaje al equipo?",detail);
        return accepted&&epoch===groupEpoch;
      }});
      groupsStore=storeGroups;startupTrace("groups-ready");
      try {
      const {createGroupCliHandoff}=require("./core/group-cli-handoff.cjs");
      cliHandoff=createGroupCliHandoff({groups:groupsStore,workspaces:requireSkills(),classic:s,pinRoot:pinWorkspaceRoot,assertRoot:assertWorkspaceRoot,sanitizeGoal:clean,available:handoffAvailable,confirmNative:async preview=>{
        const epoch=cliEpoch;
        const detail=[preview.goal,"Destino: "+preview.label+" · "+preview.engine+" · "+(preview.model||"modelo predeterminado (no verificado)"),"Proyecto gestionado vinculado: "+preview.projectName,preview.cliConfig?"Razonamiento solicitado: "+preview.cliConfig.effort+" · modelo exacto "+preview.cliConfig.model+" (no enviado; ejecución requiere otra confirmación).":"Razonamiento predeterminado del proveedor.",preview.skillReference?"Referencia seleccionada para este futuro proveedor: "+preview.skillReference.name+"\nSHA-256: "+preview.skillReference.digest+"\nSe guardará solo la referencia; el texto no se envía ahora. Otra autorización nativa será necesaria para la ejecución.\n\n"+preview.skillReference.instructions:"Sin referencia de skill adjunta.","Crear un borrador local en el panel clásico. NO envía una petición, no se conecta a ningún proveedor, no inicia una CLI ni crea un worktree. Para ejecutar, confirma después en el panel clásico."].join("\n\n");
        const accepted=await ask("¿Crear borrador de tarea de equipo?",detail);
        return accepted&&epoch===cliEpoch;
      }});
      startupTrace("group-handoff-ready");
      try{
        const {createObscuraRuntime,OBSCURA_RELEASE}=require("./core/obscura-runtime.cjs");
        const {createObscuraSessionManager}=require("./core/obscura-session.cjs");
        // The direct child-process driver is not an allowed production fallback.
        browserRuntime=createObscuraRuntime({root:ensureCanonicalDirectory(path.join(app.getPath("userData"),"obscura-v030"))});
        browserManager=createObscuraSessionManager({runtimeStore:browserRuntime,validateScope:browserScope,available:()=>browserExternalAvailable(),driverFactory:()=>{throw Error("Falta un host de contención de procesos aprobado.");},confirmNative:async p=>{
          return ask("¿Autorizar una prueba local de Obscura?","Perfil: "+p.scope.agentLabel+" · "+p.scope.engine+"\nVersión: "+OBSCURA_RELEASE.version+"\nManifiesto SHA-256: "+p.manifestDigest+"\nSolo página de laboratorio sintética fija; no se enviarán tareas a modelos ni otros proveedores, no URLs externas, cuentas, credenciales, stealth ni proxies. El ejecutable de terceros se inicia aislado de los perfiles de usuario; el aislamiento de red del sistema aún no está certificado. El navegador se cerrará tras la prueba; puedes detenerlo.");
        }});
      }catch{browserRuntime=null;browserManager=null;console.error("Obscura no disponible en este perfil");}
      try {
      const {createGroupCliActions}=require("./core/group-cli-actions.cjs");
      groupCliActions=createGroupCliActions({handoff:cliHandoff,groups:groupsStore,classic:s,available:id=>!nativeTeamConsent&&!teamExternalBusy(id)&&r.canReserveGroupTask(id),runTask:id=>handle("run",{id}),stopTask:async id=>{await handle("pause",{id});return true;}});
      startupTrace("group-cli-actions-ready");
      }catch{groupCliActions=null;console.error("Acciones directas de equipo no disponibles");}
      } catch {cliHandoff=null;console.error("Traspaso de equipo no disponible");}
    } catch {groupsStore=null;groupsCoordinator=null;console.error("La sala de equipo no pudo inicializarse");}
    // Public beta: legacy executable MCP bridge is intentionally absent.
    s.server = null;
    r = runner(s, (body) => {
      if (Notification.isSupported())
        new Notification({ title: "AgentLazo", body }).show();
    },{externalBusy:teamExternalBusy,localLane:hybridLane});
    startupTrace("creating-window");
    win = new BrowserWindow({
      width: 1320,
      height: 860,
      show: !(selectedDir && path.relative(trialRoot,isolated).startsWith("verification-temp"+path.sep) && process.argv.includes("--agentlazo-test-hidden")),
      minWidth: 990,
      minHeight: 700,
      title: "AgentLazo 0.21 Beta",
      backgroundColor: "#000000",
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.webContents.session.setPermissionRequestHandler((_w, _p, cb) =>
      cb(false),
    );
    const page = path.join(__dirname, "dist", "index.html");
    ipcMain.handle("bridge", async (e, op, x) => {
      if (
        e.sender !== win.webContents ||
        e.senderFrame !== win.webContents.mainFrame ||
        e.senderFrame.url !== require("node:url").pathToFileURL(page).href
      )
        throw Error("Origen inválido");
      try {
        return await handle(op, x);
      } catch (err) {
        throw Error(
          err.cmd
            ? "Git no pudo completar la operación. Revisa el repositorio y las ramas."
            : clean(err.message),
        );
      }
    });
    win.webContents.on("did-start-loading", () => stopLocal());
    win.webContents.on("render-process-gone", () => stopLocal());
    win.loadFile(page);
    void readLocalModels();
    if(s.settings().cliAuthorized===true){void r.update(true).then(()=>menu()).catch(()=>{});}
    win.on("close", (e) => {
      stopLocal();
      if (!quitting && tray) {
        e.preventDefault();
        win.hide();
      }
    });
    app.on("activate", () => {if(win&&!win.isDestroyed())win.show();});
    app.on("window-all-closed", () => app.quit());
    const icon = nativeImage.createFromPath(
      path.join(__dirname, "dist", "icon.png"),
    );
    // Linux desktops do not consistently expose tray icons. Do not hide the
    // only window there. Elsewhere a tray failure is not a startup failure.
    if(process.platform!=="linux")try {
      tray = new Tray(icon.resize({ width: 18, height: 18 }));
      tray.setToolTip("AgentLazo 0.21 Beta");
      tray.on("click", () => {if(win&&!win.isDestroyed())win.show();});
      menu();
    } catch {try{tray?.destroy();}catch{} tray=null;}
    // Preview has no automatic CLI activity. User can explicitly authorize a refresh.
    startupTrace("window-ready");
  }).catch(error=>{startupTrace("error:"+String(error?.message||error).slice(0,500));console.error("AgentLazo preview no pudo iniciar");app.quit();});
  let quitStartedAt = 0;
  const QUIT_DEADLINE_MS = 5000;
  app.on("will-quit", () => {
    try { s?.db?.close(); } catch {}
  });
  app.on("before-quit", (e) => {
    stopLocal();quitting = true;
    if (!quitStartedAt) quitStartedAt = Date.now();
    if (r?.live.size||browserPreflight||browserManager?.isActive()||nativeTeamConsent||groupsCoordinator?.isActive()||cliHandoff?.isActive()||localOllama.current||localOllama.starting) {
      r?.stopAll();
      if (Date.now() - quitStartedAt >= QUIT_DEADLINE_MS) {
        startupTrace("quit-deadline-expired");
        try { s?.db?.close(); } catch {}
        app.exit(0);
        return;
      }
      e.preventDefault();
      if(!browserQuitTimer)browserQuitTimer=setTimeout(()=>{browserQuitTimer=null;app.quit()},500);
    } else r?.stopAll();
  });
}
