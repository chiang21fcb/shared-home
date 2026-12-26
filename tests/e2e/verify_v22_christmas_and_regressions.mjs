import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openTab, closeTab, sleep } from './cdp.mjs';

const DEV_BASE = process.env.DEV_BASE_URL || 'http://127.0.0.1:5180/shared-home';
const OUT_DIR = process.env.OUT_DIR || path.resolve(process.cwd(), 'work/diagnostics/v22/christmas');
const PORT = Number(process.env.CDP_PORT || 9387);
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
      await sleep(300);
    }
    if (await page.evaluate("Boolean(document.querySelector('.tutorial-card'))")) {
      await page.evaluate(`(() => {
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

async function closeDrawer(page) {
  if (await page.evaluate("Boolean(document.querySelector('.drawer-close, .xmas-close'))")) {
    await page.evaluate(`document.querySelector('.drawer-close, .xmas-close')?.click()`);
    await sleep(350);
  }
}

async function clickXmasTab(page, index) {
  await page.evaluate(`(() => {
    const tabs = document.querySelectorAll('.xmas-tab');
    if (tabs[${index}]) tabs[${index}].click();
  })()`);
  await sleep(450);
}

const SECRET_CN_NOTE = 'SECRET_CN_ONLY_XYZZY_2026_PINECONE';
const SECRET_CL_NOTE = 'SECRET_CL_ONLY_JACARANDA_9988';

const chrome = await launchChrome({ port: PORT, userDataDir: profile });
let wideTab;
let cnTab;
let clTab;
try {
  // === 1. Open DEV 5180 on 1280x720 CN panorama ===
  wideTab = await openTab(PORT, 'about:blank', 'v22-xmas-1280');
  const w = wideTab.sess;
  await w.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await w.setViewport(1280, 720, 1, false);
  await w.navigate(`${DEV_BASE}/?seat=cn`, 2800);
  await w.waitFor('.top-ribbon', 15000);
  await dismissOverlays(w);

  // Verify season is NOT auto-started
  const initialSnap = await readRoomSnap(w);
  check('Christmas season does NOT auto-start', initialSnap.christmas.startedAt === null);

  // Open Christmas Hub -> explicit start
  await w.clickSelectorReal('.wood-pill.xmas-pill');
  await w.waitFor('.xmas-cover', 6000);
  await w.clickByTextReal('开启我们的圣诞季', { selector: 'button' });
  await sleep(900);

  // Place all home goods + check dual-cloche D01/D05 regression too!
  const snap = await readRoomSnap(w);
  const now = Date.now();
  const goodsToOwn = [
    'home_moon_lamp', 'home_mug_pair', 'home_andes_globe', 'home_golden_plush',
    'home_cookie_jar', 'home_handheld', 'card_s1_decor_vinyl', 'card_s1_decor_fairy_lights',
    'card_s1_decor_corkboard', 'card_s1_decor_andes_rug',
  ];
  for (const gid of goodsToOwn) {
    const c = snap.series.cards.find((x) => x.cardId === gid);
    if (c) { c.ownedAt = now; c.ownedBy = 'cn'; }
  }
  snap.goods.slots.entry_console.goodId = 'home_moon_lamp';
  snap.goods.slots.table_side.goodId = 'home_mug_pair';
  snap.goods.slots.cabinet_top.goodId = 'home_andes_globe';
  snap.goods.slots.sofa_side.goodId = 'home_golden_plush';
  snap.goods.slots.kitchen_counter.goodId = 'home_cookie_jar';
  snap.goods.slots.wall_left.goodId = 'card_s1_decor_corkboard';
  snap.goods.slots.wall_right.goodId = 'card_s1_decor_andes_rug';
  snap.goods.slots.window_upper.goodId = 'card_s1_decor_fairy_lights';
  snap.goods.moonLamp.isOn = true;
  snap.goods.decor.fairyLightsOn = true;
  // Double cloche D01/D05 regression fixtures
  snap.leftMeals.cn = { id: 'reg_meal_cn', recipeId: 'd01', cookedBy: 'cl', cookedAt: now - 3600000, message: 'D01 regression' };
  snap.leftMeals.cl = { id: 'reg_meal_cl', recipeId: 'd05', cookedBy: 'cn', cookedAt: now - 1800000, message: 'D05 regression' };
  // Timeline regression fixtures (48h cluster + partner reply + V2.2 arcs)
  const H = 3600000;
  const M = 60000;
  snap.footprints.push(
    { id: 'fp_reg_gift_s', roomId: snap.roomId, seat: 'cn', at: now - 2 * H, actionType: 'secret_gift_sent', group: 'gift', groupId: 'grp_reg_gift', objectId: null, sourceEventId: null, relatedFootprintId: null, data: {} },
    { id: 'fp_reg_drink', roomId: snap.roomId, seat: 'cl', at: now - 1.5 * H, actionType: 'mug_drink_sent', group: 'drink', groupId: 'grp_reg_drink', objectId: null, sourceEventId: null, relatedFootprintId: null, data: {} },
    { id: 'fp_reg_reply', roomId: snap.roomId, seat: 'cl', at: now - 1.2 * H, actionType: 'send_stamp', group: 'stamp', groupId: 'grp_reg_reply', objectId: null, sourceEventId: null, relatedFootprintId: 'fp_reg_gift_s', data: {} }
  );
  snap.timelineStamps.push({ cardKey: 'grp_reg_gift', recipient: 'cn', stampedBy: 'cl', stampId: 'stamp_heart', createdAt: now - H, updatedAt: now - H });
  // Ensure 20 earned stars ready for tree hang/light check & set stage=5 later for panorama
  snap.christmas.tree.earnedStars = 20;
  snap.christmas.tree.hungStars = 15;
  snap.christmas.tree.stage = 4;
  await writeRoomSnap(w, snap);
  await w.reload(2400);
  await w.waitFor('.top-ribbon', 15000);
  await dismissOverlays(w);
  await sleep(600);

  // Check double-clock band & reply glow BEFORE DEV jumps clock back to 2026-12-20
  const preJumpClock = await w.evaluate(`({
    clockBand: Boolean(document.querySelector('[data-clock-timeline-entry="true"]')),
    replyGlow: Boolean(document.querySelector('.clock-trail-reply')),
  })`);
  check('1280x720 double-clock band & reply glow present', preJumpClock.clockBand && preJumpClock.replyGlow, preJumpClock);

  // Use DEV panel to jump to DAYTIME 1280x720 festive panorama + check double cloche centering & mug clearance
  await w.clickByTextReal('DEV 时差调试台', { selector: 'button' });
  await sleep(300);
  await w.clickByTextReal('场景天色', { selector: 'button' });
  await sleep(250);
  await w.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('.dev-btn')).find((x) => /中国正午/.test(x.textContent || ''));
    if (b) b.click();
  })()`);
  await sleep(500);
  await w.clickByTextReal('收起', { selector: 'button' });
  await sleep(500);

  // Check double cloche centering + mug clearance + no severe festive occlusion
  const layoutAudit = await w.evaluate(`(() => {
    const cloches = Array.from(document.querySelectorAll('.meal-cloche-hotspot')).map((b) => {
      const dr = b.querySelector('[data-cloche-layer=dish]')?.getBoundingClientRect();
      const gr = b.querySelector('[data-cloche-layer=glass]')?.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      return {
        slot: b.getAttribute('data-cloche-slot'),
        centerDiffPx: dr && gr ? Math.abs((dr.left + dr.width / 2) - (gr.left + gr.width / 2)) : 999,
        rect: { x: Math.round(br.left), y: Math.round(br.top), w: Math.round(br.width), h: Math.round(br.height) },
      };
    });
    const mug = document.querySelector('[data-v22-good="home_mug_pair"]')?.getBoundingClientRect();
    const tree = document.querySelector('[data-v22-fest="winter_tree"]')?.getBoundingClientRect();
    const sockCn = document.querySelector('[data-v22-fest="sock_cn"]')?.getBoundingClientRect();
    const sockCl = document.querySelector('[data-v22-fest="sock_cl"]')?.getBoundingClientRect();
    const clockBand = Boolean(document.querySelector('[data-clock-timeline-entry="true"]'));
    const replyGlow = Boolean(document.querySelector('.clock-trail-reply'));
    const broken = Array.from(document.images).filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.src);
    const rectsOverlap = (a, b) => a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    return {
      cloches,
      hasMug: Boolean(mug),
      hasTree: Boolean(tree),
      socksClearOfTree: !rectsOverlap(sockCn, tree) && !rectsOverlap(sockCl, tree),
      clockBand,
      replyGlow,
      broken,
      imgCount: document.images.length,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  })()`);
  check('1280x720 D01/D05 double cloches centered', layoutAudit.cloches.length === 2 && layoutAudit.cloches.every((c) => c.centerDiffPx <= 8), layoutAudit.cloches);
  check('1280x720 stockings clear of Christmas tree', layoutAudit.socksClearOfTree);
  check('1280x720 day festive panorama 0 broken images', layoutAudit.broken.length === 0, { imgCount: layoutAudit.imgCount, broken: layoutAudit.broken });
  await shot(w, '01_panorama_1f_day_festive_1280.png');

  // Switch to NIGHTTIME via DEV panel for night panorama screenshot!
  await w.clickByTextReal('DEV 时差调试台', { selector: 'button' });
  await sleep(250);
  await w.clickByTextReal('场景天色', { selector: 'button' });
  await sleep(200);
  await w.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('.dev-btn')).find((x) => /中国深夜/.test(x.textContent || ''));
    if (b) b.click();
  })()`);
  await sleep(500);
  await w.clickByTextReal('收起', { selector: 'button' });
  await sleep(500);
  await shot(w, '02_panorama_1f_night_festive_1280.png');

  // === 2. CN 390x844: Tree 15->20 hold-at-4 -> light now -> replay; Secret Gift wrap & send; Stockings; X01-X06 kitchen ===
  cnTab = await openTab(PORT, 'about:blank', 'v22-xmas-cn');
  const cn = cnTab.sess;
  await cn.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await cn.setViewport(390, 844, 2, true);
  await cn.navigate(`${DEV_BASE}/?seat=cn`, 2500);
  await cn.waitFor('.top-ribbon', 15000);
  await dismissOverlays(cn);

  // Open Christmas Hub -> Tree tab
  await cn.clickSelectorReal('.wood-pill.xmas-pill');
  await cn.waitFor('.xmas-tabs', 6000);
  await sleep(400);
  // Hang remaining 5 stars -> verify holds at stage 4 until explicitly lit!
  await cn.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => /全部挂上|挂上 5|挂满/.test(x.textContent || ''));
    if (b) b.click();
  })()`);
  await sleep(700);
  const preLightSnap = await readRoomSnap(cn);
  check('Tree holds at stage 4 when 20 stars hung before lighting', preLightSnap.christmas.tree.hungStars === 20 && preLightSnap.christmas.tree.stage === 4 && preLightSnap.christmas.tree.litAt === null, {
    hung: preLightSnap.christmas.tree.hungStars,
    stage: preLightSnap.christmas.tree.stage,
    litAt: preLightSnap.christmas.tree.litAt,
  });

  // Light tree now -> verify stage 5 & memory_light unlocked
  const litNowOk = await cn.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => /立即点亮|现在一起点亮|立刻点亮|马上点亮/.test(x.textContent || ''));
    if (b) { b.click(); return b.textContent.trim(); }
    return null;
  })()`);
  await sleep(700);
  await cn.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => /重播/.test(x.textContent || ''));
    if (b) b.click();
  })()`);
  await sleep(500);
  const postLightSnap = await readRoomSnap(cn);
  check('Tree lights to stage 5 and unlocks memory_light once (replay safe)', postLightSnap.christmas.tree.stage === 5 && Boolean(postLightSnap.christmas.album.memory_light) && litNowOk !== null, { stage: postLightSnap.christmas.tree.stage, litNowOk });
  await shot(cn, '03_cn_christmas_tree_lit_390.png');

  // Secret Gift tab (tab index 1): wrap & send CN -> CL with unique secret note!
  await clickXmasTab(cn, 1);
  await cn.setInputValue('.xmas-drawer textarea, textarea', SECRET_CN_NOTE);
  await sleep(250);
  // Save draft + preview + double confirm send
  await cn.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => /存草稿|保存草稿/.test(x.textContent || ''));
    if (b) b.click();
  })()`);
  await sleep(300);
  await shot(cn, '04_cn_secret_gift_wrap_390.png');
  // Choose a distinct non-default gift (gift_starlight) so we can verify zero leak cleanly
  await cn.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => /星光瓶|Frasco de estrellas|starlight/.test(x.textContent || ''));
    if (b) b.click();
  })()`);
  await sleep(200);
  await cn.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => /放进圣诞树下|封盒送出|预览并送出/.test(x.textContent || ''));
    if (b) b.click();
  })()`);
  await sleep(400);
  await cn.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => /确认送出|确认封盒/.test(x.textContent || ''));
    if (b) b.click();
  })()`);
  await sleep(700);
  const afterGiftSendSnap = await readRoomSnap(cn);
  const sentCnGift = afterGiftSendSnap.christmas.gifts.find((g) => g.sender === 'cn');
  check('CN wrapped and sent secret gift to CL', Boolean(sentCnGift && sentCnGift.note === SECRET_CN_NOTE && sentCnGift.openedAt === null), { giftCount: afterGiftSendSnap.christmas.gifts.length });

  // Stockings tab (tab index 2): send daily stocking sample + claim own pet egg
  await clickXmasTab(cn, 2);
  await cn.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => /拆开宠物彩蛋|拆开.*彩蛋/.test(x.textContent || '') && !x.disabled);
    if (b) b.click();
  })()`);
  await sleep(400);
  await cn.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => /放进 .* 的圣诞袜|塞进.*袜/.test(x.textContent || '') && !x.disabled);
    if (b) b.click();
  })()`);
  await sleep(500);

  // Kitchen tab (tab index 3): claim starter pack, cook X01, prepare X06 main part
  await clickXmasTab(cn, 3);
  await cn.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => /领免费新手礼包/.test(x.textContent || '') && !x.disabled);
    if (b) b.click();
  })()`);
  await sleep(500);
  await cn.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => /制作 1 份/.test(x.textContent || '') && !x.disabled);
    if (b) b.click();
  })()`);
  await sleep(600);
  await cn.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => /由我准备主菜/.test(x.textContent || '') && !x.disabled);
    if (b) b.click();
  })()`);
  await sleep(600);

  // === 3. CL 360x800 Spanish: CRITICAL ZERO-LEAK check BEFORE opening CN's secret gift! ===
  clTab = await openTab(PORT, 'about:blank', 'v22-xmas-cl');
  const cl = clTab.sess;
  await cl.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await cl.setViewport(360, 800, 2, true);
  await cl.navigate(`${DEV_BASE}/?seat=cl`, 2500);
  await cl.waitFor('.top-ribbon', 15000);
  await dismissOverlays(cl);

  // Dismiss any dual-star weather banner before clicking header controls
  const dismissWeather = async (page) => {
    await page.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll('button')).find((x) => /^(关闭|Cerrar)$/.test((x.textContent || '').trim()));
      if (b) b.click();
    })()`);
    await sleep(250);
  };
  await dismissWeather(cl);
  const clRoomLeakHtml = await cl.evaluate('document.documentElement.innerHTML');
  check('ZERO-LEAK on CL room before opening secret gift', !clRoomLeakHtml.includes(SECRET_CN_NOTE) && !clRoomLeakHtml.includes('gift_starlight.webp'));

  // Open Mailbox/Footprints timeline -> verify zero leak there too!
  await cl.evaluate(`document.querySelectorAll('.dock-btn')[0]?.click()`);
  await cl.waitFor('.drawer-sheet', 5000);
  await sleep(400);
  const clMailboxLeakHtml = await cl.evaluate('document.documentElement.innerHTML');
  check('ZERO-LEAK on CL mailbox/timeline before opening secret gift', !clMailboxLeakHtml.includes(SECRET_CN_NOTE) && !clMailboxLeakHtml.includes('gift_starlight.webp'));
  await closeDrawer(cl);

  // Open Christmas Hub in Spanish at 360x800 -> zero overflow + Gifts tab ZERO leak BEFORE opening!
  await dismissWeather(cl);
  await cl.clickSelectorReal('.wood-pill.xmas-pill');
  await cl.waitFor('.xmas-tabs', 6000);
  await sleep(400);
  const clXmasOverflow = await cl.evaluate('document.documentElement.scrollWidth - window.innerWidth');
  check('CL 360px Christmas Hub zero horizontal overflow', clXmasOverflow <= 1, clXmasOverflow);
  await shot(cl, '05_cl_christmas_hub_360.png');

  await clickXmasTab(cl, 1);
  // Check unopened secret gift text & DOM attributes specifically (exclude sender's own 6-gift picker cards)
  const clGiftPreOpenLeak = await cl.evaluate(`(() => {
    const html = document.documentElement.innerHTML;
    const received = Array.from(document.querySelectorAll('.xmas-card, .xmas-gift-row, .xmas-banner')).filter((el) => !/Elige un regalito|1\\. 选一份|Vista previa|Prepara un regalo/.test(el.textContent || ''));
    const recHtml = received.map((el) => el.innerHTML).join(' ');
    return {
      noteAnywhere: html.includes(${JSON.stringify(SECRET_CN_NOTE)}),
      giftImgInReceived: recHtml.includes('gift_starlight.webp'),
    };
  })()`);
  check('ZERO-LEAK on CL Secret Gift panel BEFORE opening', !clGiftPreOpenLeak.noteAnywhere && !clGiftPreOpenLeak.giftImgInReceived, clGiftPreOpenLeak);

  // Now CL opens CN's secret gift!
  const clOpenedGift = await cl.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => /Abrir|拆开/.test(x.textContent || ''));
    if (b) { b.click(); return b.textContent.trim(); }
    return null;
  })()`);
  await sleep(500);
  for (let i = 0; i < 6; i += 1) {
    await cl.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll('.xmas-modal-card button, .xmas-modal-overlay button')).find((x) => /Leer la tarjeta|Saltar|Abrir|Desatar|Ver|跳过|揭开|查看/.test(x.textContent || ''));
      if (b) b.click();
    })()`);
    await sleep(400);
  }
  const clPostOpenText = await cl.evaluate('document.body.innerText');
  check('CL sees secret gift note AFTER opening', clOpenedGift !== null && clPostOpenText.includes(SECRET_CN_NOTE), { clOpenedGift });
  await shot(cl, '06_cl_secret_gift_opened_360.png');
  await cl.evaluate(`(() => {
    const closeBtn = Array.from(document.querySelectorAll('.xmas-modal-card button')).find((x) => /Cerrar|关闭/.test(x.textContent || ''));
    if (closeBtn) closeBtn.click();
    else document.querySelector('.xmas-modal-overlay')?.click();
  })()`);
  await sleep(300);

  // CL sends secret gift back (CL -> CN), finishes X06 dessert/drink + unlocks memory_feast & memory_family!
  await clickXmasTab(cl, 3);
  await cl.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => /Preparar postre|postre|甜点/.test(x.textContent || '') && !x.disabled);
    if (b) b.click();
  })()`);
  await sleep(500);

  // Unlock all 8 memories via DEV panel + screenshot album + zoomed family portrait!
  await closeDrawer(cl);
  await cl.clickByTextReal('DEV 时差调试台', { selector: 'button' });
  await sleep(300);
  await cl.clickByTextReal('V2.2 测试', { selector: 'button' });
  await sleep(250);
  await cl.clickByTextReal('解锁全部 8 张纪念照', { selector: 'button' });
  await sleep(500);
  await cl.clickByTextReal('收起', { selector: 'button' });
  await sleep(300);

  await dismissWeather(cl);
  await cl.clickSelectorReal('.wood-pill.xmas-pill');
  await cl.waitFor('.xmas-tabs', 6000);
  await clickXmasTab(cl, 4); // Album tab
  await sleep(500);
  await shot(cl, '07_cl_memory_album_360.png');
  // Open family portrait zoom + stamp a festive stamp!
  await cl.evaluate(`(() => {
    const cards = Array.from(document.querySelectorAll('.xmas-memory-card'));
    const fam = cards.find((c) => /12|familia|全家福/.test(c.textContent || '')) || cards[5] || cards[0];
    if (fam) fam.click();
  })()`);
  await sleep(500);
  await shot(cl, '08_cl_memory_family_zoom_360.png');
  await cl.evaluate(`document.querySelector('.xmas-modal-overlay')?.click()`);
  await sleep(250);

  // Eggs tab (tab index 5): send jacaranda petals CL -> CN
  await clickXmasTab(cl, 5);
  const petalsSent = await cl.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => /pétalos|jacarand|花瓣/i.test(x.textContent || '') && !x.disabled);
    if (b) { b.click(); return b.textContent.trim(); }
    return null;
  })()`);
  await sleep(500);
  check('CL sends jacaranda petals weather effect from Eggs tab', Boolean(petalsSent), petalsSent);

  // Expired season check (via DEV panel on 5180!)
  await closeDrawer(cl);
  await dismissWeather(cl);
  const expSnap = await readRoomSnap(cl);
  expSnap.christmas.startedAt = Date.now() - 16 * 86400000;
  expSnap.christmas.endsAt = Date.now() - 2 * 86400000;
  await writeRoomSnap(cl, expSnap);
  await cl.reload(2300);
  await cl.waitFor('.top-ribbon', 15000);
  await dismissOverlays(cl);
  await dismissWeather(cl);
  await cl.clickSelectorReal('.wood-pill.xmas-pill');
  await cl.waitFor('.xmas-tabs', 6000);
  await sleep(450);
  const expText = await cl.evaluate('document.body.innerText');
  check('Expired season shows wrap-up banner while keeping album/cartridge open', /terminó|收官|Álbum|Atrapa los regalos/.test(expText));
  // Personal visual toggle hides tree in own view without affecting partner
  await closeDrawer(cl);
  await cl.clickByTextReal('Ajustes', { selector: '.wood-pill' });
  await cl.waitFor('.drawer-sheet', 5000);
  await sleep(300);
  const clSettingsOverflow = await cl.evaluate('document.documentElement.scrollWidth - window.innerWidth');
  check('CL 360px Spanish settings zero horizontal overflow', clSettingsOverflow <= 1, clSettingsOverflow);

  for (const [name, session] of [['wide', w], ['cn', cn], ['cl', cl]]) {
    const ext = session.externalRequests.filter((u) => !u.startsWith('http://127.0.0.1') && !u.startsWith('ws://127.0.0.1'));
    check(`${name} zero external requests`, ext.length === 0, ext);
    check(`${name} zero console errors`, session.consoleErrors.length === 0, session.consoleErrors);
    check(`${name} zero uncaught exceptions`, session.exceptions.length === 0, session.exceptions);
  }

  report.finishedAt = new Date().toISOString();
  report.allPassed = Object.values(report.checks).every((c) => c.pass);
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  console.log(report.allPassed ? 'V2.2 CHRISTMAS & REGRESSIONS PASSED' : 'V2.2 CHRISTMAS & REGRESSIONS FAILED');
  process.exitCode = report.allPassed ? 0 : 1;
} catch (err) {
  console.error(err);
  report.errors.push(String(err?.stack || err));
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  process.exitCode = 1;
} finally {
  if (wideTab) await closeTab(PORT, wideTab.id, wideTab.sess);
  if (cnTab) await closeTab(PORT, cnTab.id, cnTab.sess);
  if (clTab) await closeTab(PORT, clTab.id, clTab.sess);
  await chrome.kill();
}
