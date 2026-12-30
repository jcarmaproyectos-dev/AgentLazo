import {usePanelAlerts} from "./notifications";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { LocalMarkdown } from "./local-markdown";
import { BrowserPanel } from "./browser-panel";
import { GroupArtifactsView, GroupArtifactDetail, type GroupArtifact } from "./group-artifacts-panel";
import {
  AtSign,
  Plus,
  Users,
  FolderOpen,
  RefreshCw,
  ShieldCheck,
  ArrowUp,
  MessageSquare,
  Layers,
  LayoutDashboard, Bot, FolderGit2, Columns3, History, ChartNoAxesCombined, Settings, Cpu, BookOpen,
  Square,
  Globe,
  Pencil,
  Archive,
  Trash2,
  Search,
  X,
  ChevronDown,
} from "lucide-react";
import "./team-panel.css";
import "./conversation-messages.css";

import { Orbit } from "./orbit";
import { ResizeHandle, usePaneWidth } from "./resize-handle";
type Engine = "ollama" | "codex" | "agy";
type TeamMode = "serial" | "parallel";
type TeamPolicy = {
  mode: TeamMode;
  revision: number;
  limit: number;
  active: number;
  reserved: number;
  canChange: boolean;
  localActive: 0 | 1;
  hybrid: boolean;
  hybridTarget: null | { roomId: string; turnId: string; agentId: string };
};
const policyId = (x: any): x is string =>
  typeof x === "string" &&
  x.length > 0 &&
  x.length <= 128 &&
  /^[a-zA-Z0-9_-]+$/.test(x);
function validTeamPolicy(v: any): v is TeamPolicy {
  return (
    !!v &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    Object.keys(v).length === 9 &&
    ["serial", "parallel"].includes(v.mode) &&
    Number.isSafeInteger(v.revision) &&
    v.revision >= 1 &&
    Number.isSafeInteger(v.limit) &&
    v.limit >= 0 &&
    v.limit <= (v.mode === "serial" ? 1 : 2) &&
    Number.isSafeInteger(v.active) &&
    v.active >= 0 &&
    v.active <= 2 &&
    Number.isSafeInteger(v.reserved) &&
    v.reserved >= 0 &&
    v.reserved <= 1 &&
    typeof v.canChange === "boolean" &&
    [0, 1].includes(v.localActive) &&
    typeof v.hybrid === "boolean" &&
    (!v.canChange ||
      (v.active === 0 && v.reserved === 0 && v.localActive === 0)) &&
    (!v.hybrid ||
      (v.active === 1 &&
        v.localActive === 1 &&
        v.mode === "parallel" &&
        v.limit === 2 &&
        !v.canChange)) &&
    (v.hybridTarget === null ||
      (v.mode === "parallel" &&
        v.limit === 2 &&
        v.localActive === 1 &&
        v.active === 0 &&
        v.reserved === 0 &&
        !v.canChange &&
        !v.hybrid &&
        v.hybridTarget &&
        typeof v.hybridTarget === "object" &&
        !Array.isArray(v.hybridTarget) &&
        Object.keys(v.hybridTarget).length === 3 &&
        policyId(v.hybridTarget.roomId) &&
        policyId(v.hybridTarget.turnId) &&
        policyId(v.hybridTarget.agentId)))
  );
}
type CliEngine = "codex" | "agy";
type CliConfig = { engine: CliEngine; model: string; effort: string };
type CliChoice = { model: string; effort: string };
type CliInfo = {
  engine: CliEngine;
  model: string;
  source: "codex_model_list" | "agy_model_variant";
  efforts: string[];
  defaultEffort: string | null;
  choices: CliChoice[];
  observedAt: number;
};
const CODEX_EFFORTS = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "focused",
] as const;
const AGY_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
const cliLevels = (engine: CliEngine): readonly string[] =>
  engine === "codex" ? CODEX_EFFORTS : AGY_EFFORTS;
const modelToken = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[A-Za-z0-9][A-Za-z0-9_.-]{0,150}$/.test(v) &&
  !v.includes("..");
const agyVariant = (m: string) =>
  m.match(/^([a-z0-9]+(?:[.-][a-z0-9]+)+)-(low|medium|high|xhigh|max)$/);
function validCliConfig(v: any): v is CliConfig {
  return (
    !!v &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    Object.keys(v).length === 3 &&
    ["codex", "agy"].includes(v.engine) &&
    modelToken(v.model) &&
    cliLevels(v.engine).includes(v.effort) &&
    (v.engine === "codex" || agyVariant(v.model)?.[2] === v.effort)
  );
}
function sameCliConfig(a: unknown, b: unknown) {
  if (a == null || b == null) return a == null && b == null;
  return (
    validCliConfig(a) &&
    validCliConfig(b) &&
    a.engine === b.engine &&
    a.model === b.model &&
    a.effort === b.effort
  );
}
function validCliInfo(v: any, engine: CliEngine, model: string): v is CliInfo {
  const levels = cliLevels(engine);
  if (
    !v ||
    typeof v !== "object" ||
    Array.isArray(v) ||
    Object.keys(v).length !== 7 ||
    v.engine !== engine ||
    v.model !== model ||
    !modelToken(v.model) ||
    v.source !==
      (engine === "codex" ? "codex_model_list" : "agy_model_variant") ||
    !Number.isFinite(v.observedAt) ||
    v.observedAt <= 0 ||
    v.observedAt > Date.now() + 1000 ||
    !Array.isArray(v.efforts) ||
    !v.efforts.length ||
    v.efforts.length > levels.length ||
    !v.efforts.every(
      (e: unknown) => typeof e === "string" && levels.includes(e),
    ) ||
    new Set(v.efforts).size !== v.efforts.length ||
    !v.efforts.includes(v.defaultEffort) ||
    !Array.isArray(v.choices) ||
    !v.choices.length ||
    v.choices.length > levels.length ||
    !v.choices.every(
      (c: any) =>
        c &&
        typeof c === "object" &&
        !Array.isArray(c) &&
        Object.keys(c).length === 2 &&
        modelToken(c.model) &&
        typeof c.effort === "string" &&
        levels.includes(c.effort),
    ) ||
    new Set(v.choices.map((c: any) => c.effort)).size !== v.choices.length
  )
    return false;
  if (engine === "codex")
    return (
      v.choices.length === v.efforts.length &&
      v.choices.every(
        (c: CliChoice) => c.model === model && v.efforts.includes(c.effort),
      )
    );
  const current = agyVariant(model);
  return (
    !!current &&
    v.efforts.length === 1 &&
    v.efforts[0] === current[2] &&
    v.defaultEffort === current[2] &&
    v.choices.every((c: CliChoice) => {
      const sibling = agyVariant(c.model);
      return !!sibling && sibling[1] === current[1] && sibling[2] === c.effort;
    }) &&
    v.choices.some(
      (c: CliChoice) => c.model === model && c.effort === current[2],
    )
  );
}
function CliConfigView({ value }: { value?: CliConfig | null }) {
  if (!validCliConfig(value)) return null;
  return (
    <div className="team-cli-config">
      <small>Razonamiento solicitado: {value.effort}</small>
      <small>Modelo {value.model} · no acredita uso externo.</small>
    </div>
  );
}
const LOCAL_NUMS = {
  num_ctx: {
    label: "Contexto (tokens)",
    min: 1024,
    max: 16384,
    integer: true,
    placeholder: "8192",
  },
  num_predict: {
    label: "Máx. tokens de salida",
    min: 1,
    max: 2048,
    integer: true,
    placeholder: "256",
  },
  temperature: {
    label: "Temperatura",
    min: 0,
    max: 2,
    integer: false,
    placeholder: "0.2",
  },
  top_p: {
    label: "Top P",
    min: 0.05,
    max: 1,
    integer: false,
    placeholder: "Modelo",
  },
  repeat_penalty: {
    label: "Penalización repetición",
    min: 0.5,
    max: 2.5,
    integer: false,
    placeholder: "Modelo",
  },
} as const;
type LocalNum = keyof typeof LOCAL_NUMS;
type LocalThink =
  boolean | "off" | "low" | "medium" | "high" | "xhigh" | "auto";
type LocalOptions = Partial<Record<LocalNum, number>> & { think?: LocalThink };
type LocalConfig = { model: string; digest: string; options: LocalOptions };
type LocalExecution = {
  modelDigest: string;
  options: LocalOptions & { keep_alive?: 0 };
};
type LocalInfo = {
  name: string;
  digest: string;
  size: number;
  capabilities: string[];
  thinkingValues: Exclude<LocalThink, "auto">[];
};
type LocalDraft = Record<LocalNum, string> & { think: string };
const thinkChoice = (v: unknown): v is LocalThink =>
  v === true ||
  v === false ||
  ["off", "low", "medium", "high", "xhigh", "auto"].includes(v as string);
const hexDigest = (v: unknown): v is string =>
  typeof v === "string" && /^[a-f0-9]{64}$/i.test(v);
function allowedNum(k: LocalNum, v: unknown) {
  const spec = LOCAL_NUMS[k];
  return (
    typeof v === "number" &&
    Number.isFinite(v) &&
    v >= spec.min &&
    v <= spec.max &&
    (!spec.integer || Number.isInteger(v))
  );
}
function validLocalOptions(v: unknown, effective = false): v is LocalOptions {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  return Object.entries(v).every(([k, x]) =>
    k === "think"
      ? thinkChoice(x)
      : k === "keep_alive"
        ? effective && x === 0
        : Object.hasOwn(LOCAL_NUMS, k) && allowedNum(k as LocalNum, x),
  );
}
function validLocalConfig(v: any): v is LocalConfig {
  return (
    !!v &&
    typeof v.model === "string" &&
    hexDigest(v.digest) &&
    validLocalOptions(v.options)
  );
}
function validLocalExecution(v: any): v is LocalExecution {
  return (
    !!v &&
    hexDigest(v.modelDigest) &&
    validLocalOptions(v.options, true) &&
    Object.hasOwn(v.options, "num_ctx") &&
    Object.hasOwn(v.options, "num_predict") &&
    Object.hasOwn(v.options, "temperature") &&
    (v.options as LocalExecution["options"]).keep_alive === 0 &&
    v.options.think !== "auto"
  );
}
function toLocalDraft(o: LocalOptions = {}): LocalDraft {
  return {
    num_ctx: o.num_ctx === undefined ? "" : String(o.num_ctx),
    num_predict: o.num_predict === undefined ? "" : String(o.num_predict),
    temperature: o.temperature === undefined ? "" : String(o.temperature),
    top_p: o.top_p === undefined ? "" : String(o.top_p),
    repeat_penalty:
      o.repeat_penalty === undefined ? "" : String(o.repeat_penalty),
    think: o.think === undefined ? "" : String(o.think),
  };
}
function parseLocalDraft(
  d: LocalDraft,
  info?: LocalInfo,
): { options: LocalOptions; error?: string } {
  const options: LocalOptions = {};
  for (const k of Object.keys(LOCAL_NUMS) as LocalNum[]) {
    const raw = d[k].trim();
    if (!raw) continue;
    const n = Number(raw);
    if (!allowedNum(k, n)) {
      const spec = LOCAL_NUMS[k];
      return {
        options,
        error:
          spec.label +
          ": valor " +
          (spec.integer ? "entero " : "") +
          "entre " +
          spec.min +
          " y " +
          spec.max,
      };
    }
    options[k] = n;
  }
  if (d.think) {
    const v = d.think === "false" ? false : d.think === "true" ? true : d.think;
    if (
      !thinkChoice(v) ||
      (v !== "auto" &&
        (!info?.capabilities.includes("thinking") ||
          !info.thinkingValues.includes(v)))
    )
      return {
        options,
        error: info
          ? "Razonamiento no anunciado por el modelo verificado."
          : "Verifica el modelo antes de guardar el razonamiento.",
      };
    options.think = v;
  }
  return { options };
}
function effectiveMatches(
  e: LocalExecution,
  a: Agent | undefined,
  tools: boolean,
) {
  const cfg = validLocalConfig(a?.localConfig) ? a.localConfig : undefined,
    o = e.options;
  if (cfg && e.modelDigest.toLowerCase() !== cfg.digest.toLowerCase())
    return false;
  if (
    o.num_ctx !== (tools ? 16384 : (cfg?.options.num_ctx ?? 8192)) ||
    o.num_predict !== (tools ? 384 : (cfg?.options.num_predict ?? 256)) ||
    o.temperature !== (cfg?.options.temperature ?? 0.2)
  )
    return false;
  if (
    o.top_p !== cfg?.options.top_p ||
    o.repeat_penalty !== cfg?.options.repeat_penalty
  )
    return false;
  if (
    cfg?.options.think === undefined &&
    o.think !== undefined &&
    o.think !== false
  )
    return false;
  if (cfg?.options.think === "auto" && o.think !== undefined) return false;
  if (
    cfg?.options.think !== undefined &&
    cfg.options.think !== "auto" &&
    o.think !== cfg.options.think
  )
    return false;
  return true;
}
function sameExecution(a: LocalExecution, b: LocalExecution) {
  return (
    a.modelDigest === b.modelDigest &&
    Object.keys(a.options).length === Object.keys(b.options).length &&
    Object.entries(a.options).every(
      ([k, v]) => b.options[k as keyof LocalExecution["options"]] === v,
    )
  );
}
function LocalExecutionView({ value }: { value?: LocalExecution }) {
  if (!validLocalExecution(value)) return null;
  const o = value.options;
  return (
    <div className="team-local-execution">
      <small>
        Parámetros autorizados · SHA-256{" "}
        <span title={value.modelDigest}>{value.modelDigest.slice(0, 12)}…</span>
      </small>
      <small>
        {o.num_ctx !== undefined
          ? "Contexto " + o.num_ctx
          : "Contexto predeterminado"}{" "}
        ·{" "}
        {o.num_predict !== undefined
          ? "Salida " + o.num_predict
          : "Salida predeterminada"}{" "}
        ·{" "}
        {o.temperature !== undefined
          ? "Temperatura " + o.temperature
          : "Temperatura del modelo"}
      </small>
      <small>
        {o.top_p !== undefined ? "Top P " + o.top_p : "Top P del modelo"} ·{" "}
        {o.repeat_penalty !== undefined
          ? "Repetición " + o.repeat_penalty
          : "Repetición del modelo"}{" "}
        · Razonamiento{" "}
        {o.think === undefined ? "predeterminado" : String(o.think)} · Memoria 0
      </small>
    </div>
  );
}
type Agent = {
  id: string;
  revision: number;
  alias: string;
  label: string;
  color: string;
  engine: Engine;
  model: string | null;
  role: string;
  enabled: boolean;
  localConfig?: LocalConfig | null;
  cliConfig?: CliConfig | null;
};
type Room = {
  id: string;
  revision: number;
  title: string;
  workspaceId: string | null;
  participantIds: string[];
  createdAt: number;
  kind?: "group" | "direct";
  directAgentId?: string;
  archivedAt?: number;
  memberSince?: Record<string, number>;
};
type Handoff = {
  turnId: string;
  agentId: string;
  taskId: string | null;
  statusLabel: string;
  phase:
    | "draft"
    | "queued"
    | "running"
    | "recorded"
    | "paused"
    | "error"
    | "unknown";
  engine: Engine;
  model: string | null;
  sent?: boolean | null;
  result?: string;
  resultLabel?: string;
  skillRef?: CliSkillMeta;
  cliConfig?: CliConfig;
};
type HandoffPreview = {
  previewId: string;
  digest: string;
  goal: string;
  projectName: string;
  agentId: string;
  alias: string;
  label: string;
  engine: Engine;
  model: string | null;
  expiresAt: number;
  turnId: string;
  hybridReview?: boolean;
  skillReference?: CliSkillReference;
  cliConfig?: CliConfig;
};
function checkedHandoff(t: Target, turnId: string): Handoff | undefined {
  const h = t.handoff;
  if (
    !h ||
    !sameCliConfig(h.cliConfig, t.cliConfig) ||
    (h.skillRef !== undefined && !validCliSkillMeta(h.skillRef)) ||
    h.turnId !== turnId ||
    h.agentId !== t.agentId ||
    h.engine !== t.engine ||
    (h.model !== null && typeof h.model !== "string") ||
    typeof h.statusLabel !== "string" ||
    ![
      "draft",
      "queued",
      "running",
      "recorded",
      "paused",
      "error",
      "unknown",
    ].includes(h.phase) ||
    !(
      h.taskId === null ||
      (typeof h.taskId === "string" &&
        h.taskId.length > 0 &&
        h.taskId.length <= 128)
    )
  )
    return undefined;
  return h;
}
const READ_TOOL_NAMES = ["list_files", "read_file", "search_text"] as const;
type ReadToolName = (typeof READ_TOOL_NAMES)[number];
type ToolScope = {
  agentId: string;
  workspaceId: string;
  workspaceName: string;
  toolNames: ReadToolName[];
  maxCalls: 6;
  maxBytes: 12288;
};
type ToolReceipt = {
  tool: ReadToolName;
  ok: boolean;
  call: number;
  bytes: number;
};
function checkedToolScope(
  v: any,
  agentId: string,
  workspaceId: string,
  workspaceName: string,
): v is ToolScope {
  return (
    !!v &&
    v.agentId === agentId &&
    v.workspaceId === workspaceId &&
    v.workspaceName === workspaceName &&
    Array.isArray(v.toolNames) &&
    v.toolNames.length === READ_TOOL_NAMES.length &&
    new Set(v.toolNames).size === READ_TOOL_NAMES.length &&
    READ_TOOL_NAMES.every((n) => v.toolNames.includes(n)) &&
    v.maxCalls === 6 &&
    v.maxBytes === 12288
  );
}
function toolReceiptList(value: unknown): ToolReceipt[] | undefined {
  if (!Array.isArray(value) || value.length > 6) return undefined;
  const valid = value.every(
    (r: any) =>
      r &&
      READ_TOOL_NAMES.includes(r.tool) &&
      typeof r.ok === "boolean" &&
      Number.isSafeInteger(r.call) &&
      r.call >= 1 &&
      r.call <= 6 &&
      Number.isSafeInteger(r.bytes) &&
      r.bytes >= 0 &&
      r.bytes <= 12288,
  );
  if (
    !valid ||
    new Set(value.map((r) => r.call)).size !== value.length ||
    value.reduce((sum, r) => sum + r.bytes, 0) > 12288
  )
    return undefined;
  return value.map((r) => ({
    tool: r.tool,
    ok: r.ok,
    call: r.call,
    bytes: r.bytes,
  }));
}
function ToolReceipts({ target }: { target: Target }) {
  if (target.readTools !== true || target.engine !== "ollama") return null;
  const list =
    target.toolReceipts === undefined
      ? undefined
      : toolReceiptList(target.toolReceipts);
  return (
    <div className="team-tool-receipt">
      <b>Lectura local autorizada</b>
      <small>Solo list/read/search · hasta 6 operaciones / 12 KiB</small>
      {list ? (
        <>
          <small>
            {list.filter((r) => r.ok).length}/{list.length} operaciones
            correctas · {list.reduce((sum, r) => sum + r.bytes, 0)} B
          </small>
          {list.map((r) => (
            <small key={r.call}>
              {r.call}. {r.tool} · {r.ok ? "Correcta" : "Error"} · {r.bytes} B
            </small>
          ))}
        </>
      ) : target.toolReceipts !== undefined ? (
        <small>
          Recibos no verificables. No se muestran datos de archivos.
        </small>
      ) : (
        <small>Sin recibos observados.</small>
      )}
    </div>
  );
}
type Target = {
  agentId: string;
  agentRevision?: number;
  alias?: string;
  label?: string;
  engine: Engine;
  model: string | null;
  state?: string;
  reason?: string;
  responseId?: string;
  handoff?: Handoff;
  readTools?: boolean;
  toolReceipts?: unknown[];
  localExecution?: LocalExecution;
  cliConfig?: CliConfig;
};
type Turn = {
  id: string;
  roomId: string;
  state: string;
  targets: Target[];
  active?: boolean;
  digest?: string;
  skillRef?: SkillMeta;
};
type Message = {
  id: string;
  seq: number;
  turnId: string;
  author: { kind: string; id?: string; alias?: string; label?: string };
  text: string;
  state?: string;
  engine?: Engine;
  model?: string;
  createdAt: number;
};
type RoomRead = {
  room: Room;
  messages: Message[];
  turns: Turn[];
  seq: number;
  cachedCli?: Catalog["cli"];
};
type SkillAssignment = {
  id: string;
  name: string;
  digest: string;
  integrity?: "verified" | "changed_or_missing";
};
type SkillMeta = {
  id: string;
  name: string;
  digest: string;
  scope: "local_only";
};
type SkillReference = SkillMeta & { instructions: string };
type CliSkillMeta = Omit<SkillMeta, "scope"> & { scope: "cli_explicit" };
type CliSkillReference = CliSkillMeta & { instructions: string };
type CliSkillChoice = SkillChoice & { turnId: string; agentId: string };
type SkillChoice = { id: string; digest: string; workspaceId: string };
type Space = { id: string; name: string; skills?: SkillAssignment[] };
const validAssignment = (a: any): a is SkillAssignment =>
  !!a &&
  typeof a.id === "string" &&
  typeof a.name === "string" &&
  typeof a.digest === "string" &&
  /^[a-f0-9]{64}$/i.test(a.digest);
