import { useEffect, useRef, useState } from "react";
import { Globe, ShieldCheck, RefreshCw, Square, X } from "lucide-react";
import "./browser-panel.css";

const RELEASE = {
  version: "0.3.0",
  platform: "win32",
  arch: "x64",
  variant: "render",
  archiveName: "obscura-x86_64-windows.zip",
  sha256: "953de759aef7839876a03423cd905d64ad79a334be28bce4bc1cec642acea579",
  license: "Apache-2.0",
  releaseUrl: "https://github.com/h4ckf0r0day/obscura/releases/tag/v0.3.0",
} as const;
type Release = typeof RELEASE;
type Runtime = { state: "missing" | "verified" | "invalid"; release: Release };
type ArchivePreview = {
  previewId: string;
  digest: string;
  size: number;
  release: Release;
  expiresAt: number;
};
const FIXTURE_MARKER = "AGENTLAZO_OBSCURA_FIXTURE_17";
const STATUS = {
  consent: "Pendiente de autorización",
  running: "En curso",
  stopping: "Parada solicitada",
  unknown: "Estado desconocido",
  completed: "Laboratorio completado",
  cancelled: "Cancelada",
  denied: "No autorizada",
  failed: "Prueba detenida",
} as const;
const STAGE = {
  consent: "Autorización",
  starting: "Inicio",
  initialized: "Inicialización",
  navigated: "Página de laboratorio",
  snapshot: "Lectura",
  screenshot: "Captura",
  closing: "Cierre",
  closed: "Cerrado",
} as const;
type Screenshot = {
  mime: "image/png";
  base64: string;
  width: number;
  height: number;
};
type Session = {
  id: string;
  status: keyof typeof STATUS;
  stage: keyof typeof STAGE;
  active: boolean;
  roomId: string;
  workspaceId: string;
  roomRevision: number;
  agentId: string;
  agentRevision: number;
  agentLabel: string;
  engine: "ollama" | "codex" | "agy";
  text?: string;
  screenshot?: Screenshot;
};
type AgentBrowserAction = {
  at: number;
  kind: string;
  detail: string;
  ok: boolean;
};
type AgentBrowserStatus = {
  engine: string;
  available: boolean;
  executableName: string | null;
  license: string;
  labValidated: boolean;
  publicEnabled: boolean;
  labSummary?: { checkedAt: number; passed: boolean; checks: Record<string, boolean> } | null;
  active: boolean;
  status: string;
  mode: "lab" | "public" | null;
  agent: { id: string; label: string; alias?: string; engine: string } | null;
  url: string;
  title: string;
  captchaDetected: boolean;
  actions: AgentBrowserAction[];
  text: string;
  links: { text: string; href: string }[];
  screenshot: Screenshot | null;
  error: string;
};
type Status = {
  runtime: Runtime;
  session: Session | null;
  available: boolean;
  platformSupported: boolean;
  fixtureAvailable: boolean;
  agentBrowser?: AgentBrowserStatus | null;
};
const own = (x: object, k: string) =>
  Object.prototype.hasOwnProperty.call(x, k);
const plain = (x: any) => !!x && typeof x === "object" && !Array.isArray(x);
const safeId = (x: any): x is string =>
  typeof x === "string" &&
  x.length > 0 &&
  x.length <= 128 &&
  /^[a-zA-Z0-9_-]+$/.test(x);
