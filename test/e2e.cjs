const { _electron: electron } = require("playwright"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-e2e-"));
const repo = path.join(temp, "Repo");
fs.mkdirSync(repo);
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
    env: { ...process.env, HOME: temp, CODEX_HOME: path.join(temp, ".codex") },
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
  await p.screenshot({ path: path.join(temp, "panel.png") });
  console.log(temp);
  await click("Vincular proyecto");
  await p.getByText(repo, { exact: true }).waitFor();
  await click("Nueva tarea");
  await p.locator("[name=goal]").fill("Revisar el módulo de pagos");
  await click("Crear tarea");
  await p.getByText("Revisar el módulo de pagos").first().click();
  await p.locator("summary").filter({hasText:"Detalles, checkpoints"}).click()
  await click("Guardar checkpoint");
  await p.getByText(/Checkpoint ·/).waitFor();
  await click("Transferir a Antigravity");
  await p.getByText(/Antigravity · Traspaso/).waitFor();
  await click("Cerrar");
  await click("Tema claro");
  await p.locator(".light").waitFor();
  for (const page of ["Historial", "Analíticas", "Agentes", "Ajustes"])
    await click(page);
  await app.close();
  p = await start();
  await p.locator("aside").getByText("Tareas").click();
  await p.getByText("Traspaso", { exact: true }).waitFor();
  console.log("E2E OK");
}
test()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => app?.close());
