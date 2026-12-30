import {NoticeContext,useNoticeCenter} from "./notifications";
import { useRef, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Users, SlidersHorizontal, Gauge, Timer, Palette, Save,
  LayoutDashboard,
  Bot,
  FolderGit2,
  Columns3,
  History,
  ChartNoAxesCombined,
  Settings,
  Plus,
  RefreshCw,
  Square,
  ArrowUpRight,
  ArrowRight,
  GitBranch,
  Command,
  ShieldCheck,
  Sparkles,
  Sun,
  Moon,
  X,
  Clock3,
  Terminal,
  PlugZap,
  CheckCircle2,
  PauseCircle,
  Inbox,
  Activity,
  ChevronRight,
  Cpu,
  BookOpen,
  Layers,
} from "lucide-react";
import "./ui.css";
import { LocalPanel } from "./local-panel";
import { SkillsPanel } from "./skills-panel";
import { TeamPanel, type Catalog, type LocalCache } from "./team-panel";
import { OnboardingPanel } from "./onboarding-panel";
import { Reports, remainingTime, quotaName, weeklyPace } from "./reports";
import "./lazo.css";
import { LaunchSplash } from "./launch-splash";
import { FirstRunPanel, type FirstRunTheme, type FirstRunDestination } from "./first-run-panel";
type Data = Record<string, any>;
type Task = Data & {
  id: string;
  goal: string;
  status: string;
  project: string;
  agent: string;
};
type Provider = Data & { id: string; rows?: Data[]; models?: string[] };
type State = {
  revision: number;
  firstRunRequired?: boolean;
  cachedCli?: Catalog["cli"];
  cachedLocal?: LocalCache;
  tasks: Task[];
  projects: Data[];
  rank: Data[];
  requests: Data[];
  history: Data[];
  config: Data;
  providers: Provider[];
  dir: string;
};
declare global {
  interface Window {
    bridge: {
      onPage: (cb: (page: number) => void) => () => void;
      call: (op: string, x?: Data) => Promise<any>;
    };
  }
}
import { Orbit, pages } from "./orbit";
import { RESET_LAYOUT_EVENT } from "./resize-handle";
const name = (id: string) => (id === "codex" ? "Codex" : "Antigravity");
const stamp = (n: number) =>
  n
    ? new Date(n).toLocaleString("es", {
        dateStyle: "short",
        timeStyle: "short",
      })
    : "—";
const pct = (n: number) =>
  !Number.isFinite(n) || n < 0 ? "—" : Number(n.toFixed(1)) + "%";
const active = (t: Task) =>
  ["En curso", "Preparando", "En cola"].includes(t.status);
