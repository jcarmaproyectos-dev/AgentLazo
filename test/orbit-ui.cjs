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
const safeCalls = new Set([
  "state",
  "groupsAgentsList",
  "groupsRoomsList",
  "groupsTeamPolicy",
  "skillsWorkspaces",
]);
(async () => {
  let browser;
  try {
    await new Promise((ok, fail) => {
      server.once("error", fail);
      server.listen(0, "127.0.0.1", ok);
    });
    const origin = "http://127.0.0.1:" + server.address().port;
    browser = await chromium.launch({ executablePath, headless: true });

    const pages = [],
      theme = "dark";
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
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
      window.bridge = {
        onPage: () => () => {},
        call: async (op, x) => {
          switch (op) {
            case "state":
              return {
                revision: 0,
                tasks: [],
                projects: [],
                rank: [],
                requests: [],
                history: [],
                providers: [],
                config: {
                  theme,
                  minutes: 10,
                  max: 2,
                  timeout: 30,
                  mode: "Manual",
                  thresholds: [60, 30, 15, 5],
                  preferred: "codex",
                  profile: "Equilibrado",
                },
                dir: "fixture",
              };
            case "report":
              return {
                events: [
                  {
                    kind: "Ejecución",
                    at: now,
                    project: "",
                    data: {
                      agent: "codex",
                      goal: "Exportación del informe semanal",
                      status: "Completada",
                    },
                  },
                ],
                series: [],
                since: now - 86400000,
                now,
              };
            case "skillsList":
            case "localList":
            case "localHistory":
              return [];
            case "localStatus":
              return {
                connected: false,
                ram: { total: 0, free: 0 },
                loaded: [],
              };
            case "groupsAgentsList":
              return agents;
            case "groupsRoomsList":
              return [room, { ...room, id: "other", title: "Próxima entrega" }];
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

    page.setDefaultTimeout(2800);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const hub = page.locator("#orbit-hub"),
      m = page.mouse;
    const center = async () =>
      hub.evaluate((b) => {
        const r = b.getBoundingClientRect();
        return [r.x + r.width / 2, r.y + r.height / 2];
      });
    const visible = () =>
      page
        .locator(".orb:visible")
        .evaluateAll((bs) => bs.map((b) => b.ariaLabel));
    const open = async () => {
      await hub.click();
      await page.waitForTimeout(80);
    };
    const drag = async (x, y) => {
      await m.move(...(await center()));
      await m.down();
      await m.move(x, y, { steps: 6 });
      await m.up();
    };
    await open();
    for (const [x, y] of [
      [44, 44],
      [44, 450],
      [44, 856],
      [1396, 856],
      [1396, 450],
      [1396, 44],
      [720, 44],
      [720, 856],
    ]) {
      await drag(x, y);
      assert.deepEqual((await center()).map(Math.round), [x, y]);
      assert.equal((await visible()).length, x === 720 || y === 450 ? 5 : 3);
      const ends = await page.locator("#orbit-track .grip").evaluateAll((ps) =>
        ps.flatMap((p) =>
          [0, p.getTotalLength()].map((t) => {
            const { x, y } = p
              .getPointAtLength(t)
              .matrixTransform(p.getScreenCTM());
            return Math.min(x, y, innerWidth - x, innerHeight - y);
          }),
        ),
      );
      assert.equal(ends.length, 6);
      assert.ok(
        ends.every((n) => n < 0 && n > -6),
        JSON.stringify(ends),
      );
    }
    await m.move(420, 600);
    if (process.env.AB_SHOTS)
      await page.screenshot({
        path: path.join(process.env.AB_SHOTS, "orbit-bottom.png"),
      });
    for (const [r, a] of [
      [191, 0],
      [117, 0],
      [150, Math.PI / 10],
      [150, 0],
    ]) {
      const before = await visible();
      const move = (angle) =>
        m.move(720 + r * Math.sin(angle), 856 - r * Math.cos(angle));
      await move(a);
      const hit = await page.evaluate(
        ([r, a]) =>
          document
            .elementFromPoint(720 + r * Math.sin(a), 856 - r * Math.cos(a))
            .classList.contains("grip"),
        [r, a],
      );
      assert.equal(hit, a !== 0 || r !== 150);
      await m.down();
      for (let i = 1; i <= 16; i++) await move(a + (i * Math.PI) / 80);
      await m.up();
      assert.notDeepEqual(before, await visible());
      assert.equal(await hub.getAttribute("aria-expanded"), "true");
      assert.equal(
        await page
          .locator(".orb[aria-current]")
          .getAttribute("data-destination"),
        "10",
      );
    }
    await page.keyboard.press("Escape");
    assert.equal(await hub.getAttribute("aria-expanded"), "false");
    await drag(1396, 450);
    await open();
    await require("./orbit-helper.cjs")(page, "Agentes");
    await hub.click();
    for (const i of [1, 7, 8, 2, 5, 6, 10]) {
      await open();
      const b = page.locator('[data-destination="' + i + '"]');
      await b.click();
      await page.waitForTimeout(130);
      assert.equal(await b.getAttribute("aria-current"), "page");
      assert.deepEqual((await center()).map(Math.round), [1396, 450]);
    }
    await open();
    await page.locator('[data-destination="6"]').click();
    await page.waitForTimeout(100);
    await hub.dblclick();
    await page.waitForTimeout(120);
    assert.equal(await page.locator('[data-destination="10"]').getAttribute("aria-current"), "page");
    await m.move(700, 300);
    await page.locator(".alz-orbit.idle").waitFor();
    assert.ok(Math.abs((await center())[0] + 34 - 1440 - 27.2) < 0.1);
    await m.move(1420, 450);
    assert.deepEqual((await center()).map(Math.round), [1396, 450]);
    assert.deepEqual(errors, []);
    console.log(
      "PASS Orbit: 8 positions, 3 tracks, icon drag, 7 routes, double-click home, 40% idle and wake.",
    );
  } finally {
    await browser?.close();
    server.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
