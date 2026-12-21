const label = (id) => (id === "agy" ? "Antigravity" : "Codex");
function windowName(w) {
  return (
    {
      weekly: "Semanal",
      daily: "Diaria",
      primary: "Principal",
      secondary: "Secundaria",
      monthly: "Mensual",
    }[w] || String(w).replace(/^(\d+)h$/, "$1 h")
  );
}
function trayLine(p, now = Date.now()) {
  const rows = (p.rows || []).filter((r) => Number.isFinite(r.remaining));
  const low = rows.sort((a, b) => a.remaining - b.remaining)[0];
  const title = label(p.id);
  if (!low || p.stale || (low.reset && low.reset <= now))
    return title + " · " + (p.at ? "Actualizar cuota" : "Sin datos");
  const pct = low.remaining.toLocaleString("es-ES", {
    maximumFractionDigits: 1,
  });
  return title + " · " + pct + " % restante · " + windowName(low.window);
}
function report(db, days, now = Date.now()) {
  if (![1, 7, 30, 90].includes(days)) throw Error("Período no válido");
  const since = now - days * 86400000;
  const series = new Map(),
    events = [];
  const step = (days * 86400000) / 160;
  for (const h of db
    .prepare("select * from history where at between ? and ? order by seq")
    .iterate(since, now)) {
    const d = JSON.parse(h.data);
    if (h.kind !== "Cuota") {
      if (d.note === "Checkpoint guardado") h.kind = "Checkpoint";
      if (h.kind === "Traspaso" && !d.note?.startsWith("Destino ")) continue;
      if (d.note === "Destino agy") d.note = "Destino Antigravity";
      if (d.note === "Destino codex") d.note = "Destino Codex";
      events.push({ ...h, data: d });
      continue;
    }
    for (const r of d.rows || []) {
      if (!Number.isFinite(r.remaining)) continue;
      const key = JSON.stringify([d.agent, r.id]);
      if (!series.has(key))
        series.set(key, {
          key,
          agent: d.agent,
          group: r.group,
          window: windowName(r.window),
          points: [],
          first: h.at,
          initial: r.remaining,
          min: r.remaining,
          count: 0,
          renewals: 0,
          drop: 0,
        });
      const a = series.get(key);
      const reset =
        a.count > 0 &&
        a.reset != null &&
        r.reset != null &&
        a.reset !== r.reset;
      if (reset) a.renewals++;
      const delta = a.count && !reset ? r.remaining - a.last : 0;
      if (delta < 0) a.drop -= delta;
      if (reset || Math.abs(delta) > 0.00001) {
        const note =
          [r.group, a.window].join(" · ") +
          " · " +
          Number(a.last.toFixed(2)) +
          " % → " +
          Number(r.remaining.toFixed(2)) +
          " %";
        events.push({
          ...h,
          seq: h.seq + "-" + key,
          kind: reset ? "Cambio de renovación" : "Cambio de cuota",
          data: { agent: d.agent, note },
        });
      }
      const bucket = Math.floor((h.at - since) / step);
      const point = { bucket, at: h.at, value: r.remaining };
      if (a.points.length > 1 && a.points.at(-1).bucket === bucket)
        a.points.pop();
      a.points.push(point);
      a.count++;
      a.min = Math.min(a.min, r.remaining);
      a.last = r.remaining;
      a.at = h.at;
      a.reset = r.reset;
    }
  }
  return { events: events.reverse(), series: [...series.values()], since, now };
}
module.exports = { report, trayLine };
