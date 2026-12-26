import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openTab, closeTab, sleep } from './cdp.mjs';

const BASE = process.env.DEV_BASE_URL || 'http://127.0.0.1:5180/shared-home';
const OUT_DIR = process.env.OUT_DIR || path.resolve(process.cwd(), 'work/diagnostics/v21/matrix');
const PORT = 9352;
fs.mkdirSync(OUT_DIR, { recursive: true });
const profile = path.join(OUT_DIR, `_profile_${Date.now()}`);
const report = { checks: {}, screenshots: [], errors: [], automaticRange: '全部 432 组 DOM 数量 / 图片加载 / 外联与异常', manualSpotCheck: [] };
const check = (name, pass, extra) => {
  report.checks[name] = { pass: Boolean(pass), ...(extra !== undefined ? { extra } : {}) };
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''}`);
  if (!pass) report.errors.push(name);
};

const chrome = await launchChrome({ port: PORT, userDataDir: profile });
let tab;
try {
  tab = await openTab(PORT, 'about:blank', 'matrix');
  const s = tab.sess;
  await s.setBlockedUrls(['https://*', 'wss://*']);
  await s.setViewport(1440, 1000, 1, false);
  await s.navigate(`${BASE}/?dev=pet-matrix`, 1800);
  await s.waitFor('.dev-matrix-cell', 10000);
  await s.waitForFunction(
    'Array.from(document.images).every((img) => img.complete)',
    15000
  );
  await sleep(500);

  const summary = await s.evaluate(`(() => {
    const cells = Array.from(document.querySelectorAll('.dev-matrix-cell'));
    const imgs = Array.from(document.images);
    const bad = imgs.filter((img) => !img.complete || img.naturalWidth === 0).map((img) => img.src);
    const broken = cells.filter((c) => {
      const stage = c.querySelector('.dev-matrix-stage');
      if (!stage) return true;
      const cr = c.getBoundingClientRect();
      const sr = stage.getBoundingClientRect();
      return sr.left < cr.left - 1 || sr.right > cr.right + 1 || sr.top < cr.top - 1 || sr.bottom > cr.bottom + 1;
    }).length;
    return {
      cells: cells.length,
      pets: new Set(cells.map((c) => c.dataset.matrixPet)).size,
      poses: new Set(cells.map((c) => c.dataset.matrixPose)).size,
      accessories: new Set(cells.map((c) => c.dataset.matrixAccessory)).size,
      mirror: new Set(cells.map((c) => c.dataset.matrixMirror)).size,
      imageCount: imgs.length,
      badImages: bad,
      overflowingCells: broken,
    };
  })()`);
  check('matrix has exactly 432 cells', summary.cells === 432, summary);
  check('matrix covers 12 pets x 3 poses x 6 accessories x 2 mirror', summary.pets === 12 && summary.poses === 3 && summary.accessories === 6 && summary.mirror === 2, summary);
  check('all matrix images loaded', summary.badImages.length === 0, summary.badImages);
  check('no matrix cell overflow', summary.overflowingCells === 0, summary.overflowingCells);
  await s.screenshot(path.join(OUT_DIR, 'matrix_overview_1440.png'));
  report.screenshots.push(path.join(OUT_DIR, 'matrix_overview_1440.png'));

  async function showFilter(label, fnBody) {
    await s.evaluate(`(() => {
      window.scrollTo(0, 0);
      const cells = Array.from(document.querySelectorAll('.dev-matrix-cell'));
      for (const c of cells) {
        const pet = c.dataset.matrixPet;
        const pose = c.dataset.matrixPose;
        const accessory = c.dataset.matrixAccessory;
        const mirror = c.dataset.matrixMirror;
        const show = (() => { ${fnBody} })();
        c.style.display = show ? '' : 'none';
      }
      return true;
    })()`);
    await sleep(300);
    const file = path.join(OUT_DIR, label + '.png');
    await s.screenshot(file);
    report.screenshots.push(file);
    const visible = await s.evaluate('Array.from(document.querySelectorAll(".dev-matrix-cell")).filter((c) => c.style.display !== "none").length');
    check(`sample ${label} visible`, visible > 0, visible);
  }

  await showFilter('sample_glasses_all12_idle', "return pose === 'idle' && accessory === 'acc_sunglasses' && mirror === '0';");
  report.manualSpotCheck.push('12 pets idle + sunglasses (normal)');
  await showFilter('sample_strawhat_all12_idle', "return pose === 'idle' && accessory === 'acc_straw_hat' && mirror === '0';");
  report.manualSpotCheck.push('12 pets idle + straw hat (normal)');
  await showFilter('sample_mixed', `
    return (
      (pet === 'g01' && pose === 'idle' && accessory === 'acc_sunglasses' && mirror === '0') ||
      (pet === 'g01' && pose === 'sleep' && accessory === 'acc_sunglasses' && mirror === '0') ||
      (pet === 'g01' && pose === 'sleep' && accessory === 'acc_matcha_scarf' && mirror === '0') ||
      (pet === 'g02' && pose === 'idle' && (accessory === 'acc_red_bow' || accessory === 'acc_matcha_scarf') && mirror === '0') ||
      (pet === 'g02' && pose === 'sleep' && (accessory === 'acc_red_bow' || accessory === 'acc_matcha_scarf') && mirror === '0') ||
      (pet === 'g05' && pose === 'sleep' && accessory === 'acc_chef_hat' && mirror === '0') ||
      (pet === 'c01' && pose === 'idle' && accessory === 'acc_straw_hat' && mirror === '0') ||
      (pet === 'c06' && pose === 'happy' && accessory === 'acc_star_beret' && mirror === '0') ||
      (pet === 'g01' && pose === 'idle' && accessory === 'acc_matcha_scarf' && mirror === '1')
    );`);
  report.manualSpotCheck.push('g01 idle/sleep sunglasses, g01 sleep scarf, g02 idle/sleep bow+split scarf no-collar, g05 sleep chef hat, c01 straw hat, c06 happy beret, g01 mirrored split scarf');
  await showFilter('sample_glasses_all12_mirror', "return pose === 'idle' && accessory === 'acc_sunglasses' && mirror === '1';");
  report.manualSpotCheck.push('12 pets idle + sunglasses (mirrored)');

  check('matrix page has no external requests', s.externalRequests.length === 0, s.externalRequests);
  check('matrix page has no console errors', s.consoleErrors.length === 0, s.consoleErrors);
  check('matrix page has no exceptions', s.exceptions.length === 0, s.exceptions);
  report.finishedAt = new Date().toISOString();
  report.allPassed = Object.values(report.checks).every((c) => c.pass);
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  console.log(report.allPassed ? 'MATRIX CHECKS PASSED' : 'MATRIX CHECKS FAILED');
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
