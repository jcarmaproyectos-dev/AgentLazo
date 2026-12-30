import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  GitBranch,
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Search,
  CheckCircle2,
} from "lucide-react";
type Row = Record<string, any>;
const agent = (s: string) =>
  s === "agy" ? "Antigravity" : s === "codex" ? "Codex" : "AgentBridge";
const num = (n: number) =>
  n.toLocaleString("es-ES", { maximumFractionDigits: 2 });
const pct = (n: number) => num(n) + " %";
const date = (t: number) =>
  new Date(t).toLocaleString("es-ES", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
const day = (t: number) =>
  new Date(t).toLocaleDateString("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
function duration(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return "<1 s";
  const totalSec = Math.round(ms / 1000),
    min = Math.floor(totalSec / 60),
    sec = totalSec % 60;
  return min >= 60
    ? Math.floor(min / 60) + " h " + (min % 60) + " min"
    : min
      ? min + " min " + sec + " s"
      : totalSec + " s";
}
export interface WeeklyPace {
  daysLeft: number;
  expectedUsed: number;
  expectedRemaining: number;
  actualUsed: number;
  diff: number;
  status: "over" | "under" | "on";
  lastDay: boolean;
  dailyIdeal: number;
  dailyRecommended: number;
}
export function weeklyPace(r: Row, now = Date.now()): WeeklyPace | null {
  if (!/^(weekly|semanal)$/i.test(String(r?.window || ""))) return null;
  if (!Number.isFinite(r.remaining) || !Number.isFinite(r.reset)) return null;
  if (r.reset <= now) return null;
  const WEEK_MS = 7 * 86400000;
  const remainingMs = Math.max(0, Math.min(WEEK_MS, r.reset - now));
  const daysLeft = remainingMs / 86400000;
  const elapsedMs = WEEK_MS - remainingMs;
  const expectedUsed = (elapsedMs / WEEK_MS) * 100;
  const expectedRemaining = 100 - expectedUsed;
  const actualUsed = 100 - r.remaining;
  const diff = actualUsed - expectedUsed;
  const status: "over" | "under" | "on" =
    diff > 2 ? "over" : diff < -2 ? "under" : "on";
  const lastDay = daysLeft < 1;
  const dailyIdeal = 100 / 7;
  const dailyRecommended = lastDay ? r.remaining : r.remaining / daysLeft;
  return {
    daysLeft,
    expectedUsed,
    expectedRemaining,
    actualUsed,
    diff,
    status,
    lastDay,
    dailyIdeal,
    dailyRecommended,
  };
}
export function remainingTime(reset: number) {
  if (!reset) return "Sin fecha de renovación";
  const m = Math.ceil((reset - Date.now()) / 60000);
  if (m <= 0) return "Pendiente de actualizar";
  const label =
    m >= 1440
      ? Math.floor(m / 1440) + " d " + Math.floor((m % 1440) / 60) + " h"
      : m >= 60
        ? Math.floor(m / 60) + " h " + (m % 60) + " min"
        : m + " min";
  return "Renueva en " + label + " · " + date(reset);
}
export function quotaName(id: string, r: Row) {
  const w =
    (
      {
        weekly: "Semanal",
        daily: "Diaria",
        monthly: "Mensual",
        primary: "Principal",
        secondary: "Secundaria",
      } as Row
    )[r.window] || String(r.window).replace(/^(\d+)h$/, "$1 h");
  const g = String(r.group).replace(/ Models$/i, "");
  return g.toLowerCase() === id ? w : g + " · " + w;
}
function tokens(h: Row) {
  const t = h.data.tokens;
  if (!t) return null;
  if (Number.isFinite(t.total_tokens)) return t.total_tokens;
  return Number.isFinite(t.input_tokens) && Number.isFinite(t.output_tokens)
    ? t.input_tokens + t.output_tokens
    : null;
}
const problem = (h: Row) =>
  [
    "Error",
    "Interrumpida",
    "Tiempo agotado",
    "Límite",
    "Conexión fallida",
    "Salida excesiva",
  ].includes(h.data.status || h.kind);
const category = (h: Row) =>
  problem(h)
    ? "Incidencias"
    : h.kind.startsWith("Cambio de")
      ? "Cuotas"
      : h.kind === "Traspaso"
        ? "Traspasos"
        : h.kind === "Checkpoint"
          ? "Checkpoints"
          : h.data.id
            ? "Tareas"
            : "Sistema";
function Plot({ series: a }: { series: Row }) {
  const [idx, hover] = useState(-1);
  const pts: Row[] = Array.isArray(a.points) ? a.points : [];
  if (!pts.length)
    return (
      <section className="plot">
        <h3>
          {agent(a.agent)} · {quotaName(a.agent, a)}
        </h3>
        <p>Sin lecturas disponibles en este período.</p>
      </section>
    );
  const span = a.at - a.first;
  const x = (p: Row) => (span ? (100 * (p.at - a.first)) / span : 50);
  const focus = pts[idx] || pts[pts.length - 1];
  const color = a.agent === "agy" ? "var(--accent)" : "#27b7ab";
  const path = pts
    .map((p, i) => (i ? "L" : "M") + x(p) + " " + (100 - p.value))
    .join(" ");
  return (
    <section className="plot">
      <div className="row">
        <h3 className="grow">
          {agent(a.agent)} · {quotaName(a.agent, a)}
        </h3>
        <span className="badge">
          {num(a.count)} {a.count === 1 ? "lectura" : "lecturas"}
        </span>
      </div>
      <p>
        Cuota restante · {date(focus.at)} ·{" "}
        <b style={{ color }}>{pct(focus.value)}</b>
      </p>
      {span > 0 ? (
        <>
          <div
            className="graph"
            onPointerLeave={() => hover(-1)}
            onPointerMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect(),
                at = a.first + ((e.clientX - box.left) / box.width) * span;
              hover(
                pts.reduce(
                  (best, p, i) =>
                    Math.abs(p.at - at) < Math.abs(pts[best].at - at)
                      ? i
                      : best,
                  0,
                ),
              );
            }}
          >
            {[0, 25, 50, 75, 100].map((v) => (
              <div key={v} style={{ bottom: v + "%" }}>
                <small>{v}%</small>
              </div>
            ))}
            <svg
              viewBox="0 -3 100 106"
              preserveAspectRatio="none"
              aria-label="Evolución de cuota restante"
              role="img"
            >
              <path
                d={path + " L100 100 L0 100 Z"}
                fill={color}
                opacity=".10"
              />
              <path
                d={path}
                fill="none"
                stroke={color}
                vectorEffect="non-scaling-stroke"
                strokeWidth="2.5"
                strokeLinejoin="round"
              />
            </svg>
            <i
              style={{
                left: x(focus) + "%",
                bottom: focus.value + "%",
                background: color,
              }}
            />
          </div>
          <div className="axis">
            <small>{date(a.first)}</small>
            <small>{date(a.at)}</small>
          </div>
        </>
      ) : (
        <p>La gráfica aparecerá con la siguiente lectura.</p>
      )}
      <div className="measures">
        {[
          ["Inicio", pct(a.initial)],
          ["Última lectura", pct(a.last)],
          ["Mínimo", pct(a.min)],
          ["Descenso acumulado", num(a.drop) + " puntos"],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <small>
        {remainingTime(a.reset)}
        {a.renewals
          ? " · Cambios de fecha de renovación observados: " + a.renewals
          : ""}
      </small>
      {(() => {
        const pace = weeklyPace({
          window: a.window,
          remaining: a.last,
          reset: a.reset,
        });
        if (!pace) return null;
        return (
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
                ? "Último día: " + pct(pace.dailyRecommended) + " disponible hoy"
                : (pace.status === "over" ? "Ajustar a ~" : "Margen: ~") +
                  pct(pace.dailyRecommended) +
                  "/día (" +
                  Number(pace.daysLeft.toFixed(1)) +
                  " d)"}
            </small>
          </div>
        );
      })()}
    </section>
  );
}
function Summary({ runs, projects }: { runs: Row[]; projects: Row[] }) {
  const [by, setBy] = useState("agent");
  const completed = runs.filter((h) => h.data.status === "Completada").length;
  const timed = runs.filter((h) => Number.isFinite(h.data?.duration));
  const elapsed = timed.length
    ? timed.reduce((n, h) => n + h.data.duration, 0)
    : NaN;
  const groups = new Map<string, Row[]>();
  for (const h of runs) {
    const k =
      by === "project"
        ? projects.find((p) => p.id === h.project)?.name || "Sin proyecto"
        : by === "model"
          ? agent(h.data.agent) + " · " + (h.data.model || "Predeterminado")
          : agent(h.data.agent);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(h);
  }
  return (
    <section>
      <div className="row">
        <h3 className="grow">Ejecuciones en AgentBridge</h3>
        <select
          aria-label="Agrupar resultados"
          onChange={(e) => setBy(e.target.value)}
          value={by}
        >
          <option value="agent">Por proveedor</option>
          <option value="project">Por proyecto</option>
          <option value="model">Por modelo</option>
        </select>
      </div>
      {!runs.length ? (
        <p>
          No hay ejecuciones registradas para esta selección. Las tareas hechas
          directamente en otras aplicaciones solo se reflejan en la cuota de la
          cuenta.
        </p>
      ) : (
        <>
          <div className="measures">
            {[
              ["Ejecuciones", runs.length],
              ["Completadas", completed + " de " + runs.length],
              ["Con incidencias", runs.filter(problem).length],
              ["Tiempo total", duration(elapsed)],
            ].map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <b>{v}</b>
              </div>
            ))}
          </div>
          <table>
            <thead>
              <tr>
                {[
                  "Grupo",
                  "Completadas",
                  "Incidencias",
                  "Duración media",
                  "Tokens informados",
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...groups].map(([k, list]) => {
                const n = list.filter(
                    (h) => h.data.status === "Completada",
                  ).length,
                  reported = list.filter((h) => tokens(h) != null);
                return (
                  <tr key={k}>
                    <td>{k}</td>
                    <td>
                      {n} de {list.length} · {pct((n / list.length) * 100)}
                    </td>
                    <td>{list.filter(problem).length}</td>
                    <td>
                      {(() => {
                        const timedList = list.filter((h) =>
                          Number.isFinite(h.data?.duration),
                        );
                        return timedList.length
                          ? duration(
                              timedList.reduce(
                                (t, h) => t + h.data.duration,
                                0,
                              ) / timedList.length,
                            )
                          : "—";
                      })()}
                    </td>
                    <td>
                      {reported.length
                        ? num(reported.reduce((t, h) => t + tokens(h), 0))
                        : "—"}
                      {reported.length < list.length && (
                        <small>
                          {reported.length} de {list.length} con datos
                        </small>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <small>
            Cada intento registrado cuenta por separado. Los tokens proceden de
            las CLI y pueden medirse de forma distinta.
          </small>
        </>
      )}
    </section>
  );
}
export function Reports({
  analytics,
  revision,
  projects,
  tasks,
  open,
}: {
  analytics: boolean;
  revision: number;
  projects: Row[];
  tasks: Row[];
  open: (t: any) => void;
}) {
  const [days, range] = useState(7),
    [provider, choose] = useState(""),
    [project, select] = useState(""),
    [kind, filter] = useState(""),
    [q, search] = useState(""),
    [limit, more] = useState(30),
    [data, set] = useState<Row>(),
    [key, pick] = useState(""),
    [error, fail] = useState(false);
  useEffect(() => {
    let alive = true;
    window.bridge
      .call("report", { days })
      .then((d) => {
        if (alive) {
          set(d);
          fail(false);
        }
      })
      .catch(() => {
        if (alive) fail(true);
      });
    return () => {
      alive = false;
    };
  }, [days, revision]);
  useEffect(() => more(30), [days, provider, project, q, kind]);
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const projectMap = new Map(projects.map((p) => [p.id, p.name]));
  const events: Row[] = (data?.events || []).filter(
    (h: Row) =>
      (!provider || h.data.agent === provider || h.data.from === provider) &&
      (!project || h.project === project),
  );
  const runs = events.filter((h) => h.kind === "Ejecución");
  const series: Row[] = (data?.series || []).filter(
    (s: Row) => !provider || s.agent === provider,
  );
  const selected = series.find((s) => s.key === key) || series[0];
  const all = events.filter(
    (h) =>
      !q.trim() ||
      [
        h.kind,
        h.data.agent,
        agent(h.data.agent),
        h.data.id,
        h.data.goal,
        h.data.note,
        h.data.model,
        h.data.status,
        projectMap.get(h.project),
        taskMap.get(h.data.id)?.goal,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const list = all.filter((h) => !kind || category(h) === kind);
  return (
    <div className="report">
      <div className="filters">
        <select
          aria-label="Período"
          value={days}
          onChange={(e) => range(+e.target.value)}
        >
          {[1, 7, 30, 90].map((d) => (
            <option key={d} value={d}>
              {d === 1 ? "Últimas 24 h" : "Últimos " + d + " días"}
            </option>
          ))}
        </select>
        <select
          aria-label="Proveedor"
          value={provider}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">Ambos proveedores</option>
          <option value="codex">Codex</option>
          <option value="agy">Antigravity</option>
        </select>
        <select
          aria-label="Proyecto"
          value={project}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">Todos los proyectos</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        {!analytics && (
          <label className="find">
            <Search size={16} />
            <input
              aria-label="Buscar actividad"
              placeholder="Buscar tarea, modelo o error"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          </label>
        )}
      </div>
      {error ? (
        <p>No se pudo consultar la base local.</p>
      ) : !data ? (
        <p>Consultando actividad…</p>
      ) : analytics ? (
        <>
          {!project ? (
            <>
              <h2>Cuota de la cuenta</h2>
              <p>
                Selecciona un límite para ver su evolución. Incluye consumo de
                otras aplicaciones.
              </p>
              <div className="series">
                {series.map((s) => (
                  <button
                    key={s.key}
                    aria-pressed={selected === s}
                    onClick={() => pick(s.key)}
                  >
                    <small>
                      {agent(s.agent)} · {quotaName(s.agent, s)}
                    </small>
                    <b>{pct(s.last)}</b>
                    <small>Última lectura · {date(s.at)}</small>
                  </button>
                ))}
              </div>
              {selected ? (
                <Plot key={selected.key} series={selected} />
              ) : (
                <section>
                  Sin lecturas válidas en este período. Pulsa Actualizar para
                  consultar las CLI.
                </section>
              )}
              {selected && (
                <p>
                  El descenso suma las bajadas entre lecturas con la misma fecha
                  de renovación. La gráfica une las muestras disponibles y
                  resume los intervalos largos.
                </p>
              )}
            </>
          ) : (
            <p>
              La cuota es global. Selecciona «Todos los proyectos» para verla
              sin atribuirla a un solo repositorio.
            </p>
          )}
          <Summary runs={runs} projects={projects} />
        </>
      ) : (
        <>
          <div className="actions">
            {[
              "",
              "Tareas",
              "Incidencias",
              "Traspasos",
              "Checkpoints",
              "Cuotas",
              "Sistema",
            ].map((k) => (
              <button
                aria-pressed={kind === k}
                key={k}
                onClick={() => filter(k)}
              >
                {k || "Todo"}{" "}
                <small>
                  {k ? all.filter((h) => category(h) === k).length : all.length}
                </small>
              </button>
            ))}
          </div>
          {project && (
            <p>
              Los cambios de cuota se muestran al elegir «Todos los proyectos».
            </p>
          )}
          {!list.length && (
            <section>
              <h3>Sin actividad para esta selección</h3>
              <p>
                Prueba otro período o filtro. Las lecturas sin cambios se
                guardan en Analíticas.
              </p>
            </section>
          )}
          {list.slice(0, limit).map((h, i) => {
            const d = h.data,
              t = taskMap.get(d.id),
              Icon = problem(h)
                ? AlertTriangle
                : h.kind === "Traspaso"
                  ? ArrowLeftRight
                  : h.kind === "Checkpoint"
                    ? GitBranch
                    : h.kind === "Completada"
                      ? CheckCircle2
                      : Activity;
            const label =
              h.kind === "Ejecución"
                ? "Ejecución · " + d.status
                : h.kind === "Traspaso" && d.from
                  ? agent(d.from) + " → " + agent(d.agent)
                  : h.kind;
            return (
              <div key={h.seq}>
                {(!i || day(list[i - 1].at) !== day(h.at)) && (
                  <h4 className="day">{day(h.at)}</h4>
                )}
                <div className={"record " + (problem(h) ? "issue" : "")}>
                  <time>
                    {new Date(h.at).toLocaleTimeString("es-ES", {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })}
                  </time>
                  <Icon size={16} />
                  <div className="grow">
                    <strong>{label}</strong>{" "}
                    <span>{d.goal || t?.goal || d.note}</span>
                    <small>
                      {[
                        projectMap.get(h.project),
                        d.agent && agent(d.agent),
                        d.model,
                        d.type,
                        d.duration != null && duration(d.duration),
                        tokens(h) != null && num(tokens(h)) + " tokens",
                        d.ref?.slice(0, 9),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                    {d.note &&
                      (d.goal || t) &&
                      d.note !== "Checkpoint guardado" && (
                        <small>{d.note}</small>
                      )}
                  </div>
                  {t && (
                    <button className="link" onClick={() => open(t)}>
                      Ver tarea <ArrowUpRight size={14} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {list.length > limit && (
            <button onClick={() => more(limit + 30)}>
              Mostrar más · {list.length - limit} pendientes
            </button>
          )}
        </>
      )}
    </div>
  );
}
