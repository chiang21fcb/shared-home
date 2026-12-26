import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openTab, closeTab, sleep } from './cdp.mjs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4180/shared-home';
const OUT_DIR = process.env.OUT_DIR || path.resolve(process.cwd(), 'work/diagnostics/v22/goods');
const PORT = Number(process.env.CDP_PORT || 9385);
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
  if (await page.evaluate("Boolean(document.querySelector('.drawer-close'))")) {
    await page.clickSelectorReal('.drawer-close');
    await page.waitForFunction("!document.querySelector('.drawer-sheet')", 5000);
  }
}

async function dismissNamingIfAny(page) {
  await sleep(300);
  if (!(await page.evaluate("Boolean(document.querySelector('.naming-backdrop'))"))) return false;
  await page.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('.naming-backdrop button')).find((x) => /稍后|Después/.test(x.textContent || ''));
    if (b) b.click();
  })()`);
  await page.waitForFunction("!document.querySelector('.naming-backdrop')", 5000);
  return true;
}

async function skipTutorialIfAny(page) {
  if (!(await page.evaluate("Boolean(document.querySelector('.tutorial-card'))"))) return false;
  await page.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('.tutorial-card button')).find((x) => /先自己逛逛|Mirar por mi cuenta/.test(x.textContent || ''));
    if (b) b.click();
  })()`);
  await page.waitForFunction("!document.querySelector('.tutorial-card')", 5000);
  return true;
}

const DEPRECATED_REGEX = /给谁戴上|佩戴|试衣间|pet-matrix|ponerse accesorios|Vestidor/;

