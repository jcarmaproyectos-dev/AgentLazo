'use strict';
// Direct conversational adapter for Codex and Antigravity CLIs in Equipo rooms
// (1:1 and group chats). Never requires Git initialization or a worktree.
// Supports cancellation via AbortController, multi-turn session continuity,
// and incremental peer-message sharing in group chats.
const crypto = require('node:crypto');
const MAX_BYTES = 16 * 1024;
const MAX_JOBS = 32;
const MAX_SESSIONS = 128;

function truncateUtf8(str, maxBytes) {
  const normalized = String(str ?? '').replace(/\r\n?/g, '\n');
  const buf = Buffer.from(normalized, 'utf8');
  if (buf.length <= maxBytes) return { text: normalized, over: false };
  let cut = maxBytes;
  if (cut > 0 && (buf[cut] & 0xc0) === 0x80) {
    let lead = cut - 1;
    while (lead > 0 && (buf[lead] & 0xc0) === 0x80) lead--;
    const b = buf[lead];
    const len = b < 0x80 ? 1 : (b & 0xe0) === 0xc0 ? 2 : (b & 0xf0) === 0xe0 ? 3 : (b & 0xf8) === 0xf0 ? 4 : 1;
    if (lead + len > maxBytes) cut = lead;
  } else if (cut > 0 && buf[cut - 1] >= 0xc0) {
    const b = buf[cut - 1];
    const len = (b & 0xe0) === 0xc0 ? 2 : (b & 0xf0) === 0xe0 ? 3 : (b & 0xf8) === 0xf0 ? 4 : 1;
    if (cut - 1 + len > maxBytes) cut = cut - 1;
  }
  return { text: buf.subarray(0, cut).toString('utf8'), over: true };
}

