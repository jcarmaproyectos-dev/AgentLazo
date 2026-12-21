const { _electron: electron } = require("playwright"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-e2e-"));
const repo = path.join(temp, "Repo");
fs.mkdirSync(repo);
fs.mkdirSync(path.join(temp,".codex"));
const git = (...args) =>
  require("node:child_process").execFileSync("git", args, { cwd: repo });
git("init", "-b", "test");
git(
  "-c",
  "user.name=Test",
  "-c",
  "user.email=test@example.com",
  "commit",
  "--allow-empty",
  "-m",
  "Initial",
);
let app;
async function start() {
  app = await electron.launch({
    executablePath: process.env.BRIDGE_TEST_BINARY,
    args: [
      ...(process.env.CI ? ["--no-sandbox"] : []),
      ...(process.env.BRIDGE_TEST_BINARY ? [] : ["."]),
      "--user-data-dir=" + path.join(temp, "data"),
    ],
    env: { ...process.env, HOME: temp, XDG_CONFIG_HOME:path.join(temp,"config"), CODEX_HOME: path.join(temp, ".codex") },
    timeout: 15000,
  });
  const p = await app.firstWindow();
  p.on("pageerror", console.error);
  p.setDefaultTimeout(5000);
  await p.getByText("Resumen de actividad").waitFor();
  return p;
}
async function test() {
  let p = await start();
  const click = (label) =>
    p.getByRole("button", { name: label, exact: true }).first().click();
  await app.evaluate(
    ({ dialog }, dir) =>
      (dialog.showOpenDialog = async () => ({
        filePaths: [dir],
        canceled: false,
      })),
    repo,
  );
  await click("2 · Proyecto y conexión MCP")
  await click("Crear equipo local")
  await p.getByText("Conexión compartida",{exact:true}).waitFor()
  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1})})
  await click("Conectar Codex y Antigravity")
  await p.getByText("Codex · Registro verificado",{exact:true}).waitFor({timeout:40000})
  await p.getByText("Antigravity · Registro verificado",{exact:true}).waitFor()
  await p.screenshot({path:path.join(temp,"connected.png")})
  console.log(temp)
  await click("Revocar acceso MCP")
  await p.getByText("Autorizar MCP",{exact:true}).waitFor()
  console.log("E2E OK");
}
test()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => app?.close());
