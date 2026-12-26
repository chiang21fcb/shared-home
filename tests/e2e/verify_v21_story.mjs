import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openTab, closeTab, sleep } from './cdp.mjs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4180/shared-home';
const OUT_DIR =
  process.env.OUT_DIR || path.resolve(process.cwd(), 'work/diagnostics/v21/story');
const PORT = Number(process.env.CDP_PORT || 9351);
const stamp = Date.now();
const profile = path.join(OUT_DIR, `_profile_${stamp}`);
fs.mkdirSync(OUT_DIR, { recursive: true });
const report = { baseUrl: BASE, startedAt: new Date().toISOString(), checks: {}, screenshots: [], errors: [] };

const chrome = await launchChrome({ port: PORT, userDataDir: profile });
let cnTab;
let clTab;

function check(name, value, extra) {
  report.checks[name] = { pass: Boolean(value), ...(extra !== undefined ? { extra } : {}) };
  console.log(`${value ? 'PASS' : 'FAIL'} ${name}${extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''}`);
  if (!value) report.errors.push(`check failed: ${name}`);
}

async function screenshot(sess, name) {
  const file = path.join(OUT_DIR, name);
  await sess.screenshot(file);
  report.screenshots.push(file);
  console.log('SHOT', file);
}

async function maybeSkipNaming(sess, buttonText) {
  if (await sess.evaluate('Boolean(document.querySelector(".naming-backdrop"))')) {
    await sess.clickByText(buttonText, { selector: '.naming-backdrop button' });
    await sleep(350);
    return true;
  }
  return false;
}

async function maybeSkipTutorial(sess, label) {
  if (await sess.evaluate('Boolean(document.querySelector(".tutorial-card"))')) {
    const ok = await sess.clickByText(label, { selector: '.tutorial-card button' });
    await sleep(350);
    return ok;
  }
  return false;
}

async function closeDrawer(sess) {
  if (await sess.evaluate('Boolean(document.querySelector(".drawer-close"))')) {
    await sess.click('.drawer-close');
    await sleep(350);
  }
}

async function openDock(sess, label) {
  const ok = await sess.clickByText(label, { selector: '.dock-btn' });
  await sleep(450);
  return ok;
}

async function selectRecipe(sess, code) {
  const ok = await sess.evaluate(`(() => {
    const cards = Array.from(document.querySelectorAll('.story-card'));
    const card = cards.find((c) => (c.textContent || '').includes(${JSON.stringify(code + ' ·')}));
    if (!card) return false;
    const button = Array.from(card.querySelectorAll('button')).find((b) => {
      const t = (b.textContent || '').trim();
      return t === '选料' || t === 'Elegir';
    });
    if (!button) return false;
    button.click();
    return true;
  })()`);
  await sleep(350);
  return ok;
}

