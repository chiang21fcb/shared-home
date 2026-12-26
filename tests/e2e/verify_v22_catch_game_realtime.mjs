import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openTab, closeTab, sleep } from './cdp.mjs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4180/shared-home';
const OUT_DIR = process.env.OUT_DIR || path.resolve(process.cwd(), 'work/diagnostics/v22/catch');
const PORT = Number(process.env.CDP_PORT || 9396);
fs.mkdirSync(OUT_DIR, { recursive: true });
const profile = path.join(OUT_DIR, `_profile_${Date.now()}`);
const report = { checks: {}, screenshots: [], meta: {}, errors: [] };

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

async function dismissOverlays(s) {
  for (let i = 0; i < 3; i += 1) {
    if (await s.evaluate('Boolean(document.querySelector(".naming-backdrop"))')) {
      await s.evaluate(`(() => {
        const b = Array.from(document.querySelectorAll('.naming-actions button')).find((x) => /稍后|Después/.test(x.textContent || ''));
        if (b) b.click();
      })()`);
      await sleep(300);
    }
    if (await s.evaluate('Boolean(document.querySelector(".tutorial-card"))')) {
      await s.evaluate(`(() => {
        const b = Array.from(document.querySelectorAll('.tutorial-card button')).find((x) => /先自己逛逛|Mirar por mi cuenta/.test(x.textContent || ''));
        if (b) b.click();
      })()`);
      await sleep(300);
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

async function readCatchHud(s) {
  return s.evaluate(`(() => {
    const m = document.querySelector('[data-catch-modal="true"]');
    const st = document.querySelector('[data-catch-stage="true"]');
    if (!m || !st) return null;
    const r = st.getBoundingClientRect();
    let items = [];
    try { items = JSON.parse(st.dataset.catchItemsJson || '[]'); } catch {}
    return {
      mode: m.dataset.catchMode,
      phase: m.dataset.catchState,
      score: Number(m.dataset.catchScore || 0),
      combo: Number(m.dataset.catchCombo || 0),
      maxCombo: Number(m.dataset.catchMaxCombo || 0),
      time: Number(m.dataset.catchTime || 0),
      seed: Number(m.dataset.catchSeed || 0),
      rulesVersion: m.dataset.catchRulesVersion,
      runId: m.dataset.catchRunId,
      catches: Number(m.dataset.catchCatches || 0),
      misses: Number(m.dataset.catchMisses || 0),
      sockX: Number(st.dataset.catchSockX || 180),
      mouthLeft: Number(st.dataset.catchSockMouthLeft || 0),
      mouthRight: Number(st.dataset.catchSockMouthRight || 0),
      mouthTop: Number(st.dataset.catchSockMouthTop || 446),
      items,
      rect: { x: r.left, y: r.top, w: r.width, h: r.height },
      roomScrollX: document.documentElement.scrollLeft,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  })()`);
}

async function readRoomTransform(s) {
  return s.evaluate(`(() => {
    const el = document.querySelector('.scene-canvas, .room-world, [data-scene-world], .floor1-world, .floor1-camera');
    return el ? getComputedStyle(el).transform : '';
  })()`);
}

/**
 * Plays one genuine full real-time countdown (3s) + 45s game using real CDP mouse drag
 * and keyboard ArrowLeft/ArrowRight events — NO fast-forwarding or state injection.
 */
async function playFullRealtimeGame(s, { label, startSelector, testPauseResume = false, midShotName, resultShotName }) {
  const beforeTransform = await readRoomTransform(s);
  const startedBtn = await s.clickSelectorReal(startSelector);
  check(`${label} start button clicked`, startedBtn, startSelector);

  // Verify real 3s countdown starts
  const sawCountdown = await s.waitForFunction(
    `document.querySelector('[data-catch-modal="true"]')?.dataset.catchState === 'countdown'`,
    3000
  );
  check(`${label} enters 3s countdown`, sawCountdown);

  // Wait for active playing phase (real 3s countdown)
  const countdownT0 = Date.now();
  const enteredPlay = await s.waitForFunction(
    `document.querySelector('[data-catch-modal="true"]')?.dataset.catchState === 'playing'`,
    7000
  );
  const countdownElapsedMs = Date.now() - countdownT0;
  check(`${label} enters active play after real ~3s countdown`, enteredPlay && countdownElapsedMs >= 2000, { countdownElapsedMs });

  const hudStart = await readCatchHud(s);
  check(`${label} starts at ~45.0s`, hudStart && hudStart.time >= 43.0 && hudStart.time <= 45.1, { time: hudStart?.time, seed: hudStart?.seed });

  let pausedWallMs = 0;
  // Optional real pause/resume timer freeze verification
  if (testPauseResume) {
    await sleep(2200);
    const paused = await s.clickSelectorReal('[data-catch-action="pause"]');
    check(`${label} pause button works`, paused);
    await s.waitForFunction(`document.querySelector('[data-catch-modal="true"]')?.dataset.catchState === 'paused'`, 2000);
    const tAtPause = (await readCatchHud(s)).time;
    const pauseT0 = Date.now();
    await sleep(2500);
    pausedWallMs += Date.now() - pauseT0;
    const tStillPaused = (await readCatchHud(s)).time;
    check(`${label} pause genuinely freezes timer for 2.5s`, Math.abs(tAtPause - tStillPaused) <= 0.1, { tAtPause, tStillPaused });
    const resumed = await s.clickSelectorReal('[data-catch-action="resume"]');
    check(`${label} resume button works`, resumed);
    await s.waitForFunction(`document.querySelector('[data-catch-modal="true"]')?.dataset.catchState === 'playing'`, 2000);
  }

  // Real-time play loop steering the sock mouth using real pointer drags + keyboard arrows!
  const playStartWall = Date.now();
  const rect = (await readCatchHud(s)).rect;
  let pointerDown = false;
  let lastPtrX = rect.x + rect.w / 2;
  const ptrY = rect.y + rect.h * 0.86;
  let midShotTaken = false;
  let sawSockMovedByKey = false;
  let keyTestDone = false;
  let loopTicks = 0;

  while (Date.now() - playStartWall < 62000) {
    const hud = await readCatchHud(s);
    if (!hud) throw new Error(`${label}: modal disappeared unexpectedly`);
    if (hud.phase === 'finished') break;

    if (!keyTestDone && hud.time <= 40.5 && hud.phase === 'playing') {
      if (pointerDown) {
        await s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: lastPtrX, y: ptrY, button: 'left', buttons: 0, clickCount: 1 });
        pointerDown = false;
      }
      const xBefore = hud.sockX;
      await s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
      await sleep(320);
      await s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
      const xAfter = (await readCatchHud(s)).sockX;
      sawSockMovedByKey = Math.abs(xAfter - xBefore) > 8;
      check(`${label} keyboard ArrowLeft moves sock`, sawSockMovedByKey, { xBefore, xAfter });
      keyTestDone = true;
    }

    // Choose lowest active drop above mouth bottom; fall back to stage center
    const targets = hud.items
      .filter((it) => it.hbY + it.hbH <= hud.mouthTop + 34)
      .sort((a, b) => (hud.mouthTop - (a.hbY + a.hbH)) / Math.max(1, a.speed) - (hud.mouthTop - (b.hbY + b.hbH)) / Math.max(1, b.speed));

    const targetLogicalX = targets.length > 0 ? targets[0].hbX + targets[0].hbW / 2 : 180;
    const clampedLogicalX = Math.max(20, Math.min(340, targetLogicalX));
    const targetClientX = hud.rect.x + (clampedLogicalX / 360) * hud.rect.w;

    if (!pointerDown) {
      await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: targetClientX, y: ptrY });
      await s.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: targetClientX, y: ptrY, button: 'left', buttons: 1, clickCount: 1 });
      pointerDown = true;
      lastPtrX = targetClientX;
    } else {
      await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: targetClientX, y: ptrY, buttons: 1 });
      lastPtrX = targetClientX;
    }

    if (!midShotTaken && hud.phase === 'playing' && hud.time <= 24 && hud.items.length >= 1) {
      await shot(s, midShotName);
      midShotTaken = true;
    }

    loopTicks += 1;
    await sleep(110);
  }

  if (pointerDown) {
    await s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: lastPtrX, y: ptrY, button: 'left', buttons: 0, clickCount: 1 });
  }

  const activeWallElapsedMs = Date.now() - countdownT0 - countdownElapsedMs - pausedWallMs;
  const playWallElapsedMs = Date.now() - playStartWall;
  const hudEnd = await readCatchHud(s);
  const afterTransform = await readRoomTransform(s);

  check(`${label} reached finished state in real time`, hudEnd && hudEnd.phase === 'finished', { phase: hudEnd?.phase, activeWallElapsedMs, playWallElapsedMs, loopTicks });
  check(`${label} real-time active play lasted >= 44s`, activeWallElapsedMs >= 44000, { activeWallElapsedMs, playWallElapsedMs, pausedWallMs });
  check(`${label} caught real gifts with score > 0`, hudEnd && hudEnd.catches > 0 && hudEnd.score > 0, { catches: hudEnd?.catches, misses: hudEnd?.misses, score: hudEnd?.score, maxCombo: hudEnd?.maxCombo });
  check(`${label} dragging sock did NOT pan background room`, beforeTransform === afterTransform, { beforeTransform, afterTransform });
  check(`${label} zero horizontal overflow during play`, hudEnd && hudEnd.overflow <= 1, { overflow: hudEnd?.overflow });

  await sleep(450);
  await shot(s, resultShotName);
  return { ...hudEnd, playWallElapsedMs, countdownElapsedMs };
}

