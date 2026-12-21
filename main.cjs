const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  nativeImage,
  Notification,
  ipcMain,
  dialog,
  shell,
  clipboard,
} = require("electron");
const path = require("node:path"),
  fs = require("node:fs");
const {
  store,
  link,
  git,
  inspect,
  memory,
  context,
  clean,
  checkpoint,
} = require("./core/store.cjs");
const { runner, prompt } = require("./core/runner.cjs");
const setup = require("./core/setup.cjs");
const { providers } = require("./core/providers.cjs");
let win,
  tray,
  s,
  r,
  quitting = false;
const ask = async (message, detail) =>
  (
    await dialog.showMessageBox(win, {
      type: "warning",
      message,
      detail,
      buttons: ["Volver", "Autorizar"],
      defaultId: 0,
      cancelId: 0,
    })
  ).response === 1;
function snapshot() {
  const rank = s.rank(),
    tasks = s.all("task"),
    projects = s.all("project");
  return {
    projects: projects.map((p) => ({
      ...p,
      connection: p.mcp ? s.get("connection", p.id) : null,
    })),
    tasks,
    rank,
    config: s.settings(),
    history: s.history(),
    revision:
      s.db.prepare("select max(seq) as seq from history").get().seq || 0,
    requests: s.all("request").filter((a) => !a.closed),
    dir: s.dir,
    providers: Object.keys(providers).map((id) => ({
      id,
      capabilities: providers[id].capabilities,
      ...s.get("provider", id),
      ...rank.find((x) => x.agent === id),
    })),
  };
}
const { report, trayLine } = require("./core/reports.cjs");
function navigate(page) {
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  win.webContents.send("navigate", page);
}
function menu() {
  const d = snapshot();
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Abrir panel", click: () => navigate(0) },
      { type: "separator" },
      ...d.providers.map((p) => ({
        label: trayLine(p),
        click: () => navigate(5),
      })),
      { type: "separator" },
      { label: "Ver historial", click: () => navigate(4) },
      ...(r.live.size
        ? [
            {
              label: "Detener ejecuciones (" + r.live.size + ")",
              click: () => r.stopAll(),
            },
          ]
        : []),
      { label: "Salir", click: () => app.quit() },
    ]),
  );
}
const busy = new Set();
async function handle(op, x = {}) {
  if (op === "download" && Object.hasOwn(setup.links, x.id))
    return shell.openExternal(setup.links[x.id]);
  if (op === "login") {
    if (
      !(await ask(
        "¿Iniciar sesión en " + x.id + "?",
        "Se abrirá el acceso oficial del proveedor. Usa tu suscripción personal.",
      ))
    )
      return false;
    await setup.login(x.id);
    await r.refresh(x.id, true);
    return true;
  }
  if (op === "newRepo") {
    const result = await dialog.showOpenDialog(win, {
      properties: ["openDirectory", "createDirectory"],
      title: "Elige dónde crear la nueva carpeta de equipo",
    });
    if (result.canceled) return false;
    return setup.initialize(s, result.filePaths[0]);
  }
  if (op === "report") return report(s.db, x.days);
  if (op === "state") return snapshot();
  if (op === "refresh") return r.update(true).then(menu);
  if (op === "stopAll") return r.stopAll();
  if (op === "config") {
    const v = x.thresholds;
    if (
      ![x.max, x.minutes, x.timeout].every(
        (n) => Number.isInteger(n) && n >= 1 && n <= 180,
      ) ||
      x.max > 4 ||
      !Array.isArray(v) ||
      v.length !== 4 ||
      !v.every(
        (n, i) => Number.isInteger(n) && n > 0 && n < (v[i - 1] ?? 101),
      ) ||
      !["Manual", "Semiautomático", "Automático"].includes(x.mode)
    )
      throw Error("Revisa los intervalos y los umbrales descendentes");
    s.log("", "Configuración", { note: x.mode });
    return s.set("config", "app", x);
  }
  if (op === "link") {
    const result = await dialog.showOpenDialog(win, {
      properties: ["openDirectory"],
      title: "Autorizar repositorio Git de confianza",
    });
    if (!result.canceled) return link(s, result.filePaths[0]);
    return;
  }
  if (op === "create") return s.create(x);
  if (op === "rank") return s.rank(x);
  if (op === "request") {
    const a = s.get("request", x.key);
    if (!a || a.closed || !s.get("project", a.project)?.mcp)
      throw Error("Solicitud cerrada");
    if (x.accept) {
      if (a.id && (r.live.has(a.id) || s.task(a.id).approved))
        throw Error("Primero pausa la tarea");
      if (["delegate_task", "request_code_review"].includes(a.name))
        s.create({
          project: a.project,
          goal: a.text,
          agent: a.agent,
          dep: a.id,
          type: a.id ? "Revisión" : "Desarrollo",
        });
      else if (a.name === "resume_task") await handle("run", { id: a.id });
      else
        await checkpoint(
          s,
          s.task(a.id),
          a.text,
          a.name === "handoff_task" ? a.agent : "",
        );
    }
    s.log(a.project, "MCP", {
      note: (x.accept ? "Aceptada " : "Rechazada ") + a.name,
    });
    return s.set("request", x.key, { ...a, closed: true });
  }
  const p = s.get("project", x.project || "");
  if (p) {
    if (op === "connect") {
      if (busy.has(p.id)) throw Error("Ya se está configurando este proyecto");
      busy.add(p.id);
      try {
        if (
          !(await ask(
            "¿Conectar Codex y Antigravity?",
            p.root +
              "\nSe autorizará MCP en este equipo. Otras sesiones de ambas CLI podrán leer cuotas, resultados, tareas y memoria del proyecto. Sustituye el registro agentbridge-" +
              p.id.slice(0, 8) +
              " si existe.",
          ))
        )
          return false;
        p.mcp = true;
        s.set("project", p.id, p);
        s.log(p.id, "MCP", { note: "Autorizado para lectura" });
        return await setup.connect(
          s,
          p,
          process.execPath,
          app.isPackaged
            ? path.join(process.resourcesPath, "mcp", "agentbridge-mcp.cjs")
            : path.join(__dirname, "agentbridge-mcp.cjs"),
        );
      } finally {
        busy.delete(p.id);
      }
    }
    if (op === "inspect")
      return {
        ...(await inspect(p.root)),
        state: fs.readFileSync(
          path.join(memory(s, p.id), "context", "STATE.md"),
          "utf8",
        ),
        context: context(s, p.id),
        memory: memory(s, p.id),
      };
    if (op === "memo") {
      fs.writeFileSync(
        path.join(memory(s, p.id), "context", "STATE.md"),
        clean(x.text),
      );
      s.log(p.id, "Memoria actualizada", {});
      return;
    }
    if (op === "mcp") {
      if (busy.has(p.id)) throw Error("Espera a que termine el registro");
      s.set("connection", p.id, null);
      if (
        !p.mcp &&
        !(await ask(
          "¿Permitir lecturas MCP?",
          "Los clientes configurados podrán leer cuotas, resultados y memoria de este proyecto.",
        ))
      )
        return;
      p.mcp = !p.mcp;
      if (!p.mcp)
        for (const a of s
          .all("request")
          .filter((a) => a.project === p.id && !a.closed))
          s.set("request", a.key, { ...a, closed: true });
      s.set("project", p.id, p);
      s.log(p.id, "MCP", { note: p.mcp ? "Activado" : "Revocado" });
      return;
    }
    if (op === "openProject") return shell.openPath(p.root);
  }
  const t = s.task(x.id);
  if (op === "pause" || op === "cancel")
    return r.stop(t.id, op === "pause" ? "Pausada" : "Cancelada");
  if (op === "copy") {
    clipboard.writeText(prompt(s, t));
    return;
  }
  if (op === "open" && t.dir) return shell.openPath(t.dir);
  if (op === "diff")
    return t.dir
      ? clean(
          (await git(
            t.dir,
            "diff",
            "--no-ext-diff",
            "--no-textconv",
            t.base,
            "--",
          )) +
            "\n" +
            (await inspect(t.dir)).changes,
        )
      : "Aún no hay worktree";
  if (busy.has(t.id) || r.live.has(t.id) || t.approved)
    throw Error("La tarea está ocupada");
  busy.add(t.id);
  try {
    if (op === "prepare") {
      if (t.dep && s.task(t.dep).status !== "Completada")
        throw Error("Dependencia sin completar");
      return await require("./core/store.cjs").worktree(s, t);
    }
    if (op === "reply") {
      const turns = x.turns ?? 1;
      if (![1, 2, 3].includes(turns)) throw Error("Número de turnos inválido");
      const previous = t.agent;
      require("./core/runner.cjs").prepareReply(t, x.target, x.text, x.mcp);
      t.flow =
        turns > 1
          ? {
              total: turns,
              step: 1,
              first: t.agent,
              model: t.model,
              text: t.reply,
            }
          : null;
      if (turns > 1) t.useBridge = false;
      if (t.useBridge && !s.get("project", t.project)?.mcp)
        throw Error("Primero autoriza MCP en Proyectos");
      if (
        !(await ask(
          turns > 1
            ? "¿Autorizar " +
                turns +
                " turnos alternos desde " +
                (t.agent === "agy" ? "Antigravity" : "Codex") +
                "?"
            : "¿Autorizar un turno de " +
                (t.agent === "agy" ? "Antigravity" : "Codex") +
                "?",
          t.reply +
            (turns > 1
              ? "\n\nAmbas CLI podrán usar sus sesiones y herramientas, consumir cuota y compartir automáticamente mensajes, código y contexto de esta carpeta durante el intercambio."
              : "\n\nLa CLI usará su sesión oficial y podrá leer el proyecto, usar herramientas y enviar contexto, incluido el último resultado, al proveedor. Puede consumir cuota. Sin traspaso automático.") +
            (t.useBridge
              ? " Incluye acceso de lectura al MCP del proyecto."
              : ""),
        ))
      )
        return false;
      if (s.task(t.id).updated !== t.updated)
        throw Error("La tarea ha cambiado. Revisa antes de enviar.");
      if (previous !== t.agent)
        s.log(t.project, "Traspaso", {
          id: t.id,
          goal: t.goal,
          agent: t.agent,
          from: previous,
          note: "Destino " + t.agent,
        });
      s.set("task", t.id, t);
      r.queue(t.id, false);
      return true;
    }
    if (op === "run") {
      const both = s.settings().mode === "Automático";
      if (
        await ask(
          "¿Autorizar esta tarea en " +
            (both ? "ambos proveedores" : t.agent) +
            "?",
          t.goal +
            "\n\nSolo para repositorios de confianza. La CLI podrá leer código, ejecutar herramientas y enviar contexto al proveedor. Verifica tu suscripción, desactiva créditos adicionales y revisa permisos y MCP en la CLI. El uso puede consumir cuota." +
            (both ? " Autoriza hasta tres traspasos automáticos." : ""),
        )
      )
        r.queue(t.id, both);
      return;
    }
    if (op === "checkpoint" || op === "handoff")
      return await checkpoint(s, t, x.note, op === "handoff" ? x.target : "");
    if (op === "complete") {
      if (
        await ask(
          "¿Marcar como completada?",
          "Confirma que revisaste el resultado y las pruebas.",
        )
      ) {
        await checkpoint(s, t, x.note);
        s.save(t, "Completada", "Confirmación manual");
      }
      return;
    }
    if (op === "integrate" && t.dir) {
      await require("./core/store.cjs").worktree(s, t);
      const root = s.get("project", t.project).root,
        before = await inspect(root),
        src = await inspect(t.dir);
      if (
        before.changes ||
        src.changes ||
        !before.branch ||
        /^(main|master|develop|production|release)(\/|$)/i.test(
          before.branch,
        ) ||
        src.branch !== t.branch
      )
        throw Error(
          "Se requieren ramas limpias y destino no protegido. Revisa y confirma tus cambios con Git.",
        );
      await git(root, "merge-base", "--is-ancestor", before.head, src.head);
      if (
        await ask(
          "¿Avanzar " + before.branch + " hasta " + src.head + "?",
          await git(root, "diff", "--stat", before.head, src.head),
        )
      ) {
        const now = await inspect(root);
        if (
          now.changes ||
          now.head !== before.head ||
          now.branch !== before.branch
        )
          throw Error("El destino ha cambiado");
        await git(root, "merge", "--ff-only", src.head);
        s.log(t.project, "Integración", { note: src.head });
      }
      return;
    }
    throw Error("Acción no disponible");
  } finally {
    busy.delete(t.id);
  }
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => win?.show());
  app.whenReady().then(() => {
    s = store(app.getPath("userData"));
    s.server = app.isPackaged
      ? path.join(process.resourcesPath, "mcp", "agentbridge-mcp.cjs")
      : path.join(__dirname, "agentbridge-mcp.cjs");
    r = runner(s, (body) => {
      if (Notification.isSupported())
        new Notification({ title: "AgentBridge", body }).show();
    });
    win = new BrowserWindow({
      width: 1320,
      height: 860,
      minWidth: 990,
      minHeight: 700,
      title: "AgentBridge",
      backgroundColor: "#101218",
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.webContents.session.setPermissionRequestHandler((_w, _p, cb) =>
      cb(false),
    );
    const page = path.join(__dirname, "dist", "index.html");
    ipcMain.handle("bridge", async (e, op, x) => {
      if (
        e.sender !== win.webContents ||
        e.senderFrame !== win.webContents.mainFrame ||
        e.senderFrame.url !== require("node:url").pathToFileURL(page).href
      )
        throw Error("Origen inválido");
      try {
        return await handle(op, x);
      } catch (err) {
        throw Error(
          err.cmd
            ? "Git no pudo completar la operación. Revisa el repositorio y las ramas."
            : clean(err.message),
        );
      }
    });
    win.loadFile(page);
    win.on("close", (e) => {
      if (!quitting && tray) {
        e.preventDefault();
        win.hide();
      }
    });
    app.on("activate", () => win.show());
    const icon = nativeImage.createFromPath(
      path.join(__dirname, "dist", "icon.png"),
    );
    tray = new Tray(icon.resize({ width: 18, height: 18 }));
    tray.setToolTip("AgentBridge");
    tray.on("click", () => win.show());
    menu();
    const poll = () => {
      r.update().then(menu);
      menu();
    };
    poll();
    setInterval(poll, 15000);
  });
  app.on("before-quit", (e) => {
    quitting = true;
    if (r?.live.size) {
      e.preventDefault();
      r.stopAll();
      setTimeout(() => app.quit(), 500);
    } else r?.stopAll();
  });
}
