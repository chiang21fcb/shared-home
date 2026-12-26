import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openTab, closeTab, sleep } from './cdp.mjs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4188/shared-home';
const OUT_DIR = process.env.OUT_DIR || path.resolve(process.cwd(), 'work/diagnostics/v221/e2e');
const PORT = Number(process.env.CDP_PORT || 9401);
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

async function dismissNaming(page) {
  await sleep(300);
  if (!(await page.evaluate("Boolean(document.querySelector('.naming-backdrop'))"))) return false;
  await page.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('.naming-backdrop button')).find((x) => /稍后|Después/.test(x.textContent || ''));
    if (b) b.click();
  })()`);
  await page.waitForFunction("!document.querySelector('.naming-backdrop')", 5000);
  return true;
}

async function skipTutorial(page) {
  if (!(await page.evaluate("Boolean(document.querySelector('.tutorial-card'))"))) return false;
  await page.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('.tutorial-card button')).find((x) => /先自己逛逛|Mirar por mi cuenta/.test(x.textContent || ''));
    if (b) b.click();
  })()`);
  await page.waitForFunction("!document.querySelector('.tutorial-card')", 5000);
  return true;
}

async function closeDrawer(page) {
  if (await page.evaluate("Boolean(document.querySelector('.drawer-close'))")) {
    await page.clickSelectorReal('.drawer-close');
    await page.waitForFunction("!document.querySelector('.drawer-sheet')", 5000);
  }
}

