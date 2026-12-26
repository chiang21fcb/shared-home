import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openTab, closeTab, sleep } from './cdp.mjs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4180/shared-home';
const OUT_DIR = process.env.OUT_DIR || path.resolve(process.cwd(), 'work/diagnostics/v22/christmas-dist');
const PORT = Number(process.env.CDP_PORT || 9398);
fs.mkdirSync(OUT_DIR, { recursive: true });
const profile = path.join(OUT_DIR, `_profile_${Date.now()}`);
const report = { checks: {}, screenshots: [], errors: [] };

function check(name, pass, extra) {
  report.checks[name] = { pass: Boolean(pass), ...(extra !== undefined ? { extra } : {}) };
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''}`);
  if (!pass) report.errors.push(name);
}

async function shot(page, name) {
  const file = path.join(OUT_DIR, name);
  await page.screenshot(file);
  report.screenshots.push(file);
  console.log('SHOT ' + file);
  return file;
}

async function dismissOverlays(page) {
  for (let i = 0; i < 3; i += 1) {
    if (await page.evaluate("Boolean(document.querySelector('.naming-backdrop'))")) {
      await page.evaluate(`(() => {
        const b = Array.from(document.querySelectorAll('.naming-backdrop button')).find((x) => /稍后|Después/.test(x.textContent || ''));
        if (b) b.click();
      })()`);
      await sleep(250);
    }
    if (await page.evaluate("Boolean(document.querySelector('.tutorial-card'))")) {
      await page.evaluate(`(() => {
        const b = Array.from(document.querySelectorAll('.tutorial-card button')).find((x) => /先自己逛逛|Mirar por mi cuenta/.test(x.textContent || ''));
        if (b) b.click();
      })()`);
      await sleep(250);
    }
  }
}

async function readRoomSnap(s) {
  return s.evaluate(`new Promise((resolve, reject) => {
    const req = indexedDB.open('casa-manana-v22-offline-db');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('rooms', 'readonly');
      const get = tx.objectStore('rooms').get('v22-primary');
      get.onsuccess = () => { db.close(); resolve(get.result); };
      get.onerror = () => { db.close(); reject(get.error); };
    };
  })`);
}

async function writeRoomSnap(s, snap) {
  return s.evaluate(`new Promise((resolve, reject) => {
    const req = indexedDB.open('casa-manana-v22-offline-db');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('rooms', 'readwrite');
      tx.objectStore('rooms').put(${JSON.stringify(snap)}, 'v22-primary');
      tx.oncomplete = () => { db.close(); resolve(true); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  })`);
}

const chrome = await launchChrome({ port: PORT, userDataDir: profile });
let tab;
try {
  tab = await openTab(PORT, 'about:blank', 'v22-dist-modal-check');
  const s = tab.sess;
  await s.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await s.setViewport(360, 800, 2, true);
  await s.navigate(`${BASE}/?seat=cl`, 2500);
  await s.waitFor('.top-ribbon', 15000);
  await dismissOverlays(s);

  // Seed started season, lit tree, 1 unopened CN->CL secret gift, and all 8 unlocked memories
  const snap = await readRoomSnap(s);
  const now = Date.now();
  snap.christmas.startedAt = now - 3600_000;
  snap.christmas.endsAt = now + 13 * 86400_000;
  snap.christmas.tree.earnedStars = 20;
  snap.christmas.tree.hungStars = 20;
  snap.christmas.tree.stage = 5;
  snap.christmas.tree.litAt = now - 1800_000;
  snap.christmas.tree.litBy = 'cn';
  snap.christmas.gifts.push({
    id: 'dist_gift_cn_cl',
    seasonId: snap.christmas.seasonId,
    sender: 'cn',
    recipient: 'cl',
    giftType: 'gift_bear',
    wrapId: 'wrap_ruby',
    note: 'Feliz Navidad desde Shanghái',
    sentAt: now - 1200_000,
    openedAt: null,
    replyStampId: null,
    replyNote: '',
    repliedAt: null,
    placedAt: null,
  });
  for (const id of ['memory_g01', 'memory_c02', 'memory_g05', 'memory_g04', 'memory_c05', 'memory_family', 'memory_light', 'memory_feast']) {
    snap.christmas.album[id] = {
      id,
      seasonId: snap.christmas.seasonId,
      unlockedAt: now - 600_000,
      triggerSeat: 'cl',
      story: { 'zh-CN': '12 只小家伙一起合影留念。', 'es-CL': 'Los doce amigos posaron juntos para guardar este momento.' },
      visitorPetId: null,
      stamps: {},
    };
  }
  await writeRoomSnap(s, snap);
  await s.reload(2300);
  await s.waitFor('.top-ribbon', 15000);
  await dismissOverlays(s);

  // Open Christmas Hub -> Gifts -> Open gift -> verify portal overlay sits cleanly ON TOP of header!
  await s.clickSelectorReal('.wood-pill.xmas-pill');
  await s.waitFor('.xmas-tabs', 6000);
  await s.evaluate(`document.querySelectorAll('.xmas-tab')[1]?.click()`);
  await sleep(450);
  await s.evaluate(`Array.from(document.querySelectorAll('button')).find((b) => /Abrir mi regalo/.test(b.textContent || ''))?.click()`);
  await sleep(450);
  // Advance unwrap modal to reveal bear
  for (let i = 0; i < 2; i += 1) {
    await s.evaluate(`Array.from(document.querySelectorAll('.xmas-modal-card button')).find((b) => /Desatar|Abrir|Revelar|Ver|Saltar/.test(b.textContent || ''))?.click()`);
    await sleep(400);
  }
  const giftModalMeta = await s.evaluate(`(() => {
    const m = document.querySelector('.xmas-modal-overlay');
    const hdr = document.querySelector('.xmas-header');
    if (!m || !hdr) return null;
    const hr = hdr.getBoundingClientRect();
    const topEl = document.elementFromPoint(hr.left + hr.width / 2, hr.top + hr.height / 2);
    return {
      parentTag: m.parentElement?.tagName,
      zIndex: getComputedStyle(m).zIndex,
      coversHeader: Boolean(topEl && m.contains(topEl)),
    };
  })()`);
  check('dist-offline Secret Gift modal portals to BODY & covers header cleanly', Boolean(giftModalMeta?.parentTag === 'BODY' && Number(giftModalMeta?.zIndex) >= 260 && giftModalMeta?.coversHeader), giftModalMeta);
  await shot(s, '01_dist_secret_gift_reveal_360.png');
  await s.evaluate(`Array.from(document.querySelectorAll('.xmas-modal-card button')).find((b) => /Cerrar/.test(b.textContent || ''))?.click()`);
  await sleep(300);

  // Open Album -> tap family portrait -> verify portal zoom lightbox covers header & all 12 pets uncropped!
  await s.evaluate(`document.querySelectorAll('.xmas-tab')[4]?.click()`);
  await sleep(500);
  await s.evaluate(`(() => {
    const cards = Array.from(document.querySelectorAll('.xmas-memory-card'));
    const fam = cards.find((c) => /familia|12|全家福/i.test(c.textContent || '')) || cards[5];
    fam?.click();
  })()`);
  await sleep(500);
  const albumModalMeta = await s.evaluate(`(() => {
    const m = document.querySelector('.xmas-modal-overlay');
    const hdr = document.querySelector('.xmas-header');
    const img = document.querySelector('.xmas-album-zoom-img');
    if (!m || !hdr || !img) return null;
    const hr = hdr.getBoundingClientRect();
    const topEl = document.elementFromPoint(hr.left + hr.width / 2, hr.top + hr.height / 2);
    return {
      parentTag: m.parentElement?.tagName,
      zIndex: getComputedStyle(m).zIndex,
      coversHeader: Boolean(topEl && m.contains(topEl)),
      objectFit: getComputedStyle(img).objectFit,
      imgLoaded: img.complete && img.naturalWidth > 0,
    };
  })()`);
  check('dist-offline Album zoom modal portals to BODY, covers header, objectFit=contain', Boolean(albumModalMeta?.parentTag === 'BODY' && albumModalMeta?.coversHeader && albumModalMeta?.objectFit === 'contain' && albumModalMeta?.imgLoaded), albumModalMeta);
  await shot(s, '02_dist_memory_family_zoom_360.png');

  check('zero console errors', s.consoleErrors.length === 0, s.consoleErrors);
  check('zero uncaught exceptions', s.exceptions.length === 0, s.exceptions);
  check('zero external requests', s.externalRequests.length === 0, s.externalRequests);

  report.allPassed = Object.values(report.checks).every((c) => c.pass);
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  console.log(report.allPassed ? 'DIST-OFFLINE MODAL CHECK PASSED' : 'DIST-OFFLINE MODAL CHECK FAILED');
  process.exitCode = report.allPassed ? 0 : 1;
} catch (err) {
  console.error(err);
  report.errors.push(String(err?.stack || err));
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  process.exitCode = 1;
} finally {
  if (tab) await closeTab(PORT, tab.id, tab.sess);
  await chrome.kill();
}