function releaseMatches(x: any): x is Release {
  return (
    plain(x) &&
    Object.keys(x).length === Object.keys(RELEASE).length &&
    Object.entries(RELEASE).every(([k, v]) => own(x, k) && x[k] === v)
  );
}
function validPreview(x: any): x is ArchivePreview {
  return (
    plain(x) &&
    Object.keys(x).length === 5 &&
    safeId(x.previewId) &&
    typeof x.digest === "string" &&
    /^[a-f0-9]{64}$/.test(x.digest) &&
    Number.isSafeInteger(x.size) &&
    x.size > 0 &&
    x.size <= 80 * 1024 * 1024 &&
    releaseMatches(x.release) &&
    Number.isSafeInteger(x.expiresAt) &&
    x.expiresAt > Date.now()
  );
}
function validSession(x: any): x is Session {
  return (
    plain(x) &&
    safeId(x.id) &&
    safeId(x.roomId) &&
    safeId(x.workspaceId) &&
    safeId(x.agentId) &&
    own(STATUS, x.status) &&
    own(STAGE, x.stage) &&
    typeof x.active === "boolean" &&
    Number.isSafeInteger(x.roomRevision) &&
    x.roomRevision >= 1 &&
    Number.isSafeInteger(x.agentRevision) &&
    x.agentRevision >= 1 &&
    typeof x.agentLabel === "string" &&
    x.agentLabel.length > 0 &&
    x.agentLabel.length <= 60 &&
    ["ollama", "codex", "agy"].includes(x.engine) &&
    (["consent", "running", "stopping"].includes(x.status)
      ? x.active
      : ["completed", "cancelled", "denied", "failed"].includes(x.status)
        ? !x.active
        : true)
  );
}
function validStatus(x: any): x is Status {
  return (
    plain(x) &&
    plain(x.runtime) &&
    ["missing", "verified", "invalid"].includes(x.runtime.state) &&
    releaseMatches(x.runtime.release) &&
    typeof x.available === "boolean" &&
    typeof x.platformSupported === "boolean" &&
    typeof x.fixtureAvailable === "boolean" &&
    (!x.fixtureAvailable || x.platformSupported) &&
    (x.session === null || validSession(x.session))
  );
}
function captureSrc(s?: Session | null): string | undefined {
  if (
    !s ||
    s.status !== "completed" ||
    s.active ||
    s.stage !== "closed" ||
    s.text !== FIXTURE_MARKER
  )
    return;
  const x = s.screenshot;
  // Only a terminal, verified backend receipt; reject data URLs, SVG, oversized and inconsistent PNG headers.
  if (
    !plain(x) ||
    x!.mime !== "image/png" ||
    !Number.isSafeInteger(x!.width) ||
    !Number.isSafeInteger(x!.height) ||
    x!.width < 1 ||
    x!.height < 1 ||
    x!.width > 1280 ||
    x!.height > 720 ||
    typeof x!.base64 !== "string" ||
    x!.base64.length < 44 ||
    x!.base64.length > Math.ceil((2 * 1024 * 1024) / 3) * 4 ||
    x!.base64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(x!.base64)
  )
    return;
  try {
    const bytes = atob(x!.base64.slice(0, 44));
    const numbers = Uint8Array.from(bytes, (c) => c.charCodeAt(0));
    const view = new DataView(numbers.buffer);
    if (
      [137, 80, 78, 71, 13, 10, 26, 10].some(
        (byte, i) => numbers[i] !== byte,
      ) ||
      view.getUint32(8) !== 13 ||
      bytes.slice(12, 16) !== "IHDR" ||
      view.getUint32(16) !== x!.width ||
      view.getUint32(20) !== x!.height ||
      numbers[24] !== 8 ||
      ![2, 6].includes(numbers[25]) ||
      numbers[26] !== 0 ||
      numbers[27] !== 0 ||
      numbers[28] !== 0
    )
      return;
    return "data:image/png;base64," + x!.base64;
  } catch {
    return;
  }
}
const ipc = (op: string, x: Record<string, unknown> = {}) =>
  window.bridge.call(op, x);

