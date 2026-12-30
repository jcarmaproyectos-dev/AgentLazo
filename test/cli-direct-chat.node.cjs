'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createGroupsStore } = require('../core/groups-store.cjs');
const { createGroupsCoordinator } = require('../core/groups-coordinator.cjs');
const { createGroupCliChatAdapter } = require('../core/group-cli-chat-adapter.cjs');

function tmpDir() {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'agentlazo-direct-cli-'));
  return { dir, clean: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('direct CLI chat adapter runs 1:1 Codex and Agy turns, keeps session continuity, and cancels cleanly', async () => {
  const codexCalls = [];
  const agyCalls = [];
  const adapter = createGroupCliChatAdapter({
    askCodex: async (args) => {
      codexCalls.push(args);
      return { reply: 'Hola desde Codex #' + codexCalls.length, session: 'thread-codex-1', usage: null };
    },
    askAgy: async (args) => {
      agyCalls.push(args);
      return { reply: 'Hola desde Agy #' + agyCalls.length, session: 'conv-agy-1', usage: null };
    },
  });

  const job1 = await adapter.start({
    roomId: 'r1',
    agent: { id: 'a1', engine: 'codex', model: 'gpt-5', role: 'Ayudante' },
    messages: [{ role: 'user', content: 'Primer mensaje' }],
    cwd: null,
  });
  await new Promise((r) => setTimeout(r, 20));
  const res1 = await adapter.poll(job1);
  assert.equal(res1.status, 'complete');
  assert.equal(res1.content, 'Hola desde Codex #1');
  assert.equal(codexCalls[0].session, '');
  assert.equal(codexCalls[0].cwd, '');

  const job2 = await adapter.start({
    roomId: 'r1',
    agent: { id: 'a1', engine: 'codex', model: 'gpt-5', role: 'Ayudante' },
    messages: [{ role: 'user', content: 'Segundo mensaje' }],
    cwd: null,
  });
  await new Promise((r) => setTimeout(r, 20));
  const res2 = await adapter.poll(job2);
  assert.equal(res2.status, 'complete');
  assert.equal(res2.content, 'Hola desde Codex #2');
  assert.equal(codexCalls[1].session, 'thread-codex-1');

  const job3 = await adapter.start({
    roomId: 'r2',
    agent: { id: 'a2', engine: 'agy', model: '', role: '' },
    messages: [{ role: 'user', content: 'Hola agy' }],
  });
  await new Promise((r) => setTimeout(r, 20));
  const res3 = await adapter.poll(job3);
  assert.equal(res3.status, 'complete');
  assert.equal(res3.content, 'Hola desde Agy #1');
  assert.equal(agyCalls.length, 1);

  const slowAdapter = createGroupCliChatAdapter({
    askCodex: ({ signal }) =>
      new Promise((resolve, reject) => {
        const t = setTimeout(() => resolve({ reply: 'tarde', session: '' }), 5000);
        signal.addEventListener('abort', () => { clearTimeout(t); reject(Error('Cancelado')); }, { once: true });
      }),
    askAgy: async () => ({ reply: 'ok', session: '' }),
  });
  const slowId = await slowAdapter.start({
    roomId: 'r3',
    agent: { id: 'a1', engine: 'codex', model: '', role: '' },
    messages: [{ role: 'user', content: 'Espera' }],
  });
  const cancelling = await slowAdapter.cancel(slowId);
  assert.equal(cancelling.status, 'cancelling');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await slowAdapter.poll(slowId)).status, 'cancelled');
});

