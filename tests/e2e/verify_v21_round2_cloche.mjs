import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openTab, closeTab, sleep } from './cdp.mjs';

const BASE = 'http://127.0.0.1:4180/shared-home';
const OUT = process.env.OUT_DIR || path.resolve(process.cwd(), 'work/diagnostics/v21/round2/cloche');
const PORT = 9372;
fs.mkdirSync(OUT, { recursive: true });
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

async function closeDrawer(page) {
  if (await page.evaluate("Boolean(document.querySelector('.drawer-close'))")) {
    await page.clickSelectorReal('.drawer-close');
    await page.waitForFunction("!document.querySelector('.drawer-sheet')", 4000);
  }
}

async function dismissNamingIfAny(page, label = '稍后再说') {
  await sleep(350);
  if (!(await page.evaluate("Boolean(document.querySelector('.naming-backdrop'))"))) return false;
  await page.clickByTextReal(label, { selector: '.naming-backdrop button', exact: true });
  await page.waitForFunction("!document.querySelector('.naming-backdrop')", 5000);
  return true;
}

async function clickMarked(page, finder) {
  await page.evaluate("document.querySelectorAll('[data-test-target]').forEach((el) => el.removeAttribute('data-test-target'))");
  const marked = await page.evaluate(finder);
  if (!marked) return false;
  return page.clickSelectorReal('[data-test-target=qa-target]');
}

async function markRecipe(page, code, selectLabel) {
  return clickMarked(
    page,
    "(() => { " +
      "const card = Array.from(document.querySelectorAll('.story-card')).find((c) => (c.textContent || '').includes(" + JSON.stringify(code + ' ·') + ")); " +
      "if (!card) return false; " +
      "const btn = Array.from(card.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === " + JSON.stringify(selectLabel) + "); " +
      "if (!btn) return false; btn.setAttribute('data-test-target', 'qa-target'); return true; " +
    "})()"
  );
}

async function markRelayRecipe(page, code) {
  return clickMarked(
    page,
    "(() => { " +
      "const card = Array.from(document.querySelectorAll('.story-card')).find((c) => (c.textContent || '').includes(" + JSON.stringify(code + ' ·') + ")); " +
      "if (!card) return false; " +
      "const btn = Array.from(card.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === '入锅' && !b.disabled); " +
      "if (!btn) return false; btn.setAttribute('data-test-target', 'qa-target'); return true; " +
    "})()"
  );
}

async function leaveDish(page, code, message, ui) {
  const opened = await page.clickByTextReal(ui.dock, { selector: '.dock-btn', exact: true });
  await page.waitFor('.drawer-sheet', 5000);
  const picked = await markRecipe(page, code, ui.select);
  await sleep(450);
  const cooked = await page.clickByTextReal(ui.cook, { selector: '.drawer-sheet button', exact: true });
  await sleep(1800);
  await dismissNamingIfAny(page, ui.later);
  await page.waitForText(ui.cooked, 5000);
  const leaveOpen = await page.clickByTextReal(ui.leaveOpen, { selector: '.drawer-sheet button', exact: true });
  await sleep(350);
  await page.waitForText(ui.confirm, 3000);
  if (message) await page.setInputValue('.drawer-sheet textarea', message);
  const leaveOk = await page.clickByTextReal(ui.confirm, { selector: '.drawer-sheet button', exact: true });
  await sleep(1000);
  await dismissNamingIfAny(page, ui.later);
  if (await page.evaluate("Boolean(document.querySelector('.drawer-sheet'))")) await closeDrawer(page);
  return { opened, picked, cooked, leaveOpen, leaveOk };
}

async function skipTutorial(page, label) {
  if (await page.evaluate("Boolean(document.querySelector('.tutorial-card'))")) {
    await page.clickByTextReal(label, { selector: '.tutorial-card button', exact: true });
    await page.waitForFunction("!document.querySelector('.tutorial-card')", 4000);
  }
}

