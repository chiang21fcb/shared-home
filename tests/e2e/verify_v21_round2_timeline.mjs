import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openTab, closeTab, sleep } from './cdp.mjs';

const BASE = 'http://127.0.0.1:4180/shared-home';
const OUT = process.env.OUT_DIR || path.resolve(process.cwd(), 'work/diagnostics/v21/round2/timeline');
const PORT = 9375;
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

async function skipTutorial(page, label) {
  if (await page.evaluate("Boolean(document.querySelector('.tutorial-card'))")) {
    await page.clickByTextReal(label, { selector: '.tutorial-card button', exact: true });
    await page.waitForFunction("!document.querySelector('.tutorial-card')", 4000);
  }
}

async function clickMarked(page, finder) {
  await page.evaluate("document.querySelectorAll('[data-test-target]').forEach((el) => el.removeAttribute('data-test-target'))");
  const marked = await page.evaluate(finder);
  if (!marked) return false;
  return page.clickSelectorReal('[data-test-target=qa-target]');
}

const chrome = await launchChrome({ port: PORT, userDataDir: path.join(OUT, '_profile_' + Date.now()) });
let cnTab;
let clTab;
let wideTab;
try {
  cnTab = await openTab(PORT, 'about:blank', 'timeline-cn');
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
  await sleep(600);

  const injected = await cn.evaluate(
    "(async () => {" +
      " const db = await new Promise((resolve, reject) => {" +
      "   const req = indexedDB.open('casa-manana-v21-offline-db');" +
      "   req.onerror = () => reject(req.error); req.onsuccess = () => resolve(req.result);" +
      " });" +
      " const result = await new Promise((resolve, reject) => {" +
      "   const tx = db.transaction('rooms', 'readwrite');" +
      "   const store = tx.objectStore('rooms');" +
      "   const req = store.get('v21-primary');" +
      "   req.onerror = () => reject(req.error);" +
      "   req.onsuccess = () => {" +
      "     const snap = req.result;" +
      "     if (!snap) { reject(new Error('missing snapshot')); return; }" +
      "     const now = Date.now();" +
      "     const H = 3600000; const M = 60000;" +
      "     const roomId = snap.roomId || 'casa-manana-v21-offline-room';" +
      "     const mk = (seat, at, groupId, id, actionType, group, data, relatedFootprintId) => ({ id, roomId, seat, at, actionType, group, groupId, objectId: null, sourceEventId: null, relatedFootprintId: relatedFootprintId || null, data: data || {} });" +
      "     snap.footprints = (snap.footprints || []).filter((fp) => !String(fp.groupId || '').startsWith('fixture_'));" +
      "     snap.timelineStamps = (snap.timelineStamps || []).filter((st) => !String(st.cardKey || '').startsWith('fixture_'));" +
      "     const footprints = [];" +
      "     const outOfWindow = now - 50 * H;" +
      "     footprints.push(mk('cn', outOfWindow, 'fixture_cn_old', 'fixture_old_evt', 'write_note', 'note', {}));" +
      "     const leaveAt = now - 2 * H;" +
      "     footprints.push(mk('cn', leaveAt - 2 * M, 'fixture_cn_leave', 'fixture_leave_note', 'write_note', 'note', {}));" +
      "     footprints.push(mk('cn', leaveAt - M, 'fixture_cn_leave', 'fixture_leave_evt', 'leave_meal', 'meal', { recipeId: 'd01' }));" +
      "     footprints.push(mk('cn', leaveAt, 'fixture_cn_leave', 'fixture_leave_cook', 'cook_meal', 'kitchen', { recipeId: 'd01' }));" +
      "     footprints.push(mk('cl', now - 1.5 * H, 'fixture_cl_recv', 'fixture_recv_evt', 'receive_meal', 'meal', { recipeId: 'd01' }, 'fixture_leave_evt'));" +
      "     for (let i = 0; i < 5; i += 1) {" +
      "       footprints.push(mk('cn', now - 5 * H + i * 6 * M, 'fixture_cn_cl_' + i, 'fixture_cn_cl_evt_' + i, i === 0 ? 'water_herbs' : 'write_note', i === 0 ? 'care' : 'note', {}));" +
      "     }" +
      "     for (let i = 0; i < 4; i += 1) {" +
      "       footprints.push(mk('cl', now - 8 * H + i * 7 * M, 'fixture_cl_cl_' + i, 'fixture_cl_cl_evt_' + i, i === 0 ? 'collect_basket' : 'write_note', i === 0 ? 'basket' : 'note', {}));" +
      "     }" +
      "     footprints.push(mk('cn', now - 11 * H, 'fixture_cn_pass', 'fixture_cn_pass_evt', 'clean_dust', 'care', {}));" +
      "     footprints.push(mk('cl', now - 11 * H + 12 * M, 'fixture_cl_pass', 'fixture_cl_pass_evt', 'send_stamp', 'stamp', {}));" +
      "     snap.footprints.push(...footprints);" +
      "     snap.timelineStamps.push({ cardKey: 'fixture_cn_leave', recipient: 'cn', stampedBy: 'cl', stampId: 'stamp_sun', createdAt: now - H, updatedAt: now - H });" +
      "     snap.updatedAt = now;" +
      "     store.put(snap, 'v21-primary');" +
      "     resolve({ groups: footprints.length, now });" +
      "   };" +
      "   tx.onerror = () => reject(tx.error);" +
      " });" +
      " return result;" +
      "})()"
  );
  console.log('INJECTED', JSON.stringify(injected));
  await cn.reload(2300);
  await cn.waitFor('.top-ribbon', 15000);
  await sleep(800);
  await cn.send('Page.bringToFront');
  await sleep(300);

  const sceneEntry = await cn.evaluate(
    "({entry: Boolean(document.querySelector('[data-clock-timeline-entry=true]')), reply: Boolean(document.querySelector('.clock-trail-reply')), naming: Boolean(document.querySelector('.naming-backdrop')), tutorial: Boolean(document.querySelector('.tutorial-card'))})"
  );
  check('double-clock light band is present with a partner-reply dot', sceneEntry.entry && sceneEntry.reply, sceneEntry);
  const dailyReply = await cn.evaluate(
    "(() => { const item = Array.from(document.querySelectorAll('.daily-note-item')).find((el) => (el.textContent || '').includes('回了章')); return item ? item.textContent : null; })()"
  );
  check('today note promotes the latest partner reply', Boolean(dailyReply), dailyReply);
  await shot(cn, '01_before_timeline_390.png');

  const replyNote = await clickMarked(
    cn,
    "(() => { const item = Array.from(document.querySelectorAll('.daily-note-item')).find((el) => (el.textContent || '').includes('回了章')); if (!item) return false; item.setAttribute('data-test-target', 'qa-target'); return true; })()"
  );
  await cn.waitFor('.timeline-panel', 5000);
  await sleep(1000);
  const focusFromNote = await cn.evaluate(
    "(() => { const card = document.querySelector('.timeline-card.selected'); const r = card ? card.getBoundingClientRect() : null; const stamp = card ? card.querySelector('.timeline-stamp') : null; return {group: card ? card.getAttribute('data-group-id') : null, visible: Boolean(r && r.top < innerHeight && r.bottom > 0), stamped: Boolean(stamp)}; })()"
  );
  check('daily-note reply opens the 48h timeline on the latest partner-stamped card', replyNote && focusFromNote.group === 'fixture_cn_leave' && focusFromNote.stamped && focusFromNote.visible, focusFromNote);
  const summary = await cn.evaluate(
    "(() => { const card = document.querySelector('.timeline-card[data-group-id=fixture_cn_leave]'); const actions = Array.from(card ? card.querySelectorAll('.timeline-card-actions > span') : []).map((s) => s.textContent || ''); const expand = card ? card.querySelector('.timeline-expand-btn') : null; return {actions, expand: expand ? expand.textContent : null}; })()"
  );
  check('summary card puts leave_meal before cook_meal and hides the rest behind expand', summary.actions.length === 2 && summary.actions[0].includes('给 TA 留了') && summary.actions[1].includes('做了') && Boolean(summary.expand), summary);
  if (summary.expand) {
    await cn.clickSelectorReal('.timeline-card[data-group-id=fixture_cn_leave] .timeline-expand-btn');
    await sleep(350);
    const expanded = await cn.evaluate("(() => { const card = document.querySelector('.timeline-card[data-group-id=fixture_cn_leave]'); return Array.from(card ? card.querySelectorAll('.timeline-card-actions > span') : []).map((s) => s.textContent || ''); })()");
    check('expanded summary card reveals the lower-priority note', expanded.length === 3 && expanded.some((s) => s.includes('留了一张便利贴')), expanded);
  }
  await shot(cn, '02_daily_note_reply_focus_390.png');
  await closeDrawer(cn);

  // Clusters and pair labels via the normal mailbox timeline tab.
  await cn.clickByTextReal('错峰小记', { selector: '.dock-btn', exact: true });
  await cn.waitFor('.drawer-sheet', 4000);
  await cn.clickByTextReal('晨暮足迹', { selector: '.story-tab', exact: true });
  await cn.waitFor('.timeline-panel', 5000);
  await sleep(800);
  const pairInfo = await cn.evaluate(
    "(() => {" +
      " const labels = Array.from(document.querySelectorAll('.timeline-pair-label')).map((el) => ({text: el.textContent || '', rect: (() => { const r = el.getBoundingClientRect(); return {left: r.left, right: r.right, top: r.top, bottom: r.bottom}; })()}));" +
      " const content = document.querySelector('.timeline-content'); const cr = content ? content.getBoundingClientRect() : null;" +
      " return {labels, content: cr ? {left: cr.left, right: cr.right} : null, curved: Array.from(document.querySelectorAll('.timeline-pairs > g path')).filter((p) => String(p.getAttribute('d') || '').includes('C')).length};" +
    "})()"
  );
  const labelTexts = pairInfo.labels.map((l) => l.text);
  check('timeline draws curved same-frequency/source arcs', pairInfo.curved > 0, pairInfo.curved);
  check('timeline labels the meal source arc and passing pair', labelTexts.some((x) => x.includes('留饭 → 收下')) && labelTexts.some((x) => x.includes('擦肩 12 分钟')), labelTexts);
  check('pair labels stay inside the 48h track (not clipped at the right edge)', Boolean(pairInfo.content) && pairInfo.labels.every((l) => l.rect.left >= pairInfo.content.left - 1 && l.rect.right <= pairInfo.content.right + 1), pairInfo.labels.filter((l) => !pairInfo.content || l.rect.left < pairInfo.content.left - 1 || l.rect.right > pairInfo.content.right + 1));

  const clusterFound = await cn.evaluate("Boolean(document.querySelector('.timeline-cluster[data-group-ids*=fixture_cn_cl_]'))");
  check('dense fixture collapses into one five-group cluster', clusterFound);
  await cn.clickSelectorReal('.timeline-cluster[data-group-ids*="fixture_cn_cl_"]');
  await cn.waitFor('.timeline-cluster-panel', 4000);
  const clusterInfo = await cn.evaluate(
    "(() => { const items = Array.from(document.querySelectorAll('.timeline-cluster-item')); return {count: items.length, ids: items.map((i) => i.getAttribute('data-group-id'))}; })()"
  );
  check('opening the dense cluster lists its five individual groups', clusterInfo.count === 5 && clusterInfo.ids.includes('fixture_cn_cl_2'), clusterInfo);
  await shot(cn, '03a_dense_cluster_panel_390.png');
  await cn.clickSelectorReal('.timeline-cluster-item[data-group-id=fixture_cn_cl_2]');
  await sleep(700);
  const selectedDense = await cn.evaluate(
    "(() => { const card = document.querySelector('.timeline-card.selected'); const r = card ? card.getBoundingClientRect() : null; return {group: card ? card.getAttribute('data-group-id') : null, visible: Boolean(r && r.top < innerHeight && r.bottom > 0), panelOpen: Boolean(document.querySelector('.timeline-cluster-panel'))}; })()"
  );
  check('real cluster item click selects and reveals that footprint card', selectedDense.group === 'fixture_cn_cl_2' && selectedDense.visible && !selectedDense.panelOpen, selectedDense);
  const outOfWindow = await cn.evaluate("Boolean(document.querySelector('.timeline-card[data-group-id=fixture_cn_old]')) || Array.from(document.querySelectorAll('.timeline-cluster')).some((el) => (el.getAttribute('data-group-ids') || '').includes('fixture_cn_old'))");
  check('footprints older than 48h are excluded from the timeline', !outOfWindow);
  await shot(cn, '03_dense_cluster_selected_390.png');
  await closeDrawer(cn);

  // The fine light band itself must open the reply-focused timeline too.
  await cn.clickSelectorReal('[data-clock-timeline-entry=true]');
  await cn.waitFor('.timeline-panel', 5000);
  await sleep(800);
  const focusFromBand = await cn.evaluate(
    "(() => { const card = document.querySelector('.timeline-card.selected'); const tab = document.querySelector('.story-tab.active'); return {group: card ? card.getAttribute('data-group-id') : null, tab: tab ? tab.textContent : '', stamped: Boolean(card && card.querySelector('.timeline-stamp'))}; })()"
  );
  check('double-clock light band opens the same partner-reply focus', focusFromBand.group === 'fixture_cn_leave' && focusFromBand.stamped, focusFromBand);
  await shot(cn, '04_clock_band_reply_focus_390.png');
  await closeDrawer(cn);

  // 360px Spanish timeline, long labels and the right edge.
  clTab = await openTab(PORT, 'about:blank', 'timeline-cl');
  const cl = clTab.sess;
  await cl.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await cl.setViewport(360, 800, 2, true);
  await cl.navigate(BASE + '/?seat=cl', 2300);
  await cl.waitFor('.top-ribbon', 15000);
  await skipTutorial(cl, 'Mirar por mi cuenta');
  await cl.send('Page.bringToFront');
  await sleep(1200);
  await cl.clickByTextReal('Diario', { selector: '.dock-btn', exact: true });
  await cl.waitFor('.drawer-sheet', 4000);
  await cl.clickByTextReal('Huellas del amanecer', { selector: '.story-tab', exact: true });
  await cl.waitFor('.timeline-panel', 5000);
  await sleep(900);
  const clPairs = await cl.evaluate(
    "(() => {" +
      " const labels = Array.from(document.querySelectorAll('.timeline-pair-label')).map((el) => ({text: el.textContent || '', rect: (() => { const r = el.getBoundingClientRect(); return {left: r.left, right: r.right}; })()}));" +
      " const content = document.querySelector('.timeline-content'); const cr = content ? content.getBoundingClientRect() : null;" +
      " const scroll = document.querySelector('.timeline-scroll'); const sr = scroll ? scroll.getBoundingClientRect() : null;" +
      " return {labels, contentLeft: cr ? cr.left : null, contentRight: cr ? cr.right : null, scroll: sr ? {left: sr.left, right: sr.right, scrollLeft: scroll.scrollLeft} : null, overflow: document.documentElement.scrollWidth - window.innerWidth};" +
    "})()"
  );
  check('360px Spanish timeline has no page overflow', clPairs.overflow <= 1, clPairs.overflow);
  check('Spanish meal label and passing label fit inside the track', clPairs.labels.some((l) => l.text.includes('Comida dejada → recibida')) && clPairs.labels.some((l) => l.text.includes('Cruce de 12 min')) && clPairs.labels.every((l) => l.rect.left >= (clPairs.contentLeft ?? 0) - 1 && l.rect.right <= (clPairs.contentRight ?? 0) + 1), clPairs.labels.filter((l) => l.rect.left < (clPairs.contentLeft ?? 0) - 1 || l.rect.right > (clPairs.contentRight ?? 0) + 1));
  const mealLabel = clPairs.labels.find((l) => l.text.includes('Comida dejada → recibida'));
  check('the right-edge Spanish pair label is not clipped by the wide 48h track', Boolean(mealLabel && clPairs.contentRight && mealLabel.rect.right <= clPairs.contentRight + 1), {mealLabel, contentRight: clPairs.contentRight});
  await shot(cl, '05_timeline_cl_360.png');
  await closeDrawer(cl);

  // 1280 full-width timeline for the wide-screen legibility check.
  wideTab = await openTab(PORT, 'about:blank', 'timeline-wide');
  const wide = wideTab.sess;
  await wide.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await wide.setViewport(1280, 720, 1, false);
  await wide.navigate(BASE + '/?seat=cn', 2400);
  await wide.waitFor('.top-ribbon', 15000);
  await wide.send('Page.bringToFront');
  await sleep(4000);
  const wideEntry = await wide.evaluate("({entry: Boolean(document.querySelector('[data-clock-timeline-entry=true]')), reply: Boolean(document.querySelector('.clock-trail-reply'))})");
  check('1280 room still shows the reply-tinted light band', wideEntry.entry && wideEntry.reply, wideEntry);
  await shot(wide, '06a_clock_band_reply_room_1280.png');
  await wide.clickSelectorReal('[data-clock-timeline-entry=true]');
  await wide.waitFor('.timeline-panel', 5000);
  await sleep(700);
  const wideFocus = await wide.evaluate("document.querySelector('.timeline-card.selected')?.getAttribute('data-group-id') || null");
  check('1280 clock-band entry also focuses the latest reply', wideFocus === 'fixture_cn_leave', wideFocus);
  await shot(wide, '06_timeline_reply_focus_1280.png');
  await closeDrawer(wide);

  for (const [label, s] of [['CN', cn], ['CL', cl], ['wide', wide]]) {
    check(label + ' timeline no page errors', s.exceptions.length === 0 && s.consoleErrors.length === 0, {exceptions: s.exceptions, errors: s.consoleErrors});
  }
  check('CN timeline no external requests', cn.externalRequests.filter((u) => !u.startsWith('http://127.0.0.1')).length === 0, cn.externalRequests);

  report.finishedAt = new Date().toISOString();
  report.allPassed = Object.values(report.checks).every((c) => c.pass);
  fs.writeFileSync(OUT + '/report.json', JSON.stringify(report, null, 2));
  console.log(report.allPassed ? 'ROUND2 TIMELINE CHECKS PASSED' : 'ROUND2 TIMELINE CHECKS FAILED');
  process.exitCode = report.allPassed ? 0 : 1;
} catch (error) {
  console.error(error);
  report.errors.push(String(error && error.stack ? error.stack : error));
  fs.writeFileSync(OUT + '/report.json', JSON.stringify(report, null, 2));
  process.exitCode = 1;
} finally {
  if (cnTab) await closeTab(PORT, cnTab.id, cnTab.sess);
  if (clTab) await closeTab(PORT, clTab.id, clTab.sess);
  if (wideTab) await closeTab(PORT, wideTab.id, wideTab.sess);
  await chrome.kill();
}
