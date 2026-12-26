import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openTab, closeTab, sleep } from './cdp.mjs';

const BASE = 'http://127.0.0.1:5180/shared-home/?dev=cloche-matrix';
const OUT = process.env.OUT_DIR || path.resolve(process.cwd(), 'work/diagnostics/v21/round2/cloche');
const PORT = 9373;
fs.mkdirSync(OUT, { recursive: true });
const report = { checks: {}, screenshots: [], errors: [] };

function check(name, pass, extra) {
  report.checks[name] = { pass: Boolean(pass), extra };
  console.log((pass ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!pass) report.errors.push(name);
}

const chrome = await launchChrome({ port: PORT, userDataDir: path.join(OUT, '_matrix_profile_' + Date.now()) });
let tab;
try {
  tab = await openTab(PORT, 'about:blank', 'cloche-matrix');
  const page = tab.sess;
  await page.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await page.setViewport(1280, 720, 1, false);
  await page.navigate(BASE, 1500);
  await page.waitFor('.dev-matrix-cell', 15000);
  await page.waitForFunction("Array.from(document.querySelectorAll('.dev-matrix-cell img[data-cloche-layer=dish]')).length === 20 && Array.from(document.querySelectorAll('.dev-matrix-cell img[data-cloche-layer=dish]')).every((img) => img.complete && img.naturalWidth > 0)", 8000);
  await sleep(500);

  const rows = await page.evaluate(
    "(async () => {" +
      " const cells = Array.from(document.querySelectorAll('.dev-matrix-cell'));" +
      " const out = [];" +
      " for (const cell of cells) {" +
      "   const id = cell.getAttribute('data-cloche-matrix');" +
      "   const visual = cell.querySelector('.meal-cloche-visual');" +
      "   const dish = cell.querySelector('[data-cloche-layer=dish]');" +
      "   const glass = cell.querySelector('[data-cloche-layer=glass]');" +
      "   const base = cell.querySelector('[data-cloche-layer=base]');" +
      "   const card = cell.querySelector('[data-cloche-layer=card]');" +
      "   const label = (cell.querySelector('.dev-matrix-label')?.textContent || '');" +
      "   if (!visual || !dish || !glass || !base || !card) { out.push({id, missing: true}); continue; }" +
      "   const dishId = visual.getAttribute('data-dish-id');" +
      "   const assetId = visual.getAttribute('data-dish-asset');" +
      "   const src = dish.getAttribute('src') || '';" +
      "   const complete = dish.complete && dish.naturalWidth > 0;" +
      "   let alpha = null;" +
      "   if (complete) {" +
      "     const canvas = document.createElement('canvas');" +
      "     canvas.width = dish.naturalWidth; canvas.height = dish.naturalHeight;" +
      "     const ctx = canvas.getContext('2d');" +
      "     ctx.drawImage(dish, 0, 0);" +
      "     const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;" +
      "     let minX = canvas.width, minY = canvas.height, maxX = -1, maxY = -1;" +
      "     for (let y = 0; y < canvas.height; y += 1) {" +
      "       for (let x = 0; x < canvas.width; x += 1) {" +
      "         if (data[(y * canvas.width + x) * 4 + 3] > 16) {" +
      "           if (x < minX) minX = x; if (x > maxX) maxX = x;" +
      "           if (y < minY) minY = y; if (y > maxY) maxY = y;" +
      "         }" +
      "       }" +
      "     }" +
      "     if (maxX >= 0) alpha = {minX, minY, maxX, maxY};" +
      "   }" +
      "   const gr = glass.getBoundingClientRect();" +
      "   const dr = dish.getBoundingClientRect();" +
      "   const br = base.getBoundingClientRect();" +
      "   let visibleCenter = null;" +
      "   let visibleBounds = null;" +
      "   if (alpha) {" +
      "     const w = dish.naturalWidth, h = dish.naturalHeight;" +
      "     visibleCenter = {x: dr.x + ((alpha.minX + alpha.maxX) / 2 / w) * dr.width, y: dr.y + ((alpha.minY + alpha.maxY) / 2 / h) * dr.height};" +
      "     visibleBounds = {left: dr.x + (alpha.minX / w) * dr.width, right: dr.x + ((alpha.maxX + 1) / w) * dr.width, top: dr.y + (alpha.minY / h) * dr.height, bottom: dr.y + ((alpha.maxY + 1) / h) * dr.height};" +
      "   }" +
      "   out.push({" +
      "     id, dishId, assetId, label, complete, src," +
      "     cardSrc: card.getAttribute('src'), baseSrc: base.getAttribute('src'), glassSrc: glass.getAttribute('src')," +
      "     glassRect: {x: gr.x, y: gr.y, w: gr.width, h: gr.height}, baseRect: {x: br.x, y: br.y, w: br.width, h: br.height}," +
      "     visibleCenter, visibleBounds," +
      "     insideGlass: visibleCenter ? visibleCenter.x >= gr.x && visibleCenter.x <= gr.x + gr.width && visibleCenter.y >= gr.y && visibleCenter.y <= gr.y + gr.height : false," +
      "     boundsInsideGlass: visibleBounds ? visibleBounds.left >= gr.x - 0.5 && visibleBounds.right <= gr.x + gr.width + 0.5 && visibleBounds.top >= gr.y - 0.5 && visibleBounds.bottom <= gr.y + gr.height + 0.5 : false," +
      "   });" +
      " }" +
      " return out;" +
      "})()"
  );

  check('DEV matrix renders exactly 20 dishes', rows.length === 20, rows.length);
  const ids = rows.map((r) => r.id).sort();
  check('matrix covers D01 through D20 without duplicates', JSON.stringify(ids) === JSON.stringify(Array.from({ length: 20 }, (_, i) => 'd' + String(i + 1).padStart(2, '0'))), ids);
  check('all 20 dish images are loaded', rows.every((r) => r.complete), rows.filter((r) => !r.complete).map((r) => r.id));
  check('each visual has base, dish, glass and card layers', rows.every((r) => r.cardSrc && r.baseSrc && r.glassSrc && r.visibleCenter), rows.filter((r) => !(r.cardSrc && r.baseSrc && r.glassSrc && r.visibleCenter)).map((r) => r.id));
  check('dish metadata and image src preserve the shared recipe/asset id', rows.every((r) => r.id === r.dishId && r.assetId && r.src.includes(r.assetId) && r.label.includes(r.assetId)), rows.filter((r) => !(r.id === r.dishId && r.assetId && r.src.includes(r.assetId) && r.label.includes(r.assetId))).map((r) => ({id:r.id,dishId:r.dishId,assetId:r.assetId})));
  check('all 20 visible alpha centres are inside the cloche glass', rows.every((r) => r.insideGlass), rows.filter((r) => !r.insideGlass).map((r) => ({id:r.id, visibleCenter:r.visibleCenter, glassRect:r.glassRect})));
  check('all 20 visible alpha bounds stay inside the cloche glass', rows.every((r) => r.boundsInsideGlass), rows.filter((r) => !r.boundsInsideGlass).map((r) => ({id:r.id, visibleBounds:r.visibleBounds, glassRect:r.glassRect})));
  check('all 20 dish cards keep their real card layer', rows.every((r) => r.cardSrc.includes('obj_meal_cloche_card') && r.baseSrc.includes('obj_meal_cloche_base') && r.glassSrc.includes('obj_meal_cloche_glass')), rows.filter((r) => !(r.cardSrc.includes('obj_meal_cloche_card') && r.baseSrc.includes('obj_meal_cloche_base') && r.glassSrc.includes('obj_meal_cloche_glass'))).map((r) => r.id));
  check('matrix exposes visible dish IDs and geometry', await page.evaluate("document.querySelectorAll('.meal-cloche-visual[data-dish-id]').length === 20 && document.querySelectorAll('[data-cloche-layer=glass]').length === 20"));
  await page.screenshot(OUT + '/07_cloche_matrix_20_dishes.png');
  report.screenshots.push(OUT + '/07_cloche_matrix_20_dishes.png');
  check('matrix no page errors', page.exceptions.length === 0 && page.consoleErrors.length === 0, {exceptions: page.exceptions, errors: page.consoleErrors});
  check('matrix no external requests', page.externalRequests.filter((u) => !u.startsWith('http://127.0.0.1')).length === 0, page.externalRequests);

  report.finishedAt = new Date().toISOString();
  report.allPassed = Object.values(report.checks).every((c) => c.pass);
  fs.writeFileSync(OUT + '/matrix-report.json', JSON.stringify(report, null, 2));
  console.log(report.allPassed ? 'ROUND2 CLOCHE MATRIX CHECKS PASSED' : 'ROUND2 CLOCHE MATRIX CHECKS FAILED');
  process.exitCode = report.allPassed ? 0 : 1;
} catch (error) {
  console.error(error);
  report.errors.push(String(error && error.stack ? error.stack : error));
  fs.writeFileSync(OUT + '/matrix-report.json', JSON.stringify(report, null, 2));
  process.exitCode = 1;
} finally {
  if (tab) await closeTab(PORT, tab.id, tab.sess);
  await chrome.kill();
}
