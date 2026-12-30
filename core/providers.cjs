const { spawn, execFile, execFileSync } = require("node:child_process"),
  { promisify } = require("node:util"),
  { homedir } = require("node:os"),
  fs = require("node:fs"),
  path = require("node:path");
const {isCliConfig,parseCodexModelCatalog,parseAgyModelCatalog}=require('./cli-profile-settings.cjs');
const env = Object.fromEntries(
  Object.entries(process.env).filter(([k]) =>
    /^(HOME|USER|USERPROFILE|APPDATA|LOCALAPPDATA|SYSTEMROOT|TEMP|TMPDIR|TMP|LANG|PATH|XDG_CONFIG_HOME|CODEX_HOME|SHELL|LOGNAME)$/i.test(
      k,
    ),
  ),
);
const key = Object.keys(env).find((k) => /^path$/i.test(k)) || "PATH";
env[key] = [
  env[key],
  ...(process.platform === "win32"
    ? [
        path.join(
          process.env.LOCALAPPDATA || path.join(homedir(), "AppData", "Local"),
          "Programs",
          "OpenAI",
          "Codex",
          "bin",
        ),
        path.join(
          process.env.LOCALAPPDATA || path.join(homedir(), "AppData", "Local"),
          "agy",
          "bin",
        ),
        path.join(
          process.env.APPDATA || path.join(homedir(), "AppData", "Roaming"),
          "npm",
        ),
        path.join(process.env.ProgramFiles || "C:/Program Files", "nodejs"),
        path.join(process.env.ProgramFiles || "C:/Program Files", "Git", "cmd"),
      ]
    : [path.join(homedir(), "Applications/Codex.app/Contents/Resources")]),
  "/opt/homebrew/bin",
  "/usr/local/bin",
  path.join(homedir(), ".local/bin"),
  path.join(homedir(), ".npm-global/bin"),
  "/Applications/Codex.app/Contents/Resources",
]
  .filter(Boolean)
  .join(path.delimiter);
