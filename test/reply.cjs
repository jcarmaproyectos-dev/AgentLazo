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
const bin=path.join(temp,'bin')
fs.mkdirSync(bin)
fs.writeFileSync(path.join(bin,'agy'),`#!/usr/bin/env node
const a=process.argv.slice(2)
if(a.includes('--version'))console.log('1.6.1')
else if(a.includes('usage'))console.log(JSON.stringify({groups:[{name:'Test',buckets:[{id:'one',remaining_fraction:0.9}]}]}))
else if(a.includes('-p')&&a.at(-1).includes('Solo confirma'))console.log(JSON.stringify({status:'SUCCESS',response:'Confirmado en pruebas'}))
`,{mode:0o700})
let app;
async function start() {
  app = await electron.launch({
    executablePath: process.env.BRIDGE_TEST_BINARY,
    args: [
      ...(process.env.CI ? ["--no-sandbox"] : []),
      ...(process.env.BRIDGE_TEST_BINARY ? [] : ["."]),
      "--user-data-dir=" + path.join(temp, "data"),
    ],
    env: { ...process.env, PATH:bin+":"+process.env.PATH,HOME: temp, CODEX_HOME: path.join(temp, ".codex") },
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
  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1})})
 await p.getByRole('button',{name:'Antigravity',exact:true}).click()
 await p.getByPlaceholder(/Escribe tu respuesta/).fill('Solo confirma')
 await click('Enviar a Antigravity')
 await p.getByText('Confirmado en pruebas',{exact:true}).waitFor({timeout:15000})
 await p.getByRole('button',{name:'Enviar a Antigravity'}).waitFor()
 console.log('Respuesta OK')
  console.log("E2E OK");
}
test()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => app?.close());
