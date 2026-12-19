/**
 * Real Chromium CDP E2E & Multi-Viewport Visual Verification Script
 * Runs with Node 22+/24+ (native fetch + WebSocket) driving Playwright Chromium.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME_PATH =
  process.env.CHROME_PATH ||
  'C:\\Users\\蒋宇翔\\AppData\\Local\\ms-playwright\\chromium-1248\\chrome-win64\\chrome.exe';
const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:5173';
const OUT_DIR =
  process.env.OUT_DIR || 'C:\\Users\\蒋宇翔\\Desktop\\m\\test\\work\\diagnostics\\e2e';
const PORT = Number(process.env.CDP_PORT || 9231);

fs.mkdirSync(OUT_DIR, { recursive: true });

const userDataDir = path.join(OUT_DIR, `_profile_${Date.now()}`);
fs.mkdirSync(userDataDir, { recursive: true });

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

class CDPSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
    this.consoleErrors = [];
    this.exceptions = [];
    this.failedRequests = [];
    this.badHttpResponses = [];
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', (err) => reject(err));
      ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(String(ev.data));
        if (msg.id) {
          const entry = this.pending.get(msg.id);
          if (entry) {
            this.pending.delete(msg.id);
            if (msg.error) entry.reject(new Error(`${msg.error.message} (${msg.error.code})`));
            else entry.resolve(msg.result);
          }
        } else if (msg.method) {
          this.onEvent(msg.method, msg.params);
        }
      });
    });
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Network.enable');
    await this.send('Log.enable');
  }

  onEvent(method, params) {
    if (method === 'Runtime.exceptionThrown') {
      const desc =
        params?.exceptionDetails?.exception?.description ||
        params?.exceptionDetails?.text ||
        JSON.stringify(params);
      this.exceptions.push(desc);
    } else if (method === 'Runtime.consoleAPICalled') {
      if (params.type === 'error') {
        const text = (params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        this.consoleErrors.push(text);
      }
    } else if (method === 'Network.loadingFailed') {
      if (!params.canceled) {
        this.failedRequests.push(`${params.errorText} (${params.type})`);
      }
    } else if (method === 'Network.responseReceived') {
      const status = params?.response?.status ?? 200;
      const url = params?.response?.url ?? '';
      if (status >= 400 && !url.includes('favicon.ico')) {
        this.badHttpResponses.push(`${status} ${url}`);
      }
    }
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async setViewport(width, height, deviceScaleFactor = 1, mobile = false) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor,
      mobile,
    });
  }

  async goto(url, waitMs = 1500) {
    await this.send('Page.navigate', { url });
    await sleep(waitMs);
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval failed'
      );
    }
    return res.result?.value;
  }

  async waitForSelector(selector, timeoutMs = 10000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const found = await this.eval(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
      if (found) return true;
      await sleep(150);
    }
    return false;
  }

  async clickSelector(selector) {
    const ok = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    await sleep(300);
    return ok;
  }

  async clickButtonByText(substr) {
    const ok = await this.eval(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const target = btns.find((b) => (b.textContent || '').includes(${JSON.stringify(substr)}));
      if (!target) return false;
      target.click();
      return true;
    })()`);
    if (!ok) console.warn('[WARN] Button not found:', substr);
    await sleep(300);
    return ok;
  }

  async screenshot(filename) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    const outPath = path.join(OUT_DIR, filename);
    fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
    return outPath;
  }

  async close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

async function waitForCdp(port, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) return await r.json();
    } catch {
      // retry
    }
    await sleep(250);
  }
  throw new Error('CDP did not become ready');
}

async function openNewTab(port, url = 'about:blank') {
  const r = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, {
    method: 'PUT',
  });
  const info = await r.json();
  const sess = new CDPSession(info.webSocketDebuggerUrl);
  await sess.connect();
  return { id: info.id, sess };
}

async function closeTab(port, id, sess) {
  await sess.close();
  try {
    await fetch(`http://127.0.0.1:${port}/json/close/${id}`);
  } catch {
    // ignore
  }
}

async function run() {
  const chrome = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  const report = {
    viewports: [],
    interactions: {},
    twoTabSync: {},
    consoleErrors: [],
    exceptions: [],
    badHttpResponses: [],
    failedRequests: [],
    screenshots: [],
  };

  try {
    const version = await waitForCdp(PORT);
    console.log('Connected to Chromium:', version.Browser);

    // 1. Fresh Onboarding verification
    const tOnboard = await openNewTab(PORT);
    await tOnboard.sess.setViewport(1440, 900, 1, false);
    await tOnboard.sess.goto(`${BASE_URL}/`, 1200);
    const hasOnboarding = await tOnboard.sess.waitForSelector('.onboarding-card', 8000);
    report.interactions.onboardingRendered = hasOnboarding;
    if (!hasOnboarding) {
      const bodyText = await tOnboard.sess.eval('document.body.innerText');
      console.error('Onboarding NOT rendered! Body text:', bodyText);
      console.error('Exceptions:', tOnboard.sess.exceptions);
      console.error('Console errors:', tOnboard.sess.consoleErrors);
    }
    await tOnboard.sess.screenshot('01_onboarding_1440.png');
    report.screenshots.push('01_onboarding_1440.png');

    // Click China seat AND click "推门回家" confirm CTA to enter room
    await tOnboard.sess.clickButtonByText('我在中国');
    await tOnboard.sess.clickButtonByText('推门回家');
    const hasRoom = await tOnboard.sess.waitForSelector('.scene-viewport', 8000);
    report.interactions.enteredRoomFromOnboarding = hasRoom;
    await sleep(1000);

    // Check all loaded images on main room
    const imgAudit = await tOnboard.sess.eval(`(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      return {
        total: imgs.length,
        broken: imgs.filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.src),
      };
    })()`);
    report.interactions.initialRoomImageAudit = imgAudit;
    await tOnboard.sess.screenshot('02_room_cn_initial_1440.png');
    report.screenshots.push('02_room_cn_initial_1440.png');

    // 2. Open DEV Timezone Panel & verify Day, Night, Sunset, Seasons, Both-Online
    await tOnboard.sess.clickButtonByText('DEV 时差调试台');
    await sleep(400);
    await tOnboard.sess.clickButtonByText('场景天色');
    await sleep(250);
    // CN Noon (Daylight)
    await tOnboard.sess.clickButtonByText('中国正午');
    await sleep(600);
    await tOnboard.sess.clickButtonByText('收起');
    await sleep(400);
    await tOnboard.sess.screenshot('03_scene_day_1440.png');
    report.screenshots.push('03_scene_day_1440.png');

    // CN Night (Warm indoor lamp + starry big window + CL daytime arched window)
    await tOnboard.sess.clickButtonByText('DEV 时差调试台');
    await sleep(300);
    await tOnboard.sess.clickButtonByText('场景天色');
    await tOnboard.sess.clickButtonByText('中国深夜');
    await sleep(600);
    await tOnboard.sess.clickButtonByText('收起');
    await sleep(400);
    await tOnboard.sess.screenshot('04_scene_night_1440.png');
    report.screenshots.push('04_scene_night_1440.png');

    // Sunset Convergence Glow
    await tOnboard.sess.clickButtonByText('DEV 时差调试台');
    await sleep(300);
    await tOnboard.sess.clickButtonByText('场景天色');
    await tOnboard.sess.clickButtonByText('强制霞光交汇');
    await sleep(600);
    await tOnboard.sess.clickButtonByText('收起');
    await sleep(400);
    await tOnboard.sess.screenshot('05_scene_sunset_1440.png');
    report.screenshots.push('05_scene_sunset_1440.png');

    // Reset natural sky & set CN Day + Winter x Summer + Unlock all pets & trinkets + cloche + relay + both online
    await tOnboard.sess.clickButtonByText('DEV 时差调试台');
    await sleep(300);
    await tOnboard.sess.clickButtonByText('场景天色');
    await tOnboard.sess.clickButtonByText('恢复自然天色');
    await tOnboard.sess.clickButtonByText('中国正午');
    await tOnboard.sess.clickButtonByText('中冬 × 智夏');
    await tOnboard.sess.clickButtonByText('模拟两人同时在线');
    await tOnboard.sess.clickButtonByText('玩法/图鉴');
    await tOnboard.sess.clickButtonByText('解锁全部 12 宠物');
    await tOnboard.sess.clickButtonByText('获得全部里程碑信物');
    await tOnboard.sess.clickButtonByText('全食材 +5');
    await tOnboard.sess.clickButtonByText('模拟对方留饭');
    await tOnboard.sess.clickButtonByText('对方启动 D17 接力锅');
    await tOnboard.sess.clickButtonByText('生成对方冰箱留言');
    await sleep(600);
    await tOnboard.sess.clickButtonByText('收起');
    await sleep(500);
    await tOnboard.sess.screenshot('06_scene_full_props_winter_summer_1440.png');
    report.screenshots.push('06_scene_full_props_winter_summer_1440.png');

    // Test Summer x Winter + Night + Both-online glow + Sleeping pets
    await tOnboard.sess.clickButtonByText('DEV 时差调试台');
    await sleep(300);
    await tOnboard.sess.clickButtonByText('场景天色');
    await tOnboard.sess.clickButtonByText('中夏 × 智冬');
    await tOnboard.sess.clickButtonByText('中国深夜');
    await tOnboard.sess.clickButtonByText('玩法/图鉴');
    await tOnboard.sess.clickButtonByText('接力锅立即保温可揭盖');
    await tOnboard.sess.clickButtonByText('sleep');
    await sleep(600);
    await tOnboard.sess.clickButtonByText('收起');
    await sleep(500);
    await tOnboard.sess.screenshot('07_scene_night_both_online_relay_sleep_1440.png');
    report.screenshots.push('07_scene_night_both_online_relay_sleep_1440.png');

    // Clear forced sleep pose
    await tOnboard.sess.clickButtonByText('DEV 时差调试台');
    await tOnboard.sess.clickButtonByText('玩法/图鉴');
    await tOnboard.sess.clickButtonByText('sleep');
    await tOnboard.sess.clickButtonByText('收起');
    await sleep(350);

    // 3. Test Interactive Drawers & Pet Patting
    const patOk = await tOnboard.sess.clickSelector('.pet-tap-btn');
    report.interactions.petPatClicked = patOk;
    await sleep(350);
    await tOnboard.sess.screenshot('08_pet_pat_happy_1440.png');
    report.screenshots.push('08_pet_pat_happy_1440.png');

    // Open Fridge drawer
    await tOnboard.sess.clickButtonByText('共享冰箱');
    await sleep(400);
    await tOnboard.sess.screenshot('09_drawer_fridge_1440.png');
    report.screenshots.push('09_drawer_fridge_1440.png');
    await tOnboard.sess.clickSelector('.drawer-close');
    await sleep(250);

    // Open Kitchen drawer (20 recipes)
    await tOnboard.sess.clickButtonByText('小厨房');
    await sleep(400);
    await tOnboard.sess.screenshot('10_drawer_kitchen_1440.png');
    report.screenshots.push('10_drawer_kitchen_1440.png');
    await tOnboard.sess.clickSelector('.drawer-close');
    await sleep(250);

    // Open Codex (Pets, Recipes, Cabinet)
    await tOnboard.sess.clickButtonByText('图鉴与收藏');
    await sleep(400);
    await tOnboard.sess.screenshot('11_drawer_codex_pets_1440.png');
    report.screenshots.push('11_drawer_codex_pets_1440.png');
    await tOnboard.sess.clickButtonByText('料理');
    await sleep(350);
    await tOnboard.sess.screenshot('12_drawer_codex_recipes_1440.png');
    report.screenshots.push('12_drawer_codex_recipes_1440.png');
    await tOnboard.sess.clickButtonByText('展示柜');
    await sleep(350);
    await tOnboard.sess.screenshot('13_drawer_codex_cabinet_1440.png');
    report.screenshots.push('13_drawer_codex_cabinet_1440.png');
    await tOnboard.sess.clickSelector('.drawer-close');
    await sleep(250);

    // Test 74h mild care (dust bunnies, thirsty herbs, paw note)
    await tOnboard.sess.clickButtonByText('DEV 时差调试台');
    await sleep(300);
    await tOnboard.sess.clickButtonByText('场景天色');
    await tOnboard.sess.clickButtonByText('中国正午');
    await tOnboard.sess.clickButtonByText('轻惩罚/救场');
    await tOnboard.sess.clickButtonByText('模拟 74h 无人照料');
    await sleep(500);
    await tOnboard.sess.clickButtonByText('收起');
    await sleep(400);
    await tOnboard.sess.screenshot('14_scene_mild_care_72h_1440.png');
    report.screenshots.push('14_scene_mild_care_72h_1440.png');

    // Switch to Spanish (es-CL) & Chile seat via Dev panel to verify Spanish rendering & no overflow
    await tOnboard.sess.clickButtonByText('DEV 时差调试台');
    await sleep(300);
    await tOnboard.sess.clickButtonByText('身份/时间');
    await tOnboard.sess.clickButtonByText('切为智利(CL)');
    await sleep(500);
    await tOnboard.sess.clickButtonByText('收起');
    await sleep(400);
    await tOnboard.sess.screenshot('15_scene_es_cl_1440.png');
    report.screenshots.push('15_scene_es_cl_1440.png');

    // Open Mailbox (Diario) in Spanish
    await tOnboard.sess.clickButtonByText('Diario');
    await sleep(400);
    await tOnboard.sess.screenshot('16_drawer_mailbox_es_cl_1440.png');
    report.screenshots.push('16_drawer_mailbox_es_cl_1440.png');
    await tOnboard.sess.clickSelector('.drawer-close');
    await sleep(250);

    // 4. Multi-Viewport Responsive Checks (all 8 requested sizes + mobile landscape)
    const viewports = [
      { name: '360x800', w: 360, h: 800, dpr: 2, mobile: true },
      { name: '375x812', w: 375, h: 812, dpr: 2, mobile: true },
      { name: '390x844', w: 390, h: 844, dpr: 3, mobile: true },
      { name: '430x932', w: 430, h: 932, dpr: 3, mobile: true },
      { name: '844x390_landscape', w: 844, h: 390, dpr: 2, mobile: true },
      { name: '768x1024', w: 768, h: 1024, dpr: 2, mobile: true },
      { name: '1280x720', w: 1280, h: 720, dpr: 1, mobile: false },
      { name: '1440x900', w: 1440, h: 900, dpr: 1, mobile: false },
      { name: '1920x1080', w: 1920, h: 1080, dpr: 1, mobile: false },
    ];

    for (const vp of viewports) {
      await tOnboard.sess.setViewport(vp.w, vp.h, vp.dpr, vp.mobile);
      await sleep(400);
      const metrics = await tOnboard.sess.eval(`(() => {
        const docW = document.documentElement.scrollWidth;
        const winW = window.innerWidth;
        const dockBtns = Array.from(document.querySelectorAll('.bottom-dock button'));
        const dockOverflow = dockBtns.some((b) => b.scrollWidth > b.clientWidth + 2);
        const topPills = Array.from(document.querySelectorAll('.top-ribbon button'));
        const topOverflow = topPills.some((b) => b.getBoundingClientRect().right > winW + 2);
        return { docW, winW, horizontalOverflow: docW > winW + 2, dockOverflow, topOverflow };
      })()`);
      report.viewports.push({ ...vp, ...metrics });
      if (vp.name === '390x844' || vp.name === '360x800' || vp.name === '768x1024' || vp.name === '1920x1080') {
        const fname = `vp_${vp.name}.png`;
        await tOnboard.sess.screenshot(fname);
        report.screenshots.push(fname);
      }
    }

    // Collect errors from primary tab
    report.consoleErrors.push(...tOnboard.sess.consoleErrors);
    report.exceptions.push(...tOnboard.sess.exceptions);
    report.badHttpResponses.push(...tOnboard.sess.badHttpResponses);
    report.failedRequests.push(...tOnboard.sess.failedRequests);
    await closeTab(PORT, tOnboard.id, tOnboard.sess);

    // 5. Real Two-Tab Local Mock Sync Verification (CN tab + CL tab via IndexedDB + BroadcastChannel)
    const tabA = await openNewTab(PORT);
    await tabA.sess.setViewport(1280, 720, 1, false);
    await tabA.sess.goto(`${BASE_URL}/?seat=cn`, 1200);
    await tabA.sess.waitForSelector('.scene-viewport', 8000);
    // Reset local room to clean fresh state via DEV panel in Tab A
    await tabA.sess.clickButtonByText('DEV 时差调试台');
    await sleep(300);
    await tabA.sess.clickButtonByText('存档');
    await tabA.sess.clickButtonByText('重置为新手初始状态');
    await sleep(250);
    await tabA.sess.clickButtonByText('确认清空并重置');
    await sleep(500);
    await tabA.sess.clickButtonByText('收起');
    await sleep(300);

    // Open Tab B as CL
    const tabB = await openNewTab(PORT);
    await tabB.sess.setViewport(1280, 720, 1, false);
    await tabB.sess.goto(`${BASE_URL}/?seat=cl`, 1500);
    await tabB.sess.waitForSelector('.scene-viewport', 8000);
    // Instant ping/pong presence handshake between Tab A (cn) and Tab B (cl)
    await sleep(900);

    const bothOnlineInA = await tabA.sess.eval(
      `document.querySelector('[data-both-online]')?.getAttribute('data-both-online') === 'true'`
    );
    const bothOnlineInB = await tabB.sess.eval(
      `document.querySelector('[data-both-online]')?.getAttribute('data-both-online') === 'true'`
    );
    report.twoTabSync.bothOnlineTriggeredInA = bothOnlineInA;
    report.twoTabSync.bothOnlineTriggeredInB = bothOnlineInB;

    // Tab A leaves a meal -> verify Tab B sees meal cloche appear live via BroadcastChannel!
    await tabA.sess.clickButtonByText('DEV 时差调试台');
    await sleep(300);
    await tabA.sess.clickButtonByText('玩法/图鉴');
    await tabA.sess.clickButtonByText('模拟对方留饭');
    await sleep(800);
    const clocheVisibleInB = await tabB.sess.eval(
      `Boolean(document.querySelector('[data-prop="meal-cloche"]'))`
    );
    report.twoTabSync.clocheSyncedToTabB = clocheVisibleInB;

    // Also test same-seat guard: close Tab B (CL), wait for leave event, open Tab A2 as CN -> confirm bothOnline is FALSE!
    await tabB.sess.eval(`window.dispatchEvent(new Event('beforeunload'))`);
    await closeTab(PORT, tabB.id, tabB.sess);
    await sleep(500);
    const tabA2 = await openNewTab(PORT);
    await tabA2.sess.setViewport(1280, 720, 1, false);
    await tabA2.sess.goto(`${BASE_URL}/?seat=cn`, 1400);
    await tabA2.sess.waitForSelector('.scene-viewport', 8000);
    await sleep(600);
    const sameSeatFalsePositive = await tabA2.sess.eval(
      `document.querySelector('[data-both-online]')?.getAttribute('data-both-online') === 'true'`
    );
    report.twoTabSync.sameSeatFalsePositive = sameSeatFalsePositive;
    await closeTab(PORT, tabA2.id, tabA2.sess);

    report.consoleErrors.push(...tabA.sess.consoleErrors, ...tabB.sess.consoleErrors);
    report.exceptions.push(...tabA.sess.exceptions, ...tabB.sess.exceptions);
    report.badHttpResponses.push(...tabA.sess.badHttpResponses, ...tabB.sess.badHttpResponses);

    await closeTab(PORT, tabA.id, tabA.sess);

    fs.writeFileSync(path.join(OUT_DIR, 'e2e_report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    chrome.kill();
    await sleep(400);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup lock on Windows
    }
    process.exit(0);
  }
}

run().catch((err) => {
  console.error('VERIFY FAILED:', err);
  process.exit(1);
});
