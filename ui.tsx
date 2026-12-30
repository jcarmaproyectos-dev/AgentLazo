import { useRef, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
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
import { TeamPanel } from "./team-panel";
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
const pages = [
  "Panel",
  "Agentes",
  "Proyectos",
  "Tareas",
  "Historial",
  "Analíticas",
  "Ajustes",
  "IA local",
  "Skills",
  "Espacios",
  "Equipo",
];
const icons = [
  LayoutDashboard,
  Bot,
  FolderGit2,
  Columns3,
  History,
  ChartNoAxesCombined,
  Settings,
  Cpu,
  BookOpen,
  Layers,
  Bot,
];
const name = (id: string) => (id === "codex" ? "Codex" : "Antigravity");
const stamp = (n: number) =>
  n
    ? new Date(n).toLocaleString("es", {
        dateStyle: "short",
        timeStyle: "short",
      })
    : "—";
const pct = (n: number) =>
  n == null || n < 0 ? "—" : Number(n.toFixed(1)) + "%";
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
    [page, go] = useState(10),
    [modal, show] = useState(""),
    [msg, say] = useState(""),
    [busy, spin] = useState(false),
    [agent, choose] = useState("codex"),
    [project, select] = useState(""),
    [detail, view] = useState<Data>({}),
    [note, write] = useState(""),
    [diff, see] = useState(""),
    [cfg, edit] = useState<Data>({}),
    [recommended, suggest] = useState<Data>();
  const [pending, waitFor] = useState("");
  const [firstRunDismissed, dismissFirstRun] = useState(false);
  const [firstRunWarning, warnFirstRun] = useState("");
  const firstRunPending = d?.firstRunRequired === true && !firstRunDismissed;
  const call = window.bridge.call;
  const read = async () => set(await call("state"));
  async function act(op: string, x: Data = {}, success?: string) {
    try {
      const y = await call(op, x);
      await read();
      if (success) say(success);
      return y ?? true;
    } catch (e) {
      say(String(e).split("Error: ").pop() || "Error");
      return false;
    }
  }
  useEffect(() => {
    read();
    const i = setInterval(read, 2500);
    return () => clearInterval(i);
  }, []);
  useEffect(() => {
    if (msg) {
      const i = setTimeout(() => say(""), 6500);
      return () => clearTimeout(i);
    }
  }, [msg]);
  useEffect(() => {
    if (d) edit(d.config);
  }, [page, JSON.stringify(d?.config)]);
  useEffect(() => {
    if (!project && d?.projects.length) select(d.projects[0].id);
  }, [d]);
  useEffect(() => {
    if (!firstRunPending && project && page === 2) act("inspect", { project }).then(view);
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
  if (!d) return <main>Abriendo AgentLazo…</main>;
  if (firstRunPending) {
    async function completeFirstRun(theme: FirstRunTheme | null, destination: FirstRunDestination) {
      let timer: number | undefined;
      try {
        const fresh = await Promise.race([
          (async () => {
            if (await call("firstRunComplete", { theme }) !== true) throw Error();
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
  const { tasks, projects, providers, history, config, rank, requests } = d;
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
    } catch (e) {say(String(e).split("Error: ").pop()||"Tarea no disponible");}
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
                      width: r.remaining == null ? "0%" : pct(r.remaining),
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
                    style={{ left: pace.expectedRemaining + "%" }}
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
    <div className={"shell " + config.theme+(page===10?" alz-team-shell":"")}>
      <aside>
        <div className="brand alz-brand"><img src="./agentlazo-logo.svg" alt="" /><div>AgentLazo<small>Espacio de agentes</small></div></div>
        <button className="primary alz-new-work" onClick={projects.length ? create : link}><Plus size={16}/> {projects.length ? "Nuevo trabajo" : "Vincular proyecto"}</button>
        {[["TRABAJO",[10,0,9,3,7]], ["RECURSOS",[1,8,2]], ["SEGUIMIENTO",[4,5,6]]].map(([group,indices]) => <div key={String(group)} className="alz-nav-group"><label>{group}</label>{(indices as number[]).map(i=>{const Icon=icons[i];return <button key={pages[i]} className={page===i?"selected":""} onClick={()=>go(i)} aria-current={page===i?"page":undefined}><Icon size={17}/>{pages[i]}{i===3&&!!todo.length&&<small>{todo.length}</small>}</button>})}</div>)}
        {projects.length>0&&<div className="alz-nav-group alz-projects"><label>PROYECTOS VINCULADOS</label>{projects.slice(0,5).map(p=><button key={p.id} title={p.name} onClick={()=>{select(p.id);go(2)}}><FolderGit2 size={15}/><span>{p.name}</span></button>)}</div>}
        <div className="grow" />
        <div className="local">
          <ShieldCheck size={18} />
          <div>
            Datos locales · Beta<small>AgentLazo 0.21</small>
          </div>
        </div>
        <button onClick={switchTheme}>
          {config.theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}Tema{" "}
          {config.theme === "dark" ? "claro" : "oscuro"}
        </button>
      </aside>
      <div className="body">
        <header>
          <span className="grow">{pages[page]}</span>
          {running.length > 0 && (
            <button className="danger" onClick={() => act("stopAll")}>
              <Square size={13} />
              Detener todo
            </button>
          )}
          {page<7&&<><button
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
        <main className={page===10?"team-page":page === 7 ? "local-page" : (page===8||page===9) ? "skills-page" : undefined}>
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
          {page === 0 &&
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
          {page === 1 && <OnboardingPanel call={call} act={act} go={go}/>}
          {!!requests.length && (
            <section>
              <h3>Solicitudes MCP · {requests.length}</h3>
              {requests.map((a) => (
                <div key={a.key}>
                  <p>
                    {projects.find((p) => p.id === a.project)?.name} · {a.name}{" "}
                    · {a.id} · {a.agent}
                  </p>
                  <pre>{a.text}</pre>
                  <div className="row">
                    {[false, true].map((accept) => (
                      <button
                        key={String(accept)}
                        onClick={() => act("request", { key: a.key, accept })}
                      >
                        {accept ? "Aceptar" : "Rechazar"}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          )}
          {page === 0 && (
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
          {page <= 1 && (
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
          {page === 0 && (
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
          {page === 2 && (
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
          {page === 3 && (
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
          {(page === 4 || page === 5) && (
            <Reports
              analytics={page === 5}
              revision={d.revision}
              projects={projects}
              tasks={tasks}
              open={open}
            />
          )}
          {page === 6 && cfg.thresholds && (
            <section>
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
              <label>Umbrales de cuota restante (%)</label>
              <div className="row">
                {cfg.thresholds.map((v: number, i: number) => (
                  <input
                    key={i}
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
                  />
                ))}
              </div>
              <p>
                El modo automático requiere autorización para ambos proveedores
                por tarea. Máximo tres traspasos.
              </p>
              <button
                className="primary"
                onClick={() => act("config", cfg, "Preferencias guardadas")}
              >
                Guardar cambios
              </button>
            </section>
          )}
          <div hidden={page !== 7}><LocalPanel active={page === 7} /></div>
          <div hidden={page!==8&&page!==9} className="alz-sk-host"><SkillsPanel active={page===8||page===9} view={page === 9 ? "workspaces" : "skills"} /></div>
          <div hidden={page!==10} className="alz-team-host"><TeamPanel active={page===10} openClassic={go} openClassicTask={openClassicTask}/></div>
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
      {msg && (
        <button className="toast" aria-live="polite" onClick={() => say("")}>
          {msg}
          <X size={14} />
        </button>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<><App /><LaunchSplash /></>);
