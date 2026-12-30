// Synthetic UI test for 1:1 direct chats, sidebar separation, and group management menu.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');

(async () => {
  const bundle = await esbuild.build({
    absWorkingDir: root,
    stdin: {
      contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; import {TeamPanel} from './team-panel'; createRoot(document.querySelector('#root')).render(<TeamPanel active={true} openClassic={()=>{}}/>);`,
      resolveDir: root,
      loader: 'tsx',
    },
    bundle: true,
    jsx: 'automatic',
    outfile: 'conv-mgmt-fixture.js',
    write: false,
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const executablePath = process.env.AB_CHROME || (process.platform === 'win32' && fs.existsSync(chrome) ? chrome : undefined);
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [], requests = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route(/^https?:/, (r) => { requests.push(r.request().url()); return r.abort(); });
    await page.setContent('<div class="shell dark alz-team-shell"><div class="body"><main class="team-page"><div id="root" class="alz-team-host"></div></main></div></div>');
    await page.addStyleTag({ content: fs.readFileSync(path.join(root, 'ui.css'), 'utf8').replace(/^@(?:import|source)[^;]+;/gm, '') });
    for (const out of bundle.outputFiles.filter((x) => x.path.endsWith('.css'))) {
      await page.addStyleTag({ content: out.text });
    }
    await page.addStyleTag({ content: fs.readFileSync(path.join(root, 'lazo.css'), 'utf8') });
    await page.evaluate(() => {
      const agents = [
        { id: '11111111-1111-4111-8111-111111111111', revision: 1, alias: 'qwen', label: 'Qwen', color: '#376353', engine: 'ollama', model: 'qwen3:8b', role: '', enabled: true },
        { id: '22222222-2222-4222-8222-222222222222', revision: 1, alias: 'codex', label: 'Codex', color: '#385a73', engine: 'codex', model: null, role: '', enabled: true },
        { id: '33333333-3333-4333-8333-333333333333', revision: 1, alias: 'paused', label: 'Pausado', color: '#775720', engine: 'agy', model: null, role: '', enabled: false },
      ];
      let rooms = [
        { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', revision: 1, kind: 'direct', directAgentId: agents[0].id, title: 'Qwen', workspaceId: null, participantIds: [agents[0].id], createdAt: Date.now() },
        { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', revision: 1, kind: 'group', title: 'Equipo Alpha', workspaceId: 'ws-1', participantIds: [agents[0].id], createdAt: Date.now() },
      ];
      const spaces = [{ id: 'ws-1', name: 'Repo Principal', skills: [] }];
      window.calls = [];
      window.bridge = {
        call: async (op, x = {}) => {
          window.calls.push({ op, x });
          switch (op) {
            case 'groupsAgentsList': return agents;
            case 'groupsRoomsList': return rooms;
            case 'skillsWorkspaces': return spaces;
            case 'groupsTeamPolicy': return { mode: 'serial', revision: 1, limit: 1, active: 0, reserved: 0, canChange: true, localActive: 0, hybrid: false, hybridTarget: null };
            case 'groupsDirectOpen': {
              let dr = rooms.find((r) => r.kind === 'direct' && r.directAgentId === x.agentId);
              if (!dr) {
                const ag = agents.find((a) => a.id === x.agentId);
                dr = { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', revision: 1, kind: 'direct', directAgentId: ag.id, title: ag.label, workspaceId: null, participantIds: [ag.id], createdAt: Date.now() };
                rooms = [...rooms, dr];
              }
              return dr;
            }
            case 'groupsRoomRead': {
              const room = rooms.find((r) => r.id === x.id);
              return { room, messages: [], turns: [], seq: 0 };
            }
            case 'groupsRoomUpdate': {
              rooms = rooms.map((r) => {
                if (r.id !== x.id) return r;
                const next = { ...r, revision: r.revision + 1 };
                if ('title' in x.patch) next.title = x.patch.title;
                if ('workspaceId' in x.patch) next.workspaceId = x.patch.workspaceId;
                if ('participantIds' in x.patch) next.participantIds = x.patch.participantIds;
                if ('archived' in x.patch) {
                  if (x.patch.archived) next.archivedAt = Date.now();
                  else delete next.archivedAt;
                }
                return next;
              });
              return rooms.find((r) => r.id === x.id);
            }
            case 'groupsRoomDelete': {
              rooms = rooms.filter((r) => r.id !== x.id);
              return { deleted: true, id: x.id };
            }
            default: return false;
          }
        },
      };
    });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });

    // Sidebar separates 1:1 chats and groups
    await page.getByText('Chats individuales', { exact: true }).waitFor();
    await page.getByText('Grupos', { exact: true }).waitFor();
    await page.getByText('1 integrante', { exact: true }).waitFor();

    // Open 1:1 chat from profile
    await page.getByRole('button', { name: 'Perfil de Codex', exact: true }).click();
    await page.getByRole('button', { name: 'Abrir chat 1:1', exact: true }).click();
    await page.getByText(/Sin espacio \(sin acceso a archivos\)/).waitFor();

    // Link workspace explicitly on 1:1 chat
    await page.getByLabel('Espacio del chat individual').selectOption('ws-1');
    await page.getByText(/Chat 1:1 · Repo Principal/).waitFor();

    // Open group and test Rename, Manage Members (search + disabled check), Archive, Restore, Delete
    await page.getByRole('button', { name: 'Equipo Alpha', exact: true }).click();
    await page.getByRole('button', { name: 'Opciones del grupo', exact: true }).click();
    await page.getByRole('button', { name: 'Renombrar', exact: true }).click();
    await page.getByLabel('Nuevo nombre del grupo').fill('Equipo Beta');
    await page.getByRole('button', { name: 'Guardar nombre', exact: true }).click();
    await page.getByRole('heading', { name: 'Equipo Beta', exact: true }).waitFor();

    // Manage members
    await page.getByRole('button', { name: 'Opciones del grupo', exact: true }).click();
    await page.getByRole('button', { name: 'Gestionar integrantes', exact: true }).click();
    await page.getByLabel('Buscar perfil').fill('Codex');
    await page.locator('.team-member-option input[type="checkbox"]').first().check();
    await page.getByRole('button', { name: /Guardar integrantes \(2\)/ }).click();
    await page.getByText(/2 participantes/).waitFor();

    // Archive and restore
    await page.getByRole('button', { name: 'Opciones del grupo', exact: true }).click();
    await page.getByRole('button', { name: 'Archivar', exact: true }).click();
    await page.getByText('Archivadas (1)', { exact: true }).click();
    await page.getByRole('button', { name: 'Restaurar', exact: true }).click();
    await page.getByRole('button', { name: 'Equipo Beta', exact: true }).waitFor();

    // Delete confirmation with Archive option
    await page.getByRole('button', { name: 'Equipo Beta', exact: true }).click();
    await page.getByRole('button', { name: 'Opciones del grupo', exact: true }).click();
    await page.getByRole('button', { name: 'Eliminar', exact: true }).click();
    await page.getByRole('button', { name: 'Archivar (recuperable)', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Eliminar definitivamente', exact: true }).click();
    await page.getByText(/Grupo eliminado/).waitFor();

    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    console.log('Conversations management UI PASS: 1:1 chats, workspace linking, rename, member search, archive/restore, and safe delete.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