const validSkillMeta = (a: any): a is SkillMeta =>
  validAssignment(a) && (a as any).scope === "local_only";
const validSkillReference = (a: any): a is SkillReference =>
  validSkillMeta(a) && typeof (a as any).instructions === "string";
const validCliSkillMeta = (a: any): a is CliSkillMeta =>
  validAssignment(a) && (a as any).scope === "cli_explicit";
const validCliSkillReference = (a: any): a is CliSkillReference =>
  validCliSkillMeta(a) && typeof (a as any).instructions === "string";
const sameSkill = (
  a: { id: string; digest: string; name?: string },
  b: { id: string; digest: string; name?: string },
) =>
  a.id === b.id &&
  a.digest === b.digest &&
  (a.name === undefined || b.name === undefined || a.name === b.name);
function CliSkillBadge({ value }: { value?: CliSkillMeta }) {
  return validCliSkillMeta(value) ? (
    <small className="team-skill-badge" title={"SHA-256 " + value.digest}>
      Skill CLI: {value.name} · SHA-256 {value.digest.slice(0, 12)}…
    </small>
  ) : null;
}
function SkillBadge({ value }: { value?: SkillMeta }) {
  return validSkillMeta(value) ? (
    <small className="team-skill-badge" title={"SHA-256 " + value.digest}>
      Skill local: {value.name} · SHA-256 {value.digest.slice(0, 12)}…
    </small>
  ) : null;
}
export type LocalCache = {
  models: { name: string; size?: number; digest?: string }[];
  status?: "available" | "unavailable" | "unknown";
  observedAt?: number | null;
};
export type Catalog = {
  local: { name: string; size?: number; digest?: string }[];
  localStatus?: "available" | "unavailable" | "unknown";
  cli: {
    engine: Engine;
    models: string[];
    quota: number | null;
    observedAt?: number | null;
    status?: "cached" | "unknown";
  }[];
};
type Preview = {
  previewId: string;
  digest: string;
  text: string;
  recipients: Target[];
  contextPreview: unknown;
  skillReference?: SkillReference;
  toolScope?: ToolScope;
  expiresAt: number;
};
type Draft = {
  alias: string;
  label: string;
  color: string;
  engine: Engine;
  model: string | null;
  role: string;
  enabled: boolean;
};
const draftDefault: Draft = {
  alias: "",
  label: "",
  color: "#376353",
  engine: "ollama",
  model: null,
  role: "",
  enabled: true,
};
const palette = [
  "#376353", "#924d3c", "#70557a", "#385a73", "#775720", "#774456",
  "#bca7ff",
  "#7ee1c2",
  "#99c9ff",
  "#f6cc85",
  "#ffa5a1",
  "#d6acf0",
];
const ipc = (op: string, x?: Record<string, unknown>) =>
  window.bridge.call(op, x);
const engineLabel = (e: Engine) =>
  ({ ollama: "Ollama local", codex: "Codex CLI", agy: "Antigravity CLI" })[e] ||
  String(e);
const stateLabel = (v?: string) =>
  ({
    sent: "Registrado",
    queued: "En cola",
    running: "En curso",
    succeeded: "Respuesta recibida",
    completed: "Completada",
    partial: "Parcial",
    failed: "Error",
    cancel_requested: "Parada solicitada",
    cancelled: "Cancelada",
    interrupted: "Interrumpida",
    rejected: "Rechazada",
    cli_pending: "Pendiente de envío",
  })[v || ""] ||
  v ||
  "Sin estado";
const activeTurn = (t: Turn) =>
  t.active === true ||
  t.targets.some((a) =>
    ["queued", "running", "cancel_requested"].includes(a.state || ""),
  );
const safeColor = (c?: string): string =>
  /^#[0-9a-f]{6}$/i.test(c || "") ? c! : "#bca7ff";
