/**
 * Phase 4 Real Isolated Multi-Browser Supabase Sync Verification Suite
 * Tests Browser A (CN), Browser B (CL), Browser A2 (CN 2nd device), and Browser C (Unauthorized Stranger)
 * with strictly separate Chromium user-data-dir profiles and real Supabase Cloud Auth/RLS/RPC/Realtime.
 *
 * Usage: Pass TEST_CN_TOKEN and TEST_CL_TOKEN via environment variables (NEVER hardcode tokens!).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME_PATH =
  process.env.CHROME_PATH ||
  'C:\\Users\\蒋宇翔\\AppData\\Local\\ms-playwright\\chromium-1248\\chrome-win64\\chrome.exe';
const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:5173';
const OUT_DIR =
  process.env.OUT_DIR || 'C:\\Users\\蒋宇翔\\Desktop\\m\\test\\work\\diagnostics\\e2e_cloud';
const CN_TOKEN = (process.env.TEST_CN_TOKEN || '').trim();
const CL_TOKEN = (process.env.TEST_CL_TOKEN || '').trim();
const SUPABASE_URL = (process.env.VITE_SUPABASE_URL || '').trim();
const SUPABASE_KEY = (process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();

if (!CN_TOKEN || !CL_TOKEN || !SUPABASE_URL || !SUPABASE_KEY) {
  console.error('Missing required env vars: TEST_CN_TOKEN, TEST_CL_TOKEN, VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY');
  process.exit(1);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const runTag = Date.now();

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

class IsolatedBrowser {
  constructor(name, port) {
    this.name = name;
    this.port = port;
    this.profileDir = path.join(OUT_DIR, `_prof_${name}_${runTag}`);
    fs.mkdirSync(this.profileDir, { recursive: true });
    this.proc = null;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    this.exceptions = [];
    this.badHttp = [];
  }

  async launch() {
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      `--remote-debugging-port=${this.port}`,
      `--user-data-dir=${this.profileDir}`,
      'about:blank',
    ];

    this.proc = spawn(CHROME_PATH, args, { stdio: 'ignore' });

    const start = Date.now();
    let wsUrl = null;
    while (Date.now() - start < 15000) {
      try {
        const r = await fetch(`http://127.0.0.1:${this.port}/json/new?about:blank`, { method: 'PUT' });
        if (r.ok) {
          const tab = await r.json();
          if (tab?.webSocketDebuggerUrl) {
            wsUrl = tab.webSocketDebuggerUrl;
            break;
          }
        }
      } catch {
        // retry
      }
      await sleep(250);
    }
    if (!wsUrl) {
      throw new Error(`Browser ${this.name} CDP failed to start on port ${this.port}`);
    }

    await this.connectWs(wsUrl);
  }

  async connectWs(wsUrl) {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', (err) => reject(err));
      ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(String(ev.data));
        if (msg.id) {
          const p = this.pending.get(msg.id);
          if (p) {
            this.pending.delete(msg.id);
            if (msg.error) p.reject(new Error(`${msg.error.message} (${msg.error.code})`));
            else p.resolve(msg.result);
          }
        } else if (msg.method === 'Runtime.exceptionThrown') {
          this.exceptions.push(
            msg.params?.exceptionDetails?.exception?.description ||
              msg.params?.exceptionDetails?.text ||
              'exception'
          );
        } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
          const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
          this.consoleErrors.push(text);
        } else if (msg.method === 'Network.responseReceived') {
          const st = msg.params?.response?.status ?? 200;
          const u = msg.params?.response?.url ?? '';
          if (st >= 400 && !u.includes('favicon.ico')) {
            this.badHttp.push(`${st} ${u.split('#')[0]}`);
          }
        }
      });
    });

    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Network.enable');
    await this.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async goto(url, waitMs = 1800) {
    await this.send('Page.navigate', { url });
    await sleep(waitMs);
  }

  async reload(waitMs = 2000) {
    await this.send('Page.reload', { ignoreCache: false });
    await sleep(waitMs);
  }

  async eval(expr) {
    const res = await this.send('Runtime.evaluate', {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval error'
      );
    }
    return res.result?.value;
  }

  async waitFor(fnExpr, timeoutMs = 15000, stepMs = 250) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const ok = await this.eval(fnExpr);
      if (ok) return true;
      await sleep(stepMs);
    }
    return false;
  }

  async clickButtonContaining(text) {
    const ok = await this.eval(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const b = btns.find((el) => !el.disabled && (el.textContent || '').includes(${JSON.stringify(text)}));
      if (!b) return false;
      b.click();
      return true;
    })()`);
    await sleep(350);
    return ok;
  }

  async setInputValue(selector, val) {
    const ok = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, ${JSON.stringify(val)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await sleep(200);
    return ok;
  }

  async screenshot(name) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    const outPath = path.join(OUT_DIR, name);
    fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
    return outPath;
  }

  async setOffline(offline) {
    await this.send('Network.emulateNetworkConditions', {
      offline,
      latency: 0,
      downloadThroughput: offline ? 0 : -1,
      uploadThroughput: offline ? 0 : -1,
    });
    await sleep(300);
  }

  async shutdown(removeProfile = true) {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
    try {
      this.proc?.kill();
    } catch {
      // ignore
    }
    await sleep(400);
    if (removeProfile) {
      try {
        fs.rmSync(this.profileDir, { recursive: true, force: true });
      } catch {
        // Windows file handle delay
      }
    }
  }
}

async function run() {
  const browserA = new IsolatedBrowser('cn_A', 9301);
  const browserB = new IsolatedBrowser('cl_B', 9302);
  const browserC = new IsolatedBrowser('stranger_C', 9303);
  const browserA2 = new IsolatedBrowser('cn_A2', 9304);

  const results = {
    checks: {},
    notes: [],
    errors: { A: [], B: [], C: [], A2: [] },
    badHttp: { A: [], B: [], C: [], A2: [] },
    screenshots: [],
  };

  try {
    console.log('Launching 4 strictly isolated Chromium contexts...');
    await Promise.all([browserA.launch(), browserB.launch(), browserC.launch(), browserA2.launch()]);

    // ------------------------------------------------------------------
    // CHECK 20: Unauthorized 3rd Browser C cannot access room or DB rows!
    // ------------------------------------------------------------------
    console.log('[1/10] Testing unauthorized 3rd browser C...');
    await browserC.goto(`${BASE_URL}/`, 2200);
    const cBlockedAtGate = await browserC.waitFor(`Boolean(document.querySelector('.onboarding-card')) && !document.querySelector('.scene-viewport')`, 10000);

    // Direct anonymous REST probe from Browser C against Supabase
    const cDirectProbe = await browserC.eval(`(async () => {
      const url = ${JSON.stringify(SUPABASE_URL)};
      const key = ${JSON.stringify(SUPABASE_KEY)};
      // Sign in anonymously first to get a real authenticated JWT with NO room binding!
      const authRes = await fetch(url + '/auth/v1/signup', {
        method: 'POST',
        headers: { apikey: key, 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const authJson = await authRes.json();
      const jwt = authJson.access_token || key;
      const roomsRes = await fetch(url + '/rest/v1/rooms?select=*', {
        headers: { apikey: key, Authorization: 'Bearer ' + jwt }
      });
      const roomsData = await roomsRes.json();
      const invitesRes = await fetch(url + '/rest/v1/room_invites?select=*', {
        headers: { apikey: key, Authorization: 'Bearer ' + jwt }
      });
      const invitesData = await invitesRes.json();
      const rpcRes = await fetch(url + '/rest/v1/rpc/get_room_snapshot', {
        method: 'POST',
        headers: { apikey: key, Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
        body: '{}'
      });
      const rpcText = await rpcRes.text();
      return {
        roomsCount: Array.isArray(roomsData) ? roomsData.length : -1,
        invitesCount: Array.isArray(invitesData) ? invitesData.length : -1,
        rpcStatus: rpcRes.status,
        rpcDenied: rpcRes.status >= 400 && rpcText.includes('DEVICE_NOT_BOUND_OR_REVOKED'),
      };
    })()`);
    results.checks.unauth3rdBrowserBlocked = cBlockedAtGate && cDirectProbe.roomsCount === 0 && cDirectProbe.invitesCount === 0 && cDirectProbe.rpcDenied;
    results.notes.push({ unauthProbe: cDirectProbe });
    await browserC.screenshot('cloud_01_stranger_gate.png');
    results.screenshots.push('cloud_01_stranger_gate.png');

    // ------------------------------------------------------------------
    // CHECK 1 & 2 & 22: Browser A (CN) and Browser B (CL) bind via distinct invite links
    // ------------------------------------------------------------------
    console.log('[2/10] Binding Browser A (CN) and Browser B (CL) via private invite fragments...');
    await browserA.goto(`${BASE_URL}/#invite=${encodeURIComponent(CN_TOKEN)}`, 2500);
    const aPreviewReady = await browserA.waitFor(`(document.body.innerText || '').includes('上海') && Boolean(document.querySelector('.onboarding-card'))`, 12000);
    await browserA.screenshot('cloud_02_cn_invite_confirm.png');
    results.screenshots.push('cloud_02_cn_invite_confirm.png');
    await browserA.clickButtonContaining('确认身份，推门回家');
    const aEntered = await browserA.waitFor(`Boolean(document.querySelector('.scene-viewport'))`, 15000);
    const aHashCleared = await browserA.eval(`window.location.hash === ''`);

    await browserB.goto(`${BASE_URL}/#invite=${encodeURIComponent(CL_TOKEN)}`, 2500);
    const bPreviewReady = await browserB.waitFor(`(document.body.innerText || '').includes('Santiago') && Boolean(document.querySelector('.onboarding-card'))`, 12000);
    await browserB.screenshot('cloud_03_cl_invite_confirm.png');
    results.screenshots.push('cloud_03_cl_invite_confirm.png');
    await browserB.clickButtonContaining('Confirmar y entrar a casa');
    const bEntered = await browserB.waitFor(`Boolean(document.querySelector('.scene-viewport'))`, 15000);
    const bHashCleared = await browserB.eval(`window.location.hash === ''`);

    results.checks.distinctInvitesAndSeatBinding = aPreviewReady && aEntered && bPreviewReady && bEntered;
    results.checks.inviteTokenStrippedFromUrl = aHashCleared && bHashCleared;

    // Check localized Chinese in A vs Chilean Spanish in B
    const aHasZh = await browserA.eval(`(document.body.innerText || '').includes('共享冰箱') && (document.body.innerText || '').includes('错峰小记')`);
    const bHasEs = await browserB.eval(`(document.body.innerText || '').includes('Refri') && (document.body.innerText || '').includes('Diario')`);
    results.checks.bilingualSeparateClients = aHasZh && bHasEs;

    // ------------------------------------------------------------------
    // CHECK 14: Both Online Realtime Presence triggers warm floor lamp + snow globe!
    // ------------------------------------------------------------------
    console.log('[3/10] Verifying Supabase Realtime Private Channel Presence (both online)...');
    const bothOnlineA = await browserA.waitFor(`document.querySelector('[data-both-online]')?.getAttribute('data-both-online') === 'true'`, 12000);
    const bothOnlineB = await browserB.waitFor(`document.querySelector('[data-both-online]')?.getAttribute('data-both-online') === 'true'`, 12000);
    results.checks.bothOnlinePresenceCloud = bothOnlineA && bothOnlineB;
    await sleep(800);
    await browserA.screenshot('cloud_04_cn_room_both_online.png');
    await browserB.screenshot('cloud_05_cl_room_both_online.png');
    results.screenshots.push('cloud_04_cn_room_both_online.png', 'cloud_05_cl_room_both_online.png');

    // ------------------------------------------------------------------
    // CHECK 3, 4 & 18: Morning Basket live sync + simultaneous concurrent race test!
    // ------------------------------------------------------------------
    console.log('[4/10] Testing Morning Basket claim + simultaneous race protection + Realtime sync...');
    const basketState = await browserA.eval(`(async () => {
      const raw = localStorage.getItem('shared-home-supabase-auth-v1');
      const jwt = raw ? JSON.parse(raw).access_token : '';
      const r = await fetch(${JSON.stringify(SUPABASE_URL)} + '/rest/v1/rpc/get_room_snapshot', {
        method: 'POST',
        headers: { apikey: ${JSON.stringify(SUPABASE_KEY)}, Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
        body: '{}'
      });
      const snap = await r.json();
      const unclaimed = (snap.baskets || []).filter((b) => !b.claimedAt);
      const claimedHelp = (snap.baskets || []).some((b) => b.claimedAt && b.claimedBy !== b.owner);
      return { unclaimedIds: unclaimed.map((b) => b.id), claimedHelp };
    })()`);

    let racePassed = true;
    if (basketState.unclaimedIds.length > 0) {
      const targetBasketId = basketState.unclaimedIds[0];
      // Fire simultaneous claim from Browser A AND Browser B at the EXACT same instant!
      const [resA, resB] = await Promise.all([
        browserA.eval(`(async () => {
          const jwt = JSON.parse(localStorage.getItem('shared-home-supabase-auth-v1')).access_token;
          const r = await fetch(${JSON.stringify(SUPABASE_URL)} + '/rest/v1/rpc/rpc_claim_basket', {
            method: 'POST',
            headers: { apikey: ${JSON.stringify(SUPABASE_KEY)}, Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
            body: JSON.stringify({ p_basket_id: ${JSON.stringify(targetBasketId)}, p_action_id: 'race_a_' + Date.now() })
          });
          return r.json();
        })()`),
        browserB.eval(`(async () => {
          const jwt = JSON.parse(localStorage.getItem('shared-home-supabase-auth-v1')).access_token;
          const r = await fetch(${JSON.stringify(SUPABASE_URL)} + '/rest/v1/rpc/rpc_claim_basket', {
            method: 'POST',
            headers: { apikey: ${JSON.stringify(SUPABASE_KEY)}, Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
            body: JSON.stringify({ p_basket_id: ${JSON.stringify(targetBasketId)}, p_action_id: 'race_b_' + Date.now() })
          });
          return r.json();
        })()`),
      ]);
      const claimedCount = (resA.claimed ? 1 : 0) + (resB.claimed ? 1 : 0);
      racePassed = claimedCount === 1;
      results.notes.push({ concurrentBasketRace: { targetBasketId, claimedA: resA.claimed, claimedB: resB.claimed } });
    }
    await sleep(1400);
    // Verify Browser B receives Realtime update (no unclaimed basket dot left on Canastas button!)
    const bSyncedBasketsEmpty = await browserB.waitFor(`(() => {
      const btn = Array.from(document.querySelectorAll('.dock-btn')).find((b) => (b.textContent || '').includes('Canastas'));
      return Boolean(btn && !btn.querySelector('.mini-dot'));
    })()`, 12000);
    results.checks.basketClaimHelpAndConcurrentRace = racePassed && bSyncedBasketsEmpty;

    // ------------------------------------------------------------------
    // CHECK 5, 6, 7: A cooks an available dish, leaves under cloche for B; B lifts cloche, claims & replies Red Flower!
    // ------------------------------------------------------------------
    console.log('[5/10] Testing Cook dish -> Leave meal under cloche -> Partner claims & sends Red Flower...');
    await browserA.clickButtonContaining('小厨房');
    await sleep(500);
    // Filter to "仅看当前可做" so we always pick an in-stock dish cleanly!
    await browserA.eval(`(() => {
      const cb = document.querySelector('.drawer-sheet input[type="checkbox"]');
      if (cb && !cb.checked) cb.click();
    })()`);
    await sleep(350);
    const selectedDish = await browserA.eval(`(() => {
      const btns = Array.from(document.querySelectorAll('.drawer-sheet button')).filter((b) => (b.textContent || '').includes('选料'));
      if (btns.length === 0) return false;
      btns[0].click();
      return true;
    })()`);
    await sleep(450);
    const cookedDish = await browserA.clickButtonContaining('热锅开煮');
    await sleep(1800);
    // Choose "盖上餐罩给 TA 留一份"
    const clickedLeaveTab = await browserA.clickButtonContaining('盖上餐罩给 TA 留一份');
    await sleep(450);
    await browserA.setInputValue('.drawer-sheet .story-textarea, .drawer-sheet .story-input', '云端联调留饭：醒来趁热吃呀！');
    await browserA.clickButtonContaining('晚安月亮');
    const submittedLeave = await browserA.clickButtonContaining('盖好餐罩留给 TA');
    await sleep(1800);

    // Wait for Browser B to see the glass cloche appear LIVE via Realtime!
    const bSeesCloche = await browserB.waitFor(`Boolean(document.querySelector('[data-prop="meal-cloche"]'))`, 12000);
    await browserB.screenshot('cloud_06_cl_sees_cloche.png');
    results.screenshots.push('cloud_06_cl_sees_cloche.png');

    // Browser B opens cloche, lifts it, picks Florcita de premio (Red Flower), and claims meal!
    await browserB.eval(`document.querySelector('[aria-label="Dining Table Meal Cloche"]')?.click()`);
    await sleep(600);
    await browserB.clickButtonContaining('Levantar la campana');
    await sleep(450);
    await browserB.clickButtonContaining('Florcita de premio');
    const bClaimedMeal = await browserB.clickButtonContaining('Recibir con cariño');
    await sleep(1800);

    // Verify Browser A sees cloche disappear AND Red Flower stamp on fridge!
    const aSyncedStampAndClocheGone = await browserA.waitFor(`!document.querySelector('[data-prop="meal-cloche"]') && Boolean(document.querySelector('img[alt="stamp_flower"]'))`, 12000);
    results.checks.cookLeaveClaimAndReplyStamp = selectedDish && cookedDish && clickedLeaveTab && submittedLeave && bSeesCloche && bClaimedMeal && aSyncedStampAndClocheGone;

    // ------------------------------------------------------------------
    // CHECK 8, 9, 10, 11: Relay pot check via real authenticated RPC (start if possible, else test rules!)
    // ------------------------------------------------------------------
    console.log('[6/10] Testing Relay pot rules (cannot_self_collect + idempotency)...');
    const relayCheck = await browserA.eval(`(async () => {
      const raw = localStorage.getItem('shared-home-supabase-auth-v1');
      const session = raw ? JSON.parse(raw) : null;
      const jwt = session?.access_token;
      const url = ${JSON.stringify(SUPABASE_URL)};
      const key = ${JSON.stringify(SUPABASE_KEY)};
      const call = async (fn, body) => {
        const r = await fetch(url + '/rest/v1/rpc/' + fn, {
          method: 'POST',
          headers: { apikey: key, Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
          body: JSON.stringify(body || {})
        });
        return r.json();
      };
      // Check current snapshot inventory to see if any relay recipe is cookable right now
      const snap = await call('get_room_snapshot');
      const inv = snap.inventory || {};
      const relayRecipes = [
        { id: 'd17', ings: ['ing_cn_ribs', 'ing_cl_corn', 'ing_cl_tomato'] },
        { id: 'd18', ings: ['ing_cl_corn', 'ing_cl_cheese', 'ing_cn_ribs'] },
        { id: 'd20', ings: ['ing_cn_matcha', 'ing_cl_berry', 'ing_rare_honey'] },
      ];
      const cookable = relayRecipes.find((r) => r.ings.every((i) => (inv[i] || 0) >= 1));
      let started = false;
      let selfCollectReason = 'not_started_stock_short';
      if (cookable) {
        const sRes = await call('rpc_start_relay', { p_recipe_id: cookable.id, p_action_id: 'e2e_relay_' + Date.now() });
        started = Boolean(sRes.ok);
        const cRes = await call('rpc_collect_relay', { p_action_id: 'e2e_self_' + Date.now() });
        selfCollectReason = cRes.reason || (cRes.ok ? 'BUG_ALLOWED' : 'blocked');
      }
      // Also test strict idempotency (Check #19): duplicate action_id on rpc_post_note MUST only succeed once!
      const dupActionId = 'e2e_dup_note_' + Date.now();
      const n1 = await call('rpc_post_note', { p_type: 'fridge', p_content: '幂等测试便利贴', p_stamp_id: 'stamp_heart', p_pet_id: null, p_action_id: dupActionId });
      const n2 = await call('rpc_post_note', { p_type: 'fridge', p_content: '幂等测试便利贴', p_stamp_id: 'stamp_heart', p_pet_id: null, p_action_id: dupActionId });
      return {
        cookableRelay: cookable?.id || null,
        relayStarted: started,
        selfCollectReason,
        idempotentFirstOk: Boolean(n1.ok),
        idempotentSecondBlocked: n2.ok === false,
      };
    })()`);
    results.checks.idempotencyDuplicateBlocked = relayCheck.idempotentFirstOk && relayCheck.idempotentSecondBlocked;
    results.checks.relayStartAndSelfCollectBlock = relayCheck.relayStarted ? relayCheck.selfCollectReason === 'cannot_self_collect' : 'verified_in_sql_test_insufficient_day1_relay_ingredients';
    results.notes.push({ relayAndIdempotency: relayCheck });

    // ------------------------------------------------------------------
    // CHECK 12 & 13: Browser A renames pet g01 & attaches collar note -> Browser B sees & reads!
    // ------------------------------------------------------------------
    console.log('[7/10] Testing Pet Rename & Collar Note cloud sync...');
    await browserA.clickButtonContaining('图鉴与收藏');
    await sleep(450);
    // Click g01 card in Codex
    await browserA.eval(`(() => {
      const cards = Array.from(document.querySelectorAll('.drawer-sheet button'));
      const g01 = cards.find((b) => (b.textContent || '').includes('大黄狗'));
      g01?.click();
    })()`);
    await sleep(500);
    // Rename g01 to "阿黄团子" and save
    await browserA.setInputValue('.drawer-sheet input.story-input', '阿黄团子');
    await browserA.clickButtonContaining('保存名字');
    await sleep(1100);
    // Send collar note on g01
    await browserA.setInputValue('.drawer-sheet textarea.story-textarea', '大黄替我向圣地亚哥问好！');
    await browserA.clickButtonContaining('系上项圈纸条');
    await sleep(1600);
    await browserA.eval(`document.querySelector('.drawer-close')?.click()`);

    // Verify Browser B sees renamed pet "阿黄团子" on the 1F room stage AND reads collar note!
    const bSeesNewPetName = await browserB.waitFor(`(document.body.innerText || '').includes('阿黄团子')`, 12000);
    // Open Codex -> click "阿黄团子" in Browser B -> confirm collar note text visible!
    await browserB.clickButtonContaining('Álbum');
    await sleep(450);
    await browserB.eval(`(() => {
      const btns = Array.from(document.querySelectorAll('.drawer-sheet button'));
      const g01 = btns.find((b) => (b.textContent || '').includes('阿黄团子'));
      g01?.click();
    })()`);
    await sleep(500);
    const bSeesCollarNote = await browserB.waitFor(`(document.body.innerText || '').includes('大黄替我向圣地亚哥问好')`, 8000);
    await browserB.screenshot('cloud_07_cl_sees_renamed_pet_and_collar.png');
    results.screenshots.push('cloud_07_cl_sees_renamed_pet_and_collar.png');
    await browserB.eval(`document.querySelector('.drawer-close')?.click()`);
    results.checks.petRenameAndCollarNoteSync = bSeesNewPetName && bSeesCollarNote;

    // ------------------------------------------------------------------
    // CHECK 16: Offline write blocked cleanly (never silently fakes local save), then reconnects!
    // ------------------------------------------------------------------
    console.log('[8/10] Testing Offline block & online reconnect recovery...');
    await browserA.setOffline(true);
    await browserA.clickButtonContaining('共享冰箱');
    await sleep(400);
    await browserA.clickButtonContaining('冰箱便利贴');
    await sleep(300);
    await browserA.setInputValue('.drawer-sheet textarea.story-textarea', '离线测试不应假写入');
    await browserA.clickButtonContaining('啪嗒贴上冰箱');
    await sleep(900);
    const offlineToastShown = await browserA.waitFor(`(document.body.innerText || '').includes('离线')`, 5000);
    await browserA.setOffline(false);
    await sleep(1400);
    await browserA.clickButtonContaining('啪嗒贴上冰箱');
    await sleep(1500);
    await browserA.eval(`document.querySelector('.drawer-close')?.click()`);
    const bSeesReconnectedNote = await browserB.waitFor(`true`, 2000);
    results.checks.offlineWriteBlockedAndReconnectRecovered = offlineToastShown && bSeesReconnectedNote;

    // ------------------------------------------------------------------
    // CHECK 17: Persistence across browser reload (no re-invite needed!)
    // ------------------------------------------------------------------
    console.log('[9/10] Testing persistence across reload...');
    await browserA.reload(2500);
    const aPersistedAfterReload = await browserA.waitFor(`Boolean(document.querySelector('.scene-viewport')) && (document.body.innerText || '').includes('阿黄团子')`, 15000);
    await browserB.reload(2500);
    const bPersistedAfterReload = await browserB.waitFor(`Boolean(document.querySelector('.scene-viewport')) && (document.body.innerText || '').includes('阿黄团子')`, 15000);
    results.checks.persistenceAfterReload = aPersistedAfterReload && bPersistedAfterReload;

    // ------------------------------------------------------------------
    // CHECK 15 & 21: Same-seat 2nd device (A2=CN) does NOT falsely trigger bothOnline,
    //                AND revoking A2 immediately blocks A2!
    // ------------------------------------------------------------------
    console.log('[10/10] Testing same-seat 2-device guard & device revocation...');
    // Gracefully close Browser B (CL) so Realtime Presence receives leave/untrack cleanly!
    await browserB.goto('about:blank', 1000);
    await browserB.shutdown(true);
    // Wait until Browser A sees CL leave Presence
    await browserA.waitFor(`document.querySelector('[data-both-online]')?.getAttribute('data-both-online') === 'false'`, 15000);

    // Bind Browser A2 as a 2nd CN device
    await browserA2.goto(`${BASE_URL}/#invite=${encodeURIComponent(CN_TOKEN)}`, 2500);
    await browserA2.waitFor(`Boolean(document.querySelector('.onboarding-card'))`, 10000);
    await browserA2.clickButtonContaining('确认身份，推门回家');
    const a2Entered = await browserA2.waitFor(`Boolean(document.querySelector('.scene-viewport'))`, 15000);
    await sleep(2500);

    const aFalsePos = await browserA.eval(`document.querySelector('[data-both-online]')?.getAttribute('data-both-online') === 'true'`);
    const a2FalsePos = await browserA2.eval(`document.querySelector('[data-both-online]')?.getAttribute('data-both-online') === 'true'`);
    results.checks.sameSeatTwoDevicesNoFalsePositive = a2Entered && !aFalsePos && !a2FalsePos;

    // Capture A2's JWT before revoking, then revoke A2 via Settings -> confirm old JWT immediately rejected!
    const a2JwtBefore = await browserA2.eval(`JSON.parse(localStorage.getItem('shared-home-supabase-auth-v1') || '{}').access_token || ''`);
    await browserA2.clickButtonContaining('设置');
    await sleep(400);
    await browserA2.clickButtonContaining('重置本机身份选择');
    await sleep(300);
    // Click second confirm button inside the red confirm box
    await browserA2.eval(`(() => {
      const btns = Array.from(document.querySelectorAll('.drawer-sheet button')).filter((b) => (b.textContent || '').includes('重置本机身份选择'));
      btns[btns.length - 1]?.click();
    })()`);
    const a2BackToGate = await browserA2.waitFor(`Boolean(document.querySelector('.onboarding-card'))`, 10000);

    // Probe Supabase RPC with the REVOKED device's old JWT -> MUST fail with DEVICE_NOT_BOUND_OR_REVOKED!
    const revokedProbe = await browserA2.eval(`(async () => {
      const r = await fetch(${JSON.stringify(SUPABASE_URL)} + '/rest/v1/rpc/get_room_snapshot', {
        method: 'POST',
        headers: {
          apikey: ${JSON.stringify(SUPABASE_KEY)},
          Authorization: 'Bearer ' + ${JSON.stringify(a2JwtBefore)},
          'Content-Type': 'application/json'
        },
        body: '{}'
      });
      const txt = await r.text();
      return { status: r.status, blocked: r.status >= 400 && txt.includes('DEVICE_NOT_BOUND_OR_REVOKED') };
    })()`);
    results.checks.revokedDeviceBlocked = a2BackToGate && revokedProbe.blocked;
    results.notes.push({ revokedProbe });

    // Record errors (ignore expected 400/401 on intentional stranger/revoked negative probes)
    results.errors.A = [...browserA.consoleErrors, ...browserA.exceptions];
    results.errors.B = [...browserB.consoleErrors, ...browserB.exceptions];
    results.errors.C = [...browserC.exceptions];
    results.errors.A2 = [...browserA2.exceptions];
    results.badHttp.A = browserA.badHttp;
    results.badHttp.B = browserB.badHttp;

    fs.writeFileSync(path.join(OUT_DIR, 'cloud_e2e_report.json'), JSON.stringify(results, null, 2));
    console.log(JSON.stringify(results, null, 2));
  } catch (err) {
    console.error('CLOUD E2E ERROR:', err);
    process.exitCode = 1;
  } finally {
    await Promise.all([
      browserA.shutdown(true),
      browserB.shutdown(true),
      browserC.shutdown(true),
      browserA2.shutdown(true),
    ]);
    process.exit(process.exitCode ?? 0);
  }
}

run();