test('coordinator executes direct CLI 1:1 without workspace or Git, and preserves cli_pending when cliAdapter is absent', async () => {
  const { dir, clean } = tmpDir();
  try {
    const store = createGroupsStore({ root: dir, workspaceExists: () => false });
    const codex = store.createAgent(
      { alias: 'codex', label: 'Codex', engine: 'codex', model: 'gpt-5', role: 'Tester', enabled: true },
      { createDirect: true },
    );
    const directRoom = store.listRooms().find((r) => r.kind === 'direct' && r.directAgentId === codex.id);
    assert.ok(directRoom);
    assert.equal(directRoom.workspaceId, null);

    // 1. With cliAdapter -> replies directly inside the 1:1 chat stream
    const cliAdapter = createGroupCliChatAdapter({
      askCodex: async () => ({ reply: 'Respuesta directa de Codex', session: 'sess-1' }),
      askAgy: async () => ({ reply: 'Respuesta directa de Agy', session: 'sess-2' }),
    });
    const coordinator = createGroupsCoordinator({
      store,
      workspaceStore: { workspacePath: () => { throw Error('No workspace needed'); }, listWorkspaces: () => [] },
      pinRoot: () => null,
      assertRoot: () => true,
      inspectModel: async () => { throw Error('No Ollama needed'); },
      verifyCliConfig: () => true,
      confirmNative: async () => true,
      localAdapter: { start: async () => { throw Error('No local'); }, poll: async () => ({}), cancel: async () => ({}) },
      cliAdapter,
      available: async () => true,
    });
    const preview = await coordinator.previewTurn({
      roomId: directRoom.id,
      text: 'Hola Codex, responde sin Git',
      expectedRoomRevision: directRoom.revision,
    });
    assert.equal(preview.cliPending, 0);
    assert.equal(preview.recipients[0].delivery, 'cli_direct');
    const { turnId } = await coordinator.confirmTurn({ previewId: preview.previewId, digest: preview.digest });
    for (let i = 0; i < 120; i++) {
      const t = await coordinator.poll(turnId);
      if (t.targets[0].state === 'succeeded') break;
      await new Promise((r) => setTimeout(r, 40));
    }
    const roomAfter = store.readRoom(directRoom.id);
    assert.equal(roomAfter.turns[0].targets[0].state, 'succeeded');
    assert.equal(roomAfter.messages.some((m) => m.author.kind === 'agent' && m.text === 'Respuesta directa de Codex'), true);

    // 2. Without cliAdapter -> keeps legacy cli_pending behavior intact
    const legacyCoordinator = createGroupsCoordinator({
      store,
      workspaceStore: { workspacePath: () => { throw Error('No workspace'); }, listWorkspaces: () => [] },
      pinRoot: () => null,
      assertRoot: () => true,
      inspectModel: async () => { throw Error('No Ollama'); },
      verifyCliConfig: () => true,
      confirmNative: async () => true,
      localAdapter: { start: async () => { throw Error('No local'); }, poll: async () => ({}), cancel: async () => ({}) },
      available: async () => true,
    });
    const legacyPreview = await legacyCoordinator.previewTurn({
      roomId: directRoom.id,
      text: 'Segundo mensaje modo legado',
      expectedRoomRevision: roomAfter.room.revision,
    });
    assert.equal(legacyPreview.cliPending, 1);
    assert.equal(legacyPreview.recipients[0].delivery, 'cli_pending');
  } finally {
    clean();
  }
});


