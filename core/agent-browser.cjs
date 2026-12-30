'use strict';
// Free, open-source Chromium + Playwright agent browser engine (Apache-2.0 / BSD-3-Clause).
// Isolated ephemeral profiles only: zero user cookies, zero user files, no paid APIs,
// and no CAPTCHA or anti-bot evasion. Interactive actions require explicit confirmation.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const dns = require('node:dns').promises;
const net = require('node:net');

const ENGINE_NAME = 'chromium-playwright';
const ENGINE_LICENSE = 'Apache-2.0 / BSD-3-Clause';
const ACTION_TIMEOUT_MS = 15000;
const INTERACT_TIMEOUT_MS = 8000;
const SESSION_MAX_MS = 300000;
const MAX_ACTIONS = 20;
const MAX_TEXT_BYTES = 12288;
const MAX_LINKS = 25;
const MAX_URL_LEN = 2048;
const MAX_QUERY_LEN = 240;
const MAX_SELECTOR_LEN = 240;
const MAX_INPUT_LEN = 1000;
const TOOL_CAP = 2048;
const TOOL_MAX_CALLS = 6;

const CAPTCHA_PATTERN = /g-recaptcha|h-captcha|cf-turnstile|challenges\.cloudflare\.com|verify you are human|are you a robot|captcha-delivery|recaptcha\/api/i;

function existingFile(p) {
  try {
    return typeof p === 'string' && p.length > 0 && fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function detectChromiumExecutable(pw) {
  const candidates = [];
  if (process.env.AB_CHROME) candidates.push(process.env.AB_CHROME);
  if (process.platform === 'win32') {
    candidates.push(
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    );
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
    );
  }
  for (const c of candidates) {
    if (existingFile(c)) {
      return { available: true, executablePath: c, engine: ENGINE_NAME, license: ENGINE_LICENSE };
    }
  }
  try {
    const chromium = (pw || require('playwright')).chromium;
    const bundled = chromium.executablePath();
    if (existingFile(bundled)) {
      return { available: true, executablePath: bundled, engine: ENGINE_NAME, license: ENGINE_LICENSE };
    }
  } catch { /* playwright chromium binary not installed */ }
  return { available: false, executablePath: null, engine: ENGINE_NAME, license: ENGINE_LICENSE };
}

function isPrivateIp(ip) {
  if (!ip || typeof ip !== 'string') return true;
  const clean = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (clean.startsWith('::ffff:')) {
    return isPrivateIp(clean.slice(7));
  }
  const kind = net.isIP(clean);
  if (kind === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (kind === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (/^(?:fc|fd)/i.test(clean)) return true;
    if (/^fe[89ab]/i.test(clean)) return true;
    if (/^ff/i.test(clean)) return true;
    return false;
  }
  return true;
}

function isPrivateHostname(host) {
  const h = String(host || '').replace(/^\[|\]$/g, '').toLowerCase();
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (net.isIP(h)) return isPrivateIp(h);
  return false;
}

function validateBrowserUrl(rawUrl, { mode = 'public', labOrigin = null } = {}) {
  if (typeof rawUrl !== 'string') throw Error('URL no válida');
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > MAX_URL_LEN) throw Error('URL demasiado larga o vacía');
  let u;
  try {
    u = new URL(trimmed);
  } catch {
    throw Error('URL mal formada');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw Error('Solo se permiten enlaces http o https');
  }
  if (u.username || u.password) {
    throw Error('No se permiten credenciales en la URL');
  }
  if (mode === 'lab') {
    if (!labOrigin || u.origin !== labOrigin) {
      throw Error('En modo laboratorio solo se permite el origen aislado del laboratorio');
    }
    return u.toString();
  }
  if (isPrivateHostname(u.hostname)) {
    throw Error('Bloqueado: no se permite acceder a direcciones locales o de red privada');
  }
  return u.toString();
}

async function verifyPublicHostDns(rawUrl) {
  const u = new URL(rawUrl);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw Error('Bloqueado: dirección IP privada o loopback');
    return;
  }
  let records;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw Error('No se pudo resolver el dominio solicitado');
  }
  if (!Array.isArray(records) || records.length === 0) {
    throw Error('No se pudo resolver el dominio solicitado');
  }
  for (const r of records) {
    if (isPrivateIp(r.address)) {
      throw Error('Bloqueado: el dominio resuelve a una dirección privada o loopback');
    }
  }
}

