import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openTab, closeTab, sleep } from './cdp.mjs';

const BASE = 'http://127.0.0.1:4180/shared-home';
const OUT = process.env.OUT_DIR || path.resolve(process.cwd(), 'work/diagnostics/v21/round2/tutorial');
const PORT = 9371;
fs.mkdirSync(OUT, { recursive: true });
const profile = path.join(OUT, '_profile_' + Date.now());
const report = { checks: {}, screenshots: [], errors: [] };

function check(name, pass, extra) {
  report.checks[name] = { pass: Boolean(pass), extra };
  console.log((pass ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!pass) report.errors.push(name);
}

async function shot(page, name) {
  const file = OUT + '/' + name;
  await page.screenshot(file);
  report.screenshots.push(file);
  console.log('SHOT ' + file);
}

async function dismissNamingIfAny(page) {
  await sleep(350);
  if (!(await page.evaluate("Boolean(document.querySelector('.naming-backdrop'))"))) return false;
  await page.clickByTextReal('稍后再说', { selector: '.naming-backdrop button', exact: true });
  await page.waitForFunction("!document.querySelector('.naming-backdrop')", 5000);
  return true;
}

async function dismissTutorialIfAny(page, label) {
  if (!(await page.evaluate("Boolean(document.querySelector('.tutorial-card'))"))) return false;
  await page.clickByTextReal(label, { selector: '.tutorial-card button', exact: true });
  await page.waitForFunction("!document.querySelector('.tutorial-card')", 4000);
  return true;
}

async function closeDrawer(page) {
  if (await page.evaluate("Boolean(document.querySelector('.drawer-close'))")) {
    await page.clickSelectorReal('.drawer-close');
    await page.waitForFunction("!document.querySelector('.drawer-sheet')", 4000);
  }
}

async function clickMarked(page, finder) {
  await page.evaluate("document.querySelectorAll('[data-test-target]').forEach((el) => el.removeAttribute('data-test-target'))");
  const marked = await page.evaluate(finder);
  if (!marked) return false;
  return page.clickSelectorReal('[data-test-target=qa-target]');
}

async function markRecipe(page, code) {
  return clickMarked(
    page,
    "(() => { " +
      "const card = Array.from(document.querySelectorAll('.story-card')).find((c) => (c.textContent || '').includes(" + JSON.stringify(code + ' ·') + ")); " +
      "if (!card) return false; " +
      "const btn = Array.from(card.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === '选料'); " +
      "if (!btn) return false; btn.setAttribute('data-test-target', 'qa-target'); return true; " +
    "})()"
  );
}

async function markD17Start(page) {
  return clickMarked(
    page,
    "(() => { " +
      "const card = Array.from(document.querySelectorAll('.story-card')).find((c) => (c.textContent || '').includes('D17 ·')); " +
      "if (!card) return false; " +
      "const btn = Array.from(card.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === '入锅' && !b.disabled); " +
      "if (!btn) return false; btn.setAttribute('data-test-target', 'qa-target'); return true; " +
    "})()"
  );
}

async function markOwnPackOpen(page) {
  return clickMarked(
    page,
    "(() => { " +
      "const card = Array.from(document.querySelectorAll('.pack-card')).find((c) => (c.textContent || '').includes('迎新包') && (c.textContent || '').includes('上海')); " +
      "if (!card) return false; " +
      "const btn = Array.from(card.querySelectorAll('button')).find((b) => (b.textContent || '').includes('拆开卡包')); " +
      "if (!btn) return false; btn.setAttribute('data-test-target', 'qa-target'); return true; " +
    "})()"
  );
}

async function markPackPet(page, petName) {
  return clickMarked(
    page,
    "(() => { " +
      "const btn = Array.from(document.querySelectorAll('.pack-equip-chips button')).find((b) => (b.textContent || '').trim() === " + JSON.stringify(petName) + "); " +
      "if (!btn) return false; btn.setAttribute('data-test-target', 'qa-target'); return true; " +
    "})()"
  );
}

async function markCloudCard(page) {
  return clickMarked(
    page,
    "(() => { " +
      "const card = Array.from(document.querySelectorAll('.cardbook-card')).find((c) => (c.textContent || '').includes('草帽')); " +
      "if (!card) return false; card.setAttribute('data-test-target', 'qa-target'); return true; " +
    "})()"
  );
}

async function markDailyNoteItem(page, phrase) {
  return clickMarked(
    page,
    "(() => { " +
      "const item = Array.from(document.querySelectorAll('.daily-note-item')).find((c) => (c.textContent || '').includes(" + JSON.stringify(phrase) + ")); " +
      "if (!item) return false; item.setAttribute('data-test-target', 'qa-target'); return true; " +
    "})()"
  );
}

const chrome = await launchChrome({ port: PORT, userDataDir: profile });
let cnTab;
let clTab;
try {
  cnTab = await openTab(PORT, 'about:blank', 'round2-cn-tutorial');
  const cn = cnTab.sess;
  await cn.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await cn.setViewport(390, 844, 2, true);
  await cn.navigate(BASE + '/?seat=cn', 2300);
  await cn.waitFor('.top-ribbon', 15000);
  await cn.waitFor('.naming-backdrop', 8000);
  await cn.clickByText('小金', { selector: '.naming-reco-row button' });
  await cn.clickByText('保存名字', { selector: '.naming-actions button' });
  await cn.waitForFunction("!document.querySelector('.naming-backdrop')", 5000);
  await cn.waitFor('.tutorial-card', 5000);
  await sleep(1900);

  const step1 = await cn.evaluate(
    "(() => {" +
      " const pet = document.querySelector('[data-pet-id=g01]');" +
      " const tutorial = document.querySelector('.tutorial-card');" +
      " const daily = document.querySelector('.daily-note');" +
      " const petRect = pet ? pet.getBoundingClientRect() : null;" +
      " const tutorialRect = tutorial ? tutorial.getBoundingClientRect() : null;" +
      " const hit = petRect ? document.elementFromPoint(petRect.left + petRect.width / 2, petRect.top + petRect.height / 2) : null;" +
      " return {" +
      "  step: document.querySelector('.tutorial-step-label')?.textContent || ''," +
      "  dailyCollapsed: daily ? daily.classList.contains('collapsed') : false," +
      "  progress: document.querySelector('.daily-note-tutorial-progress')?.textContent || ''," +
      "  petVisible: Boolean(petRect && petRect.width > 0 && petRect.top < (tutorialRect ? tutorialRect.top : innerHeight) && petRect.bottom > 0)," +
      "  petCenter: petRect ? petRect.top + petRect.height / 2 : null," +
      "  tutorialTop: tutorialRect ? tutorialRect.top : null," +
      "  hitInsidePet: Boolean(hit && hit.closest && hit.closest('[data-pet-id=g01]'))," +
      " };" +
    "})()"
  );
  check('tutorial starts at step 1 with daily note collapsed', step1.step.includes('1 / 8') && step1.dailyCollapsed, step1);
  check('tutorial progress remains visible in the folded daily note', step1.progress.includes('1 / 8'), step1.progress);
  check('G01 is focused above the tutorial card after naming', step1.petVisible && step1.petCenter < step1.tutorialTop && step1.hitInsidePet, { petCenter: step1.petCenter, tutorialTop: step1.tutorialTop, hitInsidePet: step1.hitInsidePet });
  await shot(cn, '01_step1_g01_visible_390.png');

  // Real mouse pat on the pet's visible body. It must not be intercepted by the tutorial card.
  const patOk = await cn.evaluate("(() => { const el = document.querySelector('[data-pet-id=g01]'); if (!el) return false; el.setAttribute('data-test-target', 'qa-target'); return true; })()");
  if (patOk) await cn.clickSelectorReal('[data-test-target=qa-target]', { scrollIntoView: false });
  const patToast = await cn.waitForFunction("Boolean(document.querySelector('.toast-item'))", 2500);
  check('new player can pat G01 during step 1', patToast);
  await sleep(450);

  let namingSeen = false;
  await cn.clickByTextReal('下一步', { selector: '.tutorial-card button', exact: true });
  await sleep(300);
  check('tutorial advances to step 2', (await cn.evaluate("document.querySelector('.tutorial-step-label')?.textContent || ''")).includes('2 / 8'));
  await cn.clickByTextReal('看看双钟与天色', { selector: '.tutorial-card button', exact: true });
  await cn.waitFor('.drawer-sheet', 4000);
  check('step 2 opens the real clock/window drawer', await cn.waitForText('双城时钟与天色', 2000));
  await closeDrawer(cn);
  check('tutorial advances to step 3 after the clock tour', (await cn.evaluate("document.querySelector('.tutorial-step-label')?.textContent || ''")).includes('3 / 8'));

  await cn.clickByTextReal('去玄关收篮', { selector: '.tutorial-card button', exact: true });
  await cn.waitFor('.drawer-sheet', 4000);
  const collectOk = await cn.clickByTextReal('收进共享冰箱', { selector: '.drawer-sheet button', exact: true });
  await sleep(600);
  namingSeen = (await dismissNamingIfAny(cn)) || namingSeen;
  await closeDrawer(cn);
  check('step 3 collects the morning basket', collectOk && (await cn.evaluate("document.querySelector('.tutorial-step-label')?.textContent || ''")).includes('3 / 8'));
  await cn.clickByTextReal('下一步', { selector: '.tutorial-card button', exact: true });
  check('tutorial advances to step 4', (await cn.evaluate("document.querySelector('.tutorial-step-label')?.textContent || ''")).includes('4 / 8'));

  await cn.clickByTextReal('打开共享冰箱', { selector: '.tutorial-card button', exact: true });
  await cn.waitFor('.drawer-sheet', 4000);
  await cn.clickByTextReal('点单', { selector: '.story-tab', exact: true });
  await cn.waitFor('.order-form', 4000);
  await cn.evaluate(
    "(() => { const select = document.querySelector('.order-form select'); if (!select) return false; const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; setter.call(select, 'd01'); select.dispatchEvent(new Event('change', { bubbles: true })); return true; })()"
  );
  await sleep(200);
  const orderOk = await cn.clickByTextReal('贴到冰箱上', { selector: '.order-form button', exact: true });
  await sleep(700);
  await closeDrawer(cn);
  check('step 4 places a real order from the fridge', orderOk && (await cn.evaluate("document.querySelector('.tutorial-step-label')?.textContent || ''")).includes('4 / 8'));
  await cn.clickByTextReal('下一步', { selector: '.tutorial-card button', exact: true });
  check('tutorial advances to step 5', (await cn.evaluate("document.querySelector('.tutorial-step-label')?.textContent || ''")).includes('5 / 8'));

  await cn.clickByTextReal('去小厨房', { selector: '.tutorial-card button', exact: true });
  await cn.waitFor('.drawer-sheet', 4000);
  const recipeOk = await markRecipe(cn, 'D05');
  await sleep(400);
  const cookOk = await cn.clickByTextReal('热锅开煮！', { selector: '.drawer-sheet button', exact: true });
  await sleep(1800);
  namingSeen = (await dismissNamingIfAny(cn)) || namingSeen;
  check('step 5 cooks the first hot dish', recipeOk && cookOk && await cn.waitForText('香喷喷出锅啦', 4000));
  await shot(cn, '02_step5_cooked_d05_390.png');
  await closeDrawer(cn);
  await cn.clickByTextReal('下一步', { selector: '.tutorial-card button', exact: true });
  await sleep(400);

  const step6 = await cn.evaluate("document.body.innerText");
  const step6Label = await cn.evaluate("document.querySelector('.tutorial-step-label')?.textContent || ''");
  check('step 6 reuses the existing D05 instead of asking for another dish', step6Label.includes('6 / 8') && step6.includes('刚出锅的') && !step6.includes('再做一份热菜'), step6Label);
  await shot(cn, '02b_step6_existing_dish_390.png');
  await cn.clickByTextReal('给这份盖上餐罩', { selector: '.tutorial-card button', exact: true });
  await cn.waitFor('.drawer-sheet', 4000);
  const leaveOpen = await cn.clickByTextReal('盖上餐罩给 TA 留一份', { selector: '.drawer-sheet button', exact: true });
  await sleep(300);
  const leaveForm = await cn.waitForText('盖好餐罩留给 TA', 3000);
  await cn.setInputValue('.drawer-sheet textarea', '早安，慢慢吃');
  const stampOk = await cn.clickByTextReal('早安太阳', { selector: '.stamp-tile', exact: true });
  const leaveOk = await cn.clickByTextReal('盖好餐罩留给 TA', { selector: '.drawer-sheet button', exact: true });
  await sleep(1000);
  namingSeen = (await dismissNamingIfAny(cn)) || namingSeen;
  check('step 6 leaves the existing dish with a real sticker', leaveOpen && leaveForm && stampOk && leaveOk);
  if (await cn.evaluate("Boolean(document.querySelector('.drawer-sheet'))")) await closeDrawer(cn);
  await sleep(500);
  await cn.clickByTextReal('下一步', { selector: '.tutorial-card button', exact: true });
  check('tutorial advances to step 7', (await cn.evaluate("document.querySelector('.tutorial-step-label')?.textContent || ''")).includes('7 / 8'));

  await cn.waitFor('.tutorial-herbs-btn', 4000);
  const herbsBtn = await cn.clickByTextReal('看看窗台香草', { selector: '.tutorial-card button', exact: true });
  await sleep(400);
  const herbsToast = await cn.waitForText('窗台香草渴了就浇水', 2000);
  check('step 7 includes a real herb-care guide', herbsBtn && herbsToast);
  await shot(cn, '03_step7_herbs_390.png');
  const kitOk = await cn.waitForText('已经放进冰箱', 4000);
  check('step 7 grants the one-time starter kit before the relay', kitOk);
  await cn.clickByTextReal('去接力锅', { selector: '.tutorial-card button', exact: true });
  await cn.waitFor('.drawer-sheet', 4000);
  await sleep(3600);
  await cn.waitForFunction("document.querySelectorAll('.toast-item').length === 0", 5000);
  await shot(cn, '03a_step7_relay_kit_390.png');
  const d17Ok = await markD17Start(cn);
  await sleep(800);
  check('step 7 starts the real relay pot D17', d17Ok);
  await closeDrawer(cn);
  if (await cn.evaluate("Boolean(document.querySelector('.tutorial-card'))")) {
    await cn.clickByTextReal('下一步', { selector: '.tutorial-card button', exact: true });
  }
  check('tutorial advances to step 8', (await cn.evaluate("document.querySelector('.tutorial-step-label')?.textContent || ''")).includes('8 / 8'));

  await cn.clickByTextReal('去拆迎新包', { selector: '.tutorial-card button', exact: true });
  await cn.waitFor('.drawer-sheet', 4000);
  await cn.waitFor('.packs-panel', 4000);
  const tab8 = await cn.evaluate("(document.querySelector('.story-tab.active')?.textContent || '').trim()");
  check('step 8 goes straight to the pack tab', tab8.includes('卡包'), tab8);
  await shot(cn, '03b_step8_pack_tab_390.png');
  const ownPackOk = await markOwnPackOpen(cn);
  await cn.waitFor('.pack-reveal-card', 4000);
  await cn.waitForText('跳过动效', 2000);
  if (await cn.evaluate("Boolean(document.querySelector('.pack-reveal-card'))")) {
    const skip = await cn.clickByTextReal('跳过动效', { selector: '.pack-reveal-card button', exact: true });
    if (skip) await sleep(800);
  }
  await cn.waitFor('.pack-result-card', 5000);
  await cn.waitForText('立即佩戴', 4000);
  check('opening the welcome pack reaches the immediate equip panel', ownPackOk);
  await sleep(300);
  await shot(cn, '03c_pack_equip_panel_390.png');
  await markPackPet(cn, '小金');
  await sleep(300);
  const preview = await cn.evaluate("(() => { const p = document.querySelector('.pack-equip-preview [data-pet-rig=g01]'); return p ? p.getAttribute('data-pet-accessory') : null; })()");
  const equipOk = await cn.clickByTextReal('立即佩戴', { selector: '.pack-equip button', exact: true });
  await sleep(700);
  const equippedLabel = await cn.evaluate("Array.from(document.querySelectorAll('.pack-equip button')).some((b) => (b.textContent || '').includes('已戴上'))");
  check('result page equips the straw hat on G01 immediately', preview === 'acc_straw_hat' && equipOk && equippedLabel, { preview, equipOk, equippedLabel });
  await shot(cn, '04_pack_equip_390.png');
  await cn.clickByTextReal('合上手账', { selector: '.pack-result-actions button', exact: false });
  await sleep(300);
  await closeDrawer(cn);
  await cn.waitForText('完成导览', 4000);
  const finishOk = await cn.clickByTextReal('完成导览', { selector: '.tutorial-card button', exact: true });
  await cn.waitForFunction("!document.querySelector('.tutorial-card')", 5000);
  check('tutorial completes after opening the welcome pack', finishOk);
  check('completed tutorial restores the expanded daily note', await cn.evaluate("!document.querySelector('.daily-note')?.classList.contains('collapsed')"));
  check('a real naming ritual happened and was deferred', namingSeen || await cn.evaluate("Boolean(document.querySelector('.daily-note-naming'))"));
  check('deferred naming becomes a small reminder instead of a modal', !(await cn.evaluate("Boolean(document.querySelector('.naming-backdrop'))")) && await cn.evaluate("Boolean(document.querySelector('.daily-note-naming'))"));
  await shot(cn, '05_after_tutorial_390.png');

  // Daily-note direct order shortcut.
  const orderNote = await markDailyNoteItem(cn, '点单');
  check('daily note exposes the pending order shortcut', orderNote);
  if (orderNote) {
    await cn.waitFor('.drawer-sheet', 4000);
    await sleep(300);
    const tab = await cn.evaluate("(document.querySelector('.story-tab.active')?.textContent || '').trim()");
    check('daily-note order shortcut opens the orders page', tab.includes('点单'), tab);
    await closeDrawer(cn);
  }

  // Cardbook: full thumbnails and reachable detail after a real mouse click.
  await cn.clickByTextReal('错峰小记', { selector: '.dock-btn', exact: true });
  await cn.waitFor('.drawer-sheet', 4000);
  await cn.clickByTextReal('反季海风', { selector: '.story-tab', exact: true });
  await cn.waitFor('.cardbook-panel', 4000);
  const thumb = await cn.evaluate(
    "(() => {" +
      " const card = Array.from(document.querySelectorAll('.cardbook-card')).find((c) => (c.textContent || '').includes('草帽'));" +
      " const img = card?.querySelector('.cardbook-thumb img'); const box = card?.querySelector('.cardbook-thumb');" +
      " if (!img || !box) return null;" +
      " const ir = img.getBoundingClientRect(); const br = box.getBoundingClientRect();" +
      " const cs = getComputedStyle(img);" +
      " return {imgW: ir.width, imgH: ir.height, boxW: br.width, boxH: br.height, fit: cs.objectFit, overflow: cs.overflow};" +
    "})()"
  );
  check('cardbook thumbnails are fully contained (no crop)', Boolean(thumb && thumb.imgW <= thumb.boxW + 1 && thumb.imgH <= thumb.boxH + 1 && thumb.fit === 'contain'), thumb);
  await shot(cn, '06a_cardbook_grid_390.png');
  const cardClick = await markCloudCard(cn);
  check('owned card can be clicked with a real mouse', cardClick);
  await cn.waitFor('.cardbook-detail', 4000);
  await sleep(1200);
  const detail = await cn.evaluate(
    "(() => {" +
      " const el = document.querySelector('.cardbook-detail');" +
      " if (!el) return null;" +
      " const r = el.getBoundingClientRect();" +
      " const chips = el.querySelectorAll('.cardbook-pet-chips button').length;" +
      " return {top: r.top, bottom: r.bottom, visible: r.top < innerHeight && r.bottom > 0, chips};" +
    "})()"
  );
  check('clicking a card auto-scrolls its detail and equip chips into view', Boolean(detail && detail.visible && detail.chips > 0), detail);
  await shot(cn, '06_cardbook_detail_auto_scroll_390.png');
  await closeDrawer(cn);

  // Fresh CL tab at 360: Spanish layout and daily-note unopened pack shortcut.
  clTab = await openTab(PORT, 'about:blank', 'round2-cl');
  const cl = clTab.sess;
  await cl.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await cl.setViewport(360, 800, 2, true);
  await cl.navigate(BASE + '/?seat=cl', 2300);
  await cl.waitFor('.top-ribbon', 15000);
  await cl.waitFor('.tutorial-card', 8000);
  await sleep(1700);
  const clStep1 = await cl.evaluate(
    "(() => {" +
      " const pet = document.querySelector('[data-pet-id=g01]');" +
      " const tutorial = document.querySelector('.tutorial-card');" +
      " const daily = document.querySelector('.daily-note');" +
      " const petRect = pet ? pet.getBoundingClientRect() : null;" +
      " const tutorialRect = tutorial ? tutorial.getBoundingClientRect() : null;" +
      " const hit = petRect ? document.elementFromPoint(petRect.left + petRect.width / 2, petRect.top + petRect.height / 2) : null;" +
      " return {step: document.querySelector('.tutorial-step-label')?.textContent || '', title: document.querySelector('.tutorial-title')?.textContent || tutorial?.textContent || '', dailyCollapsed: daily ? daily.classList.contains('collapsed') : false, progress: document.querySelector('.daily-note-tutorial-progress')?.textContent || '', petVisible: Boolean(petRect && petRect.width > 0 && petRect.top < (tutorialRect ? tutorialRect.top : innerHeight) && petRect.bottom > 0), petCenter: petRect ? petRect.top + petRect.height / 2 : null, tutorialTop: tutorialRect ? tutorialRect.top : null, hitInsidePet: Boolean(hit && hit.closest && hit.closest('[data-pet-id=g01]'))};" +
    "})()"
  );
  check('360px Spanish tutorial starts on step 1 with progress and folded note', clStep1.step.includes('1 de 8') && clStep1.dailyCollapsed && clStep1.progress.includes('1 de 8') && clStep1.title.includes('Golden Retriever'), { step: clStep1.step, title: clStep1.title.slice(0, 80), dailyCollapsed: clStep1.dailyCollapsed, progress: clStep1.progress });
  check('360px Spanish step 1 exposes G01 above the tutorial card', clStep1.petVisible && clStep1.petCenter < clStep1.tutorialTop && clStep1.hitInsidePet, { petCenter: clStep1.petCenter, tutorialTop: clStep1.tutorialTop, hitInsidePet: clStep1.hitInsidePet });
  await shot(cl, '09_cl_360_tutorial_step1.png');
  await dismissTutorialIfAny(cl, 'Mirar por mi cuenta');
  await sleep(4000);
  const clOverflow = await cl.evaluate('document.documentElement.scrollWidth - window.innerWidth');
  check('360px Spanish room has no horizontal overflow', clOverflow <= 1, clOverflow);
  await shot(cl, '07_cl_360_room.png');
  const packNote = await markDailyNoteItem(cl, 'sobre');
  check('daily note exposes the unopened pack shortcut in Spanish', packNote);
  if (packNote) {
    await cl.waitFor('.drawer-sheet', 4000);
    await cl.waitFor('.packs-panel', 4000);
    const tab = await cl.evaluate("(document.querySelector('.story-tab.active')?.textContent || '').trim()");
    check('daily-note pack shortcut goes straight to the pack tab', tab.includes('Sobre'), tab);
    await closeDrawer(cl);
  }

  // Refresh CN: deferred naming must not cover the partner's meal again.
  await cn.reload(2300);
  await cn.waitFor('.top-ribbon', 15000);
  await sleep(500);
  const afterRefresh = await cn.evaluate(
    "({naming: Boolean(document.querySelector('.naming-backdrop')), reminder: Boolean(document.querySelector('.daily-note-naming')), chip: document.querySelector('.daily-note-naming')?.textContent || ''})"
  );
  check('refreshing does not reopen the naming queue as a blocking modal', !afterRefresh.naming && afterRefresh.reminder, afterRefresh);
  await shot(cn, '08_refresh_naming_reminder_390.png');
  const reopen = await cn.clickSelectorReal('.daily-note-naming');
  await cn.waitFor('.naming-backdrop', 4000);
  check('small naming reminder can reopen the ritual', reopen && await cn.evaluate("Boolean(document.querySelector('.naming-backdrop'))"));
  await dismissNamingIfAny(cn);

  check('tutorial CN had no external requests', cn.externalRequests.filter((u) => !u.startsWith('http://127.0.0.1')).length === 0, cn.externalRequests);
  check('tutorial CN had no page errors', cn.exceptions.length === 0 && cn.consoleErrors.length === 0, { exceptions: cn.exceptions, errors: cn.consoleErrors });
  check('tutorial CL had no page errors', cl.exceptions.length === 0 && cl.consoleErrors.length === 0, { exceptions: cl.exceptions, errors: cl.consoleErrors });

  report.finishedAt = new Date().toISOString();
  report.allPassed = Object.values(report.checks).every((c) => c.pass);
  fs.writeFileSync(OUT + '/report.json', JSON.stringify(report, null, 2));
  console.log(report.allPassed ? 'ROUND2 TUTORIAL CHECKS PASSED' : 'ROUND2 TUTORIAL CHECKS FAILED');
  process.exitCode = report.allPassed ? 0 : 1;
} catch (error) {
  console.error(error);
  report.errors.push(String(error && error.stack ? error.stack : error));
  fs.writeFileSync(OUT + '/report.json', JSON.stringify(report, null, 2));
  process.exitCode = 1;
} finally {
  if (cnTab) await closeTab(PORT, cnTab.id, cnTab.sess);
  if (clTab) await closeTab(PORT, clTab.id, clTab.sess);
  await chrome.kill();
}
