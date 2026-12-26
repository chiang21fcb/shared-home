import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openTab, closeTab, sleep } from './cdp.mjs';

const DEV_BASE = process.env.DEV_BASE_URL || 'http://127.0.0.1:5190/shared-home';
const OUT_DIR = process.env.OUT_DIR || path.resolve(process.cwd(), 'work/diagnostics/v221/arch-window');
const PORT = Number(process.env.CDP_PORT || 9405);
fs.mkdirSync(OUT_DIR, { recursive: true });
const profile = path.join(OUT_DIR, `_profile_${Date.now()}`);

async function dismissOverlays(page) {
  for (let i = 0; i < 3; i += 1) {
    if (await page.evaluate("Boolean(document.querySelector('.naming-backdrop'))")) {
      await page.evaluate(`Array.from(document.querySelectorAll('.naming-backdrop button')).find((x) => /稍后|Después/.test(x.textContent || ''))?.click()`);
      await sleep(250);
    }
    if (await page.evaluate("Boolean(document.querySelector('.tutorial-card'))")) {
      await page.evaluate(`Array.from(document.querySelectorAll('.tutorial-card button')).find((x) => /先自己逛逛|Mirar por mi cuenta/.test(x.textContent || ''))?.click()`);
      await sleep(250);
    }
  }
}

async function checkWindows(page, modeLabel) {
  const info = await page.evaluate(`(() => {
    const imgs = Array.from(document.querySelectorAll('svg image'));
    const clips = Array.from(document.querySelectorAll('#arch-window-glass-clip path')).map((p) => p.getAttribute('d'));
    const bgHrefs = imgs.map((im) => ({
      clip: im.parentElement?.getAttribute('clip-path') || im.parentElement?.getAttribute('mask') || im.parentElement?.id || '',
      href: im.getAttribute('href') || im.getAttribute('xlink:href') || '',
    }));
    const big = bgHrefs.find((x) => !x.clip || /big-window|living|mask/i.test(x.clip))?.href || '';
    const arch = bgHrefs.find((x) => /arch-window/i.test(x.clip))?.href || '';
    const door = bgHrefs.find((x) => /backdoor|door/i.test(x.clip))?.href || '';
    return { mode: ${JSON.stringify(modeLabel)}, paneCount: clips.length, bgHrefs, big, arch, door, allMatch: Boolean(big && arch && door) && arch === big && door === big };
  })()`);
  console.log('WINDOW_CHECK', JSON.stringify(info));
  return info;
}

const chrome = await launchChrome({ port: PORT, userDataDir: profile });
let tab;
try {
  tab = await openTab(PORT, 'about:blank', 'arch-window-check');
  const s = tab.sess;
  await s.setBlockedUrls(['https://*', 'wss://*', 'ws://*']);
  await s.setViewport(1280, 720, 1, false);
  await s.navigate(`${DEV_BASE}/?seat=cn`, 2600);
  await s.waitFor('.top-ribbon', 15000);
  await dismissOverlays(s);
  await sleep(400);

  // Day preset (12:00 Shanghai / 01:00 Santiago — previously mismatched!)
  await s.clickByTextReal('DEV 时差调试台', { selector: 'button' });
  await sleep(250);
  await s.clickByTextReal('场景天色', { selector: 'button' });
  await sleep(200);
  await s.evaluate(`Array.from(document.querySelectorAll('.dev-btn')).find((x) => /中国正午/.test(x.textContent || ''))?.click()`);
  await sleep(500);
  await s.evaluate(`Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === '收起' && b.closest('[style*="z-index: 140"]'))?.click()`);
  await sleep(500);
  const day = await checkWindows(s, 'day_cn12_cl01');
  await s.screenshot(path.join(OUT_DIR, '01_arch_window_day_1280.png'));

  // Night preset (23:30 Shanghai / 12:30 Santiago — previously mismatched!)
  await s.clickByTextReal('DEV 时差调试台', { selector: 'button' });
  await sleep(250);
  await s.clickByTextReal('场景天色', { selector: 'button' });
  await sleep(200);
  await s.evaluate(`Array.from(document.querySelectorAll('.dev-btn')).find((x) => /中国深夜/.test(x.textContent || ''))?.click()`);
  await sleep(500);
  await s.evaluate(`Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === '收起' && b.closest('[style*="z-index: 140"]'))?.click()`);
  await sleep(500);
  const night = await checkWindows(s, 'night_cn2330_cl1230');
  await s.screenshot(path.join(OUT_DIR, '02_arch_window_night_1280.png'));

  const ok = day.allMatch && night.allMatch && day.paneCount === 6 && night.paneCount === 6 && s.consoleErrors.length === 0 && s.exceptions.length === 0;
  console.log(ok ? 'ARCH WINDOW CHECK PASSED' : 'ARCH WINDOW CHECK FAILED', { errors: s.consoleErrors, exceptions: s.exceptions });
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify({ day, night, ok, consoleErrors: s.consoleErrors, exceptions: s.exceptions }, null, 2));
  process.exitCode = ok ? 0 : 1;
} finally {
  if (tab) await closeTab(PORT, tab.id, tab.sess);
  await chrome.kill();
}
