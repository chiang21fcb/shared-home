import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openTab, closeTab, sleep } from './cdp.mjs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4180/shared-home';
const OUT_DIR = process.env.OUT_DIR || path.resolve(process.cwd(), 'work/diagnostics/v21/pwa');
const PORT = Number(process.env.CDP_PORT || 9354);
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
    const btn = await s.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll('.naming-actions button')).find((x) => /稍后|Después/.test(x.textContent || ''));
      if (b) { b.click(); return true; }
      return false;
    })()`);
    if (btn) await sleep(400);
  }
  if (await s.evaluate('Boolean(document.querySelector(".tutorial-card"))')) {
    const btn = await s.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll('.tutorial-card button')).find((x) => /先自己逛逛|Mirar por mi cuenta/.test(x.textContent || ''));
      if (b) { b.click(); return true; }
      return false;
    })()`);
    if (btn) await sleep(400);
  }
}

const chrome = await launchChrome({ port: PORT, userDataDir: profile });
let mainTab;
let mobileTab;
try {
  mainTab = await openTab(PORT, 'about:blank', 'pwa-main');
  const s = mainTab.sess;
  await s.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await s.setViewport(1280, 720, 1, false);

  // Prepare a sentinel V1 local DB + old device identity before the offline V2.1 app starts.
  await s.navigate(`${BASE}/sw-offline-cleanup.js`, 500);
  await s.evaluate(`new Promise((resolve, reject) => {
    const req = indexedDB.open('shared-home-local-db', 1);
    req.onerror = () => reject(req.error);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('rooms')) db.createObjectStore('rooms');
    };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('rooms', 'readwrite');
      tx.objectStore('rooms').put({ sentinel: 'v1-real-player-data-must-stay', marker: 12345 }, 'primary-1f');
      tx.oncomplete = () => { db.close(); resolve(true); };
    };
  })`);
  await s.evaluate(`localStorage.setItem('shared-home:seat', 'cl'); localStorage.setItem('shared-home:locale', 'es-CL');`);

  await s.navigate(`${BASE}/?seat=cn#invite=cn_fake_invite_should_be_ignored_123456`, 2400);
  await s.waitFor('.top-ribbon', 15000);
  await dismissOverlays(s);
  const isolation = await s.evaluate(`(async () => {
    const legacy = await new Promise((resolve, reject) => {
      const req = indexedDB.open('shared-home-local-db');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('rooms', 'readonly');
        const get = tx.objectStore('rooms').get('primary-1f');
        get.onsuccess = () => { db.close(); resolve(get.result); };
        get.onerror = () => reject(get.error);
      };
    });
    const dbs = await indexedDB.databases();
    return {
      legacy,
      sessionSeat: sessionStorage.getItem('casa-manana-v21-offline:tab-seat'),
      localSeat: localStorage.getItem('shared-home:seat'),
      dbNames: dbs.map((d) => d.name),
      html: document.body.innerText.slice(0, 400),
    };
  })()`);
  check('offline V2.1 ignores legacy V1 local DB and old seat identity', isolation.legacy && isolation.legacy.marker === 12345 && isolation.sessionSeat === 'cn' && isolation.localSeat === 'cl', { marker: isolation.legacy?.marker, sessionSeat: isolation.sessionSeat, localSeat: isolation.localSeat });
  check('offline V2.1 creates its own IndexedDB', isolation.dbNames.includes('casa-manana-v21-offline-db'), isolation.dbNames);
  check('fake invite fragment is never opened as a cloud invite', !/专属邀请|invitación privada|Conectando con la casita/.test(isolation.html), isolation.html.slice(0, 120));

  const pathInfo = await s.evaluate(`({
    pathname: location.pathname,
    manifestHref: document.querySelector('link[rel="manifest"]')?.href || '',
    iconSrcs: Array.from(document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')).map((l) => l.href),
    title: document.title,
  })`);
  check('page is served under /shared-home/', pathInfo.pathname.startsWith('/shared-home/'), pathInfo.pathname);
  check('manifest link resolves under /shared-home/', pathInfo.manifestHref.includes('/shared-home/manifest.webmanifest'), pathInfo.manifestHref);
  check('icon links resolve under /shared-home/', pathInfo.iconSrcs.every((href) => href.includes('/shared-home/icons/')), pathInfo.iconSrcs);

  const manifest = await s.evaluate(`fetch(document.querySelector('link[rel="manifest"]').href).then((r) => r.json())`);
  check('manifest scope is /shared-home/', manifest.scope === '/shared-home/', manifest.scope);
  check('manifest start_url is /shared-home/', manifest.start_url === '/shared-home/', manifest.start_url);
  check('manifest declares 3 icons', Array.isArray(manifest.icons) && manifest.icons.length === 3, manifest.icons?.length);

  const swReady = await s.evaluate(`(async () => {
    const reg = await navigator.serviceWorker.ready;
    return { scope: reg.scope, active: Boolean(reg.active), activeState: reg.active?.state, controller: Boolean(navigator.serviceWorker.controller) };
  })()`);
  check('service worker registered on /shared-home/', swReady.active && swReady.scope.endsWith('/shared-home/'), swReady);

  // Simulate legacy V1 caches, then re-register a fresh V2.1 SW to verify activation cleanup + cache switch.
  await s.evaluate(`Promise.all([
    caches.open('shared-home-webp-v1').then((c) => c.put('/shared-home/legacy-image-probe', new Response('legacy-v1'))),
    caches.open('shared-home-precache-v1').then((c) => c.put('/shared-home/legacy-shell-probe', new Response('legacy-shell'))),
  ])`);
  const legacyBefore = await s.evaluate(`caches.keys()`);
  check('legacy test caches created', legacyBefore.includes('shared-home-webp-v1') && legacyBefore.includes('shared-home-precache-v1'), legacyBefore);
  await s.evaluate(`navigator.serviceWorker.getRegistrations().then((rs) => Promise.all(rs.map((r) => r.unregister())))`);
  await s.reload(2000);
  await s.waitFor('.top-ribbon', 15000);
  await s.evaluate('navigator.serviceWorker.ready.then((r) => Boolean(r.active))');
  await sleep(1500);
  const legacyAfter = await s.evaluate(`caches.keys()`);
  check('legacy V1 caches removed after new SW activation', !legacyAfter.includes('shared-home-webp-v1') && !legacyAfter.includes('shared-home-precache-v1'), legacyAfter);

  await s.reload(1900);
  await s.waitFor('.top-ribbon', 15000);
  const controlled = await s.evaluate('Boolean(navigator.serviceWorker.controller)');
  check('second online load is controlled by V2.1 SW', controlled);
  const cacheKeysBeforeImage = await s.evaluate('caches.keys()');
  check('precache cache exists', cacheKeysBeforeImage.some((k) => k.startsWith('workbox-precache')), cacheKeysBeforeImage);

  const imageResult = await s.evaluate(`new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ ok: true, width: img.naturalWidth });
    img.onerror = () => resolve({ ok: false, width: 0 });
    img.src = '/shared-home/assets/dishes/dish_d15_matcha_basque.webp';
    document.body.appendChild(img);
  })`);
  check('runtime lazy image loaded', imageResult.ok && imageResult.width > 0, imageResult);
  await sleep(700);
  const cacheKeysAfterImage = await s.evaluate('caches.keys()');
  check('runtime V2.1 webp cache uses offline namespace', cacheKeysAfterImage.includes('casa-manana-v21-offline-webp-v2'), cacheKeysAfterImage);

  const assetUrls = await s.evaluate(`performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.includes('/assets/'))`);
  check('runtime assets resolve under /shared-home/assets/', assetUrls.length > 0 && assetUrls.every((u) => u.includes('/shared-home/assets/')), { count: assetUrls.length, sample: assetUrls.slice(0, 3) });

  // Offline reopen: service worker must serve the cached shell and first-paint art.
  await s.setOffline(true);
  await s.reload(2200);
  await s.waitFor('.top-ribbon', 15000);
  check('offline reopen renders the app shell', await s.evaluate('Boolean(document.querySelector(".top-ribbon"))'));
  check('offline reopen still has 1F background', await s.evaluate('Array.from(document.images).some((i) => i.src.includes("/assets/bg/bg_1f_")) && Array.from(document.images).every((i) => i.complete && i.naturalWidth > 0)'));
  await s.screenshot(path.join(OUT_DIR, '01_offline_reopen_1280.png'));
  report.screenshots.push(path.join(OUT_DIR, '01_offline_reopen_1280.png'));

  await s.waitForFunction('Array.from(document.images).length > 0 && Array.from(document.images).every((i) => i.complete)', 10000);
  await s.navigate(`${BASE}/?seat=cn`, 2200);
  await s.waitFor('.top-ribbon', 15000);
  await s.waitForFunction('Array.from(document.images).length > 0 && Array.from(document.images).every((i) => i.complete)', 10000);
  check('offline navigation to a new URL entry works', await s.evaluate('Boolean(document.querySelector(".top-ribbon"))'));
  await dismissOverlays(s);
  await s.setOffline(false);

  // 360x800 long Spanish layout check.
  mobileTab = await openTab(PORT, 'about:blank', 'pwa-mobile-es');
  const m = mobileTab.sess;
  await m.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await m.setViewport(360, 800, 1, true);
  await m.navigate(`${BASE}/?seat=cl`, 2300);
  await m.waitFor('.top-ribbon', 15000);
  await dismissOverlays(m);
  const overflowRoom = await m.evaluate('document.documentElement.scrollWidth - window.innerWidth');
  check('360px Spanish room has no horizontal overflow', overflowRoom <= 1, overflowRoom);
  await m.screenshot(path.join(OUT_DIR, '02_es_mobile_360_room.png'));
  report.screenshots.push(path.join(OUT_DIR, '02_es_mobile_360_room.png'));

  await m.clickByText('Cocina', { selector: '.dock-btn' });
  await m.waitFor('.drawer-sheet', 6000);
  const overflowKitchen = await m.evaluate('document.documentElement.scrollWidth - window.innerWidth');
  check('360px Spanish kitchen has no horizontal overflow', overflowKitchen <= 1, overflowKitchen);
  await m.screenshot(path.join(OUT_DIR, '03_es_mobile_360_kitchen.png'));
  report.screenshots.push(path.join(OUT_DIR, '03_es_mobile_360_kitchen.png'));

  await m.click('.drawer-close');
  await sleep(300);
  await m.clickByText('Cuaderno juntos', { selector: '.dock-btn' });
  await m.waitFor('.drawer-sheet', 6000);
  await m.clickByText('Pedidos', { selector: '.story-tab' });
  await m.waitFor('.order-card', 6000);
  const overflowOrders = await m.evaluate('document.documentElement.scrollWidth - window.innerWidth');
  check('360px Spanish orders has no horizontal overflow', overflowOrders <= 1, overflowOrders);
  await m.screenshot(path.join(OUT_DIR, '04_es_mobile_360_orders.png'));
  report.screenshots.push(path.join(OUT_DIR, '04_es_mobile_360_orders.png'));

  for (const [name, session] of [['main', s], ['mobile', m]]) {
    const external = session.externalRequests.filter((url) => !url.startsWith('http://127.0.0.1') && !url.startsWith('ws://127.0.0.1'));
    check(`${name} no external requests`, external.length === 0, external);
    check(`${name} no console errors`, session.consoleErrors.length === 0, session.consoleErrors);
    check(`${name} no exceptions`, session.exceptions.length === 0, session.exceptions);
  }

  report.finishedAt = new Date().toISOString();
  report.allPassed = Object.values(report.checks).every((c) => c.pass);
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  console.log(report.allPassed ? 'PWA CHECKS PASSED' : 'PWA CHECKS FAILED');
  process.exitCode = report.allPassed ? 0 : 1;
} catch (error) {
  console.error(error);
  report.errors.push(String(error?.stack || error));
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  process.exitCode = 1;
} finally {
  if (mainTab) await closeTab(PORT, mainTab.id, mainTab.sess);
  if (mobileTab) await closeTab(PORT, mobileTab.id, mobileTab.sess);
  await chrome.kill();
}