function parseHistory(messages) {
  const historyMsg = messages.find(
    (m) => m?.role === 'user' && typeof m.content === 'string' && m.content.startsWith('Historial anterior'),
  );
  if (!historyMsg) return [];
  const idx = historyMsg.content.indexOf('\n');
  if (idx < 0) return [];
  try {
    const rows = JSON.parse(historyMsg.content.slice(idx + 1));
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

function buildPrompt(messages, state, agent) {
  if (!Array.isArray(messages) || !messages.length) return { text: '', maxSeq: state?.lastSeenSeq || 0 };
  const hasSession = Boolean(state?.session);
  const lastSeenSeq = Number(state?.lastSeenSeq || 0);
  const latestUser = messages.at(-1)?.content || '';
  const peerTurnMsg = messages.find(
    (m) =>
      m?.role === 'user' &&
      typeof m.content === 'string' &&
      m.content.startsWith('Respuestas previas de tus compañeros'),
  );
  const historyRows = parseHistory(messages);
  let maxSeq = lastSeenSeq;
  for (const r of historyRows) {
    if (Number.isSafeInteger(r?.seq) && r.seq > maxSeq) maxSeq = r.seq;
  }
  const parts = [];
  if (!hasSession) {
    if (agent?.role && typeof agent.role === 'string' && agent.role.trim()) {
      parts.push('Rol configurado: ' + agent.role.trim().slice(0, 400));
    }
    if (historyRows.length) {
      const formatted = historyRows
        .slice(-12)
        .map((r) => {
          const who = r?.author?.kind === 'user' ? 'Tú (usuario)' : (r?.author?.label || r?.author?.alias || 'Agente');
          return `- ${who}: ${String(r?.text || '').slice(0, 600)}`;
        })
        .join('\n');
      parts.push('Historial reciente de la sala:\n' + formatted.slice(0, 3200));
    }
  } else if (historyRows.length) {
    // Even with an existing CLI session, share new peer messages from the room
    // that happened since this agent's last turn so agents truly communicate.
    const unseenPeers = historyRows.filter(
      (r) =>
        Number.isSafeInteger(r?.seq) &&
        r.seq > lastSeenSeq &&
        r?.author?.kind === 'agent' &&
        r?.author?.alias !== agent?.alias,
    );
    if (unseenPeers.length) {
      const formatted = unseenPeers
        .slice(-8)
        .map((r) => `- ${r.author.label || r.author.alias} (@${r.author.alias || 'agente'}): ${String(r.text || '').slice(0, 900)}`)
        .join('\n');
      parts.push(
        'Mensajes nuevos de tus compañeros en la sala (léelos y tenlos en cuenta en tu respuesta):\n' +
          formatted.slice(0, 3200),
      );
    }
  }
  if (peerTurnMsg) {
    parts.push(peerTurnMsg.content.slice(0, 3200));
  }
  parts.push('Mensaje del usuario:\n' + latestUser);
  return { text: parts.join('\n\n').slice(0, 7900), maxSeq };
}

function createGroupCliChatAdapter({ askCodex, askAgy, clock = Date.now, id = crypto.randomUUID }) {
  const jobs = new Map();
  const sessions = new Map();

  function sessionKey(roomId, agentId, engine, model) {
    return `${roomId}:${agentId}:${engine}:${model || ''}`;
  }

  function view(job) {
    const elapsedMs = Math.max(0, clock() - job.startedAt);
    const out = {
      id: job.id,
      status: job.status,
      content: job.content,
      truncated: job.truncated,
      metrics: { ...job.metrics },
      elapsedMs,
    };
    if (job.error) out.error = job.error;
    return out;
  }

  function pruneJobs() {
    while (jobs.size > MAX_JOBS) {
      const oldest = jobs.keys().next().value;
      const entry = jobs.get(oldest);
      if (entry && ['running', 'cancelling'].includes(entry.status)) break;
      jobs.delete(oldest);
    }
  }

  function pruneSessions() {
    while (sessions.size > MAX_SESSIONS) {
      sessions.delete(sessions.keys().next().value);
    }
  }

  async function start({ roomId, agent, messages, cwd = null, isAllowed = () => true }) {
    if (!agent || (agent.engine !== 'codex' && agent.engine !== 'agy')) {
      throw Error('Motor CLI no compatible para chat directo');
    }
    if (typeof isAllowed === 'function' && isAllowed() !== true) {
      throw Error('Turno cancelado o no autorizado');
    }
    const runner = agent.engine === 'codex' ? askCodex : askAgy;
    if (typeof runner !== 'function') {
      throw Error('Adaptador CLI no disponible');
    }
    const key = sessionKey(roomId, agent.id, agent.engine, agent.model);
    const state = sessions.get(key) || { session: '', lastSeenSeq: 0 };
    const { text: message, maxSeq } = buildPrompt(messages, state, agent);
    if (!message.trim()) throw Error('Mensaje vacío');

    const jobId = id();
    const controller = new AbortController();
    const job = {
      id: jobId,
      status: 'running',
      content: '',
      truncated: false,
      metrics: {},
      error: null,
      startedAt: clock(),
      controller,
      key,
      maxSeq,
    };
    jobs.set(jobId, job);
    pruneJobs();

    Promise.resolve()
      .then(() =>
        runner({
          message,
          session: state.session,
          model: agent.model || '',
          cwd: typeof cwd === 'string' && cwd.length > 0 ? cwd : '',
          signal: controller.signal,
        }),
      )
      .then((res) => {
        if (job.status === 'cancelling' || job.status === 'cancelled') {
          job.status = 'cancelled';
          return;
        }
        const rawReply = typeof res?.reply === 'string' ? res.reply.trim() : '';
        if (!rawReply) {
          job.status = 'error';
          job.error = 'La CLI terminó sin devolver un mensaje.';
          return;
        }
        const nextSession = typeof res?.session === 'string' && res.session.trim() ? res.session.trim() : state.session;
        sessions.set(key, { session: nextSession, lastSeenSeq: Math.max(state.lastSeenSeq || 0, job.maxSeq || 0) });
        pruneSessions();
        const { text, over } = truncateUtf8(rawReply, MAX_BYTES);
        job.content = text;
        job.truncated = over;
        job.metrics = { verified: true, done: true, doneReason: 'stop' };
        job.status = 'complete';
      })
      .catch((err) => {
        if (job.status === 'cancelling' || controller.signal.aborted) {
          job.status = 'cancelled';
          return;
        }
        job.status = 'error';
        job.error = String(err?.message || 'La CLI no completó la respuesta').slice(0, 400);
      });

    return jobId;
  }

  async function poll(jobId) {
    const job = jobs.get(jobId);
    if (!job) throw Error('Trabajo CLI desconocido');
    return view(job);
  }

  async function cancel(jobId) {
    const job = jobs.get(jobId);
    if (!job) throw Error('Trabajo CLI desconocido');
    if (job.status === 'running') {
      job.status = 'cancelling';
      try {
        job.controller.abort();
      } catch {}
    }
    return view(job);
  }

  function clearSession(roomId, agentId) {
    const prefix = `${roomId}:${agentId}:`;
    for (const k of [...sessions.keys()]) {
      if (k.startsWith(prefix)) sessions.delete(k);
    }
  }

  return Object.freeze({ start, poll, cancel, clearSession });
}

module.exports = { createGroupCliChatAdapter, buildPrompt };
