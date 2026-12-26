import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openTab, closeTab, sleep } from './cdp.mjs';

const BASE = process.env.DEV_BASE_URL || 'http://127.0.0.1:5180/shared-home';
const OUT_DIR = process.env.OUT_DIR || path.resolve(process.cwd(), 'work/diagnostics/v21/devtools');
const PORT = 9353;
fs.mkdirSync(OUT_DIR, { recursive: true });
const profile = path.join(OUT_DIR, `_profile_${Date.now()}`);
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
      footprints: snap.footprints,
      stampSlots: snap.stampCard?.slots,
      stampTotal: snap.stampCard?.totalIssued,
      packs: snap.packs,
      seriesCards: snap.series?.cards,
      extraCredits: snap.series?.extraCredits,
      relayPot: snap.relayPot,
      tutorials: snap.tutorials,
      events: snap.events,
      stats: snap.stats,
    } : null;
  })()`);
}

const chrome = await launchChrome({ port: PORT, userDataDir: profile });
let tab;
try {
  tab = await openTab(PORT, 'about:blank', 'devtools');
  const s = tab.sess;
  await s.setBlockedUrls(['https://*', 'wss://*']); // allow localhost ws:// for Vite HMR
  await s.setViewport(1280, 720, 1, false);
  await s.navigate(`${BASE}/?seat=cn`, 2200);
  await s.waitFor('.top-ribbon', 15000);
  await s.waitFor('.naming-backdrop', 8000);
  await s.clickByText('小金', { selector: '.naming-reco-row button' });
  await s.clickByText('保存名字', { selector: '.naming-actions button' });
  await s.waitForFunction('!document.querySelector(".naming-backdrop")');
  if (await s.evaluate('Boolean(document.querySelector(".tutorial-card"))')) {
    await s.clickByText('先自己逛逛', { selector: '.tutorial-card button' });
    await sleep(400);
  }
  const beforeGift = await readSnapshot(s);

  // Gift the CN welcome pack through the real UI (deep note stays private until opening).
  await s.clickByText('错峰小记', { selector: '.dock-btn' });
  await s.waitFor('.drawer-sheet', 6000);
  await s.clickByText('卡包', { selector: '.story-tab' });
  await s.waitFor('.packs-panel', 6000);
  const openedGiftForm = await s.evaluate(`(() => {
    const card = Array.from(document.querySelectorAll('.pack-card')).find((c) => (c.textContent || '').includes('迎新包') && (c.textContent || '').includes('上海'));
    if (!card) return false;
    const btn = Array.from(card.querySelectorAll('button')).find((b) => (b.textContent || '').includes('系上丝带留给 TA'));
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  check('gift form opens for CN welcome pack', openedGiftForm);
  await sleep(350);
  const note = '只给拆开的人看的悄悄话';
  await s.setInputValue('.pack-gift-form textarea', note);
  await s.clickByText('留在玄关信箱旁', { selector: '.pack-gift-form button' });
  await sleep(900);
  await s.screenshot(path.join(OUT_DIR, '01_gift_pack_sent.png'));
  report.screenshots.push(path.join(OUT_DIR, '01_gift_pack_sent.png'));

  const afterGift = await readSnapshot(s);
  const giftPack = afterGift.packs.find((p) => p.id === 'pack_welcome_cn');
  check('gift pack changed recipient/giver/location', giftPack.recipient === 'cl' && giftPack.giver === 'cn' && giftPack.location === 'entry' && giftPack.giftNote === note, giftPack);
  const giftEvent = [...afterGift.events].reverse().find((e) => e.type === 'gift_pack');
  check('hidden gift note is absent from event payload', giftEvent && !JSON.stringify(giftEvent.data).includes(note), giftEvent?.data);
  check('hidden gift note is absent from footprints', !JSON.stringify(afterGift.footprints).includes(note));

  await s.click('.drawer-close');
  await sleep(400);

  // Debug panel: V2.1 scenario controls.
  await s.clickByText('DEV 时差调试台', { selector: 'button' });
  await sleep(300);
  await s.clickByText('V2.1 测试', { selector: 'button' });
  await sleep(300);
  await s.screenshot(path.join(OUT_DIR, '02_dev_v21_panel.png'));
  report.screenshots.push(path.join(OUT_DIR, '02_dev_v21_panel.png'));

  const beforeDebug = await readSnapshot(s);
  const footprintsBefore = beforeDebug.footprints.length;
  const stampTotalBefore = beforeDebug.stampTotal;

  // 7 days: entry pack moves to mailbox; nothing is deleted/opened and no footprint is written.
  await s.clickByText('+7 天 1 小时（留包转信箱）', { selector: 'button' });
  await sleep(1600);
  const after7d = await readSnapshot(s);
  const movedPack = after7d.packs.find((p) => p.id === 'pack_welcome_cn');
  check('debug +7d moves gift pack to mailbox without opening', movedPack.location === 'mailbox' && movedPack.status === 'unopened' && movedPack.recipient === 'cl', { location: movedPack.location, status: movedPack.status, recipient: movedPack.recipient });
  check('debug time jump writes no footprint', after7d.footprints.length === footprintsBefore, { before: footprintsBefore, after: after7d.footprints.length });
  check('debug time jump issues no stamp', after7d.stampTotal === stampTotalBefore, { before: stampTotalBefore, after: after7d.stampTotal });

  // 4h relay pot, then fast forward.
  await s.clickByText('对方启动 D17（4h 后揭盖）', { selector: 'button' });
  await sleep(700);
  const withPot = await readSnapshot(s);
  check('debug injects 4h relay pot for partner', withPot.relayPot?.recipeId === 'd17' && withPot.relayPot?.status === 'cooking' && Math.abs((withPot.relayPot.readyAt - withPot.relayPot.startedAt) - 4 * 3600000) < 1000, { readyAt: withPot.relayPot?.readyAt, startedAt: withPot.relayPot?.startedAt });
  check('debug 4h pot writes no footprint', withPot.footprints.length === footprintsBefore);
  await s.clickByText('再快进 4h：转入保温', { selector: 'button' });
  await sleep(1300);
  const warmed = await readSnapshot(s);
  check('debug 4h jump moves pot to warming', warmed.relayPot?.status === 'warming', warmed.relayPot?.status);
  check('debug 4h jump writes no footprint', warmed.footprints.length === footprintsBefore);

  // Late second seat reset.
  await s.clickByText('重置另一席为新来的迟到席', { selector: 'button' });
  await sleep(500);
  const late = await readSnapshot(s);
  check('debug resets CL as late second seat', late.tutorials.cl.step === 0 && !late.tutorials.cl.skipped && late.stats && true, late.tutorials.cl);

  // Full card pool.
  await s.clickByText('填满 16 张卡池', { selector: 'button' });
  await sleep(600);
  const full = await readSnapshot(s);
  check('debug fills all 16 cards', full.seriesCards.every((c) => c.ownedAt !== null), full.seriesCards.filter((c) => c.ownedAt === null).length);
  check('debug fill pool writes no footprint/stamp', full.footprints.length === footprintsBefore && full.stampTotal === stampTotalBefore, { footprints: full.footprints.length, stampTotal: full.stampTotal });

  // Tutorial breakpoint.
  await s.evaluate(`(() => {
    const select = Array.from(document.querySelectorAll('select')).find((x) => Array.from(x.options).some((o) => (o.textContent || '').includes('教程第 3 步')));
    if (!select) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    setter.call(select, '2');
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await s.clickByText('跳到教程断点', { selector: 'button' });
  await sleep(500);
  const jumped = await readSnapshot(s);
  check('debug sets tutorial breakpoint to step 3', jumped.tutorials.cn.step === 2, jumped.tutorials.cn);
  check('debug tutorial jump writes no footprint/stamp', jumped.footprints.length === footprintsBefore && jumped.stampTotal === stampTotalBefore);

  check('dev page has no external requests', s.externalRequests.length === 0, s.externalRequests);
  check('dev page has no exceptions', s.exceptions.length === 0, s.exceptions);
  check('dev page has no console errors', s.consoleErrors.length === 0, s.consoleErrors);

  report.finishedAt = new Date().toISOString();
  report.allPassed = Object.values(report.checks).every((c) => c.pass);
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  console.log(report.allPassed ? 'DEV CHECKS PASSED' : 'DEV CHECKS FAILED');
  process.exitCode = report.allPassed ? 0 : 1;
} catch (error) {
  console.error(error);
  report.errors.push(String(error?.stack || error));
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  process.exitCode = 1;
} finally {
  if (tab) await closeTab(PORT, tab.id, tab.sess);
  await chrome.kill();
}