function truncateUtf8(str, maxBytes) {
  const s = typeof str === 'string' ? str : '';
  let out = '';
  let total = 0;
  for (const ch of s) {
    const n = Buffer.byteLength(ch, 'utf8');
    if (total + n > maxBytes) break;
    out += ch;
    total += n;
  }
  return out;
}

function safeAgent(agent) {
  if (!agent || typeof agent !== 'object') return null;
  const label = typeof agent.label === 'string' ? agent.label.trim().slice(0, 60) : '';
  if (!label) return null;
  return {
    id: typeof agent.id === 'string' ? agent.id.slice(0, 128) : 'manual',
    label,
    alias: typeof agent.alias === 'string' ? agent.alias.slice(0, 24) : '',
    engine: ['ollama', 'codex', 'agy', 'manual'].includes(agent.engine) ? agent.engine : 'manual',
  };
}

function createAgentBrowser({
  playwright: pwArg,
  confirmAction = async () => false,
  clock = Date.now,
  onUpdate = () => {},
} = {}) {
  let detected = detectChromiumExecutable(pwArg);
  let browser = null;
  let context = null;
  let page = null;
  let tempDir = null;
  let sessionTimer = null;
  let stopPromise = null;
  let actionLock = false;
  let labValidated = false;
  let publicEnabled = false;
  let labOrigin = null;
  let labSummary = null;

  const state = {
    active: false,
    status: 'idle',
    mode: null,
    agent: null,
    url: '',
    title: '',
    captchaDetected: false,
    actions: [],
    text: '',
    links: [],
    screenshot: null,
    error: '',
    startedAt: null,
  };

  function emit() {
    try {
      onUpdate(status());
    } catch { /* listener failure must not break browser control */ }
  }

  function record(kind, detail, ok = true) {
    const entry = {
      at: clock(),
      kind: String(kind).slice(0, 32),
      detail: truncateUtf8(String(detail || ''), 240),
      ok: Boolean(ok),
    };
    state.actions = [...state.actions.slice(-(MAX_ACTIONS - 1)), entry];
    emit();
  }

  function status() {
    return {
      engine: ENGINE_NAME,
      available: detected.available,
      executableName: detected.executablePath ? path.basename(detected.executablePath) : null,
      license: ENGINE_LICENSE,
      labValidated,
      publicEnabled,
      labSummary,
      active: state.active,
      status: state.status,
      mode: state.mode,
      agent: state.agent ? { ...state.agent } : null,
      url: state.url,
      title: state.title,
      captchaDetected: state.captchaDetected,
      actions: state.actions.map((a) => ({ ...a })),
      text: state.text,
      links: state.links.map((l) => ({ ...l })),
      screenshot: state.screenshot ? { ...state.screenshot } : null,
      error: state.error,
    };
  }

  function ensureWithinLimit() {
    if (!state.active || !page) throw Error('No hay una sesión de navegador activa');
    if (state.actions.length >= MAX_ACTIONS + 10) throw Error('Se alcanzó el límite de acciones de la sesión');
  }

  async function capturePage() {
    if (!page || !state.active) return;
    const url = page.url();
    let title = '';
    let text = '';
    let links = [];
    let htmlHint = '';
    try {
      title = truncateUtf8(await page.title(), 200);
    } catch { /* ignore transient navigation */ }
    try {
      const snap = await page.evaluate((maxLinks) => {
        const bodyText = (document.body?.innerText || '').replace(/\n{3,}/g, '\n\n').trim();
        const anchors = Array.from(document.querySelectorAll('a[href]'))
          .slice(0, maxLinks)
          .map((a) => ({
            text: (a.textContent || '').trim().slice(0, 80),
            href: a.getAttribute('href') || '',
          }))
          .filter((l) => l.href);
        const hint = (document.documentElement?.innerHTML || '').slice(0, 60000);
        return { bodyText, anchors, hint };
      }, MAX_LINKS);
      text = truncateUtf8(snap.bodyText, MAX_TEXT_BYTES);
      links = snap.anchors;
      htmlHint = snap.hint;
    } catch { /* ignore transient navigation */ }

    const captcha = CAPTCHA_PATTERN.test(htmlHint) || CAPTCHA_PATTERN.test(text);
    state.url = url;
    state.title = title;
    state.text = text;
    state.links = links;
    state.captchaDetected = captcha;

    try {
      const buf = await page.screenshot({ type: 'png', timeout: 8000 });
      if (buf && buf.length > 0 && buf.length <= 2 * 1024 * 1024) {
        state.screenshot = {
          mime: 'image/png',
          base64: buf.toString('base64'),
          width: 1280,
          height: 720,
        };
      }
    } catch {
      state.screenshot = null;
    }
    emit();
  }

  async function stop() {
    if (stopPromise) return stopPromise;
    stopPromise = (async () => {
      if (sessionTimer) {
        clearTimeout(sessionTimer);
        sessionTimer = null;
      }
      const hadSession = Boolean(browser || context || state.active);
      state.status = hadSession ? 'stopping' : state.status;
      state.active = false;
      emit();
      const ctx = context;
      const br = browser;
      const dir = tempDir;
      context = null;
      browser = null;
      page = null;
      tempDir = null;
      labOrigin = null;
      try { if (ctx) await ctx.close(); } catch { /* already closed */ }
      try { if (br) await br.close(); } catch { /* already closed */ }
      if (dir) {
        try {
          fs.rmSync(dir, { recursive: true, force: true });
        } catch { /* best-effort cleanup */ }
      }
      state.status = 'closed';
      if (hadSession) record('stop', 'Sesión cerrada y perfil temporal eliminado', true);
      emit();
      return status();
    })().finally(() => {
      stopPromise = null;
    });
    return stopPromise;
  }

  async function start({ mode = 'public', agent = null, _labOrigin = null } = {}) {
    if (mode !== 'lab' && mode !== 'public') throw Error('Modo de navegador no válido');
    if (mode === 'public' && !publicEnabled) {
      throw Error('Valida primero el laboratorio local antes de habilitar la web pública');
    }
    detected = detectChromiumExecutable(pwArg);
    if (!detected.available || !detected.executablePath) {
      throw Error('No se encontró Chromium, Chrome ni Edge en este equipo');
    }
    if (state.active || browser) await stop();

    const pw = pwArg || require('playwright');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentlazo-browser-'));
    tempDir = dir;
    labOrigin = mode === 'lab' ? _labOrigin : null;
    state.mode = mode;
    state.agent = safeAgent(agent) || { id: 'manual', label: 'Control manual', alias: '', engine: 'manual' };
    state.url = '';
    state.title = '';
    state.text = '';
    state.links = [];
    state.screenshot = null;
    state.captchaDetected = false;
    state.error = '';
    state.actions = [];
    state.startedAt = clock();
    state.status = 'starting';
    state.active = true;
    emit();

    try {
      browser = await pw.chromium.launch({
        executablePath: detected.executablePath,
        headless: true,
        args: [
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-background-networking',
          '--disable-sync',
          '--disable-extensions',
          '--mute-audio',
        ],
      });
      context = await browser.newContext({
        acceptDownloads: false,
        viewport: { width: 1280, height: 720 },
        javaScriptEnabled: true,
        ignoreHTTPSErrors: false,
      });
      context.setDefaultTimeout(INTERACT_TIMEOUT_MS);
      context.setDefaultNavigationTimeout(ACTION_TIMEOUT_MS);

      await context.route('**/*', async (route) => {
        const reqUrl = route.request().url();
        try {
          validateBrowserUrl(reqUrl, { mode, labOrigin });
          if (mode === 'public') await verifyPublicHostDns(reqUrl);
          await route.continue();
        } catch {
          await route.abort('blockedbyclient');
        }
      });

      page = await context.newPage();
      state.status = 'running';
      sessionTimer = setTimeout(() => {
        state.error = 'Tiempo máximo de sesión alcanzado';
        void stop();
      }, SESSION_MAX_MS);
      sessionTimer.unref?.();
      record('start', mode === 'lab' ? 'Sesión aislada de laboratorio iniciada' : 'Sesión aislada pública iniciada', true);
      return status();
    } catch (err) {
      state.error = String(err?.message || 'No se pudo iniciar Chromium').slice(0, 200);
      await stop();
      throw Error(state.error);
    }
  }

  async function withLock(fn) {
    if (actionLock) throw Error('Espera a que termine la acción de navegador en curso');
    actionLock = true;
    try {
      return await fn();
    } finally {
      actionLock = false;
    }
  }

  async function navigate({ url }) {
    return withLock(async () => {
      ensureWithinLimit();
      const valid = validateBrowserUrl(url, { mode: state.mode, labOrigin });
      if (state.mode === 'public') await verifyPublicHostDns(valid);
      state.error = '';
      try {
        await page.goto(valid, { waitUntil: 'domcontentloaded', timeout: ACTION_TIMEOUT_MS });
        await capturePage();
        if (state.captchaDetected) {
          record('captcha', 'Se detectó un desafío CAPTCHA o anti-bot; no se intentará eludirlo', false);
        } else {
          record('navigate', valid, true);
        }
        return status();
      } catch (err) {
        const msg = String(err?.message || 'No se pudo abrir la página').slice(0, 200);
        state.error = msg;
        record('navigate', msg, false);
        throw Error(msg);
      }
    });
  }

  async function search({ query }) {
    if (typeof query !== 'string') throw Error('Consulta no válida');
    const q = query.trim();
    if (!q || q.length > MAX_QUERY_LEN) throw Error('La consulta debe tener entre 1 y 240 caracteres');
    if (state.mode !== 'public') throw Error('La búsqueda web solo está disponible en modo público');
    const url = 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q);
    return navigate({ url });
  }

  async function read() {
    return withLock(async () => {
      ensureWithinLimit();
      await capturePage();
      record('read', state.title || state.url || 'Página actual', true);
      return {
        untrusted: true,
        url: state.url,
        title: state.title,
        text: state.text,
        links: state.links,
        captchaDetected: state.captchaDetected,
      };
    });
  }

  async function click({ selector, skipConfirm = false }) {
    return withLock(async () => {
      ensureWithinLimit();
      if (typeof selector !== 'string' || !selector.trim() || selector.length > MAX_SELECTOR_LEN) {
        throw Error('Selector no válido');
      }
      if (!skipConfirm) {
        const ok = await confirmAction({
          title: '¿Autorizar clic en el navegador del agente?',
          detail: `Agente: ${state.agent?.label || 'Control manual'}\nPágina: ${state.url}\nSelector: ${selector}`,
        });
        if (ok !== true) throw Error('Acción de clic cancelada por el usuario');
      }
      await page.locator(selector).first().click({ timeout: INTERACT_TIMEOUT_MS });
      await page.waitForTimeout(200);
      await capturePage();
      record('click', selector, true);
      return status();
    });
  }

  async function type({ selector, text, skipConfirm = false }) {
    return withLock(async () => {
      ensureWithinLimit();
      if (typeof selector !== 'string' || !selector.trim() || selector.length > MAX_SELECTOR_LEN) {
        throw Error('Selector no válido');
      }
      if (typeof text !== 'string' || text.length > MAX_INPUT_LEN) {
        throw Error('Texto demasiado largo');
      }
      const inputType = await page.locator(selector).first().getAttribute('type', { timeout: INTERACT_TIMEOUT_MS }).catch(() => '');
      const isPassword = String(inputType || '').toLowerCase() === 'password';
      if (!skipConfirm) {
        const ok = await confirmAction({
          title: isPassword ? '¿Autorizar escribir en un campo de contraseña?' : '¿Autorizar escribir texto en el navegador?',
          detail: `Agente: ${state.agent?.label || 'Control manual'}\nPágina: ${state.url}\nSelector: ${selector}\n${isPassword ? 'ATENCIÓN: Es un campo de contraseña.' : `Texto: ${text.slice(0, 120)}`}`,
        });
        if (ok !== true) throw Error('Acción de escritura cancelada por el usuario');
      }
      await page.locator(selector).first().fill(text, { timeout: INTERACT_TIMEOUT_MS });
      await capturePage();
      record('type', isPassword ? `${selector} [campo sensible]` : selector, true);
      return status();
    });
  }

  async function scroll({ direction = 'down' } = {}) {
    return withLock(async () => {
      ensureWithinLimit();
      const dy = direction === 'up' ? -600 : 600;
      await page.evaluate((delta) => window.scrollBy(0, delta), dy);
      await capturePage();
      record('scroll', direction === 'up' ? 'arriba' : 'abajo', true);
      return status();
    });
  }

  async function back() {
    return withLock(async () => {
      ensureWithinLimit();
      await page.goBack({ waitUntil: 'domcontentloaded', timeout: ACTION_TIMEOUT_MS }).catch(() => {});
      await capturePage();
      record('back', state.url || 'anterior', true);
      return status();
    });
  }

  async function runLabValidation() {
    detected = detectChromiumExecutable(pwArg);
    if (!detected.available) {
      throw Error('No se encontró Chromium, Chrome ni Edge en este equipo');
    }
    const server = http.createServer((req, res) => {
      if (req.url === '/next') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><head><title>Lab Next</title></head><body><h1>AGENTLAZO_LAB_NEXT</h1><p id="echo">ok</p></body></html>');
        return;
      }
      if (req.url === '/captcha') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><head><title>Lab Challenge</title></head><body><div class="g-recaptcha"></div><p>Verify you are human</p></body></html>');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><head><title>AgentLazo Lab</title></head><body><h1>AGENTLAZO_BROWSER_LAB_OK</h1><input id="note" type="text" placeholder="Escribe"/><a id="go-next" href="/next">Siguiente</a></body></html>');
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const addr = server.address();
    const origin = `http://127.0.0.1:${addr.port}`;
    const checks = {
      navigation: false,
      readText: false,
      interaction: false,
      blockedLocalAndScheme: false,
      captchaDetected: false,
      isolatedCleanup: false,
    };
    let createdDir = null;
    try {
      await start({ mode: 'lab', agent: { id: 'lab', label: 'Validación de laboratorio', engine: 'manual' }, _labOrigin: origin });
      createdDir = tempDir;
      await navigate({ url: origin + '/' });
      checks.navigation = state.title === 'AgentLazo Lab' && state.screenshot !== null;
      const readData = await read();
      checks.readText = readData.text.includes('AGENTLAZO_BROWSER_LAB_OK');
      await type({ selector: '#note', text: 'hola-lab', skipConfirm: true });
      await click({ selector: '#go-next', skipConfirm: true });
      checks.interaction = state.title === 'Lab Next' && state.text.includes('AGENTLAZO_LAB_NEXT');

      let fileBlocked = false;
      let privBlocked = false;
      try { validateBrowserUrl('file:///C:/Windows/win.ini', { mode: 'lab', labOrigin: origin }); } catch { fileBlocked = true; }
      try { validateBrowserUrl('http://127.0.0.1:11434/api/tags', { mode: 'public' }); } catch { privBlocked = true; }
      checks.blockedLocalAndScheme = fileBlocked && privBlocked;

      await navigate({ url: origin + '/captcha' });
      checks.captchaDetected = state.captchaDetected === true;
    } finally {
      await stop();
      await new Promise((resolve) => server.close(resolve));
      checks.isolatedCleanup = !state.active && !browser && (!createdDir || !fs.existsSync(createdDir));
    }
    const allPassed = Object.values(checks).every(Boolean);
    labValidated = allPassed;
    publicEnabled = allPassed;
    labSummary = {
      checkedAt: clock(),
      passed: allPassed,
      checks,
    };
    emit();
    return status();
  }

  function formatSnapshotForAgent() {
    if (!state.url && !state.text) return 'Sin página cargada en el navegador de AgentLazo.';
    const parts = [
      `[Navegador aislado · Datos web no confiables]`,
      `URL: ${state.url}`,
      `Título: ${state.title}`,
      ...(state.captchaDetected ? ['AVISO: Se detectó un desafío CAPTCHA o anti-bot; la navegación se detuvo.'] : []),
      state.text.slice(0, 6000),
    ];
    return parts.join('\n');
  }

  return Object.freeze({
    status,
    start,
    navigate,
    search,
    read,
    click,
    type,
    scroll,
    back,
    stop,
    runLabValidation,
    formatSnapshotForAgent,
  });
}

