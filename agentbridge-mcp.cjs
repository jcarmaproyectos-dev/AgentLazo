#!/usr/bin/env node
const { store, context, clean } = require("./core/store.cjs"),
  { providers, probe, askCodex } = require("./core/providers.cjs"),
  { randomUUID } = require("node:crypto");
const specs = {
  get_quotas: ["Consulta ventanas y renovaciones de ambos proveedores."],
  get_available_agents: ["Lista proveedores con cuota utilizable."],
  get_available_models: ["Modelos anunciados por las CLI."],
  get_project_context: ["Lee la memoria compartida del proyecto."],
  get_project_state: ["Resume el estado de las tareas."],
  get_pending_tasks: ["Devuelve tareas pendientes."],
  get_best_agent: ["Recomienda proveedor según historial y disponibilidad."],
  delegate_task: [
    "Propone una nueva tarea. Requiere aprobación local.",
    "agent",
    "text",
  ],
  handoff_task: ["Solicita traspaso de tarea.", "id", "agent", "text"],
  save_checkpoint: ["Solicita guardar una nota y checkpoint.", "id", "text"],
  resume_task: ["Solicita reanudación.", "id"],
  request_code_review: [
    "Solicita revisión de la tarea.",
    "id",
    "agent",
    "text",
  ],
  estimate_usage: ["Estimaciones de duración y cuota restante."],
  get_task_status: ["Consulta una tarea.", "id"],
  report_task_result: [
    "Envía un resultado para revisión humana.",
    "id",
    "text",
  ],
  get_agent_capabilities: ["Describe las capacidades de cada adaptador."],
};
const fields = {
  id: { type: "string", pattern: "^[a-f0-9-]{36}$" },
  agent: { type: "string", enum: ["codex", "agy"] },
  text: { type: "string", minLength: 1, maxLength: 3000 },
};
const tools = Object.entries(specs).map(
  ([name, [description, ...required]]) => ({
    name,
    description,
    inputSchema: {
      type: "object",
      properties: Object.fromEntries(required.map((k) => [k, fields[k]])),
      required,
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        tool: { type: "string", enum: [name] },
        json: { type: "string", description: "Resultado serializado en JSON" },
      },
      required: ["tool", "json"],
      additionalProperties: false,
    },
  }),
);
function dispatch(s, project, write, name, a = {}) {
  if (!s.get("project", project)) throw Error();
  const spec = tools.find((t) => t.name === name);
  if (
    !spec ||
    !a ||
    Array.isArray(a) ||
    typeof a !== "object" ||
    Object.keys(a).length !== spec.inputSchema.required.length
  )
    throw Error();
  for (const k of spec.inputSchema.required) {
    if (typeof a[k] !== "string" || !a[k].trim() || a[k].length > 3000)
      throw Error();
    if (
      k === "id" &&
      (!/^[a-f0-9-]{36}$/.test(a.id) || s.task(a.id).project !== project)
    )
      throw Error();
    if (k === "agent" && !fields.agent.enum.includes(a.agent)) throw Error();
  }
  const tasks = s
    .all("task")
    .filter((t) => t.project === project)
    .map(({ id, goal, agent, status, ref, result }) => ({
      id,
      goal,
      agent,
      status,
      ref,
      result,
    }));
  const agents = Object.keys(providers);
  switch (name) {
    case "get_quotas":
      return agents.map((agent) => {
        const p = s.get("provider", agent);
        return {
          agent,
          rows: p?.rows,
          at: p?.at,
          stale: s.rank().find((x) => x.agent === agent).stale,
        };
      });
    case "get_available_agents":
      return s
        .rank()
        .filter((x) => x.ready)
        .map((x) => x.agent);
    case "get_available_models":
      return agents.map((agent) => ({
        agent,
        models: s.get("provider", agent)?.models || [],
      }));
    case "get_project_context":
      return context(s, project);
    case "get_project_state":
      return tasks.map(({ result, ...x }) => x);
    case "get_pending_tasks":
      return tasks.filter((t) => t.status === "Pendiente");
    case "get_best_agent":
      return s.rank().find((x) => x.ready) || null;
    case "estimate_usage":
      return s.rank();
    case "get_task_status":
      return tasks.find((t) => t.id === a.id);
    case "get_agent_capabilities":
      return agents.map((agent) => ({
        agent,
        features: providers[agent].capabilities,
      }));
    default: {
      if (!write || s.all("request").filter((x) => !x.closed).length >= 50)
        throw Error();
      const key = randomUUID();
      s.set("request", key, {
        key,
        project,
        name,
        ...a,
        text: clean(a.text),
        at: Date.now(),
      });
      s.log(project, "Solicitud MCP", { note: name });
      return { key, status: "pending_approval" };
    }
  }
}
function outputSchema(name) {
  return {
    type: "object",
    properties: {
      tool: { type: "string", enum: [name] },
      json: { type: "string", description: "Resultado serializado en JSON" },
    },
    required: ["tool", "json"],
    additionalProperties: false,
  };
}
const globalSpecs = {
  get_quotas: {
    description:
      "Consulta ventanas y renovaciones de cuota de Codex y Antigravity (refresca automáticamente si faltan o están obsoletas).",
    properties: {},
    required: [],
  },
  refresh_quotas: {
    description:
      "Fuerza la actualización en vivo de las cuotas de Codex y Antigravity y devuelve el ranking actualizado.",
    properties: {},
    required: [],
  },
  get_available_agents: {
    description: "Lista proveedores con cuota utilizable.",
    properties: {},
    required: [],
  },
  get_available_models: {
    description: "Modelos anunciados por las CLI.",
    properties: {},
    required: [],
  },
  get_best_agent: {
    description: "Recomienda proveedor según historial y disponibilidad.",
    properties: {},
    required: [],
  },
  estimate_usage: {
    description: "Estimaciones de duración y cuota restante.",
    properties: {},
    required: [],
  },
  get_agent_capabilities: {
    description: "Describe las capacidades de cada adaptador.",
    properties: {},
    required: [],
  },
  list_projects: {
    description: "Lista los proyectos registrados en AgentBridge.",
    properties: {},
    required: [],
  },
  get_project_context: {
    description: "Lee la memoria compartida de un proyecto.",
    properties: { project: fields.id },
    required: ["project"],
  },
  get_project_state: {
    description: "Resume el estado de las tareas de un proyecto.",
    properties: { project: fields.id },
    required: ["project"],
  },
  get_pending_tasks: {
    description: "Devuelve tareas pendientes de un proyecto.",
    properties: { project: fields.id },
    required: ["project"],
  },
  get_task_status: {
    description: "Consulta una tarea de un proyecto.",
    properties: { project: fields.id, id: fields.id },
    required: ["project", "id"],
  },
};
const sendToCodexSpec = {
  name: "send_to_codex",
  description:
    "Envía un mensaje directo a Codex (sandbox solo lectura, sesión oficial ChatGPT) comprobando antes la cuota disponible y devuelve su respuesta.",
  inputSchema: {
    type: "object",
    properties: {
      message: { type: "string", minLength: 1, maxLength: 4000 },
      session: {
        type: "string",
        pattern: "^[a-zA-Z0-9][a-zA-Z0-9_-]{1,150}$",
      },
      model: {
        type: "string",
        pattern: "^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,150}$",
      },
      cwd: { type: "string", minLength: 1, maxLength: 500 },
    },
    required: ["message"],
    additionalProperties: false,
  },
  outputSchema: outputSchema("send_to_codex"),
};
function globalTools(allowCodex = false) {
  const list = Object.entries(globalSpecs).map(([name, def]) => ({
    name,
    description: def.description,
    inputSchema: {
      type: "object",
      properties: def.properties,
      required: def.required,
      additionalProperties: false,
    },
    outputSchema: outputSchema(name),
  }));
  if (allowCodex) list.push(sendToCodexSpec);
  return list;
}
async function ensureFresh(s, agentIds, force = false) {
  const ranks = s.rank();
  for (const id of agentIds) {
    const r = ranks.find((x) => x.agent === id);
    if (force || !r || r.stale) {
      const result = await probe(id);
      s.record(id, result);
    }
  }
}
function quotaSummary(s, agentIds = Object.keys(providers)) {
  const ranks = s.rank();
  return agentIds.map((agent) => {
    const p = s.get("provider", agent);
    const r = ranks.find((x) => x.agent === agent);
    return {
      agent,
      version: p?.version || null,
      rows: p?.rows || [],
      at: p?.at || null,
      error: p?.error || null,
      stale: r ? r.stale : true,
      ready: r ? r.ready : false,
      remaining: r ? r.remaining : -1,
    };
  });
}
async function dispatchGlobal(s, allowCodex, name, a = {}) {
  const list = globalTools(allowCodex);
  const spec = list.find((t) => t.name === name);
  if (!spec || !a || Array.isArray(a) || typeof a !== "object")
    throw Error("Herramienta o parámetros inválidos");
  const allowedKeys = Object.keys(spec.inputSchema.properties);
  for (const k of Object.keys(a))
    if (!allowedKeys.includes(k)) throw Error("Parámetro no permitido: " + k);
  for (const k of spec.inputSchema.required)
    if (typeof a[k] !== "string" || !a[k].trim())
      throw Error("Falta el parámetro obligatorio: " + k);
  const agents = Object.keys(providers);
  switch (name) {
    case "get_quotas":
      await ensureFresh(s, agents, false);
      return quotaSummary(s, agents);
    case "refresh_quotas":
      await ensureFresh(s, agents, true);
      return { quotas: quotaSummary(s, agents), rank: s.rank() };
    case "get_available_agents":
      await ensureFresh(s, agents, false);
      return s
        .rank()
        .filter((x) => x.ready)
        .map((x) => x.agent);
    case "get_available_models":
      return agents.map((agent) => ({
        agent,
        models: s.get("provider", agent)?.models || [],
      }));
    case "get_best_agent":
      await ensureFresh(s, agents, false);
      return s.rank().find((x) => x.ready) || null;
    case "estimate_usage":
      return s.rank();
    case "get_agent_capabilities":
      return agents.map((agent) => ({
        agent,
        features: providers[agent].capabilities,
      }));
    case "list_projects":
      return s.all("project").map(({ id, name: pname, root, branch, mcp }) => ({
        id,
        name: pname,
        root,
        branch,
        mcp: !!mcp,
      }));
    case "get_project_context":
      if (!/^[a-f0-9-]{36}$/.test(a.project) || !s.get("project", a.project))
        throw Error("Proyecto inválido");
      return context(s, a.project);
    case "get_project_state":
    case "get_pending_tasks":
    case "get_task_status": {
      if (!/^[a-f0-9-]{36}$/.test(a.project) || !s.get("project", a.project))
        throw Error("Proyecto inválido");
      const tasks = s
        .all("task")
        .filter((t) => t.project === a.project)
        .map(({ id, goal, agent, status, ref, result }) => ({
          id,
          goal,
          agent,
          status,
          ref,
          result,
        }));
      if (name === "get_project_state")
        return tasks.map(({ result, ...x }) => x);
      if (name === "get_pending_tasks")
        return tasks.filter((t) => t.status === "Pendiente");
      if (!/^[a-f0-9-]{36}$/.test(a.id)) throw Error("Tarea inválida");
      const task = tasks.find((t) => t.id === a.id);
      if (!task) throw Error("Tarea no encontrada");
      return task;
    }
    case "send_to_codex": {
      if (!allowCodex) throw Error("Envío directo a Codex deshabilitado");
      if (a.message.length > 4000)
        throw Error("El mensaje supera los 4000 caracteres");
      if (
        a.session !== undefined &&
        (typeof a.session !== "string" ||
          !/^[a-zA-Z0-9][a-zA-Z0-9_-]{1,150}$/.test(a.session))
      )
        throw Error("Sesión inválida");
      if (
        a.model !== undefined &&
        (typeof a.model !== "string" ||
          !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,150}$/.test(a.model))
      )
        throw Error("Modelo inválido");
      if (
        a.cwd !== undefined &&
        (typeof a.cwd !== "string" || !a.cwd.trim() || a.cwd.length > 500)
      )
        throw Error("Directorio inválido");
      await ensureFresh(s, ["codex"], false);
      const codexState = s.get("provider", "codex");
      const rankEntry = s.rank().find((x) => x.agent === "codex");
      const critical = s.settings().thresholds[3];
      if (
        !codexState ||
        codexState.error ||
        !rankEntry?.ready ||
        rankEntry.remaining < critical
      ) {
        const detail =
          codexState?.error ||
          (rankEntry
            ? `cuota restante ${rankEntry.remaining}% (umbral crítico ${critical}%)`
            : "sin datos de cuota");
        throw Error(
          `Codex no disponible o cuota por debajo del umbral crítico (${detail})`,
        );
      }
      const res = await askCodex({
        message: clean(a.message),
        session: a.session || "",
        model: a.model || "",
        cwd: a.cwd || "",
      });
      s.log("", "Mensaje Codex", {
        agent: "codex",
        session: res.session,
        model: a.model || "",
        tokens: res.usage,
        note: clean(a.message).slice(0, 200),
      });
      return {
        ok: true,
        reply: clean(res.reply),
        session: res.session,
        usage: res.usage,
        quotas: quotaSummary(s, ["codex"])[0],
      };
    }
    default:
      throw Error("Herramienta no disponible");
  }
}
function serve(s, project, write, options = {}) {
  const isGlobal = options.global === true;
  const allowCodex = options.allowCodex === true;
  let initialized = false;
  const send = (x) =>
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...x }) + "\n");
  require("node:readline")
    .createInterface({ input: process.stdin })
    .on("line", async (line) => {
      let id = null;
      try {
        if (line.length > 16384) throw Error();
        const m = JSON.parse(line);
        id = m.id;
        if (id === undefined) return;
        if (
          m.jsonrpc !== "2.0" ||
          !(typeof id === "string" || Number.isInteger(id))
        )
          throw Error();
        if (m.method === "initialize") {
          initialized = true;
          return send({
            id,
            result: {
              protocolVersion: [
                "2024-11-05",
                "2025-03-26",
                "2025-06-18",
                "2025-11-25",
              ].includes(m.params.protocolVersion)
                ? m.params.protocolVersion
                : "2025-11-25",
              serverInfo: { name: "agentbridge-mcp", version: "0.5.1" },
              capabilities: { tools: {} },
            },
          });
        }
        if (!initialized) throw Error();
        if (m.method === "ping") return send({ id, result: {} });
        if (m.method === "tools/list")
          return send({
            id,
            result: { tools: isGlobal ? globalTools(allowCodex) : tools },
          });
        if (m.method !== "tools/call")
          return send({
            id,
            error: { code: -32601, message: "Método desconocido" },
          });
        const tool = m.params.name;
        const payload = isGlobal
          ? await dispatchGlobal(s, allowCodex, tool, m.params.arguments)
          : dispatch(s, project, write, tool, m.params.arguments);
        const json = JSON.stringify(payload);
        send({
          id,
          result: {
            structuredContent: { tool, json },
            content: [{ type: "text", text: json }],
          },
        });
      } catch (err) {
        send({
          id,
          error: {
            code: -32602,
            message:
              (err?.message && clean(err.message).slice(0, 400)) ||
              "Solicitud inválida o no autorizada",
          },
        });
      }
    });
}
if (require.main === module) {
  const [dir, modeOrId, extra] = process.argv.slice(2);
  if (!dir || !modeOrId)
    throw Error("Indica directorio y UUID de proyecto o --global");
  const s = store(dir);
  if (modeOrId === "--global") {
    serve(s, null, false, {
      global: true,
      allowCodex: extra === "--allow-codex",
    });
  } else {
    if (!s.get("project", modeOrId)?.mcp)
      throw Error("Habilita MCP en Proyectos");
    serve(
      new Proxy(s, {
        get(target, key) {
          if (!target.get("project", modeOrId)?.mcp) throw Error();
          return target[key];
        },
      }),
      modeOrId,
      extra === "--propose",
    );
  }
}
module.exports = { dispatch, tools, globalTools, dispatchGlobal };
