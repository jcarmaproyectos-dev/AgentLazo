import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Bell,
  BellRing,
  X,
  CircleCheck,
  CircleAlert,
  ShieldCheck,
  ShieldQuestion,
  ArrowRight,
  Inbox,
  Clock3,
  LockKeyhole,
  Cloud,
  HardDrive,
  GitBranch,
  Info,
  Trash2,
} from "lucide-react";
import "./notifications.css";

type Data = Record<string, any>;
const types = {
  success: [CircleCheck, "Acción completada"],
  info: [Info, "Actividad"],
  error: [CircleAlert, "No se pudo completar la acción"],
  request: [ShieldQuestion, "Solicitud de permiso"],
  approved: [CircleCheck, "Solicitud aceptada"],
  denied: [Info, "Solicitud rechazada"],
  review: [ShieldCheck, "Revisión de permiso"],
  cancel: [Info, "Acción cancelada"],
} as const;
type Kind = keyof typeof types;
type Entry = {
  id: string;
  when: number;
  kind: Kind;
  area: string;
  body?: string;
};
type Review = {
  who: string;
  kind: "local" | "cli" | "mcp";
  title: string;
  goal: string;
  rows: string[][];
  note: string;
  rememberLabel?: string;
  onRemember?: (checked: boolean) => void;
};
type Pending = { review: Review; resolve: (ok: boolean) => void; page: number };
const key = "agentlazo.alerts.v1";
const areas = [
  "AgentLazo",
  "Inicio",
  "Equipo",
  "IA local",
  "Skills",
  "Espacios",
  "Proyectos",
  "Analíticas",
  "MCP",
  "Agentes",
  "Tareas",
  "Ajustes",
];
function restore(): Entry[] {
  try {
    return JSON.parse(localStorage.getItem(key) || "[]")
      .filter(
        (n: Entry) =>
          n &&
          typeof n.id === "string" &&
          Number.isFinite(n.when) &&
          Object.hasOwn(types, n.kind) &&
          areas.includes(n.area),
      )
      .slice(0, 50)
      .map(({ id, when, kind, area }: Entry) => ({ id, when, kind, area }));
  } catch {
    return [];
  }
}
function display(id: string) {
  return id === "codex"
    ? "Codex"
    : id === "agy"
      ? "Antigravity"
      : id || "Agente";
}
function project(data: Data, id: string) {
  return (
    data.projects?.find((p: Data) => p.id === id)?.name ||
    id ||
    "Sin identificar"
  );
}
function requestLabel(op: string) {
  switch (op) {
    case "delegate_task":
      return "Delegación de tarea";
    case "request_code_review":
      return "Revisión de código";
    case "resume_task":
      return "Reanudar tarea";
    case "handoff_task":
      return "Traspaso de tarea";
    default:
      return op;
  }
}
function requestInfo(r: Data, data: Data): Review {
  const op = r.name;
  const create = op === "request_code_review" || op === "delegate_task";
  const resume = op === "resume_task";
  const title =
    op === "request_code_review"
      ? "¿Crear una tarea de revisión?"
      : create
        ? "¿Crear la tarea delegada?"
        : resume
          ? "¿Solicitar que se reanude la tarea?"
          : op === "handoff_task"
            ? "¿Transferir la tarea?"
            : "¿Registrar el punto de control?";
  return {
    who: display(r.agent),
    kind: "mcp",
    title,
    goal: r.text || "Sin instrucciones adicionales.",
    rows: [
      ["Proyecto", project(data, r.project)],
      ["Solicitud", op],
      ["Tarea de origen", r.id || "Sin tarea previa"],
    ],
    note: create
      ? "Aceptar crea una tarea pendiente. Su ejecución requiere otra autorización."
      : resume
        ? "Se pedirá confirmación nativa antes de ejecutar. Si vuelves atrás, comprueba el estado de la tarea."
        : op === "handoff_task"
          ? "Se guardará un punto de control y se solicitará el traspaso al agente indicado."
          : "Se guardará el estado de esta tarea junto con la información recibida.",
  };
}
function promptForTask(
  data: Data,
  id: string,
  target?: string,
  text?: string,
  turns = 1,
  mcp = false,
): Review {
  const t = data.tasks?.find((x: Data) => x.id === id);
  const both =
    turns > 1 ||
    (!target && !t?.groupOrigin && data.config?.mode === "Automático");
  const who = both ? "Codex y Antigravity" : display(target || t?.agent);
  return {
    who,
    kind: "cli",
    title: target
      ? "¿Enviar el mensaje al agente?"
      : "¿Permitir la ejecución de esta tarea?",
    goal:
      text ||
      t?.goal ||
      "Comprueba el objetivo completo en la confirmación nativa.",
    rows: [
      ["Proyecto", project(data, t?.project)],
      [
        "Acceso",
        "Leer código y usar herramientas" + (mcp ? " · Lectura MCP" : ""),
      ],
      ["Destino", both ? "Ambos proveedores" : who + " · Proveedor externo"],
      [
        "Alcance",
        turns > 1
          ? turns + " turnos alternos"
          : both
            ? "Hasta tres traspasos automáticos"
            : "Sin traspaso automático",
      ],
    ],
    note: "La CLI puede enviar código y contexto al proveedor y consumir cuota. Revisa los permisos y el alcance en la confirmación nativa.",
  };
}