// Keep the exact profile swatch and choose the more legible foreground.
function messageStyle(profileColor?: string): React.CSSProperties {
  const color = safeColor(profileColor);
  const [r, g, b] = [1, 3, 5].map((offset) => {
    const channel = parseInt(color.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return {
    "--speaker": color,
    "--speaker-text": luminance > 0.179 ? "#000" : "#fff",
  } as React.CSSProperties;
}

function Avatar({
  label,
  color,
  size = "sm",
}: {
  label: string;
  color?: string;
  size?: "sm" | "lg";
}) {
  return (
    <span
      className={"team-avatar " + size}
      style={{ ...messageStyle(color), "--agent-color": safeColor(color) } as React.CSSProperties}
      aria-hidden="true"
    >
      {Array.from(label || "?")[0]?.toLocaleUpperCase()}
    </span>
  );
}
function Status({ state }: { state?: string }) {
  return (
    <span
      className={
        "team-status " +
        (state === "succeeded" || state === "completed"
          ? "ok"
          : state === "running" || state === "cancel_requested"
            ? "warn"
            : state === "failed" || state === "rejected"
              ? "bad"
              : "")
      }
    >
      {stateLabel(state)}
    </span>
  );
}
const listOf = <T,>(v: unknown, guard: (v: any) => boolean): T[] => {
  if (!Array.isArray(v) || !v.every(guard))
    throw Error("Respuesta no verificable");
  return v as T[];
};
const isAgent = (a: any): a is Agent =>
  !!a &&
  typeof a.id === "string" &&
  typeof a.revision === "number" &&
  typeof a.alias === "string" &&
  typeof a.label === "string" &&
  ["ollama", "codex", "agy"].includes(a.engine) &&
  (a.model === null || typeof a.model === "string") &&
  typeof a.enabled === "boolean";
const isRoom = (r: any): r is Room =>
  !!r &&
  typeof r.id === "string" &&
  typeof r.title === "string" &&
  typeof r.revision === "number" &&
  (r.workspaceId === null || typeof r.workspaceId === "string") &&
  (r.kind === undefined || r.kind === "group" || r.kind === "direct") &&
  (r.directAgentId === undefined || typeof r.directAgentId === "string") &&
  (r.archivedAt === undefined || typeof r.archivedAt === "number") &&
  Array.isArray(r.participantIds) &&
  r.participantIds.every((x: unknown) => typeof x === "string");
const isTurn = (t: any): t is Turn =>
  !!t &&
  typeof t.id === "string" &&
  typeof t.roomId === "string" &&
  typeof t.state === "string" &&
  Array.isArray(t.targets) &&
  t.targets.every((x: any) => x && typeof x.agentId === "string");
const isMessage = (m: any): m is Message =>
  !!m &&
  typeof m.id === "string" &&
  typeof m.seq === "number" &&
  typeof m.text === "string" &&
  typeof m.author?.kind === "string";
function readRoom(v: any, id: string): RoomRead {
  if (!v || !isRoom(v.room) || v.room.id !== id || typeof v.seq !== "number")
    throw Error("Sala no verificable");
  return {
    room: v.room,
    messages: listOf<Message>(v.messages, isMessage),
    turns: listOf<Turn>(v.turns, isTurn),
    seq: v.seq,
    cachedCli: Array.isArray(v.cachedCli)
      ? v.cachedCli.filter(
          (c: any) =>
            c &&
            ["codex", "agy"].includes(c.engine) &&
            Array.isArray(c.models) &&
            c.models.every((m: unknown) => typeof m === "string"),
        )
      : undefined,
  };
}
function contextText(v: unknown) {
  if (typeof v === "string") return v;
  if (v === undefined) return "Sin contexto devuelto";
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return "Contexto no verificable";
  }
}
const stamp = (t: number) =>
  Number.isFinite(t)
    ? new Date(t).toLocaleTimeString("es", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
export function TeamPanel({
  active,
  openClassic,
  openClassicTask,
  cachedCli,
  cachedLocal,
  cliAuthorized = false,
  sendOnEnter = true,
  autoApproveTools = false,
}: {
  active: boolean;
  openClassic: (index: number) => void;
  openClassicTask?: (id: string) => void | Promise<void>;
  cachedCli?: Catalog["cli"];
  cachedLocal?: LocalCache;
  cliAuthorized?: boolean;
  sendOnEnter?: boolean;
  autoApproveTools?: boolean;
}) {
  const [localAutoApprove, setLocalAutoApprove] = useState(false);
  const effectiveAutoApprove = autoApproveTools || localAutoApprove;
  const [leftWidth, setLeftWidth, resetLeft] = usePaneWidth("agentlazo.width.team.left", 232, 180, 380);
  const [rightWidth, setRightWidth, resetRight] = usePaneWidth("agentlazo.width.team.right", 280, 200, 420);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [agents, setAgents] = useState<Agent[]>([]),
    [rooms, setRooms] = useState<Room[]>([]),
    [spaces, setSpaces] = useState<Space[]>([]),
    [room, setRoom] = useState<RoomRead>(),
    [profile, setProfile] = useState(""),
    [editing, setEditing] = useState(false),
    [agentDraft, setAgentDraft] = useState<Draft>(draftDefault),
    [localInfo, setLocalInfo] = useState<LocalInfo>(),
    [localDraft, setLocalDraft] = useState<LocalDraft>(toLocalDraft()),
    [useCustom, setUseCustom] = useState(false),
    [cliInfo, setCliInfo] = useState<CliInfo>(),
    [cliDraft, setCliDraft] = useState<CliConfig>();
  const [catalog, setCatalog] = useState<Catalog>(),
    [draft, setDraft] = useState(""),
    [skillChoice, setSkillChoice] = useState<SkillChoice>(),
    [toolChoice, setToolChoice] = useState<{
      roomId: string;
      agentId: string;
    }>(),
    [cliSkillChoice, setCliSkillChoice] = useState<CliSkillChoice>(),
    [skillHelp, setSkillHelp] = useState(false),
    [preview, setPreview] = useState<Preview>(),
    [handoffPreview, setHandoffPreview] = useState<HandoffPreview>(),
    [handoffUnverified, setHandoffUnverified] = useState(false),
    [handoffLinkHelp, setHandoffLinkHelp] = useState(false),
    [stoppingClassic, setStoppingClassic] = useState<string[]>([]),
    [newRoom, setNewRoom] = useState(false),
    [title, setTitle] = useState(""),
    [spaceId, setSpaceId] = useState(""),
    [newSpace, setNewSpace] = useState(""),
    [participants, setParticipants] = useState<string[]>([]),
    [busy, setBusy] = useState(""),
    [err, setErr] = useState(""),
    [notice, setNotice] = useState(""),
    [teamPolicy, setTeamPolicy] = useState<TeamPolicy>();
  const alerts=usePanelAlerts(active,"Equipo",err,notice);
  const [browserOpen, setBrowserOpen] = useState(false);
  const [roomView,setRoomView]=useState<"chat"|"files">("chat");
  const [artifact,setArtifact]=useState<GroupArtifact>();
  const [artifactCount,setArtifactCount]=useState<number>();
  const [originSeq,setOriginSeq]=useState<number>();
  const [groupMenuOpen, setGroupMenuOpen] = useState(false);
  const [groupMenuMode, setGroupMenuMode] = useState<"menu" | "rename" | "members" | "delete">("menu");
  const [renameDraft, setRenameDraft] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [memberSelection, setMemberSelection] = useState<string[]>([]);
  useEffect(() => {
    setGroupMenuOpen(false);
    setGroupMenuMode("menu");
    setRoomView("chat");setArtifact(undefined);setArtifactCount(undefined);setOriginSeq(undefined);
  }, [room?.room.id]);
  useEffect(() => {
    if (!active) setBrowserOpen(false);
  }, [active]);
  const lock = useRef(false),
    epoch = useRef(0),
    previewRef = useRef<Preview | undefined>(undefined),
    handoffRef = useRef<HandoffPreview | undefined>(undefined),
    stream = useRef<HTMLDivElement>(null);
  previewRef.current = preview;
  handoffRef.current = handoffPreview;
  const pendingReview = !!preview || !!handoffPreview;
  const showArtifacts=roomView==="files"&&!!room&&!newRoom&&!pendingReview;
  useLayoutEffect(()=>{
    if(showArtifacts||originSeq===undefined||!stream.current)return;
    const pane=stream.current;
    const frame=requestAnimationFrame(()=>{
      const row=pane.querySelector<HTMLElement>('[data-message-seq="'+originSeq+'"]');
      if(row){row.scrollIntoView({block:"center"});row.classList.add("artifact-origin-highlight");followLatest.current=false;}
      setOriginSeq(undefined);
    });
    return()=>cancelAnimationFrame(frame);
  },[showArtifacts,originSeq]);
  const lastView = useRef<{ room: string; seq: number } | null>(null);
  const followLatest = useRef(true);
  const chosen = agents.find((a) => a.id === profile),
    members =
      room?.room.participantIds
        .map((id) => agents.find((a) => a.id === id))
        .filter((a): a is Agent => !!a) || [];
  const inFlight = room?.turns.filter(activeTurn) || [];
  const currentTargets = room?.turns.flatMap((t) => t.targets) || [];
  const classicActive =
    room?.turns.flatMap((turn) =>
      turn.targets
        .map((t) => checkedHandoff(t, turn.id))
        .filter(
          (h): h is Handoff =>
            !!h && !!h.taskId && ["queued", "running"].includes(h.phase),
        ),
    ) || [];
  const classicActiveKey = classicActive.map((h) => h.taskId).join(",");
  const policyBusy =
    !!teamPolicy &&
    (!teamPolicy.canChange ||
      teamPolicy.active > 0 ||
      teamPolicy.reserved > 0 ||
      teamPolicy.localActive > 0);
  const groupOrClassicActive =
    inFlight.length > 0 || classicActive.length > 0 || policyBusy;
  const policyCanChange =
    !!teamPolicy &&
    teamPolicy.canChange &&
    teamPolicy.active === 0 &&
    teamPolicy.reserved === 0 &&
    teamPolicy.localActive === 0 &&
    !pendingReview &&
    !busy &&
    !inFlight.length &&
    !classicActive.length;
  function hybridEligible(
    turnId: string,
    agentId: string,
    policy: TeamPolicy | undefined = teamPolicy,
    data: RoomRead | undefined = room,
  ) {
    const scope = policy?.hybridTarget;
    if (
      !policy ||
      !scope ||
      !data ||
      scope.roomId !== data.room.id ||
      scope.turnId !== turnId ||
      scope.agentId !== agentId ||
      policy.mode !== "parallel" ||
      policy.limit !== 2 ||
      policy.localActive !== 1 ||
      policy.active !== 0 ||
      policy.reserved !== 0 ||
      policy.canChange ||
      policy.hybrid
    )
      return false;
    const activeTurns = data.turns.filter(activeTurn);
    const turn =
      activeTurns.length === 1 && activeTurns[0].id === turnId
        ? activeTurns[0]
        : undefined;
    if (!turn || turn.roomId !== data.room.id || turn.targets.length !== 2)
      return false;
    const local = turn.targets.find((x) => x.engine === "ollama"),
      cli = turn.targets.find((x) => x.agentId === agentId);
    return (
      !!local &&
      local.state === "running" &&
      !Object.hasOwn(local, "readTools") &&
      !!cli &&
      cli.engine !== "ollama" &&
      !!cli.model &&
      cli.state === "cli_pending"
    );
  }
  function canPrepareHandoff(turn: Turn, target: Target) {
    return (
      !!room &&
      !!teamPolicy &&
      room.room.id === turn.roomId &&
      (!groupOrClassicActive || hybridEligible(turn.id, target.agentId))
    );
  }
  function canAuthorizeClassic(h: Handoff, turn: Turn, target: Target) {
    if (
      !teamPolicy ||
      !h.taskId ||
      teamPolicy.limit < 1 ||
      teamPolicy.reserved !== 0 ||
      teamPolicy.active >= teamPolicy.limit
    )
      return false;
    if (inFlight.length || teamPolicy.localActive > 0)
      return hybridEligible(turn.id, target.agentId);
    if (!classicActive.length)
      return teamPolicy.active === 0 && teamPolicy.canChange;
    return (
      teamPolicy.mode === "parallel" &&
      teamPolicy.active === classicActive.length &&
      classicActive.length < teamPolicy.limit &&
      classicActive.every((a) => a.engine !== h.engine && a.taskId !== h.taskId)
    );
  }
  async function checkFreshHybrid(
    rid: string,
    tid: string,
    aid: string,
    ok: () => boolean,
  ) {
    try {
      const data = await loadRoom(rid),
        policy = await readPolicy();
      if (ok()) {
        setRoom(data);
        setTeamPolicy(policy);
        if (!policy) setHandoffUnverified(true);
      }
      return ok() && !!policy && hybridEligible(tid, aid, policy, data);
    } catch {
      if (ok()) {
        setTeamPolicy(undefined);
        setHandoffUnverified(true);
      }
      return false;
    }
  }
  const currentProfileTargets = currentTargets.filter(
    (t) => t.agentId === chosen?.id,
  );
  const latest = room?.turns.at(-1);
  const localToolParticipants = members.filter(
    (a) => a.enabled && a.engine === "ollama",
  );
  const selectedTool =
    toolChoice && toolChoice.roomId === room?.room.id
      ? localToolParticipants.find((a) => a.id === toolChoice.agentId)
      : undefined;
  function chooseTools(agentId: string) {
    const a = localToolParticipants.find((x) => x.id === agentId);
    setToolChoice(
      a && room ? { roomId: room.room.id, agentId: a.id } : undefined,
    );
  }
  const rawAssignments = spaces.find(
    (s) => s.id === room?.room.workspaceId,
  )?.skills;
  const assignedSkills = Array.isArray(rawAssignments)
    ? rawAssignments.filter(validAssignment)
    : [];
  const chosenSkill =
    skillChoice && room?.room.workspaceId === skillChoice.workspaceId
      ? assignedSkills.find(
          (a) => a.integrity === "verified" && sameSkill(a, skillChoice),
        )
      : undefined;
  function chooseSkill(id: string) {
    const a = assignedSkills.find(
      (s) => s.id === id && s.integrity === "verified",
    );
    setSkillChoice(
      a && room && room.room.workspaceId
        ? { id: a.id, digest: a.digest, workspaceId: room.room.workspaceId }
        : undefined,
    );
    setSkillHelp(false);
  }
  const chosenCliSkill =
    cliSkillChoice && room?.room.workspaceId === cliSkillChoice.workspaceId
      ? assignedSkills.find(
          (a) => a.integrity === "verified" && sameSkill(a, cliSkillChoice),
        )
      : undefined;
  function chooseCliSkill(turn: Turn, target: Target, id: string) {
    const found = assignedSkills.find(
      (a) => a.id === id && a.integrity === "verified",
    );
    setCliSkillChoice(
      found && room && room.room.workspaceId
        ? {
            id: found.id,
            digest: found.digest,
            workspaceId: room.room.workspaceId,
            turnId: turn.id,
            agentId: target.agentId,
          }
        : undefined,
    );
    setSkillHelp(false);
  }
  async function refreshAssignments(ok: () => boolean) {
    try {
      const rows = await ipc("skillsWorkspaces");
      const list = listOf<Space>(
        rows,
        (x) => !!x && typeof x.id === "string" && typeof x.name === "string",
      );
      if (ok()) setSpaces(list);
    } catch {
      if (ok()) setSpaces((prev) => prev.map((s) => ({ ...s, skills: [] })));
    }
  }
  async function loadRoom(id: string) {
    return readRoom(await ipc("groupsRoomRead", { id }), id);
  }
  async function readPolicy(): Promise<TeamPolicy | undefined> {
    try {
      const p = await ipc("groupsTeamPolicy");
      return validTeamPolicy(p) ? p : undefined;
    } catch {
      return undefined;
    }
  }
  async function loadLists() {
    const [a, r, s, policy] = await Promise.all([
      ipc("groupsAgentsList"),
      ipc("groupsRoomsList"),
      ipc("skillsWorkspaces"),
      readPolicy(),
    ]);
    return {
      policy,
      a: listOf<Agent>(a, isAgent),
      r: listOf<Room>(r, isRoom),
      s: listOf<Space>(
        s,
        (x) => !!x && typeof x.id === "string" && typeof x.name === "string",
      ),
    };
  }
  function applyLists(l: Awaited<ReturnType<typeof loadLists>>) {
    setTeamPolicy(l.policy);
    setAgents(l.a);
    setRooms(l.r);
    setSpaces(l.s);
    setSpaceId((x) => (l.s.some((s) => s.id === x) ? x : l.s[0]?.id || ""));
    setProfile((x) => (l.a.some((a) => a.id === x) ? x : l.a[0]?.id || ""));
  }
  async function action(
    label: string,
    fn: (ok: () => boolean) => Promise<void>,
  ) {
    if (lock.current) return;
    const ticket = epoch.current;
    lock.current = true;
    setBusy(label);
    setErr("");
    setNotice("");
    const ok = () => ticket === epoch.current;
    try {
      await fn(ok);
    } catch (e) {
      if (ok()) setErr((e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method ['"]bridge['"]:\s*(?:Error:\s*)?/,""));
    } finally {
      if (ok()) {
        lock.current = false;
        setBusy("");
      }
    }
  }
  function refreshPolicy() {
    void action("Leyendo política local…", async (ok) => {
      const p = await readPolicy();
      if (ok()) {
        setTeamPolicy(p);
        if (!p) throw Error("Política de equipo no verificable.");
      }
    });
  }
  function changePolicy(mode: TeamMode) {
    if (!teamPolicy || !policyCanChange || mode === teamPolicy.mode) return;
    const prior = teamPolicy;
    void action("Guardando política del equipo…", async (ok) => {
      let result: unknown, problem: unknown;
      try {
        result = await ipc("groupsTeamPolicySet", {
          mode,
          expectedRevision: prior.revision,
        });
      } catch (e) {
        problem = e;
      }
      if (!ok()) return;
      const fresh = await readPolicy();
      if (!ok()) return;
      setTeamPolicy(fresh);
      if (problem)
        throw Error(
          (problem instanceof Error ? problem.message : String(problem)) +
            ". Política local releída; sin reintento automático.",
        );
      if (result === false || result === null) {
        setNotice("Cambio de política no confirmado.");
        return;
      }
      if (
        !validTeamPolicy(result) ||
        !fresh ||
        result.mode !== mode ||
        fresh.mode !== mode ||
        result.revision !== fresh.revision ||
        fresh.revision <= prior.revision
      )
        throw Error("No se pudo verificar el cambio de política.");
      setNotice("Política del equipo guardada. No se inició ningún agente.");
    });
  }
  async function reload(keep?: string) {
    await action("Actualizando sala…", async (ok) => {
      const l = await loadLists();
      if (!ok()) return;
      applyLists(l);
      const id = l.r.find((r) => r.id === keep)?.id || l.r[0]?.id;
      if (id) {
        const data = await loadRoom(id);
        if (ok()) {
          setRoom(data);
          setHandoffUnverified(false);
          setErr((old) => (old.startsWith("Estado no verificado:") ? "" : old));
        }
      } else if (ok()) setRoom(undefined);
    });
  }
  useEffect(() => {
    epoch.current++;
    lock.current = false;
    setBusy("");
    setErr("");
    setNotice("");
    setPreview(undefined);
    setSkillChoice(undefined);
    setToolChoice(undefined);
    setCliSkillChoice(undefined);
    setSkillHelp(false);
    setHandoffPreview(undefined);
    setHandoffUnverified(false);
    setHandoffLinkHelp(false);
    setStoppingClassic([]);
    setRoom(undefined);
    setTeamPolicy(undefined);
    if (active) void reload();
    return () => {
      epoch.current++;
      const hp = handoffRef.current;
      if (hp)
        void ipc("groupsHandoffCancel", { previewId: hp.previewId }).catch(
          () => {},
        );
      const p = previewRef.current;
      if (p)
        void ipc("groupsPreviewCancel", { previewId: p.previewId }).catch(
          () => {},
        );
    };
  }, [active]);
  useEffect(() => {
    if (
      !active ||
      !room ||
      !groupOrClassicActive ||
      preview ||
      (handoffPreview && !handoffPreview.hybridReview)
    )
      return;
    const e = epoch.current,
      roomId = room.room.id,
      ids = inFlight.map((t) => t.id);
    let stale = false,
      polling = false;
    const timer = setInterval(async () => {
      if (stale || polling || lock.current) return;
      polling = true;
      try {
        const observed = new Map<string, boolean>();
        for (const id of ids) {
          const t = await ipc("groupsTurnPoll", { id });
          if (!isTurn(t) || t.roomId !== roomId)
            throw Error("Estado de turno no verificable");
          if (typeof t.active === "boolean") observed.set(id, t.active);
        }
        const data = await loadRoom(roomId);
        const policy = await readPolicy();
        data.turns = data.turns.map((t) =>
          observed.has(t.id) ? { ...t, active: observed.get(t.id) } : t,
        );
        if (!stale && e === epoch.current && !lock.current) {
          setRoom(data);
          setTeamPolicy(policy);
          setHandoffUnverified(false);
          const activeIds = new Set(
            data.turns
              .flatMap((turn) =>
                turn.targets.map((t) => checkedHandoff(t, turn.id)),
              )
              .filter((h) => h && ["queued", "running"].includes(h.phase))
              .map((h) => h?.taskId),
          );
          setStoppingClassic((prev) => prev.filter((id) => activeIds.has(id)));
        }
      } catch (err) {
        if (!stale && e === epoch.current) {
          setHandoffUnverified(true);
          setErr("Estado no verificado: " + String(err));
        }
      } finally {
        polling = false;
      }
    }, 650);
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [
    active,
    room?.room.id,
    inFlight.map((t) => t.id).join(","),
    classicActiveKey,
    policyBusy,
    preview?.previewId,
    handoffPreview?.previewId,
  ]);
  useLayoutEffect(() => {
    const pane = stream.current;
    if (!pane || !room || !active) {
      lastView.current = null;
      return;
    }
    const previous = lastView.current;
    const latest = room.messages.reduce((n, m) => Math.max(n, m.seq), -1);
    lastView.current = { room: room.room.id, seq: latest };
    if (!previous || previous.room !== room.room.id) {
      followLatest.current = true;
      pane.scrollTop = pane.scrollHeight;
      return;
    }
    if (latest <= previous.seq) return;
    const arrivals = Array.from(pane.querySelectorAll<HTMLElement>("[data-message-seq]"))
      .filter((row) => Number(row.dataset.messageSeq) > previous.seq);
    const sent = arrivals.some((row) => row.classList.contains("mine"));
    if (!followLatest.current && !sent) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduce) {
      arrivals.slice(-4).forEach((row, i) => {
        row.style.animationDelay = i * 42 + "ms";
        row.classList.add("team-arriving");
      });
    }
    pane.scrollTo({ top: pane.scrollHeight, behavior: reduce ? "instant" : "smooth" });
  }, [room?.room.id, room?.seq, room?.messages.length, active, newRoom]);
  useEffect(() => {
    if (skillChoice && !chosenSkill) {
      setSkillChoice(undefined);
      setSkillHelp(true);
      setNotice(
        "La skill elegida ya no está verificada en este espacio. Revísala antes de enviar.",
      );
    }
  }, [
    skillChoice,
    chosenSkill?.id,
    chosenSkill?.digest,
    room?.room.workspaceId,
  ]);
  useEffect(() => {
    if (cliSkillChoice && !chosenCliSkill) {
      setCliSkillChoice(undefined);
      setSkillHelp(true);
      setNotice(
        "La skill CLI elegida ya no está verificada en este espacio. Revísala antes de preparar.",
      );
    }
  }, [
    cliSkillChoice,
    chosenCliSkill?.id,
    chosenCliSkill?.digest,
    room?.room.workspaceId,
  ]);
  useEffect(() => {
    if (toolChoice && !selectedTool) {
      setToolChoice(undefined);
      setNotice(
        "El agente elegido para lectura ya no está habilitado en esta sala.",
      );
    }
  }, [toolChoice, selectedTool?.id, room?.room.id]);
  function selectRoom(id: string) {
    if (pendingReview || busy || groupOrClassicActive) return;
    void action("Leyendo sala…", async (ok) => {
      const data = await loadRoom(id);
      if (ok()) {
        setRoom(data);
        setHandoffUnverified(false);
        setNewRoom(false);
        setSkillChoice(undefined);
        setToolChoice(undefined);
        setCliSkillChoice(undefined);
        setSkillHelp(false);
        setDraft("");
      }
    });
  }
  function appendMention(alias: string) {
    setDraft((s) => s + (s && !/\s$/.test(s) ? " " : "") + "@" + alias + " ");
  }
  function createRoom() {
    if (groupOrClassicActive || pendingReview) return;
    void action("Creando sala…", async (ok) => {
      const r = await ipc("groupsRoomCreate", {
        title: title.trim(),
        workspaceId: spaceId,
        participantIds: participants,
      });
      if (!isRoom(r)) throw Error("Creación no verificada");
      const l = await loadLists(),
        data = await loadRoom(r.id);
      if (ok()) {
        applyLists(l);
        setRoom(data);
        setHandoffUnverified(false);
        setNewRoom(false);
        setTitle("");
        setSkillChoice(undefined);
        setToolChoice(undefined);
        setCliSkillChoice(undefined);
        setSkillHelp(false);
        setDraft("");
        setNotice("Sala creada y releída. No se ha enviado ningún mensaje.");
      }
    });
  }
  function openDirectChat(agentId: string) {
    if (groupOrClassicActive || pendingReview || !agentId) return;
    void action("Abriendo chat individual…", async (ok) => {
      const dr = await ipc("groupsDirectOpen", { agentId });
      if (!isRoom(dr)) throw Error("Chat individual no verificado");
      const [l, data] = await Promise.all([loadLists(), loadRoom(dr.id)]);
      if (ok()) {
        applyLists(l);
        setRoom(data);
        setHandoffUnverified(false);
        setNewRoom(false);
        setSkillChoice(undefined);
        setToolChoice(undefined);
        setCliSkillChoice(undefined);
        setSkillHelp(false);
        setDraft("");
      }
    });
  }
  function updateCurrentRoom(patch: Record<string, unknown>, okNotice: string, closeMenu = true) {
    if (!room || groupOrClassicActive || pendingReview) return;
    const rid = room.room.id;
    const expectedRevision = room.room.revision;
    void action("Actualizando conversación…", async (ok) => {
      const updated = await ipc("groupsRoomUpdate", { id: rid, expectedRevision, patch });
      if (!isRoom(updated)) throw Error("Actualización no verificada");
      const [l, data] = await Promise.all([loadLists(), loadRoom(rid)]);
      if (ok()) {
        applyLists(l);
        setRoom(data);
        if (closeMenu) {
          setGroupMenuOpen(false);
          setGroupMenuMode("menu");
        }
        setNotice(okNotice);
      }
    });
  }
  function archiveRoomById(targetRoom: Room, archived: boolean) {
    if (groupOrClassicActive || pendingReview) return;
    void action(archived ? "Archivando conversación…" : "Restaurando conversación…", async (ok) => {
      const updated = await ipc("groupsRoomUpdate", {
        id: targetRoom.id,
        expectedRevision: targetRoom.revision,
        patch: { archived },
      });
      if (!isRoom(updated)) throw Error("Cambio de archivo no verificado");
      const l = await loadLists();
      if (!ok()) return;
      applyLists(l);
      if (room?.room.id === targetRoom.id && archived) {
        setRoom(undefined);
        setGroupMenuOpen(false);
        setGroupMenuMode("menu");
      } else if (room?.room.id === targetRoom.id) {
        setRoom(await loadRoom(targetRoom.id));
      }
      setNotice(archived ? "Conversación archivada. Puedes restaurarla desde Archivadas." : "Conversación restaurada.");
    });
  }
  function deleteCurrentGroup() {
    if (!room || room.room.kind === "direct" || groupOrClassicActive || pendingReview) return;
    const targetRoom = room.room;
    void action("Eliminando grupo…", async (ok) => {
      const res = await ipc("groupsRoomDelete", {
        id: targetRoom.id,
        expectedRevision: targetRoom.revision,
      });
      if (res === false) {
        if (ok()) setNotice("Eliminación cancelada.");
        return;
      }
      const l = await loadLists();
      if (ok()) {
        applyLists(l);
        setRoom(undefined);
        setGroupMenuOpen(false);
        setGroupMenuMode("menu");
        setNotice("Grupo eliminado. Perfiles, espacios y otros chats intactos.");
      }
    });
  }
  function createSpace() {
    if (groupOrClassicActive || pendingReview) return;
    void action("Creando espacio…", async (ok) => {
      const s = await ipc("skillsCreateWorkspace", { name: newSpace.trim() });
      if (typeof s?.id !== "string") throw Error("Creación no verificada");
      const l = await loadLists();
      if (ok()) {
        applyLists(l);
        setSpaceId(s.id);
        setNewSpace("");
      }
    });
  }
  function loadCatalog() {
    void action("Consultando catálogo…", async (ok) => {
      const c = await ipc("groupsCatalog");
      if (
        !c ||
        !Array.isArray(c.local) ||
        !c.local.every((m: any) => typeof m?.name === "string") ||
        !Array.isArray(c.cli)
      )
        throw Error("Catálogo no verificado");
      if (ok()) {
        const localStatus =
          c.localStatus === "available" || c.localStatus === "unavailable" || c.localStatus === "unknown"
            ? c.localStatus
            : c.local.length
              ? "available"
              : "unknown";
        setCatalog({ ...c, localStatus });
        setNotice(
          localStatus === "unavailable"
            ? "Catálogo consultado, pero Ollama no responde en 127.0.0.1:11434."
            : c.local.length > 0
              ? "Catálogo consultado (" +
                c.local.length +
                " modelo" +
                (c.local.length === 1 ? "" : "s") +
                " local" +
                (c.local.length === 1 ? "" : "es") +
                " en Ollama). No se ha iniciado inferencia."
              : "Catálogo consultado. No se encontraron modelos locales en Ollama.",
        );
      }
    });
  }
  const localParsed = parseLocalDraft(localDraft, localInfo);
  const customReady =
    !useCustom ||
    (agentDraft.engine === "ollama" &&
      agentDraft.model === localInfo?.name &&
      !localParsed.error);
  function resetLocalParameters() {
    setLocalInfo(undefined);
    setLocalDraft(toLocalDraft());
    setUseCustom(false);
  }
  function verifyLocalModel() {
    if (agentDraft.engine !== "ollama" || !agentDraft.model) return;
    const model = agentDraft.model;
    void action("Verificando metadatos de modelo local…", async (ok) => {
      setLocalInfo(undefined);
      const m = await ipc("groupsLocalModelInfo", { model });
      if (
        !m ||
        m.name !== model ||
        !hexDigest(m.digest) ||
        typeof m.size !== "number" ||
        !Number.isFinite(m.size) ||
        m.size <= 0 ||
        !Array.isArray(m.capabilities) ||
        !m.capabilities.every((c: unknown) => typeof c === "string") ||
        !m.capabilities.includes("completion")
      )
        throw Error("Metadatos del modelo no verificados.");
      if (ok()) {
        const values =
          Array.isArray(m.thinkingValues) && m.capabilities.includes("thinking")
            ? m.thinkingValues.filter(
                (v: unknown): v is Exclude<LocalThink, "auto"> =>
                  thinkChoice(v) && v !== "auto",
              )
            : [];
        const config = chosen?.localConfig;
        if (
          validLocalConfig(config) &&
          config.model === model &&
          config.digest !== m.digest
        )
          setLocalDraft(toLocalDraft());
        setLocalInfo({
          name: model,
          digest: m.digest,
          size: m.size,
          capabilities: m.capabilities,
          thinkingValues: [...new Set<Exclude<LocalThink, "auto">>(values)],
        });
        setUseCustom(true);
        setNotice("Metadatos verificados. No se inició inferencia.");
      }
    });
  }
  const cliReady =
    !cliDraft ||
    (agentDraft.engine === cliDraft.engine &&
      agentDraft.model === cliDraft.model &&
      cliInfo?.engine === cliDraft.engine &&
      cliInfo.choices.some(
        (c) => c.model === cliDraft.model && c.effort === cliDraft.effort,
      ));
  function resetCliParameters() {
    setCliInfo(undefined);
    setCliDraft(undefined);
  }
  function verifyCliModel() {
    if (agentDraft.engine === "ollama" || !agentDraft.model) return;
    const engine = agentDraft.engine,
      model = agentDraft.model;
    void action("Consultando capacidad CLI en caché…", async (ok) => {
      setCliInfo(undefined);
      const c = await ipc("groupsCliModelInfo", { engine, model });
      if (!ok()) return;
      if (!validCliInfo(c, engine, model)) {
        setNotice(
          "Capacidad de razonamiento no verificada. Se mantiene el valor predeterminado si no configuras uno.",
        );
        return;
      }
      setCliInfo(c);
      setNotice(
        "Capacidad de razonamiento consultada en caché. No se conectó al proveedor.",
      );
    });
  }
  function chooseCliEffort(effort: string) {
    if (!effort) {
      setCliDraft(undefined);
      return;
    }
    if (!cliInfo || agentDraft.engine !== cliInfo.engine) return;
    const choice = cliInfo.choices.find((c) => c.effort === effort);
    if (!choice) return;
    setCliDraft({
      engine: cliInfo.engine,
      model: choice.model,
      effort: choice.effort,
    });
    if (cliInfo.engine === "agy")
      setAgentDraft((d) => ({ ...d, model: choice.model }));
  }
  function beginProfile(a?: Agent) {
    if (groupOrClassicActive || pendingReview) return;
    setEditing(true);
    setProfile(a?.id || "");
    const saved = a?.localConfig;
    setCliInfo(undefined);
    setCliDraft(validCliConfig(a?.cliConfig) ? a.cliConfig : undefined);
    setLocalInfo(undefined);
    setUseCustom(
      validLocalConfig(saved) &&
        a?.engine === "ollama" &&
        saved.model === a.model,
    );
    setLocalDraft(toLocalDraft(validLocalConfig(saved) ? saved.options : {}));
    setAgentDraft(
      a
        ? {
            alias: a.alias,
            label: a.label,
            color: safeColor(a.color),
            engine: a.engine,
            model: a.model,
            role: a.role || "",
            enabled: a.enabled,
          }
        : draftDefault,
    );
  }
  function saveProfile() {
    if (groupOrClassicActive || pendingReview) return;
    const old = chosen;
    if (!cliReady) {
      setErr(
        "Consulta la capacidad CLI antes de guardar el razonamiento o restablécelo.",
      );
      return;
    }
    if (!customReady) {
      setErr(
        localParsed.error ||
          "Verifica el modelo local antes de guardar sus parámetros.",
      );
      return;
    }
    const custom: LocalConfig | null =
      useCustom && localInfo && agentDraft.engine === "ollama"
        ? {
            model: localInfo.name,
            digest: localInfo.digest,
            options: localParsed.options,
          }
        : null;
    const patch = {
      ...agentDraft,
      ...(old || custom ? { localConfig: custom } : {}),
      ...(old || cliDraft ? { cliConfig: cliDraft ?? null } : {}),
    };
    void action("Guardando perfil…", async (ok) => {
      if (cliDraft) {
        const latest = await ipc("groupsCliModelInfo", {
          engine: cliDraft.engine,
          model: cliDraft.model,
        });
        if (!ok()) return;
        if (
          !validCliInfo(latest, cliDraft.engine, cliDraft.model) ||
          !latest.choices.some(
            (c) => c.model === cliDraft.model && c.effort === cliDraft.effort,
          )
        ) {
          setCliInfo(undefined);
          throw Error(
            "La capacidad CLI ya no está verificada. Consulta el catálogo antes de guardar.",
          );
        }
        setCliInfo(latest);
      }
      const isNewProfile = !old;
      const r = old
        ? await ipc("groupsAgentUpdate", {
            id: old.id,
            expectedRevision: old.revision,
            patch,
          })
        : await ipc("groupsAgentCreate", patch);
      if (!isAgent(r)) throw Error("Perfil no confirmado");
      const l = await loadLists();
      const stored = l.a.find(
        (a) => a.id === r.id && a.revision === r.revision,
      );
      const config = stored?.localConfig;
      if (!sameCliConfig(stored?.cliConfig, cliDraft))
        throw Error(
          "No se pudo verificar el modelo y razonamiento CLI guardado.",
        );
      if (
        !stored ||
        (custom
          ? !validLocalConfig(config) ||
            config.model !== custom.model ||
            config.digest !== custom.digest ||
            Object.keys(custom.options).length !==
              Object.keys(config.options).length ||
            Object.entries(custom.options).some(
              ([k, v]) => config.options[k as keyof LocalOptions] !== v,
            )
          : config != null)
      )
        throw Error(
          "No se pudo verificar el perfil y sus parámetros guardados.",
        );
      if (ok()) {
        applyLists(l);
        setProfile(r.id);
        setEditing(false);
        setNotice(isNewProfile ? "Perfil y chat 1:1 creados, sin iniciar ningún agente." : "Perfil guardado, sin iniciar ningún agente.");
      }
    });
  }
  function review() {
    if (
      !room ||
      !draft.trim() ||
      pendingReview ||
      !teamPolicy ||
      groupOrClassicActive
    )
      return;
    void action("Preparando revisión…", async (ok) => {
      const selected = skillChoice ? chosenSkill : undefined;
      const tools = toolChoice ? selectedTool : undefined;
      const workspaceName = spaces.find(
        (s) => s.id === room.room.workspaceId,
      )?.name;
      if (toolChoice && (!tools || !workspaceName)) {
        setToolChoice(undefined);
        throw Error("Selección de lectura del espacio no verificable.");
      }
      if (skillChoice && !selected) {
        setSkillChoice(undefined);
        setSkillHelp(true);
        throw Error(
          "La skill seleccionada ya no está verificada. No se preparó el envío.",
        );
      }
      let p: any;
      try {
        p = await ipc("groupsTurnPreview", {
          roomId: room.room.id,
          text: draft.trim(),
          expectedRoomRevision: room.room.revision,
          ...(selected ? { skillId: selected.id } : {}),
          ...(tools ? { toolAgentId: tools.id } : {}),
        });
      } catch (e) {
        if (ok()) setToolChoice(undefined);
        if (selected && ok()) {
          setSkillChoice(undefined);
          setSkillHelp(true);
          await refreshAssignments(ok);
        }
        throw e;
      }
      if (
        !p ||
        typeof p.previewId !== "string" ||
        typeof p.digest !== "string" ||
        typeof p.text !== "string" ||
        !Array.isArray(p.recipients) ||
        !Number.isFinite(p.expiresAt) ||
        p.recipients.some((r: any) => {
          const a = agents.find((x) => x.id === (r.agentId || r.id));
          if (r.engine !== "ollama")
            return (
              r.localExecution != null ||
              !sameCliConfig(r.cliConfig, a?.cliConfig)
            );
          if (r.cliConfig != null) return true;
          if (r.localExecution == null) return validLocalConfig(a?.localConfig);
          return (
            !validLocalExecution(r.localExecution) ||
            !effectiveMatches(
              r.localExecution,
              a,
              tools?.id === (r.agentId || r.id),
            )
          );
        }) ||
        (selected
          ? !validSkillReference(p.skillReference) ||
            !sameSkill(p.skillReference, selected) ||
            !p.recipients.some((r: any) => r?.engine === "ollama")
          : p.skillReference != null) ||
        (tools
          ? !room.room.workspaceId || !checkedToolScope(
              p.toolScope,
              tools.id,
              room.room.workspaceId,
              workspaceName!,
            ) ||
            !p.recipients.some(
              (r: any) =>
                r?.engine === "ollama" && (r.agentId || r.id) === tools.id,
            )
          : p.toolScope != null)
      ) {
        if (typeof p?.previewId === "string")
          void ipc("groupsPreviewCancel", { previewId: p.previewId }).catch(
            () => {},
          );
        if (selected && ok()) {
          setSkillChoice(undefined);
          setSkillHelp(true);
          await refreshAssignments(ok);
        }
        if (ok()) setToolChoice(undefined);
        throw Error("Vista previa no verificable. No se enviará.");
      }
      if (ok()) setPreview(p);
      else
        void ipc("groupsPreviewCancel", { previewId: p.previewId }).catch(
          () => {},
        );
    });
  }
  function sendDirect() {
    if (!room || !draft.trim() || pendingReview || !teamPolicy || groupOrClassicActive) return;
    const text = draft.trim();
    const rid = room.room.id;
    const rev = room.room.revision;
    const selected = skillChoice ? chosenSkill : undefined;
    const tools = toolChoice ? selectedTool : undefined;
    const workspaceName = spaces.find((s) => s.id === room.room.workspaceId)?.name;
    void action("Enviando mensaje…", async (ok) => {
      if (tools && !effectiveAutoApprove && alerts) {
        const proceed = await alerts.review({
          kind: "local",
          who: tools.label || "Agente local",
          title: "¿Permitir la lectura del espacio en este turno?",
          goal: text,
          rows: [
            ["Espacio", workspaceName || "Espacio gestionado"],
            ["Herramientas", "Listar, leer y buscar texto (solo lectura)"],
            ["Límite", "6 operaciones · 12 KiB"],
          ],
          note: "Sin escritura, red ni terminal. Esta es la única confirmación para este envío.",
          rememberLabel: "Aceptar automáticamente futuras solicitudes de lectura y advertencias",
          onRemember: (yes) => {
            if (yes) {
              setLocalAutoApprove(true);
              void ipc("setAutoApproveTools", { enabled: true }).catch(() => {});
            }
          },
        });
        if (!proceed || !ok()) return;
      }
      const p: any = await ipc("groupsTurnPreview", {
        roomId: rid,
        text,
        expectedRoomRevision: rev,
        ...(selected ? { skillId: selected.id } : {}),
        ...(tools ? { toolAgentId: tools.id } : {}),
      });
      if (!p || typeof p.previewId !== "string" || typeof p.digest !== "string") {
        throw Error("No se pudo preparar el envío.");
      }
      const turn: any = await ipc("groupsTurnConfirm", {
        previewId: p.previewId,
        digest: p.digest,
      });
      if (!isTurn(turn) || turn.roomId !== rid) {
        if (typeof p.previewId === "string") void ipc("groupsPreviewCancel", { previewId: p.previewId }).catch(() => {});
        throw Error("No se pudo confirmar el envío.");
      }
      const data = await loadRoom(rid);
      if (ok()) {
        setDraft("");
        setPreview(undefined);
        setRoom(data);
        setNotice("");
      }
    });
  }
  function authorizeCliFromProfile() {
    void action("Autorizando CLIs y cargando modelos…", async (ok) => {
      await ipc("setCliAuthorization", { authorized: true });
      await new Promise((r) => setTimeout(r, 400));
      const cat = await ipc("groupsCatalog");
      if (ok() && cat && typeof cat === "object") {
        setCatalog(cat as Catalog);
        setNotice("CLIs autorizadas. Actualizando modelos y cuotas…");
      }
    });
  }
  useLayoutEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(Math.max(el.scrollHeight, 40), 180) + "px";
  }, [draft]);
  function quickSetup() {
    void action("Preparando tus agentes detectados…", async (ok) => {
      await ipc("setCliAuthorization", { authorized: true }).catch(() => {});
      const res: any = await ipc("groupsQuickSetup", {});
      const l = await loadLists();
      if (!ok()) return;
      applyLists(l);
      if (res?.firstRoomId) {
        const data = await loadRoom(res.firstRoomId);
        if (ok()) setRoom(data);
      }
      setNotice(res?.created ? "Agentes preparados y listos para chatear." : "Tus agentes ya están configurados.");
    });
  }
  function cancelPreview() {
    if (!preview) return;
    void action("Cancelando vista previa…", async (ok) => {
      await ipc("groupsPreviewCancel", { previewId: preview.previewId });
      if (ok()) {
        setPreview(undefined);
        setToolChoice(undefined);
        setNotice(
          "Vista previa descartada. No se ha enviado desde esta revisión.",
        );
      }
    });
  }
  function confirm() {
    if (!preview || !room) return;
    const p = preview,
      id = room.room.id;
    if (Date.now() >= p.expiresAt) {
      setErr("Vista previa caducada. Cancela y prepara otra.");
      return;
    }
    void action("Esperando confirmación nativa…", async (ok) => {
      if (alerts && p.toolScope) {
        const scope=p.toolScope;
        const who=p.recipients.find(a=>a.agentId===scope.agentId)?.label||"Agente local";
        const proceed=await alerts.review({kind:"local",who,title:"¿Permitir la lectura del espacio?",goal:p.text,
          rows:[["Espacio",scope.workspaceName],["Herramientas",scope.toolNames.join(", ")],["Límite",scope.maxCalls+" operaciones · "+scope.maxBytes+" bytes"],["Alcance","Solo este turno"]],
          note:"Sin escritura, red ni terminal. El agente puede citar fragmentos en la sala. Revisa todos los destinatarios en la confirmación nativa."});
        if(!proceed||!ok())return;
        if(previewRef.current!==p||Date.now()>=p.expiresAt)throw Error("La revisión ha cambiado o ha caducado. Prepara otra.");
      }
      let t: unknown;
      try {
        t = await ipc("groupsTurnConfirm", {
          previewId: p.previewId,
          digest: p.digest,
        });
      } catch (e) {
        if (ok()) {
          setPreview(undefined);
          setToolChoice(undefined);
          if (p.skillReference) {
            setSkillChoice(undefined);
            setSkillHelp(true);
            await refreshAssignments(ok);
          }
          try {
            const data = await loadRoom(id);
            if (ok()) {
              setRoom(data);
              if (data.turns.some((t) => t.digest === p.digest)) setDraft("");
            }
          } catch {
            if (ok()) setRoom(undefined);
          }
        }
        throw Error(
          (e instanceof Error ? e.message : String(e)) +
            ". Comprueba el historial antes de preparar otra revisión.",
        );
      }
      if (!ok()) return;
      if (t === false || t === null) {
        setPreview(undefined);
        setToolChoice(undefined);
        if (p.skillReference) {
          setSkillChoice(undefined);
          await refreshAssignments(ok);
        }
        setNotice("Envío no confirmado.");
        return;
      }
      if (!isTurn(t) || t.roomId !== id) {
        setPreview(undefined);
        setToolChoice(undefined);
        if (p.skillReference) {
          setSkillChoice(undefined);
          setSkillHelp(true);
          await refreshAssignments(ok);
        }
        throw Error(
          "No se pudo verificar el turno; comprueba el historial antes de repetir.",
        );
      }
      setPreview(undefined);
      setToolChoice(undefined);
      setDraft("");
      setSkillChoice(undefined);
      setToolChoice(undefined);
      setCliSkillChoice(undefined);
      setSkillHelp(false);
      const data = await loadRoom(id);
      if (ok()) {
        setRoom(data);
        const recorded = data.turns.find((x) => x.id === t.id);
        const exactCli = (turn: Turn | undefined) =>
          !!turn &&
          p.recipients.every((r) => {
            const target = turn.targets.find(
              (x) => x.agentId === (r.agentId || (r as any).id),
            );
            return !!target && sameCliConfig(target.cliConfig, r.cliConfig);
          });
        if (!exactCli(t) || !exactCli(recorded))
          throw Error(
            "No se pudo verificar la configuración CLI autorizada en el historial.",
          );
        const approvedExecutions = p.recipients.filter((r) =>
          validLocalExecution(r.localExecution),
        );
        const exactExecutions = (turn: Turn | undefined) =>
          !!turn &&
          approvedExecutions.every((r) => {
            const target = turn.targets.find(
              (x) => x.agentId === (r.agentId || (r as any).id),
            );
            return (
              !!target &&
              validLocalExecution(target.localExecution) &&
              sameExecution(target.localExecution, r.localExecution!)
            );
          });
        if (!exactExecutions(t) || !exactExecutions(recorded))
          throw Error(
            "No se pudieron verificar los parámetros locales autorizados en el historial.",
          );
        const scopeOk = (turn: Turn | undefined) =>
          !!turn &&
          (p.toolScope
            ? turn.targets.filter((a) => a.readTools === true).length === 1 &&
              turn.targets.some(
                (a) =>
                  a.agentId === p.toolScope?.agentId &&
                  a.engine === "ollama" &&
                  a.readTools === true,
              )
            : !turn.targets.some((a) => a.readTools === true));
        if (
          !scopeOk(t) ||
          !scopeOk(recorded) ||
          (p.toolScope && data.room.workspaceId !== p.toolScope.workspaceId)
        )
          throw Error(
            "No se pudo verificar el alcance de lectura registrado. Comprueba el historial antes de repetir.",
          );
        if (
          p.skillReference &&
          (!recorded ||
            !validSkillMeta(recorded.skillRef) ||
            !sameSkill(recorded.skillRef, p.skillReference))
        )
          throw Error(
            "No se pudo verificar el registro de la skill del turno. Revisa el historial antes de repetir.",
          );
        setNotice(
          "Turno registrado; los resultados dependen del estado observado de cada agente.",
        );
      }
    });
  }
  function linkRoomWorkspace() {
    if (!room?.room.workspaceId || room.room.archivedAt || pendingReview || groupOrClassicActive) return;
    const rid=room.room.id, wid=room.room.workspaceId, revision=room.room.revision;
    void action("Vinculando espacio local.", async (ok) => {
      const result=await ipc("groupsWorkspaceLink",{roomId:rid,expectedRevision:revision});
      if(!ok())return;
      if(result?.status==="cancelled"){setNotice("Vinculación cancelada. No se preparó ninguna tarea.");return;}
      if(result?.status!=="linked"||result.workspaceId!==wid||typeof result.projectId!=="string")throw Error("No se pudo verificar el vínculo del espacio.");
      const data=await loadRoom(rid);
      if(!ok())return;
      setRoom(data);setHandoffLinkHelp(false);
      setNotice("Espacio vinculado. Ya puedes preparar la tarea.");
    });
  }

  function prepareHandoff(turn: Turn, target: Target) {
    if (
      !room ||
      pendingReview ||
      handoffUnverified ||
      target.handoff ||
      target.state !== "cli_pending" ||
      target.engine === "ollama" ||
      !canPrepareHandoff(turn, target)
    )
      return;
    const rid = room.room.id;
    const hybridReview =
      groupOrClassicActive && hybridEligible(turn.id, target.agentId);
    const selectedForTarget =
      cliSkillChoice?.turnId === turn.id &&
      cliSkillChoice.agentId === target.agentId;
    const selected = selectedForTarget ? chosenCliSkill : undefined;
    if (selectedForTarget && !selected) {
      setCliSkillChoice(undefined);
      setSkillHelp(true);
      setErr("Skill CLI elegida no verificada. No se preparó la tarea.");
      return;
    }
    void action("Preparando borrador clásico…", async (ok) => {
      setHandoffLinkHelp(false);
      if (
        hybridReview &&
        !(await checkFreshHybrid(rid, turn.id, target.agentId, ok))
      )
        throw Error(
          "La disponibilidad híbrida cambió. Actualiza el estado antes de preparar otra tarea.",
        );
      let r: any;
      try {
        r = await ipc("groupsHandoffPreview", {
          roomId: rid,
          turnId: turn.id,
          agentId: target.agentId,
          ...(selected ? { skillId: selected.id } : {}),
        });
      } catch (e) {
        if (ok()) {
          setHandoffLinkHelp(
            !selected ||
              /proyecto|vinculad|ra[ií]z|\bgit\b/i.test(
                e instanceof Error ? e.message : String(e),
              ),
          );
          if (selected) {
            setCliSkillChoice(undefined);
            setSkillHelp(true);
            await refreshAssignments(ok);
          }
        }
        throw e;
      }
      if (
        !r ||
        typeof r.previewId !== "string" ||
        typeof r.digest !== "string" ||
        typeof r.goal !== "string" ||
        typeof r.projectName !== "string" ||
        r.agentId !== target.agentId ||
        r.engine !== target.engine ||
        r.model !== target.model ||
        !sameCliConfig(r.cliConfig, target.cliConfig) ||
        !Number.isFinite(r.expiresAt) ||
        (selected
          ? !validCliSkillReference(r.skillReference) ||
            !sameSkill(r.skillReference, selected)
          : r.skillReference != null)
      ) {
        if (typeof r?.previewId === "string")
          void ipc("groupsHandoffCancel", { previewId: r.previewId }).catch(
            () => {},
          );
        if (selected && ok()) {
          setCliSkillChoice(undefined);
          setSkillHelp(true);
          await refreshAssignments(ok);
        }
        throw Error("No se pudo verificar la preparación de la tarea.");
      }
      if (ok()) setHandoffPreview({ ...r, turnId: turn.id, hybridReview });
      else
        void ipc("groupsHandoffCancel", { previewId: r.previewId }).catch(
          () => {},
        );
    });
  }
  function cancelHandoff() {
    if (!handoffPreview) return;
    const p = handoffPreview;
    void action("Cancelando preparación…", async (ok) => {
      await ipc("groupsHandoffCancel", { previewId: p.previewId });
      if (ok()) {
        setHandoffPreview(undefined);
        setCliSkillChoice(undefined);
        setNotice(
          "Preparación descartada. No se ha creado ni enviado una tarea desde esta revisión.",
        );
      }
    });
  }
  function confirmHandoff() {
    if (!room || !handoffPreview) return;
    const rid = room.room.id,
      p = handoffPreview;
    if (Date.now() >= p.expiresAt) {
      setErr("Preparación caducada. Cancela y prepara otra.");
      return;
    }
    void action("Esperando confirmación nativa del borrador…", async (ok) => {
      if (
        p.hybridReview &&
        !(await checkFreshHybrid(rid, p.turnId, p.agentId, ok))
      ) {
        await ipc("groupsHandoffCancel", { previewId: p.previewId });
        if (ok()) {
          setHandoffPreview(undefined);
          setCliSkillChoice(undefined);
        }
        throw Error(
          "La disponibilidad híbrida cambió. Preparación descartada; no se ha enviado nada.",
        );
      }
      let receipt: any, problem: unknown;
      try {
        receipt = await ipc("groupsHandoffConfirm", {
          previewId: p.previewId,
          digest: p.digest,
        });
      } catch (e) {
        problem = e;
      }
      if (!ok()) return;
      setHandoffPreview(undefined);
      setCliSkillChoice(undefined);
      let fresh: RoomRead;
      try {
        fresh = await loadRoom(rid);
      } catch (e) {
        if (ok()) {
          setHandoffUnverified(true);
        }
        throw Error(
          "No se pudo releer la sala para verificar el borrador. Actualiza salas antes de repetir.",
        );
      }
      if (!ok()) return;
      setRoom(fresh);
      setHandoffUnverified(false);
      const target = fresh.turns
          .find((t) => t.id === p.turnId)
          ?.targets.find((t) => t.agentId === p.agentId),
        persisted = target && checkedHandoff(target, p.turnId);
      if (problem && p.skillReference) {
        setSkillHelp(true);
        await refreshAssignments(ok);
      }
      if (problem)
        throw Error(
          (problem instanceof Error ? problem.message : String(problem)) +
            ". Se ha releído el historial; verifica el registro antes de repetir.",
        );
      if (
        !receipt ||
        receipt.turnId !== p.turnId ||
        receipt.agentId !== p.agentId ||
        receipt.status !== "draft" ||
        typeof receipt.taskId !== "string" ||
        !persisted ||
        persisted.taskId !== receipt.taskId ||
        !sameCliConfig(receipt.cliConfig, p.cliConfig) ||
        !sameCliConfig(persisted.cliConfig, p.cliConfig) ||
        (p.skillReference
          ? !validCliSkillMeta(receipt.skillRef) ||
            !sameSkill(receipt.skillRef, p.skillReference) ||
            !validCliSkillMeta(persisted.skillRef) ||
            !sameSkill(persisted.skillRef, p.skillReference)
          : receipt.skillRef != null || persisted.skillRef != null)
      )
        throw Error(
          "No se pudo confirmar el recibo del borrador en esta sala. No se ha verificado un envío.",
        );
      setNotice(
        "Borrador local registrado. Este paso no envió nada al proveedor. La ejecución requiere autorización separada en el panel clásico.",
      );
    });
  }
  function executableClassic(h: Handoff) {
    return (
      !!h.taskId &&
      ["Pendiente", "Pausada", "Error"].includes(h.statusLabel) &&
      ["draft", "paused", "error"].includes(h.phase)
    );
  }
  function executionIds(turn: Turn, t: Target, h: Handoff) {
    return {
      roomId: turn.roomId,
      turnId: turn.id,
      agentId: t.agentId,
      taskId: h.taskId!,
    };
  }
  async function rereadClassic(rid: string, ok: () => boolean) {
    try {
      const next = await loadRoom(rid);
      const policy = await readPolicy();
      if (ok()) {
        setRoom(next);
        setTeamPolicy(policy);
        setHandoffUnverified(false);
      }
      return next;
    } catch (e) {
      if (ok()) setHandoffUnverified(true);
      throw Error(
        "Estado clásico no verificable. Actualiza salas antes de repetir.",
      );
    }
  }
  function executeClassic(turn: Turn, t: Target) {
    const h = checkedHandoff(t, turn.id);
    if (
      !room ||
      room.room.id !== turn.roomId ||
      !h ||
      !executableClassic(h) ||
      pendingReview ||
      !canAuthorizeClassic(h, turn, t) ||
      handoffUnverified
    )
      return;
    const ids = executionIds(turn, t, h);
    const hybridRun = teamPolicy?.localActive === 1 || inFlight.length > 0;
    void action("Esperando autorización nativa de ejecución…", async (ok) => {
      if (alerts && h.taskId && (!(await alerts.task(h.taskId)) || !ok())) return;
      if (
        hybridRun &&
        !(await checkFreshHybrid(ids.roomId, ids.turnId, ids.agentId, ok))
      )
        throw Error(
          "La disponibilidad híbrida cambió. Ejecución no autorizada; actualiza el estado.",
        );
      let receipt: unknown, problem: unknown;
      try {
        receipt = await ipc("groupsHandoffExecute", ids);
      } catch (e) {
        problem = e;
      }
      if (!ok()) return;
      await rereadClassic(ids.roomId, ok);
      if (!ok()) return;
      if (problem)
        throw Error(
          (problem instanceof Error ? problem.message : String(problem)) +
            ". Se ha releído el estado clásico; no se reintentará automáticamente.",
        );
      const r = receipt as { accepted?: unknown; taskId?: unknown } | undefined;
      if (
        receipt === false ||
        (r?.accepted === false && r.taskId === ids.taskId)
      ) {
        setNotice("Ejecución no autorizada. No se repite automáticamente.");
        return;
      }
      if (!r || r.accepted !== true || r.taskId !== ids.taskId)
        throw Error(
          "No se pudo verificar la autorización. Comprueba el estado antes de repetir.",
        );
      setStoppingClassic((prev) => prev.filter((id) => id !== ids.taskId));
      setNotice(
        "Autorización registrada. Consulta el estado clásico; no se confirma envío ni respuesta del proveedor.",
      );
    });
  }
  function stopClassic(turn: Turn, t: Target) {
    const h = checkedHandoff(t, turn.id);
    if (
      !room ||
      room.room.id !== turn.roomId ||
      !h?.taskId ||
      !["queued", "running"].includes(h.phase) ||
      stoppingClassic.includes(h.taskId) ||
      pendingReview ||
      handoffUnverified
    )
      return;
    const ids = executionIds(turn, t, h);
    void action("Solicitando parada individual…", async (ok) => {
      let receipt: unknown, problem: unknown;
      try {
        receipt = await ipc("groupsHandoffStop", ids);
      } catch (e) {
        problem = e;
      }
      if (!ok()) return;
      const fresh = await rereadClassic(ids.roomId, ok);
      if (!ok()) return;
      if (problem)
        throw Error(
          (problem instanceof Error ? problem.message : String(problem)) +
            ". Comprueba el estado clásico.",
        );
      const r = receipt as
        { requested?: unknown; taskId?: unknown } | undefined;
      if (!r || r.requested !== true || r.taskId !== ids.taskId)
        throw Error("No se pudo verificar la solicitud de parada.");
      const freshTarget = fresh.turns
        .find((x) => x.id === turn.id)
        ?.targets.find((x) => x.agentId === ids.agentId);
      const phase = freshTarget && checkedHandoff(freshTarget, turn.id)?.phase;
      if (phase && ["queued", "running"].includes(phase))
        setStoppingClassic((prev) => [...new Set([...prev, ids.taskId])]);
      setNotice(
        "Parada solicitada. El estado terminal solo se confirma mediante lectura posterior.",
      );
    });
  }
  function targetCard(turn: Turn, t: Target) {
    const h = checkedHandoff(t, turn.id);
    return (
      <div key={t.agentId} className="team-target">
        <b>
          {t.label ||
            t.alias ||
            agents.find((a) => a.id === t.agentId)?.label ||
            "Agente"}
        </b>
        {h ? (
          <span className="team-status">CLI · vínculo clásico</span>
        ) : (
          <Status state={t.state} />
        )}
        {t.reason && <small>{t.reason}</small>}
        <LocalExecutionView value={t.localExecution} />
        <CliConfigView value={t.cliConfig} />
        <ToolReceipts target={t} />
        {t.state === "cli_pending" && t.engine !== "ollama" && (
          <div className="team-handoff-card">
            {hybridEligible(turn.id, t.agentId) && (
              <small className="team-hybrid-hint">
                Paralelo híbrido disponible para este destino. Revisión y
                autorización individuales.
              </small>
            )}
            {h ? (
              <>
                <div className="team-handoff-title">
                  <b>Panel clásico · {h.statusLabel}</b>
                  <span className="team-status">
                    {h.phase === "draft"
                      ? "Borrador local"
                      : "Estado observado en clásico"}
                  </span>
                </div>
                <small>
                  {h.phase === "draft" && h.sent === false
                    ? "No enviado. Ejecutar requiere autorización separada."
                    : "Envío externo no verificado en esta sala."}
                </small>
                <CliSkillBadge value={h.skillRef} />
                {h.taskId && h.phase !== "unknown" && (
                  <button
                    disabled={!!busy || pendingReview || !openClassicTask}
                    onClick={() =>
                      void action("Abriendo tarea clásica…", async () => {
                        await openClassicTask?.(h.taskId!);
                      })
                    }
                  >
                    Abrir tarea
                  </button>
                )}
                {h.taskId && executableClassic(h) && (
                  <button
                    className="team-primary"
                    disabled={
                      !!busy ||
                      pendingReview ||
                      handoffUnverified ||
                      !canAuthorizeClassic(h, turn, t)
                    }
                    onClick={() => executeClassic(turn, t)}
                  >
                    Autorizar ejecución
                  </button>
                )}
                {h.taskId && ["queued", "running"].includes(h.phase) && (
                  <button
                    disabled={
                      !!busy ||
                      pendingReview ||
                      handoffUnverified ||
                      stoppingClassic.includes(h.taskId)
                    }
                    onClick={() => stopClassic(turn, t)}
                  >
                    {stoppingClassic.includes(h.taskId)
                      ? "Parada solicitada"
                      : "Detener tarea"}
                  </button>
                )}
                {typeof h.result === "string" && h.result.trim() && (
                  <details>
                    <summary>Registro del panel clásico</summary>
                    <p>
                      Resultado almacenado, no verificado externamente. No se
                      incluye en el contexto del grupo.
                    </p>
                    <pre>{h.result}</pre>
                  </details>
                )}
              </>
            ) : t.handoff ? (
              <small>
                Registro clásico no verificable. Actualiza salas; no se prepara
                otro borrador.
              </small>
            ) : (
              <>
                <small>
                  Pendiente de envío: prepara solo una tarea local, sin contactar al
                  proveedor.
                </small>
                <label className="team-skill-choice team-cli-skill">
                  <span>
                    Skill CLI <small>Opcional</small>
                  </span>
                  <select
                    aria-label={
                      "Skill de tarea clásica para " +
                      (t.label || t.alias || "Agente")
                    }
                    value={
                      cliSkillChoice?.turnId === turn.id &&
                      cliSkillChoice.agentId === t.agentId
                        ? chosenCliSkill?.id || ""
                        : ""
                    }
                    disabled={
                      !!busy ||
                      pendingReview ||
                      handoffUnverified ||
                      !canPrepareHandoff(turn, t)
                    }
                    onChange={(e) => chooseCliSkill(turn, t, e.target.value)}
                  >
                    <option value="">Sin skill</option>
                    {assignedSkills.map((a) => (
                      <option
                        key={a.id}
                        value={a.id}
                        disabled={a.integrity !== "verified"}
                      >
                        {a.name}
                        {a.integrity === "verified"
                          ? ""
                          : a.integrity === "changed_or_missing"
                            ? " · modificada o ausente"
                            : " · no comprobada"}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  disabled={
                    !!busy ||
                    pendingReview ||
                    handoffUnverified ||
                    !canPrepareHandoff(turn, t)
                  }
                  onClick={() => prepareHandoff(turn, t)}
                >
                  Preparar tarea
                </button>
              </>
            )}
          </div>
        )}
      </div>
    );
  }
  function stop(t: Turn) {
    void action("Solicitando parada…", async (ok) => {
      const r = await ipc("groupsTurnCancel", { id: t.id });
      if (!isTurn(r) || r.id !== t.id) throw Error("Parada no verificada");
      const data = await loadRoom(t.roomId);
      if (ok()) {
        setRoom(data);
        setNotice("Parada solicitada. Consulta el estado de cada destino.");
      }
    });
  }
  // The main-process snapshot already refreshes cached CLI metadata; do not
  // launch CLI checks or inference simply to render a profile selector.
  const cliRows = cachedCli !== undefined
    ? (Array.isArray(cachedCli) ? cachedCli : [])
    : (catalog?.cli ?? room?.cachedCli ?? []);
  function cliRecord(engine: Engine) {
    const matches = cliRows.filter((c) => c && c.engine === engine);
    const c = matches.length === 1 ? matches[0] : undefined;
    if (!c || !Array.isArray(c.models)) return undefined;
    const models = c.models.filter((m) =>
      typeof m === "string" && m.length > 0 && m.length <= 180 && !/[\x00-\x1f\x7f]/.test(m)
    ).slice(0,100);
    const quotaVerified = c.status === "cached" &&
      typeof c.quota === "number" && Number.isFinite(c.quota) && c.quota >= 0 && c.quota <= 100 &&
      typeof c.observedAt === "number" && Number.isFinite(c.observedAt) && c.observedAt > 0 && c.observedAt <= Date.now();
    return {models, quota: quotaVerified ? c.quota : null};
  }
  function cliOption(engine: "codex" | "agy") {
    const label = engine === "codex" ? "Codex" : "Antigravity";
    const c = cliRecord(engine);
    if (c?.quota != null)
      return label + " · cuota " + c.quota.toLocaleString("es-ES",{maximumFractionDigits:2}) + "% (caché)";
    return label + (c?.models.length ? " · cuota sin verificar" : " · sin comprobar");
  }
  const localRows = catalog
    ? catalog.local
    : Array.isArray(cachedLocal?.models)
      ? cachedLocal.models.filter((m) => m && typeof m.name === "string")
      : [];
  const localStatus: "available" | "unavailable" | "unknown" = catalog
    ? (catalog.localStatus ?? (catalog.local.length ? "available" : "unknown"))
    : (cachedLocal?.status ?? (localRows.length ? "available" : "unknown"));
  const modelOptions =
    agentDraft.engine === "ollama"
      ? localRows.map((m) => m.name)
      : cliRecord(agentDraft.engine)?.models || [];
  const cachedQuota = cliRows.find(
    (c) =>
      c.engine === chosen?.engine &&
      c.status === "cached" &&
      typeof c.quota === "number" &&
      Number.isFinite(c.quota) &&
      c.quota >= 0 &&
      c.quota <= 100 &&
      typeof c.observedAt === "number" &&
      Number.isFinite(c.observedAt),
  );
  const visibleModels = [
    ...new Set([
      ...(agentDraft.model ? [agentDraft.model] : []),
      ...modelOptions,
      ...(cliInfo && cliInfo.engine === agentDraft.engine
        ? cliInfo.choices.map((c) => c.model)
        : []),
    ]),
  ];
  if (!active) return null;
  return (
    <div className="team-panel" style={{"--team-left": leftWidth + "px", "--team-right": rightWidth + "px"} as CSSProperties}>
      <div className="team-global">
        <div className="team-brand">
          <img src="./agentlazo-logo.svg" alt="" width={32} height={32} />
          <b>
            Agent<span>Lazo</span>
          </b>
          <small>STUDIO</small>
        </div>
        <div className="team-global-sub">Inicio · Conversaciones</div>
        <div className="team-policy">
          <select
            aria-label="Modo de ejecución del equipo"
            title="Serial: una tarea. Paralelo: hasta dos CLI de distinto proveedor, o un modelo local y una CLI independiente del mismo turno si el estado local lo permite. Autorización individual; no envío automático."
            value={teamPolicy?.mode || ""}
            disabled={!policyCanChange}
            onChange={(e) => {
              if (e.target.value === "serial" || e.target.value === "parallel")
                changePolicy(e.target.value);
            }}
          >
            {!teamPolicy && <option value="">Política no verificada</option>}
            <option value="serial">Serial</option>
            <option value="parallel">Paralelo</option>
          </select>
          <small
            aria-label="Actividad local del equipo"
            title="Actividad observada localmente, CLI y Ollama por separado; no acredita envío o respuesta del proveedor."
          >
            {teamPolicy
              ? "CLI " +
                teamPolicy.active +
                "/" +
                teamPolicy.limit +
                " · local " +
                teamPolicy.localActive +
                "/1 · " +
                teamPolicy.reserved +
                " reservas" +
                (teamPolicy.hybrid ? " · híbrido activo" : "")
              : "Sin verificación local"}
          </small>
          <button
            aria-label="Actualizar política local"
            title="Actualizar política local"
            disabled={!!busy || pendingReview}
            onClick={refreshPolicy}
          >
            <RefreshCw size={13} />
          </button>
        </div>
        {alerts?.bell}
        <button
          className="team-browser-button"
          onClick={() => setBrowserOpen(true)}
        >
          <Globe size={14} />
          Navegador
        </button>
        <span className="team-global-badge">Local · CLI individual</span>
      </div>
      <Orbit page={10} go={openClassic} disabled={i=>i!==10&&(pendingReview||
          (groupOrClassicActive && [1,2,6,7,8,9].includes(i)))}/>

      <div className="team-sidebar">
        <ResizeHandle side="left" label="Redimensionar conversaciones" onDelta={(dx) => setLeftWidth(leftWidth + dx)} onReset={resetLeft} />
        <div className="team-kicker">Espacios de trabajo</div>
        <button
          className="team-primary team-new"
          disabled={!!busy || pendingReview || groupOrClassicActive}
          onClick={() => {
            setNewRoom(true);
            setParticipants(agents.filter((a) => a.enabled).map((a) => a.id));
            setTitle("");
          }}
        >
          <Plus size={15} />
          Nueva sala
        </button>
        <div className="team-kicker">
          Conversaciones <span>{rooms.filter((r) => !r.archivedAt).length}</span>
        </div>
        {(() => {
          const activeDirect = rooms.filter((r) => r.kind === "direct" && !r.archivedAt);
          const activeGroups = rooms.filter((r) => r.kind !== "direct" && !r.archivedAt);
          const archivedRooms = rooms.filter((r) => !!r.archivedAt);
          return (
            <>
              {activeDirect.length > 0 && (
                <div className="team-rooms-section">
                  <div className="team-rooms-label">Chats individuales</div>
                  <div className="team-rooms">
                    {activeDirect.map((r) => {
                      const ag = agents.find((a) => a.id === r.directAgentId);
                      return (
                        <button
                          key={r.id}
                          aria-label={r.title}
                          aria-pressed={!newRoom && room?.room.id === r.id}
                          disabled={!!busy || pendingReview || groupOrClassicActive}
                          onClick={() => selectRoom(r.id)}
                        >
                          <Avatar label={ag?.label || r.title} color={ag?.color} />
                          <span className="team-room-meta">
                            <b>{r.title}</b>
                            <small>{ag ? (ag.enabled ? engineLabel(ag.engine) : "Deshabilitado") : "1:1"}</small>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {activeGroups.length > 0 && (
                <div className="team-rooms-section">
                  {activeDirect.length > 0 && <div className="team-rooms-label">Grupos</div>}
                  <div className="team-rooms">
                    {activeGroups.map((r) => (
                      <button
                        key={r.id}
                        aria-label={r.title}
                        aria-pressed={!newRoom && room?.room.id === r.id}
                        disabled={!!busy || pendingReview || groupOrClassicActive}
                        onClick={() => selectRoom(r.id)}
                      >
                        <MessageSquare size={14} />
                        <span className="team-room-meta">
                          <b>{r.title}</b>
                          <small>{r.participantIds.length} {r.participantIds.length === 1 ? "integrante" : "integrantes"}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {archivedRooms.length > 0 && (
                <details className="team-archived">
                  <summary>Archivadas ({archivedRooms.length})</summary>
                  <div className="team-rooms">
                    {archivedRooms.map((r) => (
                      <div key={r.id} className="team-archived-row">
                        <span title={r.title}>{r.kind === "direct" ? "1:1 · " : ""}{r.title}</span>
                        <button
                          disabled={!!busy || pendingReview || groupOrClassicActive}
                          onClick={() => archiveRoomById(r, false)}
                        >
                          Restaurar
                        </button>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </>
          );
        })()}
        {!rooms.length && <p>No hay salas todavía.</p>}
        <div className="team-kicker">
          Perfiles de agentes{" "}
          <button
            aria-label="Crear agente"
            disabled={!!busy || pendingReview || groupOrClassicActive}
            onClick={() => beginProfile()}
          >
            <Plus size={14} />
          </button>
        </div>
        <div className="team-agents">
          {agents.map((a) => (
            <button
              key={a.id}
              aria-label={"Perfil de " + a.label}
              aria-pressed={a.id === profile && !editing}
              onClick={() => {
                setProfile(a.id);
                setEditing(false);
              }}
            >
              <Avatar label={a.label} color={a.color} />
              <span>
                <b>{a.label}</b>
                <small>
                  @{a.alias} · {a.enabled ? "Habilitado" : "Deshabilitado"}
                </small>
              </span>
            </button>
          ))}
        </div>
        <small>Lectura local por turno; adjuntos en IA local.</small>
      </div>
      <div className="team-room">
        <div className="team-head">
          <div className="team-heading">
            <div className="team-heading-title">
              <h2>
                {newRoom ? "Nueva sala" : room?.room.title || "Tu equipo de IA"}
              </h2>
              <p>
                {newRoom
                  ? "Configura el espacio y los participantes"
                  : room
                    ? room.room.kind === "direct"
                      ? "Chat 1:1 · " + (room.room.workspaceId ? spaces.find((s) => s.id === room.room.workspaceId)?.name || "Espacio vinculado" : "Sin espacio (sin acceso a archivos)")
                      : spaces.find((s) => s.id === room.room.workspaceId)?.name || "Espacio gestionado"
                    : "Crea una sala para conversar con varios agentes."}
              </p>
            </div>
            {room && !newRoom && (
              <div className="team-head-meta">
                <div className="team-member-stack">
                  {members.map((a) => (
                    <Avatar key={a.id} label={a.label} color={a.color} />
                  ))}
                </div>
                <span className="team-head-count">
                  {room.room.kind === "direct"
                    ? "Chat individual"
                    : members.length + " participantes · " + members.filter((a) => a.enabled).length + " habilitados"}
                </span>
                {latest && <Status state={latest.state} />}
                {inFlight.map((t) => (
                  <button
                    key={t.id}
                    disabled={!!busy || pendingReview}
                    onClick={() => stop(t)}
                  >
                    <Square size={12} />
                    {t.targets.some((a) => a.engine === "ollama")
                      ? "Detener local"
                      : "Detener turno"}
                  </button>
                ))}
                {room.room.kind === "direct" ? (
                  <select
                    aria-label="Espacio del chat individual"
                    className="team-direct-space"
                    value={room.room.workspaceId || ""}
                    disabled={!!busy || pendingReview || groupOrClassicActive}
                    onChange={(e) =>
                      updateCurrentRoom(
                        { workspaceId: e.target.value || null },
                        e.target.value
                          ? "Espacio vinculado al chat individual."
                          : "Espacio desvinculado; el chat ya no accede a archivos.",
                      )
                    }
                  >
                    <option value="">Sin espacio</option>
                    {spaces.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="team-group-anchor">
                    <button
                      className="team-group-trigger"
                      aria-label="Opciones del grupo"
                      aria-expanded={groupMenuOpen}
                      disabled={!!busy || pendingReview || groupOrClassicActive}
                      onClick={() => {
                        setGroupMenuOpen((open) => !open);
                        setGroupMenuMode("menu");
                        setRenameDraft(room.room.title);
                        setMemberSearch("");
                        setMemberSelection([...room.room.participantIds]);
                      }}
                    >
                      Grupo <ChevronDown size={13} />
                    </button>
                    {groupMenuOpen && groupMenuMode === "menu" && (
                      <div className="team-group-popover" role="region" aria-label="Gestión del grupo">
                        <button type="button" onClick={() => { setRenameDraft(room.room.title); setGroupMenuMode("rename"); }}>
                          <Pencil size={14} /> Renombrar
                        </button>
                        <button type="button" onClick={() => { setMemberSearch(""); setMemberSelection([...room.room.participantIds]); setGroupMenuMode("members"); }}>
                          <Users size={14} /> Gestionar integrantes
                        </button>
                        <button type="button" onClick={() => archiveRoomById(room.room, true)}>
                          <Archive size={14} /> Archivar
                        </button>
                        <div className="team-popover-sep" />
                        <button type="button" className="team-danger-item" onClick={() => setGroupMenuMode("delete")}>
                          <Trash2 size={14} /> Eliminar
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            <button
              title="Actualizar salas"
              aria-label="Actualizar salas"
              disabled={!!busy || pendingReview}
              onClick={() => void reload(room?.room.id)}
            >
              <RefreshCw size={14} />
            </button>
          </div>
          {room && !newRoom && groupMenuOpen && groupMenuMode !== "menu" && room.room.kind !== "direct" && (
            <div className="team-modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) setGroupMenuOpen(false); }}>
              <div className="team-modal-card" role="dialog" aria-modal="true" aria-label="Gestión del grupo">
                <div className="team-modal-head">
                  <h3>
                    {groupMenuMode === "rename"
                      ? "Renombrar grupo"
                      : groupMenuMode === "members"
                        ? "Gestionar integrantes"
                        : "Eliminar grupo"}
                  </h3>
                  <button type="button" className="team-modal-close" aria-label="Cerrar" onClick={() => setGroupMenuOpen(false)}>
                    <X size={16} />
                  </button>
                </div>
                {groupMenuMode === "rename" && (
                  <div className="team-modal-body">
                    <label>
                      Nuevo nombre del grupo
                      <input
                        aria-label="Nuevo nombre del grupo"
                        value={renameDraft}
                        maxLength={80}
                        autoFocus
                        onChange={(e) => setRenameDraft(e.target.value)}
                      />
                    </label>
                    <div className="team-modal-foot">
                      <button type="button" onClick={() => setGroupMenuOpen(false)}>Cancelar</button>
                      <button
                        type="button"
                        className="team-primary"
                        disabled={!renameDraft.trim() || renameDraft.trim() === room.room.title}
                        onClick={() => updateCurrentRoom({ title: renameDraft.trim() }, "Grupo renombrado.")}
                      >
                        Guardar nombre
                      </button>
                    </div>
                  </div>
                )}
                {groupMenuMode === "members" && (
                  <div className="team-modal-body">
                    <div className="team-member-search">
                      <Search size={14} />
                      <input
                        aria-label="Buscar perfil"
                        placeholder="Buscar por nombre o @alias…"
                        value={memberSearch}
                        onChange={(e) => setMemberSearch(e.target.value)}
                      />
                    </div>
                    <div className="team-member-meta">
                      <span>{memberSelection.length} seleccionado{memberSelection.length === 1 ? "" : "s"}</span>
                      <small>Los nuevos integrantes no ven mensajes anteriores.</small>
                    </div>
                    <div className="team-member-picker">
                      {agents
                        .filter((a) => {
                          const q = memberSearch.trim().toLowerCase();
                          return !q || a.label.toLowerCase().includes(q) || a.alias.toLowerCase().includes(q);
                        })
                        .map((a) => {
                          const already = room.room.participantIds.includes(a.id);
                          const checked = memberSelection.includes(a.id);
                          const canAdd = already || a.enabled;
                          return (
                            <label key={a.id} className={"team-member-option" + (checked ? " is-selected" : "") + (!canAdd ? " is-disabled" : "")}>
                              <Avatar label={a.label} color={a.color} />
                              <div className="team-member-info">
                                <b>{a.label}</b>
                                <small>@{a.alias} · {engineLabel(a.engine)}</small>
                              </div>
                              <span className={"team-status " + (a.enabled ? "ok" : "warn")}>
                                {a.enabled ? "Habilitado" : "Deshabilitado"}
                              </span>
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={!canAdd}
                                onChange={(e) =>
                                  setMemberSelection((prev) =>
                                    e.target.checked
                                      ? [...new Set([...prev, a.id])]
                                      : prev.filter((id) => id !== a.id),
                                  )
                                }
                              />
                            </label>
                          );
                        })}
                    </div>
                    <div className="team-modal-foot">
                      <button type="button" onClick={() => setGroupMenuOpen(false)}>Cancelar</button>
                      <button
                        type="button"
                        className="team-primary"
                        disabled={memberSelection.length === 0 || memberSelection.length > 8}
                        onClick={() => updateCurrentRoom({ participantIds: memberSelection }, "Integrantes del grupo actualizados.")}
                      >
                        Guardar integrantes ({memberSelection.length})
                      </button>
                    </div>
                  </div>
                )}
                {groupMenuMode === "delete" && (
                  <div className="team-modal-body">
                    <p className="team-modal-copy">
                      Eliminar este grupo borrará solo esta conversación. No se eliminarán perfiles, espacios de trabajo, archivos de proyecto ni otros chats.
                    </p>
                    <div className="team-modal-foot">
                      <button type="button" onClick={() => setGroupMenuMode("menu")}>Cancelar</button>
                      <button type="button" onClick={() => archiveRoomById(room.room, true)}>
                        Archivar (recuperable)
                      </button>
                      <button type="button" className="team-danger-btn" onClick={deleteCurrentGroup}>
                        Eliminar definitivamente
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
        {room&&!newRoom&&<div className="artifact-tabs" aria-label="Vistas de la conversación">
          <button aria-pressed={!showArtifacts} onClick={()=>setRoomView("chat")}><MessageSquare size={15}/> Conversación</button>
          <button aria-pressed={showArtifacts} disabled={pendingReview||!!busy} onClick={()=>setRoomView("files")}><FolderOpen size={15}/> Archivos{artifactCount===undefined?"":" ("+artifactCount+")"}</button>
        </div>}
        {newRoom ? (
          <div className="team-form team-room-form">
            <label>
              Título de sala
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={100}
              />
            </label>
            <label>
              Espacio de trabajo
              <select
                value={spaceId}
                onChange={(e) => setSpaceId(e.target.value)}
              >
                <option value="">Selecciona un espacio</option>
                {spaces.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Crear espacio
              <input
                value={newSpace}
                onChange={(e) => setNewSpace(e.target.value)}
                maxLength={100}
              />
            </label>
            <button
              disabled={!!busy || groupOrClassicActive || !newSpace.trim()}
              onClick={createSpace}
            >
              <FolderOpen size={14} />
              Crear espacio
            </button>
            <div className="team-kicker">Participantes</div>
            {agents
              .filter((a) => a.enabled)
              .map((a) => (
                <label className="team-checkbox" key={a.id}>
                  <input
                    type="checkbox"
                    checked={participants.includes(a.id)}
                    onChange={(e) =>
                      setParticipants((p) =>
                        e.target.checked
                          ? [...p, a.id]
                          : p.filter((id) => id !== a.id),
                      )
                    }
                  />
                  {a.label} · @{a.alias}
                </label>
              ))}
            {!agents.length && <p>Crea primero un perfil de agente.</p>}
            <button
              className="team-primary"
              disabled={
                !!busy ||
                groupOrClassicActive ||
                !title.trim() ||
                !spaceId ||
                !participants.length
              }
              onClick={createRoom}
            >
              Crear sala
            </button>
            <button disabled={!!busy} onClick={() => setNewRoom(false)}>
              Volver
            </button>
          </div>
        ) : showArtifacts&&room ? (
          <GroupArtifactsView key={room.room.id} roomId={room.room.id} selected={artifact} onSelect={setArtifact} onCount={setArtifactCount}/>
        ) : room ? (
          <>
            <div
              className="team-stream"
              ref={stream}
              onScroll={({ currentTarget: pane }) => {
                followLatest.current = pane.scrollHeight - pane.clientHeight - pane.scrollTop < 72;
              }}
              aria-label="Conversación de equipo"
            >
              {room.messages.length === 0 && (
                <div className="team-empty">
                  <Users size={26} />
                  <b>La sala está lista</b>
                  <p>
                    Elige uno o más destinatarios usando @. Nada se envía hasta
                    revisar y confirmar.
                  </p>
                </div>
              )}
              {[...room.messages].sort((a, b) => a.seq - b.seq).map((m) => {
                  const a = agents.find((x) => x.id === m.author.id),
                    user = m.author.kind === "user";
                  return (
                    <article
                      className={"team-message " + (user ? "mine" : "")}
                      data-message-seq={m.seq}
                      style={user ? undefined : messageStyle(a?.color)}
                      onAnimationEnd={(event) => {
                        if (event.animationName === "team-arrive") {
                          event.currentTarget.classList.remove("team-arriving");
                        }
                      }}
                      key={m.id}
                    >
                      <div className="team-msg-meta">
                        <Avatar
                          label={
                            m.author.label ||
                            m.author.alias ||
                            (user ? "Tú" : "Agente")
                          }
                          color={a?.color}
                        />
                        <b>
                          {m.author.label ||
                            m.author.alias ||
                            (user ? "Tú" : "Agente")}
                        </b>
                        {m.model && <small>{m.model}</small>}
                        <span className="team-spacer" />
                        {m.state && <Status state={m.state} />}
                        <small>{stamp(m.createdAt)}</small>
                      </div>
                      <div className="team-bubble team-md">
                        {user ? (
                          <div className="team-user-text">
                            {m.text}
                            <SkillBadge
                              value={
                                room.turns.find((t) => t.id === m.turnId)
                                  ?.skillRef
                              }
                            />
                          </div>
                        ) : (
                          <LocalMarkdown text={m.text} />
                        )}
                      </div>
                    </article>
                  );
                })}

            </div>
            <div className="team-composer-wrap">
              {handoffPreview ? (
                <div
                  className="team-preview"
                  aria-label="Preparación de tarea clásica"
                >
                  <div className="team-kicker">
                    <ShieldCheck size={14} /> Preparar borrador local
                  </div>
                  <div className="team-preview-recipients">
                    <div>
                      <b>{handoffPreview.label || handoffPreview.alias}</b>
                      <small>
                        {engineLabel(handoffPreview.engine)} ·{" "}
                        {handoffPreview.model || "Modelo no seleccionado"}
                      </small>
                    </div>
                  </div>
                  <CliConfigView value={handoffPreview.cliConfig} />
                  <div className="team-kicker">Proyecto Git gestionado</div>
                  <div className="team-preview-text">
                    {handoffPreview.projectName}
                  </div>
                  <div className="team-kicker">Objetivo exacto de la tarea</div>
                  <pre className="team-handoff-goal">{handoffPreview.goal}</pre>
                  {validCliSkillReference(handoffPreview.skillReference) && (
                    <div className="team-skill-preview">
                      <div className="team-kicker">
                        <ShieldCheck size={14} />
                        Skill CLI explícita · borrador local
                      </div>
                      <b>{handoffPreview.skillReference.name}</b>
                      <small className="team-skill-digest">
                        SHA-256 {handoffPreview.skillReference.digest}
                      </small>
                      <p>
                        Referencia de texto no confiable. No se instala
                        globalmente ni concede herramientas. Solo se podría
                        entregar al proveedor cuando autorices la ejecución
                        separada (Run).
                      </p>
                      <pre aria-label="Instrucciones exactas de la skill CLI">
                        {handoffPreview.skillReference.instructions}
                      </pre>
                    </div>
                  )}
                  <p>
                    No se enviará al proveedor. Se creará un borrador local sin
                    aprobación de ejecución. Tendrás que revisar y autorizar Run
                    por separado en Tareas del panel clásico.
                  </p>
                  <div className="team-kicker">
                    Versión {handoffPreview.digest.slice(0, 12)} · caduca{" "}
                    {stamp(handoffPreview.expiresAt)}
                  </div>
                  {handoffPreview.hybridReview &&
                    !hybridEligible(
                      handoffPreview.turnId,
                      handoffPreview.agentId,
                    ) && (
                      <p role="status">
                        Disponibilidad híbrida revocada. Cancela esta
                        preparación y actualiza antes de continuar.
                      </p>
                    )}
                  <div className="team-actions">
                    <button disabled={!!busy} onClick={cancelHandoff}>
                      Cancelar preparación
                    </button>
                    <button
                      className="team-primary"
                      disabled={
                        !!busy ||
                        (handoffPreview.hybridReview &&
                          !hybridEligible(
                            handoffPreview.turnId,
                            handoffPreview.agentId,
                          ))
                      }
                      onClick={confirmHandoff}
                    >
                      Crear borrador local
                    </button>
                  </div>
                </div>
              ) : preview ? (
                <div className="team-preview" aria-label="Revisión de envío">
                  <div className="team-kicker">
                    <ShieldCheck size={14} /> Revisar destinatarios y contexto
                  </div>
                  <div className="team-preview-text">{preview.text}</div>
                  <div className="team-preview-recipients">
                    {preview.recipients.map((t, i) => (
                      <div key={t.agentId || i}>
                        <b>{t.label || t.alias || "Destinatario"}</b>
                        <small>
                          {engineLabel(t.engine)} ·{" "}
                          {t.model || "Modelo no seleccionado"}
                        </small>
                        {t.engine !== "ollama" && (
                          <CliConfigView value={t.cliConfig} />
                        )}
                        {t.engine === "ollama" && (
                          <LocalExecutionView value={t.localExecution} />
                        )}
                        {t.engine !== "ollama" ? (
                          <Status state="cli_pending" />
                        ) : (
                          <span className="team-status">
                            Local · por confirmar
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                  {validSkillReference(preview.skillReference) && (
                    <div className="team-skill-preview">
                      <div className="team-kicker">
                        <ShieldCheck size={14} />
                        Skill de referencia · solo IA local
                      </div>
                      <b>{preview.skillReference.name}</b>
                      <small className="team-skill-digest">
                        SHA-256 {preview.skillReference.digest}
                      </small>
                      <p>
                        Texto no confiable como referencia del turno. No instala
                        nada, no ejecuta scripts ni concede herramientas. No se
                        envía a destinos CLI.
                      </p>
                      <pre aria-label="Instrucciones exactas de la skill">
                        {preview.skillReference.instructions}
                      </pre>
                    </div>
                  )}
                  {preview.toolScope && (
                    <div
                      className="team-skill-preview team-tool-preview"
                      aria-label="Alcance de lectura del espacio"
                    >
                      <div className="team-kicker">
                        <ShieldCheck size={14} />
                        Lectura del espacio · un único agente local
                      </div>
                      <b>
                        {agents.find((a) => a.id === preview.toolScope?.agentId)
                          ?.label || preview.toolScope.agentId}{" "}
                        · {preview.toolScope.workspaceName}
                      </b>
                      <small>{preview.toolScope.toolNames.join(" · ")}</small>
                      <p>
                        Máximo 6 operaciones, 12 KiB (12288 bytes) de salida de
                        herramientas. Solo list/read/search del espacio
                        gestionado, sin shell, escritura ni red. Su resultado
                        puede aparecer en la respuesta del agente. No se reenvía
                        automáticamente a CLI ni a otros agentes.
                      </p>
                    </div>
                  )}
                  <div className="team-kicker">Contexto de la petición</div>
                  <pre>{contextText(preview.contextPreview)}</pre>
                  <div className="team-kicker">
                    Versión {preview.digest.slice(0, 12)} · caduca{" "}
                    {stamp(preview.expiresAt)}
                  </div>
                  <p>
                    Los perfiles CLI quedan pendientes; esta versión no los
                    envía. La aprobación nativa autoriza solamente los destinos
                    compatibles mostrados.
                  </p>
                  <div className="team-actions">
                    <button disabled={!!busy} onClick={cancelPreview}>
                      Cancelar vista previa
                    </button>
                    <button
                      className="team-primary"
                      disabled={!!busy}
                      onClick={confirm}
                    >
                      Confirmar revisión
                    </button>
                  </div>
                </div>
              ) : (
                <div className="team-composer">
                  <div className="team-composer-main">
                    <textarea
                      ref={composerRef}
                      rows={1}
                      aria-label="Mensaje de equipo"
                      placeholder={
                        room.room.kind === "direct"
                          ? cliAuthorized
                            ? "Escribe a " + (agents.find((a) => a.id === room.room.directAgentId)?.label || room.room.title) + "… (" + (sendOnEnter ? "Enter envía" : "Ctrl+Enter envía") + ")"
                            : "Escribe a " + (agents.find((a) => a.id === room.room.directAgentId)?.label || room.room.title) + "…"
                          : "Escribe al grupo… Usa @todos o @alias"
                      }
                      value={draft}
                      maxLength={4000}
                      disabled={!!busy || !teamPolicy || groupOrClassicActive}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        const fire = sendOnEnter ? (e.key === "Enter" && !e.shiftKey) : (e.key === "Enter" && (e.ctrlKey || e.metaKey));
                        if (cliAuthorized && fire && draft.trim() && !busy && teamPolicy && !groupOrClassicActive) {
                          e.preventDefault();
                          sendDirect();
                        }
                      }}
                    />
                    <button
                      className="team-primary team-send-pill"
                      disabled={
                        !!busy ||
                        !teamPolicy ||
                        groupOrClassicActive ||
                        !draft.trim()
                      }
                      onClick={cliAuthorized ? sendDirect : review}
                    >
                      {cliAuthorized ? "Enviar" : "Revisar envío"} <ArrowUp size={14} />
                    </button>
                  </div>
                  <div className="team-composer-pills">
                    <div className="team-recipients">
                      <AtSign size={12} />
                      <button
                        disabled={!!busy || groupOrClassicActive}
                        title="Solo participantes habilitados en esta sala"
                        onClick={() => appendMention("todos")}
                      >
                        @todos
                      </button>
                      {members
                        .filter((a) => a.enabled)
                        .map((a) => (
                          <button
                            key={a.id}
                            disabled={!!busy || groupOrClassicActive}
                            onClick={() => appendMention(a.alias)}
                          >
                            @{a.alias}
                          </button>
                        ))}
                    </div>
                    <select
                      className="team-inline-select"
                      aria-label="Skill del turno"
                      title="Skill del turno (solo local)"
                      value={chosenSkill?.id || ""}
                      disabled={!!busy || groupOrClassicActive || !room.room.workspaceId}
                      onChange={(e) => chooseSkill(e.target.value)}
                    >
                      <option value="">Sin skill</option>
                      {assignedSkills.map((a) => (
                        <option
                          key={a.id}
                          value={a.id}
                          disabled={a.integrity !== "verified"}
                        >
                          {a.name}
                          {a.integrity === "verified"
                            ? ""
                            : a.integrity === "changed_or_missing"
                              ? " · modificada o ausente"
                              : " · no comprobada"}
                        </option>
                      ))}
                    </select>
                    <select
                      className="team-inline-select"
                      aria-label="Lectura del espacio para"
                      title="Lectura del espacio (solo local)"
                      value={selectedTool?.id || ""}
                      disabled={!!busy || groupOrClassicActive || !room.room.workspaceId}
                      onChange={(e) => chooseTools(e.target.value)}
                    >
                      <option value="">Sin herramientas</option>
                      {localToolParticipants.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.label} · @{a.alias}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="team-empty team-welcome">
            <img className="lazo-orbit" src="./agentlazo-logo.svg" alt="" />
            <b>{agents.length ? "Abre una sala" : "¿Con quién vas a trabajar?"}</b>
            <p>
              {agents.length
                ? "Elige un espacio de trabajo y los agentes que participarán en la conversación."
                : "Crea el primer perfil. Puedes usar un modelo local o conectar un agente de terminal."}
            </p>
            {!agents.length && (
              <button
                className="team-primary"
                disabled={!!busy || groupOrClassicActive}
                onClick={quickSetup}
              >
                Empezar con mis agentes detectados
              </button>
            )}
            <button
              disabled={groupOrClassicActive}
              onClick={() => beginProfile()}
            >
              Crear perfil
            </button>
            <button
              className={agents.length ? "team-primary" : undefined}
              disabled={!agents.length || groupOrClassicActive}
              onClick={() => {
                setParticipants(
                  agents.filter((a) => a.enabled).map((a) => a.id),
                );
                setNewRoom(true);
              }}
            >
              Nueva sala
            </button>
          </div>
        )}
        {skillHelp && (
          <div className="team-skill-help">
            <small>
              Si una skill no está asignada o su copia no es íntegra, revisa la
              biblioteca y el espacio; selecciona una versión comprobada
              manualmente.
            </small>
            <div className="team-actions">
              <button
                disabled={!!busy || pendingReview || groupOrClassicActive}
                onClick={() => openClassic(8)}
              >
                Abrir Skills
              </button>
              <button
                disabled={!!busy || pendingReview || groupOrClassicActive}
                onClick={() => openClassic(9)}
              >
                Abrir Espacios
              </button>
            </div>
          </div>
        )}
        {handoffLinkHelp && (
          <div className="team-handoff-help">
            {room?.room.workspaceId && (
              <button className="team-primary" onClick={linkRoomWorkspace}
                disabled={!!busy || pendingReview || groupOrClassicActive || !!room.room.archivedAt}>
                Vincular espacio de esta sala
              </button>
            )}
            <small>
              Para enviar tareas CLI, vincula el espacio de esta sala a Git.
              Si está vacío, podrás inicializarlo con una confirmación.
              No se enviará ninguna tarea automáticamente.
            </small>
            <div className="team-actions">
              <button
                onClick={() => openClassic(9)}
                disabled={!!busy || pendingReview || groupOrClassicActive}
              >
                Abrir Espacios
              </button>
              <button
                onClick={() => openClassic(2)}
                disabled={!!busy || pendingReview || groupOrClassicActive}
              >
                Abrir Proyectos
              </button>
            </div>
          </div>
        )}
        {(err || busy || notice) && (
          <div
            className={"team-notice " + (err ? "team-error" : "")}
            role={err ? "alert" : "status"}
          >
            {err || busy || notice}
          </div>
        )}
      </div>
      {showArtifacts ? <GroupArtifactDetail item={artifact} canOrigin={!!room?.messages.some(m=>m.id===artifact?.messageId)} onOrigin={()=>{
        const msg=room?.messages.find(m=>m.id===artifact?.messageId);
        if(msg){setOriginSeq(msg.seq);setRoomView("chat");}
      }}/> : <div className="team-inspector">
        <ResizeHandle side="right" label="Redimensionar inspector" onDelta={(dx) => setRightWidth(rightWidth + dx)} onReset={resetRight} />
        {room && !newRoom && latest && (
          <div className="team-receipts team-inspector-receipts">
            <div className="team-kicker">Último turno · destinos</div>
            {latest.targets.map((t) => targetCard(latest, t))}
            {room.turns.length > 1 && (
              <details className="team-older">
                <summary>
                  Turnos anteriores ({room.turns.length - 1})
                </summary>
                {room.turns
                  .slice(0, -1)
                  .reverse()
                  .map((turn) => (
                    <div key={turn.id} className="team-older-turn">
                      <div className="team-kicker">
                        Turno {turn.id.slice(0, 8)}
                      </div>
                      {turn.targets.map((t) => targetCard(turn, t))}
                    </div>
                  ))}
              </details>
            )}
          </div>
        )}
        <div className="team-kicker">
          <ShieldCheck size={14} /> Perfil de agente
        </div>
        <button
          className="team-catalog"
          disabled={!!busy || pendingReview || groupOrClassicActive}
          onClick={loadCatalog}
        >
          <RefreshCw size={13} />
          Actualizar catálogo
        </button>
        {editing ? (
          <div className="team-form">
            <h3>{chosen ? "Editar perfil" : "Nuevo perfil"}</h3>
            <label>
              Nombre visible
              <input
                value={agentDraft.label}
                onChange={(e) =>
                  setAgentDraft((d) => ({ ...d, label: e.target.value }))
                }
              />
            </label>
            <label>
              Alias sin @
              <input
                value={agentDraft.alias}
                onChange={(e) =>
                  setAgentDraft((d) => ({ ...d, alias: e.target.value }))
                }
              />
            </label>
            <label>
              Motor
              <select
                aria-label="Motor"
                value={agentDraft.engine}
                disabled={!!busy}
                onChange={(e) => {
                  const nextEngine = e.target.value as Engine;
                  resetLocalParameters();
                  resetCliParameters();
                  const firstModel = nextEngine === "ollama"
                    ? (localRows[0]?.name || null)
                    : (cliRecord(nextEngine)?.models?.[0] || null);
                  setAgentDraft((d) => ({
                    ...d,
                    engine: nextEngine,
                    model: firstModel,
                  }));
                }}
              >
                <option value="ollama">
                  Ollama local
                  {localRows.length
                    ? " · " + localRows.length + (localRows.length === 1 ? " modelo" : " modelos")
                    : localStatus === "unavailable"
                      ? " · no detectado"
                      : ""}
                </option>
                <option value="codex">{cliOption("codex")}</option>
                <option value="agy">{cliOption("agy")}</option>
                <option value="claude" disabled>
                  Claude Code · sesión verificable; ejecución pendiente
                </option>
              </select>
            </label>
            <label>
              Modelo
              <select
                aria-label="Modelo"
                value={agentDraft.model || ""}
                disabled={!!busy}
                onChange={(e) => {
                  resetLocalParameters();
                  resetCliParameters();
                  setAgentDraft((d) => ({
                    ...d,
                    model: e.target.value || null,
                  }));
                }}
              >
                <option value="">
                  {agentDraft.engine === "ollama"
                    ? "Selecciona un modelo"
                    : "Sin modelo seleccionado"}
                </option>
                {visibleModels.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            {agentDraft.engine === "ollama" ? (
              localStatus === "unavailable" ? (
                <small>
                  Ollama no responde en 127.0.0.1:11434. Abre Ollama o ejecuta <code>ollama serve</code> y pulsa «Actualizar catálogo».
                </small>
              ) : localStatus === "available" && localRows.length === 0 ? (
                <small>
                  Ollama está activo, pero no tiene modelos locales compatibles instalados (usa <code>ollama pull</code>).
                </small>
              ) : localRows.length === 0 ? (
                <small>Actualiza el catálogo para seleccionar un modelo local.</small>
              ) : (
                <small>
                  {localRows.length} modelo{localRows.length === 1 ? "" : "s"} local{localRows.length === 1 ? "" : "es"} detectado{localRows.length === 1 ? "" : "s"} en Ollama.
                </small>
              )
            ) : visibleModels.length === 0 ? (
              <div style={{display:"grid",gap:6}}>
                <small>
                  {cliAuthorized
                    ? "No se detectaron modelos todavía. Pulsa «Actualizar catálogo»."
                    : "Autoriza el acceso a CLIs una sola vez para cargar tus modelos automáticamente."}
                </small>
                {!cliAuthorized && (
                  <button type="button" className="team-catalog" disabled={!!busy} onClick={authorizeCliFromProfile}>
                    Autorizar y cargar modelos
                  </button>
                )}
              </div>
            ) : (
              <small>
                {visibleModels.length} modelo{visibleModels.length === 1 ? "" : "s"} disponible{visibleModels.length === 1 ? "" : "s"} en {engineLabel(agentDraft.engine)}.
              </small>
            )}
            {agentDraft.engine === "ollama" ? (
              <details className="team-local-advanced">
                <summary>Parámetros locales avanzados</summary>
                <p>
                  Predeterminado: 8192 contexto · 256 salida · temperatura 0.2;
                  otros valores del modelo. Memoria 0 fija. La lectura del
                  espacio fija 16384/384 independientemente del perfil.
                </p>
                <button
                  disabled={!!busy || !agentDraft.model}
                  onClick={verifyLocalModel}
                >
                  Verificar modelo
                </button>
                {localInfo ? (
                  <small>
                    Modelo verificado · SHA-256 {localInfo.digest.slice(0, 12)}…
                  </small>
                ) : (
                  <small>
                    Verifica manualmente para guardar parámetros personalizados.
                  </small>
                )}
                <div className="team-local-fields">
                  {(Object.keys(LOCAL_NUMS) as LocalNum[]).map((k) => (
                    <label key={k}>
                      {LOCAL_NUMS[k].label}
                      <input
                        type="number"
                        step={LOCAL_NUMS[k].integer ? 1 : "any"}
                        min={LOCAL_NUMS[k].min}
                        max={LOCAL_NUMS[k].max}
                        placeholder={LOCAL_NUMS[k].placeholder}
                        value={localDraft[k]}
                        disabled={!!busy || !localInfo}
                        onChange={(e) =>
                          setLocalDraft((d) => ({ ...d, [k]: e.target.value }))
                        }
                      />
                    </label>
                  ))}
                </div>
                <label>
                  Razonamiento local
                  <select
                    aria-label="Razonamiento local"
                    value={localDraft.think}
                    disabled={
                      !!busy ||
                      !localInfo?.capabilities.includes("thinking") ||
                      !localInfo.thinkingValues.length
                    }
                    onChange={(e) =>
                      setLocalDraft((d) => ({ ...d, think: e.target.value }))
                    }
                  >
                    <option value="">Predeterminado</option>
                    <option value="auto">Automático</option>
                    {localInfo?.thinkingValues.map((v) => (
                      <option key={String(v)} value={String(v)}>
                        {v === false
                          ? "Desactivado"
                          : v === true
                            ? "Activado"
                            : v}
                      </option>
                    ))}
                  </select>
                </label>
                {localParsed.error && useCustom && (
                  <small role="alert">{localParsed.error}</small>
                )}
                <button disabled={!!busy} onClick={resetLocalParameters}>
                  Restablecer parámetros
                </button>
              </details>
            ) : (
              <details className="team-local-advanced team-cli-advanced">
                <summary>Razonamiento CLI avanzado</summary>
                <p>
                  Consulta únicamente metadatos de catálogo ya guardados. No se
                  conecta al proveedor. Elige un valor anunciado o usa el
                  predeterminado.
                </p>
                <button
                  disabled={!!busy || !agentDraft.model}
                  onClick={verifyCliModel}
                >
                  Consultar capacidad CLI
                </button>
                {cliInfo ? (
                  <small>
                    {cliInfo.source === "codex_model_list"
                      ? "Codex · catálogo de modelos"
                      : "Antigravity · variantes de modelo"}{" "}
                    · observado{" "}
                    {new Date(cliInfo.observedAt).toLocaleString("es")} ·
                    predeterminado {cliInfo.defaultEffort ?? "no anunciado"}
                  </small>
                ) : (
                  <small>Capacidad de razonamiento no verificada.</small>
                )}
                <label>
                  Razonamiento CLI
                  <select
                    aria-label="Razonamiento CLI"
                    value={cliDraft?.effort || ""}
                    disabled={!!busy || !cliInfo}
                    onChange={(e) => chooseCliEffort(e.target.value)}
                  >
                    <option value="">Predeterminado del proveedor</option>
                    {cliInfo?.choices.map((c) => (
                      <option key={c.effort + "-" + c.model} value={c.effort}>
                        {c.effort}
                        {cliInfo.engine === "agy" ? " · " + c.model : ""}
                      </option>
                    ))}
                  </select>
                </label>
                {agentDraft.engine === "agy" && (
                  <small>
                    En Antigravity el nivel elige una variante exacta del
                    modelo, no una bandera inventada.
                  </small>
                )}
                {cliDraft && <CliConfigView value={cliDraft} />}
                <button disabled={!!busy} onClick={resetCliParameters}>
                  Restablecer razonamiento CLI
                </button>
                <small>
                  Claude Code: comprueba la sesión desde Agentes; ejecución pendiente y cuota desconocida.
                </small>
              </details>
            )}
            <label>
              Rol
              <input
                value={agentDraft.role}
                onChange={(e) =>
                  setAgentDraft((d) => ({ ...d, role: e.target.value }))
                }
              />
            </label>
            <div className="team-palette" aria-label="Color de perfil">
              {palette.map((c) => (
                <button
                  aria-label={"Color " + c}
                  key={c}
                  aria-pressed={agentDraft.color === c}
                  style={{ backgroundColor: c }}
                  onClick={() => setAgentDraft((d) => ({ ...d, color: c }))}
                />
              ))}
            </div>
            <label className="team-checkbox">
              <input
                type="checkbox"
                checked={agentDraft.enabled}
                onChange={(e) =>
                  setAgentDraft((d) => ({ ...d, enabled: e.target.checked }))
                }
              />
              Habilitado
            </label>
            <button
              className="team-primary"
              disabled={
                !!busy ||
                pendingReview ||
                groupOrClassicActive ||
                !agentDraft.alias.trim() ||
                !agentDraft.label.trim() ||
                (agentDraft.engine === "ollama" && !agentDraft.model) ||
                !customReady ||
                !cliReady
              }
              onClick={saveProfile}
            >
              Guardar perfil
            </button>
            <button onClick={() => setEditing(false)}>Cancelar edición</button>
          </div>
        ) : chosen ? (
          <>
            <div className="team-profile">
              <Avatar label={chosen.label} color={chosen.color} size="lg" />
              <div>
                <h3>{chosen.label}</h3>
                <p>
                  @{chosen.alias} · {chosen.role || "Sin rol"}
                </p>
              </div>
            </div>
            <dl className="team-facts">
              <dt>Motor</dt>
              <dd>{engineLabel(chosen.engine)}</dd>
              <dt>Modelo</dt>
              <dd>{chosen.model || "Sin seleccionar"}</dd>
              {validLocalConfig(chosen.localConfig) && (
                <>
                  <dt>Configuración local guardada</dt>
                  <dd>
                    <small>
                      SHA-256 {chosen.localConfig.digest.slice(0, 12)}… ·{" "}
                      {Object.entries(chosen.localConfig.options)
                        .map(([k, v]) => k + " " + String(v))
                        .join(" · ") || "Predeterminados"}
                    </small>
                  </dd>
                </>
              )}
              {validCliConfig(chosen.cliConfig) && (
                <>
                  <dt>Configuración CLI guardada</dt>
                  <dd>
                    <CliConfigView value={chosen.cliConfig} />
                  </dd>
                </>
              )}
              <dt>Estado</dt>
              <dd>
                {chosen.engine !== "ollama"
                  ? currentProfileTargets.some((t) => t.handoff)
                    ? "CLI · consulta registro clásico"
                    : "Pendiente de envío"
                  : chosen.enabled
                    ? "Perfil habilitado"
                    : "Deshabilitado"}
              </dd>
              <dt>Cuota restante</dt>
              <dd>
                {chosen.engine === "ollama"
                  ? "No aplica · recursos locales"
                  : cachedQuota && typeof cachedQuota.quota === "number"
                    ? cachedQuota.quota.toFixed(1) + "% · dato previo"
                    : "Desconocida"}
              </dd>
              {cachedQuota?.observedAt && (
                <>
                  <dt>Consulta observada</dt>
                  <dd>
                    {new Date(cachedQuota.observedAt).toLocaleString("es")}
                  </dd>
                </>
              )}
            </dl>
            <div className="team-actions">
              <button
                className="team-primary"
                disabled={!!busy || pendingReview || groupOrClassicActive}
                onClick={() => openDirectChat(chosen.id)}
              >
                Abrir chat 1:1
              </button>
              <button
                disabled={!!busy || pendingReview || groupOrClassicActive}
                onClick={() => beginProfile(chosen)}
              >
                Editar perfil
              </button>
            </div>
            <div className="team-kicker">Actividad individual · esta sala</div>
            <div className="team-activity">
              {currentProfileTargets.length ? (
                currentProfileTargets.map((t, i) => (
                  <div key={i}>
                    {t.handoff ? (
                      <span className="team-status">
                        Clásico · {t.handoff.statusLabel}
                      </span>
                    ) : (
                      <Status state={t.state} />
                    )}
                    <small>
                      {t.reason || "Estado informado por el orquestador"}
                    </small>
                    <LocalExecutionView value={t.localExecution} />
                    <CliConfigView value={t.cliConfig} />
                    <ToolReceipts target={t} />
                    {t.handoff &&
                      typeof t.handoff.result === "string" &&
                      t.handoff.result.trim() && (
                        <details>
                          <summary>Resultado clásico del agente</summary>
                          <p>
                            Registro local no verificado externamente; fuera del
                            contexto del equipo.
                          </p>
                          <pre className="team-profile-result">
                            {t.handoff.result}
                          </pre>
                        </details>
                      )}
                  </div>
                ))
              ) : (
                <p>Sin actividad registrada en esta sala.</p>
              )}
            </div>
            <small>
              No se afirma conexión ni cuota cuando no está verificada.
            </small>
          </>
        ) : (
          <div className="team-empty">
            <Users size={20} />
            <p>Crea un perfil o selecciona uno de la lista.</p>
            <button
              disabled={groupOrClassicActive}
              onClick={() => beginProfile()}
            >
              Nuevo perfil
            </button>
          </div>
        )}
      </div>}
      {browserOpen && (
        <BrowserPanel
          roomId={room?.room.id}
          agentId={
            !newRoom &&
            !editing &&
            chosen?.enabled &&
            members.some((a) => a.id === chosen.id)
              ? chosen.id
              : undefined
          }
          agentLabel={
            !newRoom &&
            !editing &&
            chosen?.enabled &&
            members.some((a) => a.id === chosen.id)
              ? chosen.label
              : undefined
          }
          blocked={
            !teamPolicy || groupOrClassicActive || pendingReview || !!busy
          }
          onClose={() => {
            setBrowserOpen(false);
            if (!pendingReview && !busy) void refreshPolicy();
          }}
        />
      )}
    </div>
  );
}
