const { spawn, execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { env, cli, resolveCommand } = require("./providers.cjs");
const { git, link } = require("./store.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const clients = ["codex", "agy"];
const links = {
  codex: "https://developers.openai.com/codex/cli/",
  agy: "https://antigravity.google/docs/install?tab=cli",
  git: "https://git-scm.com/downloads",
  ollama: "https://ollama.com/download",
  claude: "https://code.claude.com/docs/en/setup",
  firebase: "https://firebase.google.com/docs/cli",
  "google-workspace": "https://github.com/googleworkspace/cli#authentication",
  supabase: "https://supabase.com/docs/reference/cli/introduction",
  cloudflare: "https://developers.cloudflare.com/agents/model-context-protocol/cloudflare/servers-for-cloudflare/",
  huggingface: "https://huggingface.co/docs/hub/security-tokens",
  figma: "https://developers.figma.com/docs/figma-mcp-server/remote-server-installation/",
  stripe: "https://docs.stripe.com/keys",
  vercel: "https://vercel.com/docs/cli/login",
};
async function initialize(s, parent) {
  const root = await fs.promises.mkdtemp(path.join(parent, "Equipo-"));
  await git(root, "init", "-b", "main");
  const rules =
    "Lee ESTADO.md antes de trabajar. Solo trabaja en tareas autorizadas. No uses subagentes ni publiques cambios. Mantén un editor por carpeta. Consulta get_project_context y get_pending_tasks si AgentBridge está disponible.";
  for (const file of ["AGENTS.md", "GEMINI.md"])
    fs.writeFileSync(path.join(root, file), rules + "\n", { flag: "wx" });
  fs.writeFileSync(
    path.join(root, "ESTADO.md"),
    "# Estado del equipo\nAnota decisiones, pruebas y próximos pasos.\n",
    { flag: "wx" },
  );
  await git(root, "add", "AGENTS.md", "GEMINI.md", "ESTADO.md");
  await git(
    root,
    "-c",
    "user.name=AgentBridge",
    "-c",
    "user.email=local@invalid",
    "-c",
    "commit.gpgSign=false",
    "commit",
    "-m",
    "Iniciar espacio compartido",
  );
  return link(s, root);
}
async function login(id) {
  if (!clients.includes(id)) throw Error("Proveedor desconocido");
  try {
    const resolved = resolveCommand(id, ["login"], env);
    await promisify(execFile)(resolved.file, resolved.args, {
      env: resolved.env,
      cwd: os.homedir(),
      windowsHide: true,
      timeout: 180000,
      maxBuffer: 1024 * 1024,
    });
  } catch {
    throw Error(
      "No se completó el inicio de sesión. Prueba en Terminal o PowerShell con " +
        id +
        " login",
    );
  }
}
async function verify(exe, args) {
  const messages = [
    {
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        clientInfo: { name: "bridge-check", version: "0.2" },
        capabilities: {},
      },
    },
    { method: "notifications/initialized" },
    {
      id: 2,
      method: "tools/call",
      params: { name: "get_pending_tasks", arguments: {} },
    },
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, {
      env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
    });
    let out = "";
    const timer = setTimeout(() => child.kill(), 10000);
    function fail() {
      clearTimeout(timer);
      reject(
        Error(
          "No se pudo leer MCP. Revisa la instalación y los permisos del proyecto.",
        ),
      );
    }
    child.on("error", fail);
    child.stdin.on("error", () => {});
    child.stdout.setEncoding("utf8").on("data", (d) => {
      out += d;
      if (out.length > 4000000) child.kill();
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        if (
          code === 0 &&
          out
            .trim()
            .split("\n")
            .map((l) => JSON.parse(l))
            .some(
              (x) =>
                x.id === 2 &&
                x.result?.structuredContent?.tool === "get_pending_tasks",
            )
        )
          return resolve();
      } catch {}
      fail();
    });
    child.stdin.end(
      messages.map((m) => JSON.stringify({ ...m, jsonrpc: "2.0" })).join("\n") +
        "\n",
    );
  });
}
async function connect(s, p, exe, server) {
  const name = "agentbridge-" + p.id.slice(0, 8),
    args = [server, s.dir, p.id];
  await verify(exe, args);
  const registered = [];
  for (const id of clients) {
    try {
      await cli(id, [
        "mcp",
        "add",
        "--env",
        "ELECTRON_RUN_AS_NODE=1",
        name,
        "--",
        exe,
        ...args,
      ]);
      const list = await cli(id, ["mcp", "list"]);
      if (list.includes(name)) registered.push(id);
    } catch {}
  }
  const result = { name, registered, at: Date.now() };
  s.set("connection", p.id, result);
  s.log(p.id, "Registro MCP", {
    note: name + " · " + (registered.join(", ") || "Sin confirmar"),
  });
  return result;
}
module.exports = { connect, login, initialize, links, verify };