test('group serial turn chains Codex reply to Antigravity; parallel mode launches both concurrently and shares new peer messages on next turn', async () => {
  const { dir, clean } = tmpDir();
  try {
    const store = createGroupsStore({ root: dir, workspaceExists: () => true });
    const codex = store.createAgent({ alias: 'codex', label: 'Codex', engine: 'codex', model: 'gpt-5', role: 'Diseño', enabled: true });
    const agy = store.createAgent({ alias: 'agy', label: 'Antigravity', engine: 'agy', model: null, role: 'Revisión', enabled: true });
    const room = store.createRoom({ title: 'Web prueba', workspaceId: crypto.randomUUID(), participantIds: [codex.id, agy.id] });

    // 1. Serial mode: Antigravity receives Codex's reply in the SAME turn
    const seenByAgy = [];
    const serialAdapter = createGroupCliChatAdapter({
      askCodex: async () => ({ reply: 'Propongo una web de astrología interactiva.', session: 's-c1' }),
      askAgy: async ({ message }) => {
        seenByAgy.push(message);
        return { reply: 'Me gusta la idea de la web de astrología; añado cartas natales.', session: 's-a1' };
      },
    });
    const serialCoord = createGroupsCoordinator({
      store,
      workspaceStore: { workspacePath: () => dir, listWorkspaces: () => [] },
      pinRoot: () => null,
      assertRoot: () => true,
      inspectModel: async () => { throw Error('No Ollama'); },
      verifyCliConfig: () => true,
      confirmNative: async () => true,
      localAdapter: { start: async () => { throw Error(); }, poll: async () => ({}), cancel: async () => ({}) },
      cliAdapter: serialAdapter,
      getTeamMode: () => 'serial',
      available: async () => true,
    });
    const p1 = await serialCoord.previewTurn({ roomId: room.id, text: '@todos planead una web', expectedRoomRevision: room.revision });
    const { turnId: t1 } = await serialCoord.confirmTurn({ previewId: p1.previewId, digest: p1.digest });
    for (let i = 0; i < 120; i++) {
      const t = await serialCoord.poll(t1);
      if (t.targets.every((x) => x.state === 'succeeded')) break;
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.match(seenByAgy[0], /astrología/i);

    // 2. Parallel mode: both CLI agents start concurrently before either finishes
    const starts = [];
    let releaseBoth;
    const gate = new Promise((r) => { releaseBoth = r; });
    const parallelSeen = { codex: '', agy: '' };
    const parallelAdapter = createGroupCliChatAdapter({
      askCodex: async ({ message }) => {
        starts.push('codex');
        parallelSeen.codex = message;
        await gate;
        return { reply: 'Codex paralelo ok', session: 'p-c1' };
      },
      askAgy: async ({ message }) => {
        starts.push('agy');
        parallelSeen.agy = message;
        await gate;
        return { reply: 'Agy paralelo ok', session: 'p-a1' };
      },
    });
    const parallelCoord = createGroupsCoordinator({
      store,
      workspaceStore: { workspacePath: () => dir, listWorkspaces: () => [] },
      pinRoot: () => null,
      assertRoot: () => true,
      inspectModel: async () => { throw Error('No Ollama'); },
      verifyCliConfig: () => true,
      confirmNative: async () => true,
      localAdapter: { start: async () => { throw Error(); }, poll: async () => ({}), cancel: async () => ({}) },
      cliAdapter: parallelAdapter,
      getTeamMode: () => 'parallel',
      available: async () => true,
    });
    const r2 = store.readRoom(room.id);
    const p2 = await parallelCoord.previewTurn({ roomId: room.id, text: '@todos responded en paralelo', expectedRoomRevision: r2.room.revision });
    const { turnId: t2 } = await parallelCoord.confirmTurn({ previewId: p2.previewId, digest: p2.digest });
    for (let i = 0; i < 40; i++) {
      if (starts.includes('codex') && starts.includes('agy')) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.ok(starts.includes('codex') && starts.includes('agy'), 'Ambos CLI deben iniciar en paralelo sin esperarse');
    releaseBoth();
    for (let i = 0; i < 120; i++) {
      const t = await parallelCoord.poll(t2);
      if (t.targets.every((x) => x.state === 'succeeded')) break;
      await new Promise((r) => setTimeout(r, 40));
    }

    // 3. Next turn with existing session still receives the peer's previous message
    const r3 = store.readRoom(room.id);
    const p3 = await parallelCoord.previewTurn({ roomId: room.id, text: '@codex comenta lo de Agy', expectedRoomRevision: r3.room.revision });
    const { turnId: t3 } = await parallelCoord.confirmTurn({ previewId: p3.previewId, digest: p3.digest });
    for (let i = 0; i < 120; i++) {
      const t = await parallelCoord.poll(t3);
      if (t.targets.every((x) => x.state === 'succeeded')) break;
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.match(parallelSeen.codex, /Agy paralelo ok/);
  } finally {
    clean();
  }
});