const chrome = await launchChrome({ port: PORT, userDataDir: profile });
let cnTab;
let clTab;
try {
  // === GAME 1: CN on 390x844 ===
  cnTab = await openTab(PORT, 'about:blank', 'catch-cn');
  const cn = cnTab.sess;
  await cn.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await cn.setViewport(390, 844, 2, true);
  await cn.navigate(`${BASE}/?seat=cn`, 2600);
  await cn.waitFor('.top-ribbon', 15000);
  await dismissOverlays(cn);

  // Start Christmas season explicitly to unlock permanent catch_cartridge
  const xmasClicked = await cn.clickSelectorReal('.wood-pill.xmas-pill');
  check('CN opens Christmas hub from top ribbon', xmasClicked);
  await cn.waitFor('.xmas-drawer, .xmas-cover, [role="dialog"]', 6000);
  await sleep(400);
  const startSeasonOk = await cn.clickByTextReal('开启我们的圣诞季', { selector: 'button' });
  check('CN explicitly starts Christmas season', startSeasonOk);
  await sleep(900);

  // Open catch game cartridge directly from Christmas Hub
  const openCartridgeOk = await cn.clickByTextReal('圣诞接礼物', { selector: 'button' });
  if (!openCartridgeOk) {
    await cn.clickByTextReal('接礼物', { selector: 'button' });
  }
  await cn.waitFor('[data-catch-modal="true"]', 8000);
  await sleep(400);

  const cnRun = await playFullRealtimeGame(cn, {
    label: 'CN game 1',
    startSelector: '[data-catch-action="start-free"]',
    testPauseResume: true,
    midShotName: '01_catch_cn_midplay_390.png',
    resultShotName: '02_catch_cn_result_390.png',
  });
  report.meta.cnRun = {
    seed: cnRun.seed,
    runId: cnRun.runId,
    score: cnRun.score,
    catches: cnRun.catches,
    misses: cnRun.misses,
    maxCombo: cnRun.maxCombo,
    playWallElapsedMs: cnRun.playWallElapsedMs,
  };

  // Verify daily +1 tree star granted for CN's 1st valid run
  await sleep(800);
  const snapAfterCn = await readRoomSnap(cn);
  const cnCatchStars = (snapAfterCn.christmas.tree.ledger || []).filter(
    (e) => e.kind === 'catch_run' && e.seat === 'cn'
  );
  check('CN 1st valid catch run awards exactly +1 tree star', cnCatchStars.length === 1 && cnCatchStars[0].amount === 1, cnCatchStars);
  check('CN run persisted to catchGame.history', (snapAfterCn.catchGame.history || []).length === 1, { historyLen: snapAfterCn.catchGame.history.length });

  // Send challenge ("留给 TA 挑战")
  const sendChlOk = await cn.clickSelectorReal('[data-catch-action="send-challenge"]');
  check('CN clicks 留给 TA 挑战', sendChlOk);
  await sleep(1000);
  const snapAfterChallenge = await readRoomSnap(cn);
  const pendingChallenge = (snapAfterChallenge.catchGame.challenges || []).find((c) => c.targetSeat === 'cl');
  check(
    'challenge created with exact CN seed & targetSeat=cl',
    Boolean(pendingChallenge && pendingChallenge.seed === cnRun.seed && pendingChallenge.originScore === cnRun.score),
    pendingChallenge
  );
  report.meta.challenge = pendingChallenge;

  // === GAME 2: CL on 360x800 accepting EXACT same seed challenge ===
  clTab = await openTab(PORT, 'about:blank', 'catch-cl');
  const cl = clTab.sess;
  await cl.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await cl.setViewport(360, 800, 2, true);
  await cl.navigate(`${BASE}/?seat=cl`, 2600);
  await cl.waitFor('.top-ribbon', 15000);
  await dismissOverlays(cl);

  // CL opens Christmas hub -> catch cartridge (should see CN's pending challenge!)
  await cl.clickSelectorReal('.wood-pill.xmas-pill');
  await sleep(500);
  const clOpenGame = (await cl.clickByTextReal('Atrapa los regalos', { selector: 'button' })) ||
    (await cl.clickByTextReal('Jugar', { selector: 'button' }));
  check('CL opens catch game from Christmas hub', clOpenGame);
  await cl.waitFor('[data-catch-modal="true"]', 8000);
  await sleep(400);

  const acceptExists = await cl.evaluate('Boolean(document.querySelector(\'[data-catch-action="start-challenge"]\'))');
  check('CL sees pending challenge accept button', acceptExists);
  const clIdleOverflow = await cl.evaluate('document.documentElement.scrollWidth - window.innerWidth');
  check('CL 360px catch modal idle zero horizontal overflow', clIdleOverflow <= 1, clIdleOverflow);

  const clRun = await playFullRealtimeGame(cl, {
    label: 'CL challenge game 2',
    startSelector: '[data-catch-action="start-challenge"]',
    testPauseResume: false,
    midShotName: '03_catch_cl_challenge_midplay_360.png',
    resultShotName: '04_catch_cl_challenge_result_360.png',
  });
  report.meta.clRun = {
    seed: clRun.seed,
    runId: clRun.runId,
    score: clRun.score,
    catches: clRun.catches,
    misses: clRun.misses,
    maxCombo: clRun.maxCombo,
    playWallElapsedMs: clRun.playWallElapsedMs,
  };

  check('CL challenge ran with EXACT same seed as CN', clRun.seed === cnRun.seed, { cnSeed: cnRun.seed, clSeed: clRun.seed });
  const diffVisible = await cl.evaluate(`(() => {
    const el = document.querySelector('[data-catch-challenge-diff]');
    return el ? { attr: el.getAttribute('data-catch-challenge-diff'), text: (el.textContent || '').trim() } : null;
  })()`);
  check('CL result screen displays challenge diff/outcome', Boolean(diffVisible), diffVisible);

  // Confirm persisted challenge response & single response guard
  await sleep(900);
  const snapFinal = await readRoomSnap(cl);
  const updatedChl = (snapFinal.catchGame.challenges || []).find((c) => c.id === pendingChallenge.id);
  check(
    'challenge response recorded once with CL score',
    Boolean(updatedChl?.response && updatedChl.response.score === clRun.score),
    updatedChl?.response
  );
  const clCatchStars = (snapFinal.christmas.tree.ledger || []).filter(
    (e) => e.kind === 'catch_run' && e.seat === 'cl'
  );
  check('CL 1st valid challenge run awards +1 tree star only', clCatchStars.length === 1 && clCatchStars[0].amount === 1, clCatchStars);
  check('history has 2 runs total (CN + CL)', snapFinal.catchGame.history.length === 2, { historyLen: snapFinal.catchGame.history.length });

  // Zero errors / external requests audit
  for (const [name, session] of [['cn', cn], ['cl', cl]]) {
    const ext = session.externalRequests.filter((u) => !u.startsWith('http://127.0.0.1') && !u.startsWith('ws://127.0.0.1'));
    check(`${name} zero external requests`, ext.length === 0, ext);
    check(`${name} zero console errors`, session.consoleErrors.length === 0, session.consoleErrors);
    check(`${name} zero uncaught exceptions`, session.exceptions.length === 0, session.exceptions);
  }

  report.finishedAt = new Date().toISOString();
  report.allPassed = Object.values(report.checks).every((c) => c.pass);
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  console.log(report.allPassed ? 'V2.2 CATCH GAME REALTIME PASSED' : 'V2.2 CATCH GAME REALTIME FAILED');
  process.exitCode = report.allPassed ? 0 : 1;
} catch (err) {
  console.error(err);
  report.errors.push(String(err?.stack || err));
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  process.exitCode = 1;
} finally {
  if (cnTab) await closeTab(PORT, cnTab.id, cnTab.sess);
  if (clTab) await closeTab(PORT, clTab.id, clTab.sess);
  await chrome.kill();
}
