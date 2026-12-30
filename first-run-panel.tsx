import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronRight, ExternalLink, Moon, Sun } from "lucide-react";
import "./first-run-panel.css";

export type FirstRunTheme = "light" | "dark";
export type FirstRunDestination = 10 | 1;
type FirstRunProps = {
  theme: FirstRunTheme;
  call: (op: string, args?: Record<string, unknown>) => Promise<unknown>;
  complete: (theme: FirstRunTheme | null, destination: FirstRunDestination, authorizeCli?: boolean) => Promise<void>;
};
const tools = [
  { id: "git", label: "Git", detail: "Repositorios y espacios de trabajo con agentes CLI." },
  { id: "codex", label: "Codex CLI", detail: "Inicia sesión con tu cuenta en la terminal oficial." },
  { id: "agy", label: "Antigravity CLI", detail: "Inicia sesión con Google en su terminal oficial." },
  { id: "ollama", label: "Ollama", detail: "Modelos instalados en este equipo, sin API externa." },
  { id: "claude", label: "Claude Code", detail: "Adaptador pendiente para ejecutar; puedes comprobar la sesión desde Agentes." },
] as const;
type Tool = (typeof tools)[number]["id"];
type ToolStatus = {
  commands: Record<Tool, boolean | null>;
  service: "available" | "unavailable";
  count: number | null;
};
function checkedStatus(value: unknown): ToolStatus {
  if (!value || typeof value !== "object") throw Error("Status");
  const raw = value as { at?: unknown; commands?: unknown; ollama?: unknown };
  if (typeof raw.at !== "number" || !Number.isFinite(raw.at) ||
      !raw.commands || typeof raw.commands !== "object" ||
      !raw.ollama || typeof raw.ollama !== "object") throw Error("Status");
  const commands = raw.commands as Record<string, unknown>;
  const ollama = raw.ollama as { service?: unknown; localModels?: unknown };
  if (!tools.every(({ id }) => [true, false, null].includes(commands[id] as boolean | null)) ||
      (ollama.service !== "available" && ollama.service !== "unavailable") ||
      !(ollama.localModels === null || (typeof ollama.localModels === "number" && Number.isSafeInteger(ollama.localModels) && ollama.localModels >= 0))) throw Error("Status");
  return { commands: Object.fromEntries(tools.map(({id}) => [id, commands[id]])) as ToolStatus["commands"], service: ollama.service, count: ollama.localModels };
}
const statusLabel = (value: boolean | null | undefined) =>
  value === true ? "Detectado" : value === false ? "No detectado" : "Sin comprobar";

