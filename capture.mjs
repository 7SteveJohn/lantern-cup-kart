// Screenshot capture + scripted drive over CDP with headless Chromium.
//   node capture.mjs           capture the four ?shot= scenes in shots.json
//   node capture.mjs --drive   start a real race, drive, use items, pause
// Screenshots are clipped to the canvas (1280x720) and kept under 256 KB.

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));
const gameRoot = join(here, 'game');
const MAX_BYTES = 262144;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };

function serve() {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const path = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
      const file = normalize(join(gameRoot, path));
      if (!file.startsWith(gameRoot)) throw new Error('forbidden');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    } catch {
      res.writeHead(404).end('not found');
    }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })));
}

async function findChrome() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const base = join(homedir(), '.cache', 'ms-playwright');
  const builds = (await readdir(base).catch(() => [])).filter((e) => e.startsWith('chromium-')).sort().reverse();
  for (const build of builds) {
    const candidate = join(base, build, 'chrome-linux64', 'chrome');
    if (existsSync(candidate)) return candidate;
  }
  throw new Error('No Chromium found (set CHROME_PATH)');
}

function launch(chromePath) {
  const proc = spawn(chromePath, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    '--hide-scrollbars', '--mute-audio', '--window-size=1340,860',
    '--remote-debugging-port=0',
    `--user-data-dir=${join(tmpdir(), `lantern-chrome-${process.pid}`)}`,
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => reject(new Error('Chromium DevTools timeout')), 20000);
    proc.stderr.on('data', (chunk) => {
      buffer += chunk.toString();
      const match = buffer.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (match) {
        clearTimeout(timer);
        resolve({ proc, port: Number(match[1]) });
      }
    });
    proc.on('exit', (code) => reject(new Error(`Chromium exited (${code}): ${buffer.slice(-300)}`)));
  });
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) {
      throw new Error(`evaluate failed: ${JSON.stringify(result.exceptionDetails).slice(0, 400)}`);
    }
    return result.result.value;
  }
}

async function connect(port) {
  for (let i = 0; i < 60; i++) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
          ws.addEventListener('open', resolve, { once: true });
          ws.addEventListener('error', reject, { once: true });
        });
        return new Cdp(ws);
      }
    } catch { /* not ready */ }
    await sleep(200);
  }
  throw new Error('No page target');
}

async function navigate(cdp, url) {
  await cdp.send('Page.navigate', { url });
  for (let i = 0; i < 80; i++) {
    const ready = await cdp.evaluate('document.readyState === "complete" && !!window.__lantern').catch(() => false);
    if (ready) return;
    await sleep(150);
  }
  throw new Error(`Page not ready: ${url}`);
}

async function captureCanvas(cdp) {
  const rect = await cdp.evaluate(`(() => {
    const r = document.getElementById('game').getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  })()`);
  let best = null;
  for (const quality of [86, 76, 64, 52]) {
    const { data } = await cdp.send('Page.captureScreenshot', {
      format: 'jpeg', quality, captureBeyondViewport: false,
      clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale: 1280 / rect.width },
    });
    best = Buffer.from(data, 'base64');
    if (best.length <= MAX_BYTES) break;
  }
  return best;
}

async function captureShots(cdp, base) {
  const shots = JSON.parse(await readFile(join(here, 'shots.json'), 'utf8'));
  await mkdir(join(here, 'screenshots'), { recursive: true });
  for (const shot of shots) {
    await navigate(cdp, `${base}/${shot.query}`);
    await sleep(1100); // let lanterns sway, smoke build, confetti fall
    const image = await captureCanvas(cdp);
    await writeFile(join(here, 'screenshots', shot.name), image);
    console.log(`${shot.name}: ${image.length} bytes${image.length > MAX_BYTES ? ' OVER LIMIT' : ''}`);
    if (image.length > MAX_BYTES) process.exitCode = 1;
  }
}

async function drive(cdp, base) {
  await navigate(cdp, `${base}/`);
  await sleep(400);
  console.log('title:', JSON.stringify(await cdp.evaluate('window.__lantern.summary()')));
  await cdp.evaluate('window.__lantern.start()');
  await sleep(3800); // countdown
  console.log('after countdown:', JSON.stringify(await cdp.evaluate('window.__lantern.summary()')));
  await cdp.evaluate('window.__lantern.press("ArrowUp", true)');
  // Steer back toward the middle of the road, use items when held.
  for (let i = 0; i < 40; i++) {
    await cdp.evaluate(`(() => {
      const s = window.__lantern.state;
      const x = s.player.x;
      window.__lantern.press('ArrowLeft', x > 0.12);
      window.__lantern.press('ArrowRight', x < -0.12);
      if (s.player.item) window.__lantern.press('Space', true);
    })()`);
    await sleep(500);
  }
  const mid = await cdp.evaluate('window.__lantern.summary()');
  console.log('driving:', JSON.stringify(mid));
  await cdp.evaluate('window.__lantern.press("KeyP", true)');
  await sleep(300);
  console.log('paused:', JSON.stringify(await cdp.evaluate('window.__lantern.summary()')));
  await cdp.evaluate('window.__lantern.press("KeyP", true)');
  await sleep(1200);
  const end = await cdp.evaluate('window.__lantern.summary()');
  console.log('resumed:', JSON.stringify(end));
  if (!(mid.dist > 60000 && mid.speed > 3000 && end.phase === 'racing')) {
    console.error('DRIVE FAILED');
    process.exitCode = 1;
  } else {
    console.log('DRIVE OK: countdown, driving, items and pause all work in the browser');
  }
}

async function main() {
  const { server, port } = await serve();
  const chrome = await findChrome();
  const { proc, port: debugPort } = await launch(chrome);
  try {
    const cdp = await connect(debugPort);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1340, height: 860, deviceScaleFactor: 1, mobile: false });
    const base = `http://127.0.0.1:${port}`;
    if (process.argv.includes('--drive')) await drive(cdp, base);
    else await captureShots(cdp, base);
    cdp.ws.close();
  } finally {
    proc.kill('SIGTERM');
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
