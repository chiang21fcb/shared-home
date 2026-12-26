import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openTab, closeTab, sleep } from './cdp.mjs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4180/shared-home';
const OUT_DIR = process.env.OUT_DIR || path.resolve(process.cwd(), 'work/diagnostics/v22/pwa');
const PORT = Number(process.env.CDP_PORT || 9384);
fs.mkdirSync(OUT_DIR, { recursive: true });
const profile = path.join(OUT_DIR, `_profile_${Date.now()}`);
const report = { checks: {}, screenshots: [], errors: [] };
const check = (name, pass, extra) => {
  report.checks[name] = { pass: Boolean(pass), ...(extra !== undefined ? { extra } : {}) };
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''}`);
  if (!pass) report.errors.push(name);
};

async function dismissOverlays(s) {
  if (await s.evaluate('Boolean(document.querySelector(".naming-backdrop"))')) {
    await s.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll('.naming-actions button')).find((x) => /稍后|Después/.test(x.textContent || ''));
      if (b) b.click();
    })()`);
    await sleep(350);
  }
  if (await s.evaluate('Boolean(document.querySelector(".tutorial-card"))')) {
    await s.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll('.tutorial-card button')).find((x) => /先自己逛逛|Mirar por mi cuenta/.test(x.textContent || ''));
      if (b) b.click();
    })()`);
    await sleep(350);
  }
}

const chrome = await launchChrome({ port: PORT, userDataDir: profile });
let mainTab;
let mobileTab;
try {
  mainTab = await openTab(PORT, 'about:blank', 'v22-pwa-main');
  const s = mainTab.sess;
  await s.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await s.setViewport(1280, 720, 1, false);

  // Seed sentinel V1 & V2.1 local DBs to prove V2.2 offline namespace never reads or mutates either.
  await s.navigate(`${BASE}/sw-offline-cleanup.js`, 600);
  await s.evaluate(`(async () => {
    const putSentinel = (dbName, key, marker) => new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, 1);
      req.onerror = () => reject(req.error);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('rooms')) db.createObjectStore('rooms');
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('rooms', 'readwrite');
        tx.objectStore('rooms').put({ sentinel: dbName, marker }, key);
        tx.oncomplete = () => { db.close(); resolve(true); };
        tx.onerror = () => reject(tx.error);
      };
    });
    await putSentinel('shared-home-local-db', 'primary-1f', 11111);
    await putSentinel('casa-manana-v21-offline-db', 'v21-primary', 22222);
    localStorage.setItem('shared-home:seat', 'cl');
    localStorage.setItem('casa-manana-v21-offline:seat', 'cl');
  })()`);

  await s.navigate(`${BASE}/?seat=cn#invite=cn_fake_invite_must_be_ignored_987654`, 2600);
  await s.waitFor('.top-ribbon', 15000);
  await dismissOverlays(s);

  const isolation = await s.evaluate(`(async () => {
    const readSentinel = (dbName, key) => new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('rooms', 'readonly');
        const get = tx.objectStore('rooms').get(key);
        get.onsuccess = () => { db.close(); resolve(get.result); };
        get.onerror = () => reject(get.error);
      };
    });
    const dbs = await indexedDB.databases();
    return {
      v1: await readSentinel('shared-home-local-db', 'primary-1f'),
      v21: await readSentinel('casa-manana-v21-offline-db', 'v21-primary'),
      dbNames: dbs.map((d) => d.name),
      tabSeat: sessionStorage.getItem('casa-manana-v22-offline:tab-seat'),
      v1Seat: localStorage.getItem('shared-home:seat'),
      v21Seat: localStorage.getItem('casa-manana-v21-offline:seat'),
      text: document.body.innerText.slice(0, 400),
    };
  })()`);

  check('V1 and V2.1 sentinel DBs untouched by V2.2 offline', isolation.v1?.marker === 11111 && isolation.v21?.marker === 22222 && isolation.v1Seat === 'cl' && isolation.v21Seat === 'cl', isolation);
  check('V2.2 creates isolated casa-manana-v22-offline-db', isolation.dbNames.includes('casa-manana-v22-offline-db') && isolation.tabSeat === 'cn', { dbNames: isolation.dbNames, tabSeat: isolation.tabSeat });
  check('fake #invite= fragment ignored in offline mode', !/专属邀请|invitación privada|Conectando con la casita/.test(isolation.text));

  const pathInfo = await s.evaluate(`({
    pathname: location.pathname,
    manifestHref: document.querySelector('link[rel="manifest"]')?.href || '',
    iconSrcs: Array.from(document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')).map((l) => l.href),
  })`);
  check('served under /shared-home/', pathInfo.pathname.startsWith('/shared-home/'), pathInfo.pathname);
  check('manifest link resolves under /shared-home/', pathInfo.manifestHref.includes('/shared-home/manifest.webmanifest'), pathInfo.manifestHref);
  check('icon links resolve under /shared-home/', pathInfo.iconSrcs.every((h) => h.includes('/shared-home/icons/')), pathInfo.iconSrcs);

  const manifest = await s.evaluate(`fetch(document.querySelector('link[rel="manifest"]').href).then((r) => r.json())`);
  check('manifest scope & start_url are /shared-home/', manifest.scope === '/shared-home/' && manifest.start_url === '/shared-home/' && manifest.icons?.length === 3, { scope: manifest.scope, start_url: manifest.start_url, icons: manifest.icons?.length });

  const swReady = await s.evaluate(`(async () => {
    const reg = await navigator.serviceWorker.ready;
    return { scope: reg.scope, active: Boolean(reg.active), state: reg.active?.state };
  })()`);
  check('service worker registered and active on /shared-home/', swReady.active && swReady.scope.endsWith('/shared-home/'), swReady);

  // Create fake legacy V1 & V2.1 caches, unregister & reload to verify sw-offline-cleanup.js deletes all 3.
  await s.evaluate(`Promise.all([
    caches.open('shared-home-webp-v1').then((c) => c.put('/shared-home/probe-v1', new Response('v1'))),
    caches.open('shared-home-precache-v1').then((c) => c.put('/shared-home/probe-v1-pre', new Response('v1p'))),
    caches.open('casa-manana-v21-offline-webp-v2').then((c) => c.put('/shared-home/probe-v21', new Response('v21'))),
  ])`);
  const beforeCaches = await s.evaluate(`caches.keys()`);
  check('legacy V1 and V2.1 caches created for cleanup test', beforeCaches.includes('shared-home-webp-v1') && beforeCaches.includes('shared-home-precache-v1') && beforeCaches.includes('casa-manana-v21-offline-webp-v2'), beforeCaches);

  await s.evaluate(`navigator.serviceWorker.getRegistrations().then((rs) => Promise.all(rs.map((r) => r.unregister())))`);
  await s.reload(2200);
  await s.waitFor('.top-ribbon', 15000);
  await s.evaluate('navigator.serviceWorker.ready.then((r) => Boolean(r.active))');
  await sleep(1600);
  const afterCaches = await s.evaluate(`caches.keys()`);
  check(
    'sw-offline-cleanup.js removes V1 & V2.1 caches on activate',
    !afterCaches.includes('shared-home-webp-v1') &&
      !afterCaches.includes('shared-home-precache-v1') &&
      !afterCaches.includes('casa-manana-v21-offline-webp-v2'),
    afterCaches
  );

  // Reload so the V2.2 SW actively controls fetches, then verify runtime .webp caching works with ZERO SW errors!
  await s.reload(2000);
  await s.waitFor('.top-ribbon', 15000);
  const controlled = await s.evaluate('Boolean(navigator.serviceWorker.controller)');
  check('second online load controlled by V2.2 SW', controlled);

  const lazyDish = await s.evaluate(`new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ ok: true, w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => resolve({ ok: false, w: 0, h: 0 });
    img.src = '/shared-home/assets/v22/food/x01_ginger.webp';
    document.body.appendChild(img);
  })`);
  check('SW-controlled runtime lazy V2.2 webp loads cleanly', lazyDish.ok && lazyDish.w > 0, lazyDish);
  await sleep(800);
  const v22Caches = await s.evaluate('caches.keys()');
  check('runtime cache uses casa-manana-v22-offline-webp-v1', v22Caches.includes('casa-manana-v22-offline-webp-v1'), v22Caches);

  // Verify no retired asset URL was requested.
  const assetUrls = await s.evaluate(`performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.includes('/assets/'))`);
  const badAssetUrls = assetUrls.filter((u) => /\/accessories\/|\/layers\/acc_|_nocollar|ref_pets_check/.test(u));
  check('zero retired asset URLs requested', badAssetUrls.length === 0 && assetUrls.every((u) => u.includes('/shared-home/assets/')), { count: assetUrls.length, badAssetUrls });

  // Offline reload test
  await s.setOffline(true);
  await s.reload(2400);
  await s.waitFor('.top-ribbon', 15000);
  await s.waitForFunction('Array.from(document.images).length > 0 && Array.from(document.images).every((i) => i.complete)', 10000);
  const offlineImgs = await s.evaluate(`({
    shell: Boolean(document.querySelector('.top-ribbon')),
    hasBg: Array.from(document.images).some((i) => i.src.includes('/assets/bg/bg_1f_')),
    broken: Array.from(document.images).filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.src),
    total: document.images.length,
  })`);
  check('offline reload serves cached shell & 1F images with 0 broken', offlineImgs.shell && offlineImgs.hasBg && offlineImgs.broken.length === 0, offlineImgs);
  const offlineShot = path.join(OUT_DIR, '01_v22_offline_reload_1280.png');
  await s.screenshot(offlineShot);
  report.screenshots.push(offlineShot);

  // Also test fresh offline navigation to /shared-home/?seat=cn
  await s.navigate(`${BASE}/?seat=cn`, 2200);
  await s.waitFor('.top-ribbon', 15000);
  check('offline navigation works under /shared-home/', await s.evaluate('Boolean(document.querySelector(".top-ribbon"))'));
  await s.setOffline(false);

  // 360x800 Spanish overflow check + screenshot
  mobileTab = await openTab(PORT, 'about:blank', 'v22-pwa-mobile-es');
  const m = mobileTab.sess;
  await m.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await m.setViewport(360, 800, 1, true);
  await m.navigate(`${BASE}/?seat=cl`, 2400);
  await m.waitFor('.top-ribbon', 15000);
  await dismissOverlays(m);
  const esOverflow = await m.evaluate('document.documentElement.scrollWidth - window.innerWidth');
  check('360px Spanish room zero horizontal overflow', esOverflow <= 1, esOverflow);
  const esShot = path.join(OUT_DIR, '02_v22_pwa_es_360_room.png');
  await m.screenshot(esShot);
  report.screenshots.push(esShot);

  for (const [name, session] of [['main', s], ['mobile', m]]) {
    const ext = session.externalRequests.filter((u) => !u.startsWith('http://127.0.0.1') && !u.startsWith('ws://127.0.0.1'));
    check(`${name} zero external requests`, ext.length === 0, ext);
    check(`${name} zero 404/bad HTTP responses`, session.badHttpResponses.length === 0, session.badHttpResponses);
    check(`${name} zero console errors`, session.consoleErrors.length === 0, session.consoleErrors);
    check(`${name} zero uncaught exceptions`, session.exceptions.length === 0, session.exceptions);
  }

  report.finishedAt = new Date().toISOString();
  report.allPassed = Object.values(report.checks).every((c) => c.pass);
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  console.log(report.allPassed ? 'V2.2 PWA CHECKS PASSED' : 'V2.2 PWA CHECKS FAILED');
  process.exitCode = report.allPassed ? 0 : 1;
} catch (err) {
  console.error(err);
  report.errors.push(String(err?.stack || err));
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  process.exitCode = 1;
} finally {
  if (mainTab) await closeTab(PORT, mainTab.id, mainTab.sess);
  if (mobileTab) await closeTab(PORT, mobileTab.id, mobileTab.sess);
  await chrome.kill();
}
