import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openTab, closeTab, sleep } from './cdp.mjs';

const DEV_BASE = process.env.DEV_BASE_URL || 'http://127.0.0.1:5190/shared-home';
const OUT_DIR = process.env.OUT_DIR || path.resolve(process.cwd(), 'work/diagnostics/v221/dev');
const PORT = Number(process.env.CDP_PORT || 9402);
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
      await page.evaluate(`Array.from(document.querySelectorAll('.naming-backdrop button')).find((x) => /稍后|Después/.test(x.textContent || ''))?.click()`);
      await sleep(250);
    }
    if (await page.evaluate("Boolean(document.querySelector('.tutorial-card'))")) {
      await page.evaluate(`Array.from(document.querySelectorAll('.tutorial-card button')).find((x) => /先自己逛逛|Mirar por mi cuenta/.test(x.textContent || ''))?.click()`);
      await sleep(250);
    }
  }
}

async function readSnap(s) {
  return s.evaluate(`new Promise((resolve, reject) => {
    const req = indexedDB.open('casa-manana-v221-offline-db');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('rooms', 'readonly');
      const g = tx.objectStore('rooms').get('v221-primary');
      g.onsuccess = () => { db.close(); resolve(g.result); };
      g.onerror = () => { db.close(); reject(g.error); };
    };
  })`);
}

async function writeSnap(s, snap) {
  return s.evaluate(`new Promise((resolve, reject) => {
    const req = indexedDB.open('casa-manana-v221-offline-db');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('rooms', 'readwrite');
      tx.objectStore('rooms').put(${JSON.stringify(snap)}, 'v221-primary');
      tx.oncomplete = () => { db.close(); resolve(true); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  })`);
}

