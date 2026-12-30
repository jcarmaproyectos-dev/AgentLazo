// UI fixture only: synthetic IPC, no installed Obscura, network, CLI or provider.
const assert = require("node:assert/strict");
const path = require("node:path"),
  fs = require("node:fs");
const esbuild = require("esbuild"),
  { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
(async () => {
  const result = await esbuild.build({
    absWorkingDir: root,
    stdin: {
      contents:
        "import React from 'react';import{createRoot}from'react-dom/client';import{BrowserPanel}from'./browser-panel';function App(){const[open,setOpen]=React.useState(false),[blocked,setBlocked]=React.useState(false);return <><button onClick={()=>setOpen(true)}>Abrir</button><button onClick={()=>setBlocked(!blocked)}>Bloquear</button>{open&&<BrowserPanel roomId='room' agentId='agent' agentLabel='Agente fixture' blocked={blocked} onClose={()=>setOpen(false)}/>}</>}createRoot(document.querySelector('#root')).render(<App/>);",
      resolveDir: root,
      loader: "tsx",
    },
    bundle: true,
    jsx: "automatic",
    outfile: "fixture.js",
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const browser = await chromium.launch({
    executablePath:
      process.env.AB_CHROME || undefined,
    headless: true,
  });
  try {
    const page = await browser.newPage({
        viewport: { width: 1280, height: 800 },
      }),
      requests = [],
      errors = [];
    page.setDefaultTimeout(5000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route(/^https?:/, (r) => {
      requests.push(r.request().url());
      return r.abort();
    });
    await page.setContent("<div id='root'></div>");
    await page.addStyleTag({
      content: fs
        .readFileSync(path.join(root, "ui.css"), "utf8")
        .replace(/^@(?:import|source)[^;]+;/gm, ""),
    });
    for (const out of result.outputFiles.filter((x) => x.path.endsWith(".css")))
      await page.addStyleTag({ content: out.text });
    await page.evaluate(() => {
      const release = {
        version: "0.3.0",
        platform: "win32",
        arch: "x64",
        variant: "render",
        archiveName: "obscura-x86_64-windows.zip",
        sha256:
          "953de759aef7839876a03423cd905d64ad79a334be28bce4bc1cec642acea579",
        license: "Apache-2.0",
        releaseUrl:
          "https://github.com/h4ckf0r0day/obscura/releases/tag/v0.3.0",
      };
      const png =
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPgEpH7DwABpAE8k4sOtwAAAABJRU5ErkJggg==";
      const session = (status, active, stage) => ({
        id: "session",
        status,
        active,
        stage,
        roomId: "room",
        workspaceId: "workspace",
        roomRevision: 1,
        agentId: "agent",
        agentRevision: 1,
        agentLabel: "Agente fixture",
        engine: "ollama",
      });
      window.calls = [];
      window.runtimeState = "missing";
      window.available = true;
      window.platformSupported = true;
      window.fixtureAvailable = false;
      window.badPreview = true;
      window.deniedInstall = true;
      window.denyRun = true;
      window.session = null;
      window.bridge = {
        call: async (op, x) => {
          window.calls.push({ op, x });
          switch (op) {
            case "browserStatus":
              return {
                runtime: { state: window.runtimeState, release },
                session: window.session,
                available: window.available,
                platformSupported: window.platformSupported,
                fixtureAvailable: window.fixtureAvailable,
              };
            case "browserPreviewArchive":
              return {
                previewId: "preview",
                digest: window.badPreview ? "invalid" : "a".repeat(64),
                size: 1024,
                release,
                expiresAt: Date.now() + 60000,
              };
            case "browserInstallArchive":
              if (
                JSON.stringify(x) !==
                JSON.stringify({ previewId: "preview", digest: "a".repeat(64) })
              )
                throw Error("wrong preview");
              if (window.deniedInstall) return false;
              window.runtimeState = "verified";
              return { state: "verified", release };
            case "browserRunFixture":
              if (
                JSON.stringify(x) !==
                JSON.stringify({ roomId: "room", agentId: "agent" })
              )
                throw Error("wrong scope");
              if (window.denyRun) return session("denied", false, "closed");
              window.session = session("running", true, "initialized");
              return window.session;
            case "browserPoll":
              if (x.id !== "session") throw Error("wrong poll");
              return window.session;
            case "browserStop":
              if (x.id !== "session") throw Error("wrong stop");
              window.session = session("stopping", true, "closing");
              return window.session;
            default:
              throw Error(op);
          }
        },
      };
      window.finish = (good) =>
        (window.session = {
          ...session("completed", false, "closed"),
          text: "AGENTLAZO_OBSCURA_FIXTURE_17",
          screenshot: {
            mime: "image/png",
            base64: good ? png : "PHNjcmlwdD4=",
            width: 1,
            height: 1,
          },
        });
    });
    await page.addScriptTag({
      content: result.outputFiles.find((x) => x.path.endsWith(".js")).text,
    });
    const b = (name) => page.getByRole("button", { name, exact: true });
    const calls = () => page.evaluate(() => window.calls);
    assert.equal((await calls()).length, 0);
    await b("Abrir").click();
    await page.getByText("No instalado", { exact: true }).waitFor();
    assert.equal(await b("Prueba de laboratorio").isDisabled(), true);
    assert.equal(await page.locator("input").count(), 0);
    await b("Verificar ZIP").click();
    await page.getByText("No se verificó el ZIP.", { exact: true }).waitFor();
    assert.equal(await b("Instalar copia verificada").count(), 0);
    await page.evaluate(() => (window.badPreview = false));
    await b("Verificar ZIP").click();
    await b("Instalar copia verificada").click();
    await page
      .getByText("Instalación no autorizada.", { exact: true })
      .waitFor();
    assert.equal(await b("Prueba de laboratorio").isDisabled(), true);
    await page.evaluate(() => (window.deniedInstall = false));
    await b("Verificar ZIP").click();
    await b("Instalar copia verificada").click();
    await page.getByText("Runtime verificado", { exact: true }).waitFor();
    await page
      .getByText(/ejecución pendiente de aislamiento del proceso/)
      .waitFor();
    assert.equal(await b("Prueba de laboratorio").isDisabled(), true);
    await page.evaluate(() => (window.fixtureAvailable = true));
    await b("Actualizar estado").click();
    await page.waitForFunction(
      () =>
        !Array.from(document.querySelectorAll("button")).find(
          (b) => b.textContent.trim() === "Prueba de laboratorio",
        ).disabled,
    );
    assert.equal(
      (await calls()).filter((c) => c.op === "browserRunFixture").length,
      0,
    );
    await b("Prueba de laboratorio").click();
    await page.getByText("No autorizada", { exact: true }).waitFor();
    await page.evaluate(() => (window.denyRun = false));
    await b("Prueba de laboratorio").click();
    await page.getByText("En curso", { exact: true }).waitFor();
    assert.equal(await b("Prueba de laboratorio").isDisabled(), true);
    await b("Detener laboratorio").click();
    await page.getByText("Parada solicitada", { exact: true }).waitFor();
    await page.evaluate(() => window.finish(false));
    await page.getByText("Captura no verificable.", { exact: true }).waitFor();
    assert.equal(await page.locator(".browser-capture").count(), 0);
    await b("Prueba de laboratorio").click();
    await page.getByText("En curso", { exact: true }).waitFor();
    await page.evaluate(() => window.finish(true));
    await page.locator(".browser-capture").waitFor();
    assert.ok(
      (await page.locator(".browser-capture").getAttribute("src")).startsWith(
        "data:image/png;base64,",
      ),
    );
    for (const [width, height] of [
      [1280, 800],
      [990, 700],
    ]) {
      await page.setViewportSize({ width, height });
      const box = await page.getByRole("dialog").boundingBox();
      assert.ok(
        box &&
          box.x >= 0 &&
          box.y >= 0 &&
          box.x + box.width <= width &&
          box.y + box.height <= height,
      );
      const overflow = await page
        .getByRole("dialog")
        .evaluate((el) => el.scrollWidth > el.clientWidth + 1);
      assert.equal(overflow, false);
    }
    await b("Cerrar navegador").click();
    await b("Bloquear").click();
    await b("Abrir").click();
    await page.getByText("Runtime verificado", { exact: true }).waitFor();
    assert.equal(await b("Prueba de laboratorio").isDisabled(), true);
    assert.equal(await b("Verificar ZIP").isDisabled(), true);
    await page.evaluate(() => {
      window.platformSupported = false;
      window.fixtureAvailable = false;
      window.runtimeState = "invalid";
    });
    await b("Actualizar estado").click();
    await page.getByText(/Plataforma no compatible/).waitFor();
    assert.equal(await b("Prueba de laboratorio").isDisabled(), true);
    assert.equal(await b("Verificar ZIP").isDisabled(), true);
    assert.equal(await page.locator("a[href]").count(), 0);
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
    console.log(
      "BrowserPanel: mocked local IPC PASS 1280/990 (no real browser runtime, model, CLI or network)",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
