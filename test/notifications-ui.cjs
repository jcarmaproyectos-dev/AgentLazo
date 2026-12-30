const revealOrbit=require("./orbit-helper.cjs");
// Exercise the built renderer through its actual initial entry point; all IPC is synthetic.
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, ".."),
  dist = path.resolve(process.env.AB_UI_DIST || path.join(root, "dist"));
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://127.0.0.1"),
    f = path.resolve(
      dist,
      u.pathname === "/" ? "index.html" : u.pathname.slice(1),
    );
  if (
    !f.startsWith(dist + path.sep) ||
    !fs.existsSync(f) ||
    !fs.statSync(f).isFile()
  ) {
    res.writeHead(404).end();
    return;
  }
  const types = {
    ".html": "text/html",
    ".js": "application/javascript",
    ".css": "text/css",
    ".svg": "image/svg+xml",
    ".gif": "image/gif",
    ".png": "image/png",
  };
  res.writeHead(200, {
    "Content-Type": types[path.extname(f)] || "application/octet-stream",
  });
  fs.createReadStream(f).pipe(res);
});
const chrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const executablePath =
  process.env.AB_CHROME ||
  (process.platform === "win32" && fs.existsSync(chrome) ? chrome : undefined);

(async () => {
  let browser;
  try {
    await new Promise((ok, fail) => {
      server.once("error", fail);
      server.listen(0, "127.0.0.1", ok);
    });
    const origin = "http://127.0.0.1:" + server.address().port;
    browser = await chromium.launch({ executablePath, headless: true });

    for (const theme of ["light", "dark"]) {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        reducedMotion: "reduce",
      });
      page.setDefaultTimeout(4500);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const shot = async (n) => {
        if (process.env.AB_ALERT_SHOTS) {
          await page.mouse.move(0, 0);
          await page.screenshot({
            path: path.join(
              process.env.AB_ALERT_SHOTS,
              "AgentLazo-" + n + "-" + theme + ".png",
            ),
          });
        }
      };
      await page.addInitScript((theme) => {
        const now = new Date().setHours(10, 32, 0);
        const agents = ["a", "b", "c"].map((id, i) => ({
          id,
          revision: 1,
          alias: ["codex", "agy", "qwen"][i],
          label: ["Codex", "Antigravity", "Qwen"][i],
          color: ["#3654cb", "#a04a79", "#007766"][i],
          enabled: true,
          engine: ["codex", "agy", "ollama"][i],
          model: null,
        }));
        const room = {
          id: "room",
          revision: 1,
          title: "Informe semanal",
          workspaceId: "space",
          participantIds: agents.map((a) => a.id),
        };
        const messages = [
          "¿Podemos revisar la exportación del informe semanal?",
          "El informe está listo. Queda comprobar la paginación del PDF.",
          "En la vista previa, la última columna se corta al imprimir en A4.",
          "Puedo revisar el código de exportación y ejecutar las pruebas del proyecto.",
          "Puedo comparar las plantillas en local si me das acceso de lectura.",
        ].map((text, i) => {
          const a = agents[[0, 0, 1, 0, 2][i]];
          return {
            id: "m" + i,
            seq: i + 1,
            turnId: "t" + i,
            author: i
              ? { kind: "agent", id: a.id, label: a.label }
              : { kind: "user" },
            text,
            createdAt: now + 60000 * i,
            state: "succeeded",
          };
        });
        window.pending = [
          {
            key: "req-a",
            id: "AL-248",
            name: "request_code_review",
            agent: "agy",
            project: "project",
            text: "Comprobar el ajuste de las columnas del PDF al imprimir en A4 y proponer una corrección.",
          },
          {
            key: "req-b",
            id: "AL-246",
            name: "delegate_task",
            agent: "codex",
            project: "project",
            text: "Revisar el código de exportación.",
          },
        ];
        window.actions = [];
        window.rejectOnce = false;
        window.bridge = {
          onPage: () => () => {},
          call: async (op, x) => {
            switch (op) {
              case "state":
                return {
                  revision: 0,
                  tasks: [
                    {
                      id: "AL-248",
                      goal: "Revisar el código de exportación del informe semanal y ejecutar las pruebas.",
                      status: "Pendiente",
                      agent: "codex",
                      project: "project",
                      created: now,
                      updated: now,
                      progress: "",
                      criteria: "",
                      messages: [],
                    },
                  ],
                  projects: [{ id: "project", name: "AgentLazo", mcp: true }],
                  rank: [],
                  requests: window.pending,
                  history: [],
                  providers: [],
                  config: {
                    theme,
                    mode: "Manual",
                    thresholds: [60, 30, 15, 5],
                    preferred: "codex",
                    profile: "Equilibrado",
                  },
                  dir: "fixture",
                };
              case "request":
                window.actions.push({ op, x });
                if (window.rejectOnce) {
                  window.rejectOnce = false;
                  throw new Error("Primero pausa la tarea");
                }
                window.pending = window.pending.filter((r) => r.key !== x.key);
                return { closed: true };
              case "run":
                window.actions.push({ op, x });
                return false;
              case "groupsAgentsList":
                return agents;
              case "groupsRoomsList":
                return [
                  room,
                  { ...room, id: "other", title: "Próxima entrega" },
                ];
              case "skillsWorkspaces":
                return [{ id: "space", name: "AgentLazo", skills: [] }];
              case "groupsRoomRead":
                return {
                  room,
                  messages: [...messages].reverse(),
                  turns: [],
                  seq: 5,
                };
              case "groupsTeamPolicy":
                return {
                  mode: "serial",
                  revision: 1,
                  limit: 1,
                  active: 0,
                  reserved: 0,
                  canChange: true,
                  localActive: 0,
                  hybrid: false,
                  hybridTarget: null,
                };
              default:
                return false;
            }
          },
        };
      }, theme);
      await page.goto(origin);
      await page.locator(".team-message").nth(4).waitFor({ timeout: 4500 });
      await page.evaluate(() => document.fonts.ready);

      const bell = page.locator(".az-bell:visible");
      const press = async (name) =>
        page.getByRole("button", { name, exact: true }).click();
      await page.locator(".az-stack .az-request").waitFor();
      for (const width of [850, 990, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        assert.ok(
          await page.evaluate(
            () =>
              document.querySelector(".az-stack").getBoundingClientRect().top >=
              document
                .querySelector(".team-global")
                .getBoundingClientRect().bottom,
          ),
          "notification overlap " + width,
        );
        assert.ok(
          await page.evaluate(() => {
            const e = document.querySelector(".team-global");
            return e.scrollWidth <= e.clientWidth + 1;
          }),
          "header width " + width,
        );
      }
      await shot("Aviso");
      await press("Ocultar aviso de solicitud");
      assert.equal(await bell.innerText(), "2");
      await bell.click();
      await shot("Centro");
      await page.locator(".az-review").first().click();
      await shot("Permiso");
      await page.keyboard.press("Escape");
      assert.equal(await page.evaluate(() => window.actions.length), 0);
      await bell.click();
      await press("Limpiar historial");
      assert.equal(await page.locator(".az-review").count(), 2);
      await page.locator(".az-review").last().click();
      await press("Rechazar");
      await page.waitForFunction(
        () => document.querySelector(".az-bell b")?.textContent === "1",
      );
      await bell.click();
      await page.locator(".az-review").first().click();
      await page.evaluate(() => (window.rejectOnce = true));
      await press("Aceptar");
      await page.locator("dialog [role=alert]").waitFor();
      assert.equal(await bell.innerText(), "1");
      await press("Aceptar");
      await page.waitForFunction(() => !document.querySelector(".az-bell b"));
      assert.deepEqual(
        await page.evaluate(() => window.actions.map((a) => a.x)),
        [
          { key: "req-b", accept: false },
          { key: "req-a", accept: true },
          { key: "req-a", accept: true },
        ],
      );
      assert.ok(
        await page.evaluate(
          () =>
            !localStorage.getItem("agentlazo.alerts.v1").includes("req-a") &&
            !localStorage
              .getItem("agentlazo.alerts.v1")
              .includes("Primero pausa"),
        ),
      );
      await (await revealOrbit(page,"Tareas")).click();
      await page.locator("main .task").first().click();
      await page.locator(".overlay details summary").last().click();
      await press("Ejecutar");
      await shot("Ejecucion");
      await page
        .locator("dialog")
        .getByRole("button", { name: "Cancelar", exact: true })
        .click();
      assert.equal(await page.evaluate(() => window.actions.length), 3);
      await press("Ejecutar");
      await press("Continuar");
      await page.waitForFunction(() => window.actions.length === 4);
      assert.equal(await page.evaluate(() => window.actions.at(-1).op), "run");
      await page.reload();
      await bell.click();
      await page.locator(".az-drawer .az-denied").waitFor();
      await page.locator(".az-review").first().click();
      await page.evaluate(() => window.pending.shift());
      await page.locator("dialog [role=alert]").waitFor();
      assert.equal(await page.locator("dialog .az-primary").isDisabled(), true);
      await press("Cerrar revisión");
      assert.equal(await bell.innerText(), "1");
      assert.equal(await page.evaluate(() => window.actions.length), 0);
      assert.deepEqual(errors, []);
      console.log(
        theme,
        "PASS · MCP, counter, history, native handoff, no real providers",
      );
      await page.close();
    }
  } finally {
    await browser?.close();
    server.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