function Logo({ id }: { id: string }) {
  return (
    <div className={"logo " + id}>
      {id === "codex" ? (
        <Terminal size={24} />
      ) : (
        <svg width="26" height="26" viewBox="0 0 26 26">
          <path
            d="M2 21C9 21 9 5 13 5S17 21 24 21"
            fill="none"
            stroke="currentColor"
            strokeWidth="4"
            strokeLinecap="round"
          />
        </svg>
      )}
    </div>
  );
}
function Reply({
  t,
  enabled,
  send,
}: {
  t: Task;
  enabled: boolean;
  send: (x: Data) => Promise<any>;
}) {
  const [target, to] = useState(t.agent),
    [text, write] = useState(""),
    [mcp, permit] = useState(false),
    [busy, wait] = useState(false);
  const [turns, setTurns] = useState(1);
  const chat = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (chat.current) chat.current.scrollTop = chat.current.scrollHeight;
  }, [t.result, t.messages?.length, t.status]);
  const route = Array.from({ length: turns }, (_, i) =>
    name(i % 2 ? (target === "agy" ? "codex" : "agy") : target),
  ).join(" → ");
  const messages: Data[] = [
    { author: "user", text: t.goal, at: t.created },
    ...(t.messages || []),
  ];
  if (
    t.result &&
    !(
      t.flow?.step > 1 &&
      t.status !== "En curso" &&
      t.messages?.at(-1)?.text === t.result
    )
  )
    messages.push({
      author: t.agent,
      text: t.result,
      at: t.updated,
      model: t.model,
    });
  return (
    <div className="conversation">
      <div ref={chat} className="thread" role="log">
        {messages.map((m, i) => (
          <div
            key={i}
            className={
              "line " +
              (m.author === "user"
                ? "mine"
                : m.author === "agy"
                  ? "google"
                  : "openai")
            }
          >
            <div className="bubble">
              <div className="by">
                <b>
                  {m.author === "user" ? "Tú" : name(m.author)}
                  {m.target ? " → " + name(m.target) : ""}
                </b>
                {m.model && <span>{m.model}</span>}
                <time>{stamp(m.at)}</time>
              </div>
              {m.text}
            </div>
          </div>
        ))}
        {active(t) && (
          <p className="activity">
            {name(t.agent)} · {t.status}
            {t.flow ? " · Turno " + t.flow.step + " de " + t.flow.total : ""}
          </p>
        )}
        {t.error && <p className="danger">{t.error}</p>}
      </div>
      {!active(t) && (
        <div className="composer">
          <div className="row">
            {["codex", "agy"].map((id) => (
              <button
                key={id}
                className={id === target ? "primary" : ""}
                onClick={() => to(id)}
              >
                {name(id)}
              </button>
            ))}
            <select
              aria-label="Modo de envío"
              value={turns}
              onChange={(e) => setTurns(+e.target.value)}
            >
              <option value={1}>Un turno</option>
              <option value={2}>Pasar trabajo · 2 turnos</option>
              <option value={3}>Ida y vuelta · 3 turnos</option>
            </select>
          </div>
          <textarea
            placeholder="Escribe tu respuesta o reparte el trabajo entre ambos…"
            value={text}
            maxLength={4000}
            onChange={(e) => write(e.target.value)}
          />
          {turns === 1 && target === "codex" && enabled && (
            <label>
              <input
                type="checkbox"
                style={{ width: "auto" }}
                checked={mcp}
                onChange={(e) => permit(e.target.checked)}
              />{" "}
              Consultar MCP (opcional, puede requerir aprobación)
            </label>
          )}
          <div className="row">
            <small className="grow">{route}</small>
            <button
              className="primary"
              disabled={!text.trim() || busy}
              onClick={async () => {
                wait(true);
                if (
                  await send({
                    target,
                    text,
                    id: t.id,
                    turns,
                    mcp: turns === 1 && mcp && enabled && target === "codex",
                  })
                ) {
                  write("");
                  permit(false);
                  setTurns(1);
                }
                wait(false);
              }}
            >
              {turns > 1 ? "Iniciar intercambio" : "Enviar a " + name(target)}{" "}
              <ArrowUpRight size={15} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
function App() {
  const [d, set] = useState<State>(),
    [page, setPage] = useState(10),
    [agentsTab, setAgentsTab] = useState<"agentes" | "resumen" | "tareas">("agentes"),
    [projectsTab, setProjectsTab] = useState<"espacios" | "repos">("espacios"),
    [analyticsTab, setAnalyticsTab] = useState<"metricas" | "historial">("metricas");
  const go = (next: number) => {
    if (next === 0) { setAgentsTab("resumen"); setPage(1); return; }
    if (next === 3) { setAgentsTab("tareas"); setPage(1); return; }
    if (next === 9) { setProjectsTab("espacios"); setPage(2); return; }
    if (next === 4) { setAnalyticsTab("historial"); setPage(5); return; }
    setPage(next);
  };
  const
    [modal, show] = useState(""),
    [busy, spin] = useState(false),
    [agent, choose] = useState("codex"),
    [project, select] = useState(""),
    [detail, view] = useState<Data>({}),
    [note, write] = useState(""),
    [diff, see] = useState(""),
    [cfg, edit] = useState<Data>({}),
    [recommended, suggest] = useState<Data>();
  const [pending, waitFor] = useState("");
  const [loadError, setLoadError] = useState("");
  const stateRevRef = useRef(-1);
  const [firstRunDismissed, dismissFirstRun] = useState(false);
  const [firstRunWarning, warnFirstRun] = useState("");
  const firstRunPending = d?.firstRunRequired === true && !firstRunDismissed;
  const call = window.bridge.call;
  const read = async () => {
    try {
      const next = await call("state");
      if (!next || typeof next !== "object") throw Error("Estado vacío");
      const rev = Number(next.revision);
      if (!Number.isFinite(rev) || rev >= stateRevRef.current) {
        if (Number.isFinite(rev)) stateRevRef.current = rev;
        set(next);
      }
      setLoadError("");
    } catch (e) {
      setLoadError(String(e).split("Error: ").pop() || "No se pudo cargar el estado de AgentLazo");
    }
  };
  const center=useNoticeCenter(firstRunPending?undefined:d,page,read);
  const say=(body:string)=>center.notify("info","AgentLazo",body);
  async function act(op: string, x: Data = {}, success?: string) {
    try {
      if((op==="run"||op==="reply")&&!(await center.reviewTask(x.id,op==="reply"?x:undefined)))return false;
      const y = await call(op, x);
      await read();
      if (success && y!==false) center.notify("success",op==="config"?"Ajustes":"AgentLazo",success);
      if(op==="run"||op==="reply")center.notify(y===false?"cancel":"info","Tareas",y===false?"El agente no ha recibido autorización.":"Solicitud registrada. Consulta el estado en Tareas.");
      return y ?? true;
    } catch (e) {
      center.notify("error","AgentLazo",String(e).split("Error: ").pop() || "Error");
      return false;
    }
  }
  useEffect(() => {
    void read();
    const i = setInterval(() => { void read(); }, 2500);
    return () => clearInterval(i);
  }, []);
  useEffect(() => {
    if (d) edit(d.config);
  }, [page, JSON.stringify(d?.config)]);
  useEffect(() => {
    if (!project && d?.projects.length) select(d.projects[0].id);
  }, [d]);
  useEffect(() => {
    if (firstRunPending || !project || page !== 2) return;
    let alive = true;
    act("inspect", { project }).then((res) => {
      if (alive && res && typeof res === "object") view(res);
    });
    return () => { alive = false; };
  }, [project, page, firstRunPending]);
  useEffect(
    () =>
      window.bridge.onPage((i) => {
        show("");
        go(i);
      }),
    [],
  );
  useEffect(() => {
    document.querySelector("main")?.scrollTo(0, 0);
  }, [page]);
  if (!d)
    return loadError ? (
      <main>
        <section>
          <h3>No se pudo abrir AgentLazo</h3>
          <p>{loadError}</p>
          <button className="primary" onClick={() => void read()}>Reintentar</button>
        </section>
      </main>
    ) : (
      <main>Abriendo AgentLazo…</main>
    );
  if (firstRunPending) {
    async function completeFirstRun(theme: FirstRunTheme | null, destination: FirstRunDestination, authorizeCli?: boolean) {
      let timer: number | undefined;
      try {
        const fresh = await Promise.race([
          (async () => {
            if (await call("firstRunComplete", { theme }) !== true) throw Error();
            if (authorizeCli === true) {
              await call("setCliAuthorization", { authorized: true }).catch(() => {});
              await call("groupsQuickSetup", {}).catch(() => {});
            }
            const next: State = await call("state");
            if (next?.firstRunRequired !== false) throw Error();
            return next;
          })(),
          new Promise<never>((_, reject) => {
            timer = window.setTimeout(() => reject(Error()), 8000);
          }),
        ]);
        set(fresh);
      } catch {
        warnFirstRun("No se pudo guardar o verificar la configuración inicial. Puedes continuar en esta sesión; puede volver a aparecer la próxima vez que abras AgentLazo.");
      } finally {
        if (timer !== undefined) window.clearTimeout(timer);
        go(destination);
        dismissFirstRun(true);
      }
    }
    return <FirstRunPanel theme={d.config.theme === "dark" ? "dark" : "light"} call={call} complete={completeFirstRun}/>;
  }
  const { tasks, projects, providers, history, config, rank } = d;
  const best = rank.find((r) => r.ready),
    current = tasks.find((t) => t.id === modal),
    proj = projects.find((p) => p.id === project),
    running = tasks.filter(active),
    todo = tasks.filter(
      (t) => !active(t) && !["Completada", "Cancelada"].includes(t.status),
    ),
    done = tasks.filter((t) => t.status === "Completada");
  const open = (t: Task) => {
    write(t.note || "");
    see("");
    show(t.id);
  };
  async function openClassicTask(id:string) {
    try {
      const current:State=await call("state");
      const t=current.tasks.find(x=>x.id===id);
      if(!t)throw Error("La tarea clásica no se puede verificar");
      set(current);go(3);open(t);
    } catch (e) {center.notify("error","AgentLazo",String(e).split("Error: ").pop()||"Tarea no disponible");}
  }
  async function link() {
    const p = await act("link");
    if (p?.id) {
      select(p.id);
      go(2);
    }
  }
  function create() {
    if (!projects.length) {
      go(2);
      say("Primero vincula un repositorio Git");
      return;
    }
    choose(best?.agent || "codex");
    suggest(best);
    show("new");
  }
  function card(p: Provider) {
    const status = p.connectionState || {session:"unknown",quota:"unknown",ready:false};
    const label = status.quota === "previous" ? "Dato anterior" : status.quota === "verified" ? "Cuota consultada" : "Sin verificar";
    return (
      <section className="provider" key={p.id}>
        <div className="row">
          <Logo id={p.id} />
          <div className="grow">
            <h3>{name(p.id)}</h3>
            <small>{p.version || "Versión sin comprobar"}</small>
          </div>
          <span className={"badge " + (status.quota === "verified" ? "ok" : "warn")}>{label}</span>
        </div>
        {!p.rows?.length && (
          <div className="emptyQuota">
            <b>—</b>
            <div className="track" />
            <p>{p.error ? "No se pudo consultar la sesión o la cuota. Revisa la CLI e inténtalo manualmente." : "Pulsa Comprobar sesión y cuota para consultar el proveedor."}</p>
          </div>
        )}
        {p.rows?.map((r) => {
          const c = config.thresholds.findIndex(
            (v: number) => r.remaining >= v,
          );
          const pace = weeklyPace(r);
          return (
            <div key={r.id} className="quota">
              <div className="row">
                <strong className="grow">{quotaName(p.id, r)}</strong>
                <b>{pct(r.remaining)}</b>
              </div>
              <div className="trackWrap">
                <div className="track">
                  <div
                    style={{
                      width: Number.isFinite(r.remaining)
                        ? Math.max(0, Math.min(100, Number(r.remaining))) + "%"
                        : "0%",
                      background:
                        r.remaining === 0
                          ? "#aaa"
                          : ["#4cccc0", "#e6bb57", "#fb9044", "#ed6868"][c] ||
                            "#e14870",
                    }}
                  />
                </div>
                {pace && (
                  <span
                    className={"paceMark " + pace.status}
                    style={{ left: Math.max(0, Math.min(100, pace.expectedRemaining)) + "%" }}
                    title={`Referencia semanal (~14.3%/día): debería quedar ${pct(pace.expectedRemaining)} (${pct(pace.expectedUsed)} usado)`}
                  />
                )}
              </div>
              <small>
                {r.remaining == null
                  ? "Sin porcentaje"
                  : pct(100 - r.remaining) + " usado"}{" "}
                · {remainingTime(r.reset)}
              </small>
              {pace && (
                <div className="pace">
                  <span className={"paceTag " + pace.status}>
                    {pace.status === "over"
                      ? "Por encima (+" + Number(pace.diff.toFixed(1)) + "%)"
                      : pace.status === "under"
                        ? "Por debajo (" + Number(pace.diff.toFixed(1)) + "%)"
                        : "En ritmo"}
                  </span>
                  <small>
                    Ideal hoy: ~{pct(pace.expectedUsed)} usado ·{" "}
                    {pace.lastDay
                      ? "Último día: " +
                        pct(pace.dailyRecommended) +
                        " disponible hoy"
                      : (pace.status === "over" ? "Ajustar a ~" : "Margen: ~") +
                        pct(pace.dailyRecommended) +
                        "/día (" +
                        Number(pace.daysLeft.toFixed(1)) +
                        " d)"}
                  </small>
                </div>
              )}
            </div>
          );
        })}
        {status.quota === "previous" && <p>Lectura anterior. No acredita cuota ni sesión actual.</p>}
        {status.session === "queried" && <p>Metadatos del proveedor consultados. {status.ready ? "Supera el umbral configurado." : "Cuota desconocida, agotada o bajo el umbral."} Cada tarea requiere autorización.</p>}
        {p.error && p.rows && <p>La última consulta no se pudo completar.</p>}
        <footer>
          <span>
            <Clock3 size={13} /> {p.at ? stamp(p.at) : "Sin lectura"}
          </span>
          {page === 0 ? (
            <button className="link" onClick={() => go(1)}>
              Ver agente <ArrowUpRight size={14} />
            </button>
          ) : (
            <small>{p.version}</small>
          )}
        </footer>
        {page === 1 && (
          <>
            <h4>Capacidades del adaptador</h4>
            <p>{p.capabilities.join(" · ")}</p>
            <h4>{status.session==="queried" ? "Modelos anunciados" : "Modelos de la última lectura (no vigentes)"}</h4>
            <p>{p.models?.join(" · ") || "Sin lista disponible"}</p>
            <h4>Cuenta y acceso</h4>
            <p>AgentLazo reutiliza tu sesión de la CLI. Inicia sesión tú mismo en Terminal o PowerShell; no compartas credenciales con la aplicación.</p>
            <pre>{p.id} login</pre>
            <div className="actions">
              <button onClick={() => act("download", { id: p.id })}>Instalación oficial ↗</button>
              <button onClick={() => act("onboardingCopy",{id:p.id},"Comando copiado. Pégalo en tu terminal.")}>Copiar comando de acceso</button>
              <button className="primary" disabled={!!pending||busy} onClick={async()=>{
                waitFor(p.id);
                try {await act("refresh",{id:p.id});} finally {waitFor("");}
              }}>{pending===p.id?"Consultando…":"Comprobar sesión y cuota"}</button>
              <button onClick={()=>go(10)}>Abrir Equipo</button>
            </div>
            <p>
              {p.id === "agy"
                ? "Usa Google y desactiva Use AI Credits en /config. El modo plan puede requerir continuación manual."
                : "Elige Iniciar sesión con ChatGPT. Desactiva los créditos adicionales en la cuenta."}
            </p>
          </>
        )}
      </section>
    );
  }
  const task = (t: Task) => (
    <button key={t.id} className="task" onClick={() => open(t)}>
      <div className="grow">
        <strong>{t.goal}</strong>
        <small>
          {projects.find((p) => p.id === t.project)?.name} ·{" "}
          {t.model || name(t.agent)} · P{t.priority}{" "}
          {t.dep ? "· Dependencia" : ""}
        </small>
      </div>
      <span className="badge">{t.status}</span>
      <ChevronRight size={15} />
    </button>
  );

  const events = (list: Data[]) =>
    list.length ? (
      list.map((h) => (
        <div className="event" key={h.seq}>
          <Activity size={15} />
          <div className="grow">
            <strong>{h.kind}</strong>
            <small>
              {h.data.agent ? name(h.data.agent) + " · " : ""}
              {h.data.goal || h.data.note}
            </small>
          </div>
          <small>{stamp(h.at)}</small>
        </div>
      ))
    ) : (
      <p>Aquí aparecerán las operaciones del proyecto.</p>
    );
  const switchTheme = () =>
    act("config", {
      ...config,
      theme: config.theme === "dark" ? "light" : "dark",
    });
  return (
    <div className={"shell " + config.theme+(page===10?" alz-team-shell":"")+(config.animations===false?" reduced-motion":"")+(config.density==="compact"?" alz-compact":"")}
      >
      {config.lavaBg !== false && (
        <div className="alz-lava-bg" aria-hidden="true">
          <span className="alz-lava-blob b1" />
          <span className="alz-lava-blob b2" />
          <span className="alz-lava-blob b3" />
        </div>
      )}
      <NoticeContext.Provider value={center.channel}>
      {page!==10&&<Orbit page={page} go={go} tasks={todo.length}/>}
      <div className="body">
        <header>
          <span className="grow">{pages[page]}</span>
          {page!==10&&<>
            {projects.length>0&&<select aria-label="Proyectos vinculados" value="" style={{maxWidth:160}} onChange={e=>{if(e.target.value){select(e.target.value);go(2)}}}>
              <option value="" disabled>Proyectos vinculados</option>
              {projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
            </select>}
            <button onClick={switchTheme} title="Cambiar tema" aria-label="Cambiar tema">{config.theme==="dark"?<Sun size={16}/>:<Moon size={16}/>}</button>
            {center.bell}
          </>}
          {running.length > 0 && (
            <button className="danger" onClick={() => act("stopAll")}>
              <Square size={13} />
              Detener todo
            </button>
          )}
          {page!==10&&<><button
            disabled={busy}
            onClick={async () => {
              spin(true);
              await act("refresh");
              spin(false);
            }}
          >
            <RefreshCw className={busy ? "animate-spin" : ""} size={15} />
            Actualizar
          </button>
          <button className="primary" onClick={projects.length ? create : link}>
            <Plus size={16} />
            {projects.length ? "Nueva tarea" : "Vincular proyecto"}
          </button></>}
        </header>
        <main className={page===10?"team-page":page === 6 ? "alz-settings-page" : page === 7 ? "local-page" : (page===8||page===9) ? "skills-page" : undefined}>
          <h1>{page === 0 ? "Resumen de actividad" : pages[page]}</h1>
          <p>
            {
              [
                "Cuotas disponibles y trabajo reciente en tus proyectos.",
                "Instala y comprueba las IA que quieras conectar.",
                "Autoriza solo repositorios de confianza. Cada tarea parte de un commit.",
                "Selecciona una tarea para revisar el progreso y transferir el trabajo.",
                "Busca cambios, revisa incidencias y vuelve a la tarea que las originó.",
                "Consulta cómo cambia tu cuota y cuánto trabajo completa cada agente.",
                "Preferencias locales y límites de ejecución.",
                "Chat privado, archivos y parámetros de tus modelos Ollama.",
                "Biblioteca compartida de habilidades.",
                "Espacios gestionados y asignación de skills.",
              ][page]
            }
          </p>
          {page === 1 && (
            <div className="alz-subtabs" role="tablist" aria-label="Secciones de Agentes">
              <button type="button" role="tab" aria-selected={agentsTab === "agentes"} onClick={() => setAgentsTab("agentes")}>Agentes y conexión</button>
              <button type="button" role="tab" aria-selected={agentsTab === "resumen"} onClick={() => setAgentsTab("resumen")}>Panel y resumen</button>
              <button type="button" role="tab" aria-selected={agentsTab === "tareas"} onClick={() => setAgentsTab("tareas")}>Tareas ({todo.length})</button>
            </div>
          )}
          {page === 2 && (
            <div className="alz-subtabs" role="tablist" aria-label="Secciones de Proyectos">
              <button type="button" role="tab" aria-selected={projectsTab === "espacios"} onClick={() => setProjectsTab("espacios")}>Espacios de trabajo</button>
              <button type="button" role="tab" aria-selected={projectsTab === "repos"} onClick={() => setProjectsTab("repos")}>Repositorios Git</button>
            </div>
          )}
          {page === 5 && (
            <div className="alz-subtabs" role="tablist" aria-label="Secciones de Analíticas">
              <button type="button" role="tab" aria-selected={analyticsTab === "metricas"} onClick={() => setAnalyticsTab("metricas")}>Métricas y cuotas</button>
              <button type="button" role="tab" aria-selected={analyticsTab === "historial"} onClick={() => setAnalyticsTab("historial")}>Historial</button>
            </div>
          )}
          {page === 1 && agentsTab === "resumen" &&
            (!projects.length ||
              !providers.some(p=>p.connectionState?.ready)) && (
              <section>
                <h3>Configura este equipo</h3>
                <p>
                  Elige una IA y comprueba su conexión. Para el trabajo con CLI vincula un repositorio de confianza; el chat con Ollama funciona sin Git. No es necesario registrar MCP.
                </p>
                <div className="actions">
                  <button onClick={() => go(1)}>
                    1 · Conectar agentes
                  </button>
                  <button className="primary" onClick={() => go(2)}>
                    2 · Vincular proyecto Git
                  </button>
                </div>
              </section>
            )}
          <div hidden={page !== 1 || agentsTab !== "agentes"}>
            <section aria-label="Autorización de CLIs" style={{marginBottom:16}}>
              <div className="row" style={{alignItems:"center",gap:12,flexWrap:"wrap"}}>
                <ShieldCheck size={18}/>
                <div className="grow">
                  <h3 style={{margin:0}}>Acceso automático a Codex y Antigravity</h3>
                  <p style={{margin:"4px 0 0"}}>
                    {config.cliAuthorized
                      ? "Autorizado: los modelos y cuotas se cargan automáticamente y puedes chatear en 1:1 o en grupo en 1 clic."
                      : "Autorízalo una sola vez para cargar modelos y cuotas automáticamente y escribir directo a Codex y Antigravity sin confirmaciones repetitivas."}
                  </p>
                </div>
                {config.cliAuthorized ? (
                  <>
                    <span className="badge ok">Autorizado</span>
                    <button disabled={busy} onClick={() => act("setCliAuthorization", { authorized: false }, "Autorización revocada.")}>
                      Revocar
                    </button>
                  </>
                ) : (
                  <button className="primary" disabled={busy} onClick={() => act("setCliAuthorization", { authorized: true }, "CLIs autorizadas. Cargando modelos y cuotas…")}>
                    Autorizar CLIs y cargar modelos
                  </button>
                )}
              </div>
            </section>
            <OnboardingPanel call={call} act={act} go={go}/>
          </div>
          {page === 1 && agentsTab === "resumen" && (
            <div className="stats">
              {[
                [Activity, "En ejecución", running.length],
                [PauseCircle, "Por resolver", todo.length],
                [CheckCircle2, "Completadas", done.length],
                [FolderGit2, "Proyectos", projects.length],
              ].map(([Icon, title, n]: any) => (
                <button
                  key={title}
                  onClick={() => go(title === "Proyectos" ? 2 : 3)}
                >
                  <Icon size={17} />
                  {title}
                  <b>{n}</b>
                </button>
              ))}
            </div>
          )}
          {page === 1 && agentsTab !== "tareas" && (
            <>
              <div className="row heading">
                <h2 className="grow">
                  {page ? "Integraciones" : "Cuota restante"}
                </h2>
                <small>Consulta manual · vigencia {config.minutes * 2} min</small>
              </div>
              <div className="grid2">{providers.map(card)}</div>
              <div className="recommend">
                <PlugZap size={21} />
                <div className="grow">
                  <strong>
                    {best
                      ? "Recomendación · " + name(best.agent)
                      : "Sin recomendación de agente"}
                  </strong>
                  <small>
                    {best
                      ? config.profile +
                        " · " +
                        pct(best.remaining) +
                        " disponible en el límite más ajustado"
                      : "Se necesita una lectura vigente con suficiente cuota."}
                  </small>
                </div>
                <button onClick={() => go(page ? 6 : 1)}>
                  {page ? "Preferencias" : "Configurar agentes"}
                  <ArrowRight size={14} />
                </button>
              </div>
            </>
          )}
          {page === 1 && agentsTab === "resumen" && (
            <div className="grid2">
              <section>
                <h3>Cola de trabajo</h3>
                {[...running, ...todo].slice(0, 4).map(task)}
                {!running.length && !todo.length && (
                  <div className="empty">
                    <Inbox />
                    <p>No hay tareas pendientes</p>
                    <button onClick={projects.length ? create : link}>
                      <Plus size={14} />
                      {projects.length ? "Crear tarea" : "Vincular repositorio"}
                    </button>
                  </div>
                )}
              </section>
              <section>
                <h3>Actividad reciente</h3>
                {events(history.slice(0, 4))}
              </section>
            </div>
          )}
          {page === 2 && projectsTab === "repos" && (
            <section>
              <div className="row">
                {projects.length > 0 && (
                  <select
                    value={project}
                    onChange={(e) => select(e.target.value)}
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
                <button onClick={link}>
                  <FolderGit2 size={16} />
                  Vincular repositorio
                </button>
                <button
                  onClick={async () => {
                    const p = await act("newRepo");
                    if (p?.id) {
                      select(p.id);
                      say("Repositorio creado en " + p.root);
                    }
                  }}
                >
                  Crear equipo local
                </button>
              </div>
              {proj && (
                <>
                  <h4>{proj.root}</h4>
                  <section>
                    <h3>Conexión compartida</h3>
                    <p>Conecta Codex y Antigravity desde Agentes. Puedes usar el equipo y este repositorio sin registrar MCP global. Para proteger otras instalaciones, esta preview no altera la configuración global de CLI.</p>
                    <div className="actions"><button onClick={()=>go(1)}>Conectar agentes</button><button className="primary" onClick={()=>go(10)}>Abrir Equipo</button></div>
                    {proj.connection && (
                      <>
                        <h4>
                          {proj.connection.name} · {stamp(proj.connection.at)}
                        </h4>
                        {["codex", "agy"].map((id) => (
                          <p key={id}>
                            {name(id)} ·{" "}
                            {proj.connection.registered.includes(id)
                              ? "Registro histórico"
                              : "Sin registro confirmado"}
                          </p>
                        ))}
                      </>
                    )}
                    <details>
                      <summary>Datos técnicos</summary>
                      <p>Identificador · {project}</p>
                      <p>Directorio de datos · {d.dir}</p>
                    </details>
                  </section>
                  <div className="row">
                    <GitBranch size={16} />
                    {detail?.branch} · {detail?.head?.slice(0, 10)}
                    <button onClick={() => act("openProject", { project })}>
                      Abrir carpeta
                    </button>
                    <button
                      onClick={() => act("inspect", { project }).then(view)}
                    >
                      Revisar Git
                    </button>
                  </div>
                  <pre>{detail?.changes || "Sin cambios detectados"}</pre>
                  {detail?.conflicts && (
                    <pre>Conflictos · {detail.conflicts}</pre>
                  )}
                  <h4>Memoria compartida</h4>
                  <p>{detail?.memory}</p>
                  <pre>{detail?.context || "Sin notas"}</pre>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await act("memo", {
                        project,
                        text: new FormData(e.currentTarget).get("text"),
                      });
                      view(await act("inspect", { project }));
                    }}
                  >
                    <textarea
                      key={project + detail?.state}
                      name="text"
                      defaultValue={detail?.state}
                      placeholder="Estado y siguientes pasos"
                    />
                    <button>Guardar estado</button>
                  </form>
                  <h4>Servidor MCP</h4>

                  <button disabled title="Registro global no disponible en esta preview">
                    {proj.mcp ? "Registro MCP histórico" : "MCP global no disponible"}
                  </button>
                  <small>La colaboración gestionada en Equipo no requiere este registro.</small>
                  <h4>Worktrees</h4>
                  {tasks
                    .filter((t) => t.project === project && t.dir)
                    .map(task)}
                </>
              )}
            </section>
          )}
          {page === 1 && agentsTab === "tareas" && (
            <div className="kanban">
              {[
                todo,
                running,
                tasks.filter((t) =>
                  ["Completada", "Cancelada"].includes(t.status),
                ),
              ].map((list, i) => (
                <section key={i}>
                  <h3>
                    {["Por resolver", "En curso", "Cerradas"][i]} ·{" "}
                    {list.length}
                  </h3>
                  {list.map(task)}
                  {!list.length && <p>Sin tareas</p>}
                </section>
              ))}
            </div>
          )}
          {page === 5 && (
            <Reports
              analytics={analyticsTab === "metricas"}
              revision={d.revision}
              projects={projects}
              tasks={tasks}
              open={open}
            />
          )}
          {page === 6 && cfg.thresholds && (
            <div className="alz-preferences">
              <section className="alz-appearance">
                <h2><Palette size={19}/>Apariencia</h2>
                <div className="alz-themes" role="group" aria-label="Tema de la aplicación">
                  {(["light","dark"] as const).map(t => (
                    <button key={t} className={"alz-choice "+t+"-sample"} aria-pressed={cfg.theme===t}
                      onClick={()=>edit({...cfg,theme:t})}>
                      <span className="alz-mini" aria-hidden="true"><i/><i/><i/></span>
                      <span>{t==="light"?<Sun size={16}/>:<Moon size={16}/>}
                        {t==="light"?"Claro":"Oscuro"}</span>
                      {cfg.theme===t && <CheckCircle2 size={17}/>}
                    </button>
                  ))}
                </div>
              </section>
              <section>
                <h2><ShieldCheck size={19}/>Autorización de CLIs</h2>
                <p>
                  {config.cliAuthorized
                    ? "Codex y Antigravity están autorizados para actualizar modelos/cuotas y responder directamente en chats."
                    : "Autoriza Codex y Antigravity una sola vez para evitar confirmaciones repetitivas en cada consulta o mensaje."}
                </p>
                <div className="actions">
                  {config.cliAuthorized ? (
                    <button disabled={busy} onClick={() => act("setCliAuthorization", { authorized: false }, "Autorización de CLIs revocada.")}>
                      Revocar autorización
                    </button>
                  ) : (
                    <button className="primary" disabled={busy} onClick={() => act("setCliAuthorization", { authorized: true }, "CLIs autorizadas. Cargando modelos y cuotas…")}>
                      Autorizar CLIs y cargar modelos
                    </button>
                  )}
                </div>
              </section>
              <section>
                <h2><SlidersHorizontal size={19}/>Agentes y traspasos</h2>
              {Object.entries({
                profile: [
                  "Equilibrado",
                  "Máxima inteligencia",
                  "Máxima velocidad",
                  "Máximo ahorro",
                  "Priorizar Codex",
                  "Priorizar Antigravity",
                  "Priorizar Gemini",
                  "Priorizar Claude",
                  "Personalizado",
                ],
                mode: ["Manual", "Semiautomático", "Automático"],
                preferred: ["codex", "agy"],
              }).map(([k, opts], i) => (
                <label key={k}>
                  {
                    [
                      "Perfil",
                      "Traspaso al alcanzar límites",
                      "Preferencia personalizada",
                    ][i]
                  }
                  <select
                    value={cfg[k]}
                    onChange={(e) => edit({ ...cfg, [k]: e.target.value })}
                  >
                    {opts.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
              ))}
              </section>
              <section>
                <h2><Timer size={19}/>Límites de ejecución</h2>
              {["minutes", "max", "timeout"].map((k, i) => (
                <label key={k}>
                  {
                    [
                      "Actualización en minutos",
                      "Concurrencia (1–4)",
                      "Tiempo máximo en minutos",
                    ][i]
                  }
                  <input
                    type="number"
                    value={cfg[k]}
                    onChange={(e) => edit({ ...cfg, [k]: +e.target.value })}
                  />
                </label>
              ))}
              </section>
              <section>
                <h2><Sparkles size={19}/>Experiencia e interfaz</h2>
                <label style={{display:"flex",alignItems:"center",gap:10,cursor:"pointer"}}>
                  <input type="checkbox" style={{width:"auto",height:"auto",margin:0}} checked={cfg.lavaBg !== false} onChange={(e) => edit({ ...cfg, lavaBg: e.target.checked })} />
                  Fondo degradado móvil (lámpara de lava)
                </label>
                <label style={{display:"flex",alignItems:"center",gap:10,cursor:"pointer"}}>
                  <input type="checkbox" style={{width:"auto",height:"auto",margin:0}} checked={cfg.animations !== false} onChange={(e) => edit({ ...cfg, animations: e.target.checked })} />
                  Animaciones en todas las pestañas
                </label>
                <label style={{display:"flex",alignItems:"center",gap:10,cursor:"pointer"}}>
                  <input type="checkbox" style={{width:"auto",height:"auto",margin:0}} checked={cfg.sendOnEnter !== false} onChange={(e) => edit({ ...cfg, sendOnEnter: e.target.checked })} />
                  Enviar mensajes con Enter (Shift+Enter para nueva línea)
                </label>
                <label style={{display:"flex",alignItems:"center",gap:10,cursor:"pointer"}}>
                  <input type="checkbox" style={{width:"auto",height:"auto",margin:0}} checked={cfg.quietNotifications !== false} onChange={(e) => edit({ ...cfg, quietNotifications: e.target.checked })} />
                  Avisos rutinarios solo en la campanita
                </label>
                <label style={{display:"flex",alignItems:"center",gap:10,cursor:"pointer"}}>
                  <input type="checkbox" style={{width:"auto",height:"auto",margin:0}} checked={cfg.autoApproveTools === true} onChange={(e) => edit({ ...cfg, autoApproveTools: e.target.checked })} />
                  Aceptar automáticamente futuras solicitudes de lectura y advertencias
                </label>
                <label>
                  Densidad visual
                  <select value={cfg.density === "compact" ? "compact" : "comfortable"} onChange={(e) => edit({ ...cfg, density: e.target.value })}>
                    <option value="comfortable">Cómoda</option>
                    <option value="compact">Compacta</option>
                  </select>
                </label>
                <div className="actions" style={{marginTop:10}}>
                  <button type="button" onClick={() => {
                    for (const k of ["agentlazo.width.team.left","agentlazo.width.team.right","agentlazo.width.lp.left","agentlazo.width.lp.right","agentlazo.width.sk.left"]) {
                      try { localStorage.removeItem(k); } catch {}
                    }
                    window.dispatchEvent(new Event(RESET_LAYOUT_EVENT));
                    say("Anchos de barras laterales restaurados.");
                  }}>Restaurar anchos de paneles</button>
                </div>
              </section>
              <section className="alz-thresholds">
                <h2><Gauge size={19}/>Cuota restante</h2>
                <div className="alz-percentages">
                {cfg.thresholds.map((v: number, i: number) => (
                  <label key={i}><input
                    aria-label={`Umbral ${i+1} de cuota restante (%)`}
                    type="number"
                    value={v}
                    onChange={(e) =>
                      edit({
                        ...cfg,
                        thresholds: cfg.thresholds.map(
                          (n: number, j: number) =>
                            i === j ? +e.target.value : n,
                        ),
                      })
                    }
                  /><span>%</span></label>
                ))}
              </div>
              </section>
              <div className="alz-pref-actions">
              <p>
                El modo automático requiere autorización para ambos proveedores
                por tarea. Máximo tres traspasos.
              </p>
              <button
                className="primary"
                onClick={() => act("config", cfg, "Preferencias guardadas")}
              >
                <Save size={16}/> Guardar cambios
              </button>
              </div>
            </div>
          )}
          <div hidden={page !== 7}><LocalPanel active={page === 7} sendOnEnter={config.sendOnEnter !== false} /></div>
          <div hidden={page!==8 && !(page===2 && projectsTab==="espacios")} className="alz-sk-host"><SkillsPanel active={page===8 || (page===2 && projectsTab==="espacios")} view={page === 2 ? "workspaces" : "skills"} /></div>
          <div hidden={page!==10} className="alz-team-host"><TeamPanel active={page===10} openClassic={go} openClassicTask={openClassicTask} cachedCli={d.cachedCli} cachedLocal={d.cachedLocal} cliAuthorized={config.cliAuthorized === true} sendOnEnter={config.sendOnEnter !== false} autoApproveTools={config.autoApproveTools === true}/></div>
        </main>
      </div>
      {modal && (
        <div className="overlay">
          <section className={current ? "dialog chatDialog" : "dialog"}>
            <div className="row">
              <h2 className="grow">
                {current ? "Detalle de tarea" : "Nueva tarea"}
              </h2>
              <button aria-label="Cerrar" onClick={() => show("")}>
                <X size={15} />
              </button>
            </div>
            {modal === "new" && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const x = Object.fromEntries(new FormData(e.currentTarget));
                  if (await act("create", { ...x, project, agent })) {
                    show("");
                    go(3);
                  }
                }}
              >
                <label>
                  Proyecto
                  <select
                    value={project}
                    onChange={(e) => select(e.target.value)}
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Objetivo
                  <textarea
                    name="goal"
                    required
                    maxLength={4000}
                    placeholder="Describe el trabajo que se debe realizar"
                  />
                </label>
                <label>
                  Criterios de aceptación
                  <input name="criteria" />
                </label>
                <div className="row">
                  {["type", "priority", "complexity"].map((k, i) => (
                    <label className="grow" key={k}>
                      {["Tipo", "Prioridad", "Complejidad"][i]}
                      <select
                        name={k}
                        defaultValue={i ? 2 : "Desarrollo"}
                        onChange={async (e) => {
                          const f = new FormData(e.target.form!);
                          const choice = (
                            await call("rank", {
                              type: f.get("type"),
                              complexity: Number(f.get("complexity")),
                            })
                          ).find((r: Data) => r.ready);
                          suggest(choice);
                        }}
                      >
                        {(i
                          ? ["Baja", "Media", "Alta"]
                          : [
                              "Desarrollo",
                              "Revisión",
                              "Pruebas",
                              "Diseño",
                              "Planificación",
                            ]
                        ).map((v, j) => (
                          <option value={i ? j + 1 : v} key={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                <label>
                  Depende de
                  <select name="dep">
                    <option value="">Sin dependencia</option>
                    {tasks
                      .filter((t) => t.project === project)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.goal.slice(0, 55)}
                        </option>
                      ))}
                  </select>
                </label>
                <div className="row">
                  <label className="grow">
                    Proveedor
                    <select
                      value={agent}
                      onChange={(e) => choose(e.target.value)}
                    >
                      {providers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {name(p.id)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grow">
                    Modelo
                    <select
                      name="model"
                      key={agent}
                      defaultValue={
                        recommended?.agent === agent ? recommended.model : ""
                      }
                    >
                      <option value="">Predeterminado de la CLI</option>
                      {providers
                        .find((p) => p.id === agent)
                        ?.models?.map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                    </select>
                  </label>
                </div>
                <p>
                  {recommended
                    ? "Sugerencia · " +
                      name(recommended.agent) +
                      " · " +
                      recommended.avg.toFixed(1) +
                      " min estimados"
                    : "Sin cuota confirmada. Puedes preparar una tarea sin ejecutarla."}
                </p>
                <button className="primary">Crear tarea</button>
              </form>
            )}
            {current && (
              <>
                <small>
                  {name(current.agent)} · {current.status}{" "}
                  {current.flow
                    ? " · " + current.flow.step + "/" + current.flow.total
                    : ""}
                </small>
                {current.groupOrigin ? <p className="lp-notice">Tarea de equipo. La ejecución requiere aprobación individual; no se cambia de destinatario ni se transfiere automáticamente.</p> : <Reply
                  key={current.id}
                  t={current}
                  enabled={
                    !!projects.find((p) => p.id === current.project)?.mcp
                  }
                  send={(x) => act("reply", x)}
                />}
                <details open={active(current) || undefined}>
                  <summary>Detalles, checkpoints y acciones</summary>
                  <p>
                    {current.id} · {current.criteria} · {current.progress}
                  </p>
                  {current.dep && (
                    <p>
                      Depende de {tasks.find((t) => t.id === current.dep)?.goal}
                    </p>
                  )}
                  {current.dir && <p>{current.dir}</p>}
                  {current.checkpoint && (
                    <p>
                      Checkpoint · {stamp(current.checkpoint)} · {current.ref}
                    </p>
                  )}
                  <textarea
                    placeholder="Decisiones, pruebas y siguientes pasos"
                    value={note}
                    onChange={(e) => write(e.target.value)}
                  />
                  <div className="actions">
                    {(active(current)
                      ? ["pause", "cancel"]
                      : ["run", "checkpoint", "handoff", "complete", "cancel"]
                    )
                      .concat(
                        ["copy"],
                        current.dir
                          ? ["open", "diff", "integrate"]
                          : ["prepare"],
                      )
                      .filter(
                        (op) =>
                          current.status !== "Completada" ||
                          !["run", "cancel", "complete"].includes(op),
                      )
                      .filter((op) => !current.groupOrigin || !["checkpoint","handoff","complete","integrate","prepare"].includes(op))
                      .map((op) => (
                        <button
                          key={op}
                          className={op === "run" ? "primary" : ""}
                          onClick={async () => {
                            const v = await act(
                              op,
                              {
                                id: current.id,
                                note,
                                target:
                                  current.agent === "codex" ? "agy" : "codex",
                              },
                              op === "copy"
                                ? "Instrucciones copiadas"
                                : undefined,
                            );
                            if (op === "diff") see(v || "Sin diferencias");
                          }}
                        >
                          {
                            (
                              {
                                run: current.checkpoint
                                  ? "Reanudar"
                                  : "Ejecutar",
                                pause: "Pausar",
                                cancel: "Cancelar",
                                handoff:
                                  "Transferir a " +
                                  name(
                                    current.agent === "codex" ? "agy" : "codex",
                                  ),
                                checkpoint: "Guardar checkpoint",
                                complete: "Marcar completada",
                                copy: "Copiar instrucciones",
                                diff: "Ver diferencias",
                                prepare: "Preparar worktree",
                                open: "Abrir worktree",
                                integrate: "Integrar rama",
                              } as Data
                            )[op]
                          }
                        </button>
                      ))}
                  </div>
                  {diff && <pre>{diff}</pre>}
                </details>
              </>
            )}
          </section>
        </div>
      )}
      {firstRunWarning && (
        <div className="toast first-run-warning" role="alert">
          <span>{firstRunWarning}</span>
          <button type="button" onClick={() => warnFirstRun("")} aria-label="Cerrar aviso de configuración"><X size={14}/></button>
        </div>
      )}
      {center.layer}
      </NoticeContext.Provider>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<><App /><LaunchSplash /></>);