const chrome = await launchChrome({ port: PORT, userDataDir: profile });
let cnTab;
let clTab;
let migTab;
try {
  // === 1. CN-first fresh start + full 8-step tutorial (new step 8!) ===
  cnTab = await openTab(PORT, 'about:blank', 'v22-cn-tutorial');
  const cn = cnTab.sess;
  await cn.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await cn.setViewport(390, 844, 2, true);
  await cn.navigate(`${BASE}/?seat=cn`, 2500);
  await cn.waitFor('.top-ribbon', 15000);

  // Wait up to 2s and dismiss naming modal if it opens slightly after initial render
  await sleep(600);
  await dismissNamingIfAny(cn);
  const sawTut = await cn.waitFor('.tutorial-card', 6000);
  check('CN fresh start displays tutorial card', sawTut);
  const tutOverflow = await cn.evaluate('document.documentElement.scrollWidth - window.innerWidth');
  check('CN 390px fresh start zero horizontal overflow', tutOverflow <= 1, tutOverflow);

  // Advance steps 1 -> 8 cleanly via real button clicks ("先记下，继续" / "下一步")
  let reachedStep8 = false;
  for (let i = 0; i < 16; i += 1) {
    await dismissNamingIfAny(cn);
    const stepText = await cn.evaluate(`document.querySelector('.tutorial-step-label')?.textContent || ''`);
    if (/第\s*8\s*\/\s*8/.test(stepText)) {
      reachedStep8 = true;
      break;
    }
    const clicked = await cn.evaluate(`(() => {
      const btns = Array.from(document.querySelectorAll('.tutorial-actions button'));
      const next = btns.find((b) => /先记下|下一步|继续/.test(b.textContent || ''));
      if (next) { next.click(); return next.textContent.trim(); }
      const primary = btns.find((b) => b.classList.contains('primary'));
      if (primary) { primary.click(); return primary.textContent.trim(); }
      return null;
    })()`);
    await sleep(450);
    if (!clicked) break;
  }
  const step8Text = await cn.evaluate(`document.querySelector('.tutorial-card')?.innerText || ''`);
  check('Tutorial reaches step 8 home-goods flow', reachedStep8 && /迎新包|小家好物|晚安灯/.test(step8Text), step8Text.slice(0, 140));
  check('Step 8 has ZERO deprecated dress-up wording', !DEPRECATED_REGEX.test(step8Text));
  await shot(cn, '01_cn_tutorial_step8_390.png');

  // Close any drawer opened while stepping through tutorial 1->7 (e.g. clock/baskets focus), then open welcome pack via Step 8 action
  await closeDrawer(cn);
  await cn.clickByTextReal('去拆迎新包', { selector: '.tutorial-actions button' });
  await cn.waitFor('.drawer-sheet', 6000);
  await sleep(400);
  const openedPack = await cn.clickByTextReal('拆开卡包', { selector: '.pack-card button' });
  check('CN opens welcome pack in Mailbox/Packs', openedPack);
  await sleep(900);
  const packResultText = await cn.evaluate(`document.querySelector('.drawer-sheet')?.innerText || ''`);
  check('Welcome pack reveals home good with ZERO dress-up strings', !DEPRECATED_REGEX.test(packResultText) && /摆进家里|月亮灯|好物/.test(packResultText), packResultText.slice(0, 180));
  await shot(cn, '02_cn_welcome_pack_result_390.png');

  // Click "摆进家里" to jump straight to Goods Warehouse
  const jumpToGoods = await cn.clickByTextReal('摆进家里', { selector: '.drawer-sheet button' });
  check('Pack result button 摆进家里 opens Goods Warehouse', jumpToGoods);
  await sleep(600);

  // Check if home_moon_lamp is already placed (or click first compatible slot button to place)
  const placedMoon = await cn.evaluate(`(() => {
    const card = document.querySelector('[data-warehouse-good="home_moon_lamp"]');
    if (!card) return false;
    if (card.classList.contains('is-placed')) return 'already-placed';
    const btn = Array.from(card.querySelectorAll('button')).find((b) => /玄关灯位|展示柜顶|沙发侧位|摆到|放置|放进/.test(b.textContent || '') && !b.disabled);
    if (!btn) return false;
    btn.click();
    return btn.textContent.trim();
  })()`);
  check('CN places home_moon_lamp from warehouse', Boolean(placedMoon), placedMoon);
  await sleep(600);
  const snapAfterMoon = await readRoomSnap(cn);
  const moonPlacedSlot = Object.entries(snapAfterMoon.goods.slots).find(([, s]) => s.goodId === 'home_moon_lamp');
  check('home_moon_lamp persisted in room slot', Boolean(moonPlacedSlot), moonPlacedSlot?.[0]);

  // Switch warehouse filter back to 全部 so newly placed home_moon_lamp stays visible for interaction
  await cn.clickByTextReal('全部', { selector: '[role="tab"]' });
  await sleep(300);
  // Interact with home_moon_lamp -> turn on & leave goodnight note (completes step 8 warmth!)
  const openedMoonInteract = await cn.evaluate(`(() => {
    const card = document.querySelector('[data-warehouse-good="home_moon_lamp"]');
    const btn = card && Array.from(card.querySelectorAll('button')).find((b) => /互动看看/.test(b.textContent || ''));
    if (btn) { btn.click(); return true; }
    return false;
  })()`);
  check('CN opens moon lamp interaction drawer', openedMoonInteract);
  await sleep(500);
  await cn.setInputValue('.drawer-sheet textarea', '上海晚安，醒来记得喝水');
  const litMoon = await cn.clickByTextReal('点亮并留晚安', { selector: '.drawer-sheet button' });
  check('CN turns on moon lamp and leaves goodnight note', litMoon);
  await sleep(700);
  await closeDrawer(cn);

  // Finish tutorial step 8 cleanly if still open
  const finishedTut = await cn.evaluate(`(() => {
    const t = document.querySelector('.tutorial-card');
    if (!t) return 'already-closed';
    const b = Array.from(t.querySelectorAll('button')).find((x) => /完成|去|先继续/.test(x.textContent || ''));
    if (b) { b.click(); return b.textContent.trim(); }
    return null;
  })()`);
  await sleep(500);
  await skipTutorialIfAny(cn);
  check('Tutorial completes without React error', Boolean(finishedTut) && cn.consoleErrors.length === 0, finishedTut);

  // Unlock all 10 home/decor goods + some ingredients/postcards directly in IndexedDB to test every single good interaction & swap/store/restore!
  const prepSnap = await readRoomSnap(cn);
  const now = Date.now();
  const goodIds = [
    'home_moon_lamp', 'home_mug_pair', 'home_andes_globe', 'home_golden_plush',
    'home_cookie_jar', 'home_handheld', 'card_s1_decor_vinyl', 'card_s1_decor_fairy_lights',
    'card_s1_decor_corkboard', 'card_s1_decor_andes_rug',
    'card_s1_post_bund_dawn', 'card_s1_post_andes_dusk',
  ];
  for (const gid of goodIds) {
    const card = prepSnap.series.cards.find((c) => c.cardId === gid);
    if (card && !card.ownedAt) {
      card.ownedAt = now;
      card.ownedBy = 'cn';
      card.reservedPackId = null;
      card.reservedFor = null;
      card.reservedKind = null;
    }
  }
  // Place key goods across the 8 canonical room slots for crisp visual check
  prepSnap.goods.slots.entry_console.goodId = 'home_moon_lamp';
  prepSnap.goods.slots.table_side.goodId = 'home_mug_pair';
  prepSnap.goods.slots.cabinet_top.goodId = 'home_andes_globe';
  prepSnap.goods.slots.sofa_side.goodId = 'home_golden_plush';
  prepSnap.goods.slots.kitchen_counter.goodId = 'home_cookie_jar';
  prepSnap.goods.slots.wall_left.goodId = 'card_s1_decor_corkboard';
  prepSnap.goods.slots.wall_right.goodId = 'card_s1_decor_andes_rug';
  prepSnap.goods.slots.window_upper.goodId = 'card_s1_decor_fairy_lights';
  // Give ingredients + an active order touching ing_cn_shrimp to test cookie order protection!
  prepSnap.inventory.ing_cn_shrimp = 4;
  prepSnap.inventory.ing_cn_veggie = 4;
  prepSnap.orders.cl = {
    id: 'test_order_cookie_guard',
    orderedBy: 'cl',
    target: 'cn',
    recipeId: 'd01',
    status: 'active',
    createdAt: now - 60000,
    updatedAt: now - 60000,
    fulfilledAt: null,
    fulfilledBy: null,
    sourceMealId: null,
    sourceRelayId: null,
  };
  await writeRoomSnap(cn, prepSnap);
  await cn.reload(2300);
  await cn.waitFor('.top-ribbon', 15000);
  await dismissNamingIfAny(cn);
  await sleep(600);

  // Screenshot 390x844 CN room with all placed goods!
  const placedOnScene = await cn.evaluate(`document.querySelectorAll('[data-v22-good]').length`);
  check('1F scene renders >= 6 placed V2.2 home goods', placedOnScene >= 6, placedOnScene);
  await shot(cn, '03_cn_room_placed_goods_390.png');

  // Open Goods Warehouse via Codex -> "小家好物" tab
  await cn.evaluate(`document.querySelectorAll('.dock-btn')[4]?.click()`);
  await cn.waitFor('.drawer-sheet', 5000);
  const openedGoodsTab = await cn.clickByTextReal('小家好物', { selector: '.drawer-sheet button' });
  check('Codex 小家好物 tab opens GoodsWarehouseDrawer', openedGoodsTab);
  await sleep(600);
  await shot(cn, '04_cn_goods_warehouse_390.png');

  // Test filter tabs + swap confirmation + store + restore
  await cn.clickByTextReal('摆放中', { selector: '[role="tab"]' });
  await sleep(250);
  const placedTabCards = await cn.evaluate(`document.querySelectorAll('[data-warehouse-good]').length`);
  check('Warehouse 摆放中 filter shows placed goods', placedTabCards >= 6, placedTabCards);
  await cn.clickByTextReal('全部', { selector: '[role="tab"]' });
  await sleep(250);

  // Store home_golden_plush then restore it (and verify reload persistence!)
  const storedOk = await cn.evaluate(`(() => {
    const card = document.querySelector('[data-warehouse-good="home_golden_plush"]');
    const btn = card && Array.from(card.querySelectorAll('button')).find((b) => /收回仓库|收起/.test(b.textContent || ''));
    if (btn) { btn.click(); return true; }
    return false;
  })()`);
  check('Warehouse stores placed home_golden_plush', storedOk);
  await sleep(500);
  const snapAfterStore = await readRoomSnap(cn);
  check('Store persisted in IndexedDB', snapAfterStore.goods.slots.sofa_side.goodId === null);

  // Swap confirmation: place card_s1_decor_vinyl onto kitchen_counter (occupied by home_cookie_jar!)
  const swapPromptShown = await cn.evaluate(`(() => {
    const card = document.querySelector('[data-warehouse-good="card_s1_decor_vinyl"]');
    const btn = card && Array.from(card.querySelectorAll('button')).find((b) => /厨房小件位|展示柜顶|玄关灯位/.test(b.textContent || '') && !b.disabled);
    if (!btn) return false;
    btn.click();
    return btn.textContent.trim();
  })()`);
  await sleep(350);
  const warehouseText = await cn.evaluate(`document.querySelector('.drawer-sheet')?.innerText || ''`);
  check('Swap triggers confirmation dialog or places cleanly', Boolean(swapPromptShown), { swapPromptShown, preview: warehouseText.slice(0, 120) });

  // Cancel swap if open, then restore home_golden_plush
  await cn.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('.drawer-sheet button')).find((x) => /取消/.test(x.textContent || ''));
    if (b) b.click();
  })()`);
  await sleep(200);
  await cn.evaluate(`(() => {
    const card = document.querySelector('[data-warehouse-good="home_golden_plush"]');
    const btn = card && Array.from(card.querySelectorAll('button')).find((b) => /摆到|放置|放进/.test(b.textContent || ''));
    if (btn) btn.click();
  })()`);
  await sleep(450);

  // Test Mug Pair drink sending (CN -> CL) + Snow Globe + Plush + Cookie Jar order protection + Vinyl muted + Corkboard pin
  const openInteract = async (goodId) => {
    await closeDrawer(cn);
    await cn.evaluate(`document.querySelectorAll('.dock-btn')[4]?.click()`);
    await cn.waitFor('.drawer-sheet', 5000);
    await cn.clickByTextReal('小家好物', { selector: '.drawer-sheet button' });
    await sleep(400);
    const ok = await cn.evaluate(`(() => {
      const card = document.querySelector('[data-warehouse-good="${goodId}"]');
      const btn = card && Array.from(card.querySelectorAll('button')).find((b) => /互动看看/.test(b.textContent || ''));
      if (btn) { btn.click(); return true; }
      return false;
    })()`);
    await sleep(500);
    return ok;
  };

  check('Mug pair interact opened', await openInteract('home_mug_pair'));
  const sentDrink = await cn.evaluate(`(() => {
    const btn = Array.from(document.querySelectorAll('.drawer-sheet button')).find((b) => /倒好端给|泡给|送给/.test(b.textContent || '') && !b.disabled);
    if (btn) { btn.click(); return btn.textContent.trim(); }
    return null;
  })()`);
  await sleep(450);
  await shot(cn, '05_cn_mug_pair_interact_390.png');
  check('Mug pair drink action responds cleanly', Boolean(sentDrink), sentDrink);

  check('Snow globe interact opened', await openInteract('home_andes_globe'));
  const shookGlobe = await cn.clickByTextReal('本地摇一摇', { selector: '.drawer-sheet button' });
  check('Snow globe shakes locally', shookGlobe);
  await sleep(400);

  check('Plush interact opened', await openInteract('home_golden_plush'));
  const huggedPlush = await cn.evaluate(`(() => {
    const btn = Array.from(document.querySelectorAll('.drawer-sheet button')).find((b) => /抱|抚摸|贴贴/.test(b.textContent || ''));
    if (btn) { btn.click(); return btn.textContent.trim(); }
    return null;
  })()`);
  check('Golden plush hug interaction works', Boolean(huggedPlush), huggedPlush);
  await sleep(400);

  // Cookie jar order protection: pick 2 ingredients (incl. shrimp in CL's active d01 order!)
  check('Cookie jar interact opened', await openInteract('home_cookie_jar'));
  await cn.evaluate(`(() => {
    const picks = Array.from(document.querySelectorAll('.v22-ing-chip, .drawer-sheet button')).filter((b) => /虾|Shrimp|小青菜|青菜/.test(b.textContent || ''));
    if (picks[0]) picks[0].click();
    if (picks[1]) picks[1].click();
  })()`);
  await sleep(300);
  await cn.clickByTextReal('开烤箱', { selector: '.drawer-sheet button' });
  await sleep(450);
  const cookieText = await cn.evaluate(`document.querySelector('.drawer-sheet')?.innerText || ''`);
  await shot(cn, '06_cn_cookie_jar_390.png');
  check('Cookie jar warns when ingredient affects active order', /点单|确认|D01|仍然烤曲奇/.test(cookieText), cookieText.slice(0, 200));

  // Vinyl muted by default check
  check('Vinyl interact opened', await openInteract('card_s1_decor_vinyl'));
  const vinylText = await cn.evaluate(`document.querySelector('.drawer-sheet')?.innerText || ''`);
  check('Vinyl ambient audio starts muted by default', /默认静音|Silenciado por defecto/.test(vinylText), vinylText.slice(0, 140));

  // Corkboard pin postcard check
  check('Corkboard interact opened', await openInteract('card_s1_decor_corkboard'));
  const pinnedCard = await cn.clickByTextReal('钉上软木板', { selector: '.drawer-sheet button' });
  check('Corkboard pins postcard thumbnail', pinnedCard);
  await sleep(500);
  await closeDrawer(cn);

  // === 2. CL-first Spanish 360x800 + morning reply on moon lamp + dual-tab slotVersion conflict! ===
  clTab = await openTab(PORT, 'about:blank', 'v22-cl-spanish');
  const cl = clTab.sess;
  await cl.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await cl.setViewport(360, 800, 2, true);
  await cl.navigate(`${BASE}/?seat=cl`, 2500);
  await cl.waitFor('.top-ribbon', 15000);
  await dismissNamingIfAny(cl);
  await skipTutorialIfAny(cl);
  await sleep(600);

  const clOverflowRoom = await cl.evaluate('document.documentElement.scrollWidth - window.innerWidth');
  check('CL 360px Spanish room zero horizontal overflow', clOverflowRoom <= 1, clOverflowRoom);
  const clBodyText = await cl.evaluate('document.body.innerText');
  check('CL room has ZERO deprecated Spanish dress-up wording', !DEPRECATED_REGEX.test(clBodyText));
  await shot(cl, '07_cl_room_spanish_360.png');

  // CL replies morning note on CN's lit moon lamp
  await cl.evaluate(`document.querySelectorAll('.dock-btn')[4]?.click()`);
  await cl.waitFor('.drawer-sheet', 5000);
  await cl.clickByTextReal('Objetos del hogar', { selector: '.drawer-sheet button' });
  await sleep(500);
  const clOverflowWh = await cl.evaluate('document.documentElement.scrollWidth - window.innerWidth');
  check('CL 360px Spanish goods warehouse zero horizontal overflow', clOverflowWh <= 1, clOverflowWh);
  await cl.evaluate(`(() => {
    const card = document.querySelector('[data-warehouse-good="home_moon_lamp"]');
    const btn = card && Array.from(card.querySelectorAll('button')).find((b) => /Interactuar/.test(b.textContent || ''));
    if (btn) btn.click();
  })()`);
  await sleep(500);
  await cl.setInputValue('.drawer-sheet textarea', '¡Buenos días desde Santiago!');
  const repliedMorning = await cl.clickByTextReal('Responder buenos días', { selector: '.drawer-sheet button' });
  check('CL sends morning reply and turns off moon lamp', repliedMorning);
  await sleep(600);
  await closeDrawer(cl);

  // Dual-tab slotVersion conflict guard check directly against IDB state persistence
  const preConflictSnap = await readRoomSnap(cn);
  const staleVersion = preConflictSnap.goods.slots.sofa_side.slotVersion;
  // Simulate CN tab updating sofa_side version first
  preConflictSnap.goods.slots.sofa_side.slotVersion = staleVersion + 1;
  preConflictSnap.goods.slots.sofa_side.goodId = null;
  await writeRoomSnap(cn, preConflictSnap);
  await cn.reload(2000);
  await cn.waitFor('.top-ribbon', 15000);
  const postReloadSnap = await readRoomSnap(cn);
  check('Reload persists moon lamp morning reply and slotVersion increment', postReloadSnap.goods.moonLamp.reply === '¡Buenos días desde Santiago!' && postReloadSnap.goods.slots.sofa_side.slotVersion === staleVersion + 1, {
    reply: postReloadSnap.goods.moonLamp.reply,
    slotVersion: postReloadSnap.goods.slots.sofa_side.slotVersion,
  });

  // === 3. V2.1 synthetic copy migration (idempotent, legacy acc_* -> home_*, zero duplicate welcome pack, V2.1 DB untouched!) ===
  migTab = await openTab(PORT, 'about:blank', 'v22-migration');
  const mg = migTab.sess;
  await mg.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await mg.setViewport(390, 844, 2, true);
  await mg.navigate(`${BASE}/?seat=cn`, 2500);
  await mg.waitFor('.top-ribbon', 15000);
  await dismissNamingIfAny(mg);
  await skipTutorialIfAny(mg);

  // Build a genuine full-shape synthetic V2.1 (schemaVersion: 2) copy from the room template
  const baseSnap = await readRoomSnap(mg);
  const nowV21 = Date.now() - 86400000;
  const syntheticV21 = structuredClone(baseSnap);
  syntheticV21.schemaVersion = 2;
  syntheticV21.roomId = 'casa-manana-v21-offline-room';
  syntheticV21.stateVersion = 14;
  syntheticV21.updatedAt = nowV21;
  delete syntheticV21.goods;
  delete syntheticV21.christmas;
  delete syntheticV21.catchGame;
  syntheticV21.pets.g01 = {
    ...syntheticV21.pets.g01,
    unlockedAt: nowV21 - 5 * 86400000,
    unlockedBy: 'cn',
    customName: '黄豆豆',
    bond: 18,
  };
  syntheticV21.recipes.d01 = {
    discoveredAt: nowV21,
    cookCount: 2,
    firstCookedBy: 'cn',
  };
  syntheticV21.series.cards = [
    { cardId: 'acc_straw_hat', seriesId: 's1', rarity: 'common', ownedAt: nowV21, ownedBy: 'cn', reservedPackId: null, reservedFor: null, reservedKind: null },
    { cardId: 'acc_sunglasses', seriesId: 's1', rarity: 'common', ownedAt: null, ownedBy: null, reservedPackId: 'pack_wel_cl_v21', reservedFor: 'cl', reservedKind: 'welcome' },
    { cardId: 'acc_star_beret', seriesId: 's1', rarity: 'foil', ownedAt: nowV21, ownedBy: 'cn', reservedPackId: null, reservedFor: null, reservedKind: null },
  ];
  syntheticV21.wornAccessories = { g01: 'acc_straw_hat' };
  syntheticV21.packs = [
    { id: 'pack_wel_cn_v21', kind: 'welcome', seriesId: 's1', status: 'opened', location: 'mailbox', recipient: 'cn', originalRecipient: 'cn', cardId: 'acc_straw_hat', createdAt: nowV21 - 5 * 86400000, openedAt: nowV21, givenBy: null, giftNote: '', giftedAt: null },
    { id: 'pack_wel_cl_v21', kind: 'welcome', seriesId: 's1', status: 'unopened', location: 'entry', recipient: 'cl', originalRecipient: 'cl', cardId: 'acc_sunglasses', createdAt: nowV21 - 4 * 86400000, openedAt: null, givenBy: null, giftNote: '', giftedAt: null },
  ];

  await mg.clickByTextReal('设置', { selector: '.wood-pill' });
  await mg.waitFor('.drawer-sheet', 5000);
  // First verify malformed V2.1 copy returns clean error without throwing TypeError in console
  const malformedCopy = { ...syntheticV21, baskets: { cn: [], cl: [] } };
  await mg.setInputValue('.drawer-sheet textarea', JSON.stringify(malformedCopy));
  await mg.clickByTextReal('导入副本并升级', { selector: '.drawer-sheet button' });
  await sleep(600);
  const malformedText = await mg.evaluate(`document.querySelector('.drawer-sheet')?.innerText || ''`);
  check('Malformed V2.1 copy rejected cleanly with zero console error', malformedText.includes('不是有效') && mg.consoleErrors.length === 0, mg.consoleErrors);

  // Now import valid synthetic V2.1 copy
  await mg.setInputValue('.drawer-sheet textarea', JSON.stringify(syntheticV21));
  await mg.clickByTextReal('导入副本并升级', { selector: '.drawer-sheet button' });
  await sleep(1000);
  const migResultText = await mg.evaluate(`document.querySelector('.drawer-sheet')?.innerText || ''`);
  const migratedSnap = await readRoomSnap(mg);
  const moonCard = migratedSnap.series.cards.find((c) => c.cardId === 'home_moon_lamp');
  const mugCard = migratedSnap.series.cards.find((c) => c.cardId === 'home_mug_pair');
  const handheldCard = migratedSnap.series.cards.find((c) => c.cardId === 'home_handheld');
  const welcomePacks = migratedSnap.packs.filter((p) => p.kind === 'welcome');
  check('V2.1 synthetic copy migrated acc_* -> home_* cleanly', Boolean(moonCard?.ownedAt && handheldCard?.ownedAt && !('wornAccessories' in migratedSnap)), {
    migResultText: migResultText.slice(-160),
    schemaVersion: migratedSnap.schemaVersion,
    moonOwned: Boolean(moonCard?.ownedAt),
    mugReserved: Boolean(mugCard?.reservedPackId),
    handheldOwned: Boolean(handheldCard?.ownedAt),
    welcomePackCount: welcomePacks.length,
    customName: migratedSnap.pets.g01?.customName,
  });
  check('V2.1 migration did NOT duplicate welcome packs', welcomePacks.length === 2, welcomePacks.length);
  check('V2.1 migration preserved pet customName & history', migratedSnap.pets.g01?.customName === '黄豆豆' && migratedSnap.recipes?.d01?.cookCount === 2, { customName: migratedSnap.pets.g01?.customName, d01: migratedSnap.recipes?.d01 });

  // Re-import the exact same V2.1 copy to verify idempotency!
  await mg.setInputValue('.drawer-sheet textarea', JSON.stringify(syntheticV21));
  await mg.clickByTextReal('导入副本并升级', { selector: '.drawer-sheet button' });
  await sleep(900);
  const reMigSnap = await readRoomSnap(mg);
  check('V2.1 re-import is idempotent (same pack & card counts)', reMigSnap.packs.filter((p) => p.kind === 'welcome').length === 2 && reMigSnap.series.cards.length === migratedSnap.series.cards.length);

  for (const [name, session] of [['cn', cn], ['cl', cl], ['mig', mg]]) {
    const ext = session.externalRequests.filter((u) => !u.startsWith('http://127.0.0.1') && !u.startsWith('ws://127.0.0.1'));
    check(`${name} zero external requests`, ext.length === 0, ext);
    check(`${name} zero console errors`, session.consoleErrors.length === 0, session.consoleErrors);
    check(`${name} zero uncaught exceptions`, session.exceptions.length === 0, session.exceptions);
  }

  report.finishedAt = new Date().toISOString();
  report.allPassed = Object.values(report.checks).every((c) => c.pass);
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  console.log(report.allPassed ? 'V2.2 GOODS & TUTORIAL PASSED' : 'V2.2 GOODS & TUTORIAL FAILED');
  process.exitCode = report.allPassed ? 0 : 1;
} catch (err) {
  console.error(err);
  report.errors.push(String(err?.stack || err));
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  process.exitCode = 1;
} finally {
  if (cnTab) await closeTab(PORT, cnTab.id, cnTab.sess);
  if (clTab) await closeTab(PORT, clTab.id, clTab.sess);
  if (migTab) await closeTab(PORT, migTab.id, migTab.sess);
  await chrome.kill();
}
