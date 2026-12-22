import { test, expect, beforeEach, afterEach } from "vitest";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, delimiter } from "node:path";
import { spawnSync } from "node:child_process";
import {
  store,
  git,
  inspect,
  worktree,
  link,
  checkpoint,
  context,
  memory,
  clean,
} from "../core/store.cjs";
import { createRequire } from "node:module";
const {
  codexLimits,
  agyLimits,
  env,
  command,
  resolveCommand,
  sanitizeCliError,
  formatCodexError,
} = createRequire(import.meta.url)("../core/providers.cjs");
import { runner } from "../core/runner.cjs";
import {
  dispatch,
  tools,
  globalTools,
  dispatchGlobal,
} from "../agentbridge-mcp.cjs";
let dir, s, repo, p;
const make = (x = {}) =>
  s.create({ project: p.id, goal: "Objetivo", agent: "codex", ...x });
const stats = (remaining, at = Date.now(), reset = Date.now() + 3600000) => ({
  at,
  rows: [{ id: "one", remaining, reset }],
});
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "bridge-test-"));
  repo = join(dir, "repo");
  mkdirSync(repo);
  s = store(join(dir, "db"));
  await git(repo, "init", "-b", "main");
  await git(repo, "config", "user.name", "Test");
  await git(repo, "config", "user.email", "test@invalid");
  writeFileSync(join(repo, "file"), "original");
  await git(repo, "add", "file");
  await git(repo, "commit", "-m", "Initial");
  p = await link(s, repo);
});
afterEach(() => s.db.close());
test("Codex no duplica el bucket heredado y separa ventanas", () => {
  const g = {
    primary: { usedPercent: 35, resetsAt: 70 },
    secondary: { usedPercent: 100, windowDurationMins: 10080 },
  };
  const r = codexLimits({ rateLimits: g, rateLimitsByLimitId: { codex: g } });
  expect(r).toHaveLength(2);
  expect(r[0].reset).toBe(70000);
  expect(r[1].remaining).toBe(0);
  expect(
    codexLimits({ rateLimits: { primary: { usedPercent: -1 } } })[0].remaining,
  ).toBeNull();
});
test("grupos compartidos y esquema desconocido", () => {
  const bucket = {
    id: "shared",
    remaining_fraction: 0.72,
    reset_time: "2030-01-01T00:00:00Z",
  };
  const groups = ["A", "B"].map((name) => ({ name, buckets: [bucket] }));
  const rows = agyLimits({ command: { name: "usage", data: { groups } } });
  expect(rows).toHaveLength(1);
  expect(rows[0].remaining).toBe(72);
  expect(agyLimits({ unknown: true })).toEqual([]);
  expect(
    agyLimits({ groups: [{ name: "a", buckets: [{ id: "bad" }] }] })[0]
      .remaining,
  ).toBeNull();
});
test("ritmo, reinicio, desconexión y bloqueo preventivo", () => {
  const now = Date.now(),
    reset = now + 3600000;
  s.record("codex", stats(95, now - 3600000, reset));
  s.record("codex", stats(85, now, reset));
  expect(s.get("provider", "codex").rows[0].rate).toBe(10);
  s.record("codex", stats(100, now + 1000, reset + 1));
  expect(s.get("provider", "codex").rows[0].rate).toBeUndefined();
  expect(s.rank()[0].ready).toBe(true);
  s.record("codex", { at: now, error: "offline" });
  expect(s.rank().some((x) => x.ready)).toBe(false);
  expect(s.get("provider", "codex").rows[0].remaining).toBe(100);
  s.record("codex", stats(12));
  expect(s.rank({ complexity: 3 })[0].ready).toBe(false);
  s.record("codex", stats(90, now, now - 1));
  expect(s.rank()[0].ready).toBe(false);
});
test("persistencia, aislamiento, checkpoint recuperable y traspaso", async () => {
  writeFileSync(join(repo, "file"), "privado");
  const [a, b] = [make(), make()];
  await worktree(s, a);
  await worktree(s, b);
  writeFileSync(join(a.dir, "file"), "avance");
  writeFileSync(join(a.dir, ".env"), "TOKEN=ejemplo");
  await checkpoint(s, a, "Probar", "agy");
  expect(await git(a.dir, "show", a.ref + ":file")).toBe("avance");
  expect(await git(a.dir, "ls-tree", "--name-only", a.ref)).not.toContain(
    ".env",
  );
  expect(readFileSync(join(repo, "file"), "utf8")).toBe("privado");
  expect(readFileSync(join(b.dir, "file"), "utf8")).toBe("original");
  s.save(b, "En curso");
  s.db.close();
  s = store(join(dir, "db"));
  runner(s);
  expect(s.task(b.id).status).toBe("Interrumpida");
  expect(s.task(a.id).transfer.from).toBe("codex");
  expect(s.task(a.id).dir).toBe(a.dir);
});
test("conflictos Git impiden el checkpoint", async () => {
  const a = make();
  await worktree(s, a);
  writeFileSync(join(a.dir, "file"), "uno");
  await git(a.dir, "commit", "-am", "Uno");
  writeFileSync(join(repo, "file"), "dos");
  await git(repo, "commit", "-am", "Dos");
  await expect(git(a.dir, "merge", "main")).rejects.toThrow();
  expect((await inspect(a.dir)).conflicts).toBe("file");
  await expect(checkpoint(s, a)).rejects.toThrow(/conflictos/);
});
test("MCP impide lectura cruzada, campos extra y ejecución directa", () => {
  const t = make();
  expect(tools).toHaveLength(16);
  s.set("project", "otro", { id: "otro" });
  expect(() =>
    dispatch(s, "otro", true, "get_task_status", { id: t.id }),
  ).toThrow();
  expect(() =>
    dispatch(s, p.id, false, "get_quotas", { path: ".." }),
  ).toThrow();
  expect(() => dispatch(s, p.id, false, "resume_task", { id: t.id })).toThrow();
  expect(dispatch(s, p.id, true, "resume_task", { id: t.id }).status).toBe(
    "pending_approval",
  );
  expect(s.task(t.id).status).toBe("Pendiente");
  s.set("project", p.id, { ...p, mcp: true });
  const input =
    [
      {
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-11-25" },
      },
      { id: 2, method: "tools/list" },
      {
        id: 3,
        method: "tools/call",
        params: { name: "get_task_status", arguments: { id: t.id } },
      },
    ]
      .map((m) => JSON.stringify({ ...m, jsonrpc: "2.0" }))
      .join("\n") + "\n";
  const res = spawnSync(
    process.execPath,
    ["agentbridge-mcp.cjs", s.dir, p.id],
    { input, encoding: "utf8" },
  );
  expect(res.status).toBe(0);
  expect(res.stdout).toContain("Objetivo");
});
test("sin claves heredadas, sin autoaprobación ni créditos Google", () => {
  for (const key of [
    "OPENAI_API_KEY",
    "GOOGLE_API_KEY",
    "GEMINI_API_KEY",
    "ANTHROPIC_API_KEY",
  ])
    expect(env[key]).toBeUndefined();
  expect(command({ agent: "agy" }, "hola").args).toContain(
    '{"useG1Credits":false}',
  );
  expect(command({ agent: "codex" }, "hola").args).toContain(
    'forced_login_method="chatgpt"',
  );
  expect(clean("token=valor")).not.toContain("valor");
  writeFileSync(join(memory(s, p.id), "context", "STATE.md"), "abc\nabc");
  expect(context(s, p.id)).toBe("abc");
});
test("límite inesperado → checkpoint → proveedor autorizado sin duplicar la tarea", async () => {
  const pathKey = Object.keys(env).find((k) => /^path$/i.test(k)) || "PATH";
  const old = env[pathKey];
  env[pathKey] = dir + delimiter + old;
  const cli = `#!/usr/bin/env node
 const args=process.argv.slice(2)
 if(args.includes('--version'))console.log('1.6.1')
 else if(args.includes('app-server')){
 require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
 const {id,method}=JSON.parse(line)
 if(!id)return
 const result={'account/read':{account:{type:'chatgpt'}},'account/rateLimits/read':{rateLimits:{primary:{usedPercent:10}}},'model/list':{data:[]}}[method]||{}
 console.log(JSON.stringify({id,result}))})
 }else if(args.includes('exec')){require('fs').writeFileSync('file','avance');console.error('usage limit');process.exitCode=1}
 else if(args.includes('usage'))console.log(JSON.stringify({groups:[{name:'A',buckets:[{id:'quota',remaining_fraction:.85}]}]}))
 else if(args.includes('models'))console.log('test-model')
 else if(args.includes('-p'))console.log(JSON.stringify({status:'SUCCESS',response:require('fs').readFileSync('file','utf8')}))
 `;
  for (const id of ["codex", "agy"]) {
    if (process.platform === "win32") {
      writeFileSync(join(dir, id + ".js"), cli);
      writeFileSync(
        join(dir, id + ".cmd"),
        `@echo off\r\nnode "%~dp0\\${id}.js" %*\r\n`,
      );
    } else {
      writeFileSync(join(dir, id), cli, { mode: 0o700 });
    }
  }
  try {
    s.set("config", "app", { mode: "Automático", max: 1 });
    const t = make();
    const r = runner(s);
    await r.refresh("agy", true);
    r.queue(t.id, true);
    expect(() => r.queue(t.id, true)).toThrow();
    await expect
      .poll(() => s.task(t.id).status, { timeout: 8000 })
      .toBe("Completada");
    expect(s.task(t.id).result).toBe("avance");
    expect(s.task(t.id).hops).toBe(1);
  } finally {
    env[pathKey] = old;
  }
}, 12000);
test("rechaza cadenas de delegación ilimitadas y modelos no observados", () => {
  let a = make();
  for (let n = 0; n < 8; n++) a = make({ dep: a.id });
  expect(() => make({ dep: a.id })).toThrow();
  expect(() => make({ model: "unlisted" })).toThrow();
});
test("pendiente con dependencia, cancelar cola y detener todo", () => {
  const a = make(),
    b = make({ dep: a.id }),
    r = runner(s);
  r.queue(b.id, false);
  expect(s.task(b.id).status).toBe("En cola");
  r.stopAll();
  expect(s.task(b.id).status).toBe("Pausada");
  expect(r.live.size).toBe(0);
});
test('respuesta cambia de proveedor y recupera la sesión original sin compartir su identificador',()=>{
 const {prepareReply,prompt}=createRequire(import.meta.url)('../core/runner.cjs')
 const t=make()
 Object.assign(t,{session:'codex-session',status:'Completada',result:'Pregunta pendiente'})
 prepareReply(t,'agy','Confirma la recepción',true)
 expect(t.session).toBe('')
 expect(t.useBridge).toBe(false)
 expect(prompt(s,t)).toContain('Confirma la recepción')
 expect(prompt(s,t)).toContain('Pregunta pendiente')
 t.session='google-session';t.result='Recibido'
 prepareReply(t,'codex','Revisa la respuesta',true)
 expect(t.session).toBe('codex-session')
 expect(t.messages).toHaveLength(4)
 expect(t.useBridge).toBe(true)
 expect(()=>prepareReply(t,'codex','',false)).toThrow()
})
test('MCP de Codex solo se añade por solicitud y limita las herramientas',()=>{
 const t=make()
 expect(command(t,'hola').args.join(' ')).not.toContain('mcp_servers')
 const args=command(t,'hola',['/app/server','/datos',p.id]).args.join(' ')
 expect(args).toContain('get_project_context')
 expect(args).not.toContain('delegate_task')
 expect(args).toContain('--ignore-user-config')
})
test("resolveCommand resuelve ejecutables y shims .cmd de npm sin shell en Windows", () => {
  if (process.platform !== "win32") return;
  const binDir = join(dir, "winbin");
  mkdirSync(binDir, { recursive: true });
  const fakeExe = join(binDir, "native.exe");
  writeFileSync(fakeExe, "");
  expect(resolveCommand("native", ["--version"], { PATH: binDir })).toEqual({
    file: fakeExe,
    args: ["--version"],
    env: { PATH: binDir },
  });
  const nodeExe = join(binDir, "node.exe");
  writeFileSync(nodeExe, "");
  const toolScript = join(binDir, "node_modules", "pkg", "bin", "tool.js");
  mkdirSync(join(binDir, "node_modules", "pkg", "bin"), { recursive: true });
  writeFileSync(toolScript, "");
  writeFileSync(
    join(binDir, "tool.cmd"),
    '@ECHO off\r\n"%_prog%" "%dp0%\\node_modules\\pkg\\bin\\tool.js" %*\r\n',
  );
  expect(resolveCommand("tool", ["arg1"], { PATH: binDir })).toEqual({
    file: nodeExe,
    args: [toolScript, "arg1"],
    env: { PATH: binDir },
  });
  const arch = process.arch === "arm64" ? "arm64" : "x64";
  const triple =
    arch === "arm64" ? "aarch64-pc-windows-msvc" : "x86_64-pc-windows-msvc";
  const codexPkg = join(binDir, "node_modules", "@openai", "codex");
  const codexScript = join(codexPkg, "bin", "codex.js");
  const codexNative = join(
    codexPkg,
    "node_modules",
    "@openai",
    "codex-win32-" + arch,
    "vendor",
    triple,
    "bin",
    "codex.exe",
  );
  mkdirSync(join(codexPkg, "bin"), { recursive: true });
  mkdirSync(
    join(
      codexPkg,
      "node_modules",
      "@openai",
      "codex-win32-" + arch,
      "vendor",
      triple,
      "bin",
    ),
    { recursive: true },
  );
  writeFileSync(codexScript, "");
  writeFileSync(codexNative, "");
  writeFileSync(
    join(binDir, "codex.cmd"),
    '@ECHO off\r\n"%_prog%" "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n',
  );
  const resolvedCodex = resolveCommand("codex", ["--version"], {
    PATH: binDir,
  });
  expect(resolvedCodex.file).toBe(codexNative);
  expect(resolvedCodex.args).toEqual(["--version"]);
  expect(resolvedCodex.env.CODEX_MANAGED_BY_NPM).toBe("1");
  expect(resolvedCodex.env.CODEX_MANAGED_PACKAGE_ROOT).toBe(codexPkg);
  expect(
    resolveCommand("nonexistent-cli-xyz", ["--version"], { PATH: binDir }),
  ).toEqual({
    file: "nonexistent-cli-xyz",
    args: ["--version"],
    env: { PATH: binDir },
  });
});
test("MCP global respeta permisos, cuotas críticas y envía mensajes a Codex", async () => {
  expect(globalTools(false).map((t) => t.name)).not.toContain("send_to_codex");
  expect(globalTools(true).map((t) => t.name)).toContain("send_to_codex");
  const projects = await dispatchGlobal(s, false, "list_projects", {});
  expect(projects.some((x) => x.id === p.id)).toBe(true);
  await expect(
    dispatchGlobal(s, false, "send_to_codex", { message: "hola" }),
  ).rejects.toThrow();
  s.record("codex", stats(2));
  await expect(
    dispatchGlobal(s, true, "send_to_codex", { message: "hola" }),
  ).rejects.toThrow(/umbral crítico/i);
  s.record("codex", stats(90));
  const pathKey = Object.keys(env).find((k) => /^path$/i.test(k)) || "PATH";
  const old = env[pathKey];
  const mockBin = join(dir, "mock-codex-global");
  mkdirSync(mockBin, { recursive: true });
  const script = `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes("exec")) {
  let msg = "";
  process.stdin.setEncoding("utf8").on("data", (d) => (msg += d)).on("end", () => {
    console.log(JSON.stringify({ type: "thread.started", thread_id: "sess-123" }));
    console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "ECO:" + msg.trim() } }));
    console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 5, output_tokens: 7 } }));
  });
}
`;
  if (process.platform === "win32") {
    writeFileSync(join(mockBin, "codex.js"), script);
    writeFileSync(
      join(mockBin, "codex.cmd"),
      '@echo off\r\nnode "%~dp0\\codex.js" %*\r\n',
    );
  } else {
    writeFileSync(join(mockBin, "codex"), script, { mode: 0o700 });
  }
  env[pathKey] = mockBin + delimiter + old;
  try {
    const res = await dispatchGlobal(s, true, "send_to_codex", {
      message: "Prueba directa",
    });
    expect(res.ok).toBe(true);
    expect(res.reply).toBe("ECO:Prueba directa");
    expect(res.session).toBe("sess-123");
    expect(res.usage).toEqual({ input_tokens: 5, output_tokens: 7 });
    expect(s.history().some((h) => h.kind === "Mensaje Codex")).toBe(true);
  } finally {
    env[pathKey] = old;
  }
});
test("formatCodexError y sanitizeCliError muestran errores claros y redactan secretos", () => {
  expect(
    formatCodexError(
      "\x1b[31mERROR\x1b[0m thread-store conflict: thread abc already has an active writer",
      1,
    ),
  ).toMatch(/escritor activo/i);
  expect(
    formatCodexError(
      "Error: thread/resume failed: no rollout found for thread id 0000",
      1,
    ),
  ).toMatch(/no se encontró la sesión/i);
  const redacted = formatCodexError(
    [
      "WARNING: failed to clean up stale arg0 temp dirs: Acceso denegado. (os error 5)",
      "WARNING: proceeding, even though we could not create PATH aliases: Acceso denegado.",
      "Error: fallo remoto token=secreto123 clave sk-1234567890abcdef",
    ].join("\n"),
    1,
  );
  expect(redacted).toContain("Codex no completó la respuesta · Error: fallo remoto");
  expect(redacted).not.toContain("secreto123");
  expect(redacted).not.toContain("sk-1234567890abcdef");
  expect(redacted).toContain("[oculto]");
  expect(
    sanitizeCliError(
      "WARNING: failed to clean up stale arg0 temp dirs: x\nWARNING: proceeding, even though we could not create PATH aliases: y",
    ),
  ).toBe("");
});
