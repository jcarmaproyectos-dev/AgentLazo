const revealOrbit=require("./orbit-helper.cjs");
// Synthetic standalone renderer; no authenticated browser, external network or models.
const assert = require("node:assert/strict"),
  path = require("node:path"),
  fs = require("node:fs");
const esbuild = require("esbuild"),
  { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
(async () => {
  const result = await esbuild.build({
    absWorkingDir: root,
    stdin: {
      contents: `import React from 'react';import{createRoot}from'react-dom/client';import{TeamPanel}from'./team-panel';createRoot(document.querySelector('#root')).render(<TeamPanel active={true} openClassic={n=>window.classic=n} openClassicTask={id=>window.classicTask=id}/>);`,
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
      process.env.AB_CHROME ||
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    headless: true,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 },
    });
    page.setDefaultTimeout(5000);
    const errors = [],
      requests = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route(/^https?:/, (r) => {
      requests.push(r.request().url());
      return r.abort();
    });
    await page.setContent(
      '<div class="shell"><div class="body"><main class="team-page"><div id="root" class="alz-team-host"></div></main></div></div>',
    );
    await page.addStyleTag({
      content: fs
        .readFileSync(path.join(root, "ui.css"), "utf8")
        .replace(/^@(?:import|source)[^;]+;/gm, ""),
    });
    for (const out of result.outputFiles.filter((x) => x.path.endsWith(".css")))
      await page.addStyleTag({ content: out.text });
    await page.evaluate(() => {
      const digest = "a".repeat(64),
        now = Date.now();
      const agents = [
        {
          id: "a",
          revision: 1,
          alias: "luna",
          label: "Luna fixture",
          color: "#bca7ff",
          engine: "ollama",
          model: "test:local",
          role: "Lectura",
          enabled: true,
        },
        {
          id: "b",
          revision: 1,
          alias: "sol",
          label: "Sol fixture",
          color: "#7ee1c2",
          engine: "codex",
          model: null,
          role: "Revisión",
          enabled: true,
        },
      ];
      const rooms = [
        {
          id: "room",
          revision: 1,
          title: "Taller fixture",
          workspaceId: "space",
          participantIds: ["a", "b"],
          createdAt: now,
        },
      ];
      let messages = [],
        turns = [],
        pending,
        send = 0,
        cancels = 0;
      window.calls = [];
      let policyMode = "serial",
        policyRevision = 1;
      window.hybridBlocked = false;
      window.hybridTurn = null;
      let hpTurn;
      window.policyFail = "";
      window.cliUnknown = true;
      window.badCliMeta = false;
      window.badToolScope = false;
      window.badDefaultThink = false;
      window.skillChanged = false;
      const skillText =
        "REFERENCIA SKILL SINTÉTICA <img src=https://invalid.invalid/x>";
      window.denyNext = false;
      window.denyHandoff = false;
      window.unlinked = true;
      let hp;
      window.denyExecute = true;
      let phaseReads = 0,
        stopping = false;
      window.classicResult = () => {
        const h = turns[0].targets.find((t) => t.agentId === "b").handoff;
        h.phase = "recorded";
        h.statusLabel = "Completada";
        h.sent = null;
        h.result = "<img src=https://invalid.invalid/x> Registro fixture";
      };
      const countActive = () =>
        turns
          .flatMap((t) => t.targets)
          .filter(
            (t) => t.handoff && ["queued", "running"].includes(t.handoff.phase),
          ).length;
      const localActive = () => (window.hybridTurn?.active === true ? 1 : 0);
      const policy = () => ({
        mode: policyMode,
        revision: policyRevision,
        limit: policyMode === "serial" ? 1 : 2,
        active: countActive(),
        reserved: 0,
        canChange: countActive() === 0 && !localActive(),
        localActive: localActive(),
        hybrid: localActive() === 1 && countActive() === 1,
        hybridTarget:
          policyMode === "parallel" &&
          localActive() === 1 &&
          !countActive() &&
          !window.hybridBlocked
            ? { roomId: "room", turnId: window.hybridTurn.id, agentId: "b" }
            : null,
      });
      window.parallelDrafts = () => {
        const t = turns[0],
          primary = t.targets.find((x) => x.agentId === "b").handoff;
        primary.phase = "paused";
        primary.statusLabel = "Pausada";
        primary.sent = null;
        t.targets.push({
          agentId: "other",
          agentRevision: 1,
          alias: "otro",
          label: "Otro fixture",
          engine: "agy",
          model: "agy-fixture-low",
          state: "cli_pending",
          handoff: {
            turnId: t.id,
            agentId: "other",
            taskId: "task-fixture-other",
            statusLabel: "Pendiente",
            phase: "draft",
            engine: "agy",
            model: "agy-fixture-low",
            sent: false,
          },
        });
      };
      window.startHybrid = () => {
        const t = {
          id: "turn-hybrid",
          roomId: "room",
          state: "running",
          active: true,
          createdAt: Date.now(),
          targets: [
            {
              agentId: "a",
              agentRevision: 1,
              alias: "luna",
              label: "Luna hybrid",
              engine: "ollama",
              model: "test:local",
              state: "running",
            },
            {
              agentId: "b",
              agentRevision: 1,
              alias: "sol",
              label: "Sol hybrid",
              engine: "codex",
              model: "gpt-fixture",
              state: "cli_pending",
            },
          ],
        };
        turns.push(t);
        window.hybridTurn = t;
      };
      const roomRead = () => {
        const h = turns[0]?.targets.find((t) => t.agentId === "b")?.handoff;
        if (h?.phase === "queued" && ++phaseReads >= 2) {
          h.phase = "running";
          h.statusLabel = "En curso";
        }
        if (stopping && h?.phase === "running" && ++phaseReads >= 2) {
          h.phase = "paused";
          h.statusLabel = "Pausada";
          stopping = false;
        }
        return {
          room: rooms[0],
          messages,
          turns,
          seq: messages.length,
          cachedCli: [
            {
              engine: "codex",
              models: [],
              quota: null,
              status: "unknown",
              observedAt: null,
            },
          ],
        };
      };
      window.bridge = {
        call: async (op, x = {}) => {
          window.calls.push({ op, x });
          switch (op) {
            case "groupsAgentCreate": {
              const a = { ...x, id: "new-" + agents.length, revision: 1 };
              agents.push(a);
              return structuredClone(a);
            }
            case "groupsAgentUpdate": {
              const i = agents.findIndex((a) => a.id === x.id);
              agents[i] = {
                ...agents[i],
                ...x.patch,
                revision: agents[i].revision + 1,
              };
              return structuredClone(agents[i]);
            }
            case "groupsAgentsList":
              return structuredClone(agents);
            case "groupsRoomsList":
              return structuredClone(rooms);
            case "groupsTeamPolicy":
              return structuredClone(policy());
            case "groupsTeamPolicySet":
              if (
                x.expectedRevision !== policyRevision ||
                countActive() ||
                localActive() ||
                window.policyFail === "stale"
              ) {
                window.policyFail = "";
                throw Error("Política desactualizada");
              }
              if (window.policyFail === "deny") {
                window.policyFail = "";
                return false;
              }
              policyMode = x.mode;
              policyRevision++;
              return structuredClone(policy());
            case "groupsRoomRead":
              return structuredClone(roomRead());
            case "skillsWorkspaces":
              return [
                {
                  id: "space",
                  name: "Workspace fixture",
                  skills: [
                    {
                      id: "skill-fixture",
                      name: "guia-fixture",
                      digest,
                      integrity: window.skillChanged
                        ? "changed_or_missing"
                        : "verified",
                    },
                    {
                      id: "bad-fixture",
                      name: "skill-alterada",
                      digest: "b".repeat(64),
                      integrity: "changed_or_missing",
                    },
                    {
                      id: "unknown-fixture",
                      name: "skill-sin-integridad",
                      digest: "c".repeat(64),
                    },
                  ],
                },
              ];
            case "groupsLocalModelInfo":
              return {
                name: x.model,
                digest: x.model === "test:local" ? digest : "d".repeat(64),
                size: 1048576,
                capabilities: ["completion", "thinking", "tools"],
                thinkingValues: [false, "low"],
              };
            case "groupsCliModelInfo":
              if (window.badCliMeta && x.engine === "codex")
                return {
                  engine: "codex",
                  model: x.model,
                  source: "codex_model_list",
                  efforts: ["inventado"],
                  defaultEffort: "inventado",
                  choices: [{ model: x.model, effort: "inventado" }],
                  observedAt: Date.now(),
                };
              if (window.badCliMeta && x.engine === "agy")
                return {
                  engine: "agy",
                  model: x.model,
                  source: "agy_model_variant",
                  efforts: ["low"],
                  defaultEffort: "low",
                  choices: [
                    { model: x.model, effort: "low" },
                    { model: "agy-other-high", effort: "high" },
                  ],
                  observedAt: Date.now(),
                };
              if (window.cliUnknown) return null;
              if (x.engine === "codex" && x.model === "gpt-fixture")
                return {
                  engine: "codex",
                  model: x.model,
                  source: "codex_model_list",
                  efforts: ["low", "high"],
                  defaultEffort: "low",
                  choices: [
                    { model: x.model, effort: "low" },
                    { model: x.model, effort: "high" },
                  ],
                  observedAt: Date.now(),
                };
              if (
                x.engine === "agy" &&
                ["agy-fixture-low", "agy-fixture-high"].includes(x.model)
              )
                return {
                  engine: "agy",
                  model: x.model,
                  source: "agy_model_variant",
                  efforts: [x.model === "agy-fixture-low" ? "low" : "high"],
                  defaultEffort: x.model === "agy-fixture-low" ? "low" : "high",
                  choices: [
                    { model: "agy-fixture-low", effort: "low" },
                    { model: "agy-fixture-high", effort: "high" },
                  ],
                  observedAt: Date.now(),
                };
              return null;
            case "groupsCatalog":
              return {
                local: [
                  { name: "test:local", size: 1048576, digest },
                  { name: "test:other", size: 1048576, digest: "d".repeat(64) },
                ],
                cli: [
                  {
                    engine: "codex",
                    models: ["gpt-fixture", "gpt-other"],
                    quota: null,
                  },
                  {
                    engine: "agy",
                    models: ["agy-fixture-low", "agy-fixture-high"],
                    quota: null,
                  },
                ],
              };
            case "groupsTurnPreview":
              if (x.toolAgentId && x.toolAgentId !== "a")
                throw Error("Destinatario de lectura incorrecto");
              if (
                x.skillId &&
                (x.skillId !== "skill-fixture" || window.skillChanged)
              )
                throw Error("Skill modificada o ausente");
              pending = {
                previewId: "p-" + ++send,
                digest,
                text: x.text,
                recipients: (x.text.includes("@todos")
                  ? agents
                  : [agents[0]]
                ).map((a) => ({
                  agentId: a.id,
                  ...(a.cliConfig ? { cliConfig: a.cliConfig } : {}),
                  ...(a.engine === "ollama"
                    ? {
                        localExecution: {
                          modelDigest: a.localConfig?.digest || digest,
                          options: {
                            num_ctx: 8192,
                            num_predict: 256,
                            temperature: 0.2,
                            keep_alive: 0,
                            ...a.localConfig?.options,
                            ...(window.badDefaultThink ? { think: true } : {}),
                            ...(x.toolAgentId === a.id
                              ? { num_ctx: 16384, num_predict: 384 }
                              : {}),
                          },
                        },
                      }
                    : {}),
                  alias: a.alias,
                  label: a.label,
                  engine: a.engine,
                  model: a.model,
                  state: a.engine === "codex" ? "cli_pending" : "queued",
                })),
                contextPreview: "Contexto sintético visible",
                ...(x.toolAgentId
                  ? {
                      toolScope: {
                        agentId: x.toolAgentId,
                        workspaceId: "space",
                        workspaceName: "Workspace fixture",
                        toolNames: ["list_files", "read_file", "search_text"],
                        maxCalls: window.badToolScope ? 7 : 6,
                        maxBytes: 12288,
                      },
                    }
                  : {}),
                ...(x.skillId
                  ? {
                      skillReference: {
                        id: x.skillId,
                        name: "guia-fixture",
                        digest,
                        instructions: skillText,
                        scope: "local_only",
                      },
                    }
                  : {}),
                expiresAt: Date.now() + 60000,
              };
              return structuredClone(pending);
            case "groupsPreviewCancel":
              cancels++;
              pending = null;
              return true;
            case "groupsTurnConfirm":
              if (
                !pending ||
                x.previewId !== pending.previewId ||
                x.digest !== pending.digest
              )
                throw Error("preview incorrecta");
              if (window.denyNext) {
                window.denyNext = false;
                pending = null;
                throw Error("Confirmación denegada");
              }
              const t = {
                id: "turn-" + send,
                roomId: "room",
                state: "completed",
                ...(pending.skillReference
                  ? {
                      skillRef: {
                        id: pending.skillReference.id,
                        name: pending.skillReference.name,
                        digest: pending.skillReference.digest,
                        scope: "local_only",
                      },
                    }
                  : {}),
                targets: pending.recipients.map((r) => ({
                  ...r,
                  agentRevision: 1,
                  ...(pending.toolScope?.agentId === r.agentId
                    ? {
                        readTools: true,
                        toolReceipts: [
                          {
                            tool: "list_files",
                            ok: true,
                            call: 1,
                            bytes: 109,
                            content: "UNEXPECTED_PATH_SECRET",
                          },
                        ],
                      }
                    : {}),
                  state: r.engine === "codex" ? "cli_pending" : "succeeded",
                  reason:
                    r.engine === "codex" ? "CLI no disponible" : undefined,
                })),
              };
              turns.push(t);
              messages.push({
                id: "m-" + send,
                seq: messages.length + 1,
                turnId: t.id,
                author: { kind: "user", label: "Tú" },
                state: "sent",
                text: pending.text,
                createdAt: now,
              });
              messages.push({
                id: "r-" + send,
                seq: messages.length + 1,
                turnId: t.id,
                author: {
                  kind: "agent",
                  id: "a",
                  alias: "luna",
                  label: "Luna fixture",
                },
                text: '**Respuesta fixture** <img src="https://invalid.invalid/x">',
                state: "succeeded",
                engine: "ollama",
                model: "test:local",
                createdAt: now,
              });
              pending = null;
              return structuredClone(t);
            case "groupsWorkspaceLink": { if(x.roomId!=="room"||x.expectedRevision!==1)throw Error("wrong room"); window.unlinked=false; return {status:"linked",workspaceId:"space",projectId:"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"}; }
            case "groupsHandoffPreview": {
              if (window.unlinked) throw Error("Error invoking remote method 'bridge': Error: Falta proyecto Git vinculado");
              if (
                x.skillId &&
                (x.skillId !== "skill-fixture" || window.skillChanged)
              )
                throw Error("Skill CLI modificada o ausente");
              const t = turns.find((t) => t.id === x.turnId);
              if (
                x.roomId !== "room" ||
                x.agentId !== "b" ||
                !t ||
                t.targets.find((a) => a.agentId === "b").handoff
              )
                throw Error("No disponible");
              if (
                localActive() &&
                (window.hybridBlocked || x.turnId !== window.hybridTurn.id)
              )
                throw Error("Hybrid scope blocked");
              hpTurn = t;
              hp = {
                previewId: "hp-1",
                digest,
                goal: "Objetivo clásico fixture",
                projectName: "Proyecto Git fixture",
                agentId: x.agentId,
                alias: "sol",
                label: "Sol fixture",
                engine: "codex",
                model: t.targets.find((a) => a.agentId === "b").model,
                ...(t.targets.find((a) => a.agentId === "b").cliConfig
                  ? {
                      cliConfig: t.targets.find((a) => a.agentId === "b")
                        .cliConfig,
                    }
                  : {}),
                expiresAt: Date.now() + 60000,
                ...(x.skillId
                  ? {
                      skillReference: {
                        id: x.skillId,
                        name: "guia-fixture",
                        digest,
                        instructions: skillText,
                        scope: "cli_explicit",
                      },
                    }
                  : {}),
              };
              return structuredClone(hp);
            }
            case "groupsHandoffCancel":
              hp = null;
              return true;
            case "groupsHandoffConfirm": {
              if (!hp || hp.previewId !== x.previewId || hp.digest !== x.digest)
                throw Error("Vista previa no válida");
              const handoffSkill = hp.skillReference,
                handoffCli = hp.cliConfig;
              hp = null;
              if (window.denyHandoff) {
                window.denyHandoff = false;

                throw Error("Confirmación clásica denegada");
              }
              const t = hpTurn;
              if (
                localActive() &&
                (window.hybridBlocked || t !== window.hybridTurn)
              )
                throw Error("Hybrid scope blocked");
              const h = {
                turnId: t.id,
                agentId: "b",
                taskId:
                  t.id === "turn-hybrid"
                    ? "task-hybrid"
                    : "task-fixture-unique",
                statusLabel: "Pendiente",
                phase: "draft",
                engine: "codex",
                model: t.targets.find((a) => a.agentId === "b").model,
                ...(handoffCli ? { cliConfig: handoffCli } : {}),
                sent: false,
                ...(handoffSkill
                  ? {
                      skillRef: {
                        id: handoffSkill.id,
                        name: handoffSkill.name,
                        digest: handoffSkill.digest,
                        scope: "cli_explicit",
                      },
                    }
                  : {}),
              };
              t.targets.find((a) => a.agentId === "b").handoff = h;
              return structuredClone({ ...h, status: "draft" });
            }
            case "groupsHandoffExecute": {
              if (x.turnId === "turn-hybrid") {
                const t = window.hybridTurn,
                  h = t.targets[1].handoff;
                if (
                  window.hybridBlocked ||
                  !localActive() ||
                  countActive() ||
                  x.agentId !== "b" ||
                  x.roomId !== "room" ||
                  x.taskId !== h.taskId
                )
                  throw Error("Invalid hybrid Run");
                h.phase = "running";
                h.statusLabel = "En curso";
                h.sent = null;
                return { accepted: true, taskId: h.taskId };
              }
              if (localActive()) throw Error("Wrong hybrid target");
              if (x.agentId === "other") {
                const t = turns[0],
                  h = t.targets.find((t) => t.agentId === "other").handoff;
                if (
                  x.roomId !== "room" ||
                  x.turnId !== t.id ||
                  x.taskId !== h.taskId ||
                  policyMode !== "parallel" ||
                  countActive() !== 1
                )
                  throw Error("Paralelo inválido");
                h.phase = "running";
                h.statusLabel = "En curso";
                h.sent = null;
                return { accepted: true, taskId: h.taskId };
              }
              const t = turns[0],
                h = t.targets.find((t) => t.agentId === "b").handoff;
              if (
                x.roomId !== "room" ||
                x.turnId !== t.id ||
                x.agentId !== "b" ||
                x.taskId !== h.taskId
              )
                throw Error("Destino de ejecución incorrecto");
              if (window.denyExecute) {
                window.denyExecute = false;
                return false;
              }
              h.phase = "queued";
              h.statusLabel = "En cola";
              h.sent = null;
              phaseReads = 0;
              return { accepted: true, taskId: h.taskId };
            }
            case "groupsHandoffStop": {
              if (x.turnId === "turn-hybrid") {
                const t = window.hybridTurn,
                  h = t.targets[1].handoff;
                if (
                  x.agentId !== "b" ||
                  x.roomId !== "room" ||
                  x.taskId !== h.taskId
                )
                  throw Error("Invalid hybrid STOP");
                h.phase = "paused";
                h.statusLabel = "Pausada";
                return { requested: true, taskId: h.taskId };
              }
              if (x.agentId === "other") {
                const t = turns[0],
                  h = t.targets.find((t) => t.agentId === "other").handoff;
                if (
                  x.roomId !== "room" ||
                  x.turnId !== t.id ||
                  x.taskId !== h.taskId
                )
                  throw Error("STOP paralelo inválido");
                h.phase = "paused";
                h.statusLabel = "Pausada";
                return { requested: true, taskId: h.taskId };
              }
              const t = turns[0],
                h = t.targets.find((t) => t.agentId === "b").handoff;
              if (
                x.roomId !== "room" ||
                x.turnId !== t.id ||
                x.agentId !== "b" ||
                x.taskId !== h.taskId
              )
                throw Error("Destino de parada incorrecto");
              stopping = true;
              phaseReads = 0;
              return { requested: true, taskId: h.taskId };
            }
            case "browserStatus":
              return {
                runtime: {
                  state: "missing",
                  release: {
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
                  },
                },
                session: null,
                available: true,
                platformSupported: true,
                fixtureAvailable: false,
              };
            case "groupsTurnPoll":
              return turns.find((t) => t.id === x.id);
            case "groupsTurnCancel":
              if (x.id === "turn-hybrid") {
                window.hybridTurn.active = false;
                window.hybridTurn.state = "partial";
                window.hybridTurn.targets[0].state = "cancelled";
              }
              return turns.find((t) => t.id === x.id);
            default:
              throw Error(op);
          }
        },
      };
    });
    await page.addScriptTag({
      content: result.outputFiles.find((x) => x.path.endsWith(".js")).text,
    });
    const b = (name) => page.getByRole("button", { name, exact: true });
    await page.getByText("Taller fixture", { exact: true }).first().waitFor();
    await page.getByLabel("Mensaje de equipo").waitFor();
    const modeSelect = page.getByLabel("Modo de ejecución del equipo", {
      exact: true,
    });
    assert.equal(await modeSelect.inputValue(), "serial");
    assert.equal(
      (await page.evaluate(() => window.calls)).some((c) =>
        /TurnPreview|TurnConfirm|Catalog/.test(c.op),
      ),
      false,
    );
    const toolsSelect = page.getByLabel("Lectura del espacio para", {
      exact: true,
    });
    assert.equal(await toolsSelect.inputValue(), "");
    assert.equal(
      await toolsSelect.locator('option[value="b"]').count(),
      0,
      "CLI no elegible para tools",
    );
    const skillSelect = page.getByLabel("Skill del turno", { exact: true });
    assert.equal(await skillSelect.inputValue(), "");
    assert.equal(
      await skillSelect.locator('option[value="bad-fixture"]').isDisabled(),
      true,
    );
    assert.equal(
      await skillSelect.locator('option[value="unknown-fixture"]').isDisabled(),
      true,
    );
    assert.equal(
      (await page.evaluate(() => window.calls)).some(
        (c) => c.op === "groupsLocalModelInfo",
      ),
      false,
    );
    await page.getByLabel("Mensaje de equipo").fill("Revisión inválida @luna");
    await page.evaluate(() => (window.badDefaultThink = true));
    await b("Revisar envío").click();
    await page
      .getByRole("alert")
      .getByText(/Vista previa no verificable/)
      .waitFor();
    assert.equal(await page.getByLabel("Revisión de envío").count(), 0);
    assert.equal(
      (await page.evaluate(() => window.calls)).some(
        (c) => c.op === "groupsTurnConfirm",
      ),
      false,
    );
    await page.evaluate(() => (window.badDefaultThink = false));
    await b("Perfil de Luna fixture").click();
    await b("Editar perfil").click();
    await page
      .getByText("Parámetros locales avanzados", { exact: true })
      .click();
    await b("Verificar modelo").click();
    const ctx = page.getByLabel("Contexto (tokens)", { exact: true });
    await ctx.fill("20000");
    assert.equal(await b("Guardar perfil").isEnabled(), false);
    assert.equal(
      (await page.evaluate(() => window.calls)).filter(
        (c) => c.op === "groupsAgentUpdate",
      ).length,
      0,
    );
    await ctx.fill("12000");
    await page.getByLabel("Máx. tokens de salida", { exact: true }).fill("512");
    await page.getByLabel("Temperatura", { exact: true }).fill("0.35");
    const think = page.getByLabel("Razonamiento local", { exact: true });
    assert.equal(await think.locator('option[value="high"]').count(), 0);
    await think.selectOption("low");
    await b("Guardar perfil").click();
    await page.getByText(/Perfil guardado/).waitFor();
    const configCall = await page.evaluate(
      () =>
        window.calls.filter((c) => c.op === "groupsAgentUpdate").at(-1).x.patch
          .localConfig,
    );
    assert.deepEqual(configCall, {
      model: "test:local",
      digest: "a".repeat(64),
      options: {
        num_ctx: 12000,
        num_predict: 512,
        temperature: 0.35,
        think: "low",
      },
    });
    await b("Editar perfil").click();
    await page
      .getByText("Parámetros locales avanzados", { exact: true })
      .click();
    assert.equal(await ctx.inputValue(), "12000");
    assert.equal(
      await b("Guardar perfil").isEnabled(),
      false,
      "No guardar configuración sin revalidar modelo",
    );
    await b("Cancelar edición").click();
    assert.equal(
      (await page.evaluate(() => window.calls)).some(
        (c) => c.op === "groupsCliModelInfo",
      ),
      false,
    );
    await b("Actualizar catálogo").click();
    await b("Perfil de Sol fixture").click();
    await b("Editar perfil").click();
    await page
      .getByLabel("Modelo", { exact: true })
      .selectOption("gpt-fixture");
    await page.getByText("Razonamiento CLI avanzado", { exact: true }).click();
    await b("Consultar capacidad CLI").click();
    await page
      .getByRole("status")
      .getByText(/Capacidad de razonamiento no verificada/)
      .waitFor();
    const cliEffort = page.getByLabel("Razonamiento CLI", { exact: true });
    assert.equal(await cliEffort.isEnabled(), false);
    await page.evaluate(() => {
      window.cliUnknown = false;
      window.badCliMeta = true;
    });
    await b("Consultar capacidad CLI").click();
    await page
      .getByRole("status")
      .getByText(/Capacidad de razonamiento no verificada/)
      .waitFor();
    assert.equal(await cliEffort.isEnabled(), false);
    await page.evaluate(() => (window.badCliMeta = false));
    await b("Consultar capacidad CLI").click();
    await cliEffort.selectOption("high");
    const beforeStaleSave = (await page.evaluate(() => window.calls)).filter(
      (c) => c.op === "groupsAgentUpdate",
    ).length;
    await page.evaluate(() => (window.cliUnknown = true));
    await b("Guardar perfil").click();
    await page
      .getByRole("alert")
      .getByText(/capacidad CLI ya no está verificada/)
      .waitFor();
    assert.equal(
      (await page.evaluate(() => window.calls)).filter(
        (c) => c.op === "groupsAgentUpdate",
      ).length,
      beforeStaleSave,
    );
    await page.evaluate(() => (window.cliUnknown = false));
    await b("Consultar capacidad CLI").click();
    await cliEffort.selectOption("high");
    await b("Guardar perfil").click();
    await page.getByText(/Perfil guardado/).waitFor();
    assert.deepEqual(
      await page.evaluate(
        () =>
          window.calls.filter((c) => c.op === "groupsAgentUpdate").at(-1).x
            .patch.cliConfig,
      ),
      { engine: "codex", model: "gpt-fixture", effort: "high" },
    );
    await page.getByLabel("Mensaje de equipo").fill("Hola");
    await b("@luna").click();
    await b("Revisar envío").click();
    await page
      .getByText("Contexto sintético visible", { exact: true })
      .waitFor();
    await page
      .getByText(/Contexto 12000/)
      .first()
      .waitFor();
    await page
      .getByText(/Salida 512/)
      .first()
      .waitFor();
    assert.equal(
      (await page.evaluate(() => window.calls)).some(
        (c) => c.op === "groupsTurnConfirm",
      ),
      false,
    );
    assert.equal(
      (await page.evaluate(() => window.calls))
        .filter((c) => c.op === "groupsTurnPreview")
        .at(-1).x.skillId,
      undefined,
    );
    assert.equal(
      (await page.evaluate(() => window.calls))
        .filter((c) => c.op === "groupsTurnPreview")
        .at(-1).x.toolAgentId,
      undefined,
    );
    await b("Cancelar vista previa").click();
    await toolsSelect.selectOption("a");
    await page.evaluate(() => (window.badToolScope = true));
    await b("Revisar envío").click();
    await page
      .getByRole("alert")
      .getByText(/Vista previa no verificable/)
      .waitFor();
    assert.equal(await toolsSelect.inputValue(), "");
    await page.evaluate(() => (window.badToolScope = false));
    await toolsSelect.selectOption("a");
    await skillSelect.selectOption("skill-fixture");
    await b("Revisar envío").click();
    await page
      .getByText(
        "REFERENCIA SKILL SINTÉTICA <img src=https://invalid.invalid/x>",
        { exact: true },
      )
      .waitFor();
    assert.equal(await page.locator(".team-preview img").count(), 0);
    await page.getByLabel("Alcance de lectura del espacio").waitFor();
    await page
      .getByText(/Contexto 16384/)
      .first()
      .waitFor();
    await page
      .getByText(/Salida 384/)
      .first()
      .waitFor();
    await page
      .getByText("list_files · read_file · search_text", { exact: true })
      .waitFor();
    await b("Cancelar vista previa").click();
    await page.getByLabel("Revisión de envío").waitFor({ state: "hidden" });
    assert.equal(await toolsSelect.inputValue(), "");
    await skillSelect.selectOption("skill-fixture");
    await toolsSelect.selectOption("a");
    await page.evaluate(() => (window.denyNext = true));
    await b("Revisar envío").click();
    await b("Confirmar revisión").click();
    await page
      .getByRole("alert")
      .getByText(/Confirmación denegada/)
      .waitFor();
    assert.equal(await page.getByLabel("Revisión de envío").count(), 0);
    assert.match(
      await page.getByLabel("Mensaje de equipo").inputValue(),
      /Hola @luna/,
    );
    assert.equal(
      await page.getByText("Respuesta fixture", { exact: true }).count(),
      0,
    );
    assert.equal(await toolsSelect.inputValue(), "");
    await page.getByLabel("Mensaje de equipo").fill("Revisión");
    await toolsSelect.selectOption("a");
    await skillSelect.selectOption("skill-fixture");
    await b("@todos").click();
    await b("Revisar envío").click();
    await page
      .getByText(/Pendiente de envío/i)
      .first()
      .waitFor();
    await b("Confirmar revisión").click();
    await page.getByText("Respuesta fixture", { exact: true }).waitFor();
    assert.equal(await skillSelect.inputValue(), "");
    assert.equal(await toolsSelect.inputValue(), "");
    await page
      .getByText(/Lectura local autorizada/)
      .first()
      .waitFor();
    await page
      .getByText(/list_files.*109 B/)
      .first()
      .waitFor();
    assert.equal(
      await page.getByText("UNEXPECTED_PATH_SECRET", { exact: false }).count(),
      0,
    );
    await page
      .getByText(/Skill local: guia-fixture/)
      .first()
      .waitFor();
    assert.equal(
      await page
        .getByText(
          "REFERENCIA SKILL SINTÉTICA <img src=https://invalid.invalid/x>",
          { exact: true },
        )
        .count(),
      0,
    );
    await page.getByLabel("Mensaje de equipo").fill("Sin skill @luna");
    await b("Revisar envío").click();
    assert.equal(
      (await page.evaluate(() => window.calls))
        .filter((c) => c.op === "groupsTurnPreview")
        .at(-1).x.skillId,
      undefined,
    );
    await b("Cancelar vista previa").click();
    await page.getByText("Registrado", { exact: true }).waitFor();
    assert.equal(
      await page.locator(".team-md img,.team-md script,.team-md a").count(),
      0,
    );
    await b("Perfil de Luna fixture").click();
    await page
      .getByText("No aplica · recursos locales", { exact: true })
      .waitFor();
    await b("Perfil de Sol fixture").click();
    await page.getByText("Desconocida", { exact: true }).first().waitFor();
    await b("Perfil de Luna fixture").click();
    await page.getByText("test:local", { exact: true }).first().waitFor();
    await b("Actualizar catálogo").click();
    assert.ok(
      (await page.evaluate(() => window.calls)).some(
        (c) => c.op === "groupsCatalog",
      ),
    );
    for (const [width, height] of [
      [1280, 800],
      [990, 700],
    ]) {
      await page.setViewportSize({ width, height });
      const host = await page.locator(".alz-team-host").boundingBox();
      const panel = await page.locator(".team-panel").boundingBox();
      assert.ok(
        host &&
          panel &&
          Math.abs(host.width - panel.width) <= 1 &&
          Math.abs(host.height - panel.height) <= 1 &&
          panel.width >= width - 24,
        "TeamPanel debe cubrir el host flex nativo",
      );
      const box = await page.getByLabel("Mensaje de equipo").boundingBox();
      assert.ok(box && box.y + box.height <= height);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
    }
    const cliSkill = page.getByLabel(
      "Skill de tarea clásica para Sol fixture",
      { exact: true },
    );
    assert.equal(await cliSkill.inputValue(), "");
    assert.equal(
      await cliSkill.locator('option[value="bad-fixture"]').isDisabled(),
      true,
    );
    assert.equal(
      await cliSkill.locator('option[value="unknown-fixture"]').isDisabled(),
      true,
    );
    await b("Preparar tarea").click();
    await page
      .getByRole("alert")
      .getByText(/Falta proyecto Git vinculado/)
      .waitFor();
    assert.equal(await page.getByText(/Error invoking remote method/).count(),0);
    await b("Abrir Espacios").waitFor();
    await b("Abrir Proyectos").waitFor();
    assert.equal(
      (await page.evaluate(() => window.calls))
        .filter((c) => c.op === "groupsHandoffPreview")
        .at(-1).x.skillId,
      undefined,
      "Skill local nunca se hereda por CLI",
    );
    await b("Vincular espacio de esta sala").click(); await page.getByText("Espacio vinculado. Ya puedes preparar la tarea.").waitFor(); assert.equal(await page.evaluate(()=>window.unlinked),false);
    await cliSkill.selectOption("skill-fixture");
    await page.evaluate(() => (window.skillChanged = true));
    await b("Preparar tarea").click();
    await page
      .getByRole("alert")
      .getByText(/Skill CLI modificada o ausente/)
      .waitFor();
    assert.equal(await cliSkill.inputValue(), "");
    assert.equal(
      await cliSkill.locator('option[value="skill-fixture"]').isDisabled(),
      true,
    );
    await page.evaluate(() => (window.skillChanged = false));
    await b("Actualizar salas").click();
    await cliSkill.selectOption("skill-fixture");
    await b("Preparar tarea").click();
    await page.getByText("Objetivo clásico fixture", { exact: true }).waitFor();
    await page.getByText("Proyecto Git fixture", { exact: true }).waitFor();
    await page
      .getByLabel("Instrucciones exactas de la skill CLI")
      .getByText(
        "REFERENCIA SKILL SINTÉTICA <img src=https://invalid.invalid/x>",
        { exact: true },
      )
      .waitFor();
    assert.equal(await page.locator(".team-preview img").count(), 0);
    assert.equal(
      (await page.evaluate(() => window.calls)).filter(
        (c) => c.op === "groupsHandoffConfirm",
      ).length,
      0,
    );
    await b("Cancelar preparación").click();
    await page
      .getByLabel("Preparación de tarea clásica")
      .waitFor({ state: "hidden" });
    assert.equal(await cliSkill.inputValue(), "");
    assert.equal(await b("Abrir tarea").count(), 0);
    await page.evaluate(() => (window.denyHandoff = true));
    await cliSkill.selectOption("skill-fixture");
    await b("Preparar tarea").click();

    await b("Crear borrador local").click();
    await page
      .getByRole("alert")
      .getByText(/Confirmación clásica denegada/)
      .waitFor();
    assert.equal(
      await page.getByLabel("Preparación de tarea clásica").count(),
      0,
    );
    assert.equal(await b("Abrir tarea").count(), 0);
    assert.equal(await cliSkill.inputValue(), "");
    await cliSkill.selectOption("skill-fixture");
    await b("Preparar tarea").click();

    await b("Crear borrador local").click();
    await b("Abrir tarea").waitFor();
    await page
      .getByText(/Razonamiento solicitado: high/)
      .first()
      .waitFor();
    await page
      .getByText(/Skill CLI: guia-fixture/)
      .first()
      .waitFor();
    assert.equal(
      await page
        .getByText(
          "REFERENCIA SKILL SINTÉTICA <img src=https://invalid.invalid/x>",
          { exact: true },
        )
        .count(),
      0,
    );
    assert.equal(await b("Preparar tarea").count(), 0);
    await b("Abrir tarea").click();
    assert.equal(
      await page.evaluate(() => window.classicTask),
      "task-fixture-unique",
    );
    const before = await page.evaluate(() => window.calls);
    assert.equal(
      before.filter((c) => c.op === "groupsHandoffExecute").length,
      0,
    );
    assert.equal(before.filter((c) => c.op === "groupsHandoffStop").length, 0);
    const catalogCount = before.filter((c) => c.op === "groupsCatalog").length;
    await b("Autorizar ejecución").click();
    await page.getByText(/Ejecución no autorizada/).waitFor();
    assert.equal(await b("Autorizar ejecución").isEnabled(), true);
    await b("Autorizar ejecución").click();
    await page.getByText("Panel clásico · En curso", { exact: true }).waitFor();
    assert.equal(await b("Autorizar ejecución").count(), 0);
    await b("Detener tarea").click();
    await page
      .getByRole("status")
      .getByText(/Parada solicitada/)
      .waitFor();
    await page.getByText("Panel clásico · Pausada", { exact: true }).waitFor();
    assert.equal(await b("Detener tarea").count(), 0);
    const terminalReads = (await page.evaluate(() => window.calls)).filter(
      (c) => c.op === "groupsRoomRead",
    ).length;
    await page.waitForTimeout(1400);
    assert.equal(
      (await page.evaluate(() => window.calls)).filter(
        (c) => c.op === "groupsRoomRead",
      ).length,
      terminalReads,
      "El polling debe detenerse al observar terminal",
    );
    const after = await page.evaluate(() => window.calls);
    assert.equal(
      after.filter((c) => c.op === "groupsHandoffExecute").length,
      2,
    );
    assert.equal(after.filter((c) => c.op === "groupsHandoffStop").length, 1);
    assert.equal(
      after.filter((c) => c.op === "groupsCatalog").length,
      catalogCount,
    );
    assert.ok(
      after.filter((c) => c.op === "groupsRoomRead").length >
        before.filter((c) => c.op === "groupsRoomRead").length + 2,
    );
    await page.evaluate(() => window.classicResult());
    await b("Actualizar salas").click();
    await page
      .getByText("Registro del panel clásico", { exact: true })
      .waitFor();
    assert.equal(await page.locator(".team-stream img").count(), 0);
    assert.equal(await page.locator(".team-message").count(), 2);
    await skillSelect.selectOption("skill-fixture");
    await page.evaluate(() => (window.skillChanged = true));
    await page.getByLabel("Mensaje de equipo").fill("Comprobar skill @luna");
    await b("Revisar envío").click();
    await page
      .getByRole("alert")
      .getByText(/Skill modificada o ausente/)
      .waitFor();
    assert.equal(await skillSelect.inputValue(), "");
    assert.equal(
      await skillSelect.locator('option[value="skill-fixture"]').isDisabled(),
      true,
    );
    await page.evaluate(() => window.parallelDrafts());
    await b("Actualizar salas").click();
    const primaryCard = page
      .locator(".team-target")
      .filter({ hasText: "Sol fixture" });
    const secondCard = page
      .locator(".team-target")
      .filter({ hasText: "Otro fixture" });
    await secondCard
      .getByRole("button", { name: "Autorizar ejecución", exact: true })
      .waitFor();
    await primaryCard
      .getByRole("button", { name: "Autorizar ejecución", exact: true })
      .click();
    await primaryCard
      .getByText("Panel clásico · En curso", { exact: true })
      .waitFor();
    assert.equal(
      await secondCard
        .getByRole("button", { name: "Autorizar ejecución", exact: true })
        .isEnabled(),
      false,
    );
    assert.equal(await modeSelect.isEnabled(), false);
    await primaryCard
      .getByRole("button", { name: "Detener tarea", exact: true })
      .click();
    await primaryCard
      .getByText("Panel clásico · Pausada", { exact: true })
      .waitFor();
    await page.evaluate(() => (window.policyFail = "stale"));
    await modeSelect.selectOption("parallel");
    await page
      .getByRole("alert")
      .getByText(/Política desactualizada/)
      .waitFor();
    assert.equal(await modeSelect.inputValue(), "serial");
    await page.evaluate(() => (window.policyFail = "deny"));
    await modeSelect.selectOption("parallel");
    await page
      .getByRole("status")
      .getByText(/Cambio de política no confirmado/)
      .waitFor();
    assert.equal(await modeSelect.inputValue(), "serial");
    await modeSelect.selectOption("parallel");
    await page.waitForFunction(
      () =>
        document.querySelector(
          'select[aria-label="Modo de ejecución del equipo"]',
        ).value === "parallel",
    );
    await primaryCard
      .getByRole("button", { name: "Autorizar ejecución", exact: true })
      .click();
    await primaryCard
      .getByText("Panel clásico · En curso", { exact: true })
      .waitFor();
    assert.equal(
      await secondCard
        .getByRole("button", { name: "Autorizar ejecución", exact: true })
        .isEnabled(),
      true,
    );
    const preSecond = (await page.evaluate(() => window.calls)).filter(
      (c) => c.op === "groupsHandoffExecute" && c.x.agentId === "other",
    ).length;
    assert.equal(preSecond, 0);
    await secondCard
      .getByRole("button", { name: "Autorizar ejecución", exact: true })
      .click();
    await secondCard
      .getByText("Panel clásico · En curso", { exact: true })
      .waitFor();
    await page
      .getByText("CLI 2/2 · local 0/1 · 0 reservas", { exact: true })
      .waitFor();
    await primaryCard
      .getByText("Panel clásico · En curso", { exact: true })
      .waitFor();
    assert.equal(
      (await page.evaluate(() => window.calls)).filter(
        (c) => c.op === "groupsHandoffExecute" && c.x.agentId === "other",
      ).length,
      1,
    );
    await secondCard
      .getByRole("button", { name: "Detener tarea", exact: true })
      .click();
    await secondCard
      .getByText("Panel clásico · Pausada", { exact: true })
      .waitFor();
    await primaryCard
      .getByText("Panel clásico · En curso", { exact: true })
      .waitFor();
    await primaryCard
      .getByRole("button", { name: "Detener tarea", exact: true })
      .click();
    await primaryCard
      .getByText("Panel clásico · Pausada", { exact: true })
      .waitFor();
    await b("Editar perfil").click();
    await page.getByLabel("Nombre visible").fill("Luna modificada");
    await page
      .getByText("Parámetros locales avanzados", { exact: true })
      .click();
    await b("Restablecer parámetros").click();
    await b("Guardar perfil").click();
    await b("Perfil de Luna modificada").waitFor();
    assert.equal(
      await page.evaluate(
        () =>
          window.calls.filter((c) => c.op === "groupsAgentUpdate").at(-1).x
            .patch.localConfig,
      ),
      null,
    );
    await b("Editar perfil").click();
    await page
      .getByText("Parámetros locales avanzados", { exact: true })
      .click();
    await b("Verificar modelo").click();
    await page.getByLabel("Contexto (tokens)", { exact: true }).fill("10000");
    await page.getByLabel("Modelo", { exact: true }).selectOption("test:other");
    await b("Guardar perfil").click();
    await page.getByText(/Perfil guardado/).waitFor();
    assert.equal(
      await page.evaluate(
        () =>
          window.calls.filter((c) => c.op === "groupsAgentUpdate").at(-1).x
            .patch.localConfig,
      ),
      null,
    );
    await b("Crear agente").click();
    await page.getByLabel("Nombre visible").fill("Vega fixture");
    await page.getByLabel("Alias sin @").fill("vega");
    await page.getByLabel("Modelo", { exact: true }).selectOption("test:local");
    await b("Guardar perfil").click();
    await b("Perfil de Vega fixture").waitFor();
    await b("Crear agente").click();
    await page.getByLabel("Nombre visible").fill("Antigravity fixture");
    await page.getByLabel("Alias sin @").fill("antigravity");
    assert.equal(
      await page
        .getByLabel("Motor", { exact: true })
        .locator('option[value="claude"]')
        .isDisabled(),
      true,
    );
    await page.getByLabel("Motor", { exact: true }).selectOption("agy");
    await page
      .getByLabel("Modelo", { exact: true })
      .selectOption("agy-fixture-low");
    await page.getByText("Razonamiento CLI avanzado", { exact: true }).click();
    await page.evaluate(() => (window.badCliMeta = true));
    await b("Consultar capacidad CLI").click();
    await page
      .getByRole("status")
      .getByText(/Capacidad de razonamiento no verificada/)
      .waitFor();
    assert.equal(
      await page.getByLabel("Razonamiento CLI", { exact: true }).isEnabled(),
      false,
    );
    await page.evaluate(() => (window.badCliMeta = false));
    await b("Consultar capacidad CLI").click();
    await page
      .getByLabel("Razonamiento CLI", { exact: true })
      .selectOption("high");
    assert.equal(
      await page.getByLabel("Modelo", { exact: true }).inputValue(),
      "agy-fixture-high",
    );
    await b("Guardar perfil").click();
    await b("Perfil de Antigravity fixture").waitFor();
    assert.deepEqual(
      await page.evaluate(
        () =>
          window.calls.filter((c) => c.op === "groupsAgentCreate").at(-1).x
            .cliConfig,
      ),
      { engine: "agy", model: "agy-fixture-high", effort: "high" },
    );
    await b("Editar perfil").click();
    await page.getByText("Razonamiento CLI avanzado", { exact: true }).click();
    await page.evaluate(() => (window.cliUnknown = true));
    await b("Consultar capacidad CLI").click();
    await page
      .getByRole("status")
      .getByText(/Capacidad de razonamiento no verificada/)
      .waitFor();
    assert.equal(await b("Guardar perfil").isEnabled(), false);
    await page
      .getByLabel("Modelo", { exact: true })
      .selectOption("agy-fixture-low");
    await b("Guardar perfil").click();
    await page.getByText(/Perfil guardado/).waitFor();
    assert.equal(
      await page.evaluate(
        () =>
          window.calls.filter((c) => c.op === "groupsAgentUpdate").at(-1).x
            .patch.cliConfig,
      ),
      null,
    );
    assert.equal(
      (await page.evaluate(() => window.calls)).some((c) =>
        c.op.startsWith("browser"),
      ),
      false,
    );
    await b("Navegador").click();
    await page.getByRole("dialog", { name: "Navegador Obscura" }).waitFor();
    await page.getByText("No instalado", { exact: true }).waitFor();
    assert.equal(await b("Prueba de laboratorio").isDisabled(), true);
    await b("Cerrar navegador").click();
    await (await revealOrbit(page,"IA local")).click();
    assert.equal(await page.evaluate(() => window.classic), 7);
    const calls = await page.evaluate(() => window.calls);
    assert.equal(calls.filter((c) => c.op === "groupsTurnConfirm").length, 2);
    assert.equal(calls.filter((c) => c.op === "groupsPreviewCancel").length, 5);
    assert.equal(
      calls.filter((c) => c.op === "groupsHandoffConfirm").length,
      2,
    );
    assert.equal(calls.filter((c) => c.op === "groupsHandoffCancel").length, 1);
    assert.equal(
      calls.some((c) => ["run", "reply", "groupsTurnStart"].includes(c.op)),
      false,
    );
    assert.equal(
      JSON.stringify(calls).includes("UNEXPECTED_PATH_SECRET"),
      false,
      "La proyección de recibos no se reenvía en IPC",
    );
    // Synthetic hybrid: exact newest turn, historical CLI cards remain blocked.
    await page.evaluate(() => window.startHybrid());
    await b("Actualizar salas").click();
    const hybridCard = page
      .locator(".team-target")
      .filter({ hasText: "Sol hybrid" });
    const hybridPrepare = hybridCard.getByRole("button", {
      name: "Preparar tarea",
      exact: true,
    });
    await hybridPrepare.waitFor();
    await page.waitForFunction(
      () =>
        !Array.from(document.querySelectorAll(".team-target"))
          .find((e) => e.textContent.includes("Sol hybrid"))
          .querySelector("button").disabled,
    );
    await page
      .getByText("CLI 0/2 · local 1/1 · 0 reservas", { exact: true })
      .waitFor();
    assert.equal(await modeSelect.isDisabled(), true);
    assert.equal(await b("Editar perfil").isDisabled(), true);
    assert.equal(await b("Crear agente").isDisabled(), true);
    assert.equal(await page.getByLabel("Mensaje de equipo").isDisabled(), true);
    const older = page.locator(".team-older > summary");
    if (
      (await older.count()) &&
      !(await older.evaluate((el) => el.parentElement.open))
    )
      await older.click();
    assert.equal(
      await primaryCard
        .getByRole("button", { name: "Autorizar ejecución", exact: true })
        .isDisabled(),
      true,
    );
    // Low RAM/eligibility loss before preview -> no mutation.
    await page.evaluate(() => (window.hybridBlocked = true));
    await page.waitForFunction(
      () =>
        Array.from(document.querySelectorAll(".team-target"))
          .find((e) => e.textContent.includes("Sol hybrid"))
          .querySelector("button").disabled,
    );
    assert.equal(await hybridPrepare.isDisabled(), true);
    await page.evaluate(() => (window.hybridBlocked = false));
    await page.waitForFunction(
      () =>
        !Array.from(document.querySelectorAll(".team-target"))
          .find((e) => e.textContent.includes("Sol hybrid"))
          .querySelector("button").disabled,
    );
    await hybridPrepare.click();
    await b("Crear borrador local").waitFor();
    // Revoke while review visible, no automatic consent or retry.
    await page.evaluate(() => (window.hybridBlocked = true));
    await page.getByText(/Disponibilidad híbrida revocada/).waitFor();
    assert.equal(await b("Crear borrador local").isDisabled(), true);
    await b("Cancelar preparación").click();
    await page.evaluate(() => (window.hybridBlocked = false));
    await page.waitForFunction(
      () =>
        !Array.from(document.querySelectorAll(".team-target"))
          .find((e) => e.textContent.includes("Sol hybrid"))
          .querySelector("button").disabled,
    );
    await hybridPrepare.click();
    await b("Crear borrador local").click();
    const hybridRun = hybridCard.getByRole("button", {
      name: "Autorizar ejecución",
      exact: true,
    });
    await hybridRun.waitFor();
    assert.equal(await hybridRun.isEnabled(), true);
    await page.evaluate(() => (window.hybridBlocked = true));
    await page.waitForFunction(() => {
      const h = Array.from(document.querySelectorAll(".team-target")).find(
        (e) => e.textContent.includes("Sol hybrid"),
      );
      return Array.from(h.querySelectorAll("button")).find((b) =>
        b.textContent.includes("Autorizar"),
      ).disabled;
    });
    await page.evaluate(() => (window.hybridBlocked = false));
    await page.waitForFunction(() => {
      const h = Array.from(document.querySelectorAll(".team-target")).find(
        (e) => e.textContent.includes("Sol hybrid"),
      );
      return !Array.from(h.querySelectorAll("button")).find((b) =>
        b.textContent.includes("Autorizar"),
      ).disabled;
    });
    await hybridRun.click();
    await page
      .getByText("CLI 1/2 · local 1/1 · 0 reservas · híbrido activo", {
        exact: true,
      })
      .waitFor();
    await hybridCard
      .getByRole("button", { name: "Detener tarea", exact: true })
      .click();
    await hybridCard
      .getByText("Panel clásico · Pausada", { exact: true })
      .waitFor();
    await page
      .getByText("CLI 0/2 · local 1/1 · 0 reservas", { exact: true })
      .waitFor();
    // Reverse direction: local STOP leaves the independently approved CLI running.
    await hybridRun.click();
    await page
      .getByText("CLI 1/2 · local 1/1 · 0 reservas · híbrido activo", {
        exact: true,
      })
      .waitFor();
    await b("Detener local").click();
    await page
      .getByText("CLI 1/2 · local 0/1 · 0 reservas", { exact: true })
      .waitFor();
    await hybridCard
      .getByText("Panel clásico · En curso", { exact: true })
      .waitFor();
    assert.equal(await modeSelect.isDisabled(), true);
    await hybridCard
      .getByRole("button", { name: "Detener tarea", exact: true })
      .click();
    await page
      .getByText("CLI 0/2 · local 0/1 · 0 reservas", { exact: true })
      .waitFor();
    assert.deepEqual(
      (await page.evaluate(() => window.calls))
        .filter(
          (c) =>
            c.op === "groupsHandoffExecute" && c.x.turnId === "turn-hybrid",
        )
        .map((c) => c.x),
      [
        {
          roomId: "room",
          turnId: "turn-hybrid",
          agentId: "b",
          taskId: "task-hybrid",
        },
        {
          roomId: "room",
          turnId: "turn-hybrid",
          agentId: "b",
          taskId: "task-hybrid",
        },
      ],
    );
    assert.deepEqual(
      (await page.evaluate(() => window.calls))
        .filter(
          (c) => c.op === "groupsHandoffStop" && c.x.turnId === "turn-hybrid",
        )
        .map((c) => c.x),
      [
        {
          roomId: "room",
          turnId: "turn-hybrid",
          agentId: "b",
          taskId: "task-hybrid",
        },
        {
          roomId: "room",
          turnId: "turn-hybrid",
          agentId: "b",
          taskId: "task-hybrid",
        },
      ],
    );
    assert.equal(
      (await page.evaluate(() => window.calls)).filter(
        (c) => c.op === "groupsTurnCancel" && c.x.id === "turn-hybrid",
      ).length,
      1,
    );
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    console.log(
      "PASS synthetic group UI: mount inert, mention/preview/cancel/native-denial/confirm and profile create/update, profile, CLI pending, quota unknown, safe markdown, 1280/990, exact classic Execute deny/accept + local-only polling + STOP + explicit verified local-only skill preview/denial/cancel/history/reset and changed/missing disabled + independent CLI skill exact preview/cancel/denial/receipt/no implicit forwarding + one local read-tools selection, wrong scope rejected, consent reset, bounded receipt metadata and no content forwarding + local profile manual inspect/bounds/save/reload/reset/model switch and authorized effective parameters with read-tool override + CLI cached reasoning stale/unknown, Codex exact requested effort, Agy sibling variants and Claude disabled, malformed Codex capability and mismatched Agy family rejected + serial default, stale/denied policy, two independent overlapping CLI approvals with exact individual STOP + exact local/CLI hybrid, low-RAM/revoked review and Run gates, independently stopped each direction.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.stack || e.message);
  process.exitCode = 1;
});
