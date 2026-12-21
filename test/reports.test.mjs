import { test, expect } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { report, trayLine } from "../core/reports.cjs";
test("ventanas, renovación y actividad anterior a las últimas 500 consultas", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "create table history(seq integer primary key, at integer,kind text,project text,data text)",
  );
  const insert = db.prepare(
    "insert into history(at,kind,project,data) values(?,?,?,?)",
  );
  const now = Date.now();
  insert.run(now - 86400001, "Error", "p", "{}");
  insert.run(now - 60000, "Pendiente", "p", '{"id":"a"}');
  for (let i = 0; i < 600; i++) {
    insert.run(
      now - 5000 + i,
      "Cuota",
      "",
      JSON.stringify({
        agent: "agy",
        rows: [
          {
            id: "one",
            window: "weekly",
            group: "Gemini",
            remaining: i < 300 ? 80 : i < 400 ? 68 : 98,
            reset: i < 400 ? now : now + 200,
          },
        ],
      }),
    );
  }
  const r = report(db, 1, now);
  expect(r.events.map((e) => e.kind)).toEqual([
    "Cambio de renovación",
    "Cambio de cuota",
    "Pendiente",
  ]);
  expect(r.series[0]).toMatchObject({
    initial: 80,
    last: 98,
    min: 68,
    drop: 12,
    count: 600,
    renewals: 1,
  });
  expect(report(db, 7, now).events.at(-1).kind).toBe("Error");
  expect(() => report(db, 0)).toThrow();
  db.close();
});
test("menú usa la ventana más restrictiva y descarta datos caducados", () => {
  const p = {
    id: "codex",
    at: 10,
    rows: [
      { window: "5 h", remaining: 90 },
      { window: "weekly", remaining: 77 },
    ],
  };
  expect(trayLine(p)).toBe("Codex · 77 % restante · Semanal");
  expect(trayLine({ ...p, stale: true })).toContain("Actualizar cuota");
  expect(trayLine({ id: "agy" })).toBe("Antigravity · Sin datos");
});
