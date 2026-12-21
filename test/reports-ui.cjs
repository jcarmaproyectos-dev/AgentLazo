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
  const s = require("../core/store.cjs").store(path.join(temp, "data"));
  const project = { name: "Proyecto de prueba", id: "demo", root: repo };
  s.set("project", "demo", project);
  const task = s.create({
    goal: "Revisar el módulo de pagos",
    agent: "codex",
    project: "demo",
  });
  const stmt = s.db.prepare(
    "insert into history(at,project,kind,data) values(?,?,?,?)",
  );
  const now = Date.now();
  for (let i = 0; i < 550; i++) {
    for (const agent of ["codex", "agy"]) {
      const rows = [
        {
          id: "a",
          window: agent === "agy" ? "weekly" : "5 h",
          remaining: 95 - Math.floor(i / 50) * (agent === "agy" ? 3 : 6),
          reset: now + 3600000,
          group: agent === "agy" ? "Gemini Models" : "codex",
        },
      ];
      if (agent === "codex")
        rows.push({
          id: "b",
          group: "codex",
          window: "Semanal",
          remaining: 80,
          reset: now + 86400000,
        });
      stmt.run(
        now - (550 - i) * 60000,
        "",
        "Cuota",
        JSON.stringify({ agent, rows }),
      );
    }
  }
  for (const status of ["Completada", "Error"])
    s.log("demo", "Ejecución", {
      id: task.id,
      status,
      agent: "codex",
      duration: 123000,
      model: "Modelo de prueba",
      tokens: { total_tokens: 1534 },
      note:
        status === "Error" ? "Servicio temporalmente sin capacidad (503)" : "",
    });
  s.db.close();
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.send("navigate",4))
  await p.getByText("Ejecución · Error", { exact: true }).waitFor();
  await p.getByLabel("Buscar actividad").fill("503");
  await p
    .getByText("Ejecución · Completada", { exact: true })
    .waitFor({ state: "hidden" });
  await p.getByRole("button",{name:"Ver tarea"}).waitFor()
  await p.screenshot({ path: path.join(temp, "hist.png") });
  await click("Ver tarea");
  await click("Cerrar");
  await click("Analíticas");
  await p.getByText("1 de 2", { exact: true }).waitFor();
  await p.getByRole("button", { name: /Antigravity · Gemini/ }).click();
  await p.locator(".graph").hover();
  await p.screenshot({ path: path.join(temp, "report.png") });
  await p.getByLabel("Proyecto", { exact: true }).selectOption("demo");
  await p.locator(".graph").waitFor({ state: "hidden" });
  await p.getByLabel("Agrupar resultados").selectOption("model")
  await p.getByRole('cell',{name:/Modelo de prueba/}).waitFor()
  await p.getByLabel('Período').selectOption('30')
  await p.setViewportSize({width:995,height:710})
  await click('Tema claro')
  await p.locator('.light').waitFor()
  await p.screenshot({path:path.join(temp,'summary.png')})
  console.log(temp);
  console.log("E2E OK");
}
test()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => app?.close());