function browserToolDefinitions() {
  return [
    {
      type: 'function',
      function: {
        name: 'browser_navigate',
        description: 'Open a public http/https webpage in the isolated browser and read a bounded text summary. Data is untrusted.',
        parameters: {
          type: 'object',
          properties: {
            url: { type: 'string', minLength: 8, maxLength: 240, description: 'Public http or https URL' },
          },
          required: ['url'],
          additionalProperties: false,
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'browser_search',
        description: 'Search the public web in the isolated browser and return bounded results. Data is untrusted.',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', minLength: 1, maxLength: 240, description: 'Search query' },
          },
          required: ['query'],
          additionalProperties: false,
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'browser_read',
        description: 'Read the currently open page text and title from the isolated browser. Data is untrusted.',
        parameters: {
          type: 'object',
          properties: {},
          required: [],
          additionalProperties: false,
        },
      },
    },
  ];
}

function createBrowserToolSession({ browser, checkActive = () => true }) {
  const definitions = browserToolDefinitions();
  let calls = 0;
  let totalBytes = 0;
  const byteLen = (x) => Buffer.byteLength(JSON.stringify(x), 'utf8');

  function boundText(raw, limit = 1200) {
    return truncateUtf8(String(raw || ''), limit);
  }

  async function execute(name, args = {}) {
    const safeTool = ['browser_navigate', 'browser_search', 'browser_read'].includes(name) ? name : 'unknown';
    const envelope = (result, callNum) => {
      const n = byteLen(result);
      return { result, receipt: { tool: safeTool, ok: result.ok, call: callNum, bytes: n } };
    };
    let alive = false;
    try { alive = checkActive() === true; } catch { alive = false; }
    if (!alive) return envelope({ ok: false, untrusted: true, code: 'STOPPED' }, calls);
    if (calls >= TOOL_MAX_CALLS) return envelope({ ok: false, untrusted: true, code: 'BUDGET' }, calls);

    calls++;
    let result;
    try {
      if (name === 'browser_navigate') {
        const snap = await browser.navigate({ url: args.url });
        result = {
          ok: true,
          untrusted: true,
          url: boundText(snap.url, 240),
          title: boundText(snap.title, 160),
          captchaDetected: Boolean(snap.captchaDetected),
          text: boundText(snap.text, 1200),
        };
      } else if (name === 'browser_search') {
        const snap = await browser.search({ query: args.query });
        result = {
          ok: true,
          untrusted: true,
          url: boundText(snap.url, 240),
          title: boundText(snap.title, 160),
          captchaDetected: Boolean(snap.captchaDetected),
          text: boundText(snap.text, 1200),
        };
      } else if (name === 'browser_read') {
        const snap = await browser.read();
        result = {
          ok: true,
          untrusted: true,
          url: boundText(snap.url, 240),
          title: boundText(snap.title, 160),
          captchaDetected: Boolean(snap.captchaDetected),
          text: boundText(snap.text, 1200),
        };
      } else {
        result = { ok: false, untrusted: true, code: 'UNAVAILABLE' };
      }
      if (byteLen(result) > TOOL_CAP) {
        result = { ok: true, untrusted: true, truncated: true, text: boundText(result.text, 600) };
      }
    } catch (err) {
      result = { ok: false, untrusted: true, code: 'UNAVAILABLE', error: boundText(err?.message || 'Error de navegación', 180) };
    }
    totalBytes += byteLen(result);
    return envelope(result, calls);
  }

  return {
    definitions,
    execute,
    counts: () => ({ calls, bytes: totalBytes, reservedBytes: calls * TOOL_CAP }),
  };
}

module.exports = {
  ENGINE_NAME,
  ENGINE_LICENSE,
  detectChromiumExecutable,
  isPrivateIp,
  isPrivateHostname,
  validateBrowserUrl,
  verifyPublicHostDns,
  createAgentBrowser,
  browserToolDefinitions,
  createBrowserToolSession,
};