type Notify = (kind: Kind, area: string, body: string, toast?: boolean) => void;
type Channel = {
  notify: Notify;
  bell: ReactNode;
  review: (r: Review) => Promise<boolean>;
  task: (id: string) => Promise<boolean>;
};
export const NoticeContext = createContext<Channel | null>(null);
export function usePanelAlerts(
  active: boolean,
  area: string,
  error: string,
  notice: string,
) {
  const channel = useContext(NoticeContext);
  const notify = channel?.notify;
  const last = useRef("");
  useEffect(() => {
    if (!active) return;
    const text = error || notice;
    if (text && text !== last.current)
      notify?.(
        error ? "error" : "info",
        area,
        text,
        false,
      );
    last.current = text;
  }, [active, area, error, notice, notify]);
  return channel;
}
function Surface({
  children,
  label,
  close,
  drawer = false,
}: {
  children: ReactNode;
  label: string;
  close: () => void;
  drawer?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    el.querySelector<HTMLButtonElement>("[data-back]")?.focus({
      preventScroll: true,
    });
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={"az-surface " + (drawer ? "az-drawer" : "az-permit")}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      {children}
    </dialog>
  );
}
function Permit({
  r,
  cancel,
  decide,
  disabled,
  error,
}: {
  r: Review;
  cancel: () => void;
  decide: (yes: boolean) => void;
  disabled: boolean;
  error: string;
}) {
  const mcp = r.kind === "mcp";
  const Icon = mcp ? GitBranch : r.kind === "local" ? HardDrive : Cloud;
  const [remember, setRemember] = useState(false);
  return (
    <Surface label={r.title} close={cancel}>
      <div className={"az-body az-" + r.kind}>
        <div className="az-line">
          <b className="az-avatar">{r.who.charAt(0).toUpperCase()}</b>
          <div className="az-grow">
            <strong>{r.who}</strong>
            <small>
              {mcp
                ? "Solicitud MCP"
                : r.kind === "local"
                  ? "Ollama · Modelo local"
                  : "Ejecución CLI"}
            </small>
          </div>
          <span className="az-tag">
            <Icon size={15} />
            {mcp
              ? "Revisión"
              : r.kind === "local"
                ? "Solo lectura"
                : "Acceso externo"}
          </span>
          <button
            className="az-x"
            data-back
            aria-label="Cerrar revisión"
            onClick={cancel}
          >
            <X size={17} />
          </button>
        </div>
        <h2>{r.title}</h2>
        <p className="az-goal" dir="auto">
          {r.goal}
        </p>
        <dl>
          {r.rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <div className="az-risk">
          <ShieldCheck size={19} />
          <span>{r.note}</span>
        </div>
        {r.rememberLabel && (
          <label className="az-remember" style={{display:"flex",alignItems:"center",gap:8,fontSize:12.5,marginTop:10,cursor:"pointer"}}>
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} style={{width:"auto",margin:0}} />
            <span>{r.rememberLabel}</span>
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="az-actions">
          <small>
            <LockKeyhole size={14} />
            {mcp ? "Solo esta solicitud" : "Revisión previa"}
          </small>
          <button
            disabled={disabled}
            onClick={() => (mcp ? decide(false) : cancel())}
          >
            {mcp ? "Rechazar" : "Cancelar"}
          </button>
          <button
            className="az-primary"
            disabled={disabled}
            onClick={() => {
              if (remember) r.onRemember?.(true);
              decide(true);
            }}
          >
            {disabled ? "No disponible" : mcp ? "Aceptar" : "Continuar"}
            <ArrowRight size={16} />
          </button>
        </div>
      </div>
    </Surface>
  );
}
function Item({ entry, close }: { entry: Entry; close?: () => void }) {
  const [Icon, title] = types[entry.kind];
  return (
    <div className={"az-item az-" + entry.kind}>
      <span className="az-icon">
        <Icon size={19} />
      </span>
      <div className="az-grow">
        <strong>{title}</strong>
        {entry.body && <p>{entry.body}</p>}
        <small>
          {entry.area} ·{" "}
          {new Date(entry.when).toLocaleString("es", {
            day: "2-digit",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          })}
        </small>
      </div>
      {close && (
        <button className="az-x" aria-label="Cerrar aviso" onClick={close}>
          <X size={16} />
        </button>
      )}
    </div>
  );
}

export function useNoticeCenter(
  data: Data | undefined,
  page: number,
  read: () => Promise<void>,
) {
  const [history, save] = useState<Entry[]>(restore);
  const [flashes, flash] = useState<Entry[]>([]);
  const [open, show] = useState(false),
    [selected, select] = useState<Data>(),
    [pending, setPending] = useState<Pending>();
  const [unread, setUnread] = useState(0);
  const [ringing, setRinging] = useState(false);
  const ringTimer = useRef<number | undefined>(undefined);
  const [dismissed, dismiss] = useState<string[]>([]),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const lock = useRef(false),
    holder = useRef<Pending | undefined>(undefined);
  const requests: Data[] = data?.requests || [];
  const notify = useCallback<Notify>((kind, area, body, toast = false) => {
    const n = {
      id: crypto.randomUUID(),
      when: Date.now(),
      kind,
      area,
      body: body.slice(0, 1800),
    };
    save((old) => [n, ...old].slice(0, 50));
    setUnread((c) => Math.min(99, c + 1));
    setRinging(true);
    if (ringTimer.current !== undefined) window.clearTimeout(ringTimer.current);
    ringTimer.current = window.setTimeout(() => setRinging(false), 1200);
    if (toast) flash((old) => [n, ...old].slice(0, 3));
  }, []);
  // Never persist prompts, paths, request keys or error details.
  useEffect(() => {
    try {
      localStorage.setItem(
        key,
        JSON.stringify(
          history.map(({ id, kind, area, when }) => ({ id, kind, area, when })),
        ),
      );
    } catch {}
  }, [history]);
  useEffect(() => {
    if (!flashes.length) return;
    const timer = setTimeout(
      () => flash((old) => old.filter((n) => Date.now() - n.when < 6500)),
      Math.max(1, 6500 + flashes[flashes.length - 1].when - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [flashes]);
  const statuses = useRef(new Map<string, string>());
  useEffect(() => {
    if (!data?.tasks) return;
    const next = new Map<string, string>();
    for (const t of data.tasks) {
      const before = statuses.current.get(t.id);
      if (
        before &&
        before !== t.status &&
        ["Completada", "Cancelada", "Error"].includes(t.status)
      ) {
        notify(
          t.status === "Completada"
            ? "success"
            : t.status === "Error"
              ? "error"
              : "cancel",
          "Tareas",
          display(t.agent) +
            " · " +
            project(data, t.project) +
            " · " +
            t.status,
        );
      }
      next.set(t.id, t.status);
    }
    statuses.current = next;
  }, [data?.tasks, notify]);
  const previous = useRef(new Set<string>());
  useEffect(() => {
    if (!data) return;
    const ids = new Set(requests.map((r) => r.key));
    for (const r of requests)
      if (!previous.current.has(r.key))
        notify(
          "request",
          "MCP",
          display(r.agent) + " · " + requestLabel(r.name),
          false,
        );
    previous.current = ids;
    dismiss((ds) =>
      ds.some((k) => !ids.has(k)) ? ds.filter((k) => ids.has(k)) : ds,
    );
  }, [data?.requests, notify]);
  const closeReview = (yes: boolean) => {
    const p = holder.current;
    if (!p) return;
    holder.current = undefined;
    setPending(undefined);
    p.resolve(yes);
    notify(
      yes ? "review" : "cancel",
      "Agentes",
      yes
        ? "Revisión completada. Falta la decisión nativa."
        : "La revisión se cerró sin enviar la solicitud.",
      false,
    );
  };
  useEffect(
    () => () => {
      if (ringTimer.current !== undefined) window.clearTimeout(ringTimer.current);
      holder.current?.resolve(false);
      holder.current = undefined;
    },
    [],
  );
  const review = (r: Review) =>
    new Promise<boolean>((resolve) => {
      if (holder.current || selected || lock.current) {
        resolve(false);
        return;
      }
      show(false);
      holder.current = { review: r, resolve, page };
      setPending(holder.current);
    });
  const inspect = (r: Data) => {
    fail("");
    select(r);
    show(false);
  };
  const current = selected && requests.find((r) => r.key === selected.key);
  const changed =
    !!selected && JSON.stringify(current) !== JSON.stringify(selected);
  async function decide(accept: boolean) {
    if (!selected || changed || lock.current) return;
    lock.current = true;
    wait(true);
    fail("");
    try {
      const result = await window.bridge.call("request", {
        key: selected.key,
        accept,
      });
      if (!result?.closed)
        throw Error("La aplicación no confirmó el cierre de la solicitud.");
      notify(
        accept ? "approved" : "denied",
        "MCP",
        display(selected.agent) +
          " · " +
          requestLabel(selected.name) +
          ". " +
          (accept
            ? "Decisión registrada. Consulta el estado en Tareas."
            : "No se autorizó la acción."),
      );
      select(undefined);
    } catch (e) {
      const text =
        String(e).split("Error: ").pop() || "No se pudo procesar la solicitud";
      fail(text);
      notify("error", "MCP", text, false);
    } finally {
      await read();
      wait(false);
      lock.current = false;
    }
  }
  const unseen = requests.filter((r) => !dismissed.includes(r.key));
  const totalBadge = requests.length + unread;
  const bell = (
    <button
      type="button"
      className={"az-bell" + (ringing ? " az-bell-ring" : "")}
      aria-label={
        "Notificaciones · " +
        requests.length +
        (requests.length === 1
          ? " solicitud pendiente"
          : " solicitudes pendientes") +
        (unread > 0 ? " · " + unread + " avisos sin leer" : "")
      }
      title="Notificaciones"
      aria-haspopup="dialog"
      onClick={() => {
        setUnread(0);
        setRinging(false);
        show(true);
      }}
    >
      {requests.length || ringing ? <BellRing size={18} /> : <Bell size={18} />}
      {totalBadge > 0 && (
        <b className={requests.length > 0 ? "az-badge-req" : "az-badge-info"}>
          {totalBadge > 99 ? "99+" : totalBadge}
        </b>
      )}
    </button>
  );
  const layer = (
    <>
      {!open && !selected && !pending && (
        <div
          className={"az-stack" + (page === 10 ? " az-team-stack" : "")}
          aria-live="polite"
        >
          {unseen.length > 0 && (
            <div className="az-item az-request">
              <span className="az-icon">
                <ShieldQuestion size={20} />
              </span>
              <div className="az-grow">
                <strong>
                  {unseen.length === 1
                    ? "Solicitud de permiso"
                    : unseen.length + " solicitudes pendientes"}
                </strong>
                <p>
                  {unseen.length === 1
                    ? display(unseen[0].agent) +
                      " · " +
                      project(data!, unseen[0].project)
                    : "Hay varias acciones que requieren tu decisión."}
                </p>
                <button
                  className="az-link"
                  onClick={() =>
                    unseen.length === 1 ? inspect(unseen[0]) : show(true)
                  }
                >
                  {unseen.length === 1
                    ? "Revisar solicitud"
                    : "Revisar solicitudes"}{" "}
                  <ArrowRight size={15} />
                </button>
              </div>
              <button
                className="az-x"
                aria-label="Ocultar aviso de solicitud"
                onClick={() => dismiss(requests.map((r) => r.key))}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {flashes.slice(0, unseen.length ? 2 : 3).map((n) => (
            <Item
              key={n.id}
              entry={n}
              close={() => flash((list) => list.filter((x) => x.id !== n.id))}
            />
          ))}
        </div>
      )}
      {open && (
        <Surface drawer label="Notificaciones" close={() => show(false)}>
          <div className="az-body">
            <div className="az-line">
              <Bell size={20} />
              <h2 className="az-grow">Notificaciones</h2>
              <button
                className="az-x"
                data-back
                aria-label="Cerrar notificaciones"
                onClick={() => show(false)}
              >
                <X size={19} />
              </button>
            </div>
            <h3>Pendientes · {requests.length}</h3>
            {requests.length === 0 && (
              <p className="az-empty">
                <Inbox size={18} /> No hay solicitudes pendientes.
              </p>
            )}
            {requests.map((r) => (
              <button
                className="az-review"
                key={r.key}
                onClick={() => inspect(r)}
              >
                <ShieldQuestion size={19} />
                <span className="az-grow">
                  {display(r.agent)} · {project(data!, r.project)}
                  <small>{requestLabel(r.name)}</small>
                </span>
                <ArrowRight size={17} />
              </button>
            ))}
            <div className="az-line">
              <h3 className="az-grow">Historial de avisos</h3>
              {history.length > 0 && (
                <button
                  className="az-link"
                  onClick={() => {
                    save([]);
                    flash([]);
                  }}
                >
                  <Trash2 size={14} />
                  Limpiar historial
                </button>
              )}
            </div>
            <small>
              Últimos 50 avisos. Al reiniciar solo se conservan los resúmenes
              locales.
            </small>
            {history.length === 0 && (
              <p className="az-empty">
                <Clock3 size={17} /> Todavía no hay avisos.
              </p>
            )}
            {history.map((n) => (
              <Item key={n.id} entry={n} />
            ))}
          </div>
        </Surface>
      )}
      {selected && data && (
        <Permit
          r={requestInfo(selected, data)}
          disabled={busy || changed}
          error={
            changed
              ? "La solicitud cambió o ya está cerrada. Vuelve a la campana."
              : error
          }
          cancel={() => {
            if (!lock.current) select(undefined);
          }}
          decide={decide}
        />
      )}
      {pending && (
        <Permit
          r={pending.review}
          disabled={false}
          error=""
          cancel={() => closeReview(false)}
          decide={closeReview}
        />
      )}
    </>
  );
  const task = (id: string) =>
    data ? review(promptForTask(data, id)) : Promise.resolve(false);
  return {
    channel: { notify, bell, review, task },
    layer,
    notify,
    bell,
    reviewTask: (id: string, x?: Data) =>
      data
        ? review(promptForTask(data, id, x?.target, x?.text, x?.turns, x?.mcp))
        : Promise.resolve(false),
  };
}