export function BrowserPanel({
  roomId,
  agentId,
  agentLabel,
  blocked,
  onClose,
}: {
  roomId?: string;
  agentId?: string;
  agentLabel?: string;
  blocked: boolean;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    alive = useRef(false),
    lock = useRef(false),
    pollLock = useRef(false),
    serial = useRef(0);
  const [runtime, setRuntime] = useState<Runtime>(),
    [session, setSession] = useState<Session | null>(null),
    [available, setAvailable] = useState(false),
    [platformSupported, setPlatformSupported] = useState<boolean>(),
    [fixtureAvailable, setFixtureAvailable] = useState(false),
    [preview, setPreview] = useState<ArchivePreview>(),
    [busy, setBusy] = useState(""),
    [notice, setNotice] = useState(""),
    [pollError, setPollError] = useState(false),
    [agentBrowser, setAgentBrowser] = useState<AgentBrowserStatus | null>(null),
    [panelTab, setPanelTab] = useState<"chromium" | "obscura">("chromium"),
    [urlInput, setUrlInput] = useState("https://example.com"),
    [searchInput, setSearchInput] = useState(""),
    [selectorInput, setSelectorInput] = useState(""),
    [typeInput, setTypeInput] = useState("");
  const ownSession =
    !!session && session.roomId === roomId && session.agentId === agentId;
  const sessionId = session?.id;
  const sessionActive =
    !!session && (session.active || session.status === "unknown");
  const selected = safeId(roomId) && safeId(agentId) && !!agentLabel;
  const mutationAllowed =
    available &&
    platformSupported === true &&
    !blocked &&
    !busy &&
    !sessionActive &&
    !pollError;
  const canPreview = mutationAllowed && runtime?.state === "missing";
  const canRun =
    mutationAllowed &&
    fixtureAvailable &&
    runtime?.state === "verified" &&
    selected &&
    !preview;
  const src =
    ownSession && !pollError && runtime?.state === "verified"
      ? captureSrc(session)
      : undefined;
  const [imageError, setImageError] = useState(false);
  useEffect(() => setImageError(false), [src]);
  function apply(x: any) {
    if (!validStatus(x)) {
      setRuntime(undefined);
      setPlatformSupported(undefined);
      setFixtureAvailable(false);
      setAvailable(false);
      setPollError(true);
      setNotice("Estado local no verificable.");
      return false;
    }
    setRuntime(x.runtime);
    setAvailable(x.available);
    setPlatformSupported(x.platformSupported);
    setFixtureAvailable(x.fixtureAvailable);
    setSession(x.session);
    setAgentBrowser(x.agentBrowser ?? null);
    setPollError(false);
    return true;
  }
  async function refresh(preserveNotice = false) {
    if (lock.current) return;
    lock.current = true;
    const ticket = ++serial.current;
    setBusy("status");
    setPreview(undefined);
    if (!preserveNotice) setNotice("");
    try {
      const x = await ipc("browserStatus");
      if (alive.current && ticket === serial.current) apply(x);
    } catch {
      if (alive.current && ticket === serial.current) {
        setRuntime(undefined);
        setPlatformSupported(undefined);
        setFixtureAvailable(false);
        setAvailable(false);
        setPollError(true);
        setNotice("Estado local no verificable.");
      }
    } finally {
      lock.current = false;
      if (alive.current) setBusy("");
    }
  }
  useEffect(() => {
    alive.current = true;
    if (ref.current && !ref.current.open) ref.current.showModal();
    void refresh();
    return () => {
      alive.current = false;
      serial.current++;
      if (ref.current?.open) ref.current.close();
    };
  }, []);
  useEffect(() => {
    if (!session?.active || !sessionId || pollError) return;
    let stopped = false;
    const timer = window.setInterval(async () => {
      if (stopped || lock.current || pollLock.current) return;
      pollLock.current = true;
      const ticket = serial.current;
      try {
        const x = await ipc("browserPoll", { id: sessionId });
        if (stopped || !alive.current || ticket !== serial.current) return;
        if (
          !validSession(x) ||
          x.id !== sessionId ||
          x.roomId !== session.roomId ||
          x.agentId !== session.agentId ||
          x.workspaceId !== session.workspaceId ||
          x.roomRevision !== session.roomRevision ||
          x.agentRevision !== session.agentRevision
        ) {
          setPollError(true);
          setAvailable(false);
          setNotice("Lectura de sesión no verificable. Actualiza manualmente.");
          return;
        }
        if (x.active) setSession(x);
        else {
          // No claim of availability from a terminal receipt alone.
          const status = await ipc("browserStatus");
          if (!stopped && alive.current && ticket === serial.current) {
            if (
              !validStatus(status) ||
              !status.session ||
              status.session.id !== x.id ||
              status.session.roomId !== x.roomId ||
              status.session.agentId !== x.agentId ||
              status.session.workspaceId !== x.workspaceId ||
              status.session.roomRevision !== x.roomRevision ||
              status.session.agentRevision !== x.agentRevision ||
              status.session.active ||
              status.session.status !== x.status
            ) {
              setSession(x);
              setAvailable(false);
              setPollError(true);
              setNotice("Estado final no verificable. Actualiza manualmente.");
            } else apply(status);
          }
        }
      } catch {
        if (!stopped && alive.current && ticket === serial.current) {
          setPollError(true);
          setAvailable(false);
          setNotice("Lectura de sesión no verificable. Actualiza manualmente.");
        }
      } finally {
        pollLock.current = false;
      }
    }, 850);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [session?.active, sessionId, pollError]);
  async function perform(kind: string, fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    serial.current++;
    setBusy(kind);
    setNotice("");
    try {
      await fn();
    } catch {
      if (alive.current) {
        setPreview(undefined);
        setAvailable(false);
        setPollError(true);
        setNotice("Operación no verificada. Actualiza manualmente.");
      }
    } finally {
      lock.current = false;
      if (alive.current) setBusy("");
    }
  }
  function chooseArchive() {
    if (!canPreview) return;
    void perform("preview", async () => {
      setPreview(undefined);
      try {
        const x = await ipc("browserPreviewArchive", {});
        if (!alive.current) return;
        if (x === null || x === false) {
          setNotice("Selección cancelada.");
          return;
        }
        if (!validPreview(x)) {
          setNotice("No se verificó el ZIP.");
          return;
        }
        setPreview(x);
      } catch {
        if (alive.current) setNotice("No se verificó el ZIP.");
      }
    });
  }
  function install() {
    if (!canPreview || !preview) return;
    if (!validPreview(preview)) {
      setPreview(undefined);
      setNotice(
        "Revisión caducada o no verificable. Selecciona de nuevo el ZIP.",
      );
      return;
    }
    const p = preview;
    setPreview(undefined);
    void perform("install", async () => {
      let result: any;
      let failure = false;
      try {
        result = await ipc("browserInstallArchive", {
          previewId: p.previewId,
          digest: p.digest,
        });
      } catch {
        failure = true;
      }
      if (!alive.current) return;
      const x = await ipc("browserStatus");
      if (!alive.current) return;
      const valid = apply(x);
      if (result === false) setNotice("Instalación no autorizada.");
      else if (failure || !valid || x.runtime.state !== "verified")
        setNotice("Instalación no verificada.");
      else setNotice("Copia verificada. No se ha ejecutado Obscura.");
    });
  }
  function run() {
    if (!canRun || !roomId || !agentId) return;
    void perform("run", async () => {
      const x = await ipc("browserRunFixture", { roomId, agentId });
      if (!alive.current) return;
      if (!validSession(x) || x.roomId !== roomId || x.agentId !== agentId) {
        setAvailable(false);
        setPollError(true);
        setNotice("Laboratorio no verificado. Actualiza manualmente.");
        return;
      }
      setSession(x);
      if (!x.active && x.status !== "denied") {
        const state = await ipc("browserStatus");
        if (alive.current) apply(state);
      }
    });
  }
  function stop() {
    if (
      !session?.active ||
      !ownSession ||
      !sessionId ||
      busy ||
      lock.current ||
      session.status === "stopping"
    )
      return;
    const original = session;
    void perform("stop", async () => {
      const x = await ipc("browserStop", { id: sessionId });
      if (!alive.current) return;
      if (
        !validSession(x) ||
        x.id !== original.id ||
        x.roomId !== original.roomId ||
        x.agentId !== original.agentId
      ) {
        setPollError(true);
        setAvailable(false);
        setNotice("Parada no verificada. Actualiza manualmente.");
        return;
      }
      setSession(x);
      if (!x.active) {
        const state = await ipc("browserStatus");
        if (alive.current) apply(state);
      }
    });
  }
  function close() {
    if (!busy) {
      setPreview(undefined);
      onClose();
    }
  }
  async function runAgentBrowser(op: string, payload: Record<string, unknown> = {}, okMsg?: string) {
    if (lock.current) return;
    lock.current = true;
    setBusy(op);
    setNotice("");
    try {
      const res = await ipc(op, payload);
      if (!alive.current) return;
      if (res === false) {
        setNotice("Operación cancelada por el usuario.");
        return;
      }
      if (res && typeof res === "object" && "engine" in res) {
        setAgentBrowser(res as AgentBrowserStatus);
      } else {
        const st = await ipc("browserStatus");
        if (alive.current && validStatus(st)) apply(st);
      }
      if (okMsg) setNotice(okMsg);
    } catch (err) {
      if (alive.current) setNotice(String(err).split("Error: ").pop() || "No se pudo completar la acción.");
    } finally {
      lock.current = false;
      if (alive.current) setBusy("");
    }
  }
  const hasAgentBrowser = !!agentBrowser;
  const showingChromium = hasAgentBrowser && panelTab === "chromium";
  return (
    <dialog
      ref={ref}
      className="browser-panel"
      aria-label={showingChromium ? "Navegador integrado de agentes" : "Navegador Obscura"}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header className="browser-heading">
        <div className="browser-icon">
          <Globe size={22} />
        </div>
        <div>
          <h2>{showingChromium ? "Navegador de agentes" : "Navegador Obscura"}</h2>
          <p>
            {showingChromium
              ? "Chromium + Playwright · Local y gratuito · Sesión aislada"
              : "Complemento opcional · Laboratorio local"}
          </p>
        </div>
        <button aria-label="Cerrar navegador" disabled={!!busy} onClick={close}>
          <X size={18} />
        </button>
      </header>
      {hasAgentBrowser && (
        <div className="browser-tabs" role="tablist" aria-label="Motor de navegador">
          <button
            role="tab"
            aria-selected={panelTab === "chromium"}
            disabled={!!busy}
            onClick={() => setPanelTab("chromium")}
          >
            Chromium (Playwright)
          </button>
          <button
            role="tab"
            aria-selected={panelTab === "obscura"}
            disabled={!!busy}
            onClick={() => setPanelTab("obscura")}
          >
            Obscura v0.3.0
          </button>
        </div>
      )}
      {showingChromium && agentBrowser ? (
        <div className="browser-agent-body">
          <section className="browser-card">
            <div className="browser-row">
              <h3>Estado de sesión aislada</h3>
              <span className={"browser-state " + (agentBrowser.active ? "browser-good" : "")}>
                {agentBrowser.active ? "Sesión activa" : agentBrowser.publicEnabled ? "Validado · listo" : "Laboratorio pendiente"}
              </span>
            </div>
            <p>
              Motor gratuito de código abierto ({agentBrowser.license}). Perfil temporal vacío: sin tus cookies, cuentas ni archivos personales. Bloquea red privada/local y no evade CAPTCHA.
            </p>
            <div className="browser-row">
              <small>
                Ejecutable: {agentBrowser.executableName || "No detectado"} · Agente: {agentBrowser.agent?.label || agentLabel || "Control manual"}
              </small>
              <div className="browser-actions">
                <button disabled={!!busy} onClick={() => void refresh()}>
                  <RefreshCw size={14} />
                  Actualizar
                </button>
                <button
                  disabled={!!busy || !agentBrowser.available || agentBrowser.active}
                  onClick={() => void runAgentBrowser("agentBrowserValidateLab", {}, "Laboratorio aislado validado.")}
                >
                  Validar laboratorio local
                </button>
                {!agentBrowser.active ? (
                  <button
                    className="browser-primary"
                    disabled={!!busy || !agentBrowser.available}
                    onClick={() =>
                      void (async () => {
                        if (!agentBrowser.publicEnabled) {
                          await runAgentBrowser("agentBrowserValidateLab", {}, "Laboratorio aislado validado.");
                        }
                        await runAgentBrowser(
                          "agentBrowserStart",
                          { mode: "public", ...(agentId ? { agentId } : {}) },
                          "Sesión aislada iniciada.",
                        );
                      })()
                    }
                  >
                    Iniciar navegador aislado
                  </button>
                ) : (
                  <button
                    disabled={!!busy}
                    onClick={() => void runAgentBrowser("agentBrowserStop", {}, "Navegador detenido y perfil temporal eliminado.")}
                  >
                    <Square size={13} />
                    Detener navegador
                  </button>
                )}
              </div>
            </div>
            {agentBrowser.labSummary && (
              <small role="status">
                Laboratorio: {agentBrowser.labSummary.passed ? "PASS" : "FALLÓ"} ·{" "}
                {Object.entries(agentBrowser.labSummary.checks).map(([k, v]) => `${k}:${v ? "OK" : "NO"}`).join(" · ")}
              </small>
            )}
            {agentBrowser.captchaDetected && (
              <div className="browser-warn" role="alert">
                Se detectó un desafío CAPTCHA o anti-bot. El navegador se detuvo sin intentar eludirlo; complétalo manualmente fuera de la sesión aislada si procede.
              </div>
            )}
          </section>
          <div className="browser-agent-grid">
            <section className="browser-card">
              <div className="browser-row">
                <h3>Página activa</h3>
                <span className="browser-state">{agentBrowser.mode === "lab" ? "Laboratorio" : agentBrowser.mode === "public" ? "Web pública" : "Inactivo"}</span>
              </div>
              <small>{agentBrowser.title || "Sin página cargada"} {agentBrowser.url ? "· " + agentBrowser.url : ""}</small>
              <div className="browser-input-row">
                <input
                  aria-label="URL pública"
                  placeholder="https://example.com"
                  value={urlInput}
                  disabled={!agentBrowser.active || !!busy}
                  onChange={(e) => setUrlInput(e.target.value)}
                />
                <button
                  className="browser-primary"
                  disabled={!agentBrowser.active || !!busy || !urlInput.trim()}
                  onClick={() => void runAgentBrowser("agentBrowserAction", { action: "navigate", url: urlInput.trim() })}
                >
                  Ir
                </button>
              </div>
              <div className="browser-input-row">
                <input
                  aria-label="Buscar en la web"
                  placeholder="Buscar información pública…"
                  value={searchInput}
                  disabled={!agentBrowser.active || !!busy || agentBrowser.mode !== "public"}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
                <button
                  disabled={!agentBrowser.active || !!busy || agentBrowser.mode !== "public" || !searchInput.trim()}
                  onClick={() => void runAgentBrowser("agentBrowserAction", { action: "search", query: searchInput.trim() })}
                >
                  Buscar
                </button>
              </div>
              <div className="browser-actions">
                <button disabled={!agentBrowser.active || !!busy} onClick={() => void runAgentBrowser("agentBrowserAction", { action: "read" }, "Contenido actualizado.")}>
                  Leer página
                </button>
                <button disabled={!agentBrowser.active || !!busy} onClick={() => void runAgentBrowser("agentBrowserAction", { action: "scroll", direction: "down" })}>
                  Bajar
                </button>
                <button disabled={!agentBrowser.active || !!busy} onClick={() => void runAgentBrowser("agentBrowserAction", { action: "scroll", direction: "up" })}>
                  Subir
                </button>
                <button disabled={!agentBrowser.active || !!busy} onClick={() => void runAgentBrowser("agentBrowserAction", { action: "back" })}>
                  Atrás
                </button>
              </div>
              {agentBrowser.screenshot?.base64 && (
                <img
                  className="browser-capture"
                  src={"data:image/png;base64," + agentBrowser.screenshot.base64}
                  alt="Vista previa de la página activa"
                />
              )}
              {agentBrowser.text && (
                <pre className="browser-text-preview">{agentBrowser.text.slice(0, 3000)}</pre>
              )}
            </section>
            <section className="browser-card">
              <h3>Interacciones autorizadas y acciones</h3>
              <p>Hacer clic o escribir requiere autorización nativa explícita en cada acción.</p>
              <div className="browser-input-row">
                <input
                  aria-label="Selector CSS"
                  placeholder="Ej.: a.more, button#submit"
                  value={selectorInput}
                  disabled={!agentBrowser.active || !!busy}
                  onChange={(e) => setSelectorInput(e.target.value)}
                />
                <button
                  disabled={!agentBrowser.active || !!busy || !selectorInput.trim()}
                  onClick={() => void runAgentBrowser("agentBrowserAction", { action: "click", selector: selectorInput.trim() })}
                >
                  Clic autorizado
                </button>
              </div>
              <div className="browser-input-row">
                <input
                  aria-label="Texto a escribir"
                  placeholder="Texto (sin enviar automáticamente)"
                  value={typeInput}
                  disabled={!agentBrowser.active || !!busy}
                  onChange={(e) => setTypeInput(e.target.value)}
                />
                <button
                  disabled={!agentBrowser.active || !!busy || !selectorInput.trim()}
                  onClick={() => void runAgentBrowser("agentBrowserAction", { action: "type", selector: selectorInput.trim(), text: typeInput })}
                >
                  Escribir autorizado
                </button>
              </div>
              <h4>Registro de acciones ({agentBrowser.actions.length})</h4>
              <ol className="browser-log">
                {agentBrowser.actions.length === 0 && <li>Sin acciones registradas todavía.</li>}
                {agentBrowser.actions.map((a, i) => (
                  <li key={i} className={a.ok ? "" : "bad"}>
                    <b>{a.kind}</b>: {a.detail}
                  </li>
                ))}
              </ol>
            </section>
          </div>
        </div>
      ) : (
      <div className="browser-body">
        <section className="browser-card">
          <div className="browser-row">
            <h3>Runtime</h3>
            <span
              className={
                "browser-state " +
                (runtime?.state === "verified" ? "browser-good" : "")
              }
            >
              {runtime?.state === "verified"
                ? "Runtime verificado"
                : runtime?.state === "missing"
                  ? "No instalado"
                  : runtime?.state === "invalid"
                    ? "Runtime inválido"
                    : "Sin verificar"}
            </span>
          </div>
          <p>
            Obscura v0.3.0 · Windows x64 · Apache-2.0. Descarga manual; no se
            instala automáticamente.
          </p>
          <code
            className="browser-release"
            aria-label="URL oficial de la versión"
          >
            {RELEASE.releaseUrl}
          </code>
          <small>{RELEASE.archiveName}</small>
          {platformSupported === false && (
            <p role="status">
              Plataforma no compatible. El complemento requiere Windows x64.
            </p>
          )}
          <details>
            <summary>SHA-256 fijado del ZIP</summary>
            <code className="browser-release">{RELEASE.sha256}</code>
          </details>
          <div className="browser-actions">
            <button disabled={!!busy} onClick={() => void refresh()}>
              <RefreshCw size={14} />
              Actualizar estado
            </button>
            <button disabled={!canPreview} onClick={chooseArchive}>
              Verificar ZIP
            </button>
          </div>
          {runtime?.state === "invalid" && (
            <p role="status">
              No se ejecutará ni sobrescribirá un runtime inválido.
            </p>
          )}
          {preview && (
            <div className="browser-preview">
              <h4>
                <ShieldCheck size={16} /> ZIP revisado · autorización pendiente
              </h4>
              <p>
                Revisión local de la versión fijada, tamaño{" "}
                {Math.round(preview.size / 1024)} KiB. No se ejecutará al
                instalar.
              </p>
              <small>Huella de esta revisión</small>
              <code className="browser-release">{preview.digest}</code>
              <small>
                Válida hasta{" "}
                {new Date(preview.expiresAt).toLocaleTimeString("es-ES")}
              </small>
              <div className="browser-actions">
                <button disabled={!!busy} onClick={() => setPreview(undefined)}>
                  Cancelar revisión
                </button>
                <button
                  className="browser-primary"
                  disabled={!canPreview}
                  onClick={install}
                >
                  Instalar copia verificada
                </button>
              </div>
            </div>
          )}
        </section>
        <section className="browser-card browser-lab">
          <div className="browser-row">
            <h3>Prueba de laboratorio</h3>
            <span className="browser-state">Página fija</span>
          </div>
          <p>
            Prueba independiente. No envía mensajes, adjuntos ni capturas a
            modelos o agentes. No admite navegación web libre, proxies ni
            CAPTCHA.
          </p>
          <div className="browser-scope">
            <span>Perfil seleccionado</span>
            <strong>
              {selected
                ? agentLabel
                : "Selecciona una sala y un perfil habilitado"}
            </strong>
          </div>
          {platformSupported === true && !fixtureAvailable && (
            <p role="status">
              Laboratorio preparado; ejecución pendiente de aislamiento del
              proceso. No se iniciará Obscura en esta versión.
            </p>
          )}
          {(blocked || !available) && (
            <p>
              Hay actividad o disponibilidad local sin confirmar; instalación y
              prueba bloqueadas.
            </p>
          )}
          <div className="browser-actions">
            <button
              className="browser-primary"
              disabled={!canRun}
              onClick={run}
            >
              Prueba de laboratorio
            </button>
          </div>
          {session && ownSession && (
            <div className="browser-session">
              <div className="browser-row">
                <strong>
                  {pollError
                    ? "Último estado registrado: " + STATUS[session.status]
                    : session.status === "completed" &&
                        (session.text !== FIXTURE_MARKER ||
                          (session.screenshot != null && (!src || imageError)))
                      ? "Resultado no verificable"
                      : STATUS[session.status]}
                </strong>
                <span className="browser-state">{STAGE[session.stage]}</span>
              </div>
              <small>
                {session.agentLabel} · Registro local del laboratorio
              </small>
              {session.active && (
                <button
                  disabled={!!busy || session.status === "stopping"}
                  onClick={stop}
                >
                  <Square size={13} />
                  Detener laboratorio
                </button>
              )}
              {session.status === "completed" &&
                runtime?.state === "verified" &&
                !pollError &&
                !session.active &&
                session.stage === "closed" && (
                  <>
                    {session.text === FIXTURE_MARKER && (
                      <pre>{session.text.slice(0, 8192)}</pre>
                    )}
                    {session.text !== FIXTURE_MARKER && (
                      <p>Lectura de laboratorio no verificable.</p>
                    )}
                    {src && !imageError ? (
                      <img
                        className="browser-capture"
                        src={src}
                        alt="Captura del laboratorio Obscura"
                        onError={() => setImageError(true)}
                      />
                    ) : (
                      session.screenshot && <p>Captura no verificable.</p>
                    )}
                  </>
                )}
            </div>
          )}
          {session && !ownSession && (
            <p>
              Hay un registro de otra sala o perfil. Selecciónalos para ver su
              evidencia o detener la sesión.
            </p>
          )}
          <small>
            El uso en Internet y el aislamiento de red real siguen pendientes de
            validación. Cerrar este panel no detiene la sesión.
          </small>
        </section>
      </div>
      )}
      <footer className="browser-footer" role="status" aria-live="polite">
        {busy
          ? "Operación local en curso…"
          : notice || "Sin acción automática."}
      </footer>
    </dialog>
  );
}