export function FirstRunPanel({ theme, call, complete }: FirstRunProps) {
  const [selected, setSelected] = useState<FirstRunTheme>(theme);
  const [step, setStep] = useState(0);
  const [destination, setDestination] = useState<FirstRunDestination>(10);
  const [authorizeCli, setAuthorizeCli] = useState(false);
  const [status, setStatus] = useState<ToolStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [linkBusy, setLinkBusy] = useState<Tool | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const completing = useRef(false), mounted = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // Don't steal initial focus: the launch animation may still be playing.
    if (mounted.current) heading.current?.focus({ preventScroll: true });
    mounted.current = true;
  }, [step]);
  async function check() {
    if (checking || completing.current) return;
    setChecking(true); setError("");
    try { setStatus(checkedStatus(await call("onboardingStatus", {}))); }
    catch { setStatus(null); setError("No se pudo comprobar el entorno local. Puedes continuar o volver a intentarlo."); }
    finally { setChecking(false); }
  }
  async function official(id: Tool) {
    if (linkBusy || completing.current) return;
    setLinkBusy(id); setError("");
    try {
      if (await call("download", { id }) === false) throw Error("Link");
    } catch { setError("No se pudo abrir la guía oficial. Puedes continuar e intentarlo más tarde desde Agentes."); }
    finally { setLinkBusy(null); }
  }
  async function finish(skip: boolean) {
    if (completing.current) return;
    completing.current = true; setSaving(true);
    await complete(skip ? null : selected, skip ? 10 : destination, !skip && authorizeCli);
  }

  return (
    <div className={"shell first-run-shell " + selected}>
      <section className="first-run-frame" aria-label="Configuración inicial">
        <header className="first-run-header">
          <div className="first-run-brand"><img src="./agentlazo-logo.svg" alt="" width={38} height={38}/><div><b>AgentLazo</b><small>Bienvenido · Beta</small></div></div>
          <div className="first-run-progress" aria-label={"Paso " + (step + 1) + " de 3"}>
            {[0,1,2].map(n=><span key={n} className={n===step?"current":n<step?"done":""} aria-hidden="true"/>)}
            <small>Paso {step+1} de 3</small>
          </div>
          <button type="button" className="first-run-skip" disabled={saving} onClick={()=>void finish(true)}>Saltar configuración</button>
        </header>
        <main className="first-run-main">
          {step===0 && <div className="first-run-content">
            <img className="first-run-mark" src="./agentlazo-logo.svg" alt=""/>
            <h1 ref={heading} tabIndex={-1}>Tu espacio para trabajar con IA</h1>
            <p className="first-run-lead">Reúne tus agentes, modelos locales y proyectos. Empieza por elegir cómo quieres ver AgentLazo.</p>
            <fieldset className="first-run-options">
              <legend>Elige tu tema</legend>
              {(["light","dark"] as const).map(value=><label key={value} className={"first-run-theme-option "+(selected===value?"selected":"")}>
                <input type="radio" name="initial-theme" value={value} aria-label={value==="light"?"Claro":"Oscuro"} checked={selected===value} onChange={()=>setSelected(value)}/>
                <div className={"first-run-mini "+value} aria-hidden="true"><div/><div/><div><i/><i/><i/></div></div>
                <span>{value==="light"?<Sun size={18}/>:<Moon size={18}/>} {value==="light"?"Claro":"Oscuro"}</span>
                <small>{value==="light"?"Claro 01 · limpio y luminoso":"Fusión · grafito y azul"}</small>
              </label>)}
            </fieldset>
            <p className="first-run-hint">Podrás cambiar el tema en cualquier momento desde el menú lateral del Panel.</p>
          </div>}
          {step===1 && <div className="first-run-content first-run-tools">
            <h1 ref={heading} tabIndex={-1}>Prepara tus herramientas</h1>
            <p className="first-run-lead">Instala solo las herramientas que necesites. Los botones abren la descarga o guía oficial en tu navegador. Puedes comprobar el entorno ahora o más adelante.</p>
            <div className="first-run-check">
              <button type="button" className="primary" disabled={checking||saving} onClick={()=>void check()}>{checking?"Comprobando entorno local…":"Comprobar entorno local"}</button>
              <small role="status">{checking?"Detectando herramientas locales.":status?"Comprobación local completada.":"Solo se comprueba si tú pulsas el botón."}</small>
            </div>
            <div className="first-run-tool-list">
              {tools.map(({id,label,detail})=><div className="first-run-tool" key={id}>
                <div><b>{label}</b><small>{detail}</small>
                {id==="ollama"&&status&&<small>{status.service==="available"?(status.count===null?"Inventario sin comprobar":status.count+" modelos locales candidatos"):"Servicio local no disponible"}</small>}
                {id==="ollama"&&status?.service==="available"&&status.count===0&&<small>Descarga un modelo desde Ollama según la RAM disponible.</small>}
                </div>
                <span className={"first-run-tool-status "+(status?.commands[id]===true?"detected":status?.commands[id]===false?"missing":"unknown")}>{statusLabel(status?.commands[id])}</span>
                <button type="button" aria-label={(id==="git"||id==="ollama"?"Descargar ":"Instalación oficial de ")+label} disabled={!!linkBusy||saving} onClick={()=>void official(id)}><ExternalLink size={14} aria-hidden="true"/> {id==="git"||id==="ollama"?"Descargar":"Cómo instalar"}</button>
              </div>)}
            </div>
            {error&&<p role="alert" className="first-run-error">{error}</p>}
            <p className="first-run-hint">No se instala software, inicia sesión, consulta cuota ni ejecuta un modelo automáticamente. Las conexiones y cuentas se gestionan desde Agentes.</p>
          </div>}
          {step===2 && <div className="first-run-content">
            <div className="first-run-ready-icon" aria-hidden="true"><Check size={30}/></div>
            <h1 ref={heading} tabIndex={-1}>Tu espacio está listo</h1>
            <p className="first-run-lead">Elige dónde empezar. La conexión de cada agente y las acciones externas requieren tu autorización.</p>
            <fieldset className="first-run-destinations">
              <legend>¿Dónde quieres empezar?</legend>
              <label className={destination===10?"selected":""}><input type="radio" name="initial-destination" aria-label="Abrir Equipo" checked={destination===10} onChange={()=>setDestination(10)}/><div><b>Abrir Equipo</b><small>Crea perfiles, espacios y conversaciones.</small></div><ChevronRight size={17} aria-hidden="true"/></label>
              <label className={destination===1?"selected":""}><input type="radio" name="initial-destination" aria-label="Ir a Agentes" checked={destination===1} onChange={()=>setDestination(1)}/><div><b>Ir a Agentes</b><small>Consulta las guías para conectar tus IA.</small></div><ChevronRight size={17} aria-hidden="true"/></label>
            </fieldset>
            <label className="first-run-hint" style={{display:"flex",alignItems:"flex-start",gap:8,cursor:"pointer",marginTop:12}}>
              <input type="checkbox" checked={authorizeCli} onChange={e=>setAuthorizeCli(e.target.checked)} style={{marginTop:3}}/>
              <span>Autorizar Codex/Antigravity y preparar mis agentes detectados (listo para chatear en Inicio al finalizar).</span>
            </label>
            <p className="first-run-hint">Esto no acredita que una cuenta, cuota o modelo esté conectado.</p>
          </div>}
        </main>
        <footer className="first-run-footer">
          <button type="button" disabled={step===0||saving} onClick={()=>setStep(s=>Math.max(0,s-1))}><ArrowLeft size={16}/> Volver</button>
          <small>{saving?"Guardando configuración…":"Tus preferencias se guardan en este equipo."}</small>
          {step<2?<button type="button" className="primary" onClick={()=>setStep(s=>s+1)} disabled={saving}>Continuar <ArrowRight size={16}/></button>:<button type="button" className="primary" onClick={()=>void finish(false)} disabled={saving}>Finalizar configuración <Check size={16}/></button>}
        </footer>
      </section>
    </div>
  );
}