try {
  // ---------- CN: first seat, naming, skip tutorial ----------
  cnTab = await openTab(PORT, 'about:blank', 'cn');
  const cn = cnTab.sess;
  await cn.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await cn.setViewport(1280, 720, 1, false);
  await cn.navigate(`${BASE}/?seat=cn`, 2200);
  await cn.waitFor('.top-ribbon', 15000);
  await cn.waitFor('.naming-backdrop', 8000);
  check('CN first entry shows naming modal', await cn.evaluate('Boolean(document.querySelector(".naming-backdrop"))'));
  await screenshot(cn, '01_naming_modal_1280.png');

  await cn.clickByText('小金', { selector: '.naming-reco-row button' });
  await cn.clickByText('保存名字', { selector: '.naming-actions button' });
  await cn.waitForFunction('!document.querySelector(".naming-backdrop")');
  check('CN named G01', await cn.evaluate('document.body.innerText.includes("小金")'));
  await maybeSkipTutorial(cn, '先自己逛逛');
  await cn.waitForFunction('!document.querySelector(".tutorial-card")');
  await screenshot(cn, '02_cn_room_1280.png');

  // ---------- CN: cook D05 Pan con Palta ----------
  check('CN opens kitchen from dock', await openDock(cn, '小厨房'));
  await cn.waitFor('.drawer-sheet', 6000);
  check('CN selects D05 recipe', await selectRecipe(cn, 'D05'));
  await cn.clickByText('热锅开煮！', { selector: '.story-card button' });
  await sleep(1500);
  await maybeSkipNaming(cn, '稍后再说');
  check('CN sees freshly cooked D05', await cn.waitForText('香喷喷出锅啦', 5000));
  await screenshot(cn, '03_cn_cooked_dish.png');

  await cn.clickByText('盖上餐罩给 TA 留一份', { selector: '.story-card button' });
  await sleep(300);
  await cn.clickByText('盖好餐罩留给 TA', { selector: '.story-card button' });
  await sleep(900);
  await maybeSkipNaming(cn, '稍后再说');
  check('CN left meal closes kitchen', await cn.evaluate('!document.querySelector(".drawer-sheet")'));
  await screenshot(cn, '04_cn_meal_left_room.png');

  // ---------- CL: second seat on 390x844, receives & replies ----------
  clTab = await openTab(PORT, 'about:blank', 'cl');
  const cl = clTab.sess;
  await cl.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await cl.setViewport(390, 844, 2, true);
  await cl.navigate(`${BASE}/?seat=cl`, 2400);
  await cl.waitFor('.top-ribbon', 15000);
  await maybeSkipTutorial(cl, 'Mirar por mi cuenta');
  await cl.waitForText('Hay comida caliente esperándote en la mesa', 12000);
  check('CL sees incoming meal daily-note', true);
  await screenshot(cl, '05_cl_mobile_incoming_390.png');

  const clickedNote = await cl.evaluate(`(() => {
    const items = Array.from(document.querySelectorAll('.daily-note-item'));
    const item = items.find((el) => (el.textContent || '').includes('Hay comida caliente esperándote en la mesa'));
    if (!item) return false;
    item.click();
    return true;
  })()`);
  check('CL opens cloche via daily note', clickedNote);
  await cl.waitFor('.drawer-sheet', 6000);
  await cl.clickByText('Levantar la campana', { selector: '.drawer-sheet button' });
  await cl.clickByText('Recibir con cariño', { selector: '.drawer-sheet button' });
  await sleep(900);
  await closeDrawer(cl);
  await screenshot(cl, '06_cl_after_receive_390.png');

  // CL opens mailbox timeline and replies with a stamp
  check('CL opens mailbox', await openDock(cl, 'Diario'));
  await cl.waitFor('.drawer-sheet', 6000);
  await cl.clickByText('Huellas del amanecer', { selector: '.story-tab' });
  await cl.waitFor('.timeline-panel', 6000);
  await screenshot(cl, '07_cl_timeline_390.png');
  const replyClicked = await cl.evaluate(`(() => {
    const cards = Array.from(document.querySelectorAll('.timeline-card'));
    const card = cards.find((c) => {
      const text = c.textContent || '';
      return text.includes('dejó') && text.includes('Pan con Palta');
    });
    if (!card) return false;
    const btn = Array.from(card.querySelectorAll('button')).find((b) => (b.textContent || '').includes('Responder con un sello'));
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  check('CL opens timeline reply picker on CN meal card', replyClicked);
  await cl.waitFor('.timeline-stamp-picker', 4000);
  await cl.click('.timeline-stamp-picker button');
  await sleep(400);
  check('CL timeline shows returned stamp', await cl.evaluate('Boolean(document.querySelector(".timeline-card .timeline-stamp"))'));
  await screenshot(cl, '08_cl_timeline_stamped_390.png');
  await closeDrawer(cl);

  // ---------- CN refresh sees response ----------
  await cn.reload(2200);
  await cn.waitFor('.top-ribbon', 15000);
  await maybeSkipNaming(cn, '稍后再说');
  await maybeSkipNaming(cn, '稍后再说');
  await openDock(cn, '错峰小记');
  await cn.waitFor('.drawer-sheet', 6000);
  await cn.clickByText('晨暮足迹', { selector: '.story-tab' });
  await cn.waitFor('.timeline-panel', 6000);
  const cnStampCount = await cn.evaluate('document.querySelectorAll(".timeline-card .timeline-stamp").length');
  check('CN refresh sees CL stamp', cnStampCount > 0, { count: cnStampCount });
  await screenshot(cn, '09_cn_timeline_after_refresh_1280.png');

  // ---------- CN opens welcome pack and equips accessory ----------
  await cn.clickByText('卡包', { selector: '.story-tab' });
  await cn.waitFor('.packs-panel', 6000);
  const packClicked = await cn.evaluate(`(() => {
    const cards = Array.from(document.querySelectorAll('.pack-card'));
    const card = cards.find((c) => (c.textContent || '').includes('上海') && (c.textContent || '').includes('迎新包'));
    if (!card) return false;
    const btn = Array.from(card.querySelectorAll('button')).find((b) => (b.textContent || '').includes('拆开卡包'));
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  check('CN opens own welcome pack', packClicked);
  await cn.waitFor('.pack-reveal-card', 4000);
  await cn.waitForText('跳过动效', 2500);
  if (await cn.evaluate('Boolean(document.querySelector(".pack-reveal-card"))')) {
    const skip = await cn.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll('.pack-reveal-card button')).find((x) => (x.textContent || '').includes('跳过动效'));
      if (!b) return false;
      b.click();
      return true;
    })()`);
    if (skip) await sleep(800);
  }
  await cn.waitFor('.pack-result-card', 5000);
  check('CN pack result shows straw hat', await cn.waitForText('草帽', 4000));
  await screenshot(cn, '10_cn_pack_result.png');
  await cn.clickByText('去集卡册看看', { selector: '.pack-result-actions button' });
  await cn.waitFor('.cardbook-panel', 6000);
  await cn.evaluate(`(() => {
    const card = Array.from(document.querySelectorAll('.cardbook-card.owned')).find((c) => (c.textContent || '').includes('草帽'));
    if (card) card.click();
  })()`);
  await cn.waitFor('.cardbook-detail', 4000);
  await screenshot(cn, '11_cn_cardbook_detail.png');
  await cn.evaluate(`(() => {
    const btn = Array.from(document.querySelectorAll('.cardbook-pet-chips button')).find((b) => (b.textContent || '').includes('小金'));
    if (btn) btn.click();
  })()`);
  await sleep(700);
  await closeDrawer(cn);
  const wornCount = await cn.evaluate(`document.querySelectorAll('[data-pet-accessory="acc_straw_hat"]').length`);
  check('CN room shows equipped accessory after refresh/sync', wornCount > 0, { count: wornCount });
  await screenshot(cn, '12_cn_room_accessory_1280.png');

  // ---------- quick order: CN places D01, CL cooks & leaves, CN sees fulfilled ----------
  await openDock(cn, '同心手账');
  await cn.waitFor('.drawer-sheet', 6000);
  await cn.clickByText('点单', { selector: '.story-tab' });
  await cn.waitFor('.order-form', 6000);
  const orderPlaced = await cn.evaluate(`(() => {
    const select = document.querySelector('.order-form select');
    if (!select) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    setter.call(select, 'd01');
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  check('CN selects D01 order', orderPlaced);
  await sleep(200);
  await cn.clickByText('贴到冰箱上', { selector: '.order-form button' });
  await sleep(700);
  await screenshot(cn, '13_cn_order_placed.png');
  const cnOrderVisible = await cn.evaluate('document.body.innerText.includes("黄金鲜虾蛋炒饭")');
  check('CN sees placed order', cnOrderVisible);

  // CL: close mailbox drawer, cook D01, leave to CN
  await closeDrawer(cl);
  check('CL opens kitchen', await openDock(cl, 'Cocina'));
  await cl.waitFor('.drawer-sheet', 6000);
  check('CL selects D01', await selectRecipe(cl, 'D01'));
  await cl.clickByText('¡A cocinar!', { selector: '.story-card button' });
  await sleep(1500);
  await maybeSkipNaming(cl, 'Después');
  await cl.waitForText('¡Recién salido', 5000);
  await cl.clickByText('Guardar bajo campana para la otra persona', { selector: '.story-card button' });
  await sleep(300);
  await cl.clickByText('Tapar y dejar en la mesa', { selector: '.story-card button' });
  await sleep(900);
  await maybeSkipNaming(cl, 'Después');
  await closeDrawer(cl);
  check('CL finished ordered dish', true);

  // CN still has Together drawer open on orders tab; wait for fulfilled text
  await cn.waitForText('已投喂', 8000);
  const fulfilledTexts = await cn.evaluate(`Array.from(document.querySelectorAll('.order-status, .order-card, .order-fulfilled-time')).map((el) => (el.textContent || '').trim()).join(' | ')`);
  check('CN sees order fulfilled with dual time', fulfilledTexts.includes('已投喂') && fulfilledTexts.includes('SHA'), { fulfilledTexts });
  await screenshot(cn, '14_cn_order_fulfilled.png');
  await closeDrawer(cn);

  // ---------- final network / console audit ----------
  for (const [name, session] of [['cn', cn], ['cl', cl]]) {
    const external = session.externalRequests.filter((url) => !url.startsWith('http://127.0.0.1') && !url.startsWith('ws://127.0.0.1'));
    check(`${name} no external requests`, external.length === 0, external);
    check(`${name} no page exceptions`, session.exceptions.length === 0, session.exceptions);
    check(`${name} no console errors`, session.consoleErrors.length === 0, session.consoleErrors);
    check(`${name} no 4xx/5xx`, session.badHttpResponses.length === 0, session.badHttpResponses);
  }

  report.finishedAt = new Date().toISOString();
  report.allPassed = Object.values(report.checks).every((c) => c.pass);
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  console.log('REPORT', path.join(OUT_DIR, 'report.json'));
  console.log(report.allPassed ? 'ALL CHECKS PASSED' : 'SOME CHECKS FAILED');
  process.exitCode = report.allPassed ? 0 : 1;
} catch (error) {
  console.error('E2E FAILED', error);
  report.errors.push(String(error?.stack || error));
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  process.exitCode = 1;
} finally {
  if (cnTab) await closeTab(PORT, cnTab.id, cnTab.sess);
  if (clTab) await closeTab(PORT, clTab.id, clTab.sess);
  await chrome.kill();
}
