import { useEffect, useRef, useState } from "react";
type Tool = "git"|"codex"|"agy"|"ollama"|"claude";
type Status = {at:number;commands:Record<Tool,boolean|null>;ollama:{service:"available"|"unavailable";version:string|null;localModels:number|null}};
type Actions = {call:(op:string,x?:Record<string,unknown>)=>Promise<any>;act:(op:string,x?:Record<string,any>,success?:string)=>Promise<any>;go:(page:number)=>void};
const supported: Tool[] = ["git","codex","agy","ollama","claude"];
const labels:Record<Tool,string>={git:"Git",codex:"Codex CLI",agy:"Antigravity CLI",ollama:"Ollama",claude:"Claude Code"};
function detectionLabel(found:boolean|null|undefined) {
  return found===true?"Detectado":found===false?"No detectado":"Sin comprobar";
}
type ClaudeStatus = "not_found"|"detected"|"authenticated"|"not_authenticated"|"unknown"|"cancelled"|"unsupported";
type ClaudeView = ClaudeStatus|"idle"|"detect_unknown";
const claudeLabels:Record<ClaudeView,string> = {
  idle:"Sesión sin comprobar", not_found:"Claude CLI no detectada",
  detected:"Claude CLI detectada · sesión sin comprobar",
  authenticated:"Sesión iniciada verificada",
  not_authenticated:"Sin sesión iniciada",
  unknown:"Sesión desconocida · no verificada",
  detect_unknown:"No se pudo verificar Claude CLI",
  cancelled:"Comprobación cancelada · sesión sin verificar",
  unsupported:"Comprobación de sesión no disponible en este sistema",
};
function checkedClaude(value:unknown, op:"claudeDetect"|"claudeSession"):ClaudeStatus {
  if(!value||typeof value!=="object"||Array.isArray(value))throw Error();
  const result=value as Record<string,unknown>;
  const allowed:ClaudeStatus[]=op==="claudeDetect"
    ? ["not_found","detected","unknown","unsupported"]
    : ["not_found","detected","authenticated","not_authenticated","unknown","cancelled","unsupported"];
  if(Object.keys(result).length!==3||result.quota!=="unknown"||result.executionEnabled!==false||
    !allowed.includes(result.status as ClaudeStatus))throw Error();
  return result.status as ClaudeStatus;
}
export function OnboardingPanel({call,act,go}:Actions) {
  const [status,setStatus]=useState<Status|null>(null);
  const [state,setState]=useState<"idle"|"checking"|"error">("idle");
  const [claudeView,setClaudeView]=useState<ClaudeView>("idle");
  const [claudeFound,setClaudeFound]=useState<boolean|null>(null);
  const [claudeBusy,setClaudeBusy]=useState<"detect"|"session"|"copy"|null>(null);
  const claudeLock=useRef(false);
  const alive=useRef(true);
  useEffect(()=>()=>{alive.current=false;},[]);
  async function inspectClaude(op:"claudeDetect"|"claudeSession") {
    if(claudeLock.current||state==="checking"||(op==="claudeSession"&&claudeFound!==true))return;
    claudeLock.current=true;setClaudeBusy(op==="claudeDetect"?"detect":"session");
    try {
      const current=checkedClaude(await call(op,{}),op);
      if(!alive.current)return;
      setClaudeView(current==="unknown"&&op==="claudeDetect"?"detect_unknown":current);
      if(["detected","authenticated","not_authenticated"].includes(current))setClaudeFound(true);
      else if(current==="not_found")setClaudeFound(false);
      else if(current==="unsupported"||op==="claudeDetect")setClaudeFound(null);
    } catch {
      if(!alive.current)return;
      setClaudeView(op==="claudeDetect"?"detect_unknown":"unknown");
      if(op==="claudeDetect")setClaudeFound(null);
    } finally {claudeLock.current=false;if(alive.current)setClaudeBusy(null);}
  }
  async function copyClaudeLogin() {
    if(claudeLock.current||state==="checking")return;
    claudeLock.current=true;setClaudeBusy("copy");
    try {
      await act("onboardingCopy",{id:"claude"},"Comando copiado. Pégalo en tu terminal.");
      if(alive.current&&claudeFound===true)setClaudeView("detected");
    } finally {claudeLock.current=false;if(alive.current)setClaudeBusy(null);}
  }
  async function check() {
    if(claudeLock.current)return;
    claudeLock.current=true;
    setState("checking");
    try {
      const current:Status=await call("onboardingStatus",{});
      if(!current||!current.commands||!current.ollama||!Number.isFinite(current.at))throw Error();
      if(!alive.current)return;
      setStatus(current);setState("idle");
      const found=current.commands.claude;
      setClaudeFound(found===true?true:found===false?false:null);
      setClaudeView(found===true?"detected":found===false?"not_found":"idle");
    } catch {if(alive.current){setStatus(null);setState("error");setClaudeFound(null);setClaudeView("idle");}}
    finally {claudeLock.current=false;}
  }
  return <section aria-label="Asistente de conexión">
    <h3>Empieza a trabajar con tus IA</h3>
    <p>Selecciona solo las herramientas que quieras usar. No necesitas instalar todas: puedes empezar con una IA local sin cuenta externa.</p>
    <div className="actions">
      <button className="primary" onClick={check} disabled={state==="checking"||!!claudeBusy}>
        {state==="checking"?"Comprobando entorno local…":"Comprobar entorno local"}
      </button>
      {status&&<small>Comprobado a las {new Date(status.at).toLocaleTimeString("es",{hour:"2-digit",minute:"2-digit"})}</small>}
    </div>
    <small>Solo detecta ejecutables y el servicio local de Ollama. No instala nada, no inicia sesión, no consulta cuotas ni ejecuta modelos.</small>
    {state==="error"&&<p role="alert">No se pudo comprobar el entorno. Puedes intentarlo otra vez.</p>}
    <div className="grid2" style={{marginTop:16}}>
      {supported.map(id=><section key={id} aria-label={labels[id]+" preparación"}>
        <div className="row">
          <h4 className="grow">{labels[id]}</h4>
          <span className={"badge "+((id==="claude"?claudeFound:status?.commands[id])===true?"ok":"warn")}>{detectionLabel(id==="claude"?claudeFound:status?.commands[id])}</span>
        </div>
        {id==="git"&&<p>Necesario para los repositorios y el trabajo CLI con Git. El chat local no lo necesita.</p>}
        {(id==="codex"||id==="agy")&&<p>Tras instalar la CLI, abre una Terminal o PowerShell propia, inicia sesión con tu suscripción y vuelve a comprobar sesión y cuota en su ficha de abajo.</p>}
        {id==="ollama"&&<>
          <p>Usa modelos descargados en este equipo. AgentLazo no descarga pesos ni arranca Ollama automáticamente.</p>
          <p role="status">{status?.ollama.service==="available"?"Servicio local responde · "+(status.ollama.version||"versión desconocida")+" · "+(status.ollama.localModels===null?"Inventario sin comprobar":status.ollama.localModels+" modelos locales candidatos"):status?"Servicio local no disponible en 127.0.0.1:11434":"Servicio local sin comprobar"}</p>
          {status?.ollama.service==="available"&&status.ollama.localModels===0&&<small>Elige e instala un modelo local desde Ollama, según la RAM disponible. No se descargará desde AgentLazo.</small>}
          {status?.ollama.service!=="available"&&<small>Abre Ollama desde sus aplicaciones; si no está arrancado, puedes iniciar el servidor en tu terminal con <code>ollama serve</code>.</small>}
        </>}
        {id==="claude"&&<>
          <p>La sesión se puede comprobar mediante la CLI oficial instalada y una autorización nativa. Adaptador pendiente para ejecutar tareas: detectar o verificar una cuenta no habilita la ejecución.</p>
          <div className="row" style={{flexWrap:"wrap"}}>
            <b role="status">{claudeLabels[claudeView]}</b>
            <span className="badge warn">Cuota desconocida</span>
            <span className="badge warn">Ejecución pendiente</span>
          </div>
          {claudeBusy&&<small role="status">{claudeBusy==="session"?"Esperando comprobación autorizada…":claudeBusy==="detect"?"Detectando CLI local…":"Copiando comando…"}</small>}
          <p>Para iniciar sesión de forma manual, abre tu terminal y ejecuta <code>claude auth login</code>. AgentLazo no pide credenciales ni inicia sesión por ti.</p>
          <div className="actions">
            <button type="button" disabled={!!claudeBusy||state==="checking"} onClick={()=>void inspectClaude("claudeDetect")}>Detectar Claude Code</button>
            <button type="button" className="primary" disabled={claudeFound!==true||!!claudeBusy||state==="checking"} onClick={()=>void inspectClaude("claudeSession")}>Comprobar sesión de Claude</button>
            <button type="button" disabled={!!claudeBusy||state==="checking"} onClick={()=>void copyClaudeLogin()}>Copiar comando de acceso</button>
          </div>
          {claudeFound!==true&&<small>Detecta la CLI antes de comprobar la sesión. Si no está disponible en este sistema, consulta su instalación oficial.</small>}
        </>}
        <div className="actions">
          <button onClick={()=>act("download",{id})}>Instalación oficial</button>
          {id==="ollama"&&<>
            {status?.ollama.service!=="available"&&<button onClick={()=>act("onboardingCopy",{id},"Comando copiado. Pégalo en tu terminal.")}>Copiar comando del servidor</button>}
            <button className="primary" onClick={()=>go(7)}>Abrir IA local</button>
          </>}
        </div>
      </section>)}
    </div>
    <p>Después de conectar un proveedor: entra en Equipo, crea un perfil con su motor y modelo disponible, y crea una sala. La consulta de cuota y el envío de tareas CLI requieren autorización separada.</p>
    <div className="actions"><button onClick={()=>go(10)}>Abrir Equipo</button><button onClick={()=>go(6)}>Preferencias y límites</button></div>
  </section>;
}
