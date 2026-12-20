/**
 * Production Subpath (/shared-home/) + PWA Service Worker & Manifest Live Verification
 * Serves dist/ strictly under /shared-home/ and verifies:
 *   1. Zero 404s across JS, CSS, icons, manifest, and WebP artwork
 *   2. Service Worker registers & activates under scope /shared-home/
 *   3. Invite redemption works under subpath, clears #invite=, and survives page reload
 *   4. Production build exposes ZERO DEV debugger UI
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const CHROME_PATH =
  process.env.CHROME_PATH ||
  'C:\\Users\\蒋宇翔\\AppData\\Local\\ms-playwright\\chromium-1248\\chrome-win64\\chrome.exe';
const DIST_DIR = process.env.DIST_DIR || 'C:\\Users\\蒋宇翔\\Desktop\\m\\test\\dist';
const TEST_CN_TOKEN = (process.env.TEST_CN_TOKEN || '').trim();
const PORT = 4175;
const CDP_PORT = 9322;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run() {
  const server = http.createServer((req, res) => {
    const clean = (req.url || '/').split('?')[0];
    if (!clean.startsWith('/shared-home')) {
      res.writeHead(404);
      res.end('outside subpath');
      return;
    }
    let rel = clean.slice('/shared-home'.length) || '/index.html';
    if (rel === '/') rel = '/index.html';
    const fp = path.join(DIST_DIR, rel);
    if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
      res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
      fs.createReadStream(fp).pipe(res);
    } else {
      res.writeHead(404);
      res.end('404 ' + clean);
    }
  });

  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  const prof = `C:\\Temp\\pwa_subpath_${Date.now()}`;
  fs.mkdirSync(prof, { recursive: true });
  const chrome = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${prof}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  try {
    await sleep(2000);
    const tab = await (
      await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?about:blank`, { method: 'PUT' })
    ).json();
    const ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener('open', r));

    let id = 1;
    const badHttp = [];
    const exceptions = [];
    const send = (method, params = {}) =>
      new Promise((resolve) => {
        const myId = id++;
        const h = (e) => {
          const d = JSON.parse(String(e.data));
          if (d.id === myId) {
            ws.removeEventListener('message', h);
            resolve(d.result);
          }
        };
        ws.addEventListener('message', h);
        ws.send(JSON.stringify({ id: myId, method, params }));
      });

    ws.addEventListener('message', (e) => {
      const d = JSON.parse(String(e.data));
      if (d.method === 'Network.responseReceived') {
        const st = d.params.response.status;
        const u = d.params.response.url;
        if (st >= 400 && !u.includes('favicon.ico')) {
          badHttp.push(`${st} ${u.split('#')[0]}`);
        }
      } else if (d.method === 'Runtime.exceptionThrown') {
        exceptions.push(d.params.exceptionDetails.text);
      }
    });

    await send('Page.enable');
    await send('Network.enable');
    await send('Runtime.enable');

    const startUrl = TEST_CN_TOKEN
      ? `http://127.0.0.1:${PORT}/shared-home/#invite=${encodeURIComponent(TEST_CN_TOKEN)}`
      : `http://127.0.0.1:${PORT}/shared-home/`;
    await send('Page.navigate', { url: startUrl });
    await sleep(4000);

    // Click primary button on invite confirmation gate
    await send('Runtime.evaluate', {
      expression: `document.querySelector('.onboarding-card button.story-btn.primary')?.click()`,
    });
    await sleep(4000);

    // Reload /shared-home/ cleanly without hash to verify reload & persistent auth + active SW!
    await send('Page.reload', {});
    await sleep(4000);

    const auditRes = await send('Runtime.evaluate', {
      expression: `(async () => {
        const regs = await navigator.serviceWorker.getRegistrations();
        const mf = await (await fetch('/shared-home/manifest.webmanifest')).json();
        const imgs = Array.from(document.querySelectorAll('img'));
        return {
          url: location.href,
          hashCleared: location.hash === '',
          hasRoom: Boolean(document.querySelector('.scene-viewport')),
          hasDevPanel: (document.body.innerText || '').includes('DEV 时差调试台'),
          swCount: regs.length,
          swScope: regs[0]?.scope || null,
          swState: regs[0]?.active?.state || regs[0]?.installing?.state || null,
          manifestStartUrl: mf.start_url,
          manifestScope: mf.scope,
          manifestIcons: mf.icons.length,
          imgTotal: imgs.length,
          imgBroken: imgs.filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.src),
        };
      })()`,
      awaitPromise: true,
      returnByValue: true,
    });

    console.log(
      JSON.stringify(
        {
          audit: auditRes.result?.value,
          badHttp,
          exceptions,
        },
        null,
        2
      )
    );
  } finally {
    chrome.kill();
    server.close();
    await sleep(400);
    try {
      fs.rmSync(prof, { recursive: true, force: true });
    } catch {
      // ignore
    }
    process.exit(0);
  }
}

run();