async function clocheSummary(page) {
  return page.evaluate(
    "(() => {" +
      " const buttons = Array.from(document.querySelectorAll('.meal-cloche-hotspot'));" +
      " return buttons.map((b) => {" +
      "  const visual = b.querySelector('.meal-cloche-visual');" +
      "  const dish = b.querySelector('[data-cloche-layer=dish]');" +
      "  const base = b.querySelector('[data-cloche-layer=base]');" +
      "  const glass = b.querySelector('[data-cloche-layer=glass]');" +
      "  const card = b.querySelector('[data-cloche-layer=card]');" +
      "  const br = b.getBoundingClientRect(); const dr = dish ? dish.getBoundingClientRect() : null; const gar = glass ? glass.getBoundingClientRect() : null;" +
      "  return {slot: b.getAttribute('data-cloche-slot'), direction: b.getAttribute('data-meal-direction'), dishId: visual ? visual.getAttribute('data-dish-id') : null, dishSrc: dish ? dish.getAttribute('src') : null, hasBase: Boolean(base), hasGlass: Boolean(glass), hasCard: Boolean(card), rect: {x: br.x, y: br.y, w: br.width, h: br.height}, dishRect: dr ? {x: dr.x, y: dr.y, w: dr.width, h: dr.height} : null, glassRect: gar ? {x: gar.x, y: gar.y, w: gar.width, h: gar.height} : null};" +
      " });" +
    "})()"
  );
}

