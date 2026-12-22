import { test, expect } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { report, trayLine } from "../core/reports.cjs";
import { weeklyPace } from "../reports.tsx";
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
test("weeklyPace calcula ritmo semanal, estado y presupuesto diario", () => {
  const DAY = 86400000;
  const now = 1_800_000_000_000;
  expect(
    weeklyPace({ window: "5 h", remaining: 50, reset: now + 2 * DAY }, now),
  ).toBeNull();
  expect(
    weeklyPace({ window: "5h", remaining: 50, reset: now + 2 * DAY }, now),
  ).toBeNull();
  expect(
    weeklyPace({ window: "weekly", remaining: 50, reset: null }, now),
  ).toBeNull();
  expect(
    weeklyPace({ window: "weekly", remaining: 50, reset: now - 1000 }, now),
  ).toBeNull();

  const over = weeklyPace(
    { window: "Semanal", remaining: 55, reset: now + 5 * DAY },
    now,
  );
  expect(over).not.toBeNull();
  expect(over.status).toBe("over");
  expect(over.diff).toBeGreaterThan(16);
  expect(over.dailyRecommended).toBeCloseTo(11, 5);
  expect(over.lastDay).toBe(false);

  const under = weeklyPace(
    { window: "weekly", remaining: 85.5, reset: now + 5 * DAY },
    now,
  );
  expect(under).not.toBeNull();
  expect(under.status).toBe("under");
  expect(under.diff).toBeLessThan(-14);
  expect(under.dailyRecommended).toBeCloseTo(17.1, 5);
  expect(under.lastDay).toBe(false);

  const on = weeklyPace(
    { window: "weekly", remaining: 71, reset: now + 5 * DAY },
    now,
  );
  expect(on).not.toBeNull();
  expect(on.status).toBe("on");

  const last = weeklyPace(
    { window: "Semanal", remaining: 12, reset: now + 0.5 * DAY },
    now,
  );
  expect(last).not.toBeNull();
  expect(last.lastDay).toBe(true);
  expect(last.dailyRecommended).toBe(12);
});
