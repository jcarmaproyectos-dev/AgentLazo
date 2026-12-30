'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  validateBrowserUrl,
  isPrivateIp,
  createAgentBrowser,
  createBrowserToolSession,
} = require('../core/agent-browser.cjs');

test('URL and SSRF validation rejects unsafe schemes, credentials, and private hosts', () => {
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('10.0.0.5'), true);
  assert.equal(isPrivateIp('192.168.1.1'), true);
  assert.equal(isPrivateIp('172.16.0.1'), true);
  assert.equal(isPrivateIp('169.254.169.254'), true);
  assert.equal(isPrivateIp('::1'), true);
  assert.equal(isPrivateIp('93.184.216.34'), false);

  for (const bad of [
    'file:///C:/Windows/win.ini',
    'javascript:alert(1)',
    'chrome://settings',
    'data:text/html,<h1>x</h1>',
    'https://user:pass@example.com/',
    'http://127.0.0.1:11434/api/tags',
    'http://localhost:3000',
    'http://10.0.0.1/',
    'http://192.168.0.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]:8080/',
  ]) {
    assert.throws(() => validateBrowserUrl(bad, { mode: 'public' }), bad);
  }
  assert.equal(validateBrowserUrl('https://example.com/', { mode: 'public' }), 'https://example.com/');
  assert.throws(
    () => validateBrowserUrl('https://example.com/', { mode: 'lab', labOrigin: 'http://127.0.0.1:5000' }),
    /laboratorio/i,
  );
  assert.equal(
    validateBrowserUrl('http://127.0.0.1:5000/test', { mode: 'lab', labOrigin: 'http://127.0.0.1:5000' }),
    'http://127.0.0.1:5000/test',
  );
});

test('Stage 1 isolated Chromium lab validation passes and cleans up', async (t) => {
  const browser = createAgentBrowser({ confirmAction: async () => true });
  if (!browser.status().available) {
    t.skip('No local Chromium/Chrome/Edge executable detected');
    return;
  }
  const st = await browser.runLabValidation();
  assert.equal(st.labValidated, true, JSON.stringify(st.labSummary));
  assert.equal(st.publicEnabled, true);
  assert.equal(st.active, false);
  assert.equal(st.status, 'closed');
  assert.deepEqual(st.labSummary.checks, {
    navigation: true,
    readText: true,
    interaction: true,
    blockedLocalAndScheme: true,
    captchaDetected: true,
    isolatedCleanup: true,
  });
});

test('Stage 2 public web navigation works when DNS/network available and cleans up', async (t) => {
  const browser = createAgentBrowser({ confirmAction: async () => true });
  if (!browser.status().available) {
    t.skip('No local Chromium/Chrome/Edge executable detected');
    return;
  }
  await browser.runLabValidation();
  await browser.start({ mode: 'public', agent: { id: 'a1', label: 'Test Agent', engine: 'ollama' } });
  try {
    let nav;
    try {
      nav = await browser.navigate({ url: 'https://example.com' });
    } catch (err) {
      if (/No se pudo resolver el dominio/i.test(String(err?.message))) {
        t.skip('No outbound DNS resolution in this test environment');
        return;
      }
      throw err;
    }
    assert.match(nav.title, /Example Domain/i);
    assert.match(nav.text, /Example Domain/i);
    assert.ok(nav.screenshot && nav.screenshot.mime === 'image/png' && nav.screenshot.base64.length > 100);
    const tools = createBrowserToolSession({ browser, checkActive: () => true });
    const readRes = await tools.execute('browser_read', {});
    assert.equal(readRes.result.ok, true);
    assert.equal(readRes.result.untrusted, true);
    assert.match(readRes.result.title, /Example Domain/i);
  } finally {
    const stopped = await browser.stop();
    assert.equal(stopped.active, false);
    assert.equal(stopped.status, 'closed');
  }
});
