const { DatabaseSync } = require("node:sqlite"),
  fs = require("node:fs"),
  path = require("node:path"),
  { randomUUID } = require("node:crypto");
const { cli, providers } = require("./providers.cjs");
const defaults = {
  minutes: 10,
  max: 2,
  timeout: 30,
  profile: "Equilibrado",
  mode: "Manual",
  thresholds: [60, 30, 15, 5],
  preferred: "codex",
  theme: "dark",
};
const clean = (x) =>
  String(x ?? "")
    .replace(
      /-----BEGIN [^-]+PRIVATE KEY-----[\s\S]*?(?:-----END [^-]+PRIVATE KEY-----|$)|\b(?:sk-|ghp_|github_pat_|AIza)[\w-]{12,}|(?:password|token|secret|api[_-]?key)\s*[:=]\s*\S+|Bearer\s+\S+/gi,
      "[oculto]",
    )
    .slice(0, 12000);
function store(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(dir, "bridge.sqlite"));
  db.exec("PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL;");
  if (db.prepare("pragma user_version").get().user_version === 0)
    db.exec(`BEGIN;
 CREATE TABLE records(kind TEXT,id TEXT,data TEXT,PRIMARY KEY(kind,id));
 CREATE TABLE history(seq INTEGER PRIMARY KEY,at INTEGER,project TEXT,kind TEXT,data TEXT);
 PRAGMA user_version=1; COMMIT;`);
  const get = (k, id) =>
    JSON.parse(
      db.prepare("select data from records where kind=? and id=?").get(k, id)
        ?.data || "null",
    );
  const all = (k) =>
    db
      .prepare("select data from records where kind=? order by rowid desc")
      .all(k)
      .map((x) => JSON.parse(x.data));
  const set = (k, id, x) => {
    db.prepare(
      "insert into records values(?,?,?) on conflict(kind,id) do update set data=excluded.data",
    ).run(k, id, JSON.stringify(x));
    return x;
  };
  db.exec(
    "CREATE INDEX IF NOT EXISTS history_time ON history(at); CREATE INDEX IF NOT EXISTS activity_only ON history(seq) WHERE kind != 'Cuota'",
  );
  const log = (project, kind, data) =>
    db
      .prepare("insert into history(at,project,kind,data) values(?,?,?,?)")
      .run(Date.now(), project, kind, JSON.stringify(data));
  const history = () =>
    db
      .prepare(
        "select * from history where kind != 'Cuota' order by seq desc limit 4",
      )
      .all()
      .map((x) => ({ ...x, data: JSON.parse(x.data) }));
  const settings = () => ({ ...defaults, ...get("config", "app") });
  function task(id) {
    const t = get("task", id);
    if (!t) throw Error("Tarea desconocida");
    return t;
  }
  function save(t, status = t.status, note = "") {
    t.status = status;
    t.updated = Date.now();
    set("task", t.id, t);
    log(t.project, status, {
      id: t.id,
      goal: t.goal.slice(0, 200),
      model: t.model,
      ref: t.ref,
      from: status === "Traspaso" ? t.transfer?.from : undefined,
      agent: t.agent,
      note: clean(note).slice(0, 400),
    });
    return t;
  }
  function create(x) {
    if (
      !get("project", x.project) ||
      !Object.hasOwn(providers, x.agent) ||
      !x.goal?.trim() ||
      x.goal.length > 4000
    )
      throw Error("Revisa el proyecto, objetivo y agente");
    if (x.model && !get("provider", x.agent)?.models?.includes(x.model))
      throw Error("Modelo desconocido");
    if (x.dep && task(x.dep).project !== x.project)
      throw Error("Dependencia inválida");
    if (x.dep) {
      let cursor = task(x.dep),
        depth = 1,
        reviews = x.type === "Revisión" ? 1 : 0;
      while (cursor) {
        if (cursor.type === "Revisión") reviews++;
        if (depth++ > 8 || reviews > 3)
          throw Error("Límite de dependencias o revisiones");
        cursor = cursor.dep ? task(cursor.dep) : null;
      }
    }
    return save(
      {
        id: randomUUID(),
        project: x.project,
        goal: clean(x.goal),
        criteria: clean(x.criteria),
        agent: x.agent,
        model: x.model || "",
        dep: x.dep || "",
        priority: Number(x.priority) || 2,
        complexity: Number(x.complexity) || 2,
        type: x.type || "Desarrollo",
        hops: 0,
        created: Date.now(),
        elapsed: 0,
      },
      "Pendiente",
    );
  }
  function record(id, x) {
    const prev = get("provider", id);
    if (x.error && x.error !== prev?.error)
      log("", "Conexión fallida", {
        agent: id,
        note: clean(x.error).slice(0, 200),
      });
    if (!x.error && prev?.error) log("", "Conexión recuperada", { agent: id });
    if (x.error)
      return set("provider", id, {
        ...prev,
        error: x.error,
        version: x.version,
        checked: x.at,
        failures: (prev?.failures || 0) + 1,
      });
    for (const r of x.rows) {
      const old =
        prev?.account === x.account &&
        prev?.rows?.find((y) => y.id === r.id && y.reset === r.reset);
      const hours = (x.at - prev?.at) / 36e5;
      if (old && hours < 1 / 60) {
        r.rate = old.rate;
        r.hours = old.hours;
      } else if (
        old &&
        old.remaining != null &&
        r.remaining != null &&
        hours > 0 &&
        old.remaining >= r.remaining
      ) {
        const rate = (old.remaining - r.remaining) / hours;
        r.rate = old.rate == null ? rate : old.rate * 0.65 + rate * 0.35;
        if (r.rate > 0) r.hours = r.remaining / r.rate;
      }
    }
    log("", "Cuota", { agent: id, rows: x.rows });
    return set("provider", id, { ...x, checked: x.at, failures: 0 });
  }
  function rank(input = {}) {
    const conf = settings(),
      history = all("task"),
      now = Date.now();
    return Object.keys(providers)
      .map((agent) => {
        const p = get("provider", agent),
          profile = conf.profile;
        const stale = !p || !!p.error || now - p.at > conf.minutes * 120000;
        const rows = p?.rows || [],
          remaining = rows.length
            ? Math.min(...rows.map((r) => r.remaining ?? -1))
            : -1;
        const past = history.filter(
          (t) =>
            t.agent === agent &&
            (!input.type || t.type === input.type) &&
            ["Completada", "Error"].includes(t.status),
        );
        const avg = past.length
          ? past.reduce((a, t) => a + t.elapsed / 60000, 0) / past.length
          : 5 * (input.complexity || 2);
        const probability =
          (1 + past.filter((t) => t.status === "Completada").length) /
          (2 + past.length);
        const projected = Math.min(
          remaining,
          ...rows.map((r) => r.remaining - ((r.rate || 0) * avg) / 60),
        );
        const ready =
          !stale &&
          projected >= conf.thresholds[(input.complexity || 2) >= 3 ? 2 : 3] &&
          rows.every((r) => !r.reset || r.reset > now);
        const model = p?.models?.find(
          (m) =>
            profile.startsWith("Priorizar ") &&
            m.toLowerCase().includes(profile.slice(10).toLowerCase()),
        );
        const boost =
          profile ===
            "Priorizar " + (agent === "agy" ? "Antigravity" : "Codex") ||
          model ||
          (profile === "Personalizado" && conf.preferred === agent);
        const soon = rows.some((r) => r.reset > now && r.reset - now < 36e5);
        const score =
          projected * (profile === "Máximo ahorro" ? 3 : 1) +
          probability * (profile === "Máxima inteligencia" ? 130 : 35) -
          avg * (profile === "Máxima velocidad" ? 5 : 0.3) +
          (boost ? 300 : 0) +
          (soon ? 4 : 0);
        return {
          agent,
          model,
          ready,
          stale,
          remaining,
          projected,
          avg,
          probability,
          samples: past.length,
          score,
        };
      })
      .sort((a, b) => Number(b.ready) - Number(a.ready) || b.score - a.score);
  }
  return {
    get,
    all,
    set,
    log,
    history,
    settings,
    task,
    save,
    create,
    record,
    rank,
    db,
    dir,
  };
}
const git = (cwd, ...args) =>
  cli(
    "git",
    [
      "-c",
      "core.hooksPath=" + (process.platform === "win32" ? "NUL" : "/dev/null"),
      "-c",
      "core.fsmonitor=false",
      ...args,
    ],
    cwd,
  );