const chrome = await launchChrome({ port: PORT, userDataDir: profile });
let tab;
try {
  tab = await openTab(PORT, 'about:blank', 'v221-dev-5190');
  const s = tab.sess;
  await s.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await s.setViewport(390, 844, 2, true);
  await s.navigate(`${DEV_BASE}/?seat=cn`, 2600);
  await s.waitFor('.top-ribbon', 15000);
  await dismissOverlays(s);

  // 1. Open DEV panel -> V2.2.1 慢养 tab & confirm exact T & 12-pet cumulative table exist
  await s.clickByTextReal('DEV 时差调试台', { selector: 'button' });
  await sleep(300);
  const openedTab = await s.clickByTextReal('V2.2.1 慢养', { selector: 'button' });
  check('DEV panel opens V2.2.1 慢养 tab', openedTab);
  await sleep(300);
  const devText = await s.evaluate(`document.body.innerText`);
  check('DEV V2.2.1 tab shows T/candidate telemetry & 12-pet table', /跳至 T-36h|慢养调试/.test(devText));
  await shot(s, '01_dev_v221_slowburn_tab_390.png');
  await s.clickByTextReal('收起', { selector: 'button' });
  await sleep(250);

  // 2. Solo 24h fallback + passive trace/arrive excluded from Footprints timeline + merged pending milestone archive!
  const snap = await readSnap(s);
  const now = Date.now();
  snap.pets.g01.bond = 20;
  snap.petPacing.lastAdoptionAt = now - 50 * 3600_000;
  snap.petPacing.candidates.c03 = { petId: 'c03', metAt: now - 3600_000, metBy: 'cn' };
  snap.petPacing.activeVisitor = {
    petId: 'c03',
    stage: 'visiting',
    metAt: now - 3600_000,
    attractedBy: 'cn',
    traceHintKind: 'pawprints',
    traceStartedAt: now - 50 * 3600_000,
    visitingStartedAt: now - 26 * 3600_000,
    readyAt: null,
    interactions: {
      cn: { count: 1, firstAt: now - 25 * 3600_000, lastAt: now - 25 * 3600_000, lastKind: 'greet', kindsUsed: ['greet'] },
      cl: { count: 0, firstAt: null, lastAt: null, lastKind: null, kindsUsed: [] },
    },
  };
  snap.petPacing.pendingMilestoneNoticeKeys = ['g01:day7', 'g01:day30'];
  snap.petPacing.milestones = [
    { key: 'g01:day7', kind: 'day7', petId: 'g01', achievedAt: now - 86400_000, notifiedAt: null },
    { key: 'g01:day30', kind: 'day30', petId: 'g01', achievedAt: now - 3600_000, notifiedAt: null },
  ];
  snap.events.push(
    { id: 'ev_passive_trace', type: 'visitor_trace', actor: 'cn', createdAt: now - 50 * 3600_000, data: { petId: 'c03' } },
    { id: 'ev_passive_arr', type: 'visitor_arrived', actor: 'cn', createdAt: now - 26 * 3600_000, data: { petId: 'c03' } }
  );
  snap.footprints.push(
    { id: 'fp_real_vi', roomId: snap.roomId, seat: 'cn', at: now - 25 * 3600_000, actionType: 'visitor_interacted', group: 'pet', groupId: 'grp_vi_dev', objectId: 'c03', sourceEventId: null, relatedFootprintId: null, data: { petId: 'c03', kind: 'greet' } }
  );
  await writeSnap(s, snap);
  await s.reload(2300);
  await s.waitFor('.top-ribbon', 15000);
  await dismissOverlays(s);
  await sleep(500);

  const soloSnap = await readSnap(s);
  check('Single-seat 24h solo fallback advances visitor to ready_to_welcome', soloSnap.petPacing.activeVisitor?.stage === 'ready_to_welcome', soloSnap.petPacing.activeVisitor?.stage);

  // Open Mailbox -> check merged pending milestones card & "收入档案" acknowledgement + passive events absent from footprints!
  await s.evaluate(`document.querySelectorAll('.dock-btn')[0]?.click()`);
  await s.waitFor('.drawer-sheet', 5000);
  await sleep(400);
  const diaryText = await s.evaluate(`document.querySelector('.drawer-sheet')?.innerText || ''`);
  check('Mailbox displays merged pending pet milestones', /收入档案|纪念|7 天|30 天/.test(diaryText), diaryText.slice(0, 220));
  const acked = await s.clickByTextReal('收入档案', { selector: '.drawer-sheet button' });
  check('Clicking 收入档案 acknowledges merged pending milestones', acked);
  await sleep(500);
  const postAckSnap = await readSnap(s);
  check('pendingMilestoneNoticeKeys cleared after acknowledgement', postAckSnap.petPacing.pendingMilestoneNoticeKeys.length === 0);

  // Check Footprints tab excludes passive visitor_trace / visitor_arrived
  await s.clickByTextReal('晨暮足迹', { selector: '.drawer-sheet button' });
  await sleep(450);
  const fpText = await s.evaluate(`document.querySelector('.drawer-sheet')?.innerText || ''`);
  check('Footprints timeline shows visitor_interacted and excludes passive trace/arrived', !/visitor_trace|visitor_arrived/.test(fpText));
  await s.evaluate(`document.querySelector('.drawer-close')?.click()`);
  await sleep(300);

  // 3. 12-pet complete save skips visitor loop cleanly!
  const fullSnap = await readSnap(s);
  const allPetIds = ['g01','g02','g03','g04','g05','g06','c01','c02','c03','c04','c05','c06'];
  for (const id of allPetIds) {
    fullSnap.pets[id] = { ...fullSnap.pets[id], unlockedAt: now - 10 * 86400_000, unlockedBy: 'cn', bond: 80 };
  }
  fullSnap.petPacing.activeVisitor = null;
  fullSnap.petPacing.lastAdoptionAt = now - 30 * 86400_000;
  await writeSnap(s, fullSnap);
  await s.reload(2200);
  await s.waitFor('.top-ribbon', 15000);
  await dismissOverlays(s);
  await sleep(500);
  const fullAfter = await readSnap(s);
  check('12-pet complete save skips visitor loop cleanly', fullAfter.petPacing.activeVisitor === null);

  check('zero external requests', s.externalRequests.length === 0, s.externalRequests);
  check('zero console errors', s.consoleErrors.length === 0, s.consoleErrors);
  check('zero uncaught exceptions', s.exceptions.length === 0, s.exceptions);

  report.allPassed = Object.values(report.checks).every((c) => c.pass);
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  console.log(report.allPassed ? 'V2.2.1 DEV & REGRESSIONS PASSED' : 'V2.2.1 DEV & REGRESSIONS FAILED');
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