env.AGY_CLI_DISABLE_AUTO_UPDATE = "true";
function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}
function sanitizeCliError(raw) {
  const redacted = String(raw ?? "")
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")
    .replace(
      /-----BEGIN [^-]+PRIVATE KEY-----[\s\S]*?(?:-----END [^-]+PRIVATE KEY-----|$)|\b(?:sk-|ghp_|github_pat_|AIza)[\w-]{12,}|(?:password|token|secret|api[_-]?key)\s*[:=]\s*\S+|Bearer\s+\S+/gi,
      "[oculto]",
    );
  const lines = redacted
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(
      (l) =>
        l &&
        !/^WARNING:\s*(?:failed to clean up stale arg0|proceeding, even though we could not create PATH aliases)/i.test(
          l,
        ),
    );
  if (!lines.length) return "";
  const match = [...lines]
    .reverse()
    .find((l) =>
      /\b(?:error|failed|conflict|not found|denied|invalid|unknown)\b/i.test(l),
    );
  return (match || lines[lines.length - 1]).slice(0, 240);
}
function formatCodexError(err, code) {
  const text = String(err ?? "").replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
  if (/rate.limit|quota.exceeded|usage.limit|resource_exhausted/i.test(text))
    return "Límite de cuota alcanzado en Codex. Espera a la renovación.";
  if (/sign in|unauthenticated|login required/i.test(text))
    return "Sesión de Codex no disponible. Ejecuta codex login.";
  if (/already has an active writer|thread-store conflict/i.test(text))
    return "La sesión de Codex está abierta actualmente en otra ventana (escritor activo). Cambia de chat o cierra esa conversación en Codex Desktop y vuelve a intentarlo.";
  if (/no rollout found|thread.*not found/i.test(text))
    return "No se encontró la sesión de Codex indicada en este equipo.";
  if (/unknown flag|unknown option/i.test(text))
    return "Opción de CLI incompatible. Actualiza la CLI de Codex.";
  const detail = sanitizeCliError(text);
  return (
    "Codex no completó la respuesta · " +
    (detail ||
      (code != null && code !== 0
        ? `código ${code} · comprueba versión, permisos y sesión en la CLI`
        : "comprueba versión, permisos y sesión en la CLI"))
  );
}
let cachedStoreCodex;
function findWindowsStoreCodex() {
  if (cachedStoreCodex !== undefined) return cachedStoreCodex;
  cachedStoreCodex = null;
  if (process.platform !== "win32") return null;
  try {
    const out = execFileSync(
      "reg",
      [
        "query",
        "HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages",
        "/f",
        "OpenAI.Codex_",
        "/k",
      ],
      { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] },
    );
    const keys = out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^HKEY_CURRENT_USER\\.*\\OpenAI\.Codex_/i.test(l));
    for (const regKey of keys) {
      try {
        const val = execFileSync(
          "reg",
          ["query", regKey, "/v", "PackageRootFolder"],
          {
            encoding: "utf8",
            windowsHide: true,
            stdio: ["ignore", "pipe", "ignore"],
          },
        );
        const m = val.match(/PackageRootFolder\s+REG_\w+\s+(.+)/i);
        if (!m) continue;
        const candidate = path.join(
          m[1].trim(),
          "app",
          "resources",
          "codex.exe",
        );
        if (isFile(candidate)) {
          cachedStoreCodex = candidate;
          return candidate;
        }
      } catch {}
    }
  } catch {}
  return null;
}
function findNative(name, dirs) {
  for (const dir of dirs)
    for (const ext of [".exe", ".com"]) {
      const candidate = path.join(dir, name + ext);
      if (isFile(candidate)) return candidate;
    }
  return null;
}
function resolveCommand(cmd, args = [], targetEnv = env) {
  if (process.platform !== "win32" || typeof cmd !== "string" || !cmd)
    return { file: cmd, args, env: targetEnv };
  if ((/[\\/]/.test(cmd) || /\.(?:exe|com)$/i.test(cmd)) && isFile(cmd))
    return { file: cmd, args, env: targetEnv };
  const pathKeys = Object.keys(targetEnv)
    .filter((k) => /^path$/i.test(k))
    .sort((a, b) => (a === "PATH" ? -1 : b === "PATH" ? 1 : 0));
  const dirs = [
    ...new Set(
      pathKeys
        .flatMap((k) => String(targetEnv[k] || "").split(path.delimiter))
        .map((d) => d.trim().replace(/^"(.*)"$/, "$1"))
        .filter(Boolean),
    ),
  ];
  for (const dir of dirs) {
    for (const ext of [".exe", ".com"]) {
      const candidate = path.join(dir, cmd + ext);
      if (isFile(candidate)) return { file: candidate, args, env: targetEnv };
    }
    const shim = path.join(dir, cmd + ".cmd");
    if (isFile(shim)) {
      let body = "";
      try {
        body = fs.readFileSync(shim, "utf8");
      } catch {
        continue;
      }
      const jsMatch = body.match(
        /["']?(?:%dp0%|%~dp0)[\\/]*([^"'\r\n]+?\.(?:[cm]?js))["']?/i,
      );
      if (jsMatch) {
        const scriptPath = path.resolve(dir, jsMatch[1]);
        if (isFile(scriptPath)) {
          if (cmd.toLowerCase() === "codex") {
            const pkgRoot = path.resolve(path.dirname(scriptPath), "..");
            const arch = process.arch === "arm64" ? "arm64" : "x64";
            const triple =
              arch === "arm64"
                ? "aarch64-pc-windows-msvc"
                : "x86_64-pc-windows-msvc";
            const platPkg = path.join("@openai", "codex-win32-" + arch);
            for (const nativeExe of [
              path.join(
                pkgRoot,
                "node_modules",
                platPkg,
                "vendor",
                triple,
                "bin",
                "codex.exe",
              ),
              path.join(pkgRoot, "vendor", triple, "bin", "codex.exe"),
              path.join(
                path.dirname(pkgRoot),
                "codex-win32-" + arch,
                "vendor",
                triple,
                "bin",
                "codex.exe",
              ),
            ])
              if (isFile(nativeExe))
                return {
                  file: nativeExe,
                  args,
                  env: {
                    ...targetEnv,
                    CODEX_MANAGED_BY_NPM: "1",
                    CODEX_MANAGED_PACKAGE_ROOT: pkgRoot,
                  },
                };
          }
          const localNode = path.join(dir, "node.exe");
          const nodeExe = isFile(localNode)
            ? localNode
            : findNative("node", dirs);
          if (nodeExe)
            return {
              file: nodeExe,
              args: [scriptPath, ...args],
              env: targetEnv,
            };
          return {
            file: process.execPath,
            args: [scriptPath, ...args],
            env: { ...targetEnv, ELECTRON_RUN_AS_NODE: "1" },
          };
        }
      }
      const exeMatch = body.match(
        /["']?(?:%dp0%|%~dp0)[\\/]*([^"'\r\n]+?\.exe)["']?/i,
      );
      if (exeMatch) {
        const exePath = path.resolve(dir, exeMatch[1]);
        if (isFile(exePath)) return { file: exePath, args, env: targetEnv };
      }
    }
  }
  if (cmd.toLowerCase() === "codex" && targetEnv === env) {
    const storeExe = findWindowsStoreCodex();
    if (storeExe) return { file: storeExe, args, env: targetEnv };
  }
  return { file: cmd, args, env: targetEnv };
}
async function cli(cmd, args, cwd = homedir()) {
  const resolved = resolveCommand(cmd, args, env);
  return (
    await promisify(execFile)(resolved.file, resolved.args, {
      env: resolved.env,
      cwd,
      timeout: 20000,
      maxBuffer: 2 ** 20,
      windowsHide: true,
    })
  ).stdout.trim();
}
const percent = (x) => (Number.isFinite(x) && x >= 0 && x <= 100 ? x : null);
function codexLimits(data) {
  let map = data.rateLimitsByLimitId;
  if (!map || !Object.keys(map).length)
    map = data.rateLimits
      ? { [data.rateLimits.limitId || "codex"]: data.rateLimits }
      : {};
  return Object.entries(map).flatMap(([id, g]) =>
    ["primary", "secondary"]
      .filter((k) => g[k])
      .map((k) => {
        const w = g[k],
          m = w.windowDurationMins;
        return {
          id: id + "/" + k,
          group: String(g.limitName || id),
          window:
            m === 10080
              ? "Semanal"
              : m
                ? m % 60
                  ? m + " min"
                  : m / 60 + " h"
                : k,
          remaining:
            percent(w.usedPercent) == null ? null : 100 - w.usedPercent,
          reset: w.resetsAt ? 1000 * w.resetsAt : null,
        };
      }),
  );
}
function agyLimits(report) {
  if (report.status && report.status !== "SUCCESS")
    throw Error("Informe no disponible");
  const groups = (
    report.command?.name === "usage" ? report.command.data : report
  )?.groups;
  const rows = new Map();
  for (const g of groups || [])
    for (const b of g.buckets || []) {
      const id = b.id || g.name + "/" + (b.window || b.name),
        f = b.remaining_fraction ?? b.remainingFraction;
      if (typeof id !== "string" || typeof g.name !== "string") continue;
      rows.set(id, {
        id,
        group: g.name,
        window: String(b.window || b.name || id),
        remaining:
          b.disabled || !Number.isFinite(f)
            ? null
            : percent(Math.round(f * 10000) / 100),
        reset: Date.parse(b.reset_time || b.resetTime) || null,
      });
    }
  return [...rows.values()];
}
function rpc() {
  const resolved = resolveCommand(
    "codex",
    ["--disable", "plugins", "--disable", "hooks", "app-server"],
    env,
  );
  const child = spawn(resolved.file, resolved.args, {
    env: resolved.env,
    cwd: homedir(),
    stdio: ["pipe", "pipe", "ignore"],
    windowsHide: true,
  });
  let seq = 0,
    buf = "",
    dead = false;
  const pending = new Map();
  function end() {
    if (dead) return;
    dead = true;
    for (const p of pending.values())
      p.reject(Error("App Server desconectado"));
    pending.clear();
    try {
      child.stdin.end();
    } catch {}
    try {
      child.kill();
    } catch {}
  }
  child.on("error", end);
  child.on("close", end);
  child.stdin.on("error", end);
  child.stdout.setEncoding("utf8").on("data", (chunk) => {
    buf += chunk;
    if (buf.length > 4e6) return end();
    let lines = buf.split("\n");
    buf = lines.pop();
    for (const l of lines) {
      if (!l.trim()) continue;
      try {
        const r = JSON.parse(l),
          p = pending.get(r.id);
        if (!p || r.method) continue;
        pending.delete(r.id);
        r.error
          ? p.reject(
              Error(
                (r.error.code === -32601
                  ? "Método no disponible · "
                  : "Consulta rechazada · ") + p.method,
              ),
            )
          : p.resolve(r.result);
      } catch {
        end();
      }
    }
  });
  function call(method, params) {
    if (dead) return Promise.reject(Error("App Server no disponible"));
    const id = ++seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject, method });
      child.stdin.write(JSON.stringify({ id, method, params }) + "\n");
    });
  }
  const timer = setTimeout(end, 30000);
  return {
    call,
    async init() {
      await call("initialize", {
        clientInfo: {
          name: "agentbridge",
          title: "AgentBridge",
          version: "0.1.0",
        },
      });
      child.stdin.write('{"method":"initialized"}\n');
    },
    close() {
      clearTimeout(timer);
      end();
    },
  };
}
async function codex() {
  const c = rpc();
  try {
    await c.init();
    const { account } = await c.call("account/read", { refreshToken: false });
    if (account?.type !== "chatgpt")
      throw Error("Requiere sesión ChatGPT · codex login");
    const rows = codexLimits(await c.call("account/rateLimits/read"));
    let catalogRows = [],
      cursor,
      complete=false;
    const seenCursors=new Set();
    for(let pageNo=0;pageNo<5;pageNo++){
      const page = await c
        .call("model/list", { cursor, limit: 100 })
        .catch(() => ({}));
      if(!Array.isArray(page?.data)||page.data.length>100||catalogRows.length+page.data.length>500)break;
      catalogRows.push(...page.data);cursor=page.nextCursor;
      if(cursor===undefined||cursor===null||cursor===''){complete=true;break;}
      if(typeof cursor!=='string'||cursor.length>4096||seenCursors.has(cursor))break;
      seenCursors.add(cursor);
    }
    const catalog=parseCodexModelCatalog(catalogRows);
    return {
      rows,
      models:catalog.models,
      modelEfforts:complete?catalog.modelEfforts:[],
      account:
        [account.email, account.planType].filter(Boolean).join(" · ") ||
        "ChatGPT",
    };
  } finally {
    c.close();
  }
}
async function agy() {
  const rows = agyLimits(
    JSON.parse(
      await cli("agy", ["usage", "--json"]).catch(() => {
        throw Error("Comprueba agy login y la conexión");
      }),
    ),
  );
  const list = await cli("agy", ["models"]).catch(() => "");
  return { rows, ...parseAgyModelCatalog(list), account: "Google · identidad no expuesta" };
}
const providers = {
  codex: {
    read: codex,
    capabilities: [
      "App Server",
      "exec JSONL",
      "Reanudación",
      "Workspace write",
    ],
  },
  agy: {
    read: agy,
    capabilities: [
      "Usage JSON",
      "Modo plan",
      "Reanudación",
      "Sandbox de terminal",
    ],
  },
};
async function probe(id) {
  let version;
  const at = Date.now();
  if(!Object.hasOwn(providers,id))return {at,error:'Proveedor no compatible'};
  try {
    version = (await cli(id, ["--version"])).slice(0, 80);
    if (id === "agy") {
      const [major, minor, patch] =
        version
          .match(/\d+\.\d+\.\d+/)?.[0]
          .split(".")
          .map(Number) || [];
      if (!(
        major > 1 ||
        (major === 1 && (minor > 5 || (minor === 5 && patch >= 22)))
      ))
        throw Error("Se requiere agy ≥ 1.5.22");
    }
    const result = await providers[id].read();
    result.models = [
      ...new Set(
        result.models.filter(
          (m) =>
            typeof m === "string" &&
            /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,150}$/.test(m),
        ),
      ),
    ];
    if (!result.rows.length) throw Error("Sin ventanas reconocibles");
    return { ...result, version, at };
  } catch (e) {
    return {
      at,
      version,
      error: !version
        ? e.code === "ENOENT"
          ? "CLI no encontrada"
          : "CLI sin respuesta"
        : e instanceof SyntaxError
          ? "JSON incompatible"
          : e.message,
    };
  }
}
function command(t, prompt, bridge = null) {
  if(t?.agent!=='codex'&&t?.agent!=='agy')throw Error('Proveedor no compatible');
  let explicit;
  if(Object.hasOwn(t,'groupCliConfig')){
    if(!t.groupOrigin||t.groupOrigin.engine!==t.agent||t.groupOrigin.model!==t.model||bridge!==null||!!t.session||!isCliConfig(t.groupCliConfig,t.agent,t.model))throw Error('Configuración de equipo CLI no válida');
    explicit=t.groupCliConfig;
  }
  if (t.session && !/^[a-zA-Z0-9][a-zA-Z0-9_-]{1,150}$/.test(t.session))
    throw Error("Sesión inválida");
  const model = t.model ? ["--model", t.model] : [];
  if (t.agent === "codex")
    return {
      args: [
        "exec",
        "--ignore-user-config",
        ...(bridge
          ? [
              "-c",
              "mcp_servers.agentbridge.command=" +
                JSON.stringify(process.execPath),
              "-c",
              "mcp_servers.agentbridge.args=" + JSON.stringify(bridge),
              "-c",
              'mcp_servers.agentbridge.env.ELECTRON_RUN_AS_NODE="1"',
              "-c",
              'mcp_servers.agentbridge.enabled_tools=["get_project_context","get_project_state","get_pending_tasks","get_task_status","get_quotas","get_available_agents","get_available_models","get_agent_capabilities","get_best_agent","estimate_usage"]',
            ]
          : []),
        "--disable",
        "plugins",
        "--disable",
        "hooks",
        "--disable",
        "multi_agent",
        "-c",
        'model_provider="openai"',
        "-c",
        'forced_login_method="chatgpt"',
        "--sandbox",
        "workspace-write",
        "--json",
        ...model,
        ...(explicit?["-c",'model_reasoning_effort='+JSON.stringify(explicit.effort)]:[]),
        ...(t.session ? ["resume", t.session] : []),
        "-",
      ],
      input: prompt,
    };
  return {
    args: [
      "--no-server",
      "--settings",
      '{"useG1Credits":false}',
      "--mode",
      "plan",
      "--sandbox",
      "--disable-slash-commands",
      "--output-format",
      "stream-json",
      ...model,
      ...(t.session ? ["--conversation", t.session] : []),
      "-p",
      prompt,
    ],
  };
}
function askCodex({ message, session = "", model = "", cwd = "" }) {
  return new Promise((resolve, reject) => {
    if (
      typeof message !== "string" ||
      !message.trim() ||
      message.trim().length > 4000
    )
      return reject(
        Error("El mensaje debe ser texto entre 1 y 4000 caracteres"),
      );
    if (session && !/^[a-zA-Z0-9][a-zA-Z0-9_-]{1,150}$/.test(session))
      return reject(Error("Sesión inválida"));
    if (model && !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,150}$/.test(model))
      return reject(Error("Modelo inválido"));
    let workDir = require("node:os").tmpdir();
    if (cwd) {
      try {
        if (!fs.statSync(cwd).isDirectory()) throw Error();
        workDir = cwd;
      } catch {
        return reject(Error("Directorio de trabajo inválido"));
      }
    }
    const args = [
      "exec",
      "--ignore-user-config",
      "--disable",
      "plugins",
      "--disable",
      "hooks",
      "--disable",
      "multi_agent",
      "-c",
      'model_provider="openai"',
      "-c",
      'forced_login_method="chatgpt"',
      "--sandbox",
      "read-only",
      "--skip-git-repo-check",
      "--json",
      ...(model ? ["--model", model] : []),
      ...(session ? ["resume", session] : []),
      "-",
    ];
    const resolved = resolveCommand("codex", args, env);
    const child = spawn(resolved.file, resolved.args, {
      env: resolved.env,
      cwd: workDir,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let buf = "",
      err = "",
      reply = "",
      threadId = "",
      usage = null,
      done = false,
      failed = false,
      settled = false;
    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(val);
    };
    const timer = setTimeout(() => {
      if (child.pid) {
        if (process.platform === "win32")
          spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
            windowsHide: true,
          }).on("error", () => {
            try {
              child.kill();
            } catch {}
          });
        else
          try {
            child.kill();
          } catch {}
      }
      finish(reject, Error("Tiempo agotado esperando respuesta de Codex"));
    }, 120000);
    child.stdin.on("error", () => {});
    child.stdin.end(message);
    child.stderr
      .setEncoding("utf8")
      .on("data", (d) => (err = (err + d).slice(-2000)));
    child.stdout.setEncoding("utf8").on("data", (d) => {
      buf += d;
      if (buf.length > 4e6) {
        try {
          child.kill();
        } catch {}
        return finish(reject, Error("Salida excesiva de Codex"));
      }
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const e = JSON.parse(line);
          if (typeof e.thread_id === "string") threadId = e.thread_id;
          if (
            e.item?.type === "agent_message" &&
            typeof e.item.text === "string"
          )
            reply = e.item.text;
          if (e.type === "turn.completed") {
            done = true;
            usage = e.usage || null;
          }
          if (e.type === "turn.failed") {
            failed = true;
            err += e.error?.message || "";
          }
        } catch {}
      }
    });
    child.on("error", (e) => {
      finish(
        reject,
        Error(
          e.code === "ENOENT"
            ? "CLI de Codex no encontrada"
            : "No se pudo iniciar Codex",
        ),
      );
    });
    child.on("close", (code) => {
      if (buf.trim()) {
        try {
          const e = JSON.parse(buf);
          if (typeof e.thread_id === "string") threadId = e.thread_id;
          if (
            e.item?.type === "agent_message" &&
            typeof e.item.text === "string"
          )
            reply = e.item.text;
          if (e.type === "turn.completed") {
            done = true;
            usage = e.usage || null;
          }
          if (e.type === "turn.failed") {
            failed = true;
            err += e.error?.message || "";
          }
        } catch {}
      }
      if (failed || code !== 0 || !done)
        return finish(reject, Error(formatCodexError(err, code)));
      if (!reply.trim())
        return finish(reject, Error("Codex terminó sin devolver un mensaje."));
      finish(resolve, {
        reply: reply.trim(),
        session: threadId || session || "",
        usage,
      });
    });
  });
}
module.exports = {
  providers,
  probe,
  cli,
  env,
  command,
  resolveCommand,
  askCodex,
  codexLimits,
  agyLimits,
  rpc,
  sanitizeCliError,
  formatCodexError,
};