async function inspect(dir) {
  const head = await git(dir, "rev-parse", "HEAD");
  return {
    head,
    branch: await git(dir, "branch", "--show-current"),
    changes: await git(dir, "status", "--short"),
    conflicts: await git(dir, "diff", "--name-only", "--diff-filter=U"),
  };
}
async function link(s, dir) {
  const root = fs.realpathSync(await git(dir, "rev-parse", "--show-toplevel"));
  if (root !== fs.realpathSync(dir))
    throw Error("Selecciona la raíz del repositorio");
  const old = s.all("project").find((p) => p.root === root);
  if (old) return old;
  const p = {
    id: randomUUID(),
    root,
    name: path.basename(root),
    ...(await inspect(root)),
  };
  const base = path.join(s.dir, "projects", p.id, ".agentbridge");
  for (const d of [
    "context",
    "tasks",
    "handoffs",
    "checkpoints",
    "reviews",
    "logs",
    "metrics",
  ])
    fs.mkdirSync(path.join(base, d), { recursive: true });
  fs.writeFileSync(
    path.join(base, "config.json"),
    JSON.stringify({ id: p.id, storage: "bridge.sqlite" }),
  );
  fs.writeFileSync(path.join(base, "project.json"), JSON.stringify(p));
  for (const n of ["ARCHITECTURE", "DECISIONS", "STATE", "REQUIREMENTS"])
    fs.writeFileSync(path.join(base, "context", n + ".md"), "");
  s.log(p.id, "Proyecto vinculado", { note: p.name });
  return s.set("project", p.id, p);
}
const memory = (s, id) => path.join(s.dir, "projects", id, ".agentbridge");
function context(s, id) {
  const lines = ["ARCHITECTURE", "REQUIREMENTS", "DECISIONS", "STATE"].flatMap(
    (n) =>
      fs
        .readFileSync(path.join(memory(s, id), "context", n + ".md"), "utf8")
        .slice(0, 3000)
        .split("\n"),
  );
  return clean([...new Set(lines.filter(Boolean))].join("\n")).slice(0, 6000);
}
async function worktree(s, t) {
  const p = s.get("project", t.project);
  if (!t.dir) {
    const dir = path.join(s.dir, "worktrees", t.id),
      branch = "bridge/" + t.id;
    const base =
      (t.dep && s.task(t.dep).ref) || (await git(p.root, "rev-parse", "HEAD"));
    await git(p.root, "worktree", "add", "-b", branch, dir, base);
    Object.assign(t, { dir, base, branch });
    s.save(t);
  }
  if (
    fs.realpathSync(t.dir) !==
      fs.realpathSync(await git(t.dir, "rev-parse", "--show-toplevel")) ||
    (await git(t.dir, "branch", "--show-current")) !== t.branch
  )
    throw Error("Verifica el worktree y la rama");
  return t.dir;
}
async function checkpoint(s, t, note = "", target = "") {
  if (t.dir) {
    await worktree(s, t);
    const info = await inspect(t.dir);
    if (info.conflicts) throw Error("Resuelve conflictos antes del checkpoint");
    // stash create leaves both the index and working directory intact.
    const oid = await git(
      t.dir,
      "-c",
      "user.name=AgentBridge",
      "-c",
      "user.email=local@invalid",
      "stash",
      "create",
      "AgentBridge",
    );
    t.ref = oid || info.head;
    await git(
      t.dir,
      "update-ref",
      "refs/agentbridge/" + t.id + "/" + Date.now(),
      t.ref,
    );
    t.changes = clean(info.changes);
  }
  t.note = clean(note || t.note);
  const stamp = Date.now();
  const report = {
    id: t.id,
    from: t.agent,
    to: target || t.agent,
    goal: t.goal,
    status: t.status,
    completed: t.result,
    pending: t.note || "Revisar el estado y completar el objetivo",
    files: t.changes,
    ref: t.ref,
    branch: t.branch,
    decisions: context(s, t.project),
    error: t.error,
    tests: t.criteria,
    reason: target ? "Traspaso solicitado o límite de cuota" : "Checkpoint",
  };
  fs.writeFileSync(
    path.join(
      memory(s, t.project),
      target ? "handoffs" : "checkpoints",
      t.id + "-" + stamp + ".json",
    ),
    JSON.stringify(report, null, 2),
  );
  t.checkpoint = stamp;
  if (target) {
    if (t.hops >= 3 || target === t.agent || !Object.hasOwn(providers, target))
      throw Error("Traspaso inválido o máximo alcanzado");
    t.hops++;
    t.transfer = report;
    t.agent = target;
    t.model = "";
    t.session = "";
    t.reply = "";
    t.useBridge = false;
    t.sessions = {};
    t.approved = false;
  }
  return s.save(
    t,
    target ? "Traspaso" : t.status,
    target ? "Destino " + target : "Checkpoint guardado",
  );
}
module.exports = {
  store,
  defaults,
  inspect,
  git,
  link,
  memory,
  context,
  worktree,
  checkpoint,
  clean,
};
