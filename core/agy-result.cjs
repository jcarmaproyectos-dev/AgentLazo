// agy --output-format stream-json. Never relay tool, reasoning or user events.
function readAgy(raw) {
  let terminal,
    step,
    text = "",
    finished = false,
    count = 0,
    invalid = false;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      invalid = true;
      continue;
    }
    if (e?.event === "result") {
      terminal = e.result;
      count++;
      continue;
    }
    if (e?.status && !e.event) {
      terminal = e;
      count++;
      continue;
    }
    if (
      e?.event !== "step_update" ||
      e.step_update?.step_type !== "agent_response"
    )
      continue;
    const x = e.step_update;
    if (!Number.isInteger(x.step_index)) continue;
    if (step !== x.step_index) {
      step = x.step_index;
      text = "";
      finished = false;
    }
    if (typeof x.text_delta === "string") text += x.text_delta;
    if (x.state === "DONE") finished = true;
  }
  if (count !== 1 || !terminal)
    throw Error(
      "Antigravity no entregó un resultado final único. Comprueba la versión de agy y la conexión.",
    );
  if (terminal.status !== "SUCCESS") return terminal;
  let answer = terminal.response;
  if (!String(answer ?? "").trim() && finished && !invalid) answer = text;
  if (!String(answer ?? "").trim() && terminal.structured_output != null)
    answer = JSON.stringify(terminal.structured_output);
  if (
    (typeof answer !== "string" && !Number.isFinite(answer)) ||
    !String(answer).trim()
  )
    throw Error(
      "Antigravity indicó éxito sin texto final ni mensaje completo. Reintenta con Antigravity como primer proveedor.",
    );
  return { ...terminal, response: String(answer).trim() };
}
module.exports = { readAgy };
