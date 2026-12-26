import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openTab, closeTab, sleep } from './cdp.mjs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4180/shared-home';
const OUT_DIR = process.env.OUT_DIR || path.resolve(process.cwd(), 'work/diagnostics/v21/edges');
fs.mkdirSync(OUT_DIR, { recursive: true });
const report = { checks: {}, screenshots: [], errors: [] };
const check = (name, pass, extra) => {
  report.checks[name] = { pass: Boolean(pass), ...(extra !== undefined ? { extra } : {}) };
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''}`);
  if (!pass) report.errors.push(name);
};

async function readSnapshot(sess) {
  return sess.evaluate(`(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('casa-manana-v21-offline-db');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
    const tx = db.transaction('rooms', 'readonly');
    const store = tx.objectStore('rooms');
    const snap = await new Promise((resolve, reject) => {
      const req = store.get('v21-primary');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
    return snap ? {
      g01: { unlockedAt: snap.pets?.g01?.unlockedAt, unlockedBy: snap.pets?.g01?.unlockedBy, customName: snap.pets?.g01?.customName, renamedBy: snap.pets?.g01?.renamedBy },
      baskets: snap.baskets,
      inventory: snap.inventory,
      events: snap.events,
      footprints: snap.footprints,
      stats: snap.stats,
      collectibles: snap.collectibles,
      packs: snap.packs,
      seriesCards: snap.series?.cards,
    } : null;
  })()`);
}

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

async function startBrowser(port, name) {
  const profile = path.join(OUT_DIR, `_profile_${name}_${Date.now()}`);
  return launchChrome({ port, userDataDir: profile });
}

// ---------- Scenario 1: Chilean seat enters first and owns G01 naming ----------
{
  const port = 9361;
  const chrome = await startBrowser(port, 'bfirst');
  let clTab;
  let cnTab;
  try {
    clTab = await openTab(port, 'about:blank', 'bfirst-cl');
    const cl = clTab.sess;
    await cl.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
    await cl.setViewport(390, 844, 1, true);
    await cl.navigate(`${BASE}/?seat=cl`, 2300);
    await cl.waitFor('.top-ribbon', 15000);
    await cl.waitFor('.naming-backdrop', 8000);
    const ownerLine = await cl.evaluate('document.querySelector(".naming-actions")?.parentElement?.innerText || document.body.innerText');
    check('CL-first naming modal says Santiago is the intake owner', /Santiago/.test(ownerLine));
    await cl.clickByText('Sol', { selector: '.naming-reco-row button' });
    await cl.clickByText('Guardar nombre', { selector: '.naming-actions button' });
    await cl.waitForFunction('!document.querySelector(".naming-backdrop")');
    await dismissOverlays(cl);
    await sleep(600);
    const firstSnap = await readSnapshot(cl);
    check('CL-first owns G01 and named it', firstSnap.g01.unlockedBy === 'cl' && firstSnap.g01.customName === 'Sol', firstSnap.g01);
    await cl.screenshot(path.join(OUT_DIR, '01_bfirst_cl_named.png'));
    report.screenshots.push(path.join(OUT_DIR, '01_bfirst_cl_named.png'));

    cnTab = await openTab(port, 'about:blank', 'bfirst-cn');
    const cn = cnTab.sess;
    await cn.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
    await cn.setViewport(1280, 720, 1, false);
    await cn.navigate(`${BASE}/?seat=cn`, 2300);
    await cn.waitFor('.top-ribbon', 15000);
    await sleep(700);
    check('CN arriving later does not get a naming prompt for G01', !(await cn.evaluate('Boolean(document.querySelector(".naming-backdrop"))')));
    await dismissOverlays(cn);
    const afterCn = await readSnapshot(cn);
    check('G01 name/owner unchanged after CN arrives', afterCn.g01.unlockedBy === 'cl' && afterCn.g01.customName === 'Sol', afterCn.g01);

    for (const [name, s] of [['cl', cl], ['cn', cn]]) {
      check(`B-first ${name} no page errors`, s.exceptions.length === 0 && s.consoleErrors.length === 0, { exceptions: s.exceptions, consoleErrors: s.consoleErrors });
    }
  } finally {
    if (clTab) await closeTab(port, clTab.id, clTab.sess);
    if (cnTab) await closeTab(port, cnTab.id, cnTab.sess);
    await chrome.kill();
  }
}

// ---------- Scenario 2: same-basket race + same-seat multi-open + refresh ----------
{
  const port = 9362;
  const chrome = await startBrowser(port, 'race');
  let cnTab;
  let clTab;
  let cn2Tab;
  try {
    cnTab = await openTab(port, 'about:blank', 'race-cn');
    const cn = cnTab.sess;
    await cn.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
    await cn.setViewport(1280, 720, 1, false);
    await cn.navigate(`${BASE}/?seat=cn`, 2300);
    await cn.waitFor('.top-ribbon', 15000);
    await cn.waitFor('.naming-backdrop', 8000);
    await cn.clickByText('小金', { selector: '.naming-reco-row button' });
    await cn.clickByText('保存名字', { selector: '.naming-actions button' });
    await cn.waitForFunction('!document.querySelector(".naming-backdrop")');
    await dismissOverlays(cn);

    clTab = await openTab(port, 'about:blank', 'race-cl');
    const cl = clTab.sess;
    await cl.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
    await cl.setViewport(390, 844, 1, true);
    await cl.navigate(`${BASE}/?seat=cl`, 2300);
    await cl.waitFor('.top-ribbon', 15000);
    await dismissOverlays(cl);
    await sleep(500);

    const before = await readSnapshot(cn);
    const target = before.baskets.find((b) => b.owner === 'cn' && b.claimedAt === null);
    check('race target basket exists', Boolean(target), target?.id);

    await cn.clickByText('清晨篮', { selector: '.dock-btn' });
    await cn.waitFor('.drawer-sheet', 6000);
    await cl.clickByText('Canastas', { selector: '.dock-btn' });
    await cl.waitFor('.drawer-sheet', 6000);

    const clickBasket = `(() => {
      const img = document.querySelector('.drawer-sheet img[alt="cn"]');
      if (!img) return false;
      const card = img.closest('.story-card');
      const btn = card && card.querySelector('button');
      if (!btn) return false;
      btn.click();
      return true;
    })()`;
    const clicked = await Promise.all([cn.evaluate(clickBasket), cl.evaluate(clickBasket)]);
    check('both tabs clicked the same CN basket', clicked[0] && clicked[1], clicked);
    await sleep(1800);
    const afterRace = await readSnapshot(cn);
    const claimed = afterRace.baskets.find((b) => b.id === target.id);
    const basketEvents = afterRace.events.filter(
      (e) => (e.type === 'collect_basket' || e.type === 'help_collect_basket') && e.data?.basketId === target.id
    );
    const basketFootprints = afterRace.footprints.filter(
      (fp) => fp.objectId === target.id && (fp.actionType === 'collect_basket' || fp.actionType === 'help_collect_basket')
    );
    check('race basket settled exactly once', claimed.claimedAt !== null && basketEvents.length === 1 && basketFootprints.length === 1, { claimedBy: claimed.claimedBy, events: basketEvents.length, footprints: basketFootprints.length });
    const inventoryOk = Object.entries(target.contents).every(([id, qty]) => (afterRace.inventory[id] ?? 0) === (before.inventory[id] ?? 0) + qty);
    check('race basket ingredients credited exactly once', inventoryOk, { before: before.inventory, after: afterRace.inventory, contents: target.contents });
    const cnStillShows = await cn.evaluate('Boolean(document.querySelector(".drawer-sheet img[alt=cn]"))');
    const clStillShows = await cl.evaluate('Boolean(document.querySelector(".drawer-sheet img[alt=cn]"))');
    check('both tabs removed claimed basket from UI', !cnStillShows && !clStillShows);

    // Announce leave so presence is false before the same-seat multi-open test.
    await cl.evaluate('window.dispatchEvent(new Event("beforeunload"))');
    await sleep(500);
    await closeTab(port, clTab.id, clTab.sess);
    clTab = null;
    await cn.click('.drawer-close');
    await sleep(300);
    cn2Tab = await openTab(port, 'about:blank', 'race-cn2');
    const cn2 = cn2Tab.sess;
    await cn2.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
    await cn2.setViewport(1280, 720, 1, false);
    await cn2.navigate(`${BASE}/?seat=cn`, 2300);
    await cn2.waitFor('.top-ribbon', 15000);
    await dismissOverlays(cn2);
    await sleep(6500);
    const sameSeat = await readSnapshot(cn2);
    check('same-seat multi-open does not add another both-online event', sameSeat.stats.totalBothOnlineCount === afterRace.stats.totalBothOnlineCount, { before: afterRace.stats.totalBothOnlineCount, after: sameSeat.stats.totalBothOnlineCount });
    check('second same-seat tab keeps per-tab seat cn', await cn2.evaluate('sessionStorage.getItem("casa-manana-v21-offline:tab-seat")') === 'cn');

    // Two same-seat tabs race to open the same welcome pack: the card must settle once.
    for (const page of [cn, cn2]) {
      await page.clickByText('错峰小记', { selector: '.dock-btn' });
      await page.waitFor('.drawer-sheet', 6000);
      await page.clickByText('卡包', { selector: '.story-tab' });
      await page.waitFor('.packs-panel', 6000);
    }
    const openPack = `(() => {
      const card = Array.from(document.querySelectorAll('.pack-card')).find((c) => (c.textContent || '').includes('迎新包') && (c.textContent || '').includes('上海'));
      if (!card) return false;
      const btn = Array.from(card.querySelectorAll('button')).find((b) => (b.textContent || '').includes('拆开卡包'));
      if (!btn) return false;
      btn.click();
      return true;
    })()`;
    const bothOpenClicks = await Promise.all([cn.evaluate(openPack), cn2.evaluate(openPack)]);
    check('two same-seat tabs clicked open on the same pack', bothOpenClicks[0] && bothOpenClicks[1], bothOpenClicks);
    await sleep(2300);
    const packRace = await readSnapshot(cn);
    const racedPack = packRace.packs.find((p) => p.id === 'pack_welcome_cn');
    const racedCard = packRace.seriesCards.find((c) => c.cardId === 'acc_straw_hat');
    const openEvents = packRace.events.filter((e) => e.type === 'open_pack' && e.data?.packId === 'pack_welcome_cn');
    const openFootprints = packRace.footprints.filter((fp) => fp.actionType === 'open_pack' && fp.objectId === 'pack_welcome_cn');
    check('same pack opened exactly once across tabs', racedPack.status === 'opened' && racedCard.ownedBy === 'cn' && packRace.stats.totalPacksOpened === 1 && openEvents.length === 1 && openFootprints.length === 1, { status: racedPack.status, ownedBy: racedCard.ownedBy, totalPacksOpened: packRace.stats.totalPacksOpened, events: openEvents.length, footprints: openFootprints.length });
    await cn2.screenshot(path.join(OUT_DIR, '02_twotab_pack_race.png'));
    report.screenshots.push(path.join(OUT_DIR, '02_twotab_pack_race.png'));

    await closeTab(port, cn2Tab.id, cn2Tab.sess);
    cn2Tab = null;
    await cn.reload(2000);
    await cn.waitFor('.top-ribbon', 15000);
    await dismissOverlays(cn);
    check('surviving CN tab refreshes with its own seat', await cn.evaluate('sessionStorage.getItem("casa-manana-v21-offline:tab-seat")') === 'cn' && (await readSnapshot(cn)).g01.customName === '小金');

    check('race CN no external requests', cn.externalRequests.filter((u) => !u.startsWith('http://127.0.0.1')).length === 0, cn.externalRequests);
    check('race CN no page errors', cn.exceptions.length === 0 && cn.consoleErrors.length === 0, { exceptions: cn.exceptions, consoleErrors: cn.consoleErrors });
    check('race CN2 no page errors', cn2.exceptions.length === 0 && cn2.consoleErrors.length === 0, { exceptions: cn2.exceptions, consoleErrors: cn2.consoleErrors });
  } finally {
    if (clTab) await closeTab(port, clTab.id, clTab.sess);
    if (cn2Tab) await closeTab(port, cn2Tab.id, cn2Tab.sess);
    if (cnTab) await closeTab(port, cnTab.id, cnTab.sess);
    await chrome.kill();
  }
}

report.finishedAt = new Date().toISOString();
report.allPassed = Object.values(report.checks).every((c) => c.pass);
fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
console.log(report.allPassed ? 'EDGE CHECKS PASSED' : 'EDGE CHECKS FAILED');
process.exitCode = report.allPassed ? 0 : 1;