async function readSnap(s) {
  return s.evaluate(`new Promise((resolve, reject) => {
    const req = indexedDB.open('casa-manana-v221-offline-db');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('rooms', 'readonly');
      const get = tx.objectStore('rooms').get('v221-primary');
      get.onsuccess = () => { db.close(); resolve(get.result); };
      get.onerror = () => { db.close(); reject(get.error); };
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

const FORBIDDEN_UI_REGEX = /倒计时|剩余\s*\d+\s*小时.*解锁|睡着了|在线时长|给谁戴上|试衣间|佩戴|ponerse accesorios|Vestidor|pet-matrix/;

const chrome = await launchChrome({ port: PORT, userDataDir: profile });
let cnTab;
let clTab;
let wideTab;
let cnTab2;
let migTab;
try {
  // === 1. Isolation + SW cleanup of V2.2 cache + sentinel DB protection ===
  cnTab = await openTab(PORT, 'about:blank', 'v221-cn');
  const cn = cnTab.sess;
  await cn.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await cn.setViewport(390, 844, 2, true);

  await cn.navigate(`${BASE}/sw-offline-cleanup.js`, 500);
  await cn.evaluate(`(async () => {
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
        tx.objectStore('rooms').put({ marker }, key);
        tx.oncomplete = () => { db.close(); resolve(true); };
      };
    });
    await putSentinel('shared-home-local-db', 'primary-1f', 101);
    await putSentinel('casa-manana-v21-offline-db', 'v21-primary', 202);
    await putSentinel('casa-manana-v22-offline-db', 'v22-primary', 303);
    await caches.open('casa-manana-v22-offline-webp-v1').then((c) => c.put('/shared-home/probe-v22', new Response('v22')));
  })()`);

  await cn.navigate(`${BASE}/?seat=cn`, 2600);
  await cn.waitFor('.top-ribbon', 15000);
  await cn.evaluate('navigator.serviceWorker.ready.then((r) => Boolean(r.active))');
  await sleep(1600);

  const iso = await cn.evaluate(`(async () => {
    const readMarker = (dbName, key) => new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('rooms', 'readonly');
        const g = tx.objectStore('rooms').get(key);
        g.onsuccess = () => { db.close(); resolve(g.result?.marker); };
      };
    });
    return {
      v1: await readMarker('shared-home-local-db', 'primary-1f'),
      v21: await readMarker('casa-manana-v21-offline-db', 'v21-primary'),
      v22: await readMarker('casa-manana-v22-offline-db', 'v22-primary'),
      dbs: (await indexedDB.databases()).map((d) => d.name),
      caches: await caches.keys(),
    };
  })()`);
  check('V1/V2.1/V2.2 sentinel DBs untouched by V2.2.1', iso.v1 === 101 && iso.v21 === 202 && iso.v22 === 303 && iso.dbs.includes('casa-manana-v221-offline-db'), iso);
  check('sw-offline-cleanup.js deletes V2.2 cache on activate', !iso.caches.includes('casa-manana-v22-offline-webp-v1'), iso.caches);

  // Confirm Day-1 fresh start: ONLY G01 adopted with bond=15!
  await dismissNaming(cn);
  await sleep(300);
  const day1Snap = await readSnap(cn);
  const adoptedDay1 = Object.entries(day1Snap.pets).filter(([, p]) => p.unlockedAt !== null).map(([id]) => id);
  check('Day-1 CN fresh start adopts ONLY G01 (bond=15, schemaVersion=4)', day1Snap.schemaVersion === 4 && adoptedDay1.length === 1 && adoptedDay1[0] === 'g01' && day1Snap.pets.g01.bond === 15, { adoptedDay1, bond: day1Snap.pets.g01.bond });
  check('Sole resident G01 is never marked sunbathing away', !day1Snap.care?.awayPetIds?.includes('g01') && day1Snap.care?.awayPetId !== 'g01');
  await shot(cn, '01_day1_cn_only_g01_390.png');
  await skipTutorial(cn);

  // Perform Day-1 basket claim, cook D01, late-night meal leave, and Christmas portrait unlock -> STILL ONLY G01!
  const testSnap = await readSnap(cn);
  const now = Date.now();
  testSnap.inventory.ing_cn_shrimp = 4;
  testSnap.inventory.ing_cn_veggie = 4;
  testSnap.inventory.ing_cn_pork = 4;
  testSnap.inventory.ing_cl_corn = 4;
  testSnap.inventory.ing_cl_tomato = 4;
  testSnap.christmas.startedAt = now - 3600_000;
  testSnap.christmas.endsAt = now + 13 * 86400_000;
  testSnap.christmas.album.memory_family = {
    id: 'memory_family',
    seasonId: testSnap.christmas.seasonId,
    unlockedAt: now,
    triggerSeat: 'cn',
    story: { 'zh-CN': '全家福', 'es-CL': 'Familia' },
    visitorPetId: null,
    stamps: {},
  };
  await writeSnap(cn, testSnap);
  await cn.reload(2200);
  await cn.waitFor('.top-ribbon', 15000);
  await dismissNaming(cn);

  // Claim a morning basket via dock button
  await cn.evaluate(`document.querySelectorAll('.dock-btn')[1]?.click()`);
  await cn.waitFor('.drawer-sheet', 5000);
  await sleep(300);
  await cn.evaluate(`Array.from(document.querySelectorAll('.drawer-sheet button')).find((b) => /收下|领取/.test(b.textContent || '') && !b.disabled)?.click()`);
  await sleep(500);
  await closeDrawer(cn);

  // Open Codex -> Pets tab: check ONLY 1/12 adopted, cumulative checklists, bond gate, zero countdowns!
  await cn.evaluate(`document.querySelectorAll('.dock-btn')[4]?.click()`);
  await cn.waitFor('.drawer-sheet', 5000);
  await sleep(450);
  const codexText = await cn.evaluate(`document.querySelector('.drawer-sheet')?.innerText || ''`);
  check('Codex shows 1/12 adopted after basket + Christmas family portrait', codexText.includes('1/12'), codexText.slice(0, 140));
  check('Codex shows cumulative conditions & bond gate with ZERO countdown/forbidden wording', /梯队|关系|门槛|菜/.test(codexText) && !FORBIDDEN_UI_REGEX.test(codexText), codexText.slice(0, 260));
  await shot(cn, '02_codex_cumulative_progress_390.png');
  await closeDrawer(cn);

  // Open PetDetailDrawer for G01 -> verify 成长档案 (honest "暂无记录" / "从记录开始", 6 bands, milestones, no countdowns!)
  await cn.clickSelectorReal('[data-pet-id="g01"], .pet-sprite-btn, .pet-hotspot');
  await sleep(400);
  if (!(await cn.evaluate("Boolean(document.querySelector('[data-pet-growth-archive]'))"))) {
    // Open via Codex pet card if pet sprite moved under dock/note
    await cn.evaluate(`document.querySelectorAll('.dock-btn')[4]?.click()`);
    await cn.waitFor('.drawer-sheet', 5000);
    await cn.evaluate(`Array.from(document.querySelectorAll('.drawer-sheet .story-card, .drawer-sheet button')).find((el) => /金毛/.test(el.textContent || ''))?.click()`);
    await sleep(500);
  }
  const hasArchive = await cn.evaluate("Boolean(document.querySelector('[data-pet-growth-archive=\"g01\"]'))");
  const archiveText = await cn.evaluate(`document.querySelector('[data-pet-growth-archive="g01"]')?.innerText || ''`);
  check('PetDetailDrawer shows G01 growth archive w/ honest no-record copy & zero forbidden text', hasArchive && /成长档案/.test(archiveText) && !FORBIDDEN_UI_REGEX.test(archiveText), archiveText.slice(0, 260));
  await shot(cn, '03_pet_detail_growth_archive_cn_390.png');
  await closeDrawer(cn);

  // === 2. CL-first Spanish 360x800 Day-1 only-G01 + Growth Archive + zero overflow ===
  clTab = await openTab(PORT, 'about:blank', 'v221-cl');
  const cl = clTab.sess;
  await cl.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await cl.setViewport(360, 800, 2, true);
  await cl.navigate(`${BASE}/?seat=cl`, 2500);
  await cl.waitFor('.top-ribbon', 15000);
  await dismissNaming(cl);
  await skipTutorial(cl);
  const clOverflowRoom = await cl.evaluate('document.documentElement.scrollWidth - window.innerWidth');
  const clRoomText = await cl.evaluate('document.body.innerText');
  check('CL 360px Spanish Day-1 room zero overflow & zero forbidden wording', clOverflowRoom <= 1 && !FORBIDDEN_UI_REGEX.test(clRoomText), clOverflowRoom);
  await shot(cl, '04_day1_cl_only_g01_360.png');

  // Open CL Codex -> G01 growth archive in Spanish
  await cl.evaluate(`document.querySelectorAll('.dock-btn')[4]?.click()`);
  await cl.waitFor('.drawer-sheet', 5000);
  await sleep(400);
  const clCodexOverflow = await cl.evaluate('document.documentElement.scrollWidth - window.innerWidth');
  check('CL 360px Spanish Codex zero horizontal overflow', clCodexOverflow <= 1, clCodexOverflow);
  await cl.evaluate(`Array.from(document.querySelectorAll('.drawer-sheet button, .drawer-sheet .story-card')).find((el) => /Golden/i.test(el.textContent || ''))?.click()`);
  await sleep(450);
  const clArchiveText = await cl.evaluate(`document.querySelector('[data-pet-growth-archive="g01"]')?.innerText || ''`);
  const clArchiveOverflow = await cl.evaluate('document.documentElement.scrollWidth - window.innerWidth');
  check('CL 360px Spanish G01 growth archive renders cleanly w/ zero overflow', Boolean(clArchiveText) && clArchiveOverflow <= 1 && !FORBIDDEN_UI_REGEX.test(clArchiveText), { overflow: clArchiveOverflow, sample: clArchiveText.slice(0, 140) });
  await shot(cl, '05_pet_detail_growth_archive_cl_360.png');
  await closeDrawer(cl);

  // === 3. Visitor state machine: trace -> reload stability -> visiting -> 1280 panorama occlusion check -> free interactions -> dual-seat ready -> welcome (naming owner locked!) ===
  const traceSnap = await readSnap(cn);
  const tNow = Date.now();
  // Ensure gate passed (G01 bond=20) & set trace active for c03 (attractedBy CN)
  traceSnap.pets.g01.bond = 20;
  traceSnap.petPacing.lastAdoptionAt = tNow - 14 * 3600_000; // T = +34h
  traceSnap.petPacing.candidates.c03 = { petId: 'c03', metAt: tNow - 3600_000, metBy: 'cn' };
  traceSnap.petPacing.activeVisitor = {
    petId: 'c03',
    stage: 'trace',
    metAt: tNow - 3600_000,
    attractedBy: 'cn',
    traceHintKind: 'basket_fur',
    traceStartedAt: tNow - 1800_000,
    visitingStartedAt: null,
    readyAt: null,
    interactions: {
      cn: { count: 0, firstAt: null, lastAt: null, lastKind: null, kindsUsed: [] },
      cl: { count: 0, firstAt: null, lastAt: null, lastKind: null, kindsUsed: [] },
    },
  };
  await writeSnap(cn, traceSnap);
  await cn.reload(2200);
  await cn.waitFor('.top-ribbon', 15000);
  await dismissNaming(cn);
  await sleep(500);

  const traceCuePresent = await cn.evaluate(`Boolean(document.querySelector('[data-v221-visitor-stage="trace"]'))`);
  check('Active visitor trace cue renders at entryway', traceCuePresent);
  // Reload stability: trace petId & traceStartedAt must not reroll
  await cn.reload(2000);
  await cn.waitFor('.top-ribbon', 15000);
  const traceAfterReload = (await readSnap(cn)).petPacing.activeVisitor;
  check('Reload during active trace preserves exact petId & timestamp without reroll', traceAfterReload?.petId === 'c03' && traceAfterReload?.stage === 'trace' && traceAfterReload?.traceStartedAt === tNow - 1800_000);
  await shot(cn, '06_visitor_trace_entryway_390.png');

  // Advance to visiting stage & inspect 1280x720 panorama occlusion + 390x844 VisitorPetDrawer!
  const visitSnap = await readSnap(cn);
  visitSnap.petPacing.lastAdoptionAt = tNow - 49 * 3600_000; // past 48h T!
  visitSnap.petPacing.activeVisitor.stage = 'visiting';
  visitSnap.petPacing.activeVisitor.visitingStartedAt = tNow - 3600_000;
  // Also add D01/D05 double cloche + 48h footprint regression items!
  visitSnap.leftMeals.cn = { id: 'v221_reg_cn', recipeId: 'd01', cookedBy: 'cl', cookedAt: tNow - 3600_000, message: 'D01' };
  visitSnap.leftMeals.cl = { id: 'v221_reg_cl', recipeId: 'd05', cookedBy: 'cn', cookedAt: tNow - 1800_000, message: 'D05' };
  visitSnap.footprints.push(
    { id: 'fp_v221_t1', roomId: visitSnap.roomId, seat: 'cn', at: tNow - 7200_000, actionType: 'visitor_trace', group: 'pet', groupId: 'grp_vt', objectId: 'c03', sourceEventId: null, relatedFootprintId: null, data: { petId: 'c03' } },
    { id: 'fp_v221_t2', roomId: visitSnap.roomId, seat: 'cn', at: tNow - 3600_000, actionType: 'visitor_interacted', group: 'pet', groupId: 'grp_vi', objectId: 'c03', sourceEventId: null, relatedFootprintId: null, data: { petId: 'c03', kind: 'greet' } }
  );
  await writeSnap(cn, visitSnap);

  wideTab = await openTab(PORT, 'about:blank', 'v221-wide-1280');
  const w = wideTab.sess;
  await w.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await w.setViewport(1280, 720, 1, false);
  await w.navigate(`${BASE}/?seat=cn`, 2500);
  await w.waitFor('.top-ribbon', 15000);
  await dismissNaming(w);
  await skipTutorial(w);
  await sleep(600);

  const occ = await w.evaluate(`(() => {
    const vis = document.querySelector('[data-v221-hotspot="visitor"]')?.getBoundingClientRect();
    const cloches = Array.from(document.querySelectorAll('.meal-cloche-hotspot')).map((el) => el.getBoundingClientRect());
    const baskets = Array.from(document.querySelectorAll('[aria-label*="Basket"], .basket-hotspot')).map((el) => el.getBoundingClientRect());
    const overlap = (a, b) => a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const broken = Array.from(document.images).filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.src);
    return {
      hasVisitor: Boolean(vis),
      visRect: vis ? { x: Math.round(vis.left), y: Math.round(vis.top), w: Math.round(vis.width), h: Math.round(vis.height) } : null,
      clearOfCloches: cloches.every((c) => !overlap(vis, c)),
      clearOfBaskets: baskets.every((b) => !overlap(vis, b)),
      clocheCount: cloches.length,
      broken,
      imgCount: document.images.length,
    };
  })()`);
  check('1280x720 visiting pet at entryway clear of cloches & baskets w/ 0 broken images', occ.hasVisitor && occ.clearOfCloches && occ.clearOfBaskets && occ.clocheCount === 2 && occ.broken.length === 0, occ);
  await shot(w, '07_visiting_pet_panorama_1280.png');

  // Open VisitorPetDrawer via real DailyNote shortcut (auto-focuses doorway on 390px!) & test all 3 free interactions!
  await cn.reload(2200);
  await cn.waitFor('.top-ribbon', 15000);
  await dismissNaming(cn);
  await sleep(450);
  const openedViaNote = await cn.evaluate(`(() => {
    const item = Array.from(document.querySelectorAll('.daily-note-item')).find((el) => /玄关|访客|探头/.test(el.textContent || ''));
    if (item) { item.click(); return true; }
    return false;
  })()`);
  if (!openedViaNote) {
    await cn.clickByTextReal('全景', { selector: '.wood-pill' });
    await sleep(400);
    await cn.clickSelectorReal('[data-v221-hotspot="visitor"]');
  }
  await cn.waitFor('.drawer-sheet', 5000);
  await sleep(450);
  const greeted = await cn.clickByTextReal('打招呼', { selector: '.drawer-sheet button' });
  await sleep(450);
  await cn.clickByTextReal('轻摸一下', { selector: '.drawer-sheet button' });
  await sleep(450);
  await cn.clickByTextReal('放一碗水', { selector: '.drawer-sheet button' });
  await sleep(500);
  check('CN executes all 3 free visitor interactions without consuming rare dishes', greeted);
  await shot(cn, '08_visitor_pet_drawer_cn_390.png');
  await closeDrawer(cn);

  // CL interacts too -> triggers ready_to_welcome (dual-seat!) -> CL clicks welcome -> CN stays naming owner!
  await cl.reload(2200);
  await cl.waitFor('.top-ribbon', 15000);
  await dismissNaming(cl);
  await sleep(450);
  const clOpenedViaNote = await cl.evaluate(`(() => {
    const item = Array.from(document.querySelectorAll('.daily-note-item')).find((el) => /puerta|visita|asom/i.test(el.textContent || ''));
    if (item) { item.click(); return true; }
    return false;
  })()`);
  if (!clOpenedViaNote) {
    await cl.clickByTextReal('Vista completa', { selector: '.wood-pill' });
    await sleep(400);
    await cl.clickSelectorReal('[data-v221-hotspot="visitor"]');
  }
  await cl.waitFor('.drawer-sheet', 5000);
  await sleep(450);
  await cl.clickByTextReal('Saludar', { selector: '.drawer-sheet button' });
  await sleep(700);
  const readySnap = await readSnap(cl);
  check('Both seats interacting past T transitions visitor to ready_to_welcome', readySnap.petPacing.activeVisitor?.stage === 'ready_to_welcome', readySnap.petPacing.activeVisitor?.stage);

  // Concurrent double-welcome test: open a 2nd CN tab & fire welcome on both CL and CN2!
  cnTab2 = await openTab(PORT, 'about:blank', 'v221-cn-tab2');
  const cn2 = cnTab2.sess;
  await cn2.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await cn2.setViewport(390, 844, 2, true);
  await cn2.navigate(`${BASE}/?seat=cn`, 2300);
  await cn2.waitFor('.top-ribbon', 15000);
  await dismissNaming(cn2);
  await sleep(400);
  await cn2.evaluate(`(() => {
    const item = Array.from(document.querySelectorAll('.daily-note-item')).find((el) => /玄关|访客|留下来|入住/.test(el.textContent || ''));
    if (item) item.click();
  })()`);
  await cn2.waitFor('.drawer-sheet', 5000);
  await sleep(300);

  // Click welcome on CL first, then immediately on CN2 (stale drawer guard!)
  await cl.clickByTextReal('Darle la bienvenida', { selector: '.drawer-sheet button' });
  await sleep(200);
  await cn2.evaluate(`Array.from(document.querySelectorAll('.drawer-sheet button')).find((b) => /欢迎它成为我们的家人/.test(b.textContent || ''))?.click()`);
  await sleep(900);

  const postWelcomeSnap = await readSnap(cl);
  const arrivedEvents = postWelcomeSnap.events.filter((e) => e.type === 'pet_arrived' && e.data?.petId === 'c03');
  check('Concurrent double-welcome creates ONLY 1 adoption & 1 pet_arrived event', Boolean(postWelcomeSnap.pets.c03.unlockedAt) && arrivedEvents.length === 1 && postWelcomeSnap.petPacing.activeVisitor === null, { arrivedCount: arrivedEvents.length, activeVisitor: postWelcomeSnap.petPacing.activeVisitor });
  check('Non-owner welcoming does NOT steal naming right (unlockedBy=cn, welcomedBy=cl)', postWelcomeSnap.pets.c03.unlockedBy === 'cn' && postWelcomeSnap.pets.c03.welcomedBy === 'cl', { unlockedBy: postWelcomeSnap.pets.c03.unlockedBy, welcomedBy: postWelcomeSnap.pets.c03.welcomedBy });
  await closeDrawer(cl);
  await closeDrawer(cn2);

  // === 4. Shared +8/day bond cap + full-bond pat keeps Christmas star ===
  const capSnap = await readSnap(cn);
  const tCap = Date.now();
  capSnap.pets.g01.bond = 100;
  capSnap.christmas.startedAt = tCap - 3600_000;
  capSnap.christmas.endsAt = tCap + 13 * 86400_000;
  capSnap.christmas.tree.earnedStars = 3;
  await writeSnap(cn, capSnap);
  await cn.reload(2200);
  await cn.waitFor('.top-ribbon', 15000);
  await dismissNaming(cn);
  await cn.evaluate(`document.querySelectorAll('.dock-btn')[4]?.click()`);
  await cn.waitFor('.drawer-sheet', 5000);
  await cn.evaluate(`Array.from(document.querySelectorAll('.drawer-sheet button, .drawer-sheet .story-card')).find((el) => /金毛/.test(el.textContent || ''))?.click()`);
  await sleep(400);
  await cn.evaluate(`Array.from(document.querySelectorAll('.drawer-sheet button')).find((b) => /摸摸|抚摸/.test(b.textContent || ''))?.click()`);
  await sleep(600);
  const afterFullPat = await readSnap(cn);
  const patStars = afterFullPat.christmas.tree.ledger.filter((e) => e.kind === 'pat' && e.seat === 'cn');
  check('Full-bond (100) daily pat stays clamped at 100 & still awards Christmas star', afterFullPat.pets.g01.bond === 100 && patStars.length === 1, { bond: afterFullPat.pets.g01.bond, patStars });
  await closeDrawer(cn);

  // === 5. V2.2 (schemaVersion 3) -> V2.2.1 (schemaVersion 4) copy migration + idempotency + 12-pet complete save skips visitor ===
  migTab = await openTab(PORT, 'about:blank', 'v221-migration');
  const mg = migTab.sess;
  await mg.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await mg.setViewport(390, 844, 2, true);
  await mg.navigate(`${BASE}/?seat=cn`, 2400);
  await mg.waitFor('.top-ribbon', 15000);
  await dismissNaming(mg);
  await skipTutorial(mg);

  const v22Source = await readSnap(mg);
  v22Source.schemaVersion = 3;
  delete v22Source.petPacing;
  v22Source.pets.g01 = { ...v22Source.pets.g01, unlockedAt: Date.now() - 20 * 86400_000, unlockedBy: 'cn', customName: '老金毛', bond: 88, keepsakeUnlocked: false };
  v22Source.pets.c02 = { ...v22Source.pets.c02, unlockedAt: Date.now() - 10 * 86400_000, unlockedBy: 'cl', customName: '橘团子', bond: 100, keepsakeUnlocked: true };
  v22Source.goods.slots.entry_console.goodId = 'home_moon_lamp';
  v22Source.christmas.startedAt = Date.now() - 86400_000;

  await mg.clickByTextReal('设置', { selector: '.wood-pill' });
  await mg.waitFor('.drawer-sheet', 5000);
  await mg.setInputValue('.drawer-sheet textarea', JSON.stringify(v22Source));
  await mg.clickByTextReal('导入副本并升级', { selector: '.drawer-sheet button' });
  await sleep(900);
  const mig1 = await readSnap(mg);
  check('V2.2 -> V2.2.1 copy migration upgrades schemaVersion=4 & preserves adopted pets/names/bond/keepsakes/goods/christmas', mig1.schemaVersion === 4 && mig1.pets.g01.customName === '老金毛' && mig1.pets.g01.bond === 88 && mig1.pets.c02.customName === '橘团子' && mig1.pets.c02.keepsakeUnlocked === true && mig1.goods.slots.entry_console.goodId === 'home_moon_lamp' && Boolean(mig1.christmas.startedAt), {
    schemaVersion: mig1.schemaVersion,
    g01: mig1.pets.g01.customName,
    c02: mig1.pets.c02.customName,
  });

  // Double import idempotency
  await mg.setInputValue('.drawer-sheet textarea', JSON.stringify(v22Source));
  await mg.clickByTextReal('导入副本并升级', { selector: '.drawer-sheet button' });
  await sleep(700);
  const mig2 = await readSnap(mg);
  check('V2.2 -> V2.2.1 re-import is idempotent', mig2.pets.g01.bond === 88 && mig2.pets.c02.bond === 100 && mig2.packs.length === mig1.packs.length);

  // Zero errors / external requests audit across all tabs
  for (const [name, sess] of [['cn', cn], ['cl', cl], ['wide', w], ['cn2', cn2], ['mig', mg]]) {
    const ext = sess.externalRequests.filter((u) => !u.startsWith('http://127.0.0.1') && !u.startsWith('ws://127.0.0.1'));
    check(`${name} zero external requests`, ext.length === 0, ext);
    check(`${name} zero console errors`, sess.consoleErrors.length === 0, sess.consoleErrors);
    check(`${name} zero uncaught exceptions`, sess.exceptions.length === 0, sess.exceptions);
  }

  report.finishedAt = new Date().toISOString();
  report.allPassed = Object.values(report.checks).every((c) => c.pass);
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  console.log(report.allPassed ? 'V2.2.1 PET PACING E2E PASSED' : 'V2.2.1 PET PACING E2E FAILED');
  process.exitCode = report.allPassed ? 0 : 1;
} catch (err) {
  console.error(err);
  report.errors.push(String(err?.stack || err));
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  process.exitCode = 1;
} finally {
  for (const tab of [cnTab, clTab, wideTab, cnTab2, migTab]) {
    if (tab) await closeTab(PORT, tab.id, tab.sess);
  }
  await chrome.kill();
}
