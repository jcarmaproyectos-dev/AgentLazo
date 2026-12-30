import {useEffect,useRef,useState} from "react";
import {ShieldCheck,ArrowLeft,ExternalLink} from "lucide-react";

type Result={state:"detected"|"missing"|"session"|"verified"|"no-session"|"cancelled"|"unknown"|"unsupported";version?:string;accountMasked?:string;checkedAt?:number;projects?:number};
const empty={state:"unknown"} as const;
export function FirebasePanel({onBack}:{onBack:()=>void}){
 const [result,setResult]=useState<Result|null>(null),[version,setVersion]=useState<string|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 const alive=useRef(true);
 useEffect(()=>()=>{alive.current=false;},[]);
 const call=(op:string,x:Record<string,string>={})=>window.bridge.call(op,x);
 async function check(op:"firebaseDetect"|"firebaseSession"|"firebaseVerify"){
  if(busy)return;setBusy(true);setNotice("");
  try{const r=await call(op) as Result;
   if(!r||!["detected","missing","session","verified","no-session","cancelled","unknown","unsupported"].includes(r.state))throw Error();
   if(!alive.current)return;
   if(op==="firebaseDetect")setVersion(r.state==="detected"&&typeof r.version==="string"?r.version:null);
   setResult(r);
  }catch{if(alive.current){if(op==="firebaseDetect")setVersion(null);setResult(empty);}}finally{if(alive.current)setBusy(false);}
 }
 async function guide(){if(busy)return;setBusy(true);try{await call("download",{id:"firebase"});if(alive.current)setNotice("Guía oficial abierta. Inicia sesión tú en la CLI.");}catch{if(alive.current)setNotice("No se pudo abrir la guía oficial.");}finally{if(alive.current)setBusy(false);}}
 async function copy(){if(busy)return;setBusy(true);try{await call("firebaseCopyLogin");if(alive.current)setNotice("Comando copiado. Pégalo en tu propia Terminal o PowerShell.");}catch{if(alive.current)setNotice("No se pudo copiar. Escribe firebase login en tu terminal.");}finally{if(alive.current)setBusy(false);}}
 const state=result?.state;
 return <div className="alz-firebase-connector">
   <div className="alz-sk-kicker"><ShieldCheck size={14}/> Servicios y cuentas</div>
   <button onClick={onBack} disabled={busy}><ArrowLeft size={14}/> Volver al directorio</button>
   <h3>Conectar Firebase</h3>
   <p>Reutiliza Firebase CLI y tu cuenta de Google. AgentLazo no solicita ni guarda la contraseña, los tokens o las claves de servicio.</p>
   <div className="alz-firebase-steps"><article className="alz-sk-directory-card"><h4>1. Comprueba el entorno</h4>
     <p>La verificación integrada de Firebase CLI está disponible solo en Windows durante esta beta. No se instala nada automáticamente.</p>
     <button className="alz-sk-primary" disabled={busy||state==="unsupported"} onClick={()=>void check("firebaseDetect")}>Comprobar instalación</button>
     {version&&<p role="status">Firebase CLI {version} detectada.</p>}
     {state==="unsupported"&&<p role="status">Verificación de Firebase CLI disponible solo en Windows en esta beta.</p>}
     {state==="missing"&&<p>CLI compatible no detectada. Sigue la guía oficial para instalarla; no se modificará el entorno automáticamente.</p>}
   </article>
   <article className="alz-sk-directory-card"><h4>2. Inicia sesión con Google</h4><p>Si ya utilizas Firebase CLI, puedes reutilizar su sesión. Si no, abre la guía oficial e inicia sesión en tu terminal con <code>firebase login</code>. Google mostrará los permisos y tú decides si autorizarlos.</p>
     <div className="alz-sk-buttons"><button disabled={busy} onClick={()=>void guide()}><ExternalLink size={14}/> Abrir guía oficial</button><button disabled={busy} onClick={()=>void copy()}>Copiar comando de acceso</button></div>
     {notice&&<p role="status">{notice}</p>}
     <button disabled={busy||!version||state==="unsupported"} onClick={()=>void check("firebaseSession")}>Consultar sesión CLI</button>
   </article>
   <article className="alz-sk-directory-card"><h4>3. Verifica el acceso</h4><p>Consulta exclusivamente cuántos proyectos son accesibles desde la cuenta CLI seleccionada, con una autorización independiente. No lee contenidos ni despliega.</p>
     {state==="session"&&<p role="status">Cuenta CLI detectada: {result?.accountMasked}. Acceso remoto no verificado.</p>}
     {state==="verified"&&<p role="status">Acceso verificado: {result?.projects} proyectos accesibles. Cuenta: {result?.accountMasked}.{typeof result?.checkedAt==="number"&&Number.isFinite(result.checkedAt)&&result.checkedAt>0?" Comprobado a las "+new Date(result.checkedAt).toLocaleTimeString("es")+".":""}</p>}
     {state==="cancelled"&&<p role="status">Autorización cancelada.</p>}
     {state==="no-session"&&<p role="status">No hay una cuenta CLI autorizada. Inicia sesión en tu terminal.</p>}
     {state==="unknown"&&<p role="alert">No se pudo verificar el estado. Comprueba la instalación o vuelve a consultar la sesión.</p>}
     <button className="alz-sk-primary" disabled={busy||state!=="session"} onClick={()=>void check("firebaseVerify")}>Verificar acceso de solo lectura</button>
   </article></div>
   <p className="alz-sk-note">Esta fase verifica la conexión de cuenta. Los agentes aún no pueden leer o editar datos de Firebase; esas herramientas requerirán elegir un proyecto y permisos separados. No se habilita el acceso a proyectos de forma automática.</p>
   {busy&&<p role="status">Comprobando…</p>}
 </div>;
}
