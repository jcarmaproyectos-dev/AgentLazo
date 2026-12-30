'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { detectCommand } = require('../core/onboarding.cjs');
const { createFirebaseConnector } = require('../core/firebase-connector.cjs');

const root = path.resolve(__dirname, '..');

test('macOS command discovery falls back to resolver when CLI is outside minimal Finder PATH', () => {
  const found = detectCommand('codex', {
    platform: 'darwin',
    environment: { PATH: '/usr/bin:/bin' },
    resolve: () => ({ file: '/opt/homebrew/bin/codex', args: [], env: {} }),
    isExecutable: (p) => p === '/opt/homebrew/bin/codex',
  });
  assert.equal(found, true);

  const ollamaApp = detectCommand('ollama', {
    platform: 'darwin',
    environment: { PATH: '/usr/bin:/bin' },
    resolve: () => ({ file: 'ollama', args: [], env: {} }),
    isExecutable: (p) => p === '/Applications/Ollama.app/Contents/Resources/ollama',
  });
  assert.equal(ollamaApp, true);
});

test('Firebase connector supports darwin while keeping linux unsupported', () => {
  const linux = createFirebaseConnector({ platform: 'linux' });
  assert.deepEqual(linux.detect(), { state: 'unsupported' });

  const mac = createFirebaseConnector({
    platform: 'darwin',
    resolve: () => ({ node: '/opt/homebrew/bin/node', script: '/opt/homebrew/lib/node_modules/firebase-tools/lib/bin/firebase.js', version: '15.36.0', fingerprint: 'abc' }),
  });
  assert.deepEqual(mac.detect(), { state: 'detected', version: '15.36.0' });
});

test('macOS double-click .command launchers exist and invoke setup.cjs', () => {
  for (const name of ['Instalar_AgentLazo.command', 'Abrir_AgentLazo.command']) {
    const body = fs.readFileSync(path.join(root, name), 'utf8');
    assert.match(body, /^#!\/bin\/bash/);
    assert.match(body, /node scripts\/setup\.cjs (install|launch)/);
  }
});

test('agent-browser includes Edge and Brave paths on macOS', () => {
  const src = fs.readFileSync(path.join(root, 'core', 'agent-browser.cjs'), 'utf8');
  assert.match(src, /Microsoft Edge\.app\/Contents\/MacOS\/Microsoft Edge/);
  assert.match(src, /Brave Browser\.app\/Contents\/MacOS\/Brave Browser/);
});