const chrome = await launchChrome({ port: PORT, userDataDir: path.join(OUT, '_profile_' + Date.now()) });
let cnTab;
let clTab;
let cn1280Tab;
try {
  cnTab = await openTab(PORT, 'about:blank', 'cloche-cn');
  const cn = cnTab.sess;
  await cn.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await cn.setViewport(390, 844, 2, true);
  await cn.navigate(BASE + '/?seat=cn', 2300);
  await cn.waitFor('.top-ribbon', 15000);
  await cn.waitFor('.naming-backdrop', 8000);
  await cn.clickByText('小金', { selector: '.naming-reco-row button' });
  await cn.clickByText('保存名字', { selector: '.naming-actions button' });
  await cn.waitForFunction("!document.querySelector('.naming-backdrop')", 5000);
  await skipTutorial(cn, '先自己逛逛');
  const cnUi = { dock: '小厨房', select: '选料', cook: '热锅开煮！', cooked: '香喷喷出锅啦', leaveOpen: '盖上餐罩给 TA 留一份', confirm: '盖好餐罩留给 TA', later: '稍后再说' };
  const clUi = { dock: 'Cocina', select: 'Elegir', cook: '¡A cocinar!', cooked: '¡Recién salido', leaveOpen: 'Guardar bajo campana para la otra persona', confirm: 'Tapar y dejar en la mesa', later: 'Después' };

  clTab = await openTab(PORT, 'about:blank', 'cloche-cl');
  const cl = clTab.sess;
  await cl.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await cl.setViewport(360, 800, 2, true);
  await cl.navigate(BASE + '/?seat=cl', 2300);
  await cl.waitFor('.top-ribbon', 15000);
  await skipTutorial(cl, 'Mirar por mi cuenta');

  // CL leaves D05 first so the CN tab can show a true single-meal state.
  const clLeave = await leaveDish(cl, 'D05', 'Buenos días, come algo rico', clUi);
  await cn.waitForText('餐桌上有一份留给你的热饭', 5000);
  await cn.send('Page.bringToFront');
  await sleep(250);
  const cnMealNote = await clickMarked(
    cn,
    "(() => { " +
      "const item = Array.from(document.querySelectorAll('.daily-note-item')).find((el) => (el.textContent || '').includes('餐桌上')); " +
      "if (!item) return false; item.setAttribute('data-test-target', 'qa-target'); return true; " +
    "})()"
  );
  if (cnMealNote) {
    await cn.waitFor('.drawer-sheet', 4000);
    await closeDrawer(cn);
    await sleep(900);
  }
  const cnSingle = await clocheSummary(cn);
  check('CN single meal renders one layered cloche with the real D05 dish', clLeave.ok !== false && cnSingle.length === 1 && cnSingle[0].slot === 'cn' && cnSingle[0].direction === 'incoming' && cnSingle[0].dishId === 'd05' && cnSingle[0].dishSrc.includes('dish_d05_pan_con_palta') && cnSingle[0].hasBase && cnSingle[0].hasGlass && cnSingle[0].hasCard, cnSingle);
  const cnBubble = await cn.evaluate("(() => { const b = document.querySelector('.meal-cloche-hotspot[data-meal-direction=incoming]'); const span = b ? b.querySelector('span') : null; const r = span ? span.getBoundingClientRect() : null; return {slot: b ? b.getAttribute('data-cloche-slot') : null, text: span ? span.textContent : null, z: b ? getComputedStyle(b).zIndex : null, insideViewport: Boolean(r && r.left >= 0 && r.right <= innerWidth)}; })()");
  check('single incoming prompt is attached to the recipient above guide plaques', cnBubble.slot === 'cn' && cnBubble.text === 'TA 给你留饭啦' && Number(cnBubble.z) > 30 && cnBubble.insideViewport, cnBubble);
  await shot(cn, '01_single_cloche_cn_390.png');

  const cnLeave = await leaveDish(cn, 'D01', '晚饭留给你', cnUi);
  await sleep(700);
  await cl.send('Page.bringToFront');
  await sleep(250);
  const clBoth = await clocheSummary(cl);
  check('CL view shows both meals at once with distinct dishes', cnLeave.ok !== false && clBoth.length === 2 && clBoth.some((c) => c.slot === 'cn' && c.direction === 'outgoing' && c.dishId === 'd05') && clBoth.some((c) => c.slot === 'cl' && c.direction === 'incoming' && c.dishId === 'd01'), clBoth);
  // Focus the table before the screenshot, then close the drawer so the camera stays on the two cloches.
  const mealNote = await clickMarked(
    cl,
    "(() => { " +
      "const item = Array.from(document.querySelectorAll('.daily-note-item')).find((el) => (el.textContent || '').toLowerCase().includes('comida caliente')); " +
      "if (!item) return false; item.setAttribute('data-test-target', 'qa-target'); return true; " +
    "})()"
  );
  if (mealNote) {
    await cl.waitFor('.drawer-sheet', 4000);
    await closeDrawer(cl);
    await sleep(900);
  }
  // Fold today's note so the two cloches themselves are fully exposed, then verify the front cloche is genuinely hit-testable.
  await cl.clickSelectorReal('.daily-note-fold');
  await cl.waitForFunction("Boolean(document.querySelector('.daily-note')?.classList.contains('collapsed'))", 4000);
  await sleep(300);
  const clocheHit = await cl.evaluate("(() => { const b = document.querySelector('[data-cloche-slot=cl]'); if (!b) return null; const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return {inside: Boolean(hit && hit.closest && hit.closest('.meal-cloche-hotspot')), tag: hit ? hit.tagName : null, cls: hit ? String(hit.className) : null}; })()");
  check('after folding the day note, the front cloche is hit-testable', clocheHit && clocheHit.inside, clocheHit);
  const clBubbles = await cl.evaluate("(() => Array.from(document.querySelectorAll('.meal-cloche-hotspot')).map((b) => { const span = b.querySelector('span'); const r = span ? span.getBoundingClientRect() : null; return {slot: b.getAttribute('data-cloche-slot'), direction: b.getAttribute('data-meal-direction'), text: span ? span.textContent : null, z: getComputedStyle(b).zIndex, insideViewport: r ? r.left >= 0 && r.right <= innerWidth : null}; }))()");
  check('Spanish incoming prompt is attached to the other seat only and above guide plaques', clBubbles.some((b) => b.slot === 'cl' && b.direction === 'incoming' && b.text === '¡Te dejaron comida!' && Number(b.z) > 30 && b.insideViewport) && clBubbles.some((b) => b.slot === 'cn' && b.direction === 'outgoing' && !b.text), clBubbles);
  const clBothVisible = await clocheSummary(cl);
  check('two cloches do not overlap each other', clBoth.length === 2 && Math.abs(clBoth[0].rect.y - clBoth[1].rect.y) < 2 && Math.abs(clBoth[0].rect.x - clBoth[1].rect.x) >= clBoth[0].rect.w - 2, clBoth.map((c) => c.rect));
  check('every dish image stays inside its cloche glass and container', clBothVisible.every((c) => c.dishRect && c.glassRect && c.dishRect.x >= c.rect.x - 1 && c.dishRect.y >= c.rect.y - 1 && c.dishRect.x + c.dishRect.w <= c.rect.x + c.rect.w + 1 && c.dishRect.y + c.dishRect.h <= c.rect.y + c.rect.h + 1 && c.dishRect.x + c.dishRect.w / 2 >= c.glassRect.x && c.dishRect.x + c.dishRect.w / 2 <= c.glassRect.x + c.glassRect.w), clBothVisible);
  await shot(cl, '02_double_cloche_cl_360.png');

  cn1280Tab = await openTab(PORT, 'about:blank', 'cloche-cn-1280');
  const wide = cn1280Tab.sess;
  await wide.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await wide.setViewport(1280, 720, 1, false);
  await wide.navigate(BASE + '/?seat=cn', 2400);
  await wide.waitFor('.top-ribbon', 15000);
  await wide.send('Page.bringToFront');
  await dismissNamingIfAny(wide);
  await sleep(4200);
  const cnBoth = await clocheSummary(wide);
  check('CN 1280 panorama shows both meals with the correct recipients', cnBoth.length === 2 && cnBoth.some((c) => c.slot === 'cn' && c.direction === 'incoming' && c.dishId === 'd05') && cnBoth.some((c) => c.slot === 'cl' && c.direction === 'outgoing' && c.dishId === 'd01'), cnBoth);
  await shot(wide, '03_double_cloche_cn_1280.png');

  await wide.clickSelectorReal('[data-cloche-slot=cn]');
  await wide.waitFor('.drawer-sheet', 4000);
  const drawer = await wide.evaluate(
    "(() => {" +
      " const cards = Array.from(document.querySelectorAll('.cloche-meal-card'));" +
      " return cards.map((card) => ({recipient: card.getAttribute('data-cloche-card'), direction: card.getAttribute('data-meal-direction'), dishId: card.querySelector('[data-dish-id]')?.getAttribute('data-dish-id') || card.querySelector('.meal-cloche-visual')?.getAttribute('data-dish-id'), glass: Boolean(card.querySelector('[data-cloche-layer=glass]'))}));" +
    "})()"
  );
  check('clicking the incoming cloche focuses its layered card first', drawer.length === 2 && drawer[0].recipient === 'cn' && drawer[0].direction === 'incoming' && drawer[0].dishId === 'd05' && drawer[1].recipient === 'cl' && drawer[1].direction === 'outgoing' && drawer[1].dishId === 'd01', drawer);
  await shot(wide, '04_drawer_two_cloches_before_lift_1280.png');
  const lifted = await wide.clickByTextReal('轻轻掀开餐罩', { selector: '.drawer-sheet button', exact: true });
  await sleep(400);
  const glassGone = await wide.evaluate("!document.querySelector('.cloche-meal-card[data-cloche-card=cn] [data-cloche-layer=glass]')");
  check('lifting hides glass but keeps the real dish, card and message', lifted && glassGone && await wide.waitForText('Buenos días, come algo rico', 2000));
  await shot(wide, '05_drawer_two_cloches_after_lift_1280.png');
  await closeDrawer(wide);

  await wide.clickSelectorReal('[data-cloche-slot=cl]');
  await wide.waitFor('.drawer-sheet', 4000);
  const outgoingFirst = await wide.evaluate("(() => { const card = document.querySelector('.cloche-meal-card'); return card ? {recipient: card.getAttribute('data-cloche-card'), direction: card.getAttribute('data-meal-direction'), dish: card.querySelector('[data-dish-id]')?.getAttribute('data-dish-id')} : null; })()");
  check('clicking the outgoing cloche surfaces the outgoing card first', outgoingFirst && outgoingFirst.recipient === 'cl' && outgoingFirst.direction === 'outgoing' && outgoingFirst.dish === 'd01', outgoingFirst);
  await closeDrawer(wide);

  await wide.clickSelectorReal('[data-cloche-slot=cn]');
  await wide.waitFor('.drawer-sheet', 4000);
  await wide.clickByTextReal('轻轻掀开餐罩', { selector: '.drawer-sheet button', exact: true });
  await sleep(300);
  const claimed = await wide.clickByTextReal('开心收下这份心意', { selector: '.drawer-sheet button', exact: true });
  await sleep(800);
  await closeDrawer(wide);
  const afterCnClaim = await clocheSummary(wide);
  check('claiming one meal keeps the other meal intact', claimed && afterCnClaim.length === 1 && afterCnClaim[0].slot === 'cl' && afterCnClaim[0].dishId === 'd01', afterCnClaim);
  await shot(wide, '06_after_cn_claims_one_1280.png');

  // The Chilean tab still has its own D01 and can claim it.
  await cl.send('Page.bringToFront');
  await sleep(300);
  const clRemaining = await clocheSummary(cl);
  check('Chilean view still has its D01 after CN claims the other meal', clRemaining.length === 1 && clRemaining[0].slot === 'cl' && clRemaining[0].direction === 'incoming' && clRemaining[0].dishId === 'd01', clRemaining);
  await cl.clickSelectorReal('[data-cloche-slot=cl]');
  await cl.waitFor('.drawer-sheet', 4000);
  await cl.clickByTextReal('Levantar la campana', { selector: '.drawer-sheet button', exact: true });
  await sleep(300);
  await cl.waitForText('Recibir con cariño', 3000);
  const clClaim = await cl.clickByTextReal('Recibir con cariño', { selector: '.drawer-sheet button', exact: true });
  await sleep(800);
  const drawerStillOpen = await cl.evaluate("Boolean(document.querySelector('.drawer-sheet'))");
  const afterAll = await clocheSummary(cl);
  const claimBody = await cl.evaluate("document.body.innerText.slice(0, 1200)");
  check('claiming the second meal leaves the table empty', clClaim && afterAll.length === 0, { clClaim, drawerStillOpen, afterAll, claimBody });

  check('CN no external requests', cn.externalRequests.filter((u) => !u.startsWith('http://127.0.0.1')).length === 0, cn.externalRequests);
  check('wide CN no page errors', wide.exceptions.length === 0 && wide.consoleErrors.length === 0, { exceptions: wide.exceptions, errors: wide.consoleErrors });
  check('CL no page errors', cl.exceptions.length === 0 && cl.consoleErrors.length === 0, { exceptions: cl.exceptions, errors: cl.consoleErrors });

  report.finishedAt = new Date().toISOString();
  report.allPassed = Object.values(report.checks).every((c) => c.pass);
  fs.writeFileSync(OUT + '/report.json', JSON.stringify(report, null, 2));
  console.log(report.allPassed ? 'ROUND2 CLOCHE CHECKS PASSED' : 'ROUND2 CLOCHE CHECKS FAILED');
  process.exitCode = report.allPassed ? 0 : 1;
} catch (error) {
  console.error(error);
  report.errors.push(String(error && error.stack ? error.stack : error));
  fs.writeFileSync(OUT + '/report.json', JSON.stringify(report, null, 2));
  process.exitCode = 1;
} finally {
  if (cnTab) await closeTab(PORT, cnTab.id, cnTab.sess);
  if (clTab) await closeTab(PORT, clTab.id, clTab.sess);
  if (cn1280Tab) await closeTab(PORT, cn1280Tab.id, cn1280Tab.sess);
  await chrome.kill();
}
